// Checks for the optional sound: the numbers behind it, and its graph on an audio context that only keeps notes.
// Run with `node --test tests/sound.test.mjs`.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { positionError } from '../src/sim/drift.ts'
import { estimateRun } from '../src/sim/estimate.ts'
import { positionSpread } from '../src/sim/randomwalk.ts'
import { CROWD, dice, echo, hold, HUM, knock, KNOCKS, lamps, MAINS, mark, MEETING, noise, number, PITCH, score, WAVES, whine } from '../src/sim/tones.ts'
import { createHall, start, stop } from '../src/scripts/sound.ts'

const near = (value, target, tolerance, what = 'value') =>
  assert(Math.abs(value - target) <= tolerance, `${what} ${value} is not within ${tolerance} of ${target}`)
const sum = values => values.reduce((total, value) => total + value, 0)
const both = { blue: true, yellow: true }
const beats = [
  ['apron', 'top'], ['apron', 'lights'], ['apron', 'second-light'], ['apron', 'both-lights'], ['sensor', 'measurements'], ['sensor', 'inside'],
  ['silicon', 'silicon'], ['signal', 'signal'], ['ramp', 'estimate'], ['strip', 'drift'], ['cloud', 'diffusion'], ['cloud', 'diffusion-law'],
  ['paddock', 'path'], ['paddock', 'path-day-01'], ['paddock', 'path-day-02'], ['map', 'planned-sensors'], ['map', ''], ['', '']
]
const names = ['fx', 'fy', 'fz', 'wx', 'wy', 'wz', 'shift', 'scatter', 'mean', 'truth', 'imu', 'wheel', 'error', 'sigma', 'load', 'travel']
const offs = (...args) => score(...args, both).notes.map(note => note.off)

// ----- What the numbers sound like -----

test('any numbers give voices with a safe level, place and pitch', () => {
  for (const [act, beat] of beats) for (const value of [0, 1, -1, 300, -1e5, NaN, undefined]) {
    const { notes, haze, band, open } = score(act, beat, Object.fromEntries(names.map(name => [name, value])), both)
    for (const { wave, pitch, off, level, place, far } of notes) {
      assert(WAVES[wave] && Number.isFinite(off))
      assert.equal(pitch % MAINS, 0, 'a voice is out of tune with the hum')
      assert(level >= 0 && level <= 1.2 && Math.abs(place) <= 1 && far >= 0 && far <= 1, `${act} ${beat} at ${value}`)
    }
    assert(haze >= 0 && haze <= 1 && band >= 100 && band <= 4000 && open >= 100)
  }
  assert.deepEqual(score('', '', {}, both).notes, [], 'a page without acts has no voices')
})

test('a reading that is right sings at its own pitch', () => {
  for (const [act, beat] of beats) if (act !== 'apron' || beat === 'both-lights') assert(offs(act, beat, {}).every(off => off === 0), `${act} ${beat}`)
})

test('an error in metres moves the voice as far in the drift as in the cloud', () => {
  const metres = positionError(0.01, 300)
  assert.deepEqual(offs('strip', 'drift', { error: metres }), [9, 0])
  assert.deepEqual(offs('cloud', 'diffusion', { sigma: 0, shift: metres }), [0, ...CROWD.map(() => 9)])
  // The largest bias on the fader still leaves the voice in tune with nothing else, but not out of reach.
  assert(Math.abs(offs('strip', 'drift', { error: positionError(-0.05, 300) })[0]) < PITCH / 4)
})

test('the crowd has the spread that is printed on the page, and a bias carries it away as a whole', () => {
  near(sum(CROWD), 0, 1e-12, 'mean')
  near(sum(CROWD.map(z => z * z)) / CROWD.length, 1, 0.002, 'variance')
  const sigma = positionSpread(0.06, 0.02, 15000), [truth, ...voices] = offs('cloud', 'diffusion-law', { sigma, shift: 450 })
  const mean = sum(voices) / voices.length
  assert.equal(truth, 0)
  near(mean, 9, 1e-9, 'mean')
  near(Math.sqrt(sum(voices.map(off => (off - mean) ** 2)) / voices.length), sigma * 0.02, 0.001, 'spread')
})

