// Checks for the physics of the molecular field. Run with `node --test tests/particles.test.mjs`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createState, defaults, diffusionCoefficient, normalSource, pairForce, seeded, step } from '../src/sim/particles.ts'

const p = defaults

test('the pair force repels inside the rest distance', () => {
  for (const r of [0.2, 0.5, 0.8, 0.95].map(k => k * p.rest)) assert(pairForce(r, p) > 0, `no repulsion at ${r}`)
  // Closer means a harder push, until the clamp.
  assert(pairForce(0.9 * p.rest, p) > pairForce(0.97 * p.rest, p))
})

test('the pair force vanishes at the rest distance', () => {
  assert(Math.abs(pairForce(p.rest, p)) < 1e-6)
})

test('the pair force attracts between the rest distance and the cutoff', () => {
  const span = p.cutoff - p.rest
  for (const r of [0.05, 0.2, 0.5, 0.8, 0.95].map(k => p.rest + k * span)) assert(pairForce(r, p) < 0, `no attraction at ${r}`)
  // The pull is mild next to the push at the same offset from rest.
  assert(Math.abs(pairForce(p.rest * 1.1, p)) < pairForce(p.rest * 0.9, p))
})

test('the pair force is zero at and beyond the cutoff', () => {
  for (const r of [p.cutoff, p.cutoff * 1.01, p.cutoff * 3, Infinity]) assert.equal(pairForce(r, p), 0)
  // It also fades in smoothly just inside the cutoff.
  assert(Math.abs(pairForce(p.cutoff * 0.999, p)) < 0.05)
})

test('the pair force is clamped', () => {
  for (const r of [0, 1e-9, 0.01, 1, 5]) assert.equal(pairForce(r, p), p.maxForce)
  for (let r = 0.01; r < p.cutoff; r += 0.37) assert(Math.abs(pairForce(r, p)) <= p.maxForce)
  const soft = { ...p, maxForce: 2 }
  for (let r = 0.01; r < p.cutoff; r += 0.37) assert(Math.abs(pairForce(r, soft)) <= 2)
})

test('two atoms settle at the rest distance and their momentum stays balanced', () => {
  const calm = { ...p, kick: 0, damping: 40 }
  const world = { width: 400, height: 400, wrap: false, pairs: true, bond: 34 }
  for (const gap of [p.rest * 0.6, p.rest * 1.4]) {
    const state = createState(2, 400, 400, seeded(1))
    state.x[0] = 200 - gap / 2; state.x[1] = 200 + gap / 2
    state.y[0] = state.y[1] = 200
    for (let i = 0; i < 2400; i++) step(state, 1 / 120, calm, () => 0, world)
    assert(Math.abs(state.x[1] - state.x[0] - p.rest) < 0.2, `gap ${state.x[1] - state.x[0]} from ${gap}`)
    assert(Math.abs(state.x[0] + state.x[1] - 400) < 1e-2, 'the pair drifted')
    assert.equal(state.bonds, 1)
  }
})

test('free atoms diffuse: mean squared displacement grows in proportion to time', () => {
  const count = 1500
  const world = { width: 1000, height: 1000, wrap: false, pairs: false, bond: 0 }
  const state = createState(count, 1000, 1000, seeded(7))
  const start = { x: state.x.slice(), y: state.y.slice() }
  const normal = normalSource(seeded(42))
  const dt = 1 / 60
  const msd = () => {
    let sum = 0
    for (let i = 0; i < count; i++) sum += (state.x[i] - start.x[i]) ** 2 + (state.y[i] - start.y[i]) ** 2
    return sum / count
  }
  // Long against 1 / damping, so the motion is diffusive and no longer ballistic.
  const seconds = [10, 20, 40]
  const measured = []
  let steps = 0
  for (const t of seconds) {
    for (; steps < t / dt; steps++) step(state, dt, p, normal, world)
    measured.push(msd())
  }
  // Doubling the time doubles the mean squared displacement.
  assert(Math.abs(measured[1] / measured[0] - 2) < 0.25, `ratio ${measured[1] / measured[0]}`)
  assert(Math.abs(measured[2] / measured[1] - 2) < 0.25, `ratio ${measured[2] / measured[1]}`)
  // And it matches 4 D t for two axes, within the relaxation offset and sampling error.
  const expected = 4 * diffusionCoefficient(p) * 40
  assert(Math.abs(measured[2] / expected - 1) < 0.15, `${measured[2]} against ${expected}`)
})

test('the seeded source repeats and stays in range', () => {
  const a = seeded(99), b = seeded(99)
  for (let i = 0; i < 1000; i++) {
    const value = a()
    assert.equal(value, b())
    assert(value >= 0 && value < 1)
  }
})
