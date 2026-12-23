// The Day 02 opening scene. One correction from the lesson's worked example, built
// as a kinetic sculpture. Three rows of fins stand on the apron. Each fin stands
// for a narrow band of velocity and is as tall as the probability density there,
// so a row of them is a bell curve. Blue is the prediction, yellow the wheel
// reading, red the estimate. The lamps stand behind the rows, so every fin lays
// two shadows on the ground towards the reader.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { createWord } from '../rig/letters.ts'
import { mountSet } from '../rig/mount.ts'
import { approach, clamp, lerp, RED, ramp } from '../rig/palette.ts'
import type { CreateSet, Frame, StageSet } from '../rig/stage.ts'
import './gaussians.css'

// ---------- The filter ----------

// The worked example in content/day-02/index.md. The plain figure in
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

// The fader works in standard deviation. Its resting place is the lesson's R.
const SIGMA_DEFAULT = Math.sqrt(R_EXAMPLE).toFixed(2)
const SIGMA_MIN = 0.2, SIGMA_MAX = 0.8
const varianceOf = (sigma: string) => (sigma === SIGMA_DEFAULT ? R_EXAMPLE : Number(sigma) ** 2)

// ---------- The sculpture, in metres ----------

// 91 fins cover 14 to 17 m/s, so 15.4, 15.6 and 15.9 each have a fin of their own.
const V_MIN = 14, V_MAX = 17, COUNT = 91
const PITCH = 0.11
const SPAN = PITCH * (COUNT - 1) / (V_MAX - V_MIN)
const RAIL = 0.12
const END = PITCH * (COUNT - 1) / 2 + 0.16
/** The rod in front of the rows: distance from the first row and height above the ground. */
const ROD_Y = -1.5, ROD_Z = 0.17
/** Camera angles in degrees, and metres of fin for a density of 1 per m/s. A phone sees taller rows, more from the side. */
const VIEW = { wide: { yaw: 14, lift: 33, unit: 2.5 }, compact: { yaw: 30, lift: 30, unit: 3.1 } }
const VIEW_DISTANCE = 15
/** The lamps stand this far from the middle of the rows and this high, in metres and degrees. */
const LAMP_DISTANCE = 18, LAMP_HEIGHT = 35
const BLUE_AT = 124, YELLOW_AT = 56
const worldX = (v: number) => (v - (V_MIN + V_MAX) / 2) * SPAN
const bandV = (i: number) => V_MIN + i / (COUNT - 1) * (V_MAX - V_MIN)
const { degToRad, radToDeg } = THREE.MathUtils

type Row = 'prediction' | 'reading' | 'estimate'
/** From back to front. */
const ROWS: Row[] = ['prediction', 'reading', 'estimate']
/** What the estimate is made of. */
const SOURCES: Row[] = ['prediction', 'reading']
const PLACE: Record<Row, number> = { prediction: 2, reading: 1, estimate: 0 }
type Heights = Record<Row, Float32Array>
const blank = (): Heights => ({ prediction: new Float32Array(COUNT), reading: new Float32Array(COUNT), estimate: new Float32Array(COUNT) })

/** Heights of the three rows at rest, in units of density. */
function rest(r: number, out: Heights) {
  const { mean, variance } = correct(r)
  for (let i = 0; i < COUNT; i++) {
    const v = bandV(i)
    out.prediction[i] = density(v, V_PREDICTED, P_PREDICTED)
    out.reading[i] = density(v, READING, r)
    out.estimate[i] = density(v, mean, variance)
  }
  return out
}

