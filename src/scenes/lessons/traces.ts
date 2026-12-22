// Day 01 opening scene, "Lock-up". A wheel rolls on a moving road beside a
// chart of the lesson's own synthetic run. The road follows the true velocity
// and the wheel follows the wheel speed trace, so when the wheel locks under
// braking it stops turning while the road keeps moving.
//
// Every number comes from the Day 01 velocity model with its "Combined sensor
// errors" preset, the same run as the static figure this scene replaces. The
// scene is a pure function of time, so scrubbing and reduced motion both work.

import * as THREE from 'three'
// @ts-ignore The model is plain JavaScript owned by the Day 01 lesson.
import { presets, simulate } from '../../../content/day-01/media/model.js'
import './traces.css'

interface Sample { t: number; truth: number; imu: number; wheel: number; v: number }
type Series = 'truth' | 'imu' | 'wheel' | 'v'

const DURATION = 12             // s, length of the synthetic run
const HOLD = 1.6                // s, rest on the finished chart before the loop restarts
const V_LOW = -5, V_HIGH = 45   // m/s, the range of the static figure
// Wheel rotation in radians per metre travelled. A real wheel turns far too
// fast to read, so wheel and road are slowed by the same factor.
const VISUAL_RATE = 0.28
const COLORS: Record<Series, number> = { truth: 0xf2f1ed, imu: 0x6aa7f5, wheel: 0xe9a23b, v: 0xff4025 }
const DEPTH: Record<Series, number> = { truth: 0.02, imu: 0.24, wheel: 0.46, v: 0.68 }
const FOV = 28

interface Layout {
  wheel: THREE.Vector3
  x0: number; width: number; y0: number; height: number; z: number
  target: THREE.Vector3; boxW: number; boxH: number; az: number; el: number
  /** Size of the wheel, and where its status flag sits relative to the hub. */
  scale: number; flag: [number, number, number, number]
}
const WIDE: Layout = {
  wheel: new THREE.Vector3(-3.2, 1, 0.75),
  x0: -1.25, width: 7.4, y0: 0.4, height: 3.45, z: -1.3,
  target: new THREE.Vector3(0.9, 1.9, 0), boxW: 12.7, boxH: 5.9, az: -0.2, el: 0.1,
  scale: 1.5, flag: [0, 1.22, 0.5, 1]
}
const TALL: Layout = {
  wheel: new THREE.Vector3(0, 1, 0.95),
  x0: -2.75, width: 5.5, y0: 2.75, height: 2.3, z: -1.4,
  target: new THREE.Vector3(0, 2.78, 0), boxW: 6.7, boxH: 7.3, az: -0.16, el: 0.09,
  scale: 1.2, flag: [0, 0.84, 0.5, 0.5]
}

function prepare() {
  const samples = simulate(presets[5].slice(1) as [number, number, number, number, number, number, number]).samples as unknown as Sample[]
  const n = samples.length
  const angle = new Float32Array(n), road = new Float32Array(n), brake = new Float32Array(n), raw = new Float32Array(n), slip = new Float32Array(n)
  let heat = 0, hottest = 0
  for (let i = 1; i < n; i++) {
    const a = samples[i - 1], b = samples[i], dt = b.t - a.t
    angle[i] = angle[i - 1] + VISUAL_RATE * Math.max(0, (a.wheel + b.wheel) / 2) * dt
    road[i] = road[i - 1] + VISUAL_RATE * (a.truth + b.truth) / 2 * dt
    // Braking effort with a little lag, used only to light the disc.
    heat += dt * (Math.max(0, (a.truth - b.truth) / dt) * 0.5 - heat * 1.5)
    brake[i] = heat
    hottest = Math.max(hottest, heat)
    raw[i] = b.truth > 1 ? (b.wheel - b.truth) / b.truth : 0
  }
  let lockIndex = 0, gap = 0
  for (let i = 0; i < n; i++) {
    brake[i] /= hottest || 1
    let sum = 0, count = 0
    for (let j = Math.max(0, i - 12); j <= Math.min(n - 1, i + 12); j++) { sum += raw[j]; count++ }
    slip[i] = sum / count
    const open = samples[i].truth - samples[i].wheel
    if (samples[i].t > 9 && open > gap) { gap = open; lockIndex = i }
  }
  return { samples, angle, road, brake, slip, lockTime: samples[lockIndex].t }
}

