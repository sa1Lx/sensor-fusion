// Two readings of one pointer, and a small Kalman filter that fuses them. The
// cursor of the site draws both. Lengths are in CSS pixels, times in seconds.
//
// The inertial reading works like an IMU. A mass on springs feels the
// acceleration of the hand. Summed once it gives a velocity, summed twice a
// position. It is smooth and never waits, but a scale error and a bias are
// summed along with it, so left alone it runs away.
//
// The counted reading works like a wheel speed sensor. It counts whole steps and
// reports a few times a second. It cannot run away, but it is late and it jumps.
//
// On each axis the filter carries a position x, a velocity v and the bias b it
// believes in. The reading r of the mass moves them on, once per time step dt:
//
//   v ← v + (r − b) dt
//   x ← x + v dt
//
// Every report of the counter corrects all three. Once the count has stood still
// for a moment the filter also uses v = 0, which is how a standing car gives away
// the bias of its IMU. The inertial reading is led back to the filter all the
// time, but slowly. That is why the two readings part while the hand moves and
// meet again when it rests.

import { reading, step, type MassState, type Suspension } from './proofmass.ts'

export interface Instruments {
  /** The mass that feels the hand, and its springs. */
  springs: Suspension
  /** The inertial reading is too large by this share. */
  scale: number
  /** Constant offset of the inertial reading, px/s². It points another way after every rest. */
  bias: number
  /** Length of one count, px. */
  pitch: number
  /** Time between two reports of the counter, s. */
  period: number
}

/** Illustrative values. The errors are far larger than those of a real sensor, so that they can be seen. */
export const instruments: Instruments = {
  springs: { omega: 58, zeta: 0.62 }, scale: 0.06, bias: 170, pitch: 4, period: 1 / 15
}

/** What the filter assumes about them. */
const belief = {
  /** Noise of the inertial reading at rest: growth of the velocity variance, px²/s³. */
  noise: 900,
  /** Share of a reading that may be wrong while the mass is still swinging, and for how long, s. */
  doubt: 0.25, memory: 0.1,
  /** Slow change of the bias: growth of its variance, (px/s²)²/s. */
  wander: 4000,
  /** One sigma of the speed of a hand at rest, px/s. */
  rest: 3,
  /** Reports without a new count before the hand is taken to be at rest. */
  quiet: 2,
  /** Time in which the inertial reading closes most of its distance to the filter, s. */
  recall: 0.18
}

/** Longest time step, s. Longer frames are split. */
const TICK = 1 / 90

export interface Axis {
  /** Where the system says the pointer is, and how fast it moves. The filter never sees these. */
  hand: number
  rate: number
  mass: MassState
  bias: number
  /** Position and velocity according to the inertial reading. */
  inertial: number
  drift: number
  /** The last report of the counter. */
  counted: number
  /** The filter: position, velocity and bias. */
  x: number
  v: number
  b: number
}

export interface Pointer {
  made: Instruments
  across: Axis
  down: Axis
  /** Covariance of x, v and b in the order xx, xv, xb, vv, vb, bb. Both axes share it. */
  p: number[]
  /** Time since the last report, s. */
  since: number
  /** Reports in a row without a new count. */
  quiet: number
  /** How often the pointer has started to move. It sets the direction of the bias. */
  starts: number
}

const axis = (at: number): Axis => ({
  hand: at, rate: 0, mass: { x: 0, v: 0 }, bias: 0, inertial: at, drift: 0, counted: at, x: at, v: 0, b: 0
})

/** A pointer at rest, with everything in agreement about where it is. */
export function createPointer(x: number, y: number, made: Instruments = instruments): Pointer {
  const pointer: Pointer = { made, across: axis(x), down: axis(y), p: [], since: 0, quiet: 0, starts: 0 }
  start(pointer)
  return pointer
}

/** Call when the pointer moves off after a rest. The bias has changed, and the filter has to learn it again. */
export function start(pointer: Pointer): void {
  const { made, across, down } = pointer
  // Turned by the golden angle each time, so that it never repeats and needs no random numbers.
  const angle = 0.6 + 2.39996 * pointer.starts++
  across.bias = made.bias * Math.cos(angle)
  down.bias = made.bias * Math.sin(angle)
  across.b = down.b = 0
  pointer.p = [made.pitch ** 2 / 12, 0, 0, belief.rest ** 2, 0, made.bias ** 2 / 2]
  pointer.since = pointer.quiet = 0
}

/** The position is certain, as when a button goes down. Everything starts again from it. */
export function fix(pointer: Pointer, x: number, y: number): void {
  pointer.across = axis(x)
  pointer.down = axis(y)
  start(pointer)
}

