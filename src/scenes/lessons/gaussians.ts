// The Day 02 opening scene. One Kalman update from the lesson's worked example,
// drawn as a landscape: velocity across, probability density up, and earlier
// updates receding into depth. Every number comes from the scalar equations below.

import * as THREE from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import './gaussians.css'

// The worked example in content/day-02/index.md. The 2D figure in
// src/figures/index.ts shows the same case. The values are hypothetical.
const V_PREVIOUS = 15.0 // m/s
const ACCELERATION = 4.0 // m/s²
const STEP = 0.1 // s
const P_PREVIOUS = 0.09 // (m/s)²
const Q = 0.01 // (m/s)²
const R_EXAMPLE = 0.15 // (m/s)²
const READING = 15.9 // m/s

const V_PREDICTED = V_PREVIOUS + ACCELERATION * STEP
const P_PREDICTED = P_PREVIOUS + Q

/** The scalar Kalman correction for a wheel reading with variance r. */
function correct(r: number) {
  const gain = P_PREDICTED / (P_PREDICTED + r)
  return { gain, mean: V_PREDICTED + gain * (READING - V_PREDICTED), variance: (1 - gain) * P_PREDICTED }
}
const density = (v: number, mean: number, variance: number) =>
  Math.exp(-((v - mean) ** 2) / (2 * variance)) / Math.sqrt(2 * Math.PI * variance)

// The slider works in standard deviation. Its default position is the lesson's R.
const SIGMA_DEFAULT = Math.sqrt(R_EXAMPLE).toFixed(2)
const SIGMA_MIN = 0.2, SIGMA_MAX = 0.8
const variance = (sigma: string) => (sigma === SIGMA_DEFAULT ? R_EXAMPLE : Number(sigma) ** 2)

// Layout of the landscape, in world units. The velocity range matches the 2D figure.
const V_MIN = 14.3, V_MAX = 17.0
const WIDTH = 10
const SAMPLES = 136
const THICK = 0.22
const SLOT = 1.3
const GHOSTS = 6
const GAIN_Z = 2.5
const worldX = (v: number) => (v - (V_MIN + V_MAX) / 2) * (WIDTH / (V_MAX - V_MIN))
const sampleV = (i: number) => V_MIN + (i / (SAMPLES - 1)) * (V_MAX - V_MIN)