test('averaging takes the noise away and leaves the offset', () => {
  const runs = [1, 10, 50, 300].map(n => score('signal', 'signal', { scatter: 0.06 / Math.sqrt(n), mean: 0.05 }, both))
  runs.forEach((run, i) => {
    if (i) assert(run.haze < runs[i - 1].haze && run.band < runs[i - 1].band)
    assert.deepEqual(run.notes, runs[0].notes)
  })
  assert(runs[3].haze < 0.06 && runs[0].notes[1].off > 0.5)
})

test('a sensor at rest is as loud in every pose, and only turning adds to it', () => {
  const roll = dice(3)
  for (let i = 0; i < 50; i++) {
    const [x, y, z] = [roll(), roll(), roll()], g = 9.81 / Math.hypot(x, y, z), pose = { fx: x * g, fy: y * g, fz: z * g }
    const loud = numbers => sum(score('sensor', 'measurements', numbers, both).notes.map(note => note.level ** 2))
    near(loud(pose), 0.64, 1e-9, 'power')
    assert(loud({ ...pose, wy: -0.5 }) > loud(pose) + 0.001)
  }
})

test('in the drive the voice of the IMU climbs away and that of the wheel stays around the truth', () => {
  const voices = estimateRun().samples.map(({ truth, imu, wheel }) => offs('ramp', 'estimate', { truth, imu, wheel }))
  const [imu, wheel] = [0, 1].map(i => voices.map(voice => voice[i])), late = Math.floor(voices.length / 2)
  assert(sum(imu.slice(late)) / (voices.length - late) > 2 * Math.abs(sum(imu.slice(0, late)) / late))
  near(sum(wheel) / wheel.length, 0, 0.5, 'mean')
  assert(Math.max(...wheel) > 1 && Math.min(...wheel) < -1)
})

test('each lesson is a step up, and the climb starts again after four', () => {
  const steps = Array.from({ length: 9 }, (_, i) => score('paddock', `path-day-0${i + 1}`, {}, both).notes[0].pitch)
  assert.deepEqual(steps, [200, 250, 300, 400, 200, 250, 300, 400, 200])
})

test('the switches decide about the lamps at the top, and then the story', () => {
  const wanted = { blue: false, yellow: true }
  assert.deepEqual(lamps('apron', 'top', wanted), wanted)
  assert.deepEqual(lamps('apron', 'lights', wanted), { blue: true, yellow: false })
  assert.deepEqual(lamps('apron', 'second-light', wanted), { blue: false, yellow: true })
  assert.deepEqual(lamps('apron', 'both-lights', wanted), both)
  assert.deepEqual(lamps('strip', 'drift', wanted), both)
  assert.deepEqual(score('apron', 'lights', {}, lamps('apron', 'lights', wanted)).notes.map(note => note.level), [1, 0])
})

// ----- Tones -----

test('blue has what yellow lacks, and white is both', () => {
  WAVES.white.forEach((level, i) => {
    const [blue, yellow] = [WAVES.blue[i] ?? 0, WAVES.yellow[i] ?? 0]
    assert.equal(level, Math.max(blue, yellow))
    if (i > 1) assert(!blue !== !yellow, `harmonic ${i + 1}`)
  })
})

test('the hum of the lamps leaves out the pitches where an error is heard', () => {
  for (const partials of [HUM.blue, HUM.yellow]) partials.forEach((level, i) => { if (!((i + 1) * MAINS % PITCH)) assert.equal(level, 0) })
})

