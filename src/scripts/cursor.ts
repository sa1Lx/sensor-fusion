// The pointer atom: a small 3D atom that travels with the system cursor. A
// nucleus of bonded spheres, three electrons on tilted orbits, a charge while
// the button is held and a shockwave on release. Over things that can be
// turned it opens into a gyroscope, and over sliders it becomes a crosshair.
// Over running text it shrinks and fades, so the words under it stay readable.
//
// The system cursor is never hidden, so an enlarged or high-contrast pointer
// keeps working. site.ts loads this file after the page, for a mouse only, and
// not at all under reduced motion. If anything here fails, the page is unchanged.
//
// Any element can choose its state with data-cursor="drag", "measure", "link",
// "read", "default" or "none". Without the attribute the state follows the element type.

type State = 'default' | 'link' | 'linktext' | 'drag' | 'measure' | 'read' | 'hidden'
type RGB = [number, number, number]
type Ink = 'white' | 'red' | 'amber' | 'blue'

const HIDE = 'dialog, iframe, video, textarea, select, [contenteditable=""], [contenteditable="true"], '
  + 'input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit], [type=reset])'
const DRAG = 'canvas.stage-canvas'
const PRESS = 'a[href], button, summary, label, [role="button"], input[type=checkbox], input[type=radio], input[type=button], input[type=submit]'
const MEASURE = 'figure svg, figure canvas, svg[role="img"]'
/** Text to read. Over it the atom nearly disappears. Inside a large link, such as a lesson card, it stays red but small. */
const READ = 'p, li, td, th, dd, dt, blockquote, figcaption, h1, h2, h3, h4, h5, h6'

/** Spring that pulls the atom to the pointer: stiffness in 1/s², damping ratio. */
const SPRING: Record<State, [number, number]> = {
  default: [300, 0.8], link: [280, 0.82], linktext: [280, 0.82], drag: [380, 0.86], measure: [1500, 1], read: [300, 0.8], hidden: [300, 0.8]
}
const LABEL = { rest: 'Drag', down: 'Rotating' }

/** Side of the square canvas in CSS pixels. The pointer is at its centre. */
const BOX = 380
const HALF = BOX / 2
/** Distance of the eye from the atom, in pixels. Smaller means stronger perspective. */
const FOCAL = 420
const TAU = Math.PI * 2

interface Look { radius: number; nucleus: number; tint: number; gyro: number; cross: number; atom: number; spin: number }
/** What each state asks of the atom. Radii are in pixels, the rest are weights from 0 to 1. */
const LOOK: Record<State, Look> = {
  default: { radius: 28, nucleus: 4.6, tint: 0, gyro: 0, cross: 0, atom: 0.8, spin: 1 },
  link: { radius: 40, nucleus: 4.8, tint: 1, gyro: 0, cross: 0, atom: 0.75, spin: 2 },
  linktext: { radius: 24, nucleus: 1.8, tint: 1, gyro: 0, cross: 0, atom: 0.2, spin: 1.4 },
  drag: { radius: 76, nucleus: 4.8, tint: 0, gyro: 1, cross: 0, atom: 1, spin: 0.75 },
  measure: { radius: 14, nucleus: 2, tint: 0, gyro: 0, cross: 1, atom: 0, spin: 1 },
  read: { radius: 20, nucleus: 1.6, tint: 0, gyro: 0, cross: 0, atom: 0.14, spin: 0.7 },
  hidden: { radius: 28, nucleus: 4.6, tint: 0, gyro: 0, cross: 0, atom: 0.8, spin: 1 }
}

/** Light on a dark page, and darker inks for the light theme. */
const GLOW: Record<Ink, RGB> = { white: [242, 241, 237], red: [255, 64, 37], amber: [255, 180, 60], blue: [118, 182, 255] }
const DARK: Record<Ink, RGB> = { white: [22, 24, 27], red: [206, 38, 14], amber: [166, 96, 0], blue: [24, 88, 206] }

