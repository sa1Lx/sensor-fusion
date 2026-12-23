// Numerical checks for the two readings behind the cursor. Run with `node --test tests/pointer.test.mjs`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { positionError } from '../src/sim/drift.ts'
import { advance, createPointer, fix, gap, instruments, settled, spread, squeeze, start } from '../src/sim/pointer.ts'

const near = (value, target, tolerance, what = 'value') =>
  assert(Math.abs(value - target) <= tolerance, `${what} ${value} is not within ${tolerance} of ${target}`)

/** How a hand covers a distance: from rest to rest, with one smooth hump of speed. */
const reach = s => { const t = Math.min(1, Math.max(0, s)); return t ** 3 * (10 - 15 * t + 6 * t * t) }
/** Moves of a mouse in px and s: start, duration, across, down. */
const moves = [[0.1, 0.45, 700, 120], [1.9, 0.7, -260, 60], [3.8, 0.28, 900, -300], [5.4, 1.6, -240, 0], [8.3, 0.12, 40, 52]]
const hand = t => moves.reduce(([x, y], [from, lasts, dx, dy]) =>
  [x + dx * reach((t - from) / lasts), y + dy * reach((t - from) / lasts)], [400, 300])
/** Runs a pointer along a path, frame by frame, in whole pixels as a browser reports them. */
function run(pointer, path, seconds, fps, each = () => {}) {
  for (let i = 1; i <= Math.round(seconds * fps); i++) {
    const [x, y] = path(i / fps).map(Math.round)
    advance(pointer, x, y, 1 / fps)
    each(pointer, i / fps)
  }
  return pointer
}
const alone = { ...instruments, scale: 0, bias: 0, period: Infinity }

test('a perfect inertial reading ends where the hand ends', () => {
  for (const fps of [60, 144]) {
    const { across, down } = run(createPointer(400, 300, alone), hand, 10, fps)
    near(across.inertial, across.hand, 1e-6)
    near(down.inertial, down.hand, 1e-6)
  }
})

test('left alone, a bias moves the inertial reading by half b t squared, as in the drift exhibit', () => {
  const pointer = run(createPointer(0, 0, { ...alone, bias: 40 }), () => [0, 0], 3, 120)
  const { across, down } = pointer
  near(Math.hypot(across.inertial, down.inertial), positionError(40, 3), 1, 'drift')
  near(across.inertial / down.inertial, across.bias / down.bias, 1e-9, 'direction')
})

test('a scale error grows with the distance covered', () => {
  const pointer = run(createPointer(0, 0, { ...alone, scale: 0.06 }), t => [500 * reach(t), 0], 2, 60)
  near(pointer.across.inertial, 530, 1e-6)
})

test('the counter is late by at most one report and rounds to whole counts', () => {
  const { pitch, period } = instruments
  let fastest = 0, last = [400, 300]
  run(createPointer(400, 300), hand, 10, 120, ({ across, down }) => {
    fastest = Math.max(fastest, Math.abs(across.hand - last[0]) * 120)
    last = [across.hand, down.hand]
    assert(Math.abs(across.counted - across.hand) <= fastest * period + pitch, 'the count ran away')
    assert.equal(across.counted % pitch, 0)
  })
})

test('the fused estimate is better than either reading', () => {
  for (const fps of [60, 144]) {
    const sum = { inertial: 0, counted: 0, x: 0 }
    run(createPointer(400, 300), hand, 10, fps, ({ across, down }) => {
      for (const key of Object.keys(sum)) sum[key] += (across[key] - across.hand) ** 2 + (down[key] - down.hand) ** 2
    })
    assert(sum.x < sum.counted / 4 && sum.x < sum.inertial / 4, `at ${fps} frames a second: ${JSON.stringify(sum)}`)
  }
})

test('the filter knows how wrong it can be', () => {
  let inside = 0, frames = 0
  run(createPointer(400, 300), hand, 10, 60, pointer => {
    const { across, down } = pointer
    if (Math.hypot(across.rate, down.rate) < 30) return
    frames++
    if (Math.abs(across.x - across.hand) < 3 * spread(pointer)) inside++
  })
  assert(inside / frames > 0.9, `${inside} of ${frames} frames lie within three sigma`)
})