test('the two voices meet after a whole number of beats, so they end in a tone and not in silence', () => {
  let turns = 0
  const dt = 1e-4, gap = t => MEETING.apart * Math.exp(-Math.max(0, t - hold()) / MEETING.seconds), at = {}
  for (let i = 0; i < 20 / dt; i++) { turns += gap((i + 0.5) * dt) * dt; if (!((i + 1) % (1 / dt))) at[(i + 1) * dt] = turns }
  assert(hold() > 0 && Number.isInteger(MEETING.beats))
  near(turns, MEETING.beats, 1e-3, 'beats')
  // Seven seconds after the second lamp nobody hears two voices any more.
  assert(MEETING.beats - at[7] < 0.06)
})

test('the motor is silent at rest, climbs with the speed and never runs away', () => {
  assert.equal(whine(0).level, 0)
  for (let speed = 0; speed < 20; speed += 0.25) for (const part of ['hz', 'open', 'level']) assert(whine(speed + 0.25)[part] >= whine(speed)[part])
  assert.deepEqual(whine(-3), whine(3))
  assert(whine(1e6).hz <= 166 && whine(1e6).level <= 1)
})

test('a fader passes each mark once on its way, and the left end is one of them', () => {
  for (const parts of [2, 5, 10]) for (const steps of [parts, 100, 300]) {
    let heard = 0
    for (let i = 1; i <= steps; i++) if (mark(i / steps, parts) !== mark((i - 1) / steps, parts)) heard++
    assert.equal(heard, parts + (steps > parts ? 1 : 0), `${parts} marks in ${steps} steps`)
  }
})

test('numbers are read the way the page prints them', () => {
  assert.deepEqual(['9.81', '\u22120.05', '\u2212450.0 m', '1,250.5 m', '7', '', 'Time', null, undefined].map(number), [9.81, -0.05, -450, 1250.5, 7, 0, 0, 0, 0])
})

// ----- Knocks and walls -----

for (const rate of [44100, 48000]) test(`knocks start and end at rest and reach full level once, at ${rate} Hz`, () => {
  for (const [name, one] of Object.entries(KNOCKS)) {
    const data = knock(one, rate), last = data.length - 1, tail = data.subarray(Math.round(last * 0.9))
    assert(data.every(Number.isFinite))
    near(Math.max(...data.map(Math.abs)), 1, 1e-6, `${name}, peak`)
    assert(Math.abs(data[0]) < 0.05 && data[last] === 0, name)
    assert(tail.every(value => Math.abs(value) < 0.02), `${name} is cut off`)
  }
})

/** How strongly a recording answers one pitch. */
function answer(data, rate, hz) {
  let re = 0, im = 0
  data.forEach((value, i) => { re += value * Math.cos(2 * Math.PI * hz * i / rate); im -= value * Math.sin(2 * Math.PI * hz * i / rate) })
  return [re, im]
}
for (const rate of [44100, 48000]) test(`the hall dies away and carries every voice to both ears, at ${rate} Hz`, () => {
  const ears = [echo(1.5, rate, 0), echo(1.5, rate, 1)], energy = (data, from, to) => sum([...data.subarray(from * rate, to * rate)].map(value => value * value))
  for (const data of ears) {
    assert(data.every(Number.isFinite) && [data[0], data.at(-1)].every(value => Math.abs(value) < 1e-4))
    near(energy(data, 0, 1.5), 1, 1e-4, 'energy')
    assert(energy(data, 0, 0.5) > 5 * energy(data, 0.5, 1) && energy(data, 0.5, 1) > 5 * energy(data, 1, 1.5))
  }
  // The ears hear different walls. That is what makes a hall wide.
  near(sum([...ears[0]].map((value, i) => value * ears[1][i])), 0, 0.35, 'likeness')
  // A voice on stage: the direct way, and the share that comes back from the walls.
  for (const hz of [100, 150, 200, 250, 300, 400, 600]) {
    const [left, right] = ears.map(data => answer(data, rate, hz)).map(([re, im]) => 20 * Math.log10(Math.hypot(1 + 0.3 * re, 0.3 * im)))
    assert(Math.min(left, right) > -2 && Math.max(left, right) < 6 && Math.abs(left - right) < 3, `${hz} Hz: ${left} and ${right} dB`)
  }
})