/** Orbit planes of the atom: one tilt, three headings 120 degrees apart. */
const ATOM_TILT = 1.2
const ATOM_PHI = [0.3, 0.3 + TAU / 3, 0.3 + 2 * TAU / 3]
/** The same three rings as nested gimbals at right angles. */
const GYRO_TILT = [0, Math.PI / 2, Math.PI / 2]
const GYRO_PHI = [0, 0, Math.PI / 2]
const GYRO_SIZE = [1, 0.82, 0.64]
const ELECTRON_SPEED = [1, -1.27, 0.83]
const ELECTRON_PHASE = [0, 2.1, 4.4]
const ELECTRON_INK: Ink[] = ['blue', 'blue', 'amber']
/** Nucleus: one sphere at the centre and six on the axes around it. */
const NUCLEUS: [number, number, number, Ink][] = [
  [0, 0, 0, 'white'], [1, 0, 0, 'red'], [-1, 0, 0, 'red'], [0, 1, 0, 'amber'], [0, -1, 0, 'amber'], [0, 0, 1, 'white'], [0, 0, -1, 'white']
]
const BONDS: [number, number][] = [
  [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6],
  [1, 3], [3, 2], [2, 4], [4, 1], [1, 5], [5, 2], [2, 6], [6, 1], [3, 5], [5, 4], [4, 6], [6, 3]
]
const SEGMENTS = 56

interface Trail { x: number; y: number; vx: number; vy: number; age: number; life: number; ink: Ink }
interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; ink: Ink }
interface Ring { x: number; y: number; age: number; life: number; reach: number }
interface Sprite { x: number; y: number; z: number; r: number; ink: Ink; alpha: number }

let started = false