const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k) }

function softTexture(inner: string, outer: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(48, 48, 2, 48, 48, 48)
  g.addColorStop(0, inner); g.addColorStop(1, outer)
  c.fillStyle = g
  c.fillRect(0, 0, 96, 96)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** A small studio for reflections: dark, with three soft strip lights. */
function studio(renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 256
  const c = canvas.getContext('2d')!
  const sky = c.createLinearGradient(0, 0, 0, 256)
  sky.addColorStop(0, '#1b1d20'); sky.addColorStop(0.5, '#08090a'); sky.addColorStop(1, '#020202')
  c.fillStyle = sky
  c.fillRect(0, 0, 512, 256)
  const box = (x: number, y: number, w: number, h: number, colour: string) => {
    c.filter = 'blur(6px)'; c.fillStyle = colour; c.fillRect(x, y, w, h); c.filter = 'none'
  }
  box(40, 18, 250, 30, '#ffffff')       // overhead strip
  box(300, 70, 26, 96, '#ffe9d2')       // warm key
  box(118, 78, 16, 80, '#b9d4ff')       // cool rim
  box(410, 96, 60, 14, '#8e949b')       // low fill
  const map = new THREE.CanvasTexture(canvas)
  map.mapping = THREE.EquirectangularReflectionMapping
  map.colorSpace = THREE.SRGBColorSpace
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromEquirectangular(map)
  map.dispose(); pmrem.dispose()
  return target
}

function tube(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material) {
  const length = from.distanceTo(to)
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 14), material)
  mesh.position.copy(from).add(to).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
  return mesh
}