/** One sigma of the fused position on one axis, px. */
export const spread = (pointer: Pointer) => Math.sqrt(pointer.p[0])

/** Distance between the two readings, px. */
export const gap = ({ across, down }: Pointer) =>
  Math.hypot(across.inertial - across.counted, down.inertial - down.counted)

/** True once the count stands still and the two readings have met. */
export const settled = (pointer: Pointer) =>
  pointer.quiet > belief.quiet && gap(pointer) < 0.4 && Math.hypot(pointer.across.drift, pointer.down.drift) < 2

/**
 * Shortens an offset so that it stays within `limit` and keeps its direction. Small
 * offsets hardly change. The cursor uses it to draw both readings near the pointer.
 */
export function squeeze(x: number, y: number, limit: number): [number, number] {
  const share = 1 / Math.sqrt(1 + (x * x + y * y) / (limit * limit))
  return [x * share, y * share]
}

/** Moves the hand in a straight line to x, y over dt seconds and works out what each reading makes of it. */
export function advance(pointer: Pointer, x: number, y: number, dt: number): void {
  if (!(dt > 0)) return
  const { across, down } = pointer
  const parts = Math.ceil(dt / TICK), h = dt / parts
  const dx = (x - across.hand) / parts, dy = (y - down.hand) / parts
  for (let i = 0; i < parts; i++) {
    const felt = Math.hypot(sense(pointer, across, dx, h), sense(pointer, down, dy, h))
    predict(pointer.p, felt, h)
    pointer.since += h
    if (pointer.since >= pointer.made.period) {
      pointer.since -= pointer.made.period
      report(pointer)
    }
  }
  // The sum of many small parts is not quite the whole.
  across.hand = x
  down.hand = y
}

/** One time step of the inertial reading on one axis. Returns what the mass felt, px/s². */
function sense({ made }: Pointer, one: Axis, moved: number, h: number): number {
  const rate = moved / h
  step(one.mass, (rate - one.rate) / h, made.springs, h)
  one.hand += moved
  one.rate = rate
  const felt = reading(one.mass.x, made.springs.omega)
  const push = felt * (1 + made.scale) + one.bias - one.b
  // Lead the inertial reading back first, while both still speak of the same moment. Then move both on.
  const share = 1 - Math.exp(-h / belief.recall)
  one.drift += share * (one.v - one.drift) + push * h
  one.inertial += share * (one.x - one.inertial) + one.drift * h
  one.v += push * h
  one.x += one.v * h
  return felt
}

/** Carries the covariance over one time step. A large reading is less certain than a small one. */
function predict(p: number[], felt: number, h: number): void {
  const [xx, xv, xb, vv, vb, bb] = p
  const noise = belief.noise + belief.memory * (belief.doubt * felt) ** 2
  p[5] = bb + belief.wander * h
  p[4] = vb - bb * h
  p[3] = vv - 2 * vb * h + bb * h * h + noise * h
  p[2] = xb + p[4] * h
  const xv1 = xv - xb * h
  p[1] = xv1 + p[3] * h
  p[0] = xx + 2 * xv1 * h + p[3] * h * h
}

/** The counter reports and the filter corrects itself. */
function report(pointer: Pointer): void {
  const { made, across, down, p } = pointer
  let moved = false
  for (const one of [across, down]) {
    const now = Math.round(one.hand / made.pitch) * made.pitch
    if (now !== one.counted) moved = true
    one.counted = now
  }
  pointer.quiet = moved ? 0 : pointer.quiet + 1

  // A count is wrong by up to half a step either way, all errors equally likely.
  correct(pointer, [p[0], p[1], p[2]], p[0] + made.pitch ** 2 / 12, one => one.counted - one.x)
  if (pointer.quiet >= belief.quiet) correct(pointer, [p[1], p[3], p[4]], p[3] + belief.rest ** 2, one => -one.v)
}

/** One Kalman update. `c` is the covariance of x, v and b with the measured quantity, `s` the variance of the innovation. */
function correct({ across, down, p }: Pointer, c: [number, number, number], s: number, innovation: (one: Axis) => number): void {
  const [kx, kv, kb] = c.map(value => value / s)
  for (const one of [across, down]) {
    const y = innovation(one)
    one.x += kx * y
    one.v += kv * y
    one.b += kb * y
  }
  p[0] -= kx * c[0]
  p[1] -= kx * c[1]
  p[2] -= kx * c[2]
  p[3] -= kv * c[1]
  p[4] -= kv * c[2]
  p[5] -= kb * c[2]
}
