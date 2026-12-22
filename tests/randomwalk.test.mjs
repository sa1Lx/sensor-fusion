// Numerical checks for the diffusion exhibit. Run with `node --test tests/randomwalk.test.mjs`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { positionError } from '../src/sim/drift.ts'
import { errorModel, gaussianSource, sampleRate } from '../src/sim/signal.ts'
import { advance, biasShift, cloud, cloudSpread, createEnsemble, paths, positionSpread, velocitySpread } from '../src/sim/randomwalk.ts'

const within = (value, target, tolerance) =>
  assert(Math.abs(value / target - 1) < tolerance, `${value} is not within ${tolerance * 100}% of ${target}`)
const rms = values => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length)

test('one sample reduces both sums to a single term', () => {
  assert.equal(velocitySpread(0.06, 0.02, 1), 0.06 * 0.02)
  assert.equal(positionSpread(0.06, 0.02, 1), 0.06 * 0.02 * 0.02)
})

test('integrating every sample gives the analytic spreads', () => {
  const sigma = 0.06, dt = 0.02, count = 4000, samples = 400
  const gaussian = gaussianSource(7)
  const v = new Float64Array(count), x = new Float64Array(count)
  for (let n = 0; n < samples; n++) {
    for (let i = 0; i < count; i++) { v[i] += sigma * gaussian() * dt; x[i] += v[i] * dt }
  }
  within(rms(v), velocitySpread(sigma, dt, samples), 0.04)
  within(rms(x), positionSpread(sigma, dt, samples), 0.04)
})

test('advancing in blocks matches the same spreads', () => {
  const sigma = 0.06, dt = 0.02
  const ensemble = createEnsemble(4000)
  const gaussian = gaussianSource(11)
  for (const block of [1, 7, 50, 342]) advance(ensemble, block, sigma, dt, gaussian)
  assert.equal(ensemble.samples, 400)
  within(rms([...ensemble.vx, ...ensemble.vy]), velocitySpread(sigma, dt, 400), 0.04)
  within(rms([...ensemble.x, ...ensemble.y]), positionSpread(sigma, dt, 400), 0.04)
})

test('the seeded cloud of the exhibit matches the analytic one sigma', () => {
  const run = paths(cloud.count, cloud.seconds, sampleRate, cloud.seed)
  const sigma = errorModel.accelNoise, dt = 1 / sampleRate
  for (const second of [10, 60, 300]) {
    const measured = sigma * cloudSpread(run.x, run.y, second * cloud.count, cloud.count)
    within(measured, positionSpread(sigma, dt, second * sampleRate), 0.05)
  }
  // The same seed gives the same cloud.
  assert.deepEqual(paths(50, 5, sampleRate, cloud.seed).x, paths(50, 5, sampleRate, cloud.seed).x)
})

test('noise spreads faster than time, and close to t to the power 1.5', () => {
  const dt = 1 / sampleRate
  const ratio = positionSpread(1, dt, 15000) / positionSpread(1, dt, 7500)
  assert(ratio > 2, 'doubling the time more than doubles the spread')
  within(ratio, 2 ** 1.5, 0.001)
  within(positionSpread(0.06, dt, 15000), 0.06 * Math.sqrt(dt * 300 ** 3 / 3), 0.001)
})

test('a bias moves the cloud by half b t squared, as in the drift exhibit', () => {
  assert.equal(biasShift(cloud.bias, 300), 450)
  assert.equal(biasShift(cloud.bias, 120), positionError(cloud.bias, 120))
  // The discrete double sum of a constant converges on the same value.
  const dt = 1 / sampleRate, n = 300 * sampleRate
  within(dt * dt * cloud.bias * n * (n + 1) / 2, 450, 0.001)
})
