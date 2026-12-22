// Numerical checks for every simulation on the site. Run with `npm run test:unit`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dt, velocity, update, presets, simulate } from '../content/day-01/media/model.js'
import { velocityError, positionError, checkpoints, niceLimit } from '../src/sim/drift.ts'
import * as o from '../src/sim/orientation.ts'
import { errorModel, gaussianSource, measure, record, sampleRate } from '../src/sim/signal.ts'
import { estimateRun } from '../src/sim/estimate.ts'

const close = (a, b, eps = 1e-9) => assert(Math.abs(a - b) < eps, `${a} differs from ${b}`)
const closeVec = (a, b, eps = 1e-9) => a.forEach((value, i) => close(value, b[i], eps))
const rad = degrees => degrees * Math.PI / 180

test('Day 01 scalar Kalman update', () => {
  const step = update(10, 0.3, 2, 12, 0.1, 0.6)
  close(step.gain, 0.4)
  close(step.v, 10.04 + 0.4 * (12 - 10.04))
  close(step.p, 0.24)
  assert.deepEqual(update(5, 0, 0, 8, 0, 0), { v: 5, p: 0, gain: 0 })
  assert.equal(update(5, 0, 0, 8, 1, 0).v, 8)
  assert.equal(update(5, 0, 0, 8, 0, 1).v, 5)
})

test('Day 01 synthetic run, slip, drift and RMSE', () => {
  const runs = presets.map(([, ...values]) => simulate(values))
  assert.deepEqual(runs[0].rmse, { imu: 0, wheel: 0, v: 0 })
  assert.deepEqual(runs[5], simulate(presets[5].slice(1)))
  assert.equal(velocity(0), 0)
  assert.equal(velocity(12), 0)
  assert.equal(velocity(6), 27)
  for (const { samples, rmse } of runs) {
    for (const [i, s] of samples.entries()) {
      assert(Object.values(s).every(Number.isFinite))
      assert(s.p >= 0 && s.gain >= 0 && s.gain <= 1)
      if (i === 0) continue
      const a = (s.truth - samples[i - 1].truth) / dt
      assert(a >= -10.001 && a <= 7.501)
      assert(s.t <= 4 ? a >= 0 : s.t <= 9 ? a === 0 : a <= 0)
    }
    for (const key of ['imu', 'wheel', 'v']) {
      close(rmse[key], Math.hypot(...samples.map(s => s.truth - s[key])) / Math.sqrt(600))
    }
  }
  close(simulate([0, 0.5, 0, 0, 0, 0, 1]).samples.at(-1).imu, 6)
  assert.equal(simulate([0, 0, 0, 0, 100, 0, 1]).samples[500].wheel, 0)
  assert(velocity(10) > 0)
  for (const i of [3, 4]) assert(runs[i].rmse.v > runs[i].rmse.imu)
  assert(runs[2].rmse.v > runs[2].rmse.wheel)
})

test('Day 02 worked example matches the figure', () => {
  const predicted = 15.0 + 4.0 * 0.10
  const variance = 0.09 + 0.01
  const gain = variance / (variance + 0.15)
  close(predicted, 15.4)
  close(gain, 0.4)
  close(predicted + gain * (15.9 - predicted), 15.6)
  close((1 - gain) * variance, 0.06)
})

test('drift equations reproduce the Day 03 checkpoints', () => {
  for (const [t, v, x] of checkpoints) {
    assert.equal(velocityError(0.01, t), v)
    assert.equal(positionError(0.01, t), x)
  }
  assert.equal(positionError(0.01, 300), 450)
  assert.equal(velocityError(-0.05, 600), -30)
  assert.equal(positionError(-0.05, 600), -9000)
  assert.equal(positionError(0, 300), 0)
  // Doubling the time doubles the velocity error and quadruples the position error.
  close(velocityError(0.02, 80) / velocityError(0.02, 40), 2)
  close(positionError(0.02, 80) / positionError(0.02, 40), 4)
  // Position error is the integral of velocity error (trapezoid rule is exact for a line).
  let x = 0
  for (let t = 0; t < 300; t += 0.5) x += 0.5 * (velocityError(0.01, t) + velocityError(0.01, t + 0.5)) * 0.5
  close(x, 450, 1e-6)
})

test('axis limits are round and never below the data', () => {
  assert.equal(niceLimit(450), 500)
  assert.equal(niceLimit(2250), 2500)
  assert.equal(niceLimit(45), 50)
  assert.equal(niceLimit(100), 100)
  assert.equal(niceLimit(0), 1)
  for (let b = 0.001; b <= 0.05; b += 0.001) {
    const peak = positionError(b, 300)
    assert(niceLimit(peak) >= peak && niceLimit(peak) <= 2.5 * peak)
  }
})