test('the dice are even and always fall the same way', () => {
  const data = noise(1, 48000, 7919)
  assert.deepEqual(data, noise(1, 48000, 7919))
  assert(data.every(value => Math.abs(value) <= 1))
  near(sum([...data]) / data.length, 0, 0.01, 'mean')
  near(sum([...data].map(value => value * value)) / data.length, 1 / 3, 0.01, 'variance')
  near(sum([...data].map((value, i) => value * (data[i + 1] ?? 0))) / data.length, 0, 0.01, 'likeness of neighbours')
})

// ----- The graph -----

/** A value of the graph with everything that is planned for it. */
class Param {
  constructor(value) { this.value = value; this.plan = [] }
  setValueAtTime(to, at) { this.plan.push({ to, at }) }
  setTargetAtTime(to, at, seconds) { assert(seconds >= 0); this.plan.push({ to, at, seconds }) }
  cancelScheduledValues(at) { this.plan = this.plan.filter(step => step.at < at) }
  /** What the plan has made of the value at this time. */
  at(time) {
    let value = this.value
    this.plan.forEach((step, i) => {
      if (step.at > time) return
      const lasts = Math.min(time, this.plan[i + 1]?.at ?? Infinity) - step.at
      value = step.seconds ? step.to + (value - step.to) * Math.exp(-lasts / step.seconds) : step.to
    })
    return value
  }
}
/** An audio context that makes no sound. It keeps the nodes, how they are joined and what is planned. */
class Paper {
  constructor(options) { Object.assign(this, { options, sampleRate: 8000, currentTime: 0, state: 'running', sources: [], destination: this.node('out') }); Paper.all.push(this) }
  static all = []
  node(kind, params = {}) {
    const node = { kind, to: new Set() }
    for (const [name, value] of Object.entries(params)) node[name] = new Param(value)
    node.connect = next => { node.to.add(next); return next }
    node.disconnect = () => node.to.clear()
    return node
  }
  source(kind, params) {
    const node = this.node(kind, params)
    node.start = (at = 0) => { assert.equal(node.from, undefined); node.from = at; this.sources.push(node) }
    node.stop = at => { node.until = at }
    node.setPeriodicWave = wave => { node.wave = wave }
    return node
  }
  createGain() { return this.node('gain', { gain: 1 }) }
  createStereoPanner() { return this.node('pan', { pan: 0 }) }
  createBiquadFilter() { return this.node('filter', { frequency: 350, Q: 1 }) }
  createConvolver() { return this.node('walls') }
  createDynamicsCompressor() { return this.node('mix', { threshold: 0, knee: 0, ratio: 0, attack: 0, release: 0 }) }
  createOscillator() { return this.source('tone', { frequency: 440 }) }
  createConstantSource() { return this.source('error', { offset: 1 }) }
  createBufferSource() { return this.source('recording') }
  createPeriodicWave(cosines, sines) { return sines }
  createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { length, getChannelData: channel => data[channel] } }
  suspend() { this.state = 'suspended'; return Promise.resolve() }
  resume() { this.state = 'running'; return Promise.resolve() }
  close() { this.state = 'closed'; return Promise.resolve() }
  /** How strongly a source arrives at the output: all ways there, with the gains on each. */
  loud(source, time) {
    if (source.from > time || source.until <= time) return 0
    const way = node => node === this.destination ? 1 : sum([...node.to ?? []].map(next => (next.gain?.at(time) ?? 1) * way(next)))
    return way(source)
  }
  /** Pitch and strength of all voices at this time. An error is a source that is joined to the pitch of its voice. */
  heard(time) {
    return this.sources.filter(({ kind, wave }) => kind === 'tone' && Object.values(WAVES).some(one => one.length === wave.length - 1)).map(voice => ({
      hz: voice.frequency.at(time) + sum(this.sources.filter(({ kind, to }) => kind === 'error' && to.has(voice.frequency)).map(error => error.offset.at(time))),
      level: this.loud(voice, time)
    })).filter(({ level }) => level > 1e-5).sort((a, b) => a.hz - b.hz)
  }
}
const numbers = { fz: 9.81, wx: 1, shift: 0.3, scatter: 0.06, mean: 0.05, truth: 10, imu: 13, wheel: 9, error: 200, sigma: 20, load: 1, travel: 1 }

