// Reads the sensor inside the phone that shows the page. The readings stay in the
// page: nothing is stored and nothing is sent.

import type { Quat, Vec3 } from '../sim/orientation.ts'
import { attitude, forceSign, toSensor, up } from '../sim/phone.ts'

export interface PhoneReading {
  /** Specific force in m/s² and angular rate in rad/s along the axes of the sensor. Browsers round them, to 0.1 m/s² and 0.1 degrees per second. */
  f: Vec3
  w: Vec3
  /** Orientation as the phone works it out. The way it pointed when reading began counts as straight ahead. */
  q: Quat
}
type Asking = { requestPermission?(): Promise<string> }
type Angles = [alpha: number, beta: number, gamma: number]

/** How long to wait for a first answer, ms. */
const PATIENCE = 1800
const RAD = Math.PI / 180

/** True where asking makes sense. Whether a sensor answers is known only after `readPhone`. */
export const mayRead = () => isSecureContext && 'DeviceMotionEvent' in window && 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches

/**
 * The last known angles. Chrome reports them only when they change, so a phone that lies still on a table
 * would look as if it had no sensor. Where the browser wants to be asked first, nothing arrives here before that.
 */
let known: Angles | undefined
if (mayRead()) addEventListener('deviceorientation', ({ alpha, beta, gamma }) => { if (alpha !== null && beta !== null && gamma !== null) known = [alpha, beta, gamma] })

/**
 * Starts to read. Call it from a tap, because some phones then ask the reader for permission.
 * Gives a function that stops, or the reason why there is nothing to read.
 */
export async function readPhone(use: (reading: PhoneReading) => void): Promise<(() => void) | 'denied' | 'silent'> {
  try {
    // Both questions have to be asked within the tap, before anything is awaited.
    const answers = await Promise.all([DeviceMotionEvent, DeviceOrientationEvent].map(kind => (kind as unknown as Asking).requestPermission?.()))
    if (answers.some(answer => answer && answer !== 'granted')) return 'denied'
  } catch { return 'denied' }

  const turned = screen.orientation?.angle ?? 0
  let angles = known, heading = known ? known[0] - turned : 0, sign = 0, since = 0
  return new Promise(resolve => {
    const stop = () => {
      clearTimeout(tired)
      removeEventListener('deviceorientation', turn)
      removeEventListener('devicemotion', move)
    }
    const tired = setTimeout(() => { stop(); resolve('silent') }, PATIENCE)
    const turn = ({ alpha, beta, gamma }: DeviceOrientationEvent) => {
      if (alpha === null || beta === null || gamma === null) return
      if (!angles) heading = alpha - turned
      angles = [alpha, beta, gamma]
    }
    const move = ({ accelerationIncludingGravity: push, rotationRate: rate, timeStamp }: DeviceMotionEvent) => {
      if (!angles || !push || !rate || push.x === null || push.y === null || push.z === null || rate.alpha === null || rate.beta === null || rate.gamma === null) return
      const f: Vec3 = [push.x, push.y, push.z]
      // Wait for a quiet moment that tells which sign this phone uses. A phone that never keeps still gets the standard one.
      since ||= timeStamp
      if (!sign) sign = forceSign(f, up(angles[1], angles[2])) || (timeStamp - since > PATIENCE / 2 ? 1 : 0)
      if (!sign) return
      clearTimeout(tired)
      resolve(stop)
      use({
        f: toSensor([f[0] * sign, f[1] * sign, f[2] * sign]),
        w: toSensor([rate.alpha * RAD, rate.beta * RAD, rate.gamma * RAD]),
        q: attitude(...angles, heading)
      })
    }
    addEventListener('deviceorientation', turn)
    addEventListener('devicemotion', move)
  })
}
