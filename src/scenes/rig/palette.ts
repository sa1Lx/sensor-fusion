// The two lamps and everything derived from them. Blue stands for the IMU,
// yellow for wheel speed. Their light adds up to white, so an object shows its
// own colour only where both reach it. Red marks the estimate.
//
// Every set uses one frame: right handed, z up, one unit is one metre.

import * as THREE from 'three'

THREE.Object3D.DEFAULT_UP.set(0, 0, 1)

export type Quality = 'high' | 'low'

const linear = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace)

/** Lamp colours in linear light. BLUE + YELLOW is neutral. */
export const BLUE = linear(0.03, 0.21, 1)
export const YELLOW = linear(1, 0.8, 0.05)
export const WHITE = linear(1, 1, 1)
/** Bodywork and estimate red. Pure enough to go black under the blue lamp alone. */
export const RED = linear(0.78, 0.012, 0.016)
export const PAINT = linear(0.82, 0.82, 0.79)
export const CONCRETE = linear(0.2, 0.2, 0.205)

/** The same colours for unlit marks, labels and lines drawn over a scene. */
export const mark = { blue: 0x4c8dff, yellow: 0xffc91f, red: 0xff3b30, white: 0xf4f4f0, grey: 0x8b9095 } as const

export const clamp = THREE.MathUtils.clamp
export const lerp = THREE.MathUtils.lerp
/** Eased 0 to 1 as x runs from a to b. */
export const ramp = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent approach of `value` to `target`. */
export const approach = (value: number, target: number, rate: number, dt: number) => value + (target - value) * (1 - Math.exp(-rate * dt))
/** Repeatable random numbers for layouts. */
export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