test('the hall makes no sound before it is opened and after it is closed', () => {
  const paper = new Paper(), hall = createHall(paper), total = time => sum(paper.sources.map(source => paper.loud(source, time)))
  hall.play('apron', 'both-lights', {}, 0)
  assert.equal(total(5), 0)
  hall.fade(true, 0.03, 6)
  assert(total(10) > 0.01)
  hall.fade(false, 0.03, 11)
  assert(total(11.35) < 1e-5 * total(10))
})

test('each act is played by the voices of its score', () => {
  const paper = new Paper(), hall = createHall(paper)
  hall.fade(true, 0.03, 0)
  beats.forEach(([act, beat], i) => {
    const from = 1 + i * 8
    hall.play(act, beat, numbers, from)
    const wanted = score(act, beat, numbers, lamps(act, beat, both)).notes.filter(note => note.level).map(note => note.pitch + note.off).sort((a, b) => a - b)
    const heard = paper.heard(from + 7.9)
    assert.equal(heard.length, wanted.length, `${act} ${beat}`)
    // The meeting of the two voices is not quite over by then.
    heard.forEach(({ hz }, i) => near(hz, wanted[i], beat === 'both-lights' ? 0.05 : 0.001, `${act} ${beat}`))
  })
})

test('a number that changes moves its voice, and a new run starts again in step', () => {
  const paper = new Paper(), hall = createHall(paper)
  hall.fade(true, 0.03, 0)
  hall.play('strip', 'drift', { error: 0 }, 0)
  const count = paper.sources.length
  for (let t = 1; t < 7; t += 0.05) hall.play('strip', 'drift', { error: 450 * ((t - 1) / 6) ** 2 }, t)
  assert.equal(paper.sources.length, count, 'the voices stay the same ones')
  near(Math.max(...paper.heard(8).map(({ hz }) => hz)), 209, 0.2)
  hall.play('strip', 'drift', { error: 0 }, 8)
  const [a, b] = paper.sources.slice(count).filter(({ kind }) => kind === 'tone')
  assert.equal(a.from, b.from)
  assert(paper.heard(10).every(({ hz }) => hz === 200))
})

test('nothing jumps while it is heard, however fast somebody scrolls', () => {
  const paper = new Paper(), hall = createHall(paper)
  hall.fade(true, 0.7, 0)
  const path = [...beats, ...beats.toReversed()]
  for (let i = 0; i < 60; i++) hall.play(...path[i % path.length], numbers, 0.1 + i * 0.13)
  hall.fade(false, 0.03, 8)
  for (const source of paper.sources) {
    if (source.kind === 'error') continue
    let before = 0, most = 0, step = 0
    for (let t = 0; t < 8.5; t += 0.001) {
      const now = paper.loud(source, t)
      // A knock may start at once. It is silent in its first moment.
      if (source.kind === 'tone' || source.loop) step = Math.max(step, Math.abs(now - before))
      most = Math.max(most, before = now)
    }
    assert(step <= 0.04 * most + 1e-6, `${source.kind} jumps by ${step} of ${most}`)
  }
})

