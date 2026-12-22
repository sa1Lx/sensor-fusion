// Particle physics for the molecular field behind the pages. Pure functions,
// no drawing and no DOM, so the force law and the diffusion can be unit tested.
//
// Two things act on every atom:
//   1. A Lennard-Jones style pair force. Two atoms push apart when they are
//      closer than the rest distance, pull together a little beyond it, and
//      ignore each other past the cutoff.
//   2. Langevin dynamics. A random kick every step and a drag on the velocity,
//      which together give Brownian diffusion.
//
// Units are those of the caller. The field uses CSS pixels and seconds.
// This is decoration. It models no sensor and shows no values.

export interface FieldParams {
  /** Separation at which the pair force is zero. */
  rest: number
  /** Separation beyond which atoms do not interact. */
  cutoff: number
  /** Depth of the potential well. Scales both repulsion and attraction. */
  strength: number
  /** Largest pair force allowed in either direction. */
  maxForce: number
  /** Velocity drag per second. */
  damping: number
  /** Strength of the random kicks, in velocity units per square root of time. */
  kick: number
}

export const defaults: FieldParams = { rest: 22, cutoff: 52, strength: 700, maxForce: 900, damping: 1.6, kick: 58 }

export interface World {
  width: number
  height: number
  /** Wrap atoms around the edges. Off for an unbounded run. */
  wrap: boolean
  /** Apply the pair force. Off for free diffusion. */
  pairs: boolean
  /** Pairs closer than this are recorded as bonds for drawing. */
  bond: number
}

export interface FieldState {
  capacity: number
  /** Number of active atoms. The governor may lower it below the capacity. */
  count: number
  x: Float32Array
  y: Float32Array
  vx: Float32Array
  vy: Float32Array
  ax: Float32Array
  ay: Float32Array
  /** Uniform grid for the neighbour search: first atom of each cell, then a chain. */
  head: Int32Array
  next: Int32Array
  /** Bonds found in the last step: atom a, atom b and their separation. */
  bondA: Uint16Array
  bondB: Uint16Array
  bondR: Float32Array
  bonds: number
}

const ROOT = 2 ** (1 / 6)

/**
 * Radial force between two atoms a distance r apart. Positive pushes them
 * apart, negative pulls them together. It is the Lennard-Jones force with its
 * zero at the rest distance, faded to nothing at the cutoff and clamped.
 */
export function pairForce(r: number, p: FieldParams): number {
  if (!(r < p.cutoff)) return 0
  const d = r > 1e-6 ? r : 1e-6
  const q = p.rest / ROOT / d
  const q2 = q * q
  const q6 = q2 * q2 * q2
  let force = 24 * p.strength / d * (2 * q6 * q6 - q6)
  if (d > p.rest) {
    const t = (d - p.rest) / (p.cutoff - p.rest)
    force *= 1 - t * t
  }
  return force > p.maxForce ? p.maxForce : force < -p.maxForce ? -p.maxForce : force
}

/** Small seeded generator (mulberry32). Returns numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Standard normal numbers from a uniform source (Box-Muller). */
export function normalSource(random: () => number): () => number {
  let spare = 0
  let has = false
  return () => {
    if (has) { has = false; return spare }
    let u = random()
    if (u < 1e-12) u = 1e-12
    const radius = Math.sqrt(-2 * Math.log(u))
    const angle = 2 * Math.PI * random()
    spare = radius * Math.sin(angle)
    has = true
    return radius * Math.cos(angle)
  }
}

export function createState(capacity: number, width: number, height: number, random: () => number): FieldState {
  const state: FieldState = {
    capacity,
    count: capacity,
    x: new Float32Array(capacity),
    y: new Float32Array(capacity),
    vx: new Float32Array(capacity),
    vy: new Float32Array(capacity),
    ax: new Float32Array(capacity),
    ay: new Float32Array(capacity),
    head: new Int32Array(1),
    next: new Int32Array(capacity),
    bondA: new Uint16Array(capacity * 6),
    bondB: new Uint16Array(capacity * 6),
    bondR: new Float32Array(capacity * 6),
    bonds: 0
  }
  for (let i = 0; i < capacity; i++) {
    state.x[i] = random() * width
    state.y[i] = random() * height
  }
  return state
}

