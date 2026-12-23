// The moving part of an accelerometer: a small mass that hangs on springs inside
// a housing. x is where the mass sits relative to the housing, v is how fast that
// changes and a is the acceleration of the housing, all positive along +x. Seen
// from the housing, the mass obeys
//
//   x'' + 2 ζ ω x' + ω² x = −a
//
//   x  m        ω  natural frequency, rad/s
//   v  m/s      ζ  damping ratio, no unit
//   a  m/s²
//
// A steady push settles at x = −a / ω². The mass ends up behind, and twice the
// push gives twice the shift. That is what makes the shift a measurement of a.
//
// Gravity acts on the mass in the same way. A housing at rest on a bench has to
// hold the mass up, so along the vertical axis the springs settle where they
// would for a housing that accelerates upwards at g.
//
// The equation is linear. Multiply all lengths by one factor, stretch time by
// another, and it keeps its form with ω divided by the second factor. The
// homepage uses this to show a movement that is far too small and fast to see.

export interface Suspension {
  /** Natural frequency without damping, rad/s. */
  omega: number
  /** Damping ratio. Below 1 the mass rings, at 1 and above it creeps back. */
  zeta: number
  /** The mass meets a solid stop at this distance from the middle, m. Left out, it can move freely. */
  stop?: number
}

export interface MassState {
  /** Position relative to the housing, m. */
  x: number
  /** Rate of change of x, m/s. */
  v: number
}

/** Where the mass settles under a steady acceleration of the housing, m. x = −a / ω² */
export const staticDeflection = (a: number, omega: number) => -a / (omega * omega)

/** What the electronics work out from a settled shift, m/s². The inverse of `staticDeflection`. */
export const reading = (x: number, omega: number) => -omega * omega * x

/** How much of a free oscillation is left after t seconds, 0 to 1. e^(−ζωt) */
export const envelope = ({ omega, zeta }: Suspension, t: number) => Math.exp(-zeta * omega * t)

/** Time from one swing to the next in seconds. Only defined below critical damping. */
export const dampedPeriod = ({ omega, zeta }: Suspension) => 2 * Math.PI / (omega * Math.sqrt(1 - zeta * zeta))

/** Energy per unit of mass held in the movement and in the springs, J/kg. */
export const energy = ({ x, v }: MassState, omega: number) => 0.5 * v * v + 0.5 * omega * omega * x * x

/**
 * Advances the mass by dt seconds while the housing accelerates at a constant a.
 * The step is the exact solution for that case and not an approximation of it, so
 * it cannot gain energy however long it is, and splitting it changes nothing.
 */
export function step(state: MassState, a: number, { omega, zeta, stop = Infinity }: Suspension, dt: number): void {
  const rest = staticDeflection(a, omega)
  const e = state.x - rest, v = state.v
  const fade = zeta * omega
  const s = omega * Math.sqrt(Math.abs(1 - zeta * zeta))
  // The two basic movements: c starts at 1 with no speed, k starts at 0 with unit speed.
  let c: number, k: number
  if (zeta < 1) {
    const left = Math.exp(-fade * dt)
    c = left * Math.cos(s * dt)
    k = left * Math.sin(s * dt) / s
  } else {
    const slow = Math.exp((s - fade) * dt), fast = Math.exp(-(s + fade) * dt)
    c = (slow + fast) / 2
    k = s * dt > 1e-6 ? (slow - fast) / (2 * s) : slow * dt
  }
  // At ζ = 1 and above, c still carries the decay, so the same two lines hold for every ζ.
  state.x = rest + e * c + (v + fade * e) * k
  state.v = v * c - (fade * v + omega * omega * e) * k
  if (Math.abs(state.x) > stop) {
    state.x = Math.sign(state.x) * stop
    state.v = 0
  }
}

export interface Housing {
  /** Position over the ground, m. */
  position: number
  /** Speed over the ground, m/s. */
  velocity: number
}

/**
 * Moves the housing towards the hand that holds it, without overshoot, and
 * returns the acceleration this took, in m/s². `rate` says how firmly the hand
 * holds on, in 1/s: the housing covers three quarters of a sudden step of the
 * hand in about 2.7 / rate seconds. Exact for a hand that rests during the step.
 */
export function follow(housing: Housing, hand: number, rate: number, dt: number): number {
  const e = housing.position - hand, v = housing.velocity
  const left = Math.exp(-rate * dt)
  const drive = v + rate * e
  housing.position = hand + (e + drive * dt) * left
  housing.velocity = (v - rate * drive * dt) * left
  return (housing.velocity - v) / dt
}

/**
 * Sideways shape of a spring beam that is clamped at both ends when one end is
 * moved by 1. s runs from 0 at the fixed end to 1 at the moved end. This is the
 * bending line of a thin beam with a force at its end and no rotation there.
 */
export const beamShape = (s: number) => s * s * (3 - 2 * s)

/** Slope of `beamShape`. It is zero at both clamps and 1.5 in the middle. */
export const beamSlope = (s: number) => 6 * s * (1 - s)

/**
 * The mass and springs on the homepage, in the units of the picture. Illustrative
 * values, chosen so that the ringing can be followed by eye. Not those of a sensor.
 */
export const exhibit = {
  suspension: { omega: 2 * Math.PI / 1.4, zeta: 0.14, stop: 0.6 } satisfies Suspension,
  /** Distance between a moving finger and its fixed neighbours at rest, m. */
  gap: 0.7,
  /** How firmly the hand holds the housing, 1/s. */
  hand: 13,
  /** Fixed time step, s. */
  tick: 1 / 240
}

/** The shift of the mass as a share of the gap at rest. −1 and 1 would mean contact. */
export const shareOfGap = (x: number, gap = exhibit.gap) => x / gap
