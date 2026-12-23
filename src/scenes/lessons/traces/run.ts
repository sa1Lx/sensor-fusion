// The twelve seconds that the Day 01 scene plays, worked out once from the
// lesson's own model with its "Combined sensor errors" preset. Everything here
// is a pure function of time, so the fader can jump anywhere and back.

// @ts-ignore The model is plain JavaScript owned by the Day 01 lesson.
import { presets, simulate } from '../../../../content/day-01/media/model.js'
import { clamp, ramp } from '../../rig/palette.ts'

export type Source = 'truth' | 'wheel' | 'imu' | 'v'
export const SOURCES: Source[] = ['truth', 'wheel', 'imu', 'v']
export type Sample = Record<Source | 't', number>
/** Gives the page a turn. Whatever takes long to build waits for it between its steps. */
export type Pause = () => Promise<void>

/** Length of the run in seconds. */
export const DURATION = 12
/** Road and wheel both move this many times slower than the numbers say, so that the spokes can be read. */
export const SLOWER = 12
/** Height of the hub above the road and rolling radius of the wheel on screen, in metres. */
export const HUB = 0.2575

/** What the scene needs to know about one instant. */
export interface Moment extends Sample {
  /** Distance the wheel has travelled and its speed over the road, both slowed, in m and m/s. */
  road: number
  speed: number
  /** How far the wheel has turned and how fast it turns, both slowed, in rad and rad/s. */
  angle: number
  spin: number
  /** Lamp levels, 0 to 1. */
  blue: number
  yellow: number
  /** Warmth of the brake disc, 0 to 1. Illustrative. */
  heat: number
  /** Deceleration of the car in m/s². Negative while it speeds up. */
  braking: number
}

const samples = simulate(presets[5].slice(1) as [number, number, number, number, number, number, number]).samples as Sample[]
const count = samples.length
const step = DURATION / (count - 1)

const column = (value: (i: number) => number) => Float32Array.from({ length: count }, (_, i) => value(i))
/** Mean of a value over a tenth of a second either side, which takes out the sensor noise. */
const steady = (value: (i: number) => number, reach = 5) => column(i => {
  let sum = 0, n = 0
  for (let j = Math.max(0, i - reach); j <= Math.min(count - 1, i + reach); j++) { sum += value(j); n++ }
  return sum / n
})
const running = (rate: (i: number) => number) => {
  const out = new Float32Array(count)
  for (let i = 1; i < count; i++) out[i] = out[i - 1] + (rate(i - 1) + rate(i)) / 2 * step
  return out
}

const wheel = steady(i => Math.max(0, samples[i].wheel))
const wheelError = steady(i => samples[i].wheel - samples[i].truth)
const imuError = steady(i => samples[i].imu - samples[i].truth)
const braking = steady(i => i ? (samples[i - 1].truth - samples[i].truth) / step : 0, 2)

const road = running(i => samples[i].truth / SLOWER)
const angle = running(i => wheel[i] / SLOWER / HUB)

// The disc warms by braking force times wheel speed and cools with the air. A
// locked wheel does no work in the brake, so the disc fades while the tyre burns.
const heat = new Float32Array(count)
for (let i = 1; i < count; i++) heat[i] = heat[i - 1] + step * (Math.max(0, braking[i]) * wheel[i] - heat[i - 1] / 1.5)
const hottest = heat.reduce((a, b) => Math.max(a, b))

/** Speed at which the tyre slides over the road, in m/s of the real run. */
const slide = column(i => Math.abs(wheelError[i]))
/** Smoke needs a fast slide and rubber that has had time to heat up. Only the lockup reaches it, the wheelspin stays just below. */
const smoke = new Float32Array(count)
for (let i = 1; i < count; i++) smoke[i] = smoke[i - 1] + (ramp(slide[i], 11, 19) - smoke[i - 1]) * step / 0.32
/** Rubber left on the road, 0 to 1. */
const rubber = column(i => clamp((slide[i] - 1) / 15, 0, 1))

let widest = 0
for (let i = 0; i < count; i++) if (wheelError[i] < wheelError[widest]) widest = i
/** The instant the scene is about: shortly after the gap between road and wheel is widest, when the mark is long and the smoke has risen. */
export const LOCKED = Math.round((samples[widest].t + 0.72) * 50) / 50
/** Slowed length of the whole run in metres. */
export const TRAVEL = road[count - 1]

const read = (values: ArrayLike<number>, t: number) => {
  const f = clamp(t / step, 0, count - 1), i = Math.min(count - 2, Math.floor(f)), k = f - i
  return values[i] + (values[i + 1] - values[i]) * k
}
const start = read(angle, LOCKED)
const columns = Object.fromEntries(SOURCES.map(key => [key, column(i => samples[i][key])])) as Record<Source, Float32Array>