export function initCursor(): void {
  if (started) return
  const fine = matchMedia('(hover: hover) and (pointer: fine)')
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  if (!fine.matches || calm.matches) return
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  started = true

  const root = document.createElement('div')
  root.className = 'cursor'
  root.setAttribute('aria-hidden', 'true')
  const label = document.createElement('span')
  label.className = 'cursor-label'
  root.append(canvas, label)
  document.body.append(root)
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = canvas.height = Math.round(BOX * dpr)

  let state: State = 'hidden'
  let target: Element | null = null
  let magnet: DOMRect | null = null
  let px = 0, py = 0, x = 0, y = 0, vx = 0, vy = 0
  let seen = false, inside = false, down = false, visible = false, onDark = false, dead = false
  let frame = 0, last = 0, fastUntil = 0, settle = 0, lastScrollY = scrollY, lastScrollAt = 0, awakeUntil = 0

  // The atom as it is now. Each value eases toward what the state asks for.
  const look: Look = { ...LOOK.default }
  let charge = 0, pressed = 0, spinAngle = 0, orbitClock = 0, breath = 0, leanX = 0, leanY = 0, gimbal = 0
  const trail: Trail[] = []
  const sparks: Spark[] = []
  const rings: Ring[] = []
  const sprites = new Map<string, HTMLCanvasElement>()
  const items: Sprite[] = []
  const ring = { xs: new Float32Array(SEGMENTS + 1), ys: new Float32Array(SEGMENTS + 1), zs: new Float32Array(SEGMENTS + 1) }

  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const light = () => document.documentElement.classList.contains('light') && !onDark

  /** A soft round glow, drawn once per colour and reused. */
  function sprite(rgb: RGB, ink: boolean): HTMLCanvasElement {
    const key = (ink ? 'i' : 'g') + rgb.join()
    let image = sprites.get(key)
    if (!image) {
      image = document.createElement('canvas')
      image.width = image.height = 64
      const c = image.getContext('2d')!
      const fill = c.createRadialGradient(32, 32, 0, 32, 32, 32)
      const stops: [number, number][] = ink ? [[0, 1], [0.34, 0.92], [0.58, 0.28], [1, 0]] : [[0, 1], [0.15, 0.92], [0.4, 0.28], [1, 0]]
      for (const [at, alpha] of stops) fill.addColorStop(at, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`)
      c.fillStyle = fill
      c.fillRect(0, 0, 64, 64)
      sprites.set(key, image)
    }
    return image
  }

  // Rotation of the whole atom, set once per frame: spin about the vertical,
  // a tilt toward the viewer, then a lean into the direction of travel.
  let cs = 1, ss = 0, ct = 1, st = 0, clx = 1, slx = 0, cly = 1, sly = 0
  const at = { x: 0, y: 0, z: 0, s: 1 }
  /** Rotate a point of the atom and project it with perspective. */
  function place(x0: number, y0: number, z0: number) {
    const x1 = x0 * cs + z0 * ss, z1 = -x0 * ss + z0 * cs
    const y1 = y0 * ct - z1 * st, z2 = y0 * st + z1 * ct
    const x2 = x1 * clx + z2 * slx, z3 = -x1 * slx + z2 * clx
    const y2 = y1 * cly - z3 * sly, z4 = y1 * sly + z3 * cly
    const s = FOCAL / (FOCAL + z4)
    at.x = x2 * s; at.y = y2 * s; at.z = z4; at.s = s
  }
  /** A point on orbit i at angle theta, in the frame of the atom. */
  function orbit(i: number, theta: number, radius: number) {
    const g = look.gyro
    const a = radius * lerp(1, GYRO_SIZE[i], g)
    const b = a * lerp(0.84, 1, g)
    const tilt = lerp(ATOM_TILT, GYRO_TILT[i], g) + (i === 1 ? gimbal * 0.9 * g : 0)
    const phi = lerp(ATOM_PHI[i], GYRO_PHI[i], g) + (i === 2 ? gimbal * 0.6 * g : 0)
    const ox = a * Math.cos(theta), oy = b * Math.sin(theta)
    const y1 = oy * Math.cos(tilt), z1 = oy * Math.sin(tilt)
    place(ox * Math.cos(phi) - y1 * Math.sin(phi), ox * Math.sin(phi) + y1 * Math.cos(phi), z1)
  }

  function classify(element: Element | null): [State, Element | null] {
    if (!element || !(element instanceof Element)) return ['hidden', null]
    if (element.closest(HIDE)) return ['hidden', null]
    const chosen = element.closest<HTMLElement>('[data-cursor]')
    if (chosen) {
      const wish = chosen.dataset.cursor
      if (wish === 'drag' || wish === 'measure' || wish === 'link' || wish === 'read' || wish === 'default') return [wish, chosen]
      if (wish === 'none') return ['hidden', null]
    }
    if (element.closest(DRAG)) return ['drag', null]
    if (element.closest('input[type=range]')) return ['measure', null]
    const press = element.closest(PRESS)
    if (press) {
      if (press.matches(':disabled')) return ['default', null]
      // On the words of a card that is one large link, the atom steps back so they can be read.
      const words = element.closest(READ)
      if (words && press !== words && press.contains(words)) return ['linktext', null]
      return ['link', press]
    }
    if (element.closest(MEASURE)) return ['measure', null]
    if (element.closest(READ)) return ['read', null]
    return ['default', null]
  }

  function show() {
    const next = seen && inside && state !== 'hidden' && performance.now() >= fastUntil
    if (next === visible) return
    visible = next
    root.classList.toggle('on', visible)
    if (visible) {
      x = px; y = py; vx = vy = 0
      root.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`
      wake()
    }
  }

  function retarget(element: Element | null) {
    if (element === target && state !== 'hidden') return
    target = element
    const [next, owner] = classify(element)
    // The atom leans toward the centre of small controls. Large cards and long links are left alone.
    magnet = null
    if (next === 'link' && owner) {
      const box = owner.getBoundingClientRect()
      if (box.width <= 260 && box.height <= 84) magnet = box
    }
    onDark = Boolean(element?.closest('.always-dark'))
    root.classList.toggle('on-dark', onDark)
    if (next !== state) {
      state = next
      root.dataset.state = next
      if (next === 'drag') label.textContent = down ? LABEL.down : LABEL.rest
    }
    show()
  }

  /** The shockwave: one ring and a spray of sparks, sized by how long the button was held. */
  function burst(power: number) {
    const reach = 74 + 92 * power
    rings.push({ x, y, age: 0, life: 0.5 + 0.3 * power, reach })
    rings.push({ x, y, age: -0.07, life: 0.55 + 0.35 * power, reach: reach * 0.72 })
    const count = Math.round(12 + 34 * power)
    const inks: Ink[] = ['white', 'red', 'amber', 'amber', 'red', 'blue']
    for (let i = 0; i < count && sparks.length < 90; i++) {
      // A direction spread evenly over the sphere.
      const u = Math.random() * 2 - 1, turn = Math.random() * TAU, flat = Math.sqrt(1 - u * u)
      const speed = (150 + Math.random() * 210) * (0.62 + 0.6 * power)
      sparks.push({
        x, y, z: 0, vx: flat * Math.cos(turn) * speed, vy: flat * Math.sin(turn) * speed - 40, vz: u * speed,
        age: 0, life: 0.55 + Math.random() * 0.55, ink: inks[i % inks.length]
      })
    }
  }

  function draw(now: number, dt: number) {
    const ink = light()
    const palette = ink ? DARK : GLOW
    const rgba = (name: Ink, alpha: number) => `rgba(${palette[name][0]},${palette[name][1]},${palette[name][2]},${Math.max(0, Math.min(1, alpha))})`
    const dot = (dx: number, dy: number, r: number, name: Ink, alpha: number) => {
      if (alpha <= 0.004 || r <= 0.2) return
      ctx!.globalAlpha = Math.min(1, alpha)
      ctx!.drawImage(sprite(palette[name], ink), dx - r, dy - r, r * 2, r * 2)
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
    ctx!.clearRect(0, 0, BOX, BOX)
    ctx!.setTransform(dpr, 0, 0, dpr, HALF * dpr, HALF * dpr)
    ctx!.globalCompositeOperation = ink ? 'source-over' : 'lighter'
    ctx!.lineCap = 'round'
    ctx!.lineJoin = 'round'

    // Comet tail: atoms left behind along the path. They live in page coordinates.
    for (let i = trail.length - 1; i >= 0; i--) {
      const atom = trail[i]
      atom.age += dt
      if (atom.age >= atom.life) { trail.splice(i, 1); continue }
      atom.x += atom.vx * dt; atom.y += atom.vy * dt
      atom.vx *= Math.exp(-3 * dt); atom.vy *= Math.exp(-3 * dt)
      const left = 1 - atom.age / atom.life
      dot(atom.x - x, atom.y - y, 3 + 9 * left, atom.ink, 0.85 * left * left)
    }

    // Shockwave rings.
    for (let i = rings.length - 1; i >= 0; i--) {
      const wave = rings[i]
      wave.age += dt
      if (wave.age >= wave.life) { rings.splice(i, 1); continue }
      if (wave.age < 0) continue
      const p = wave.age / wave.life, grown = 1 - (1 - p) ** 3, fade = (1 - p) ** 1.6
      const cx = wave.x - x, cy = wave.y - y, radius = 6 + wave.reach * grown
      ctx!.globalAlpha = 1
      ctx!.lineWidth = 0.6 + 3.4 * (1 - p)
      ctx!.strokeStyle = rgba(p < 0.4 ? 'white' : 'red', 0.95 * fade)
      ctx!.beginPath(); ctx!.arc(cx, cy, radius, 0, TAU); ctx!.stroke()
      ctx!.lineWidth = 7 * (1 - p) + 1
      ctx!.strokeStyle = rgba('amber', 0.3 * fade)
      ctx!.beginPath(); ctx!.arc(cx, cy, radius * 0.94, 0, TAU); ctx!.stroke()
      if (p < 0.25) dot(cx, cy, 30 + wave.reach * 0.9 * (p / 0.25), 'amber', 0.5 * (1 - p / 0.25))
    }

    // Sparks: thrown out in three dimensions, slowed by drag, pulled down as they fade.
    for (let i = sparks.length - 1; i >= 0; i--) {
      const spark = sparks[i]
      spark.age += dt
      if (spark.age >= spark.life) { sparks.splice(i, 1); continue }
      const s0 = FOCAL / (FOCAL + spark.z), x0 = (spark.x - x) * s0, y0 = (spark.y - y) * s0
      const slow = Math.exp(-2.4 * dt)
      spark.vx *= slow; spark.vy = spark.vy * slow + 300 * dt; spark.vz *= slow
      spark.x += spark.vx * dt; spark.y += spark.vy * dt; spark.z += spark.vz * dt
      const s1 = FOCAL / (FOCAL + spark.z), x1 = (spark.x - x) * s1, y1 = (spark.y - y) * s1
      const left = 1 - spark.age / spark.life
      ctx!.globalAlpha = 1
      ctx!.lineWidth = 1.5 * s1
      ctx!.strokeStyle = rgba(spark.ink, 0.9 * left)
      ctx!.beginPath(); ctx!.moveTo(x0 - (x1 - x0) * 2.2, y0 - (y1 - y0) * 2.2); ctx!.lineTo(x1, y1); ctx!.stroke()
      dot(x1, y1, (2.5 + 5 * left) * s1, spark.ink, left)
    }

    const shown = look.atom
    if (shown > 0.01) {
      const squeeze = 1 - 0.46 * charge
      const radius = look.radius * squeeze * (1 + 0.045 * Math.sin(breath))
      const spread = look.nucleus * (1 - 0.3 * charge) * (1 + 0.07 * Math.sin(breath * 1.7))
      const tint = look.tint
      // Rotation for this frame.
      cs = Math.cos(spinAngle); ss = Math.sin(spinAngle)
      const tilt = lerp(0.36, 0.5, look.gyro) + 0.1 * Math.sin(breath * 0.6)
      ct = Math.cos(tilt); st = Math.sin(tilt)
      clx = Math.cos(leanX); slx = Math.sin(leanX); cly = Math.cos(leanY); sly = Math.sin(leanY)

      // Glow at the heart. It swells while the button is held.
      dot(0, 0, (24 + radius * 0.75 + 70 * charge) * shown, tint > 0.5 || charge > 0.3 ? 'red' : 'blue', (0.32 + 0.5 * charge + 0.14 * tint) * shown)
      if (charge > 0.02) dot(0, 0, (18 + 56 * charge) * shown, 'amber', 0.55 * charge * shown)

      // Orbit rings, far halves first. The near halves go on after the nucleus.
      const lineInk: Ink = tint > 0.5 ? 'red' : 'white'
      const width = lerp(1, 1.7, look.gyro) + 0.6 * charge
      const far = 0.2 + 0.1 * look.gyro, near = 0.62 + 0.22 * look.gyro + 0.2 * charge
      const strokeHalf = (front: boolean) => {
        ctx!.globalAlpha = 1
        ctx!.beginPath()
        let open = false
        for (let k = 0; k < SEGMENTS; k++) {
          const isFront = (ring.zs[k] + ring.zs[k + 1]) / 2 <= 0
          if (isFront !== front) { open = false; continue }
          if (!open) { ctx!.moveTo(ring.xs[k], ring.ys[k]); open = true }
          ctx!.lineTo(ring.xs[k + 1], ring.ys[k + 1])
        }
        // A wide soft pass under the line gives each orbit its glow.
        const strength = (front ? near : far) * shown
        ctx!.lineWidth = width * 5
        ctx!.strokeStyle = rgba(tint > 0.5 || charge > 0.3 ? 'red' : 'blue', (ink ? 0.12 : 0.3) * strength)
        ctx!.stroke()
        ctx!.lineWidth = width
        ctx!.strokeStyle = rgba(lineInk, strength)
        ctx!.stroke()
      }
      const samples = (i: number) => {
        for (let k = 0; k <= SEGMENTS; k++) {
          orbit(i, k / SEGMENTS * TAU, radius)
          ring.xs[k] = at.x; ring.ys[k] = at.y; ring.zs[k] = at.z
        }
      }
      for (let i = 0; i < 3; i++) { samples(i); strokeHalf(false) }

      // Everything round is collected, sorted by depth and drawn from the back.
      items.length = 0
      const nx: number[] = [], ny: number[] = []
      const turnA = spinAngle * 1.9, turnB = spinAngle * 1.3
      for (let n = 0; n < NUCLEUS.length; n++) {
        const [ax, ay, az, name] = NUCLEUS[n]
        // The nucleus tumbles on its own inside the orbits.
        const x1 = ax * Math.cos(turnA) - ay * Math.sin(turnA), y1 = ax * Math.sin(turnA) + ay * Math.cos(turnA)
        const y2 = y1 * Math.cos(turnB) - az * Math.sin(turnB), z2 = y1 * Math.sin(turnB) + az * Math.cos(turnB)
        place(x1 * spread, y2 * spread, z2 * spread)
        nx[n] = at.x; ny[n] = at.y
        items.push({ x: at.x, y: at.y, z: at.z, r: spread * (n === 0 ? 2.1 : 1.65) * at.s, ink: tint > 0.5 && name === 'white' && n !== 0 ? 'amber' : name, alpha: shown })
      }
      const ex: number[] = [], ey: number[] = []
      for (let i = 0; i < 3; i++) {
        const theta = ELECTRON_PHASE[i] + orbitClock * ELECTRON_SPEED[i]
        const step = 0.115 * Math.sign(ELECTRON_SPEED[i])
        for (let k = 12; k >= 1; k--) {
          orbit(i, theta - k * step, radius)
          const left = 1 - k / 13
          items.push({ x: at.x, y: at.y, z: at.z, r: (1.6 + 4.4 * left) * at.s, ink: ELECTRON_INK[i], alpha: 0.6 * left * left * shown })
        }
        orbit(i, theta, radius)
        ex[i] = at.x; ey[i] = at.y
        items.push({ x: at.x, y: at.y, z: at.z, r: (8 + 2.5 * charge) * at.s, ink: ELECTRON_INK[i], alpha: shown })
        items.push({ x: at.x, y: at.y, z: at.z - 0.01, r: 3.2 * at.s, ink: 'white', alpha: shown })
      }

      // Bonds inside the nucleus.
      ctx!.globalAlpha = 1
      ctx!.lineWidth = 0.9
      ctx!.strokeStyle = rgba(lineInk, 0.5 * shown)
      ctx!.beginPath()
      for (const [a, b] of BONDS) { ctx!.moveTo(nx[a], ny[a]); ctx!.lineTo(nx[b], ny[b]) }
      ctx!.stroke()

      items.sort((a, b) => b.z - a.z)
      for (const item of items) dot(item.x, item.y, item.r, item.ink, item.alpha)

      // Energy arcs from the nucleus to the electrons. They flicker, and multiply while charging.
      const arcs = charge > 0.5 ? 3 : charge > 0.12 || tint > 0.5 ? 2 : 1
      ctx!.lineWidth = 0.9 + 0.8 * charge
      for (let i = 0; i < arcs; i++) {
        const from = 1 + Math.floor(Math.random() * 6), to = (Math.floor(now / 90) + i) % 3
        const x0 = nx[from], y0 = ny[from], x1 = ex[to], y1 = ey[to]
        const length = Math.hypot(x1 - x0, y1 - y0) || 1, ux = -(y1 - y0) / length, uy = (x1 - x0) / length
        ctx!.globalAlpha = 1
        ctx!.strokeStyle = rgba(i === 1 ? 'amber' : 'blue', (0.3 + 0.55 * charge + 0.15 * tint) * shown * (0.5 + Math.random() * 0.5))
        ctx!.beginPath(); ctx!.moveTo(x0, y0)
        for (let k = 1; k < 6; k++) {
          const t = k / 6, wobble = (Math.random() - 0.5) * length * 0.34 * Math.sin(Math.PI * t)
          ctx!.lineTo(lerp(x0, x1, t) + ux * wobble, lerp(y0, y1, t) + uy * wobble)
        }
        ctx!.lineTo(x1, y1); ctx!.stroke()
      }

      for (let i = 0; i < 3; i++) { samples(i); strokeHalf(true) }
    }

    // Ticks at north, east, south and west of the gyroscope. They close in while the button is down.
    if (look.gyro > 0.02) {
      const out = lerp(96, 60, pressed)
      ctx!.globalAlpha = 1
      ctx!.lineWidth = 1.4
      ctx!.strokeStyle = rgba(pressed > 0.5 ? 'red' : 'white', 0.9 * look.gyro)
      ctx!.beginPath()
      for (let q = 0; q < 4; q++) {
        const cx = Math.cos(q * Math.PI / 2), cy = Math.sin(q * Math.PI / 2)
        ctx!.moveTo(cx * out, cy * out); ctx!.lineTo(cx * (out + 10), cy * (out + 10))
      }
      ctx!.stroke()
    }

    // Fine crosshair for sliders and plots.
    if (look.cross > 0.02) {
      const gap = lerp(8, 5, pressed), reach = lerp(30, 24, pressed)
      ctx!.globalCompositeOperation = 'source-over'
      ctx!.globalAlpha = 1
      ctx!.lineWidth = 1
      ctx!.strokeStyle = rgba('white', 0.85 * look.cross)
      ctx!.beginPath()
      for (let q = 0; q < 4; q++) {
        const cx = Math.cos(q * Math.PI / 2), cy = Math.sin(q * Math.PI / 2)
        ctx!.moveTo(cx * gap, cy * gap); ctx!.lineTo(cx * reach, cy * reach)
      }
      ctx!.stroke()
      ctx!.fillStyle = rgba('red', 0.9 * look.cross)
      ctx!.beginPath(); ctx!.arc(0, 0, 1.4, 0, TAU); ctx!.fill()
    }
  }

  function tick(now: number) {
    const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000))
    last = now
    try {
      // Follow the pointer on a spring.
      let tx = px, ty = py
      if (state === 'link' && magnet) {
        tx += clamp((magnet.left + magnet.width / 2 - px) * 0.3, 10)
        ty += clamp((magnet.top + magnet.height / 2 - py) * 0.3, 10)
      }
      const [stiffness, ratio] = SPRING[state]
      const damping = 2 * Math.sqrt(stiffness) * ratio
      vx += (stiffness * (tx - x) - damping * vx) * dt
      vy += (stiffness * (ty - y) - damping * vy) * dt
      const beforeX = x, beforeY = y
      x += vx * dt
      y += vy * dt
      root.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`

      // Ease the atom toward what the state asks for.
      const ease = 1 - Math.exp(-dt * 11)
      const goal = LOOK[state === 'hidden' ? 'default' : state]
      let unsettled = 0
      for (const key of Object.keys(goal) as (keyof Look)[]) {
        look[key] += (goal[key] - look[key]) * ease
        unsettled += Math.abs(goal[key] - look[key])
      }
      charge += ((down ? 1 : 0) - charge) * (1 - Math.exp(-dt * (down ? 2.6 : 9)))
      pressed += ((down ? 1 : 0) - pressed) * (1 - Math.exp(-dt * 14))
      const speed = Math.hypot(vx, vy)
      leanX += (clamp(vx / 1300, 0.75) - leanX) * (1 - Math.exp(-dt * 9))
      leanY += (clamp(-vy / 1300, 0.75) - leanY) * (1 - Math.exp(-dt * 9))
      const rush = look.spin * (1 + 5.5 * charge) * (1 + Math.min(1.2, speed / 1500))
      spinAngle += dt * 0.75 * rush
      orbitClock += dt * 2.7 * rush
      gimbal += dt * (0.8 + 4 * pressed)
      breath += dt * 2.1

      // A fast pointer leaves a comet tail, one atom every few pixels of travel.
      if (speed > 520 && visible && look.atom > 0.5) {
        const travelled = Math.hypot(x - beforeX, y - beforeY)
        const inks: Ink[] = ['white', 'blue', 'amber', 'red']
        for (let n = Math.min(4, Math.ceil(travelled / 12)); n > 0 && trail.length < 80; n--) {
          const back = Math.random()
          trail.push({
            x: lerp(x, beforeX, back) + (Math.random() - 0.5) * 12, y: lerp(y, beforeY, back) + (Math.random() - 0.5) * 12,
            vx: -vx * 0.06 + (Math.random() - 0.5) * 50, vy: -vy * 0.06 + (Math.random() - 0.5) * 50,
            age: 0, life: 0.35 + Math.random() * 0.4, ink: inks[Math.floor(Math.random() * inks.length)]
          })
        }
      }

      draw(now, dt)

      const moving = Math.abs(tx - x) + Math.abs(ty - y) > 0.05 || speed > 1
      const busy = moving || unsettled > 0.01 || charge > 0.004 || trail.length > 0 || sparks.length > 0 || rings.length > 0
      // A resting atom turns slowly for a few seconds, then the loop sleeps until the pointer moves.
      frame = visible && (busy || now < awakeUntil) ? requestAnimationFrame(tick) : 0
    } catch {
      // Decoration only: on any failure it is removed and the page is as it was.
      dead = true
      frame = 0
      root.remove()
    }
  }
  function wake() {
    awakeUntil = performance.now() + 5000
    if (frame || !visible || dead) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  function press(isDown: boolean) {
    if (down === isDown) return
    down = isDown
    root.classList.toggle('down', down)
    if (state === 'drag') label.textContent = down ? LABEL.down : LABEL.rest
    if (!down && visible) burst(Math.min(1, charge * 1.15))
    wake()
  }

  const options = { passive: true, capture: true } as const
  addEventListener('pointermove', event => {
    if (dead) return
    if (event.pointerType === 'touch') { inside = false; show(); return }
    px = event.clientX
    py = event.clientY
    seen = inside = true
    retarget(event.target as Element | null)
    show()
    wake()
  }, options)
  addEventListener('pointerdown', event => { if (!dead && event.pointerType !== 'touch') press(true) }, options)
  addEventListener('pointerup', () => { if (!dead) press(false) }, options)
  addEventListener('pointercancel', () => { if (!dead) press(false) }, options)
  document.documentElement.addEventListener('pointerleave', () => { inside = false; down = false; root.classList.remove('down'); show() }, { passive: true })
  addEventListener('blur', () => { inside = false; down = false; root.classList.remove('down'); show() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0 } else wake() })

  // A fast scroll hides the atom. When the page settles, whatever is now under the pointer is read again.
  addEventListener('scroll', () => {
    if (dead) return
    const now = performance.now()
    const gap = now - lastScrollAt
    const moved = Math.abs(scrollY - lastScrollY)
    lastScrollY = scrollY
    lastScrollAt = now
    if (gap > 0 && gap < 120 && moved / gap > 1.6) { fastUntil = now + 200; show() }
    clearTimeout(settle)
    settle = window.setTimeout(() => {
      if (seen && inside) { target = null; retarget(document.elementFromPoint(px, py)) }
      show()
    }, 210)
  }, { passive: true })
  addEventListener('resize', () => { magnet = null }, { passive: true })

  // Reduced motion switched on while the page is open: take the atom away.
  calm.addEventListener('change', () => { if (calm.matches) { dead = true; cancelAnimationFrame(frame); frame = 0; root.remove() } })
}