test('quaternions rotate the way the convention says', () => {
  closeVec(o.rotate(o.fromEuler(rad(90), 0, 0), [1, 0, 0]), [0, 1, 0])     // yaw left: x points along world y
  closeVec(o.rotate(o.fromEuler(0, rad(90), 0), [1, 0, 0]), [0, 0, -1])    // positive pitch: x tips down
  closeVec(o.rotate(o.fromEuler(0, 0, rad(90)), [0, 1, 0]), [0, 0, 1])     // positive roll: y (left) rises
  closeVec(o.rotate(o.fromAxisAngle([0, 0, 2], rad(90)), [1, 0, 0]), [0, 1, 0])
  const q = o.fromEuler(rad(35), rad(-20), rad(50))
  close(Math.hypot(...q), 1)
  const m = o.toMatrix(q)
  // Orthonormal with determinant +1.
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    close(m[i * 3] * m[j * 3] + m[i * 3 + 1] * m[j * 3 + 1] + m[i * 3 + 2] * m[j * 3 + 2], i === j ? 1 : 0)
  }
  close(m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]), 1)
  // The matrix and the quaternion agree, and the inverse undoes the rotation.
  const v = [0.3, -1.2, 2.5]
  closeVec(o.rotate(q, v), [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]])
  closeVec(o.rotateInverse(q, o.rotate(q, v)), v)
  // Composition: yaw then pitch then roll, intrinsic, equals the product of the single rotations.
  const composed = o.multiply(o.multiply(o.fromAxisAngle([0, 0, 1], rad(35)), o.fromAxisAngle([0, 1, 0], rad(-20))), o.fromAxisAngle([1, 0, 0], rad(50)))
  closeVec(composed, q)
})

test('Euler angles round trip, including near the poles', () => {
  for (const [yaw, pitch, roll] of [[0, 0, 0], [35, -20, 50], [-170, 60, -120], [10, 89, 5], [179, -89, -179], [90, 0, 0]]) {
    const e = o.toEuler(o.fromEuler(rad(yaw), rad(pitch), rad(roll)))
    close(e.yaw * o.DEG, yaw, 1e-6)
    close(e.pitch * o.DEG, pitch, 1e-6)
    close(e.roll * o.DEG, roll, 1e-6)
  }
  const pole = o.toEuler(o.fromEuler(rad(40), rad(90), rad(10)))
  close(pole.pitch * o.DEG, 90, 1e-3)
  close(pole.roll, 0)
  closeVec(o.rotate(o.fromEuler(pole.yaw, pole.pitch, pole.roll), [0, 1, 0]), o.rotate(o.fromEuler(rad(40), rad(90), rad(10)), [0, 1, 0]), 1e-6)
})

test('a sensor at rest reads the support force, not zero', () => {
  closeVec(o.specificForce(o.identity()), [0, 0, o.G])
  for (const [yaw, pitch, roll] of [[20, 10, 0], [0, 0, 30], [-70, 25, -40], [140, -60, 110]]) {
    const q = o.fromEuler(rad(yaw), rad(pitch), rad(roll))
    const f = o.specificForce(q)
    close(Math.hypot(...f), o.G)                                              // magnitude is always g
    closeVec(f, [-o.G * Math.sin(rad(pitch)), o.G * Math.cos(rad(pitch)) * Math.sin(rad(roll)), o.G * Math.cos(rad(pitch)) * Math.cos(rad(roll))])
    close(o.specificForce(o.fromEuler(rad(yaw + 77), rad(pitch), rad(roll)))[0], f[0])  // yaw does not change it
  }
  // A 1 degree tilt leaks about 0.17 m/s² into a horizontal axis.
  close(Math.abs(o.specificForce(o.fromEuler(0, rad(1), 0))[0]), o.G * Math.sin(rad(1)))
  close(o.tilt(o.fromEuler(rad(50), rad(30), 0)) * o.DEG, 30, 1e-9)
})