/**
 * One rule for both lamps: a lamp is as bright as its sensor is right. It is
 * full while the reading, freed from noise, lies within 1 m/s of the true speed
 * and out once it is 8 m/s wrong. The blue lamp therefore fades a little as the
 * IMU drifts, and the yellow one fails when the wheel spins up or locks.
 */
const trust = (error: number) => 1 - ramp(Math.abs(error), 1, 8)
/** A failing lamp stutters twice on its way out and on its way back. Never more, so that nothing flashes. */
const falter = (level: number) => level * (1 - 0.62 * Math.exp(-(((level - 0.68) / 0.07) ** 2)) - 0.6 * Math.exp(-(((level - 0.36) / 0.06) ** 2)))

export function momentAt(t: number): Moment {
  return {
    t, truth: read(columns.truth, t), wheel: read(columns.wheel, t), imu: read(columns.imu, t), v: read(columns.v, t),
    road: read(road, t), speed: read(columns.truth, t) / SLOWER,
    // The wheel is modelled in the position it holds when it locks.
    angle: read(angle, t) - start, spin: read(wheel, t) / SLOWER / HUB,
    blue: trust(read(imuError, t)), yellow: falter(trust(read(wheelError, t))),
    heat: read(heat, t) / hottest, braking: read(braking, t)
  }
}

/** The traces as they are drawn: every second sample. */
export const traces = (source: Source) => samples.filter((_, i) => i % 2 === 0).map(sample => ({ t: sample.t, v: sample[source] }))

/** Stretches of the run in which the wheel turns at least a fifth faster or slower than the road. */
export const slips = (() => {
  const out: { from: number; to: number; locked: boolean }[] = []
  for (let i = 0; i < count; i++) {
    const { t, truth } = samples[i], ratio = truth > 2 ? wheelError[i] / truth : 0, last = out.at(-1)
    if (Math.abs(ratio) < 0.2) continue
    if (last && t - last.to < 0.3 && last.locked === ratio < 0) last.to = t
    else out.push({ from: t, to: t, locked: ratio < 0 })
  }
  return out.filter(slip => slip.to - slip.from > 0.5)
})()

/** Rubber on the road for every point the wheel has passed, from the start of the run to its end. */
export function rubberByRoad(cells: number) {
  const out = new Float32Array(cells)
  for (let c = 0, i = 0; c < cells; c++) {
    const x = c / (cells - 1) * TRAVEL
    while (i < count - 2 && road[i + 1] < x) i++
    const k = clamp((x - road[i]) / Math.max(1e-6, road[i + 1] - road[i]), 0, 1)
    out[c] = rubber[i] + (rubber[i + 1] - rubber[i]) * k
  }
  return out
}

/**
 * Smoke behind the tyre. Each breath of it leaves the road at the contact patch,
 * is dragged along by the car for a moment and then stays where it is while the
 * wheel moves on. Fills `out` with pairs of amount per metre and age in seconds
 * for `out.length / 2` cells that reach back `length` metres. Returns the total.
 */
export function smokeBehind(t: number, length: number, out: Float32Array) {
  const cells = out.length / 2, here = read(road, t), DRAG = 0.72, SETTLE = 0.55
  out.fill(0)
  let total = 0, before = 0
  const behind = (then: number) => {
    const age = t - then
    return here - read(road, then) - DRAG * read(columns.truth, then) / SLOWER * SETTLE * (1 - Math.exp(-age / SETTLE))
  }
  for (let then = t, first = true; then > Math.max(0, t - 4); then -= step) {
    const s = behind(then), amount = read(smoke, then) * step
    if (!first && amount > 0) {
      const a = Math.min(s, before) / length * cells, b = Math.max(Math.max(s, before) / length * cells, a + 0.5), each = amount / (b - a)
      for (let c = Math.max(0, Math.floor(a)); c <= Math.min(cells - 1, Math.floor(b)); c++) {
        const share = (Math.min(b, c + 1) - Math.max(a, c)) * each
        if (share <= 0) continue
        out[c * 2] += share; out[c * 2 + 1] += share * (t - then)
      }
      total += amount
    }
    before = s
    first = false
  }
  let age = 0
  for (let c = 0; c < cells; c++) {
    if (out[c * 2] > 1e-6) age = out[c * 2 + 1] / out[c * 2]
    out[c * 2 + 1] = age
    out[c * 2] *= cells / length
  }
  return total
}