/** The three rows as a machine. Every fin has a spring of its own and leans on its neighbours. */
function createRows(still: boolean) {
  const RATE = 240, MEMORY = 512
  /** Pull of a fin's own spring, of its neighbours, and friction. */
  const PULL = 190, LEAN = 260, DRAG = 12
  /** Seconds a change needs to run along 1 m/s of the scale. */
  const DELAY = 0.42
  const height = rest(R_EXAMPLE, blank()), speed = blank(), goal = blank()
  // What the fader said during the last two seconds. Fins further from the reading hear of a change later.
  const past = new Float32Array(MEMORY).fill(R_EXAMPLE)
  let r = R_EXAMPLE, head = 0, spare = 0, clock = 0, gain = 0, gainSpeed = 0, moving = true
  if (still) { gain = correct(r).gain; clock = 60 } else for (const name of ROWS) height[name].fill(0)
  const heard = (seconds: number) => past[(head - Math.min(MEMORY - 1, Math.round(seconds * RATE)) + MEMORY) % MEMORY]!
  /** Area of prediction times reading, which scales their product back to an area of 1. */
  const evidence = (r: number) => density(READING, V_PREDICTED, P_PREDICTED + r)

  function tick() {
    const dt = 1 / RATE
    clock += dt
    head = (head + 1) % MEMORY
    past[head] = r
    for (let i = 0; i < COUNT; i++) {
      const v = bandV(i), told = heard(Math.abs(v - READING) * DELAY), late = (COUNT - 1 - i) * 0.011, out = Math.abs(i - 48) * 0.02
      // The opening: blue runs in from the left, yellow from the right, red grows out of the middle.
      goal.prediction[i] = density(v, V_PREDICTED, P_PREDICTED) * ramp(clock, 0.9 + i * 0.011, 1.6 + i * 0.011)
      goal.reading[i] = density(v, READING, told) * ramp(clock, 1.7 + late, 2.4 + late)
      // Bayes: the estimate is the product of the two rows behind it, scaled to an area of 1.
      goal.estimate[i] = height.prediction[i]! * height.reading[i]! / evidence(told) * ramp(clock, 3 + out, 3.7 + out)
    }
    let most = 0
    for (const name of ROWS) {
      const h = height[name], s = speed[name], g = goal[name]
      for (let i = 0; i < COUNT; i++) {
        const side = ((h[i - 1] ?? h[i]!) + (h[i + 1] ?? h[i]!)) / 2 - h[i]!
        s[i]! += ((g[i]! - h[i]!) * PULL + side * LEAN - s[i]! * DRAG) * dt
        most = Math.max(most, Math.abs(s[i]!), Math.abs(g[i]! - h[i]!))
      }
      for (let i = 0; i < COUNT; i++) h[i]! += s[i]! * dt
    }
    gainSpeed += ((correct(heard(0.12)).gain * ramp(clock, 3, 3.8) - gain) * 130 - gainSpeed * 14) * dt
    gain += gainSpeed * dt
    moving = clock < 5.5 || most > 1e-4 || Math.abs(gainSpeed) > 1e-4
  }
  return {
    height,
    get gain() { return gain },
    /** Seconds since the opening began. */
    get clock() { return clock },
    set(next: number) {
      r = next
      moving = true
      if (still) { rest(r, height); gain = correct(r).gain }
    },
    /** Moves on by dt seconds. Returns true while any fin moves. */
    advance(dt: number) {
      const was = moving
      if (still) { moving = false; return was }
      for (spare = Math.min(0.1, spare + dt); spare >= 1 / RATE; spare -= 1 / RATE) tick()
      return was || moving
    }
  }
}

/**
 * The hand of the reader. It pushes blue and yellow fins down like tall grass, and they come back slowly.
 * Red cannot be pushed. It is the product of the two rows behind it, so it sinks with either of them.
 */
function createHand(height: Heights) {
  /** How deep a fin goes, as a share of its height, and how fast it gives way and comes back, per second. */
  const DEPTH = 0.6, GIVE = 32, RETURN = 5.6
  /** A tap runs outwards at so many fins per second and fades over so many fins. */
  const SPREAD = 70, FADE = 22
  const load = blank(), dip = blank(), shown = blank()
  let fin = 0, reach = COUNT, busy = false
  /** Pushes fin i of a row down, fully or by a share. */
  function push(name: Row, i: number, share: number) {
    for (const row of name === 'estimate' ? SOURCES : [name]) load[row][i] = Math.max(load[row][i]!, share)
    busy = true
  }
  return {
    push,
    /** Taps fin i. The push spreads along the rows like a drop in water. */
    tap(i: number) { fin = i; reach = 0; busy = true },
    /** The heights in the picture: those of the rows with the marks of the hand. */
    shown,
    /** True while a mark is left. */
    get busy() { return busy },
    advance(dt: number) {
      const give = 1 - Math.exp(-GIVE * dt), hold = Math.exp(-RETURN * dt), next = Math.min(COUNT, reach + SPREAD * dt)
      for (let d = Math.ceil(reach); d < next; d++) for (const i of [fin - d, fin + d]) if (i >= 0 && i < COUNT) push('estimate', i, Math.exp(-d / FADE))
      reach = next
      let most = 0
      for (const name of SOURCES) for (let i = 0; i < COUNT; i++) {
        dip[name][i]! += (load[name][i]! - dip[name][i]!) * give
        load[name][i]! *= hold
        most = Math.max(most, load[name][i]!, dip[name][i]!)
      }
      for (let i = 0; i < COUNT; i++) {
        const blue = 1 - DEPTH * dip.prediction[i]!, yellow = 1 - DEPTH * dip.reading[i]!
        shown.prediction[i] = height.prediction[i]! * blue
        shown.reading[i] = height.reading[i]! * yellow
        shown.estimate[i] = height.estimate[i]! * blue * yellow
      }
      busy = most > 1e-3 || reach < COUNT
    }
  }
}

// ---------- Labels and framing, in CSS pixels ----------

/** Left, top, right and bottom edge. */
type Box = readonly [number, number, number, number]
interface Size { width: number; height: number }
interface Point { x: number; y: number }

