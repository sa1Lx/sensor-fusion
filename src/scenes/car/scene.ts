// The 3D car stage on the homepage: lighting, ground linework, orbit camera,
// sensor focus and the x-ray view. Frame: x forward, y left, z up.

import * as THREE from 'three'
import { createCarModel, type SensorKey } from './model.ts'

export type { SensorKey } from './model.ts'

export interface CarPoint { key: SensorKey; x: number; y: number; visible: boolean }

export interface CarSceneOptions {
  canvas: HTMLCanvasElement
  reducedMotion: boolean
  /** Phones and small screens: no shadow map, fewer polygons. */
  low: boolean
  /** Called after each drawn frame with the screen position of every sensor, in CSS pixels. */
  onFrame(points: CarPoint[], first: boolean): void
  /** Called when a click on the canvas should clear the selection. */
  onClear?(): void
  onLost?(): void
}

export interface CarScene {
  focus(key: SensorKey | null): void
  setXray(on: boolean): void
  reset(): void
  nudge(azimuth: number, elevation: number): void
  setActive(on: boolean): void
  dispose(): void
}

export function webglAvailable(): boolean {
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
  } catch {
    return false
  }
}

const HOME = { azimuth: 0.74, elevation: 0.27, target: new THREE.Vector3(0.02, 0, 0.36) }
/** Camera placement that shows each sensor clearly: azimuth, elevation, distance. */
const VIEWS: Record<SensorKey, [number, number, number]> = {
  'wheel-speed': [-0.62, 0.36, 1.75],
  'load-cell': [-1.05, 0.34, 1.7],
  imu: [2.3, 0.62, 2.2],
  'suspension-travel': [2.45, 0.56, 1.8]
}
const FOV = 30

function environment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x040405)
  const used: { dispose(): void }[] = []
  const panel = (w: number, h: number, position: [number, number, number], intensity: number, colour = 0xffffff) => {
    const material = new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide })
    material.color.multiplyScalar(intensity)
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material)
    mesh.position.set(...position)
    mesh.up.set(1, 0, 0)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
    used.push(mesh.geometry, material)
  }
  panel(9, 5, [0, 0, 7], 5.5)
  panel(4, 6, [7, 5, 2.6], 3.4)
  panel(3, 5, [-7, -4, 2.2], 1.8, 0xbfd3ff)
  panel(10, 0.6, [0, -8, 0.7], 1.3, 0xffd9c2)
  panel(10, 0.5, [8, 0, 0.5], 1.1)
  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.03, 0.1, 40)
  generator.dispose()
  for (const item of used) item.dispose()
  return target
}