test('when the hand rests both readings meet within half a count of the pointer', () => {
  for (const fps of [30, 60, 144, 240]) {
    for (const [, lasts, dx, dy] of moves) {
      const pointer = createPointer(401, 303)
      const path = t => [401 + dx * reach(t / lasts), 303 + dy * reach(t / lasts)]
      run(pointer, path, lasts, fps)
      assert(!settled(pointer), 'still moving')
      let waited = 0
      while (!settled(pointer) && waited < 3) { run(pointer, () => path(9), 1 / fps, fps); waited += 1 / fps }
      assert(waited < 1.5, `a move of ${dx}, ${dy} at ${fps} frames a second settled after ${waited.toFixed(2)} s`)
      for (const one of [pointer.across, pointer.down]) near(one.inertial, one.hand, instruments.pitch / 2 + 0.4, 'reading')
    }
  }
})

test('a rest gives the bias away', () => {
  const pointer = run(createPointer(400, 300), hand, 1.9, 60)
  near(pointer.across.b, pointer.across.bias, 0.05 * instruments.bias, 'believed bias')
  near(pointer.down.b, pointer.down.bias, 0.05 * instruments.bias, 'believed bias')
})

test('after a rest the bias has turned and has to be learned again', () => {
  const pointer = createPointer(0, 0)
  const seen = new Set()
  for (let i = 0; i < 40; i++) {
    const { across, down } = pointer
    near(Math.hypot(across.bias, down.bias), instruments.bias, 1e-9, 'bias')
    assert.equal(across.b, 0)
    seen.add(Math.round(Math.atan2(down.bias, across.bias) * 20))
    start(pointer)
  }
  assert(seen.size > 30, 'the directions repeat')
})

test('a press makes everything agree', () => {
  const pointer = run(createPointer(400, 300), hand, 0.35, 60)
  assert(gap(pointer) > 20, 'the readings are apart while the hand moves')
  fix(pointer, 612, 333)
  assert.equal(gap(pointer), 0)
  assert.deepEqual([pointer.across.x, pointer.down.x], [612, 333])
  near(spread(pointer), instruments.pitch / Math.sqrt(12), 1e-12, 'sigma')
})

test('the covariance stays sound through uneven frames and long pauses', () => {
  const pointer = createPointer(400, 300)
  let t = 0
  for (let i = 0; i < 4000; i++) {
    const dt = [1 / 240, 1 / 60, 1 / 144, 0.05, 1 / 60, 0.4][i % 97 === 0 ? 5 : i % 5]
    t += dt
    advance(pointer, ...hand(t % 10).map(Math.round), dt)
    const [xx, xv, xb, vv, vb, bb] = pointer.p
    assert(xx > 0 && vv > 0 && bb > 0, 'a variance is not positive')
    assert(xx * vv - xv * xv > 0 && xx * (vv * bb - vb * vb) - xv * (xv * bb - vb * xb) + xb * (xv * vb - vv * xb) > 0, 'not positive definite')
    assert([...pointer.p, pointer.across.inertial, pointer.down.x].every(Number.isFinite))
  }
})

test('no time, no change', () => {
  const pointer = run(createPointer(400, 300), hand, 0.3, 60)
  const before = structuredClone(pointer)
  for (const dt of [0, -1, NaN]) advance(pointer, 0, 0, dt)
  assert.deepEqual(pointer, before)
})

test('squeezing keeps the direction and never leaves the limit', () => {
  for (const [x, y] of [[3, -4], [300, 400], [-6000, 10]]) {
    const [sx, sy] = squeeze(x, y, 30)
    assert(Math.hypot(sx, sy) < 30)
    near(sx * y, sy * x, 1e-9 * Math.abs(x * y), 'direction')
  }
  near(squeeze(3, 0, 30)[0], 3, 0.02)
  assert.deepEqual(squeeze(0, 0, 30), [0, 0])
})