function buildWheel() {
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9, metalness: 0, side: THREE.DoubleSide })
  const barrel = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.42, metalness: 1, side: THREE.DoubleSide })
  const alu = new THREE.MeshStandardMaterial({ color: 0xb7bbc0, roughness: 0.3, metalness: 1 })
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1f23, roughness: 0.46, metalness: 0.85 })
  const steel = new THREE.MeshStandardMaterial({ color: 0x858a90, roughness: 0.38, metalness: 1, emissive: 0xff5a14, emissiveIntensity: 0 })
  const accent = new THREE.MeshStandardMaterial({ color: 0xff4025, roughness: 0.36, metalness: 0.85 })
  const paint = new THREE.MeshBasicMaterial({ color: 0xd8d7d1, side: THREE.DoubleSide })
  const chalk = new THREE.MeshBasicMaterial({ color: 0xe9a23b, side: THREE.DoubleSide })

  const spin = new THREE.Group()    // turns with the wheel
  const fixed = new THREE.Group()   // caliper, upright and suspension links
  const axial = (geometry: THREE.BufferGeometry) => geometry.rotateX(Math.PI / 2)

  // Slick tyre: a lathe profile with rounded shoulders.
  const profile = new THREE.SplineCurve([
    [0.63, -0.33], [0.7, -0.4], [0.82, -0.43], [0.93, -0.4], [0.985, -0.32], [1, -0.2], [1, 0.2],
    [0.985, 0.32], [0.93, 0.4], [0.82, 0.43], [0.7, 0.4], [0.63, 0.33]
  ].map(([r, a]) => new THREE.Vector2(r, a))).getPoints(40)
  spin.add(new THREE.Mesh(axial(new THREE.LatheGeometry(profile, 96)), rubber))

  // Marks that make the rotation readable: a sidewall arc, a chalk tick and a line across the tread.
  const arc = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.838, 40, 1, 0.25, 0.95), paint)
  arc.position.z = 0.438
  const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.04), chalk)
  tick.position.set(Math.cos(3.7) * 0.84, Math.sin(3.7) * 0.84, 0.436)
  tick.rotation.z = 3.7
  const tread = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.012, 0.56), paint)
  tread.position.y = 1.001
  const tread2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.3), chalk)
  tread2.position.set(Math.cos(-0.6) * 1.001, Math.sin(-0.6) * 1.001, 0)
  tread2.rotation.z = -0.6 - Math.PI / 2
  spin.add(arc, tick, tread, tread2)

  // Rim: barrel, two bright lips, five pairs of spokes, hub and centre nut.
  spin.add(new THREE.Mesh(axial(new THREE.CylinderGeometry(0.6, 0.6, 0.68, 72, 1, true)), barrel))
  for (const z of [-0.335, 0.335]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.632, 0.021, 12, 80), alu)
    lip.position.z = z
    spin.add(lip)
  }
  const shape = new THREE.Shape()
  shape.moveTo(0.1, -0.05); shape.lineTo(0.606, -0.028); shape.lineTo(0.606, 0.028); shape.lineTo(0.1, 0.05); shape.closePath()
  const spokeGeometry = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 })
  for (let k = 0; k < 5; k++) for (const side of [-0.2, 0.2]) {
    const spoke = new THREE.Mesh(spokeGeometry, alu)
    spoke.rotation.z = k * Math.PI * 2 / 5 + side
    spoke.position.z = 0.17
    spin.add(spoke)
  }
  const hub = new THREE.Mesh(axial(new THREE.CylinderGeometry(0.17, 0.2, 0.11, 40)), alu)
  hub.position.z = 0.2
  const nut = new THREE.Mesh(axial(new THREE.CylinderGeometry(0.085, 0.085, 0.09, 6)), accent)
  nut.position.z = 0.285
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.09, 8), chalk)
  valve.position.set(0, -0.55, 0.26)
  spin.add(hub, nut, valve)

  // Brake disc with drilled holes. It lights up with braking effort.
  const ring = new THREE.Shape()
  ring.absarc(0, 0, 0.5, 0, Math.PI * 2, false)
  const bore = new THREE.Path()
  bore.absarc(0, 0, 0.215, 0, Math.PI * 2, true)
  ring.holes.push(bore)
  for (let k = 0; k < 24; k++) {
    const a = k * Math.PI * 2 / 24, r = k % 2 ? 0.31 : 0.415
    const hole = new THREE.Path()
    hole.absarc(Math.cos(a) * r, Math.sin(a) * r, 0.02, 0, Math.PI * 2, true)
    ring.holes.push(hole)
  }
  const disc = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: 0.036, bevelEnabled: false, curveSegments: 28 }), steel)
  disc.position.z = -0.02
  const bell = new THREE.Mesh(axial(new THREE.CylinderGeometry(0.215, 0.215, 0.16, 36)), dark)
  bell.position.z = 0.08
  spin.add(disc, bell)

  // Caliper, upright and suspension links stay still.
  const caliper = new THREE.Group()
  caliper.add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.2), dark))
  for (const x of [-0.09, 0.09]) {
    const piston = new THREE.Mesh(axial(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 20)), alu)
    piston.position.set(x, 0, 0.105)
    caliper.add(piston)
  }
  const at = 2.5
  caliper.position.set(Math.cos(at) * 0.41, Math.sin(at) * 0.41, 0)
  caliper.rotation.z = at + Math.PI / 2
  const upright = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.96, 0.1), dark)
  upright.position.z = -0.3
  const axle = new THREE.Mesh(axial(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 24)), dark)
  axle.position.z = -0.12
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  fixed.add(caliper, upright, axle,
    tube(p(0, 0.42, -0.33), p(-0.75, 0.52, -2.7), 0.026, dark), tube(p(0, 0.42, -0.33), p(0.8, 0.5, -2.7), 0.026, dark),
    tube(p(0, -0.4, -0.33), p(-0.85, -0.3, -2.7), 0.026, dark), tube(p(0, -0.4, -0.33), p(0.9, -0.32, -2.7), 0.026, dark),
    tube(p(0.05, -0.3, -0.38), p(0.2, 0.95, -2.5), 0.02, alu))

  return { spin, fixed, steel }
}

