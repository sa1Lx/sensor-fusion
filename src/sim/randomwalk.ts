// Position error of a stationary sensor whose accelerometer reading carries
// white noise and nothing else. Each sample a_k is independent, has standard
// deviation sigma (m/s²) and arrives every dt seconds. Summing once gives a
// velocity error and summing twice a position error:
//
//   v_n = dt Σ a_k                       k = 1..n
//   x_n = dt Σ v_j = dt² Σ (n − k + 1) a_k
//
// The terms are independent, so their variances add and the spreads are exact:
//
//   σ_v(n) = sigma dt √n
//   σ_x(n) = sigma dt² √( n (n + 1) (2n + 1) / 6 )
//
// For many samples σ_x ≈ sigma √(dt t³ / 3) with t = n dt. The spread grows with
// t to the power 1.5. A constant bias b instead moves the mean by ½ b t², which
// is the drift in drift.ts.

import { positionError } from './drift.ts'
import { gaussianSource } from './signal.ts'

/** One sigma velocity error in m/s after `samples` samples. */
export const velocitySpread = (sigma: number, dt: number, samples: number) => sigma * dt * Math.sqrt(samples)

/** One sigma position error in m, per axis, after `samples` samples. */
export const positionSpread = (sigma: number, dt: number, samples: number) =>
  sigma * dt * dt * Math.sqrt(samples * (samples + 1) * (2 * samples + 1) / 6)

/** How far a constant bias moves the whole cloud, in m. The same ½ b t² as the drift exhibit. */
export const biasShift = positionError

/** The ensemble shown on the homepage. */
export const cloud = { count: 2000, seconds: 300, seed: 2718, bias: 0.01 }

export interface Ensemble {
  count: number
  /** Samples integrated so far. */
  samples: number
  vx: Float64Array; vy: Float64Array
  x: Float64Array; y: Float64Array
}

export const createEnsemble = (count: number): Ensemble => ({
  count, samples: 0,
  vx: new Float64Array(count), vy: new Float64Array(count),
  x: new Float64Array(count), y: new Float64Array(count)
})

/**
 * Advances every sensor by `block` samples in one step, on two horizontal axes.
 * Over a block of m samples the two sums that matter, S1 = Σ a_k and
 * S2 = Σ (m − k + 1) a_k, are jointly normal with variances m and
 * m (m + 1) (2m + 1) / 6 and covariance m (m + 1) / 2 (for unit sigma). Drawing
 * that pair is the same, in distribution, as drawing every sample.
 */
export function advance(ensemble: Ensemble, block: number, sigma: number, dt: number, gaussian: () => number): void {
  const m = block
  const s1 = Math.sqrt(m)
  const cross = (m * (m + 1) / 2) / s1
  const rest = Math.sqrt(Math.max(0, m * (m + 1) * (2 * m + 1) / 6 - cross * cross))
  const { vx, vy, x, y, count } = ensemble
  for (let i = 0; i < count; i++) {
    let z = gaussian()
    x[i] += m * dt * vx[i] + sigma * dt * dt * (cross * z + rest * gaussian())
    vx[i] += sigma * dt * s1 * z
    z = gaussian()
    y[i] += m * dt * vy[i] + sigma * dt * dt * (cross * z + rest * gaussian())
    vy[i] += sigma * dt * s1 * z
  }
  ensemble.samples += m
}

export interface Paths {
  count: number
  seconds: number
  /** Position in m at every whole second for sigma = 1 m/s². Index = second × count + sensor. */
  x: Float32Array
  y: Float32Array
}

/** Repeatable position histories of `count` sensors. Multiply by sigma to get metres. */
export function paths(count: number, seconds: number, rate: number, seed = cloud.seed): Paths {
  const gaussian = gaussianSource(seed)
  const ensemble = createEnsemble(count)
  const x = new Float32Array((seconds + 1) * count)
  const y = new Float32Array((seconds + 1) * count)
  for (let second = 1; second <= seconds; second++) {
    advance(ensemble, rate, 1, 1 / rate, gaussian)
    x.set(ensemble.x, second * count)
    y.set(ensemble.y, second * count)
  }
  return { count, seconds, x, y }
}

/** Standard deviation of a cloud about its own centre, pooled over both axes. Same unit as the input. */
export function cloudSpread(x: ArrayLike<number>, y: ArrayLike<number>, start = 0, count = x.length - start): number {
  let mx = 0, my = 0
  for (let i = start; i < start + count; i++) { mx += x[i]; my += y[i] }
  mx /= count; my /= count
  let sum = 0
  for (let i = start; i < start + count; i++) sum += (x[i] - mx) ** 2 + (y[i] - my) ** 2
  return Math.sqrt(sum / (2 * count))
}
