// Day 03 opening scene. A sensor sits still on a bench while its position
// estimate runs away from it along a distance scale.
//
// This is a simulation of e_v = b t and e_x = ½ b t² from src/sim/drift.ts for
// a hypothetical constant bias. It is not measured sensor performance. The
// sensor is the conceptual model from the homepage.
//
// World frame: right handed, z up. The estimate drifts along +x. The track is
// a scale drawing: SCALE scene units stand for one metre of error. The sensor
// itself is not drawn to that scale.

import * as THREE from 'three'
import { createImuModel, type ImuModel, type ImuQuality } from '../imu/model.ts'
import { createStudio, type Studio } from '../imu/studio.ts'
import { positionError, velocityError } from '../../sim/drift.ts'
import './drift.css'

const BIAS = 0.01 // m/s², the hypothetical bias quoted in the lesson
const DURATION = 300 // s
const PLAY_SECONDS = 8 // real seconds for the whole run
const HOLD_SECONDS = 2.8 // pause at the end before the run repeats
const MARKS = [60, 120, 300] // s, the checkpoints of the 2D figure
const END = positionError(BIAS, DURATION) // m
const TRACK = 100 // scene units that stand for END metres
const SCALE = TRACK / END
const DRAWN = END + 50 // m of scale drawn, so the track visibly continues
const FOV = 30
const MIN_DISTANCE = 15
const VERMILION = 0xff4025
const BONE = 0xf2f1ed

const deg = THREE.MathUtils.degToRad
const lerp = THREE.MathUtils.lerp
const clamp = THREE.MathUtils.clamp
const UP = new THREE.Vector3(0, 0, 1)
const breathe = () => new Promise<void>(resolve => setTimeout(resolve, 0))