test('angular velocity and integration are inverses', () => {
  const q0 = o.fromEuler(rad(10), rad(20), rad(-30))
  const omega = [0.4, -1.1, 0.7]
  const q1 = o.integrate(q0, omega, 0.02)
  closeVec(o.angularVelocity(q0, q1, 0.02), omega, 1e-9)
  closeVec(o.angularVelocity(q0, q0, 0.02), [0, 0, 0])
  close(o.angleBetween(q0, q1), Math.hypot(...omega) * 0.02, 1e-9)
  // A pure yaw rate appears on the sensor z axis whatever the heading.
  const spun = o.integrate(o.fromEuler(rad(123), 0, 0), [0, 0, 0.5], 0.01)
  closeVec(o.rotateInverse(spun, o.angularVelocity(o.fromEuler(rad(123), 0, 0), spun, 0.01)), [0, 0, 0.5], 1e-9)
  // Slerp endpoints and midpoint.
  const a = o.identity(), b = o.fromAxisAngle([0, 0, 1], rad(90))
  closeVec(o.slerp(a, b, 0), a)
  closeVec(o.slerp(a, b, 1), b)
  closeVec(o.slerp(a, b, 0.5), o.fromAxisAngle([0, 0, 1], rad(45)))
})

test('simulated IMU stream follows the motion and its stated error model', () => {
  const still = measure(o.identity(), o.identity(), 0.02, 0)
  closeVec(still.f, [0, 0, o.G])
  closeVec(still.w, [0, 0, 0])
  const dt = 1 / sampleRate
  const rocking = time => o.fromEuler(0.42 * Math.sin(0.55 * time), 0.24 * Math.sin(0.9 * time + 0.6), 0.3 * Math.sin(0.7 * time + 2.1))
  close(Math.hypot(...measure(rocking(1), rocking(1 + dt), dt, 1).f), o.G)
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
  const sd = values => Math.sqrt(values.reduce((sum, value) => sum + (value - mean(values)) ** 2, 0) / (values.length - 1))
  for (const pose of [() => o.identity(), rocking]) {
    const recording = record(pose, 40)
    assert.equal(recording.length, 40 * sampleRate)
    assert.deepEqual(recording.slice(0, 50), record(pose, 1))                 // repeatable
    // Residuals against the noise-free stream have the stated spread and offset.
    const fx = [], wy = []
    for (let i = 1; i <= recording.length; i++) {
      const truth = measure(pose((i - 1) * dt), pose(i * dt), dt, i * dt)
      fx.push(recording[i - 1].f[0] - truth.f[0])
      wy.push(recording[i - 1].w[1] - truth.w[1])
    }
    close(mean(fx), errorModel.accelBias, 0.006)
    close(sd(fx), errorModel.accelNoise, 0.006)
    close(mean(wy), 0, 0.0006)
    close(sd(wy), errorModel.gyroNoise, 0.0006)
  }
  // At rest the x accelerometer averages to its offset, not to zero.
  close(mean(record(() => o.identity(), 40).map(sample => sample.f[0])), errorModel.accelBias, 0.006)
  const draws = Array.from({ length: 20000 }, gaussianSource(7))
  close(mean(draws), 0, 0.03)
  close(sd(draws), 1, 0.03)
})

test('homepage estimate run: fusion beats either source alone', () => {
  const { samples, rmse } = estimateRun()
  assert.equal(samples.length, 601)
  assert(rmse.v < rmse.wheel && rmse.v < rmse.imu, JSON.stringify(rmse))
  assert(samples.every(s => s.gain >= 0 && s.gain <= 1 && s.p >= 0))
})

test('advertising stays off until it is configured', async () => {
  const { ads, adReady, adSlot } = await import('../src/config/ads.ts')
  // The committed configuration: off, with no publisher or unit ids.
  assert.equal(ads.enabled, false)
  assert.equal(ads.client, '')
  assert.equal(ads.verification, '')
  for (const placement of Object.keys(ads.units)) {
    assert.equal(ads.units[placement].slot, '')
    assert.equal(adReady(placement), false)
    assert.equal(adSlot(placement), '')
  }
  // Switching it on is not enough without ids, and a configured unit is always labelled.
  const saved = { enabled: ads.enabled, client: ads.client, slot: ads.units['lesson-end'].slot }
  try {
    ads.enabled = true
    assert.equal(adSlot('lesson-end'), '')
    ads.client = 'ca-pub-test'
    assert.equal(adSlot('lesson-end'), '')
    ads.units['lesson-end'].slot = 'unit-test'
    const markup = adSlot('lesson-end')
    assert.match(markup, /<span class="ad-label">Advertisements<\/span>/)
    assert.match(markup, /data-ad-client="ca-pub-test" data-ad-slot="unit-test"/)
    assert.equal(adSlot('rail'), '')
    assert(['Advertisements', 'Sponsored Links'].includes(ads.label))
  } finally {
    ads.enabled = saved.enabled
    ads.client = saved.client
    ads.units['lesson-end'].slot = saved.slot
  }
})
