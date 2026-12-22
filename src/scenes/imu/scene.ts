// Renders the IMU, its reference frames and its measurement overlays, and turns
// pointer and keyboard input into rotations. All orientation mathematics lives
// in src/sim/orientation.ts. This file only draws what that module computes.
//
// Scene units: 1 unit = 10 mm, z up. See model.ts for the sensor frame.

import * as THREE from 'three'
import { createImuModel, type ImuModel, type ImuQuality } from './model.ts'
import { createStudio, type Studio } from './studio.ts'
import * as o from '../../sim/orientation.ts'

/** Everything the scroll story animates. Mutate the fields, then call invalidate(). */
export interface StageState {
  /** Lens shift as a fraction of the viewport. Positive moves the sensor right or up. */
  shiftX: number
  shiftY: number
  /** Camera distance in scene units, azimuth and elevation in degrees. */
  distance: number
  azimuth: number
  elevation: number
  /** 0 assembled, 1 exploded. */
  explode: number
  /** Opacity of the sensor frame, the world frame, the rotation arcs and the specific force overlay. */
  axes: number
  world: number
  rings: number
  gravity: number
  /** Pull of the orientation back to the reference pose (the exploded scene). */
  home: number
  /** Slow camera sway that gives the still object depth. */
  sway: number
}

export interface FrameInfo {
  /** Orientation, sensor to world. */
  q: o.Quat
  /** Seconds since the previous frame, and since the scene started. */
  dt: number
  time: number
  /** True while the pointer is rotating the sensor. */
  dragging: boolean
}

export interface ScreenPoint { x: number; y: number; visible: boolean }

export interface ImuScene {
  state: StageState
  invalidate(): void
  /** Start or stop rendering, for example when the stage leaves the viewport. */
  setActive(active: boolean): void
  /** Ease back to the reference orientation. */
  reset(): void
  /** Rotate by degrees about world z (yaw) and about the screen axes (pitch and roll as seen by the viewer). */
  nudge(yaw: number, pitch: number, roll: number): void
  /** Screen position of a named point, in CSS pixels relative to the canvas. */
  point(name: string): ScreenPoint
  readonly pointNames: string[]
  orientation(): o.Quat
  dispose(): void
}

export interface ImuSceneOptions {
  canvas: HTMLCanvasElement
  quality: ImuQuality
  reducedMotion: boolean
  state: StageState
  onFrame?(info: FrameInfo): void
  /** Called once, after the first frame has been drawn. */
  onReady?(): void
  /** Called if the WebGL context is lost and cannot continue. */
  onLost?(): void
  /** Called when the user first rotates the sensor. */
  onInteract?(): void
}

const colours = { x: 0xff4025, y: 0x7cc98a, z: 0x6aa7f5, amber: 0xe9a23b, alu: 0xb7bbc0, grid: 0x8a9096 }
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)

function overlayMaterial(colour: number, onTop = false) {
  return new THREE.MeshBasicMaterial({
    color: colour, transparent: true, opacity: 0, depthWrite: false, depthTest: !onTop, toneMapped: false, fog: false
  })
}

/** A shaft and head along +x, from the origin to `length`. */
function arrow(material: THREE.Material, length: number, radius: number) {
  const group = new THREE.Group()
  const head = radius * 7
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length - head, 10, 1), material)
  shaft.rotation.z = -Math.PI / 2
  shaft.position.x = (length - head) / 2
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.7, head, 14), material)
  tip.rotation.z = -Math.PI / 2
  tip.position.x = length - head / 2
  group.add(shaft, tip)
  return group
}

/** A three-quarter arc about +z with an arrowhead showing the positive (right-handed) sense. */
function arc(material: THREE.Material, radius: number, tube: number) {
  const group = new THREE.Group()
  const sweep = Math.PI * 1.45
  group.add(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 40, sweep), material))
  const head = new THREE.Mesh(new THREE.ConeGeometry(tube * 3.2, tube * 9, 12), material)
  head.position.set(Math.cos(sweep) * radius, Math.sin(sweep) * radius, 0)
  head.rotation.z = sweep
  group.add(head)
  return group
}

