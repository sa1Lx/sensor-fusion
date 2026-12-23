// Optional sound: the hall around the stage. Two lamps hum, their contactors
// clunk, and the readings on screen sing. src/sim/tones.ts works out what each
// number does to a voice. In short: a reading that is right sings at its own
// pitch, an error pulls it away, and two voices that nearly agree beat against
// each other. Blue sings in the left ear and yellow in the right. Where both
// lights meet, the beating slows down and ends in one clear tone.
//
// Everything is synthesised with Web Audio and there are no audio files. site.ts
// loads this file once the reader has switched sound on, and nothing sounds before
// a press or a key stroke. createHall() builds the graph for any audio context, so
// that it can also be rendered and measured without a speaker.

import {
  echo, hold, HUM, knock, KNOCKS, lamps, MAINS, mark, MEETING, MOTOR, noise, number, score, WAVES, whine,
  type Lamp, type Lamps, type Note, type Numbers
} from '../sim/tones.ts'

export interface Hall {
  /** Opens or closes the whole mix. The time constant is in seconds. */
  fade(open: boolean, seconds: number, at?: number): void
  /** What is on stage, and the numbers it shows. Without an act there is only the room. Call it again when a number changes. */
  play(act: string, beat: string, numbers: Numbers, at?: number): void
  /** The reader does something, so the voices come forward again. */
  wake(at?: number): void
  /** A lamp switch in the page. */
  lamp(lamp: Lamp, on: boolean, at?: number): void
  /** The lamps that are lit come on one after the other. */
  greet(at?: number): void
  /** The motor of the ramp. Speed in window heights per second. */
  drive(speed: number, at?: number): void
  /** A button. */
  tick(at?: number): void
  /** A fader passes a mark. Its place goes from 0 on the left to 1 on the right. */
  notch(place: number, at?: number): void
}

const LAMPS = ['blue', 'yellow'] as const
/** Where the lamps stand. Each ear also gets some of the other side, or there would be no beat on headphones. */
const SIDE = { blue: -0.55, yellow: 0.55 }
/** Levels of the parts in front of the compressor, and of everything behind it. */
const LEVEL = { room: 0.05, hum: 0.013, note: 0.0165, haze: 0.02, motor: 0.0075, close: 0.42, open: 0.16, tick: 0.055, notch: 0.032, all: 0.5 }
/** Voices that have been heard for this long step back to a share of their level, s. Somebody may be reading. */
const HEARD = 10, BACK = 0.35