/** The outline of the three rows as the camera sees it. */
interface Skyline { x: Float32Array; y: Float32Array; peak: Record<Row, Point>; bead: Point }
const skyline = (): Skyline => ({
  x: new Float32Array(3 * COUNT), y: new Float32Array(3 * COUNT), bead: { x: 0, y: 0 },
  peak: { prediction: { x: 0, y: 0 }, reading: { x: 0, y: 0 }, estimate: { x: 0, y: 0 } }
})
/** Fills a skyline from the fin heights. `see` turns a point of the scene into a point of the picture. */
function trace(out: Skyline, height: Heights, unit: number, gain: number, see: (x: number, y: number, z: number, out: Point) => void) {
  const at: Point = { x: 0, y: 0 }
  ROWS.forEach((name, k) => {
    const h = height[name]
    let sum = 0, middle = 0, most = 0
    for (let i = 0; i < COUNT; i++) {
      see(worldX(bandV(i)), PLACE[name], RAIL + h[i]! * unit, at)
      out.x[k * COUNT + i] = at.x; out.y[k * COUNT + i] = at.y
      const weight = Math.max(0, h[i]!) ** 4
      sum += weight; middle += weight * i; most = Math.max(most, h[i]!)
    }
    see(worldX(bandV(sum > 1e-9 ? middle / sum : 57)), PLACE[name], RAIL + most * unit, out.peak[name])
  })
  see(lerp(worldX(V_PREDICTED), worldX(READING), gain), ROD_Y, ROD_Z, out.bead)
}

type Tags = Record<Row | 'share', Size>
type Spots = Record<Row | 'share', Point>
const apart = (x: number, y: number, size: Size, boxes: readonly Box[]) =>
  boxes.every(([left, top, right, bottom]) => x > right + 26 || x + size.width < left - 26 || y > bottom + 14 || y + size.height < top - 14)
/** True when two labels run into each other. */
const clash = (a: Point, m: Size, b: Point, n: Size) =>
  a.x < b.x + n.width + 4 && b.x < a.x + m.width + 4 && a.y < b.y + n.height && b.y < a.y + m.height
/** True when no fin runs through a label. */
const bare = (sky: Skyline, { x, y }: Point, size: Size) => {
  for (let i = 0; i < 3 * COUNT; i++) if (sky.y[i]! < y + size.height && sky.x[i]! > x - 4 && sky.x[i]! < x + size.width + 4) return false
  return true
}

/** Finds a place for every label: at its own peak, clear of the fins, of the other labels and of the words of the page. */
function arrange(sky: Skyline, tags: Tags, words: readonly Box[], width: number): Spots {
  const lift = 9, air = 10
  /** Left and right end of the fins that rise above the height y. */
  const over = (y: number, rows: readonly number[] = [0, 1, 2]) => {
    let left = Infinity, right = -Infinity
    for (const k of rows) for (let i = k * COUNT; i < (k + 1) * COUNT; i++) if (sky.y[i]! < y) { left = Math.min(left, sky.x[i]!); right = Math.max(right, sky.x[i]!) }
    return { left, right }
  }
  const { prediction, reading, estimate } = sky.peak, wide = tags.estimate.width, line = tags.estimate.height + 2
  /** How far right yellow can go, and how far left red can go on the line of the blue label. */
  const edge = width - 8 - tags.reading.width, room = 8 + tags.prediction.width + air
  const blue = { x: 0, y: prediction.y - lift - tags.prediction.height }
  const yellow = { x: Math.min(reading.x - 8, edge), y: reading.y - lift - tags.reading.height }
  const level = (a: number, b: number) => Math.abs(a - b) < line
  // Red sits on top of its peak. When the blue row behind stands taller, that is its free right side.
  const top = estimate.y - lift - tags.estimate.height
  const x = Math.max(estimate.x - wide / 2, over(top + tags.estimate.height, [0]).right + air)
  // Where another label is as high, red makes room for it: to the left of yellow, to the right of blue, or a line higher.
  const places: Point[] = [
    { x: level(yellow.y, top) ? Math.min(x, Math.max(yellow.x - air - wide, estimate.x - wide + 16)) : x, y: top },
    { x: Math.max(x, room), y: top },
    { x, y: Math.min(top, ...[yellow, blue].filter(label => level(label.y, top)).map(label => label.y - line)) }
  ]
  const red = places.find(place => (!level(yellow.y, place.y) || place.x + wide + air <= edge) && (!level(blue.y, place.y) || place.x >= room)
    && apart(place.x, place.y, tags.estimate, words)) ?? places[2]!
  yellow.x = Math.min(edge, Math.max(yellow.x, over(yellow.y + tags.reading.height).right + air, level(yellow.y, red.y) ? red.x + wide + air : 0))
  // Blue hangs on the left of its peak and slides down the flank until no word is in the way.
  for (let step = 0; step < 40; step++, blue.y += 5) {
    blue.x = Math.max(8, Math.min(prediction.x + 8, over(blue.y + tags.prediction.height).left - air) - tags.prediction.width)
    if (level(blue.y, red.y)) blue.x = Math.max(8, Math.min(blue.x, red.x - air - tags.prediction.width))
    if (apart(blue.x, blue.y, tags.prediction, words)) break
  }
  const share = { x: clamp(sky.bead.x - tags.share.width / 2, 8, width - 8 - tags.share.width), y: sky.bead.y + 20 }
  return { prediction: blue, reading: yellow, estimate: red, share }
}