/** A thin bar between two points, repositioned every frame. Unit height along +y. */
function bar(material: THREE.Material, radius: number) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 8, 1), material)
  mesh.visible = false
  return mesh
}
const span = new THREE.Vector3()
function stretch(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) {
  span.subVectors(to, from)
  const length = span.length()
  mesh.visible = length > 1e-3
  if (!mesh.visible) return
  mesh.position.copy(from).addScaledVector(span, 0.5)
  mesh.scale.set(1, length, 1)
  mesh.quaternion.setFromUnitVectors(Y, span.normalize())
}

/** Lets the browser handle input and paint between the heavier build steps. */
const breathe = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/**
 * Builds the scene in stages and resolves once its shaders are compiled, so the
 * first frame does not stall the page. Rejects if the WebGL context is lost meanwhile.
 */
export async function createImuScene(options: ImuSceneOptions): Promise<ImuScene> {
  const { canvas, quality, reducedMotion, state } = options
  THREE.Object3D.DEFAULT_UP.set(0, 0, 1)

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  const ratioCap = quality === 'high' ? 2 : 1.5
  let pixelRatio = Math.min(devicePixelRatio || 1, ratioCap)
  renderer.setPixelRatio(pixelRatio)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 200)
  // A context can be lost at any time, including while the scene is still being built.
  let lost = false
  let active = false, frame = 0
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    active = false
    cancelAnimationFrame(frame)
    frame = 0
    options.onLost?.()
  }
  canvas.addEventListener('webglcontextlost', onLost)

  const model: ImuModel = createImuModel(quality)
  scene.add(model.root)
  await breathe()
  const studio: Studio = createStudio(renderer, scene, quality)
  await breathe()
  const disposables: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { disposables.push(item); return item }

  // Sensor frame: three arrows fixed to the unit, with arcs for the positive sense of roll, pitch and yaw.
  const reach = Math.max(model.halfExtents.x, model.halfExtents.y, model.halfExtents.z)
  const axisLength = reach * 1.55
  const axisMaterials = [keep(overlayMaterial(colours.x)), keep(overlayMaterial(colours.y)), keep(overlayMaterial(colours.z))]
  const ringMaterials = [keep(overlayMaterial(colours.x)), keep(overlayMaterial(colours.y)), keep(overlayMaterial(colours.z))]
  const sensorFrame = new THREE.Group()
  const rings = new THREE.Group()
  const turns = [new THREE.Euler(0, 0, 0), new THREE.Euler(0, 0, Math.PI / 2), new THREE.Euler(0, -Math.PI / 2, 0)]
  const ringTurns = [new THREE.Euler(0, Math.PI / 2, 0), new THREE.Euler(-Math.PI / 2, 0, 0), new THREE.Euler(0, 0, 0)]
  const tips: THREE.Object3D[] = []
  ;[X, Y, Z].forEach((direction, i) => {
    const shaft = arrow(axisMaterials[i], axisLength, 0.03)
    shaft.rotation.copy(turns[i])
    sensorFrame.add(shaft)
    const tip = new THREE.Object3D()
    tip.position.copy(direction).multiplyScalar(axisLength + 0.34)
    sensorFrame.add(tip)
    tips.push(tip)
    const ring = arc(ringMaterials[i], 0.42, 0.018)
    ring.rotation.copy(ringTurns[i])
    ring.position.copy(direction).multiplyScalar(axisLength * 0.8)
    rings.add(ring)
  })
  // The triad sits on the engraved datum, so the arrows run along the engraved axes and lift with the lid.
  model.anchors.datum.add(sensorFrame, rings)

  // World frame: a 10 mm grid on the bench and a triad that never moves.
  const worldFrame = new THREE.Group()
  const groundZ = studio.groundZ + 0.004
  const gridSize = 7
  const gridPoints: number[] = [], gridColours: number[] = []
  const tint = new THREE.Color(colours.grid)
  const fade = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x, y) / (gridSize * 1.02)) ** 1.6
  for (let i = -gridSize; i <= gridSize; i++) {
    for (let j = -gridSize; j < gridSize; j++) {
      for (const [ax, ay, bx, by] of [[i, j, i, j + 1], [j, i, j + 1, i]]) {
        gridPoints.push(ax, ay, groundZ, bx, by, groundZ)
        for (const [px, py] of [[ax, ay], [bx, by]]) {
          const k = fade(px, py) * (i % 5 === 0 ? 1 : 0.55)
          gridColours.push(tint.r * k, tint.g * k, tint.b * k)
        }
      }
    }
  }
  const gridGeometry = keep(new THREE.BufferGeometry())
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3))
  gridGeometry.setAttribute('color', new THREE.Float32BufferAttribute(gridColours, 3))
  const gridMaterial = keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  worldFrame.add(new THREE.LineSegments(gridGeometry, gridMaterial))
  const worldMaterial = keep(overlayMaterial(colours.alu))
  // In front of the sensor and to its left as the measurement scene sees it, clear of the copy and the readout.
  const worldOrigin = new THREE.Vector3(-4.8, -0.8, groundZ)
  const worldTips: THREE.Object3D[] = []
  ;[X, Y, Z].forEach((direction, i) => {
    const shaft = arrow(worldMaterial, 1.5, 0.018)
    shaft.rotation.copy(turns[i])
    shaft.position.copy(worldOrigin)
    const tip = new THREE.Object3D()
    tip.position.copy(worldOrigin).addScaledVector(direction, 1.8)
    worldFrame.add(shaft, tip)
    worldTips.push(tip)
  })
  scene.add(worldFrame)

  // Specific force: the support force a resting accelerometer senses, and the path
  // x then y then z along the sensor axes that adds up to it.
  const forceLength = reach * 1.2
  const forceMaterial = keep(overlayMaterial(colours.amber, true))
  const partMaterial = keep(overlayMaterial(colours.amber, true))
  const force = arrow(forceMaterial, forceLength, 0.042)
  force.rotation.set(0, -Math.PI / 2, 0)
  force.renderOrder = 5
  const forceTip = new THREE.Object3D()
  forceTip.position.set(0, 0, forceLength + 0.3)
  const parts = [bar(partMaterial, 0.014), bar(partMaterial, 0.014), bar(partMaterial, 0.014)]
  parts.forEach(part => { part.renderOrder = 5 })
  const overlay = new THREE.Group()
  overlay.add(force, forceTip, ...parts)
  scene.add(overlay)

  // Orientation state.
  let q: o.Quat = o.identity()
  let omega: o.Vec3 = [0, 0, 0]
  let dragging = false
  let resetting = false
  const quaternion = new THREE.Quaternion()
  const applyOrientation = () => {
    quaternion.set(q[1], q[2], q[3], q[0])
    model.root.quaternion.copy(quaternion)
  }

  // Pointer rotation. A horizontal drag turns the sensor about the world vertical,
  // a vertical drag about the screen's horizontal axis. Vertical touch swipes scroll the page.
  canvas.style.touchAction = 'pan-y'
  const right = new THREE.Vector3(), forward = new THREE.Vector3()
  let lastX = 0, lastY = 0, lastMove = 0
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  function turn(dx: number, dy: number, dt: number) {
    const scale = 2.6 / Math.min(canvas.clientWidth, canvas.clientHeight)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    const yaw = o.fromAxisAngle([0, 0, 1], dx * scale)
    const pitch = o.fromAxisAngle([right.x, right.y, right.z], dy * scale)
    const next = o.normalize(o.multiply(o.multiply(yaw, pitch), q))
    if (dt > 0) {
      const measured = o.angularVelocity(q, next, dt)
      omega = [omega[0] * 0.4 + measured[0] * 0.6, omega[1] * 0.4 + measured[1] * 0.6, omega[2] * 0.4 + measured[2] * 0.6]
    }
    q = next
    resetting = false
  }
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    dragging = true
    omega = [0, 0, 0]
    lastX = event.clientX; lastY = event.clientY; lastMove = performance.now()
    canvas.setPointerCapture(event.pointerId)
    canvas.classList.add('grabbing')
    options.onInteract?.()
    wake()
  }
  const onMove = (event: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect()
    pointer.tx = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
    pointer.ty = ((event.clientY - bounds.top) / bounds.height) * 2 - 1
    if (!dragging) { if (event.pointerType === 'mouse') wake(); return }
    const now = performance.now()
    turn(event.clientX - lastX, event.clientY - lastY, (now - lastMove) / 1000)
    lastX = event.clientX; lastY = event.clientY; lastMove = now
    wake()
  }
  const onUp = (event: PointerEvent) => {
    if (!dragging) return
    dragging = false
    if (performance.now() - lastMove > 90 || reducedMotion) omega = [0, 0, 0]
    canvas.releasePointerCapture?.(event.pointerId)
    canvas.classList.remove('grabbing')
    wake()
  }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)

  function nudge(yaw: number, pitch: number, roll: number) {
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    camera.getWorldDirection(forward)
    const steps = [
      o.fromAxisAngle([0, 0, 1], yaw / o.DEG),
      o.fromAxisAngle([right.x, right.y, right.z], pitch / o.DEG),
      o.fromAxisAngle([-forward.x, -forward.y, -forward.z], roll / o.DEG)
    ]
    q = o.normalize(steps.reduce((result, step) => o.multiply(step, result), q))
    omega = [0, 0, 0]
    resetting = false
    options.onInteract?.()
    wake()
  }

  // Sizing.
  let width = 1, height = 1
  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    wake()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  // Frame loop. It sleeps whenever nothing is changing.
  let previous = 0, time = 0, awake = 4, ready = false
  let slowFrames = 0
  const swayAngle = { az: 0, el: 0 }
  const target = new THREE.Vector3()
  const cursor = new THREE.Vector3(), nextPoint = new THREE.Vector3()
  const axisVector = new THREE.Vector3()
  function wake() {
    awake = Math.max(awake, 3)
    if (active && !frame) { previous = 0; frame = requestAnimationFrame(tick) }
  }

  function tick(now: number) {
    frame = 0
    if (!active) return
    const dt = previous ? Math.min(0.05, (now - previous) / 1000) : 1 / 60
    previous = now
    time += dt
    let moving = false
    const before = q

    // Orientation dynamics: inertia after a drag, and the pull back to the reference pose.
    const rate = Math.hypot(...omega)
    if (!dragging && rate > 0.002) {
      q = o.integrate(q, omega, dt)
      const decay = Math.exp(-dt / 0.42)
      omega = [omega[0] * decay, omega[1] * decay, omega[2] * decay]
      moving = true
    } else if (!dragging) {
      omega = [0, 0, 0]
      if (resetting || state.home > 0.5) {
        const remaining = o.angleBetween(q, o.identity())
        if (remaining > 0.0015) {
          q = reducedMotion ? o.identity() : o.slerp(q, o.identity(), 1 - Math.exp(-dt / 0.2))
          moving = true
        } else { q = o.identity(); resetting = false }
      }
    } else moving = true
    applyOrientation()

    // Camera: orbit position from the story, plus pointer parallax and a slow sway.
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 5)
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 5)
    const parallax = reducedMotion || dragging ? 0 : 1
    if (parallax && (Math.abs(pointer.tx - pointer.x) > 0.002 || Math.abs(pointer.ty - pointer.y) > 0.002)) moving = true
    if (!reducedMotion && state.sway > 0.01) {
      swayAngle.az = Math.sin(time * 0.23) * 3.2 * state.sway
      swayAngle.el = Math.sin(time * 0.17) * 1.1 * state.sway
      moving = true
    } else { swayAngle.az = 0; swayAngle.el = 0 }
    const azimuth = (state.azimuth + swayAngle.az - pointer.x * 2.4 * parallax) / o.DEG
    const elevation = (state.elevation + swayAngle.el + pointer.y * 1.4 * parallax) / o.DEG
    camera.position.set(
      state.distance * Math.cos(elevation) * Math.cos(azimuth),
      state.distance * Math.cos(elevation) * Math.sin(azimuth),
      state.distance * Math.sin(elevation)
    )
    target.set(0, 0, -0.2 + state.explode * 1.3)
    camera.lookAt(target)
    camera.setViewOffset(width, height, -state.shiftX * width, state.shiftY * height, width, height)
    camera.updateMatrixWorld()

    // Overlays.
    model.setExplode(state.explode)
    const sensorAlpha = state.axes * (1 - state.explode * 0.65)
    axisMaterials.forEach(material => { material.opacity = sensorAlpha })
    ringMaterials.forEach(material => { material.opacity = state.rings * 0.9 })
    sensorFrame.visible = sensorAlpha > 0.01
    rings.visible = state.rings > 0.01
    gridMaterial.opacity = state.world * 0.5
    worldMaterial.opacity = state.world * 0.85
    worldFrame.visible = state.world > 0.01
    forceMaterial.opacity = state.gravity
    partMaterial.opacity = state.gravity * 0.9
    overlay.visible = state.gravity > 0.01
    if (overlay.visible) {
      model.anchors.datum.getWorldPosition(overlay.position)
      const f = o.specificForce(q)
      cursor.set(0, 0, 0)
      ;[X, Y, Z].forEach((direction, i) => {
        axisVector.copy(direction).applyQuaternion(quaternion)
        nextPoint.copy(cursor).addScaledVector(axisVector, (f[i] / o.G) * forceLength)
        stretch(parts[i], cursor, nextPoint)
        cursor.copy(nextPoint)
      })
    }

    studio.update(renderer, scene, model.root)
    renderer.render(scene, camera)
    options.onFrame?.({ q, dt, time, dragging })
    if (!ready) { ready = true; options.onReady?.() }

    // Adaptive quality: if frames stay slow, trade resolution for smoothness.
    if (moving && dt > 0.03) {
      if (++slowFrames > 45 && pixelRatio > 0.75) {
        pixelRatio = Math.max(0.75, pixelRatio - 0.25)
        slowFrames = 0
        resize()
      }
    } else slowFrames = Math.max(0, slowFrames - 1)

    if (before !== q) moving = true
    awake = moving ? 3 : awake - 1
    if (awake > 0) frame = requestAnimationFrame(tick)
  }

  // Named points for labels and leader lines.
  const named: Record<string, THREE.Object3D> = {
    'axis-x': tips[0], 'axis-y': tips[1], 'axis-z': tips[2],
    'world-x': worldTips[0], 'world-y': worldTips[1], 'world-z': worldTips[2],
    force: forceTip, ...model.anchors
  }
  const projected = new THREE.Vector3()
  function point(name: string): ScreenPoint {
    const object = named[name]
    if (!object) return { x: 0, y: 0, visible: false }
    object.getWorldPosition(projected).project(camera)
    return {
      x: (projected.x * 0.5 + 0.5) * width,
      y: (-projected.y * 0.5 + 0.5) * height,
      visible: projected.z > -1 && projected.z < 1
    }
  }

  resize()
  applyOrientation()

  const api: ImuScene = {
    state,
    invalidate: wake,
    setActive(next) {
      if (next === active) return
      active = next
      if (active) { awake = 4; previous = 0; frame = requestAnimationFrame(tick) } else { cancelAnimationFrame(frame); frame = 0 }
    },
    reset() { resetting = true; omega = [0, 0, 0]; wake() },
    nudge,
    point,
    pointNames: Object.keys(named),
    orientation: () => q,
    dispose() {
      active = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('webglcontextlost', onLost)
      for (const group of [sensorFrame, rings, worldFrame, overlay]) {
        group.traverse(object => (object as THREE.Mesh).geometry?.dispose())
      }
      disposables.forEach(item => item.dispose())
      model.dispose()
      studio.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }

  // Compile every program off the main thread where the browser allows it. If that takes
  // unusually long, carry on: the first frame then compiles whatever is still missing.
  await Promise.race([renderer.compileAsync(scene, camera), new Promise(resolve => setTimeout(resolve, 6000))]).catch(() => undefined)
  if (lost) {
    api.dispose()
    throw new Error('WebGL context lost while the scene was being built')
  }
  return api
}

/** True when this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
  } catch {
    return false
  }
}