/** Builds the hall. It starts silent. `wanted` says which lamps are switched on in the page. */
export function createHall(context: BaseAudioContext, out: AudioNode = context.destination, wanted: Lamps = { blue: true, yellow: true }): Hall {
  const goals = new WeakMap<AudioParam, number>()
  /** Moves a value towards a new one with this time constant in s. Nothing that sounds ever jumps, so nothing clicks. */
  function glide(param: AudioParam, to: number, at: number, seconds: number) {
    if (goals.get(param) === to) return
    goals.set(param, to)
    param.cancelScheduledValues(at)
    param.setTargetAtTime(to, at, seconds)
  }
  /** Sets a value before anything sounds. A part that stays at zero is never worked out by the browser. */
  const set = (param: AudioParam, to: number) => { goals.set(param, param.value = to) }

  const gain = (level: number, ...to: AudioNode[]) => {
    const node = context.createGain()
    set(node.gain, level)
    for (const next of to) node.connect(next)
    return node
  }
  const pan = (where: number, ...to: AudioNode[]) => {
    const node = context.createStereoPanner()
    set(node.pan, where)
    for (const next of to) node.connect(next)
    return node
  }
  const filter = (type: BiquadFilterType, hz: number, q: number, to: AudioNode) => {
    const node = context.createBiquadFilter()
    node.type = type
    set(node.frequency, hz)
    node.Q.value = q
    node.connect(to)
    return node
  }
  const waves = new Map<number[], PeriodicWave>()
  const tone = (harmonics: number[], hz: number, to: AudioNode, at = 0) => {
    const node = context.createOscillator(), sines = [0, ...harmonics]
    // A wave takes some milliseconds to make, so each one is made once.
    const wave = waves.get(harmonics) ?? context.createPeriodicWave(sines.map(() => 0), sines, { disableNormalization: true })
    waves.set(harmonics, wave)
    node.setPeriodicWave(wave)
    set(node.frequency, hz)
    node.connect(to)
    node.start(at)
    return node
  }
  const recording = (ears: Float32Array[]) => {
    const buffer = context.createBuffer(ears.length, ears[0].length, context.sampleRate)
    ears.forEach((data, ear) => buffer.getChannelData(ear).set(data))
    return buffer
  }

  const master = gain(0, out)
  const mix = context.createDynamicsCompressor()
  mix.threshold.value = -26
  mix.knee.value = 12
  mix.ratio.value = 4
  mix.attack.value = 0.004
  mix.release.value = 0.22
  mix.connect(master)
  const walls = context.createConvolver()
  walls.normalize = false
  walls.buffer = recording([echo(1.5, context.sampleRate, 0), echo(1.5, context.sampleRate, 1)])
  walls.connect(mix)

  // The room, and the noise that an act lets in through a narrow window.
  const air = context.createBufferSource(), room = gain(0, mix), haze = gain(0, mix), band = filter('bandpass', 900, 0.8, haze)
  air.buffer = recording([noise(4, context.sampleRate, 7919), noise(4, context.sampleRate, 104729)])
  air.loop = true
  air.connect(filter('highpass', 45, 0.5, filter('lowpass', 240, 0.4, room)))
  air.connect(band)
  air.start()

  const hums = { blue: gain(0, pan(SIDE.blue, mix)), yellow: gain(0, pan(SIDE.yellow, mix)) }
  for (const lamp of LAMPS) tone(HUM[lamp], MAINS, hums[lamp])
  const shaft = gain(0, mix, gain(0.15, walls)), cover = filter('lowpass', 300, 0.6, shaft), motor = tone(MOTOR, 36, cover)

  // The voices reach the ear straight from the stage and from the walls. Both ways lead through the lid of the act.
  const lids = [filter('lowpass', 6000, 0.4, mix), filter('lowpass', 6000, 0.4, walls)]
  const born = context.currentTime

  /** The voices of one act. They come in, step back and go out together. */
  function choir(notes: Note[], at: number, seconds: number, meets = false) {
    // Every voice starts at a whole period of the mains. All pitches are multiples of it, so all voices start in step.
    const first = born + Math.ceil((at + 0.02 - born) * MAINS) / MAINS
    const [near, deep] = lids.map(lid => gain(0, lid)), sources: AudioScheduledSourceNode[] = []
    const voices = notes.map((note, i) => {
      const dry = gain(1 - 0.7 * note.far, near), wet = gain(0.3 + 0.5 * note.far, deep), side = pan(note.place, dry, wet)
      const level = gain(note.level * LEVEL.note, side), voice = tone(WAVES[note.wave], note.pitch, level, first), error = context.createConstantSource()
      // The error has a source of its own. Added to the pitch itself, its small steps would be rounded away.
      set(error.offset, note.off)
      error.connect(voice.frequency)
      error.start(first)
      if (meets && !i) {
        error.offset.setValueAtTime(MEETING.apart, first)
        error.offset.setTargetAtTime(note.off, first + hold(), MEETING.seconds)
      }
      sources.push(voice, error)
      return { dry, wet, side, level, error }
    })
    const all = (to: number, at: number, seconds: number) => { for (const bus of [near, deep]) bus.gain.setTargetAtTime(to, at, seconds) }
    let woken = first
    all(1, first, seconds)
    all(BACK, first + HEARD, 3)
    return {
      move(notes: Note[], at: number, seconds: number) {
        notes.forEach(({ off, level, place, far }, i) => {
          const voice = voices[i]
          glide(voice.error.offset, off, at, seconds)
          glide(voice.level.gain, level * LEVEL.note, at, seconds)
          glide(voice.side.pan, place, at, seconds)
          glide(voice.dry.gain, 1 - 0.7 * far, at, seconds)
          glide(voice.wet.gain, 0.3 + 0.5 * far, at, seconds)
        })
      },
      wake(at: number) {
        if (at < woken + 1) return
        woken = at
        for (const bus of [near, deep]) bus.gain.cancelScheduledValues(at)
        all(1, at, 0.3)
        all(BACK, at + HEARD, 3)
      },
      end(at: number, seconds: number) {
        for (const bus of [near, deep]) bus.gain.cancelScheduledValues(at)
        all(0, at, seconds)
        for (const source of sources) source.stop(at + 8 * seconds)
        if (sources.length) sources[0].onended = () => { for (const bus of [near, deep]) bus.disconnect() }
      }
    }
  }

  const sounds = new Map<string, AudioBuffer>()
  for (const [name, one] of Object.entries(KNOCKS)) sounds.set(name, recording([knock(one, context.sampleRate)]))
  function hit(name: keyof typeof KNOCKS, level: number, where: number, echoes: number, at: number) {
    const source = context.createBufferSource()
    source.buffer = sounds.get(name)!
    source.connect(gain(level * LEVEL[name], pan(where, mix, ...(echoes ? [gain(echoes, walls)] : []))))
    source.start(at)
  }
  /** Contactors go one after the other, as in a real cabinet. */
  const contactors = (which: readonly Lamp[], lit: Lamps, level: number, echoes: number, at: number) =>
    which.forEach((lamp, i) => hit(lit[lamp] ? 'close' : 'open', level, SIDE[lamp], echoes, at + i * 0.15))

  let stage: string | undefined, scene = '', lit: Lamps = { blue: false, yellow: false }
  let bed = score('', '', {}, lit), voices = choir([], born, 1)

  const hall: Hall = {
    fade(open, seconds, at = context.currentTime) { glide(master.gain, open ? LEVEL.all : 0, at, seconds) },
    play(act, beat, numbers, at = context.currentTime) {
      const enters = act !== stage, moves = enters || beat !== scene, before = lit
      lit = lamps(act, beat, wanted)
      const next = score(act, beat, numbers, lit), pitches = (notes: Note[]) => notes.map(note => note.pitch).join()
      const errors = (notes: Note[]) => Math.max(0, ...notes.map(note => Math.abs(note.off)))

      // The lamps of the opening go on and off with the text, and those of the lessons go from one to the next. Far away.
      if (moves && act === 'apron' && !enters) contactors(LAMPS.filter(lamp => lit[lamp] !== before[lamp]), lit, 0.12, 1.4, at)
      if (moves && next.switched) contactors(LAMPS, lit, 0.1, 1.4, at)

      // An act has voices of its own. They also start anew to meet, and to start from no error once more.
      const again = next.rejoins && errors(bed.notes) > 0.3 && errors(next.notes) < 0.1
      if (enters || pitches(next.notes) !== pitches(bed.notes) || moves && next.meets || again) {
        voices.end(at, enters ? 0.35 : 0.12)
        voices = choir(next.notes, enters ? at + 0.15 : at, enters ? 0.7 : 0.15, next.meets)
      } else {
        voices.move(next.notes, at, moves ? 0.3 : 0.05)
        if (moves) voices.wake(at)
      }
      stage = act
      scene = beat
      bed = next

      for (const lamp of LAMPS) {
        // The lamps are the subject of the opening. Later they only stand there.
        const level = !act || !lit[lamp] ? 0 : act === 'apron' ? LEVEL.hum : LEVEL.hum * 0.45
        // Between two acts the lights go down, and the hum goes with them.
        if (enters) glide(hums[lamp].gain, 0, at, 0.12)
        glide(hums[lamp].gain, level, enters ? at + 0.4 : at, enters ? 0.45 : 0.12)
      }
      glide(room.gain, act ? LEVEL.room : LEVEL.room * 0.6, at, 0.8)
      glide(haze.gain, LEVEL.haze * next.haze, at, 0.5)
      glide(band.frequency, next.band, at, 0.5)
      for (const lid of lids) glide(lid.frequency, next.open, at, 0.9)
      if (act !== 'ramp') hall.drive(0, at)
    },
    wake(at = context.currentTime) { voices.wake(at) },
    lamp(lamp, on, at = context.currentTime) {
      wanted[lamp] = on
      contactors([lamp], wanted, 1, 0.5, at)
      // The light comes as the contact closes.
      if (stage === 'apron') hall.play(stage, scene, {}, at + 0.045)
    },
    greet(at = context.currentTime) { contactors(LAMPS.filter(lamp => lit[lamp]), lit, 0.5, 0.5, at) },
    drive(speed, at = context.currentTime) {
      const { hz, open, level } = whine(speed), seconds = speed ? 0.13 : 0.5
      glide(motor.frequency, hz, at, seconds)
      glide(cover.frequency, open, at, seconds)
      glide(shaft.gain, LEVEL.motor * level, at, speed ? 0.13 : 0.3)
    },
    tick(at = context.currentTime) { hit('tick', 1, 0, 0, at) },
    notch(place, at = context.currentTime) { hit('notch', 1, place - 0.5, 0, at) }
  }
  return hall
}