/**
 * Advance every active atom by dt. Forces first, then the velocity (pair
 * force, drag and a random kick), then the position.
 */
export function step(state: FieldState, dt: number, p: FieldParams, normal: () => number, world: World): void {
  const { x, y, vx, vy, ax, ay, count } = state
  ax.fill(0, 0, count)
  ay.fill(0, 0, count)
  state.bonds = 0

  if (world.pairs) {
    const cell = p.cutoff
    const cols = Math.max(1, Math.ceil(world.width / cell) + 2)
    const rows = Math.max(1, Math.ceil(world.height / cell) + 2)
    if (state.head.length < cols * rows) state.head = new Int32Array(cols * rows)
    const { head, next, bondA, bondB, bondR } = state
    head.fill(-1, 0, cols * rows)
    for (let i = 0; i < count; i++) {
      let cx = Math.floor(x[i] / cell) + 1
      let cy = Math.floor(y[i] / cell) + 1
      cx = cx < 0 ? 0 : cx >= cols ? cols - 1 : cx
      cy = cy < 0 ? 0 : cy >= rows ? rows - 1 : cy
      const c = cy * cols + cx
      next[i] = head[c]
      head[c] = i
    }
    const cutoff2 = p.cutoff * p.cutoff
    const limit = bondA.length
    const visit = (i: number, j: number) => {
      const dx = x[j] - x[i]
      const dy = y[j] - y[i]
      const r2 = dx * dx + dy * dy
      if (r2 >= cutoff2) return
      const r = Math.sqrt(r2)
      const f = pairForce(r, p)
      const inv = r > 1e-6 ? 1 / r : 0
      // Positive force pushes i away from j and j away from i.
      const fx = f * dx * inv
      const fy = f * dy * inv
      ax[i] -= fx; ay[i] -= fy
      ax[j] += fx; ay[j] += fy
      if (r < world.bond && state.bonds < limit) {
        const k = state.bonds++
        bondA[k] = i; bondB[k] = j; bondR[k] = r
      }
    }
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const c = cy * cols + cx
        for (let i = head[c]; i !== -1; i = next[i]) {
          // Each pair once: later atoms in this cell, then four of the eight neighbours.
          for (let j = next[i]; j !== -1; j = next[j]) visit(i, j)
          if (cx + 1 < cols) for (let j = head[c + 1]; j !== -1; j = next[j]) visit(i, j)
          if (cy + 1 < rows) {
            const below = c + cols
            if (cx > 0) for (let j = head[below - 1]; j !== -1; j = next[j]) visit(i, j)
            for (let j = head[below]; j !== -1; j = next[j]) visit(i, j)
            if (cx + 1 < cols) for (let j = head[below + 1]; j !== -1; j = next[j]) visit(i, j)
          }
        }
      }
    }
  }

  const drag = Math.max(0, 1 - p.damping * dt)
  const jolt = p.kick * Math.sqrt(dt)
  const margin = 24
  const spanX = world.width + 2 * margin
  const spanY = world.height + 2 * margin
  for (let i = 0; i < count; i++) {
    vx[i] = vx[i] * drag + ax[i] * dt + jolt * normal()
    vy[i] = vy[i] * drag + ay[i] * dt + jolt * normal()
    x[i] += vx[i] * dt
    y[i] += vy[i] * dt
    if (world.wrap) {
      if (x[i] < -margin) x[i] += spanX
      else if (x[i] > world.width + margin) x[i] -= spanX
      if (y[i] < -margin) y[i] += spanY
      else if (y[i] > world.height + margin) y[i] -= spanY
    }
  }
}

/**
 * Long-run diffusion coefficient per axis for free atoms: the mean squared
 * displacement along one axis grows as 2 D t once t is long against 1 / damping.
 */
export const diffusionCoefficient = (p: FieldParams) => (p.kick * p.kick) / (2 * p.damping * p.damping)