interface Label { element: HTMLElement; at: THREE.Vector3; shift: string; shown: () => boolean }

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const reduced = options.reducedMotion
  const canvas = document.createElement('canvas')
  canvas.className = 'drift-canvas'
  canvas.dataset.cursor = 'drag'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label',
    `Simulation in three dimensions. A sensor sits still on a bench at 0 metres. Its estimated position, drawn as a red outline, accelerates away along a distance scale and is ${END} metres away after ${DURATION} seconds.`)

  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  } catch {
    throw new Error('WebGL is not available')
  }
  renderer.setClearColor(0x000000, 0)
  THREE.Object3D.DEFAULT_UP.set(0, 0, 1)

  const ui = document.createElement('div')
  ui.className = 'drift-ui'
  ui.innerHTML = `
    <dl class="drift-readouts">
      <div><dt>Elapsed</dt><dd data-t></dd></div>
      <div class="imu"><dt>Velocity error</dt><dd data-v></dd></div>
      <div class="est"><dt>Position error</dt><dd data-x></dd></div>
    </dl>
    <div class="drift-labels" aria-hidden="true"></div>
    <div class="drift-controls">
      <button type="button" class="drift-play" data-state="paused"${reduced ? ' hidden' : ''}>
        <svg class="play" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.2v9.6L11 6z"/></svg>
        <svg class="pause" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1.5h3v9H2zM7 1.5h3v9H7z"/></svg>
        <span>Play</span>
      </button>
      <label class="drift-scrub"><span>Time</span><input type="range" min="0" max="${DURATION}" step="1" value="0"></label>
      <output class="drift-time"></output>
      <span class="drift-speed"${reduced ? ' hidden' : ''}>${DURATION} s in ${PLAY_SECONDS} s</span>
    </div>`
  host.classList.add('drift-scene')
  host.append(canvas, ui)

  const find = <T extends HTMLElement>(selector: string) => ui.querySelector<T>(selector)!
  const outT = find('[data-t]'), outV = find('[data-v]'), outX = find('[data-x]')
  const play = find<HTMLButtonElement>('.drift-play'), playText = find('.drift-play span')
  const scrub = find<HTMLInputElement>('.drift-scrub input'), scrubOut = find('.drift-time')
  const labelLayer = find('.drift-labels')
  const write = (element: HTMLElement, text: string) => { if (element.textContent !== text) element.textContent = text }

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x090a0b, 70, 340)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 700)
  const owned: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { owned.push(item); return item }
  const listeners = new AbortController()
  const signal = listeners.signal

  // ------------------------------------------------------------ state
  let t = reduced ? DURATION : 0
  let playing = !reduced
  let hold = 0
  let ready = false, disposed = false, visible = true, frame = 0, last = 0
  let width = 1, height = 1
  let model: ImuModel | undefined, studio: Studio | undefined
  let cameraX = positionError(BIAS, t) * SCALE
  let alpha = 1
  const parallax = new THREE.Vector2(), parallaxTarget = new THREE.Vector2()
  const orbit = { az: 0, el: 0 }, orbitTarget = { az: 0, el: 0 }
  const inset = { top: 0.3, bottom: 0.3, left: 0.07, right: 0.07 }
  const labels: Label[] = []
  let advance: (seconds: number, snap: boolean) => void = () => {}

  function addLabel(text: string, kind: string, at: THREE.Vector3, shift: string, shown: () => boolean = () => true) {
    const element = document.createElement('span')
    element.className = `drift-label ${kind}`
    element.textContent = text
    labelLayer.append(element)
    const label = { element, at, shift, shown }
    labels.push(label)
    return label
  }

  // ------------------------------------------------------------ camera
  // The camera looks along the track from behind the sensor and backs away just
  // far enough to hold both the sensor and the estimate inside the clear part of the frame.
  const fit = { distance: 22, across: 0, lift: 0 }
  const spheres = [
    { centre: new THREE.Vector3(0, 0, -0.9), radius: 3.9 }, // the sensor
    { centre: new THREE.Vector3(0, 0, -0.5), radius: 3.3 }, // the estimate
    { centre: new THREE.Vector3(0, 0, 4.6), radius: 0.5 } // room for the label above it
  ]
  const toCamera = new THREE.Vector3(), forward = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3()
  const eye = new THREE.Vector3(), offset = new THREE.Vector3(), aim = new THREE.Vector3()

  function frameCamera(azimuth: number, elevation: number, x: number) {
    spheres[1].centre.x = x
    spheres[2].centre.x = x
    const flat = Math.cos(elevation)
    toCamera.set(flat * Math.cos(azimuth), flat * Math.sin(azimuth), Math.sin(elevation))
    forward.copy(toCamera).negate()
    right.crossVectors(forward, UP).normalize()
    up.crossVectors(right, forward)
    const tanV = Math.tan(deg(FOV) / 2), tanH = tanV * camera.aspect
    const x0 = -1 + inset.left, x1 = 1 - inset.right, y0 = -1 + inset.bottom, y1 = 1 - inset.top
    const place = () => eye.copy(spheres[0].centre).addScaledVector(forward, -fit.distance).addScaledVector(right, fit.across).addScaledVector(up, fit.lift)
    for (let i = 0; i < 10; i++) {
      place()
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      let zMinX = 1, zMaxX = 1, zMinY = 1, zMaxY = 1
      for (const sphere of spheres) {
        offset.copy(sphere.centre).sub(eye)
        const z = Math.max(0.5, offset.dot(forward))
        const nx = offset.dot(right) / (z * tanH), ny = offset.dot(up) / (z * tanV)
        const rx = sphere.radius / (z * tanH), ry = sphere.radius / (z * tanV)
        if (nx - rx < minX) { minX = nx - rx; zMinX = z }
        if (nx + rx > maxX) { maxX = nx + rx; zMaxX = z }
        if (ny - ry < minY) { minY = ny - ry; zMinY = z }
        if (ny + ry > maxY) { maxY = ny + ry; zMaxY = z }
      }
      const scale = Math.max((maxX - minX) / (x1 - x0), (maxY - minY) / (y1 - y0))
      fit.distance = Math.max(MIN_DISTANCE, fit.distance * (1 + (scale - 1) * 0.6))
      fit.across += ((maxX + minX) / 2 - (x1 + x0) / 2) * tanH * 2 / (1 / zMinX + 1 / zMaxX) * 0.7
      fit.lift += ((maxY + minY) / 2 - (y1 + y0) / 2) * tanV * 2 / (1 / zMinY + 1 / zMaxY) * 0.7
    }
    place()
    camera.position.copy(eye)
    camera.up.copy(UP)
    camera.lookAt(aim.copy(eye).add(forward))
    camera.updateMatrixWorld()
  }

  const projected = new THREE.Vector3()
  function placeLabels() {
    for (const label of labels) {
      projected.copy(label.at).project(camera)
      const inside = projected.z < 1 && Math.abs(projected.x) < 1.02 && Math.abs(projected.y) < 1.02
      label.element.classList.toggle('off', !(inside && label.shown()))
      const x = (projected.x * 0.5 + 0.5) * width, y = (-projected.y * 0.5 + 0.5) * height
      label.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${label.shift}`
    }
  }

  // ------------------------------------------------------------ controls
  function syncReadouts() {
    const position = positionError(BIAS, t)
    write(outT, `${t.toFixed(0)} s`)
    write(outV, `${velocityError(BIAS, t).toFixed(2)} m/s`)
    write(outX, `${position.toFixed(1)} m`)
    write(scrubOut, `${t.toFixed(0)} s`)
    const whole = String(Math.round(t))
    if (scrub.value !== whole) scrub.value = whole
    scrub.setAttribute('aria-valuetext', `${whole} seconds, position error ${position.toFixed(1)} metres`)
  }
  function syncPlay() {
    const text = playing ? 'Pause' : t >= DURATION ? 'Replay' : 'Play'
    play.dataset.state = playing ? 'playing' : 'paused'
    write(playText, text)
    play.setAttribute('aria-label', `${text} the drift`)
  }
  function renderNow() {
    if (!ready || disposed) return
    advance(0, true)
    renderer.render(scene, camera)
  }
  play.addEventListener('click', () => {
    if (playing) playing = false
    else {
      if (t >= DURATION) t = 0
      hold = 0
      playing = true
    }
    syncPlay()
    start()
  }, { signal })
  scrub.addEventListener('input', () => {
    playing = false
    t = Number(scrub.value)
    syncPlay()
    syncReadouts()
    if (reduced) renderNow()
  }, { signal })

  // Drag turns the view a little. Vertical swipes on a touch screen still scroll the page.
  let dragging = false, dragX = 0, dragY = 0
  canvas.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    dragging = true
    dragX = event.clientX
    dragY = event.clientY
    canvas.setPointerCapture(event.pointerId)
  }, { signal })
  canvas.addEventListener('pointermove', event => {
    if (dragging) {
      orbitTarget.az = clamp(orbitTarget.az - deg((event.clientX - dragX) * 0.22), deg(-30), deg(30))
      orbitTarget.el = clamp(orbitTarget.el + deg((event.clientY - dragY) * 0.14), deg(-9), deg(16))
      dragX = event.clientX
      dragY = event.clientY
      if (reduced) renderNow()
    } else if (!reduced && event.pointerType === 'mouse') {
      const box = canvas.getBoundingClientRect()
      parallaxTarget.set(((event.clientX - box.left) / box.width - 0.5) * 2, ((event.clientY - box.top) / box.height - 0.5) * 2)
    }
  }, { signal })
  const release = () => { dragging = false }
  canvas.addEventListener('pointerup', release, { signal })
  canvas.addEventListener('pointercancel', release, { signal })
  canvas.addEventListener('pointerleave', () => parallaxTarget.set(0, 0), { signal })
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); stop() }, { signal })

  // ------------------------------------------------------------ loop
  function tick(now: number) {
    frame = requestAnimationFrame(tick)
    const seconds = Math.min(0.05, last ? (now - last) / 1000 : 0)
    last = now
    if (playing) {
      if (t < DURATION) {
        t = Math.min(DURATION, t + seconds * DURATION / PLAY_SECONDS)
        if (t >= DURATION) hold = HOLD_SECONDS
      } else {
        hold -= seconds
        if (hold <= 0) t = 0
      }
      syncReadouts()
    }
    advance(seconds, false)
    renderer.render(scene, camera)
  }
  function start() {
    if (frame || !ready || disposed || reduced || !visible || document.hidden) return
    last = 0
    frame = requestAnimationFrame(tick)
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  const watcher = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting
    if (visible) start()
    else stop()
  }, { rootMargin: '80px' })
  watcher.observe(host)
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()), { signal })

  function resize() {
    width = Math.max(1, host.clientWidth)
    height = Math.max(1, host.clientHeight)
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 2))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const narrow = width < 520
    inset.top = Math.min(0.56, 2 * (narrow ? 84 : 78) / height + 0.05)
    inset.bottom = Math.min(0.5, 2 * (narrow ? 50 : 56) / height + 0.05)
    inset.left = inset.right = narrow ? 0.1 : 0.07
    if (reduced || !frame) renderNow()
  }
  const sizer = new ResizeObserver(resize)
  sizer.observe(host)

  // ------------------------------------------------------------ build
  async function build() {
    await breathe()
    if (disposed) return
    const quality: ImuQuality = host.clientWidth >= 700 && !matchMedia('(pointer: coarse)').matches ? 'high' : 'low'
    model = createImuModel(quality)
    scene.add(model.root)
    await breathe()
    if (disposed) return
    studio = createStudio(renderer, scene, quality)
    const ground = studio.groundZ + 0.006
    await breathe()
    if (disposed) return

    const line = (color: number, opacity: number, fog = true) =>
      keep(new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, fog }))

    // The distance scale: a tick every 10 m, longer at 50 m and 100 m.
    const ticks: number[] = []
    for (let metres = 0; metres <= DRAWN; metres += 10) {
      const x = metres * SCALE
      const half = metres === 0 ? 4.9 : metres % 100 === 0 ? 3 : metres % 50 === 0 ? 2.2 : 1.4
      ticks.push(x, -half, ground, x, half, ground)
    }
    const tickPositions = new THREE.Float32BufferAttribute(ticks, 3)
    const tickGeometry = keep(new THREE.BufferGeometry()).setAttribute('position', tickPositions)
    scene.add(new THREE.LineSegments(tickGeometry, line(BONE, 0.36)))
    // The same ticks again in vermilion, drawn only as far as the estimate has travelled.
    const wakeGeometry = keep(new THREE.BufferGeometry()).setAttribute('position', tickPositions)
    wakeGeometry.setDrawRange(2, 0)
    scene.add(new THREE.LineSegments(wakeGeometry, line(VERMILION, 0.9)))

    const rails: number[] = []
    for (const y of [-3.4, 0, 3.4]) rails.push(0, y, ground, DRAWN * SCALE, y, ground)
    const railGeometry = keep(new THREE.BufferGeometry()).setAttribute('position', new THREE.Float32BufferAttribute(rails, 3))
    scene.add(new THREE.LineSegments(railGeometry, line(BONE, 0.16)))

    const laneLength = DRAWN * SCALE
    const laneGeometry = keep(new THREE.PlaneGeometry(laneLength, 6.8))
    const lane = new THREE.Mesh(laneGeometry, keep(new THREE.MeshBasicMaterial({ color: BONE, transparent: true, opacity: 0.028, depthWrite: false, toneMapped: false })))
    lane.position.set(laneLength / 2, 0, ground - 0.002)
    lane.renderOrder = -1
    scene.add(lane)

    // True position: a ring on the bench around the sensor. It never moves.
    const ringGeometry = keep(new THREE.RingGeometry(4.34, 4.42, 96))
    const ring = new THREE.Mesh(ringGeometry, keep(new THREE.MeshBasicMaterial({ color: BONE, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })))
    ring.position.z = ground
    scene.add(ring)

    // The estimate: an outline of the same enclosure, without the parts inside it.
    const ghost = new THREE.Group()
    ghost.scale.setScalar(1.012)
    const edgeMaterial = line(VERMILION, 0.92, false)
    const fillMaterial = keep(new THREE.MeshBasicMaterial({
      color: VERMILION, transparent: true, opacity: 0.08, depthWrite: false, toneMapped: false, fog: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    }))
    model.root.updateMatrixWorld(true)
    model.root.traverse(object => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      for (let parent = mesh.parent; parent; parent = parent.parent) if (parent.name === 'board' || parent.name === 'seal') return
      const edges = new THREE.LineSegments(keep(new THREE.EdgesGeometry(mesh.geometry, 28)), edgeMaterial)
      const fill = new THREE.Mesh(mesh.geometry, fillMaterial)
      for (const copy of [edges, fill]) {
        copy.matrixAutoUpdate = false
        copy.matrix.copy(mesh.matrixWorld)
        ghost.add(copy)
      }
    })
    scene.add(ghost)

    // A soft point of light keeps the estimate readable when it is far down the track.
    const glowCanvas = document.createElement('canvas')
    glowCanvas.width = glowCanvas.height = 128
    const context = glowCanvas.getContext('2d')!
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.35)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
    const glowMaterial = keep(new THREE.SpriteMaterial({
      map: keep(new THREE.CanvasTexture(glowCanvas)), color: VERMILION, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: false, toneMapped: false, fog: false
    }))
    const glow = new THREE.Sprite(glowMaterial)
    glow.scale.set(0.075, 0.075, 1)
    glow.position.set(0, 0, -0.6)
    ghost.add(glow)

    // The line that ties the estimate to the sensor it belongs to.
    const tetherPositions = new THREE.Float32BufferAttribute([0, 0, ground + 0.004, 0, 0, ground + 0.004], 3)
    const tetherGeometry = keep(new THREE.BufferGeometry()).setAttribute('position', tetherPositions)
    const tetherMaterial = line(VERMILION, 0.95, false)
    const tether = new THREE.Line(tetherGeometry, tetherMaterial)
    tether.frustumCulled = false
    scene.add(tether)

    // Checkpoints from the lesson: a gate across the track at each, raised as the estimate passes.
    const gateMaterial = line(VERMILION, 0.95, false)
    const gates = MARKS.map(seconds => {
      const metres = positionError(BIAS, seconds), x = metres * SCALE
      const geometry = keep(new THREE.BufferGeometry()).setAttribute('position',
        new THREE.Float32BufferAttribute([x, -3.4, ground, x, 3.4, ground, x, 3.4, ground, x, 3.4, 3.3], 3))
      const gate = new THREE.LineSegments(geometry, gateMaterial)
      scene.add(gate)
      addLabel(`${metres} m at ${seconds} s`, 'mark', new THREE.Vector3(x, 3.4, 3.4), 'translate(7px, -50%)', () => t >= seconds)
      return { gate, seconds }
    })
    for (let metres = 100; metres < END; metres += 100) {
      addLabel(`${metres} m`, 'scale', new THREE.Vector3(metres * SCALE, -3.5, ground), 'translate(-50%, 5px)')
    }
    addLabel('True position 0 m', 'true', new THREE.Vector3(-0.6, -5.3, ground), 'translate(-50%, 6px)')
    const estimate = addLabel('', 'est', new THREE.Vector3(0, 0, 3.6), 'translate(-100%, -100%) translate(-34px, -4px)', () => alpha > 0.5)

    advance = (seconds, snap) => {
      const metres = positionError(BIAS, t), x = metres * SCALE
      const ease = (rate: number) => (snap ? 1 : 1 - Math.exp(-seconds * rate))
      cameraX += (x - cameraX) * ease(7)
      parallax.lerp(parallaxTarget, ease(5))
      orbit.az += (orbitTarget.az - orbit.az) * ease(9)
      orbit.el += (orbitTarget.el - orbit.el) * ease(9)
      // The outline fades just before the run repeats and returns on top of the sensor.
      alpha += ((playing && t >= DURATION && hold < 0.45 ? 0 : 1) - alpha) * ease(12)

      const far = Math.sqrt(clamp(cameraX / TRACK, 0, 1))
      ghost.position.x = x
      edgeMaterial.opacity = 0.92 * alpha
      fillMaterial.opacity = 0.08 * alpha
      glowMaterial.opacity = alpha * (0.12 + 0.5 * far)
      tetherMaterial.opacity = 0.95 * alpha
      tetherPositions.setX(1, x)
      tetherPositions.needsUpdate = true
      wakeGeometry.setDrawRange(2, 2 * Math.floor(metres / 10))
      for (const { gate, seconds: at } of gates) gate.visible = t >= at
      estimate.at.x = x
      write(estimate.element, `Estimate ${metres.toFixed(1)} m`)

      frameCamera(
        deg(lerp(-146, -153, far)) - parallax.x * deg(3.5) + orbit.az,
        deg(lerp(22, 17, far)) + parallax.y * deg(2.2) + orbit.el,
        cameraX
      )
      placeLabels()
    }

    ready = true
    resize()
    syncReadouts()
    syncPlay()
    advance(0, true)
    studio.update(renderer, scene, model.root)
    renderer.render(scene, camera)
    host.classList.add('ready')
    start()
  }
  void build().catch(() => { /* The scene stays empty and the caption below still explains the figure. */ })

  return {
    dispose() {
      if (disposed) return
      disposed = true
      stop()
      watcher.disconnect()
      sizer.disconnect()
      listeners.abort()
      for (const item of owned) item.dispose()
      model?.dispose()
      studio?.dispose()
      renderer.dispose()
      canvas.remove()
      ui.remove()
      host.classList.remove('drift-scene', 'ready')
    }
  }
}
