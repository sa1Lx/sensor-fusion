// Numerical checks for the mass on springs. Run with `node --test tests/proofmass.test.mjs`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { beamShape, beamSlope, dampedPeriod, energy, envelope, exhibit, follow, reading, shareOfGap, staticDeflection, step } from '../src/sim/proofmass.ts'

const near = (value, target, tolerance) =>
  assert(Math.abs(value - target) <= tolerance, `${value} is not within ${tolerance} of ${target}`)
const springs = { omega: 5, zeta: 0.1 }
const run = (state, a, suspension, dt, seconds) => { for (let i = 0; i < Math.round(seconds / dt); i++) step(state, a, suspension, dt); return state }

test('a steady push settles behind the housing, in proportion to the push', () => {
  assert.equal(staticDeflection(2, 5), -0.08)
  for (const zeta of [0.1, 0.7, 1, 2]) {
    const state = run({ x: 0, v: 0 }, 2, { omega: 5, zeta }, 1 / 240, 40)
    near(state.x, staticDeflection(2, 5), 1e-9)
    near(state.v, 0, 1e-9)
  }
  near(staticDeflection(4, 5), 2 * staticDeflection(2, 5), 1e-15)
})

test('a sensor at rest on a bench reads 9.81 m/s²', () => {
  // The springs hold the mass up against gravity, as if the housing accelerated upwards at g.
  const state = run({ x: 0, v: 0 }, 9.81, springs, 1 / 240, 40)
  assert(state.x < 0, 'the mass sags')
  near(reading(state.x, springs.omega), 9.81, 1e-6)
})

test('a free mass rings at the damped period and fades as expected', () => {
  const period = dampedPeriod(springs)
  assert(period > 2 * Math.PI / springs.omega, 'damping makes each swing a little longer')
  for (const swings of [1, 2, 5]) {
    const state = { x: 0.4, v: 0 }
    const steps = 2000
    for (let i = 0; i < steps; i++) step(state, 0, springs, swings * period / steps)
    near(state.x, 0.4 * envelope(springs, swings * period), 1e-9)
  }
})

test('no step length adds energy', () => {
  for (const zeta of [0, 0.1, 1, 3]) {
    for (const dt of [1 / 1000, 1 / 60, 0.5, 7, 1000]) {
      const state = { x: 0.3, v: -1.1 }
      let last = energy(state, springs.omega)
      for (let i = 0; i < 200; i++) {
        step(state, 0, { omega: springs.omega, zeta }, dt)
        const now = energy(state, springs.omega)
        assert(Number.isFinite(now) && now <= last * (1 + 1e-12), `ζ = ${zeta}, dt = ${dt}: ${last} to ${now}`)
        last = now
      }
    }
  }
})

test('the frame rate does not change the movement', () => {
  const coarse = run({ x: 0.2, v: 0.5 }, 3, springs, 1 / 30, 2)
  const fine = run({ x: 0.2, v: 0.5 }, 3, springs, 1 / 960, 2)
  near(coarse.x, fine.x, 1e-10)
  near(coarse.v, fine.v, 1e-10)
})

test('damping close to critical joins up without a jump', () => {
  const after = zeta => run({ x: 0.2, v: 0.5 }, 1, { omega: 5, zeta }, 1 / 240, 0.4).x
  near(after(1 - 1e-7), after(1), 1e-6)
  near(after(1 + 1e-7), after(1), 1e-6)
})

test('the stop holds the mass and lets it go again', () => {
  const suspension = { ...springs, stop: 0.1 }
  const state = run({ x: 0, v: 0 }, 50, suspension, 1 / 240, 3)
  assert.equal(state.x, -0.1)
  assert.equal(state.v, 0)
  run(state, 0, suspension, 1 / 240, 0.2)
  assert(state.x > -0.1, 'the springs pull it back')
})

test('the housing follows the hand without overshoot and reports the push', () => {
  const housing = { position: 0, velocity: 0 }
  const dt = 1 / 240
  let sum = 0, last = 0
  for (let i = 0; i < 480; i++) {
    sum += follow(housing, 1, 13, dt) * dt
    assert(housing.position >= last - 1e-12 && housing.position <= 1 + 1e-12)
    last = housing.position
    // Adding up the acceleration gives the speed, so the mass feels exactly the movement on screen.
    near(sum, housing.velocity, 1e-9)
  }
  near(housing.position, 1, 1e-6)
  assert.equal(follow({ position: 1, velocity: 0 }, 1, 13, dt), 0)
})

test('a sudden push leaves the mass where it was over the ground', () => {
  const housing = { position: 0, velocity: 0 }, state = { x: 0, v: 0 }
  const soft = { omega: 2, zeta: 0.02 }
  for (let i = 0; i < 24; i++) step(state, follow(housing, 0.3, 80, 1 / 240), soft, 1 / 240)
  near(housing.position, 0.3, 0.01)
  near(housing.position + state.x, 0, 0.01)
})

test('the spring beams are clamped at both ends', () => {
  assert.equal(beamShape(0), 0)
  assert.equal(beamShape(1), 1)
  assert.equal(beamShape(0.5), 0.5)
  assert.equal(beamSlope(0), 0)
  assert.equal(beamSlope(1), 0)
  for (let s = 0.05; s < 1; s += 0.05) near((beamShape(s + 1e-5) - beamShape(s - 1e-5)) / 2e-5, beamSlope(s), 1e-6)
})

test('the exhibit rings, settles and never closes its gap', () => {
  const { suspension, gap } = exhibit
  assert(suspension.zeta < 1)
  assert(suspension.stop < gap)
  assert(shareOfGap(suspension.stop) < 1)
  assert(envelope(suspension, 6) < 0.05, 'the ringing has gone after six seconds')
})
