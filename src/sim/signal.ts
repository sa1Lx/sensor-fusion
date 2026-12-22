// A simulated six-axis IMU for the homepage. The motion is real (it is the
// orientation of the on-screen sensor). The noise and bias are invented,
// stated on the page, and repeatable.

import { type Quat, type Vec3, angularVelocity, rotateInverse, specificForce } from './orientation.ts'

/** Illustrative error model. Not the specification of any sensor. */
export const errorModel = {
  /** Accelerometer white noise, standard deviation per sample, m/s². */
  accelNoise: 0.06,
  /** Constant accelerometer offset on the x axis, m/s². */
  accelBias: 0.05,
  /** Gyroscope white noise, standard deviation per sample, rad/s. */
  gyroNoise: 0.006
}

/** Samples per second of the simulated stream. */
export const sampleRate = 50

/** Repeatable standard normal numbers (linear congruential generator with a Box-Muller transform). */
export function gaussianSource(seed = 1701) {
  let state = seed >>> 0
  const uniform = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return (state + 0.5) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
}

export interface ImuSample {
  /** Seconds since the stream started. */
  t: number
  /** Specific force along the sensor axes, m/s². */
  f: Vec3
  /** Angular rate about the sensor axes, rad/s. */
  w: Vec3
}

/**
 * One reading from a sensor that turned from `previous` to `current` in dt seconds
 * about its own centre. With no translation the accelerometers sense gravity alone.
 */
export function measure(previous: Quat, current: Quat, dt: number, t: number, gaussian?: () => number): ImuSample {
  const f = specificForce(current)
  const w = rotateInverse(current, angularVelocity(previous, current, dt))
  if (gaussian) {
    f[0] += errorModel.accelBias
    for (let i = 0; i < 3; i++) {
      f[i] += errorModel.accelNoise * gaussian()
      w[i] += errorModel.gyroNoise * gaussian()
    }
  }
  return { t, f, w }
}

/** A recording of a sensor following `pose(t)`, with the error model applied. Repeatable. */
export function record(pose: (t: number) => Quat, seconds: number, seed = 1701): ImuSample[] {
  const gaussian = gaussianSource(seed)
  const dt = 1 / sampleRate
  const samples: ImuSample[] = []
  for (let i = 1; i <= Math.round(seconds * sampleRate); i++) {
    samples.push(measure(pose((i - 1) * dt), pose(i * dt), dt, i * dt, gaussian))
  }
  return samples
}