// One update, in seconds: predict, measure, correct, hold, recede.
const CYCLE = 11
const HOLD = 8
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const span = (t: number, from: number, to: number) => { const x = clamp01((t - from) / (to - from)); return x * x * (3 - 2 * x) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const ghostLevel = (slot: number) => 0.4 * 0.64 ** slot

/** One distribution: a translucent extruded fin with a bright edge. */
class Fin {
  readonly group = new THREE.Group()
  readonly peak = new THREE.Vector3()
  private readonly positions = new Float32Array(SAMPLES * 4 * 3)
  private readonly colors = new Float32Array(SAMPLES * 4 * 4)
  private readonly geometry = new THREE.BufferGeometry()
  private readonly fill: THREE.MeshBasicMaterial
  private readonly mirror?: THREE.MeshBasicMaterial
  private readonly edgeGeometry = new LineGeometry()
  private readonly edge: LineMaterial
  private readonly glow?: THREE.SpriteMaterial
  private readonly sprite?: THREE.Sprite
  private readonly dropGeometry?: THREE.BufferGeometry
  private readonly drop?: THREE.LineBasicMaterial

  constructor(color: THREE.Color, glowMap: THREE.Texture, lines: LineMaterial[], front: boolean) {
    const index: number[] = []
    const flat = new Float32Array(SAMPLES * 3)
    for (let i = 0; i < SAMPLES; i++) {
      const x = worldX(sampleV(i))
      for (let corner = 0; corner < 4; corner++) {
        const p = (i * 4 + corner) * 3
        this.positions[p] = x
        this.positions[p + 2] = corner < 2 ? THICK / 2 : -THICK / 2
        const c = (i * 4 + corner) * 4
        this.colors[c] = color.r; this.colors[c + 1] = color.g; this.colors[c + 2] = color.b
      }
      flat[i * 3] = x
      flat[i * 3 + 2] = THICK / 2
      if (i < SAMPLES - 1) {
        const a = i * 4, b = a + 4
        // Front face, top strip, back face.
        index.push(a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2, a + 1, b + 2, a + 2, a + 3, a + 2, b + 2, a + 3, b + 2, b + 3)
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4))
    this.geometry.setIndex(index)
    const glass = { vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide }
    this.fill = new THREE.MeshBasicMaterial(glass)
    const body = new THREE.Mesh(this.geometry, this.fill)
    body.frustumCulled = false
    this.group.add(body)

    this.edgeGeometry.setPositions(flat)
    this.edge = new LineMaterial({ color, linewidth: front ? 2.6 : 1.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
    lines.push(this.edge)
    const outline = new Line2(this.edgeGeometry, this.edge)
    outline.frustumCulled = false
    this.group.add(outline)

    if (front) {
      // A faint reflection on the bench, the glow at the peak and the line down to the scale.
      this.mirror = new THREE.MeshBasicMaterial(glass)
      const reflection = new THREE.Mesh(this.geometry, this.mirror)
      reflection.scale.y = -0.2
      reflection.frustumCulled = false
      this.group.add(reflection)
      this.glow = new THREE.SpriteMaterial({ map: glowMap, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
      this.sprite = new THREE.Sprite(this.glow)
      this.group.add(this.sprite)
      this.dropGeometry = new THREE.BufferGeometry()
      this.dropGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
      this.drop = new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
      const line = new THREE.Line(this.dropGeometry, this.drop)
      line.frustumCulled = false
      this.group.add(line)
    }
  }

  /** Shapes the fin as a normal distribution. `rise` is 0 to 1, `unit` is world height per unit density. */
  shape(mean: number, spread: number, rise: number, unit: number) {
    const top = density(mean, mean, spread)
    const segments = (this.edgeGeometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data
    const line = segments.array as Float32Array
    for (let i = 0; i < SAMPLES; i++) {
      const d = density(sampleV(i), mean, spread)
      const h = d * unit * rise
      this.positions[i * 12 + 4] = h
      this.positions[i * 12 + 7] = h
      const lit = (d / top) ** 1.3
      this.colors[i * 16 + 3] = 0.012 + 0.03 * lit
      this.colors[i * 16 + 7] = 0.03 + 0.27 * lit
      this.colors[i * 16 + 11] = 0.02 + 0.15 * lit
      this.colors[i * 16 + 15] = 0.008
      if (i > 0) line[(i - 1) * 6 + 4] = h
      if (i < SAMPLES - 1) line[i * 6 + 1] = h
    }
    this.geometry.getAttribute('position').needsUpdate = true
    this.geometry.getAttribute('color').needsUpdate = true
    segments.needsUpdate = true
    this.peak.set(worldX(mean), top * unit * rise, THICK / 2)
    if (this.sprite) {
      this.sprite.position.copy(this.peak)
      this.sprite.scale.setScalar(0.4 + 0.85 * rise)
    }
    if (this.dropGeometry) {
      const drop = this.dropGeometry.getAttribute('position') as THREE.BufferAttribute
      drop.setXYZ(0, this.peak.x, 0, THICK / 2)
      drop.setXYZ(1, this.peak.x, this.peak.y, THICK / 2)
      drop.needsUpdate = true
    }
    this.group.visible = rise > 0.002
  }

  /** `level` is the overall brightness. `ghost` runs from 0 for the live slice to 1 for a past one. */
  fade(level: number, ghost: number) {
    this.fill.opacity = level * mix(1, 0.5, ghost)
    this.edge.opacity = level * mix(1, 0.8, ghost)
    if (this.mirror) this.mirror.opacity = level * 0.16 * (1 - ghost)
    if (this.glow) this.glow.opacity = level * 0.5 * (1 - ghost)
    if (this.drop) this.drop.opacity = level * 0.55 * (1 - ghost)
  }

  dispose() {
    this.geometry.dispose()
    this.edgeGeometry.dispose()
    this.dropGeometry?.dispose()
    for (const material of [this.fill, this.edge, this.mirror, this.glow, this.drop]) material?.dispose()
  }
}

/** One filter step: prediction, wheel reading and corrected estimate. */
class Slice {
  readonly group = new THREE.Group()
  readonly prediction: Fin
  readonly reading: Fin
  readonly estimate: Fin
  /** Wheel reading variance this slice was drawn with. */
  r = R_EXAMPLE

  constructor(colors: { prediction: THREE.Color; reading: THREE.Color; estimate: THREE.Color }, glowMap: THREE.Texture, lines: LineMaterial[], front: boolean) {
    this.prediction = new Fin(colors.prediction, glowMap, lines, front)
    this.reading = new Fin(colors.reading, glowMap, lines, front)
    this.estimate = new Fin(colors.estimate, glowMap, lines, front)
    this.group.add(this.prediction.group, this.reading.group, this.estimate.group)
  }

  /** The finished update for this slice's variance. */
  settle(unit: number) {
    const result = correct(this.r)
    this.prediction.shape(V_PREDICTED, P_PREDICTED, 1, unit)
    this.reading.shape(READING, this.r, 1, unit)
    this.estimate.shape(result.mean, result.variance, 1, unit)
  }

  fade(level: number, ghost: number) {
    this.prediction.fade(level, ghost)
    this.reading.fade(level, ghost)
    this.estimate.fade(level, ghost)
  }

  dispose() {
    this.prediction.dispose()
    this.reading.dispose()
    this.estimate.dispose()
  }
}

function glowTexture(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,255,255,0.9)')
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.42)')
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.1)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const probe = document.createElement('canvas')
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('WebGL is not available')
  const reduced = options.reducedMotion

  // ---------- Markup ----------
  const root = document.createElement('div')
  root.className = 'kalman'
  root.toggleAttribute('data-still', options.reducedMotion)
  const example = correct(R_EXAMPLE)
  root.innerHTML = `
    <canvas data-cursor="drag" role="img" aria-label="3D view of one Kalman filter update on a velocity axis. The prediction at ${V_PREDICTED.toFixed(1)} metres per second and the wheel reading at ${READING.toFixed(1)} combine into a narrower estimate at ${example.mean.toFixed(1)}. Earlier updates recede into the distance. Drag sideways to turn the view."></canvas>
    <div class="kalman-labels" aria-hidden="true"></div>
    <div class="kalman-readouts" role="group" aria-label="Result of the update">
      <p class="kalman-title">Worked example from this lesson</p>
      <dl>
        <div><dt>Gain K</dt><dd><output data-out="gain"></output></dd></div>
        <div><dt>Estimate</dt><dd><output data-out="mean"></output><small> m/s</small></dd></div>
        <div><dt>Estimate σ</dt><dd><output data-out="sigma"></output><small> m/s</small></dd></div>
      </dl>
    </div>
    <div class="kalman-control">
      <label for="kalman-noise">Wheel noise σ <output data-out="noise" for="kalman-noise"></output></label>
      <input type="range" id="kalman-noise" min="${SIGMA_MIN}" max="${SIGMA_MAX}" step="0.01" value="${SIGMA_DEFAULT}">
      <button type="button">Reset</button>
    </div>
    <ol class="kalman-steps" aria-hidden="true"><li>Predict</li><li>Measure</li><li>Correct</li></ol>`
  host.append(root)
  const canvas = root.querySelector('canvas')!
  const labelLayer = root.querySelector<HTMLElement>('.kalman-labels')!
  const out = (name: string) => root.querySelector<HTMLOutputElement>(`[data-out="${name}"]`)!
  const outputs = { gain: out('gain'), mean: out('mean'), sigma: out('sigma'), noise: out('noise') }
  const slider = root.querySelector<HTMLInputElement>('input')!
  const reset = root.querySelector<HTMLButtonElement>('button')!
  const steps = [...root.querySelectorAll<HTMLElement>('.kalman-steps li')]

  const label = (text: string, kind: string) => {
    const element = document.createElement('span')
    element.className = `kalman-label ${kind}`
    element.textContent = text
    labelLayer.append(element)
    return element
  }
  const ticks: [HTMLElement, number][] = []
  for (let v = 14.5; v <= V_MAX + 0.001; v += 0.5) ticks.push([label(v.toFixed(1), 'tick'), v])
  const axisLabel = label('Forward velocity (m/s)', 'axis')
  const depthLabel = label('Earlier updates', 'depth')
  const names = { prediction: label('', 'prediction'), reading: label('', 'reading'), estimate: label('', 'estimate'), gain: label('', 'gain') }
  const ends = [label('0', 'end'), label('1', 'end')]

  // ---------- Renderer and scene ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1.6, 0.5, 120)

  const style = getComputedStyle(root)
  const token = (name: string, fallback: string) => new THREE.Color(style.getPropertyValue(name).trim() || fallback)
  const colors = { prediction: token('--axis-z', '#6aa7f5'), reading: token('--amber', '#e9a23b'), estimate: token('--accent', '#ff4025') }
  const lines: LineMaterial[] = []
  const glowMap = glowTexture()
  const disposables: { dispose(): void }[] = [glowMap]

  const front = new Slice(colors, glowMap, lines, true)
  const ghosts = Array.from({ length: GHOSTS }, () => new Slice(colors, glowMap, lines, false))
  scene.add(front.group)
  for (const ghost of ghosts) scene.add(ghost.group)

  // The velocity scale on the bench, with rails that fade into depth.
  const far = -(GHOSTS + 0.4) * SLOT
  const grid: number[] = [], shade: number[] = []
  const rule = (x1: number, z1: number, x2: number, z2: number, c1: number, c2 = c1) => { grid.push(x1, 0, z1, x2, 0, z2); shade.push(c1, c1, c1, c2, c2, c2) }
  for (let i = 0; i <= Math.round((V_MAX - V_MIN) * 10); i++) {
    const v = V_MIN + i / 10
    const x = worldX(v)
    const major = Math.round(v * 10) % 5 === 0
    rule(x, 0.5, x, major ? 0.84 : 0.64, major ? 0.7 : 0.34)
    if (major) rule(x, 0.5, x, far, 0.17, 0)
  }
  rule(-WIDTH / 2, 0.5, WIDTH / 2, 0.5, 0.42)
  for (let k = 1; k <= GHOSTS; k++) rule(-WIDTH / 2, -k * SLOT, WIDTH / 2, -k * SLOT, 0.26 * 0.7 ** k)
  const gridGeometry = new THREE.BufferGeometry()
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3))
  gridGeometry.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3))
  const gridMaterial = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  scene.add(new THREE.LineSegments(gridGeometry, gridMaterial))
  disposables.push(gridGeometry, gridMaterial)

  const baseGeometry = new LineGeometry()
  baseGeometry.setPositions([-WIDTH / 2, 0, THICK / 2, WIDTH / 2, 0, THICK / 2])
  const baseMaterial = new LineMaterial({ color: 0xffffff, linewidth: 1.6, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  lines.push(baseMaterial)
  scene.add(new Line2(baseGeometry, baseMaterial))
  disposables.push(baseGeometry, baseMaterial)

  // The gain bar: 0 at the prediction, 1 at the wheel reading, with a marker at K.
  const x0 = worldX(V_PREDICTED), x1 = worldX(READING)
  const barGeometry = new THREE.BufferGeometry()
  barGeometry.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, GAIN_Z, x1, 0, GAIN_Z, x0, 0, GAIN_Z - 0.14, x0, 0, GAIN_Z + 0.14, x1, 0, GAIN_Z - 0.14, x1, 0, GAIN_Z + 0.14], 3))
  const barMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  scene.add(new THREE.LineSegments(barGeometry, barMaterial))
  const markerGeometry = new THREE.SphereGeometry(0.09, 24, 16)
  const markerMaterial = new THREE.MeshBasicMaterial({ color: colors.estimate, transparent: true, depthTest: false })
  const marker = new THREE.Mesh(markerGeometry, markerMaterial)
  scene.add(marker)
  const haloMaterial = new THREE.SpriteMaterial({ map: glowMap, color: colors.estimate, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  const halo = new THREE.Sprite(haloMaterial)
  halo.scale.setScalar(0.7)
  scene.add(halo)
  const linkGeometry = new THREE.BufferGeometry()
  linkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
  const linkMaterial = new THREE.LineBasicMaterial({ color: colors.estimate, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
  const link = new THREE.Line(linkGeometry, linkMaterial)
  link.frustumCulled = false
  scene.add(link)
  disposables.push(barGeometry, barMaterial, markerGeometry, markerMaterial, haloMaterial, linkGeometry, linkMaterial)

  // ---------- State ----------
  let width = 1, height = 1
  let compact = false
  let unit = 2.1 // world height per unit of probability density
  let distance = 15, elevation = 0.26, restYaw = -0.3
  const target = new THREE.Vector3(0, 1.3, -1.7)
  let targetR = variance(slider.value)
  let r = targetR
  let clock = 3.9 // the first cycle opens with both sources in place and the estimate about to rise
  let cycle = 0
  let last = 0
  let dragYaw = 0, dragPitch = 0
  let lookX = 0, lookY = 0, easedX = 0, easedY = 0
  let visible = true
  let running = false
  let queued = 0

  for (const ghost of ghosts) ghost.r = R_EXAMPLE

  function fit() {
    width = Math.max(1, host.clientWidth)
    height = Math.max(1, host.clientHeight)
    compact = width < 560
    root.toggleAttribute('data-compact', compact)
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 2))
    renderer.setSize(width, height, false)
    const aspect = width / height
    // A wide stage looks along the bench. A square one looks down on it, so depth fills the height.
    const square = clamp01((1.6 - aspect) / 0.6)
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    distance = Math.max((WIDTH / 2 + mix(1.5, 0.9, square)) / (half * aspect), 13)
    elevation = THREE.MathUtils.degToRad(mix(15, 24, square))
    restYaw = THREE.MathUtils.degToRad(mix(-17, -11, square))
    unit = mix(2.15, 2.2, square)
    target.set(mix(0.55, 0.2, square), mix(1.05, 0.7, square), mix(-1.7, -1.9, square))
    for (const material of lines) material.resolution.set(width, height)
    for (const ghost of ghosts) ghost.settle(unit)
  }

  const projected = new THREE.Vector3()
  function place(element: HTMLElement, x: number, y: number, z: number, alpha = 1) {
    projected.set(x, y, z).project(camera)
    element.style.transform = `translate(${(((projected.x + 1) / 2) * width).toFixed(1)}px,${(((1 - projected.y) / 2) * height).toFixed(1)}px)`
    element.style.opacity = alpha.toFixed(2)
  }

  function draw(t: number) {
    // Stage of the update at time t in the cycle.
    const appear = span(t, 0, 0.6)
    const slide = span(t, 0.5, 2.2)
    const measured = span(t, 2.5, 3.9)
    const corrected = span(t, 4.2, 6.2)
    const recede = span(t, 9, CYCLE)
    const result = correct(r)
    const predictedMean = mix(V_PREVIOUS, V_PREDICTED, slide)

    front.prediction.shape(predictedMean, mix(P_PREVIOUS, P_PREDICTED, slide), appear, unit)
    front.reading.shape(READING, r, measured, unit)
    front.estimate.shape(result.mean, result.variance, corrected, unit)
    front.group.position.z = -recede * SLOT
    front.fade(mix(1, ghostLevel(0), recede), recede)
    ghosts.forEach((ghost, k) => {
      ghost.group.position.z = -(k + 1 + recede) * SLOT
      ghost.fade(ghostLevel(k + recede) * (k === GHOSTS - 1 ? 1 - recede : 1), 1)
    })

    const live = 1 - recede
    const markerV = mix(V_PREDICTED, result.mean, corrected)
    marker.position.set(worldX(markerV), 0, GAIN_Z)
    halo.position.copy(marker.position)
    barMaterial.opacity = 0.7 * measured * live
    markerMaterial.opacity = measured * live
    haloMaterial.opacity = 0.7 * corrected * live
    linkMaterial.opacity = 0.5 * corrected * live
    const linkPoints = linkGeometry.getAttribute('position') as THREE.BufferAttribute
    linkPoints.setXYZ(0, marker.position.x, 0, GAIN_Z)
    linkPoints.setXYZ(1, worldX(result.mean), 0, THICK / 2)
    linkPoints.needsUpdate = true

    // Camera: a resting angle, what the reader dragged, and a little parallax.
    const yaw = restYaw + dragYaw + easedX * 0.07
    const pitch = elevation + dragPitch - easedY * 0.035
    camera.position.set(
      target.x + distance * Math.sin(yaw) * Math.cos(pitch),
      target.y + distance * Math.sin(pitch),
      target.z + distance * Math.cos(yaw) * Math.cos(pitch))
    camera.lookAt(target)
    camera.updateMatrixWorld()

    // Labels follow their anchors.
    for (const [element, v] of ticks) place(element, worldX(v), 0, 0.84)
    place(axisLabel, WIDTH / 2, 0, 1.55, 0.9)
    place(depthLabel, -WIDTH / 2, 0, far, 0.7)
    names.prediction.textContent = `Prediction ${predictedMean.toFixed(1)}`
    names.reading.textContent = `Wheel reading ${READING.toFixed(1)}`
    names.estimate.textContent = `Estimate ${result.mean.toFixed(2)}`
    names.gain.textContent = `K = ${result.gain.toFixed(2)}`
    const z = THICK / 2 - recede * SLOT
    // The two sources are named beside their outer flanks, clear of the overlap in the middle.
    // On a narrow stage they sit above their peaks instead, where there is room.
    const predictedSigma = Math.sqrt(mix(P_PREVIOUS, P_PREDICTED, slide))
    const flank = compact ? 0 : 1.7, lift = compact ? 1 : 0.5
    place(names.prediction, worldX(predictedMean - flank * predictedSigma), front.prediction.peak.y * lift, z, appear * live)
    // A wide reading would push its name off the stage, so it stops short and rides above the curve.
    const readingV = Math.min(READING + flank * Math.sqrt(r), 16.5)
    const readingY = Math.max(front.reading.peak.y * lift, density(readingV, READING, r) * unit * measured + 0.3)
    place(names.reading, worldX(readingV), readingY, z, measured * live)
    place(names.estimate, front.estimate.peak.x, front.estimate.peak.y, z, corrected * live)
    place(names.gain, marker.position.x, 0, GAIN_Z, measured * live)
    place(ends[0]!, x0, 0, GAIN_Z, 0.8 * measured * live)
    place(ends[1]!, x1, 0, GAIN_Z, 0.8 * measured * live)

    const step = reduced ? -1 : t < 2.5 ? 0 : t < 4.2 ? 1 : t < 9 ? 2 : -1
    steps.forEach((element, i) => element.classList.toggle('on', i === step))

    renderer.render(scene, camera)
  }

  function readouts() {
    const result = correct(targetR)
    outputs.gain.textContent = result.gain.toFixed(2)
    outputs.mean.textContent = result.mean.toFixed(2)
    outputs.sigma.textContent = Math.sqrt(result.variance).toFixed(2)
    outputs.noise.textContent = `${Math.sqrt(targetR).toFixed(2)} m/s`
    slider.setAttribute('aria-valuetext', `${Math.sqrt(targetR).toFixed(2)} metres per second`)
  }

  function frame(now: number) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
    last = now
    clock += dt
    r += (targetR - r) * (1 - Math.exp(-dt * 7))
    easedX += (lookX - easedX) * (1 - Math.exp(-dt * 5))
    easedY += (lookY - easedY) * (1 - Math.exp(-dt * 5))
    const turn = Math.floor(clock / CYCLE)
    if (turn !== cycle) {
      // The finished update joins the earlier ones, and the oldest drops off the far end.
      cycle = turn
      for (let k = GHOSTS - 1; k > 0; k--) ghosts[k]!.r = ghosts[k - 1]!.r
      ghosts[0]!.r = r
      for (const ghost of ghosts) ghost.settle(unit)
    }
    draw(clock % CYCLE)
  }

  /** With reduced motion nothing moves by itself: the finished example is drawn when something changes. */
  function still() {
    if (queued) return
    queued = requestAnimationFrame(() => {
      queued = 0
      r = targetR
      draw(HOLD)
    })
  }

  function schedule() {
    const should = !reduced && visible && document.visibilityState === 'visible'
    if (should === running) return
    running = should
    last = 0
    renderer.setAnimationLoop(should ? frame : null)
  }

  // ---------- Input ----------
  const onInput = () => { targetR = variance(slider.value); readouts(); if (reduced) still() }
  const onReset = () => { slider.value = SIGMA_DEFAULT; onInput() }
  slider.addEventListener('input', onInput)
  reset.addEventListener('click', onReset)

  let dragging = false, startX = 0, startY = 0, fromYaw = 0, fromPitch = 0
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    dragging = true
    startX = event.clientX; startY = event.clientY; fromYaw = dragYaw; fromPitch = dragPitch
    canvas.setPointerCapture(event.pointerId)
    root.classList.add('dragging')
  }
  const onMove = (event: PointerEvent) => {
    if (dragging) {
      dragYaw = THREE.MathUtils.clamp(fromYaw - ((event.clientX - startX) / width) * 1.6, -0.55, 0.75)
      if (event.pointerType !== 'touch') dragPitch = THREE.MathUtils.clamp(fromPitch + ((event.clientY - startY) / height) * 0.8, -0.14, 0.3)
      if (reduced) still()
    } else if (event.pointerType === 'mouse' && !reduced) {
      const box = root.getBoundingClientRect()
      lookX = ((event.clientX - box.left) / box.width) * 2 - 1
      lookY = ((event.clientY - box.top) / box.height) * 2 - 1
    }
  }
  const onUp = (event: PointerEvent) => {
    if (!dragging) return
    dragging = false
    root.classList.remove('dragging')
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  }
  const onLeave = () => { lookX = 0; lookY = 0 }
  canvas.addEventListener('pointerdown', onDown)
  root.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)
  root.addEventListener('pointerleave', onLeave)

  const resize = new ResizeObserver(() => { fit(); if (reduced || !running) still() })
  resize.observe(host)
  const watch = new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting); schedule() }, { rootMargin: '80px' })
  watch.observe(host)
  const onVisibility = () => schedule()
  document.addEventListener('visibilitychange', onVisibility)

  fit()
  readouts()
  draw(reduced ? HOLD : clock % CYCLE)
  schedule()

  return {
    dispose() {
      renderer.setAnimationLoop(null)
      cancelAnimationFrame(queued)
      resize.disconnect()
      watch.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      slider.removeEventListener('input', onInput)
      reset.removeEventListener('click', onReset)
      canvas.removeEventListener('pointerdown', onDown)
      root.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      root.removeEventListener('pointerleave', onLeave)
      front.dispose()
      for (const ghost of ghosts) ghost.dispose()
      for (const item of disposables) item.dispose()
      renderer.dispose()
      root.remove()
    }
  }
}