test('voices that are gone are stopped', () => {
  const paper = new Paper(), hall = createHall(paper)
  const fixed = paper.sources.length
  for (let i = 0; i < 200; i++) hall.play(...beats[i % beats.length], numbers, i * 0.5)
  const running = paper.sources.filter(({ kind, until }) => kind !== 'recording' && !(until < 100 + 3))
  assert(running.length <= fixed + 14, `${running.length} sources are still running`)
})

// ----- The page -----

/** Just enough of a browser for start() and stop(). */
function page(t, { pressed = false, act = '', beat = '' } = {}) {
  const window = new EventTarget(), navigator = { userActivation: { hasBeenActive: pressed, isActive: pressed } }
  const document = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset: { kind: 'home', act, beat } }, querySelector: () => null })
  const parts = { window: globalThis, document, navigator, AudioContext: Paper, addEventListener: window.addEventListener.bind(window) }
  const before = Object.keys(parts).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(parts)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  Paper.all = []
  t.after(() => {
    stop()
    mock.timers.reset()
    for (const [name, old] of before) if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]
  })
  return { window, document, navigator, contexts: Paper.all, tell: (target, name, detail) => target.dispatchEvent(new CustomEvent(name, { detail })) }
}

test('nothing is created before somebody presses something, and stop gives it back', t => {
  const { window, navigator, contexts, tell } = page(t)
  start()
  start()
  tell(window, 'scroll')
  tell(window, 'pointerdown')
  assert.equal(contexts.length, 0, 'the browser has not counted that press')
  navigator.userActivation.hasBeenActive = true
  for (const event of ['pointerup', 'click', 'keydown']) tell(window, event)
  assert.equal(contexts.length, 1)
  stop()
  stop()
  assert.equal(contexts[0].state, 'running', 'the end is a short fade')
  mock.timers.tick(400)
  assert.equal(contexts[0].state, 'closed')
  tell(window, 'pointerdown')
  assert.equal(contexts.length, 1, 'a press after the end is not heard')
  start()
  assert.deepEqual(contexts.map(({ state }) => state), ['closed', 'running'])
})

test('the audio device sleeps while the page is hidden and when it is left', t => {
  const { window, document, contexts, tell } = page(t, { pressed: true })
  start()
  const [paper] = contexts, show = seen => { document.hidden = !seen; tell(document, 'visibilitychange') }
  show(false)
  mock.timers.tick(250)
  assert.equal(paper.state, 'suspended')
  tell(window, 'keydown')
  assert.equal(paper.state, 'suspended', 'a key in a hidden page does not wake it')
  show(true)
  assert.equal(paper.state, 'running')
  show(false)
  show(true)
  mock.timers.tick(5000)
  assert.equal(paper.state, 'running', 'a short glance at another page')
  tell(window, 'pagehide')
  assert.equal(paper.state, 'suspended', 'there may be no time for a timer')
  tell(window, 'pageshow')
  assert.equal(paper.state, 'running')
})

test('lamps and acts of the page are heard', t => {
  const { document, contexts, tell } = page(t, { pressed: true, act: 'apron', beat: 'top' })
  start()
  const [paper] = contexts, knocks = () => paper.sources.filter(({ kind, loop }) => kind === 'recording' && !loop).length
  assert.equal(knocks(), 2, 'both lamps answer the press on the switch')
  assert.equal(paper.heard(5).length, 2)
  tell(document, 'fusion:lamp', { lamp: 'blue', on: false })
  assert.equal(knocks(), 3)
  assert.deepEqual(paper.heard(5).map(({ hz }) => hz), [PITCH])
  // Only the act where a scroll ends counts.
  for (const [act, beat] of beats.slice(0, 9)) { Object.assign(document.documentElement.dataset, { act, beat }); tell(document, 'fusion:act') }
  mock.timers.tick(120)
  assert.equal(knocks(), 3)
  assert.equal(paper.heard(5).length, score('ramp', 'estimate', {}, both).notes.length)
})
