import assert from 'node:assert/strict'
import test from 'node:test'
import { G, multiply, fromAxisAngle, rotate, rotateInverse, specificForce, toEuler } from '../src/sim/orientation.ts'
import { attitude, forceSign, lean, toSensor, up } from '../src/sim/phone.ts'

const rad = degrees => degrees * Math.PI / 180
const close = (a, b, eps = 1e-9) => assert(Math.abs(a - b) < eps, `${a} differs from ${b}`)
const closeVec = (a, b, eps = 1e-9) => a.forEach((value, i) => close(value, b[i], eps))
/** The orientation as the standard writes it: turn about z, then about the new x, then about the new y. */
const standard = (alpha, beta, gamma) => multiply(multiply(fromAxisAngle([0, 0, 1], rad(alpha)), fromAxisAngle([1, 0, 0], rad(beta))), fromAxisAngle([0, 1, 0], rad(gamma)))
const angles = [[0, 0, 0], [0, 45, 0], [30, 0, 0], [0, 0, 25], [200, 60, -35], [310, -20, 70], [90, 120, 10], [15, -170, -80]]

test('the axes of the phone become the axes of the sensor', () => {
  closeVec(toSensor([0, 1, 0]), [1, 0, 0], 1e-12) // the top of the phone is the front of the sensor
  closeVec(toSensor([-1, 0, 0]), [0, 1, 0], 1e-12) // left stays left
  closeVec(toSensor([0, 0, 1]), [0, 0, 1], 1e-12) // the glass is the lid
  // Right-handed before and after: x cross y is z.
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(toSensor)
  closeVec([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], z)
})

test('the orientation of the browser and the one of the guide turn every vector alike', () => {
  for (const [alpha, beta, gamma] of angles) for (const v of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.3, -2, 1.1]]) {
    closeVec(rotate(attitude(alpha, beta, gamma), toSensor(v)), toSensor(rotate(standard(alpha, beta, gamma), v)), 1e-12)
  }
  const { yaw, pitch, roll } = toEuler(attitude(80, 30, -20, 50))
  close(yaw, rad(30)); close(pitch, rad(-30)); close(roll, rad(-20))
})

test('up comes from the two tilt angles alone, and a phone at rest feels it', () => {
  for (const [alpha, beta, gamma] of angles) {
    closeVec(up(beta, gamma), rotateInverse(standard(alpha, beta, gamma), [0, 0, 1]), 1e-12)
    closeVec(toSensor(up(beta, gamma)).map(value => value * G), specificForce(attitude(alpha, beta, gamma)), 1e-9)
  }
})

test('phones that report the opposite sign are recognised when they are held quietly', () => {
  for (const [, beta, gamma] of angles) {
    const reading = up(beta, gamma).map(value => value * 9.8)
    assert.equal(forceSign(reading, up(beta, gamma)), 1)
    assert.equal(forceSign(reading.map(value => -value), up(beta, gamma)), -1)
  }
  assert.equal(forceSign([0, 0, 0], up(0, 0)), 0, 'no reading')
  assert.equal(forceSign([0, 0, 25], up(0, 0)), 0, 'a shaken phone does not decide')
  assert.equal(forceSign([9.8, 0, 0], up(0, 0)), 0, 'a push from the side does not decide')
})

test('a lean is seen on the screen, whichever way the phone is held', () => {
  close(lean(0, 20).right, 20)
  close(lean(0, 20).away, 0)
  close(lean(-15, 0).away, 15)
  close(lean(50, 0).away, -50)
  // Held upright and leaned to the right, the top of the phone goes over the right edge.
  assert(lean(80, 10).right > 0)
  // Turned a quarter to the left the screen angle is 90 degrees and the right edge is the old bottom edge.
  close(lean(30, 0, 90).right, 30)
  close(lean(0, 20, 90).away, 20)
  close(lean(30, 0, 270).right, -30)
})