// ----- The page -----

const text = (selector: string) => () => number(document.querySelector(selector)?.textContent)
const chosen = (sensor: string) => () => Number(document.querySelector(`[data-spot=${sensor}][aria-pressed=true]`) !== null)
/** Where each act shows the numbers that its voices sing. Anything that is missing is silent. */
const READINGS: Record<string, Record<string, () => number>> = {
  sensor: { fx: text('#m-fx'), fy: text('#m-fy'), fz: text('#m-fz'), wx: text('#m-wx'), wy: text('#m-wy'), wz: text('#m-wz') },
  silicon: { shift: () => text('#silicon-share')() / 100 },
  signal: { scatter: text('#signal-scatter'), mean: text('#signal-mean') },
  ramp: { truth: text('#ramp-now [data-now=truth]'), imu: text('#ramp-now [data-now=imu]'), wheel: text('#ramp-now [data-now=wheel]') },
  strip: { error: text('#rig-x') },
  cloud: { sigma: text('#cloud-sigma'), shift: text('#cloud-shift') },
  map: { imu: chosen('imu'), wheel: chosen('wheel-speed-sensor'), load: chosen('load-cell'), travel: chosen('suspension-potentiometers') }
}

let session: AbortController | undefined
let sound: { context: AudioContext; hall: Hall } | undefined
const timers = { look: 0, settle: 0, coast: 0, sleep: 0, leave: 0 }