// ---------- Shapes and light ----------

/** A straight prism: `outline` in plan, counterclockwise from above, with its top at z = 0. */
function prism(outline: [number, number][], length: number) {
  const position: number[] = [], normal: number[] = []
  const n = outline.length
  for (let i = 0; i < n; i++) {
    const [x0, y0] = outline[i]!, [x1, y1] = outline[(i + 1) % n]!
    const size = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / size, ny = -(x1 - x0) / size
    position.push(x0, y0, -length, x1, y1, -length, x1, y1, 0, x0, y0, -length, x1, y1, 0, x0, y0, 0)
    for (let k = 0; k < 6; k++) normal.push(nx, ny, 0)
  }
  for (let i = 1; i < n - 1; i++) {
    for (const k of [0, i, i + 1]) { position.push(outline[k]![0], outline[k]![1], 0); normal.push(0, 0, 1) }
    for (const k of [0, i + 1, i]) { position.push(outline[k]![0], outline[k]![1], -length); normal.push(0, 0, -1) }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return geometry
}
/** A bar along x with the given outline in the y-z plane, from x0 to x1. */
const bar = (outline: [number, number][], x0: number, x1: number) =>
  prism(outline, x1 - x0).applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1))

/**
 * What one lamp may light, as brightness over the ground, drawn as a mask in front of the lamp.
 * Light on the ground falls with the cube of the distance. The mask holds back the near part, so the
 * ground is evenly lit up to `even` metres in front of the rows and falls off after that.
 */