export function createCarScene(options: CarSceneOptions): CarScene {
  const { canvas, reducedMotion, low } = options
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.enabled = !low
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60)
  camera.up.set(0, 0, 1)
  const disposables: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { disposables.push(item); return item }

  const env = keep(environment(renderer))
  scene.environment = env.texture
  scene.environmentIntensity = 0.9

  const key = new THREE.DirectionalLight(0xffffff, 2.3)
  key.position.set(3.2, 3.8, 5.6)
  key.castShadow = !low
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -2.7, right: 2.7, top: 2.7, bottom: -2.7, near: 1, far: 16 })
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.02
  const fill = new THREE.HemisphereLight(0xdfe6f0, 0x141518, 0.5)
  fill.position.set(0, 0, 1)
  const rim = new THREE.DirectionalLight(0xbfd3ff, 1.5)
  rim.position.set(-4, -3.6, 2.4)
  scene.add(key, fill, rim)

  const model = createCarModel(low)
  scene.add(model.root)

  // Ground: shadow catcher, soft contact patch, grid, turntable ring and dimension lines without numbers.
  const ground = new THREE.Group()
  if (!low) {
    const catcher = new THREE.Mesh(keep(new THREE.PlaneGeometry(10, 10)), keep(new THREE.ShadowMaterial({ opacity: 0.42 })))
    catcher.receiveShadow = true
    ground.add(catcher)
  }
  const blob = document.createElement('canvas')
  blob.width = 256; blob.height = 128
  const paint = blob.getContext('2d')!
  const gradient = paint.createRadialGradient(128, 64, 6, 128, 64, 126)
  gradient.addColorStop(0, 'rgba(0,0,0,0.85)'); gradient.addColorStop(0.55, 'rgba(0,0,0,0.42)'); gradient.addColorStop(1, 'rgba(0,0,0,0)')
  paint.save(); paint.scale(1, 0.5); paint.fillStyle = gradient; paint.fillRect(0, 0, 256, 256); paint.restore()
  const contact = new THREE.Mesh(keep(new THREE.PlaneGeometry(4.6, 2.5)), keep(new THREE.MeshBasicMaterial({ map: keep(new THREE.CanvasTexture(blob)), transparent: true, depthWrite: false, opacity: low ? 0.8 : 0.55 })))
  contact.position.set(0.08, 0, 0.002)
  ground.add(contact)

  const lines: number[] = [], shades: number[] = []
  const tint = new THREE.Color(0x4a515a)
  const extent = 4, step = 0.25, cells = Math.round(extent / step)
  const fade = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x, y) / (extent * 0.98)) ** 1.5
  for (let i = -cells; i <= cells; i++) {
    for (let j = -cells; j < cells; j++) {
      for (const [ax, ay, bx, by] of [[i * step, j * step, i * step, (j + 1) * step], [j * step, i * step, (j + 1) * step, i * step]]) {
        lines.push(ax, ay, 0.001, bx, by, 0.001)
        for (const [px, py] of [[ax, ay], [bx, by]]) {
          const k = fade(px, py) * (i % 4 === 0 ? 1 : 0.42)
          shades.push(tint.r * k, tint.g * k, tint.b * k)
        }
      }
    }
  }
  const gridGeometry = keep(new THREE.BufferGeometry())
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
  gridGeometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3))
  ground.add(new THREE.LineSegments(gridGeometry, keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))))

  const marks: number[] = []
  const seg = (ax: number, ay: number, bx: number, by: number) => marks.push(ax, ay, 0.003, bx, by, 0.003)
  const ringRadius = 2.42
  for (let k = 0; k < 144; k++) {
    const a = (k / 144) * Math.PI * 2, b = ((k + 1) / 144) * Math.PI * 2
    seg(Math.cos(a) * ringRadius, Math.sin(a) * ringRadius, Math.cos(b) * ringRadius, Math.sin(b) * ringRadius)
    if (k % 2 === 0) {
      const inner = ringRadius - (k % 12 === 0 ? 0.11 : 0.045)
      seg(Math.cos(a) * inner, Math.sin(a) * inner, Math.cos(a) * ringRadius, Math.sin(a) * ringRadius)
    }
  }
  // Wheelbase along the left side, track across the front. No values: the proportions are illustrative.
  seg(-0.75, 1.0, 0.8, 1.0); seg(-0.75, 0.76, -0.75, 1.07); seg(0.8, 0.76, 0.8, 1.07)
  seg(-0.79, 0.96, -0.71, 1.04); seg(0.76, 0.96, 0.84, 1.04)
  seg(1.86, -0.6, 1.86, 0.6); seg(1.08, -0.6, 1.93, -0.6); seg(1.08, 0.6, 1.93, 0.6)
  seg(1.82, -0.64, 1.9, -0.56); seg(1.82, 0.56, 1.9, 0.64)
  const markGeometry = keep(new THREE.BufferGeometry())
  markGeometry.setAttribute('position', new THREE.Float32BufferAttribute(marks, 3))
  ground.add(new THREE.LineSegments(markGeometry, keep(new THREE.LineBasicMaterial({ color: 0xf2f1ed, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false }))))
  scene.add(ground)

  // Hotspot markers. They draw over the bodywork so a sensor inside the car is still marked.
  const keys = Object.keys(model.anchors) as SensorKey[]
  const dotGeometry = keep(new THREE.SphereGeometry(0.017, 16, 12))
  const haloGeometry = keep(new THREE.RingGeometry(0.036, 0.042, 40))
  const dotMaterial = keep(new THREE.MeshBasicMaterial({ color: 0xff4025, toneMapped: false, depthTest: false, transparent: true }))
  const halos = keys.map(name => {
    const material = keep(new THREE.MeshBasicMaterial({ color: 0xff4025, toneMapped: false, depthTest: false, transparent: true, opacity: 0.8, side: THREE.DoubleSide }))
    const dot = new THREE.Mesh(dotGeometry, dotMaterial)
    const halo = new THREE.Mesh(haloGeometry, material)
    dot.renderOrder = 10; halo.renderOrder = 10
    dot.castShadow = halo.castShadow = false
    model.anchors[name].add(dot)
    scene.add(halo)
    return { name, halo, material }
  })

  // Orbit state. The goal is eased towards, which also gives the drag its inertia.
  const now = { azimuth: HOME.azimuth - 0.5, elevation: HOME.elevation, distance: 6, target: HOME.target.clone() }
  const goal = { azimuth: HOME.azimuth, elevation: HOME.elevation, distance: 6, target: HOME.target.clone() }
  let width = 1, height = 1, aspect = 1
  let focused: SensorKey | null = null, manualXray = false, xray = 0
  let dragging = false, spin = 0, idle = 0, dirty = true, first = true
  let active = false, lost = false, frame = 0, last = 0, clock = 0
  const fit = (base: number, span: number) => Math.max(base, span / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * aspect))
  const world = new THREE.Vector3(), ndc = new THREE.Vector3()

  const resize = () => {
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return
    width = box.width; height = box.height; aspect = width / height
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 2))
    renderer.setSize(width, height, false)
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    if (!focused) goal.distance = fit(4.7, 3.75)
    dirty = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  const apply = () => {
    const c = Math.cos(now.elevation)
    camera.position.set(now.target.x + now.distance * c * Math.cos(now.azimuth), now.target.y + now.distance * c * Math.sin(now.azimuth), now.target.z + now.distance * Math.sin(now.elevation))
    camera.lookAt(now.target)
  }

  const draw = (time: number) => {
    if (active) frame = requestAnimationFrame(draw)
    const dt = Math.min(0.05, (time - last) / 1000 || 0.016)
    last = time
    clock += dt
    if (!dragging) {
      idle += dt
      if (Math.abs(spin) > 0.002) { goal.azimuth += spin * dt; spin *= Math.exp(-dt * 3) }
      else if (!reducedMotion && !focused && idle > 1.4) goal.azimuth += 0.1 * dt
    }
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.4)
    const before = now.azimuth + now.elevation + now.distance + now.target.x + xray
    now.azimuth += (goal.azimuth - now.azimuth) * k
    now.elevation += (goal.elevation - now.elevation) * k
    now.distance += (goal.distance - now.distance) * k
    now.target.lerp(goal.target, k)
    const wanted = focused || manualXray ? 1 : 0
    xray += (wanted - xray) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 6))
    if (Math.abs(wanted - xray) < 0.002) xray = wanted
    const moved = Math.abs(now.azimuth + now.elevation + now.distance + now.target.x + xray - before) > 1e-5
    if (reducedMotion && !moved && !dirty) return
    dirty = false

    for (const { material, opacity } of model.shell) {
      const see = xray > 0.002
      if (material.transparent !== see) { material.transparent = see; material.depthWrite = !see; material.needsUpdate = true }
      material.opacity = 1 + (opacity - 1) * xray
    }
    apply()
    const pulse = reducedMotion ? 0 : (Math.sin(clock * 2.6) + 1) / 2
    const points: CarPoint[] = []
    for (const { name, halo, material } of halos) {
      model.anchors[name].getWorldPosition(world)
      halo.position.copy(world)
      halo.quaternion.copy(camera.quaternion)
      const reach = camera.position.distanceTo(world) / 3.2
      const on = focused === name
      halo.scale.setScalar(reach * (on ? 1.5 : 1 + pulse * 0.35))
      material.opacity = on ? 1 : 0.85 - pulse * 0.45
      ndc.copy(world).project(camera)
      points.push({ key: name, x: (ndc.x * 0.5 + 0.5) * width, y: (-ndc.y * 0.5 + 0.5) * height, visible: ndc.z < 1 && Math.abs(ndc.x) < 1.02 && Math.abs(ndc.y) < 1.02 })
    }
    renderer.render(scene, camera)
    options.onFrame(points, first)
    first = false
  }

  const setActive = (on: boolean) => {
    if (lost || on === active) return
    active = on
    cancelAnimationFrame(frame)
    if (on) { last = performance.now(); dirty = true; frame = requestAnimationFrame(draw) }
  }

  const focus = (name: SensorKey | null) => {
    focused = name
    idle = 0; spin = 0; dirty = true
    if (name) {
      const [azimuth, elevation, distance] = VIEWS[name]
      model.anchors[name].getWorldPosition(goal.target)
      const turn = Math.atan2(Math.sin(azimuth - now.azimuth), Math.cos(azimuth - now.azimuth))
      goal.azimuth = now.azimuth + turn
      goal.elevation = elevation
      goal.distance = fit(distance, 1.5)
    } else {
      goal.target.copy(HOME.target)
      goal.elevation = HOME.elevation
      goal.distance = fit(4.7, 3.75)
    }
  }

  let lastX = 0, lastY = 0, lastMove = 0, travel = 0
  const down = (event: PointerEvent) => {
    dragging = true; travel = 0; spin = 0; idle = 0
    lastX = event.clientX; lastY = event.clientY; lastMove = event.timeStamp
    canvas.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent) => {
    if (!dragging) return
    const dx = event.clientX - lastX, dy = event.clientY - lastY
    const dt = Math.max(0.008, (event.timeStamp - lastMove) / 1000)
    lastX = event.clientX; lastY = event.clientY; lastMove = event.timeStamp
    travel += Math.abs(dx) + Math.abs(dy)
    goal.azimuth -= dx * 0.0058
    goal.elevation = THREE.MathUtils.clamp(goal.elevation + dy * 0.004, 0.05, 1.12)
    spin = reducedMotion ? 0 : THREE.MathUtils.clamp((-dx * 0.0058) / dt, -4, 4)
    dirty = true
  }
  const up = (event: PointerEvent) => {
    if (!dragging) return
    dragging = false; idle = 0
    if (event.type === 'pointerup' && travel < 5) { spin = 0; options.onClear?.() }
  }
  const keydown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [0.22, 0], ArrowRight: [-0.22, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[event.key]
    if (step) { event.preventDefault(); nudge(step[0], step[1]) }
    else if (event.key === 'Home') { event.preventDefault(); reset() }
  }
  const nudge = (azimuth: number, elevation: number) => {
    goal.azimuth += azimuth
    goal.elevation = THREE.MathUtils.clamp(goal.elevation + elevation, 0.05, 1.12)
    idle = 0; spin = 0; dirty = true
  }
  const reset = () => {
    manualXray = false
    focus(null)
    const turn = Math.atan2(Math.sin(HOME.azimuth - now.azimuth), Math.cos(HOME.azimuth - now.azimuth))
    goal.azimuth = now.azimuth + turn
  }
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true; active = false
    cancelAnimationFrame(frame)
    options.onLost?.()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('keydown', keydown)
  canvas.addEventListener('webglcontextlost', onLost)

  resize()
  now.distance = goal.distance * (reducedMotion ? 1 : 1.18)
  if (reducedMotion) now.azimuth = goal.azimuth

  return {
    focus,
    setXray(on) { manualXray = on; dirty = true },
    reset,
    nudge,
    setActive,
    dispose() {
      active = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('keydown', keydown)
      canvas.removeEventListener('webglcontextlost', onLost)
      model.dispose()
      for (const item of disposables) item.dispose()
      renderer.dispose()
    }
  }
}