/** Switches sound on. Nothing is created before the browser has seen a press or a key stroke. */
export function start(): void {
  if (session) return
  session = new AbortController()
  const { signal } = session, watch = { signal, capture: true, passive: true }, root = document.documentElement
  const later = (name: keyof typeof timers, wait: number, what: () => void) => { clearTimeout(timers[name]); timers[name] = window.setTimeout(what, wait) }

  let act = '', beat = '', heard = ''
  /** Plays what is on stage now, if anything has changed. */
  const look = () => {
    if (!sound || document.hidden) return
    const numbers: Numbers = {}
    for (const [name, read] of Object.entries(READINGS[act] ?? {})) numbers[name] = read()
    const now = JSON.stringify([act, beat, numbers])
    if (now !== heard) sound.hall.play(act, beat, numbers)
    heard = now
  }
  const arrive = () => {
    act = root.dataset.act ?? ''
    beat = root.dataset.beat ?? ''
    look()
  }

  const wake = (greet: boolean) => {
    if (document.hidden || navigator.userActivation?.hasBeenActive === false) return
    if (sound) {
      // A phone call or another app can stop the audio device. The next press starts it again.
      if (sound.context.state !== 'running') sound.context.resume().catch(() => {})
      return sound.hall.wake()
    }
    const on = (lamp: Lamp) => !document.querySelector(`[data-lamp=${lamp}][aria-pressed=false]`)
    try {
      // The 3D picture may keep the machine busy. A slightly longer buffer keeps the sound whole.
      const context = new AudioContext({ latencyHint: 'balanced' }), hall = createHall(context, context.destination, { blue: on('blue'), yellow: on('yellow') })
      sound = { context, hall }
      arrive()
      hall.fade(true, greet ? 0.03 : 0.7)
      if (greet) hall.greet(context.currentTime + 0.06)
      // Twenty times a second is as fast as a pitch can be followed.
      if (root.dataset.kind === 'home') timers.look = window.setInterval(look, 50)
    } catch {
      // No audio device. The page stays silent.
      stop()
    }
  }
  // The press on the switch is still fresh, and the lamps answer it. After a link within the site some browsers count the
  // press on the page before. Then the hall is simply there again. In the others it waits for the next press.
  const pressed = navigator.userActivation
  if (pressed?.hasBeenActive) wake(pressed.isActive)
  for (const type of ['pointerdown', 'pointerup', 'keydown', 'click']) addEventListener(type, () => wake(false), watch)

  document.addEventListener('fusion:lamp', event => {
    const { lamp, on } = (event as CustomEvent<{ lamp: Lamp; on: boolean }>).detail
    sound?.hall.lamp(lamp, on)
  }, { signal })
  // A quick scroll passes many beats. Only the one where it ends is heard.
  document.addEventListener('fusion:act', () => later('settle', 120, arrive), { signal })

  let y = 0, last = 0
  addEventListener('scroll', () => {
    if (!sound || root.dataset.act !== 'ramp') return
    const now = performance.now(), seconds = (now - last) / 1000
    // The first step after a rest says nothing about the speed.
    if (seconds < 0.2) sound.hall.drive(Math.abs(scrollY - y) / innerHeight / Math.max(0.008, seconds))
    y = scrollY
    last = now
    later('coast', 120, () => sound?.hall.drive(0))
  }, { signal, passive: true })

  document.addEventListener('click', event => {
    const press = (event.target as Element | null)?.closest?.('button, summary, a.button, select, [role="button"], input[type=checkbox], input[type=radio]')
    // A lamp has its contactor, and the sound switch is heard anyway.
    if (press && !press.matches(':disabled, [data-lamp], #sound')) sound?.hall.tick()
  }, watch)

  const marks = new WeakMap<Element, number>()
  let quiet = 0
  document.addEventListener('input', event => {
    const fader = event.target
    if (!(fader instanceof HTMLInputElement) || fader.type !== 'range') return
    sound?.hall.wake()
    const low = Number(fader.min || 0), high = Number(fader.max || 100), place = (fader.valueAsNumber - low) / (high - low || 1)
    // The faders of the desk have printed marks. The others get ten.
    const parts = Number(fader.parentElement?.querySelector<HTMLElement>('i[style]')?.style.getPropertyValue('--parts')) || 10
    const now = mark(place, parts), before = marks.get(fader) ?? now
    marks.set(fader, now)
    if (now === before || event.timeStamp - quiet < 30) return
    quiet = event.timeStamp
    sound?.hall.notch(place)
  }, watch)

  // A link to another page takes the hall down with the lights, so that no sound is cut off. A download comes back.
  document.addEventListener('click', event => {
    const link = (event.target as Element | null)?.closest?.('a[href]')
    if (!link || link.hasAttribute('target') || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return
    // A place on this page is not a new page. Links in a drawing have no address of their own, so it comes from the attribute.
    const [to, here] = [new URL(link.getAttribute('href')!, document.baseURI).href, location.href].map(address => address.split('#')[0])
    if (to === here) return
    sound?.hall.fade(false, 0.04)
    later('leave', 2500, () => sound?.hall.fade(!document.hidden, 0.5))
  }, { signal })

  /** A page that nobody sees makes no sound, and its audio device sleeps. */
  const rest = (event: Event) => {
    clearTimeout(timers.sleep)
    clearTimeout(timers.leave)
    if (!sound) return
    const { context, hall } = sound, left = event.type === 'pagehide', open = !left && !document.hidden
    const sleep = () => { context.suspend().catch(() => {}) }
    // A page that is left can be frozen at once, and then no timer runs any more. So there the level drops without a fade.
    // It comes back a moment after it went, or the drop itself would be cancelled.
    hall.fade(open, left ? 0 : open ? 0.3 : 0.03, context.currentTime + (open ? 0.02 : 0))
    if (open) context.resume().catch(() => {})
    else if (left) sleep()
    else later('sleep', 250, sleep)
  }
  document.addEventListener('visibilitychange', rest, { signal })
  for (const type of ['pagehide', 'pageshow']) addEventListener(type, rest, { signal })
}

/** Switches sound off: a short fade, then the audio device is given back. */
export function stop(): void {
  session?.abort()
  session = undefined
  clearInterval(timers.look)
  for (const timer of Object.values(timers)) clearTimeout(timer)
  if (!sound) return
  const { context, hall } = sound
  sound = undefined
  hall.fade(false, 0.03)
  setTimeout(() => { context.close().catch(() => {}) }, 350)
}
