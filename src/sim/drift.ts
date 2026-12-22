// Error growth of a stationary sensor whose acceleration reading carries a
// constant residual bias b (m/s²). Integrating once gives a velocity error that
// grows linearly. Integrating twice gives a position error that grows with t².

/** Velocity error in m/s after t seconds. e_v = b t */
export const velocityError = (bias: number, seconds: number) => clean(bias * seconds)

/** Position error in m after t seconds. e_x = ½ b t² */
export const positionError = (bias: number, seconds: number) => clean(0.5 * bias * seconds * seconds)

/** Checkpoints quoted in Day 03 for b = 0.01 m/s². [seconds, m/s, m] */
export const checkpoints: [number, number, number][] = [
  [10, 0.1, 0.5], [30, 0.3, 4.5], [60, 0.6, 18], [120, 1.2, 72], [300, 3, 450]
]

/** A round axis limit at or above the largest magnitude, from the 1, 2, 2.5, 5 series. */
export function niceLimit(magnitude: number): number {
  if (!(magnitude > 0)) return 1
  const power = 10 ** Math.floor(Math.log10(magnitude))
  const step = [1, 2, 2.5, 5, 10].find(m => m * power >= magnitude - 1e-9) ?? 10
  return clean(step * power)
}

// Remove binary floating point residue such as 0.30000000000000004.
function clean(value: number) { return Number(value.toPrecision(12)) }
