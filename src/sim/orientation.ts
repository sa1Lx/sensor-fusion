// Orientation mathematics for the interactive sensor.
//
// Convention, used everywhere on the site:
//   Axes         Right-handed. World frame W has z up. Sensor frame S has x forward,
//                y left and z up through the lid (the ISO 8855 axis orientation).
//   Orientation  A unit quaternion q = [w, x, y, z] (Hamilton) that maps sensor
//                coordinates to world coordinates: v_W = q ⊗ v_S ⊗ q*.
//                Its rotation matrix R has the sensor axes, expressed in W, as columns.
//   Euler angles Yaw ψ about z, then pitch θ about the new y, then roll φ about the
//                new x: R = Rz(ψ) Ry(θ) Rx(φ). Positive pitch tips the x axis down.
//   Units        Radians, seconds, metres. Degrees appear only in formatting.

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
/** Row-major 3 by 3 rotation matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

/** Standard gravity in m/s². */
export const G = 9.80665
export const DEG = 180 / Math.PI

export const identity = (): Quat => [1, 0, 0, 0]

export function multiply(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a, [bw, bx, by, bz] = b
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw
  ]
}

export const conjugate = ([w, x, y, z]: Quat): Quat => [w, -x, -y, -z]

export function normalize(q: Quat): Quat {
  const length = Math.hypot(...q)
  return length > 0 ? [q[0] / length, q[1] / length, q[2] / length, q[3] / length] : identity()
}

/** Rotation of `angle` radians about a world axis. The axis need not be normalised. */
export function fromAxisAngle(axis: Vec3, angle: number): Quat {
  const length = Math.hypot(...axis)
  if (length === 0 || angle === 0) return identity()
  const s = Math.sin(angle / 2) / length
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s]
}

/** Sensor coordinates to world coordinates. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const [w, x, y, z] = q
  // v + 2w (u × v) + 2 u × (u × v), with u the vector part.
  const cx = y * v[2] - z * v[1], cy = z * v[0] - x * v[2], cz = x * v[1] - y * v[0]
  return [
    v[0] + 2 * (w * cx + y * cz - z * cy),
    v[1] + 2 * (w * cy + z * cx - x * cz),
    v[2] + 2 * (w * cz + x * cy - y * cx)
  ]
}

/** World coordinates to sensor coordinates. */
export const rotateInverse = (q: Quat, v: Vec3): Vec3 => rotate(conjugate(q), v)

export function toMatrix([w, x, y, z]: Quat): Mat3 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)
  ]
}

/** q for R = Rz(yaw) Ry(pitch) Rx(roll). Angles in radians. */
export function fromEuler(yaw: number, pitch: number, roll: number): Quat {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2)
  const cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2)
  const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2)
  return [
    cy * cp * cr + sy * sp * sr,
    cy * cp * sr - sy * sp * cr,
    cy * sp * cr + sy * cp * sr,
    sy * cp * cr - cy * sp * sr
  ]
}

export interface Euler { yaw: number; pitch: number; roll: number }

/** Yaw, pitch and roll in radians. Pitch lies in [-π/2, π/2]. At the poles roll is set to zero. */
export function toEuler(q: Quat): Euler {
  const m = toMatrix(normalize(q))
  const sinPitch = -m[6]
  if (Math.abs(sinPitch) > 0.999999) {
    // Gimbal lock: yaw and roll turn about the same line. Report their sum as yaw.
    return { yaw: Math.atan2(-m[1], m[4]), pitch: Math.sign(sinPitch) * Math.PI / 2, roll: 0 }
  }
  return { yaw: Math.atan2(m[3], m[0]), pitch: Math.asin(sinPitch), roll: Math.atan2(m[7], m[8]) }
}

/** Shortest-path spherical interpolation. */
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const end: Quat = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b
  dot = Math.abs(dot)
  if (dot > 0.9995) return normalize([a[0] + t * (end[0] - a[0]), a[1] + t * (end[1] - a[1]), a[2] + t * (end[2] - a[2]), a[3] + t * (end[3] - a[3])])
  const theta = Math.acos(dot), s = Math.sin(theta)
  const wa = Math.sin((1 - t) * theta) / s, wb = Math.sin(t * theta) / s
  return [wa * a[0] + wb * end[0], wa * a[1] + wb * end[1], wa * a[2] + wb * end[2], wa * a[3] + wb * end[3]]
}

/** Angle in radians of the rotation that takes orientation a to orientation b. */
export function angleBetween(a: Quat, b: Quat): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])
  return 2 * Math.acos(Math.min(1, dot))
}

/** Advance q by a constant world-frame angular velocity (rad/s) for dt seconds. */
export function integrate(q: Quat, omegaWorld: Vec3, dt: number): Quat {
  const rate = Math.hypot(...omegaWorld)
  if (rate === 0 || dt === 0) return q
  return normalize(multiply(fromAxisAngle(omegaWorld, rate * dt), q))
}

/** Mean world-frame angular velocity (rad/s) that takes q0 to q1 in dt seconds. */
export function angularVelocity(q0: Quat, q1: Quat, dt: number): Vec3 {
  if (dt <= 0) return [0, 0, 0]
  let [w, x, y, z] = multiply(q1, conjugate(q0))
  if (w < 0) { w = -w; x = -x; y = -y; z = -z }
  const s = Math.hypot(x, y, z)
  if (s < 1e-12) return [0, 0, 0]
  const k = 2 * Math.atan2(s, w) / (s * dt)
  return [x * k, y * k, z * k]
}

/**
 * Specific force in m/s² sensed by a sensor at rest, in sensor axes.
 * Gravity pulls down, the support pushes up, and the accelerometers sense the push:
 * f_W = (0, 0, +g), so f_S = Rᵀ f_W = g (−sin θ, cos θ sin φ, cos θ cos φ).
 */
export const specificForce = (q: Quat): Vec3 => rotateInverse(q, [0, 0, G])

/** Angle in radians between the sensor z axis and the world vertical. */
export function tilt(q: Quat): number {
  return Math.acos(Math.max(-1, Math.min(1, rotate(q, [0, 0, 1])[2])))
}
