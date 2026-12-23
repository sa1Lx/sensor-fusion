// The sensor inside the reader's own phone, in the axes of this guide. Pure functions:
// the browser events are read in src/scripts/phone.ts.
//
//   Browser     x to the right of the screen, y to its top, z out of the glass
//   This guide  x forward, y left, z up. The top of the phone is its front.
//
// The browser gives the orientation as three angles in degrees, turned in the order z, x, y:
// alpha, beta, gamma (https://www.w3.org/TR/orientation-event/). With the axes above these are
// yaw = alpha, pitch = -beta and roll = gamma of src/sim/orientation.ts.

import { fromEuler, G, type Quat, type Vec3 } from './orientation.ts'

const RAD = Math.PI / 180

/** A vector in the axes of the browser, given in the axes of the sensor. */
export const toSensor = ([x, y, z]: Vec3): Vec3 => [y, x ? -x : 0, z]

/** Orientation of the phone. `heading` is the alpha that counts as straight ahead: the direction itself is not known. */
export const attitude = (alpha: number, beta: number, gamma: number, heading = 0): Quat =>
  fromEuler((alpha - heading) * RAD, -beta * RAD, gamma * RAD)

/** The direction that points up, in the axes of the browser. */
export const up = (beta: number, gamma: number): Vec3 =>
  [-Math.cos(beta * RAD) * Math.sin(gamma * RAD), Math.sin(beta * RAD), Math.cos(beta * RAD) * Math.cos(gamma * RAD)]

/**
 * Some phones report the force with the opposite sign: lying on a table they give -9.8 on z where the
 * standard asks for +9.8. A phone that is held quietly feels a push upward, so its own orientation tells
 * which kind it is. Returns 1 or -1, or 0 while the reading cannot decide.
 */
export function forceSign([x, y, z]: Vec3, [ux, uy, uz]: Vec3): 1 | -1 | 0 {
  const along = x * ux + y * uy + z * uz
  if (Math.abs(along) < 0.8 * G || Math.abs(Math.hypot(x, y, z) - G) > 0.15 * G) return 0
  return along > 0 ? 1 : -1
}

/**
 * How far the phone leans, seen on its screen, in degrees: `right` when its right edge goes down and `away`
 * when its top edge does. `turned` is the angle of the screen, 90 or 270 in a sideways phone.
 */
export function lean(beta: number, gamma: number, turned = 0) {
  const [ux, uy, uz] = up(beta, gamma), c = Math.cos(turned * RAD), s = Math.sin(turned * RAD)
  const across = ux * c - uy * s, along = ux * s + uy * c
  return { right: -Math.asin(Math.max(-1, Math.min(1, across))) / RAD, away: -Math.atan2(along, uz) / RAD }
}