const ROAD_VERTEX = `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const ROAD_FRAGMENT = `
uniform float uOffset;
varying vec2 vP;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float band(float d, float w, float aa) { return 1.0 - smoothstep(w, w + aa, abs(d)); }
void main() {
  float x = vP.x + uOffset;
  float aa = fwidth(vP.y) * 1.5, ax = fwidth(x) * 1.5;
  float grain = hash(floor(vec2(x, vP.y) * 22.0));
  vec3 col = vec3(0.05, 0.053, 0.058) + (grain - 0.5) * 0.026;
  col += (hash(vec2(floor(x * 0.4), floor(vP.y * 8.0))) - 0.5) * 0.014;
  float cell = fract(x / 2.4);
  float dash = band(vP.y + 1.08, 0.05, aa) * smoothstep(0.0, ax / 2.4, cell) * (1.0 - smoothstep(0.5, 0.5 + ax / 2.4, cell));
  float edge = band(vP.y - 1.7, 0.035, aa);
  col = mix(col, vec3(0.74, 0.73, 0.7), max(dash, edge) * 0.9);
  float kerb = smoothstep(1.96, 1.96 + aa, vP.y) * (1.0 - smoothstep(2.34, 2.34 + aa, vP.y));
  float block = smoothstep(0.5 - ax / 1.6, 0.5 + ax / 1.6, abs(fract(x / 1.6) - 0.5) * 2.0);
  col = mix(col, mix(vec3(0.6, 0.6, 0.58), vec3(0.62, 0.13, 0.07), block), kerb);
  col *= 1.0 - band(fract(x / 4.8) - 0.5, 0.004, ax / 4.8) * 0.4 * (1.0 - kerb);
  float alpha = (1.0 - smoothstep(5.0, 19.0, abs(vP.x))) * smoothstep(-2.6, -1.9, vP.y) * (1.0 - smoothstep(2.34, 2.6, vP.y));
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const reduced = options.reducedMotion
  const data = prepare()
  const { samples } = data
  const last = samples.length - 1

  const root = document.createElement('div')
  root.className = 'lt'
  const canvas = document.createElement('canvas')
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', 'Three dimensional scene of a racing wheel on a moving road, beside a chart of true velocity, wheel speed, the integrated IMU velocity and the fused estimate over twelve seconds. Under braking the wheel locks and stops turning while the road keeps moving. Wheel and road motion are slowed so that they stay visible. Drag to look around.')
  canvas.dataset.cursor = 'drag'
  root.append(canvas)

  // Throws when WebGL is unavailable. The loader then keeps the static figure.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x090a0b, 10, 20)
  const environment = studio(renderer)
  scene.environment = environment.texture
  scene.environmentIntensity = 1.5
  const camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 80)
  const key = new THREE.DirectionalLight(0xfff0de, 2.4)
  key.position.set(-5, 6, 8)
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.5)
  rim.position.set(6, 3.5, -6)
  scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x060606, 0.3))

  // ---- The wheel on its road ----
  const rig = new THREE.Group()
  const wheel = buildWheel()
  const hubGroup = new THREE.Group()
  hubGroup.position.y = 1
  hubGroup.add(wheel.spin, wheel.fixed)
  const roadMaterial = new THREE.ShaderMaterial({
    uniforms: { uOffset: { value: 0 } }, vertexShader: ROAD_VERTEX, fragmentShader: ROAD_FRAGMENT, transparent: true, depthWrite: false
  })
  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(44, 5.2), roadMaterial)
  roadMesh.rotation.x = -Math.PI / 2
  roadMesh.renderOrder = -2
  const shadowMap = softTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)')
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.7), new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, fog: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.004
  shadow.renderOrder = -1
  const puffMap = softTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)')
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffMap, color: 0xff6a1c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
  glow.scale.setScalar(1.7)
  glow.position.set(0, 1, 0.02)
  const PUFFS = 16
  const puffs: THREE.Sprite[] = []
  for (let k = 0; k < PUFFS; k++) {
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffMap, color: 0xb4b8bd, transparent: true, opacity: 0, depthWrite: false, fog: false }))
    puffs.push(puff)
  }
  rig.add(roadMesh, shadow, hubGroup, glow, ...puffs)
  scene.add(rig)

  // ---- The chart wall. Rebuilt when the layout switches between wide and tall. ----
  const wall = new THREE.Group()
  scene.add(wall)
  const labels = document.createElement('div')
  labels.className = 'lt-labels'
  labels.setAttribute('aria-hidden', 'true')
  root.append(labels)
  interface Label { el: HTMLElement; at: THREE.Vector3; ax: number; ay: number }
  let marks: Label[] = []
  const flag = document.createElement('span')
  flag.className = 'flag'
  const flagAt = new THREE.Vector3()

  const lineMaterial = (series: Series) => new THREE.MeshBasicMaterial({ color: COLORS[series], side: THREE.DoubleSide, toneMapped: false, fog: false, transparent: series === 'truth', opacity: series === 'truth' ? 0.85 : 1 })
  const curtainMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false })
  const ruleMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, fog: false })
  const baseMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.34, fog: false })
  const dashMaterial = new THREE.LineDashedMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, dashSize: 0.07, gapSize: 0.07, fog: false })
  const bandMaterial = new THREE.MeshBasicMaterial({ color: 0xe9a23b, transparent: true, opacity: 0.055, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide })
  const headMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, toneMapped: false, fog: false, side: THREE.DoubleSide })
  const dotGeometry = new THREE.SphereGeometry(0.055, 16, 12)
  const sharedMaterials: THREE.Material[] = [curtainMaterial, ruleMaterial, baseMaterial, dashMaterial, bandMaterial, headMaterial]
  const seriesMaterials = { truth: lineMaterial('truth'), imu: lineMaterial('imu'), wheel: lineMaterial('wheel'), v: lineMaterial('v') }

  let layout = WIDE
  let wallGeometries: THREE.BufferGeometry[] = []
  const drawn: { geometry: THREE.BufferGeometry }[] = []
  const dots = {} as Record<Series, THREE.Mesh>
  const head = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), headMaterial)
  const X = (t: number) => layout.x0 + t / DURATION * layout.width
  const Y = (v: number) => layout.y0 + (v - V_LOW) / (V_HIGH - V_LOW) * layout.height

  function label(text: string, x: number, y: number, z: number, ax: number, ay: number, className = '') {
    const el = document.createElement('span')
    el.textContent = text
    if (className) el.className = className
    labels.append(el)
    marks.push({ el, at: new THREE.Vector3(x, y, z), ax, ay })
  }

  function buildWall() {
    for (const geometry of wallGeometries) geometry.dispose()
    wallGeometries = []
    drawn.length = 0
    wall.clear()
    labels.replaceChildren()
    marks = []
    const keep = <T extends THREE.BufferGeometry>(geometry: T) => { wallGeometries.push(geometry); return geometry }
    const { z } = layout
    const top = layout.y0 + layout.height, right = layout.x0 + layout.width

    // Rules, baseline and phase boundaries.
    const rules: number[] = []
    for (let v = 10; v <= 40; v += 10) rules.push(layout.x0, Y(v), z, right, Y(v), z)
    for (let t = 2; t <= 12; t += 2) rules.push(X(t), layout.y0, z, X(t), layout.y0 + 0.07, z)
    wall.add(new THREE.LineSegments(keep(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rules, 3))), ruleMaterial))
    wall.add(new THREE.LineSegments(keep(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
      [layout.x0, Y(0), z, right, Y(0), z, layout.x0, layout.y0, z, layout.x0, top, z], 3))), baseMaterial))
    const bounds = new THREE.LineSegments(keep(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
      [X(4), layout.y0, z, X(4), top, z, X(9), layout.y0, z, X(9), top, z], 3))), dashMaterial)
    bounds.computeLineDistances()
    wall.add(bounds)

    // The two intervals in which the wheel slips, as set in the lesson's model.
    for (const [from, to] of [[0.45, 3.5], [9.1, 11.3]]) {
      const band = new THREE.Mesh(keep(new THREE.PlaneGeometry(X(to) - X(from), layout.height)), bandMaterial)
      band.position.set((X(from) + X(to)) / 2, layout.y0 + layout.height / 2, z - 0.01)
      wall.add(band)
    }

    // Each series: a line at its own depth and a curtain that falls to zero.
    const order: Series[] = ['truth', 'imu', 'wheel', 'v']
    for (const series of order) {
      const depth = z + DEPTH[series]
      const half = series === 'v' ? 0.026 : series === 'truth' ? 0.013 : 0.018
      const line = new Float32Array(samples.length * 6), index: number[] = []
      for (let i = 0; i <= last; i++) {
        const a = samples[Math.max(0, i - 1)], b = samples[Math.min(last, i + 1)]
        let nx = -(Y(b[series]) - Y(a[series])), ny = X(b.t) - X(a.t)
        const length = Math.hypot(nx, ny) || 1
        nx = nx / length * half; ny = ny / length * half
        const x = X(samples[i].t), y = Y(samples[i][series])
        line.set([x + nx, y + ny, depth, x - nx, y - ny, depth], i * 6)
        if (i < last) {
          // The true velocity is dashed: gaps keep their slots so that the draw range stays uniform.
          if (series === 'truth' && i % 14 >= 8) index.push(0, 0, 0, 0, 0, 0)
          else index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
        }
      }
      const geometry = keep(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(line, 3)))
      geometry.setIndex(index)
      const mesh = new THREE.Mesh(geometry, seriesMaterials[series])
      mesh.frustumCulled = false
      mesh.renderOrder = 2
      wall.add(mesh)
      drawn.push({ geometry })

      if (series !== 'truth') {
        const sheet = new Float32Array(samples.length * 6), tint = new Float32Array(samples.length * 6), sheetIndex: number[] = []
        const colour = new THREE.Color(COLORS[series]).multiplyScalar(series === 'v' ? 0.15 : 0.075)
        for (let i = 0; i <= last; i++) {
          const x = X(samples[i].t)
          sheet.set([x, Y(samples[i][series]), depth, x, Y(0), depth], i * 6)
          tint.set([colour.r, colour.g, colour.b, 0, 0, 0], i * 6)
          if (i < last) sheetIndex.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
        }
        const curtain = keep(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sheet, 3)).setAttribute('color', new THREE.BufferAttribute(tint, 3)))
        curtain.setIndex(sheetIndex)
        const mesh = new THREE.Mesh(curtain, curtainMaterial)
        mesh.frustumCulled = false
        mesh.renderOrder = 1
        wall.add(mesh)
        drawn.push({ geometry: curtain })
      }
      dots[series] = new THREE.Mesh(dotGeometry, seriesMaterials[series])
      dots[series].renderOrder = 3
      wall.add(dots[series])
    }
    head.scale.set(0.014, layout.height, 1)
    head.renderOrder = 3
    wall.add(head)

    // Axis labels and phase names, projected to the screen each frame.
    for (let v = 0; v <= 40; v += 10) label(String(v), layout.x0 - 0.14, Y(v), z, 1, 0.5, v % 20 ? 'minor' : '')
    label('m/s', layout.x0 - 0.14, top + 0.05, z, 1, 1)
    for (let t = 0; t <= 12; t += 2) label(t === 12 ? '12 s' : String(t), X(t), layout.y0 - 0.14, z, 0.5, 0, t % 4 ? 'minor' : '')
    for (const [name, at] of [['Accelerate', 2], ['Cruise', 6.5], ['Brake', 10.5]] as const) label(name, X(at), top + 0.16, z, 0.5, 1, 'phase')
    labels.append(flag)
  }

  // ---- Overlay: readouts and controls ----
  const read = document.createElement('dl')
  read.className = 'lt-read'
  const cell = (name: string, colour: string, className = '') => {
    const wrap = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd')
    if (className) wrap.className = className
    if (colour) wrap.style.setProperty('--c', colour)
    dt.textContent = name
    wrap.append(dt, dd)
    read.append(wrap)
    return dd
  }
  const out = {
    truth: cell('True', 'var(--fg)'), wheel: cell('Wheel', 'var(--amber)'),
    imu: cell('IMU', 'var(--axis-z)', 'wide'), v: cell('Fused', 'var(--red)')
  }
  const note = document.createElement('p')
  note.className = 'lt-note'
  note.textContent = 'Motion slowed to stay visible'
  const controls = document.createElement('div')
  controls.className = 'lt-controls'
  const button = document.createElement('button')
  button.type = 'button'
  button.innerHTML = '<svg class="play" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg><svg class="pause" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z"/></svg>'
  const slider = document.createElement('input')
  slider.type = 'range'
  slider.min = '0'; slider.max = String(DURATION); slider.step = '0.02'
  slider.setAttribute('aria-label', 'Time in the run, in seconds')
  const clockOut = document.createElement('output')
  controls.append(button, slider, clockOut)
  root.append(read, note, controls)
  host.append(root)

  // ---- State ----
  let time = reduced ? data.lockTime : 0
  let clock = time
  let playing = !reduced
  let visible = true
  let raf = 0
  let previous = 0
  let width = 1, height = 1, radius = 14
  const orbit = { az: 0, el: 0 }
  const lean = { x: 0, y: 0, tx: 0, ty: 0 }
  let drag: { id: number; x: number; y: number } | null = null
  const projected = new THREE.Vector3()
  const text = { truth: '', wheel: '', imu: '', v: '', clock: '' }

  function setPlaying(value: boolean) {
    playing = value
    button.classList.toggle('playing', value)
    button.setAttribute('aria-label', value ? 'Pause the run' : 'Play the run')
    if (value) { previous = 0; request() }
  }

  function at(array: Float32Array, f: number) {
    const i = Math.min(last - 1, Math.floor(f)), k = f - i
    return array[i] + (array[i + 1] - array[i]) * k
  }

  function update() {
    const f = Math.min(last, Math.max(0, time / DURATION * last))
    const i = Math.min(last - 1, Math.floor(f)), k = f - i
    const a = samples[i], b = samples[i + 1]
    const value = (series: Series) => a[series] + (b[series] - a[series]) * k

    wheel.spin.rotation.z = -at(data.angle, f)
    roadMaterial.uniforms.uOffset.value = at(data.road, f) * layout.scale
    const braking = at(data.brake, f)
    wheel.steel.emissiveIntensity = braking * 2.6
    glow.material.opacity = braking * 0.5

    // Smoke leaves the contact patch whenever the tyre slides: spinning up or locked.
    const slip = at(data.slip, f), truth = value('truth')
    const locked = smooth(0.25, 0.7, -slip) * smooth(1, 4, truth)
    const spinning = smooth(0.12, 0.4, slip) * smooth(1, 5, truth)
    const amount = Math.max(locked, spinning * 0.55)
    for (let n = 0; n < PUFFS; n++) {
      const puff = puffs[n], u = (time * 0.85 + n / PUFFS + (n * 0.618) % 1) % 1
      const side = ((n * 7) % 5) / 5 - 0.4
      puff.position.set(-0.25 - u * 3.4, 0.14 + u * (0.7 + side * 0.5), 0.1 + side * 0.5).multiplyScalar(layout.scale)
      puff.scale.setScalar((0.45 + u * 1.7) * layout.scale)
      puff.material.opacity = amount * 0.3 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.2
      puff.visible = amount > 0.01
    }
    flag.textContent = locked > spinning ? 'Wheel locked' : 'Wheelspin'
    flag.classList.toggle('on', Math.max(locked, spinning) > 0.5)

    // Reveal the chart up to the playhead.
    const count = Math.round(f) * 6
    for (const item of drawn) item.geometry.setDrawRange(0, count)
    const x = X(time)
    head.position.set(x, layout.y0 + layout.height / 2, layout.z + DEPTH.v + 0.02)
    for (const series of ['truth', 'imu', 'wheel', 'v'] as Series[]) dots[series].position.set(x, Y(value(series)), layout.z + DEPTH[series])

    for (const series of ['truth', 'wheel', 'imu', 'v'] as Series[]) {
      const next = `${value(series).toFixed(1)} m/s`
      if (next !== text[series]) { text[series] = next; out[series].textContent = next }
    }
    const stamp = `${time.toFixed(2)} s`
    if (stamp !== text.clock) {
      text.clock = stamp
      clockOut.textContent = stamp
      slider.setAttribute('aria-valuetext', `${time.toFixed(1)} seconds, true velocity ${truth.toFixed(1)} metres per second, wheel speed ${value('wheel').toFixed(1)}`)
    }
    if (document.activeElement !== slider || playing) slider.value = time.toFixed(2)
  }

  function place() {
    const az = layout.az + orbit.az + lean.x * 0.07, el = Math.min(0.5, Math.max(0.02, layout.el + orbit.el - lean.y * 0.035))
    camera.position.set(
      layout.target.x + radius * Math.sin(az) * Math.cos(el),
      layout.target.y + radius * Math.sin(el),
      layout.target.z + radius * Math.cos(az) * Math.cos(el))
    camera.lookAt(layout.target)
    camera.updateMatrixWorld()
    const put = (el: HTMLElement, position: THREE.Vector3, ax: number, ay: number) => {
      projected.copy(position).project(camera)
      el.style.transform = `translate(${((projected.x + 1) / 2 * width).toFixed(1)}px, ${((1 - projected.y) / 2 * height).toFixed(1)}px) translate(${-ax * 100}%, ${-ay * 100}%)`
    }
    for (const mark of marks) put(mark.el, mark.at, mark.ax, mark.ay)
    put(flag, flagAt, layout.flag[2], layout.flag[3])
  }

  function resize() {
    const box = host.getBoundingClientRect()
    width = Math.max(1, box.width); height = Math.max(1, box.height)
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 2))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const next = camera.aspect >= 1.25 ? WIDE : TALL
    if (next !== layout || !wall.children.length) {
      layout = next
      const s = layout.scale
      rig.position.set(layout.wheel.x, 0, layout.wheel.z)
      hubGroup.scale.setScalar(s)
      hubGroup.position.y = s
      shadow.scale.setScalar(s)
      glow.scale.setScalar(1.7 * s)
      glow.position.set(0, s, 0.02 * s)
      flagAt.set(layout.wheel.x + layout.flag[0] * s, s + layout.flag[1] * s, layout.wheel.z + 0.45 * s)
      buildWall()
    }
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
    radius = Math.max(layout.boxH / (2 * tan), layout.boxW / (2 * tan * camera.aspect)) * 1.02
    const fog = scene.fog as THREE.Fog
    fog.near = radius - 0.5; fog.far = radius + 3.6
    request()
  }

  function frame(now: number) {
    raf = 0
    const step = previous ? Math.min(0.05, (now - previous) / 1000) : 0
    previous = now
    if (playing) {
      clock += step
      if (clock > DURATION + HOLD) clock = 0
      time = Math.min(DURATION, clock)
    }
    lean.x += (lean.tx - lean.x) * 0.08
    lean.y += (lean.ty - lean.y) * 0.08
    const settling = Math.abs(lean.tx - lean.x) + Math.abs(lean.ty - lean.y) > 0.002
    update()
    place()
    renderer.render(scene, camera)
    if (visible && !document.hidden && (playing || settling || drag)) raf = requestAnimationFrame(frame)
    else previous = 0
  }
  function request() { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame) }

  // ---- Input ----
  const onButton = () => {
    if (!playing && time >= DURATION) { clock = 0; time = 0 }
    setPlaying(!playing)
  }
  const onSlide = () => {
    time = clock = Number(slider.value)
    if (playing) setPlaying(false)
    request()
  }
  const onMove = (event: PointerEvent) => {
    if (drag && event.pointerId === drag.id) {
      orbit.az = Math.min(0.55, Math.max(-0.55, orbit.az - (event.clientX - drag.x) * 0.005))
      orbit.el = Math.min(0.3, Math.max(-0.08, orbit.el + (event.clientY - drag.y) * 0.004))
      drag.x = event.clientX; drag.y = event.clientY
      request()
    } else if (!reduced && event.pointerType === 'mouse') {
      const box = host.getBoundingClientRect()
      lean.tx = -((event.clientX - box.left) / box.width - 0.5) * 2
      lean.ty = ((event.clientY - box.top) / box.height - 0.5) * 2
      request()
    }
  }
  const onDown = (event: PointerEvent) => {
    if (event.button) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    canvas.setPointerCapture(event.pointerId)
    request()
  }
  const onUp = (event: PointerEvent) => { if (drag && event.pointerId === drag.id) drag = null }
  const onLeave = () => { lean.tx = lean.ty = 0; request() }
  const onVisibility = () => { if (!document.hidden) request() }
  button.addEventListener('click', onButton)
  slider.addEventListener('input', onSlide)
  canvas.addEventListener('pointerdown', onDown)
  root.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)
  root.addEventListener('pointerleave', onLeave)
  document.addEventListener('visibilitychange', onVisibility)

  const sizes = new ResizeObserver(resize)
  sizes.observe(host)
  const watcher = new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting
    if (visible) request()
  }, { rootMargin: '80px' })
  watcher.observe(host)

  setPlaying(playing)
  resize()
  update()
  place()
  renderer.render(scene, camera)

  return {
    dispose() {
      cancelAnimationFrame(raf)
      raf = 0
      visible = false
      sizes.disconnect()
      watcher.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      button.removeEventListener('click', onButton)
      slider.removeEventListener('input', onSlide)
      scene.traverse(object => {
        const mesh = object as THREE.Mesh
        mesh.geometry?.dispose()
        const material = (mesh as { material?: THREE.Material | THREE.Material[] }).material
        for (const item of Array.isArray(material) ? material : material ? [material] : []) item.dispose()
      })
      for (const geometry of wallGeometries) geometry.dispose()
      for (const material of [...sharedMaterials, ...Object.values(seriesMaterials)]) material.dispose()
      dotGeometry.dispose()
      shadowMap.dispose()
      puffMap.dispose()
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      root.remove()
    }
  }
}