function gobo(lamp: Lamp, even: number, lit: (x: number, y: number) => number) {
  const size = 256, data = new Uint8Array(size * size * 4)
  const from = lamp.light.position, forward = lamp.target.clone().sub(from).normalize()
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 0, 1)).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward)
  const open = Math.tan(lamp.light.angle), ray = new THREE.Vector3()
  const limit = Math.hypot(from.x, from.y + even, from.z) ** 3
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    ray.copy(forward).addScaledVector(right, ((i + 0.5) / size * 2 - 1) * open).addScaledVector(up, ((j + 0.5) / size * 2 - 1) * open)
    const t = ray.z < -1e-4 ? -from.z / ray.z : 1e4
    const value = 255 * Math.min(1, (t * ray.length()) ** 3 / limit) * lit(from.x + ray.x * t, from.y + ray.y * t)
    data.fill(value, (j * size + i) * 4, (j * size + i) * 4 + 3)
    data[(j * size + i) * 4 + 3] = 255
  }
  const map = new THREE.DataTexture(data, size, size)
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const still = options.reducedMotion
  const rows = createRows(still), hand = createHand(rows.height)
  let targetR = R_EXAMPLE
  /**
   * What the page keeps for itself: lines of text over the picture, the height of the desk and the lowest place
   * for a label. `open` means that the title stands above the picture.
   */
  const page = { words: undefined as Box[] | undefined, open: false, desk: 0, foot: Infinity }
  /** The framing has to be worked out again. */
  let stale = true
  const sky = skyline()

  // ---------- Controls and labels ----------
  const root = document.createElement('div')
  root.className = 'kalman'
  root.innerHTML = `
    <div class="kalman-labels" aria-hidden="true">
      <span class="prediction">Prediction <b>${V_PREDICTED.toFixed(1)}</b></span>
      <span class="reading">Wheel reading <b>${READING.toFixed(1)}</b></span>
      <span class="estimate">Estimate <b data-out="peak"></b></span>
      <span class="share"><b data-out="share"></b> of the ${(READING - V_PREDICTED).toFixed(1)} m/s gap</span>
    </div>
    <div class="kalman-desk">
      <p class="kalman-note">Worked example from this lesson</p>
      <div class="kalman-fader">
        <label for="kalman-noise">Wheel noise σ</label>
        <output data-out="noise" for="kalman-noise" aria-live="off"></output>
        <input type="range" id="kalman-noise" min="${SIGMA_MIN}" max="${SIGMA_MAX}" step="0.01" value="${SIGMA_DEFAULT}">
        <button type="button">Reset</button>
      </div>
      <div class="kalman-result" role="group" aria-label="Result of the update">
        <dl>
          <div><dt>Gain K</dt><dd><output data-out="gain"></output></dd></div>
          <div><dt>Estimate</dt><dd><output data-out="mean"></output><small> m/s</small></dd></div>
          <div><dt>Estimate σ</dt><dd><output data-out="sigma"></output><small> m/s</small></dd></div>
        </dl>
      </div>
    </div>`
  host.append(root)
  const find = <E extends HTMLElement>(selector: string) => root.querySelector<E>(selector)!
  const slider = find<HTMLInputElement>('input'), reset = find<HTMLButtonElement>('button')
  const desk = find('.kalman-desk'), note = find('.kalman-note'), result = find('.kalman-result')
  const tag = (name: string) => ({ element: find(`.kalman-labels .${name}`), width: 0, height: 0, x: NaN, y: NaN })
  const tags = { prediction: tag('prediction'), reading: tag('reading'), estimate: tag('estimate'), share: tag('share') }

  // Built in parts with a pause after each, so that the page can answer the reader in between.
  const create: CreateSet = async ({ renderer, quality, pause }) => {
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 90)
    const air = createAir(renderer)
    scene.environment = air.texture
    scene.environmentIntensity = 0.06
    await pause()

    // ---------- Ground ----------
    // Smoother than the usual apron, so that each lamp leaves its sheen on its own side of the picture.
    const floor = createFloor({ size: 70, quality, joints: 0, wet: 0.5, smooth: true, colour: new THREE.Color().setRGB(0.13, 0.13, 0.1326, THREE.LinearSRGBColorSpace) })
    scene.add(floor.mesh)
    await pause()

    // ---------- Lamps ----------
    const lamps = createLamps(quality, {}, {}, { beam: 23.6, radius: 0.045, shadow: quality === 'high' ? 3072 : 1024, normalBias: 0.006, bias: -0.0004, reach: 2 })
    // A lamp walks around the middle of the rows and looks at a point on the ground in front of them.
    const place = (lamp: Lamp, azimuth: number, elevation: number, level: number) => {
      const a = degToRad(azimuth), e = degToRad(elevation)
      lamp.target.set(-0.45, -1.95, 0)
      const dx = Math.cos(a) * Math.cos(e) * LAMP_DISTANCE - lamp.target.x, dy = Math.sin(a) * Math.cos(e) * LAMP_DISTANCE + PLACE.reading - lamp.target.y, dz = Math.sin(e) * LAMP_DISTANCE
      const distance = Math.hypot(dx, dy, dz)
      Object.assign(lamp.pose, { distance, azimuth: radToDeg(Math.atan2(dy, dx)), elevation: radToDeg(Math.asin(dz / distance)), level })
      lamp.aim()
      if (quality === 'low') lamp.light.shadow.radius = 1.2
    }
    place(lamps.blue, BLUE_AT, LAMP_HEIGHT, 1); place(lamps.yellow, YELLOW_AT, LAMP_HEIGHT, 1)
    // The lit ground starts just behind the last row and widens towards the reader.
    const pool = (x: number, y: number) =>
      (1 - ramp(y, PLACE.prediction + 0.25, PLACE.prediction + 1.4)) * (1 - ramp(Math.abs(x + 0.2) - 5.7 + 0.35 * (y - 2), -0.6, 1.5))
    const masks: THREE.Texture[] = []
    for (const lamp of [lamps.blue, lamps.yellow]) {
      await pause()
      masks.push(lamp.light.map = gobo(lamp, 2, pool))
    }
    await pause()
    lamps.blue.light.penumbra = lamps.yellow.light.penumbra = 0.12
    // A weak level light from the front shows the paint. It lies flat on the ground, so the shadows keep their colour.
    const fill = new THREE.DirectionalLight(0xffffff, 0)
    scene.add(lamps.group, fill, fill.target)

    // ---------- Fins ----------
    const enamel = (r: number, g: number, b: number) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace), roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.22
    })
    const paint: Record<Row, THREE.MeshPhysicalMaterial> = { prediction: enamel(0.02, 0.19, 0.95), reading: enamel(0.98, 0.66, 0.02), estimate: enamel(RED.r * 1.1, RED.g, RED.b) }
    // A shallow wedge with its thin edge to the reader. The gaps between the fins let as much light
    // through as the fins hold back, so the shadows stay separate stripes and weave where they cross.
    // It is longer than the tallest fin is high, so that the foot always stays inside the rail.
    const fin = prism([[-0.005, -0.017], [0.005, -0.017], [0.026, 0.017], [-0.026, 0.017]], 8.4)
    const meshes = ROWS.map(name => {
      const mesh = new THREE.InstancedMesh(fin, paint[name], COUNT)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      scene.add(mesh)
      return mesh
    })

    // ---------- Rails, scale and numerals ----------
    const steel = new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.7, roughness: 0.4 })
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ec, roughness: 0.55 })
    const profile: [number, number][] = [[-0.15, 0], [0.15, 0], [0.15, RAIL - 0.025], [0.12, RAIL], [-0.12, RAIL], [-0.15, RAIL - 0.025]]
    const cap: [number, number][] = [[-0.17, 0], [0.17, 0], [0.17, RAIL + 0.015], [-0.17, RAIL + 0.015]]
    const metal: THREE.BufferGeometry[] = []
    for (const name of ROWS) for (const piece of [bar(profile, -END, END), bar(cap, -END - 0.07, -END), bar(cap, END, END + 0.07)]) metal.push(piece.translate(0, PLACE[name], 0))
    const marks: THREE.BufferGeometry[] = []
    for (let i = 0; i <= 30; i++) {
      const tall = i % 5 === 0 ? RAIL : RAIL * 0.5, wide = i % 5 === 0 ? 0.024 : 0.013
      marks.push(new THREE.BoxGeometry(wide, 0.012, tall).toNonIndexed().translate(worldX(V_MIN + i / 10), -0.152, tall / 2 + 0.002))
    }
    for (let v = V_MIN; v <= V_MAX; v++) {
      await pause()
      const word = createWord(String(v), white, { height: 0.5, depth: 0.14, tracking: 0.015, curve: 8 })
      for (const letter of word.letters) marks.push(letter.geometry.clone().translate(worldX(v) + letter.position.x, -0.6, 0))
      word.dispose()
    }
    await pause()
    // The gap between prediction and reading as a rod, with a bead at the estimate.
    const x0 = worldX(V_PREDICTED), x1 = worldX(READING)
    for (const x of [x0, x1]) marks.push(new THREE.BoxGeometry(0.045, 0.16, ROD_Z * 2).toNonIndexed().translate(x, ROD_Y, ROD_Z))
    marks.push(new THREE.CylinderGeometry(0.024, 0.024, x1 - x0, 12).toNonIndexed().rotateZ(Math.PI / 2).translate((x0 + x1) / 2, ROD_Y, ROD_Z))
    const solid = [new THREE.Mesh(mergeGeometries(metal), steel), new THREE.Mesh(mergeGeometries(marks.map(piece => piece.index ? piece.toNonIndexed() : piece)), white)]
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.135, 40, 24), paint.estimate)
    for (const mesh of [...solid, bead]) { mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh) }

    await pause()

    const matrix = new THREE.Matrix4()
    function pose(unit: number) {
      ROWS.forEach((name, k) => {
        const mesh = meshes[k]!, height = hand.shown[name]
        for (let i = 0; i < COUNT; i++) mesh.setMatrixAt(i, matrix.makeTranslation(worldX(bandV(i)), PLACE[name], RAIL + 0.004 + height[i]! * unit))
        mesh.instanceMatrix.needsUpdate = true
      })
      bead.position.set(lerp(x0, x1, rows.gain), ROD_Y, ROD_Z)
    }

    // ---------- Camera ----------
    // The picture is composed like a photograph taken with a shift lens. The view turns around the
    // middle of the front rail. `scale` is pixels per metre there, x and y its place in the frame.
    interface Shot { unit: number; scale: number; x: number; y: number }
    const axis = new THREE.Vector3(), point = new THREE.Vector3(), middle = new THREE.Vector3()
    const outline = skyline(), candidate = skyline(), tall = blank()
    let size = { width: 0, height: 0 }, shot: Shot | undefined, goal: Shot = { unit: 1, scale: 1, x: 0, y: 0 }

    /** Stands the camera at the given angles, in degrees. */
    function stand(yaw: number, lift: number) {
      const a = degToRad(yaw), e = degToRad(lift), tilt = e / 2
      camera.position.set(-Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)).multiplyScalar(VIEW_DISTANCE)
      axis.set(Math.sin(a) * Math.cos(tilt), Math.cos(a) * Math.cos(tilt), -Math.sin(tilt))
      camera.lookAt(point.copy(camera.position).add(axis))
      camera.updateMatrixWorld()
      middle.set(0, 0, 0).applyMatrix4(camera.matrixWorldInverse)
    }
    /** Where a point lands relative to the middle, in metres at the distance of the middle, x right and y up. */
    function relative(x: number, y: number, z: number, out: Point) {
      point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
      const k = middle.z / point.z
      out.x = point.x * k - middle.x
      out.y = point.y * k - middle.y
    }
    /** The largest framing in which nothing leaves the picture or runs through the words of the page. */
    function compose({ width, height, compact }: Frame): Shot {
      const { yaw, lift, unit } = compact ? VIEW.compact : VIEW.wide, free = height - page.desk
      const words = page.words ?? (compact ? [] : [[0, 0, width * 0.56, height * 0.45] as const])
      stand(yaw, lift)
      trace(outline, rest(targetR, tall), unit, correct(targetR).gain, relative)
      const side: Point = { x: 0, y: 0 }
      relative(compact ? worldX(15.6) : END + 0.1, compact ? 0 : -0.6, 0, side)
      const put = (from: Point, to: Point, shot: Shot) => { to.x = shot.x + from.x * shot.scale; to.y = shot.y - from.y * shot.scale }
      const fits = (shot: Shot) => {
        for (const name of ROWS) put(outline.peak[name], candidate.peak[name], shot)
        put(outline.bead, candidate.bead, shot)
        if (Math.min(...ROWS.map(name => candidate.peak[name].y)) < 44) return false
        for (let i = 0; i < 3 * COUNT; i++) {
          const x = candidate.x[i] = shot.x + outline.x[i]! * shot.scale, y = candidate.y[i] = shot.y - outline.y[i]! * shot.scale
          for (const [left, , right, bottom] of words) if (x > left - 12 && x < right + 12 && y < bottom + 8) return false
        }
        const spots = arrange(candidate, tags, words, width)
        return ROWS.every((name, k) => spots[name].y >= 6 && bare(candidate, spots[name], tags[name]) && apart(spots[name].x, spots[name].y, tags[name], words)
          && !ROWS.slice(k + 1).some(other => clash(spots[name], tags[name], spots[other], tags[other])))
          && spots.share.y + tags.share.height < page.foot
      }
      // On a wide picture the front rail ends near the right edge. On a phone the estimate stands near the middle.
      const anchors = compact ? [0.52, 0.48, 0.44, 0.4].map(k => k * width) : [26, 60, 95, 130].map(k => width - k)
      const largest = compact ? width / 9.4 : width * (page.open ? 0.09 : 0.06)
      const at = (scale: number, anchor: number, y: number): Shot => ({ unit, scale, x: anchor - side.x * scale, y })
      for (let scale = largest; scale > largest * 0.4; scale *= 0.975) {
        for (const anchor of anchors) for (let y = free * 0.6; y < free * 0.95; y += 6) {
          const next = at(scale, anchor, y)
          if (fits(next)) return next
        }
      }
      return at(largest * 0.6, anchors[1]!, free * 0.85)
    }
    function shoot(frame: Frame) {
      const { width, height, pointer, dt } = frame, { yaw, lift } = frame.compact ? VIEW.compact : VIEW.wide
      const resized = width !== size.width || height !== size.height
      if (stale || resized) { goal = compose(frame); stale = false }
      if (!shot || resized || still) shot = { ...goal }
      // The camera steps back or closer while the rows grow or sink.
      for (const key of ['scale', 'x', 'y'] as const) shot[key] = approach(shot[key], goal[key], 3.2, dt)
      size = { width, height }
      stand(yaw + pointer.x * 1.5, lift + pointer.y * 1.2)
      camera.fov = radToDeg(2 * Math.atan(height / 2 / (shot.scale * -middle.z)))
      camera.setViewOffset(width, height, width / 2 + middle.x * shot.scale - shot.x, height / 2 - middle.y * shot.scale - shot.y, width, height)
    }
    /** Where a point of the scene appears in the picture, in CSS pixels. */
    function see(x: number, y: number, z: number, out: Point) {
      point.set(x, y, z).project(camera)
      out.x = (point.x * 0.5 + 0.5) * size.width
      out.y = (0.5 - point.y * 0.5) * size.height
    }

    // ---------- Touch ----------
    /** Half the width of the hand in CSS pixels, and the last place of the pointer. */
    const REACH = 24
    let last = NaN
    const foot: Point = { x: 0, y: 0 }
    /** Calls `found` for every fin that stands at the height y of the picture, with its place across. */
    function feel(y: number, found: (name: Row, i: number, x: number) => void) {
      ROWS.forEach((name, k) => {
        for (let i = 0; i < COUNT; i++) {
          const x = sky.x[k * COUNT + i]!, tip = sky.y[k * COUNT + i]!
          see(worldX(bandV(i)), PLACE[name], RAIL, foot)
          if (y > tip && y < foot.y) found(name, i, lerp(x, foot.x, (y - tip) / (foot.y - tip)))
        }
      })
    }
    const brush = (event: PointerEvent) => {
      const box = host.getBoundingClientRect(), to = event.clientX - box.left, from = Number.isNaN(last) ? to : last
      feel(event.clientY - box.top, (name, i, x) => {
        const off = Math.max(Math.min(from, to) - x, x - Math.max(from, to), 0) / REACH
        if (off < 1) hand.push(name, i, 1 - off * off)
      })
      last = to
    }
    const touch = (event: PointerEvent) => {
      const box = host.getBoundingClientRect(), at = event.clientX - box.left
      let fin = -1, nearest = REACH
      feel(event.clientY - box.top, (_, i, x) => { if (Math.abs(x - at) < nearest) { nearest = Math.abs(x - at); fin = i } })
      if (fin >= 0) hand.tap(fin)
      last = at
    }
    const leave = () => { last = NaN }
    if (!still) {
      host.addEventListener('pointermove', brush, { passive: true })
      host.addEventListener('pointerdown', touch, { passive: true })
      host.addEventListener('pointerleave', leave)
    }

    let unit = 0
    const set: StageSet = {
      scene, camera,
      look: { glow: 0.35, vignette: 0.15 },
      busy: () => true,
      update(frame) {
        const moving = rows.advance(frame.dt) || hand.busy
        shoot(frame)
        if (moving || goal.unit !== unit) { unit = goal.unit; hand.advance(frame.dt); pose(unit) }
        trace(sky, rows.height, unit, rows.gain, see)
        // The lamps come up on an empty rail. After that they breathe, very slowly.
        const up = still ? 1 : ramp(rows.clock, 0.05, 1.4)
        const breath = still ? 0 : Math.sin(frame.time * 0.3), elevation = LAMP_HEIGHT + breath * 0.8 + frame.pointer.y * 2
        place(lamps.blue, BLUE_AT + breath * 2.4 - frame.pointer.x * 5, elevation, 2.3 * up)
        place(lamps.yellow, YELLOW_AT - breath * 2.4 - frame.pointer.x * 5, elevation, 2.3 * up)
        fill.position.set(camera.position.x, camera.position.y, 0)
        fill.intensity = 1.8 * up
      },
      before: renderer => floor.reflect(renderer, scene, camera),
      dispose() {
        host.removeEventListener('pointermove', brush)
        host.removeEventListener('pointerdown', touch)
        host.removeEventListener('pointerleave', leave)
        for (const item of [floor, lamps, fill, air, fin, bead.geometry, steel, white, ...masks, ...meshes, ...Object.values(paint), ...solid.map(mesh => mesh.geometry)]) item.dispose()
      }
    }
    return set
  }

  /** Moves the labels to their places after each frame. */
  function follow(frame: Frame) {
    const spots = arrange(sky, tags, page.words ?? [], frame.width)
    const clock = still ? 60 : rows.clock
    const shown = { prediction: ramp(clock, 1.5, 2.1), reading: ramp(clock, 2.3, 2.9), estimate: ramp(clock, 3.8, 4.4), share: ramp(clock, 3.8, 4.4) }
    for (const name of [...ROWS, 'share'] as const) {
      const item = tags[name], to = spots[name]
      if (still || shown[name] < 0.05) { item.x = to.x; item.y = to.y }
      // A label makes way at once when fins come towards it, and glides when they draw back.
      const x = approach(item.x, to.x, 16, frame.dt), y = approach(item.y, to.y, 14, frame.dt)
      item.x = name === 'prediction' ? Math.min(x, to.x) : name === 'reading' ? Math.max(x, to.x) : x
      item.y = name === 'share' ? y : Math.min(y, to.y)
      item.element.style.transform = `translate(${item.x.toFixed(1)}px,${item.y.toFixed(1)}px)`
      item.element.style.opacity = shown[name].toFixed(2)
    }
  }

  function readouts() {
    const { gain, mean, variance } = correct(targetR), noise = Math.sqrt(targetR).toFixed(2)
    const text: Record<string, string> = {
      gain: gain.toFixed(2), mean: mean.toFixed(2), peak: mean.toFixed(2),
      sigma: Math.sqrt(variance).toFixed(2), noise: `${noise} m/s`, share: `${Math.round(gain * 100)}%`
    }
    for (const output of root.querySelectorAll<HTMLElement>('[data-out]')) output.textContent = text[output.dataset.out!]!
    slider.setAttribute('aria-valuetext', `${noise} metres per second`)
  }

  /** Reads the sizes of the labels, the desk and the lines of text that the page puts over the picture. */
  function measure() {
    const mine = host.getBoundingClientRect(), title = host.closest('.lesson-head')?.querySelector('.lesson-title')
    const range = document.createRange(), lines: Box[] = []
    for (const element of [...title?.children ?? [], note]) {
      range.selectNodeContents(element)
      for (const line of range.getClientRects()) {
        const rim = line.height * 0.1
        if (line.bottom > mine.top && line.top < mine.top + mine.height / 2) lines.push([line.left - mine.left, line.top + rim - mine.top, line.right - mine.left, line.bottom - rim - mine.top])
      }
    }
    page.words = title ? lines : undefined
    page.open = title ? title.getBoundingClientRect().bottom <= mine.top + 1 : false
    page.desk = desk.offsetHeight
    page.foot = result.getBoundingClientRect().top - mine.top - 10
    for (const item of Object.values(tags)) { item.width = item.element.offsetWidth; item.height = item.element.offsetHeight }
    stale = true
    mounted.stage.wake()
  }
  const change = () => {
    targetR = varianceOf(slider.value)
    rows.set(targetR)
    readouts()
    stale = true
    mounted.stage.wake()
  }
  const restore = () => { slider.value = SIGMA_DEFAULT; change() }

  readouts()
  const mounted = mountSet(host, create, {
    still,
    label: `Conceptual sculpture on a dark apron. Three rows of metal fins form bell curves over a velocity scale from ${V_MIN} to ${V_MAX} metres per second. The blue prediction at ${V_PREDICTED.toFixed(1)} and the yellow wheel reading at ${READING.toFixed(1)} combine into a narrower, taller red estimate at ${correct(R_EXAMPLE).mean.toFixed(1)}. Two lamps behind the rows throw their shadows towards the viewer.`,
    onShow: () => root.classList.add('ready'),
    onFrame: follow
  })
  slider.addEventListener('input', change)
  reset.addEventListener('click', restore)
  const watch = new ResizeObserver(measure)
  watch.observe(root)
  void document.fonts.ready.then(measure)
  measure()

  return {
    dispose() {
      watch.disconnect()
      slider.removeEventListener('input', change)
      reset.removeEventListener('click', restore)
      mounted.dispose()
      root.remove()
    }
  }
}
