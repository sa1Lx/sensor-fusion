// The homepage estimate scene runs the Day 01 velocity model unchanged, with
// a parameter set chosen to show both failure modes at once: an accelerometer
// bias that makes the integrated velocity drift, and a noisy wheel speed.

// @ts-ignore The model is plain JavaScript owned by the Day 01 lesson.
import { simulate } from '../../content/day-01/media/model.js'

/** Synthetic settings. Units as in the Day 01 playground. */
export const estimateSettings = {
  accelNoise: 0.6,   // m/s²
  accelBias: 0.5,    // m/s²
  wheelNoise: 1.2,   // m/s
  wheelspin: 0,      // %
  lockup: 0,         // %
  Q: 0.001,          // (m/s)² per step
  R: 1               // (m/s)²
}

export interface EstimateSample { t: number; truth: number; imu: number; wheel: number; v: number; p: number; gain: number }
export interface EstimateRun { samples: EstimateSample[]; rmse: { imu: number; wheel: number; v: number } }

export function estimateRun(): EstimateRun {
  const s = estimateSettings
  return simulate([s.accelNoise, s.accelBias, s.wheelNoise, s.wheelspin, s.lockup, s.Q, s.R]) as unknown as EstimateRun
}
