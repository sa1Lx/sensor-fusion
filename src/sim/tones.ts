// The numbers behind the optional sound of the site. There is no audio code in
// here, so all of it can be checked without a browser. src/scripts/sound.ts
// plays what this file works out.
//
// The hall has one rule, and it is the subject of the site. A reading that is
// right sings at its own pitch. An error pulls it away from there. Two tones that
// are nearly the same beat against each other, once a second for each hertz
// between them. So even a small error can be heard, but only against a second
// source. Alone, every one of them sounds right.
//
// The levels, the pitches and the scale of the errors are chosen for the ear.
// They are not measurements.

export type Lamp = 'blue' | 'yellow'
export type Lamps = Record<Lamp, boolean>

/** Mains frequency behind the hum of the lamps, Hz. All pitches are multiples of it, so the whole hall is in tune. */
export const MAINS = 50
/** The pitch on which blue and yellow agree, Hz. */
export const PITCH = 4 * MAINS

/**
 * Strength of the harmonics of each voice, the first one first. Blue has the odd ones and yellow the even ones, so each
 * has what the other lacks, and white is both together. The first two are shared. Those are the ones that beat.
 */
export const WAVES = {
  blue: [1, 0.2, 0.36, 0, 0.17, 0, 0.07, 0, 0.03],
  yellow: [1, 0.44, 0, 0.2, 0, 0.09, 0, 0.04],
  white: [1, 0.44, 0.36, 0.2, 0.17, 0.09, 0.07, 0.04, 0.03],
  /** Silicon rings almost without harmonics. */
  glass: [1, 0, 0.1, 0, 0.04]
}
/** Harmonics of the mains in the hum of each lamp. Those of the two voices are left out, or a voice would beat with the hum. */
export const HUM = {
  blue: [0.15, 0.62, 0.14, 0, 0, 0.24, 0, 0, 0, 0.05, 0, 0, 0, 0.05],
  yellow: [0.2, 0.7, 0.1, 0, 0, 0.16, 0, 0, 0, 0.1, 0, 0, 0, 0.02]
}
/** Harmonics of the electrical frequency of a motor. With three phases the sixth and its multiples are the strong ones. */
export const MOTOR = [0.3, 0.12, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0.42, 0, 0, 0, 0, 0, 0.14, 0, 0, 0, 0, 0, 0.06]

/** One voice of the hall. */
export interface Note {
  wave: keyof typeof WAVES
  /** Pitch of a reading without error, Hz. */
  pitch: number
  /** What the error adds to the pitch, Hz. */
  off: number
  /** 1 is a voice that sings alone under its lamp. */
  level: number
  /** -1 is the left ear, 1 the right. */
  place: number
  /** 0 is on stage. Towards 1 the voice is out in the dark, and more of it comes back from the walls. */
  far: number
}

/** What is heard under one screen of text. */
export interface Bed {
  notes: Note[]
  /** Level of the noise from 0 to 1, and the middle of its band in Hz. */
  haze: number
  band: number
  /** Little above this gets out, Hz. A closed box sounds dull. */
  open: number
  /** The blue voice starts apart and closes in. */
  meets: boolean
  /** Errors here can start again from nothing. Then the voices start again in step. */
  rejoins: boolean
  /** The contactors of both lamps are heard from far away. */
  switched: boolean
}

/** Numbers read from the page, by name. */
export type Numbers = Record<string, number>

/** The voices meet: Hz between them at first, time constant of the approach in s, and beats until they are one. */
export const MEETING = { apart: 3.4, seconds: 1.35, beats: 8 }

/**
 * Seconds for which the voices hold their distance before they close in. An e-curve that starts at `apart` has
 * apart * seconds beats in it, and the others come before. Their sum has to be a whole number. Then the last beat ends
 * where both voices swing the same way. With half a beat more they would cancel, and the clear tone would be silence.
 */
export const hold = ({ apart, seconds, beats } = MEETING) => beats / apart - seconds

/** What an error does to a pitch, in Hz for one m, one m/s, one m/s² and one gap between two fingers. A metre is the same in every act. */
const PULL = { metre: 0.02, speed: 1.5, offset: 14, gap: 22 }
/** Specific force on a sensor at rest, m/s². */
const GRAVITY = 9.81
/** The three axes of the sensor, x, y and z. Together they are a major chord on the pitch of the blue voice. */
const AXES = [{ pitch: 6 * MAINS, place: -0.35 }, { pitch: 5 * MAINS, place: 0.35 }, { pitch: PITCH, place: 0 }]
/** Seven places in a normal distribution with mean 0 and variance 1. They stand for all the sensors on the bench. */
export const CROWD = [-1.607, -0.869, -0.402, 0, 0.402, 0.869, 1.607]
/** The lessons climb through the same chord and start again an octave higher than they began, as multiples of the mains. */
const STEPS = [4, 5, 6, 8]

const share = (value: number, whole: number) => Math.min(1, Math.abs(value) / whole)
const sing = (wave: Note['wave'], level: number, off = 0, more: Partial<Note> = {}): Note =>
  ({ wave, level, off, pitch: PITCH, place: wave === 'blue' ? -0.55 : wave === 'yellow' ? 0.55 : 0, far: 0, ...more })

const ACTS: Record<string, (n: (name: string) => number, beat: string, lit: Lamps) => Partial<Bed>> = {
  // One lamp alone sounds right. Both together beat, until they agree.
  apron: (_, beat, lit) => {
    const level = beat === 'top' ? 0.4 : 1, meets = beat === 'both-lights'
    return { meets, notes: [sing('blue', lit.blue ? level : 0, meets ? 0 : beat === 'top' ? 2 : MEETING.apart), sing('yellow', lit.yellow ? level : 0)] }
  },
  // Six numbers. A sensor at rest still sings one tone, because it feels the bench push up. Turning it spreads that tone
  // over the three axes, and the turning itself is heard an octave higher. The closed box keeps the high part inside.
  sensor: (n, beat) => ({
    open: beat === 'inside' ? 6000 : 700,
    notes: [
      ...['fx', 'fy', 'fz'].map((name, i) => sing('blue', 0.8 * Math.abs(n(name)) / GRAVITY, 0, AXES[i])),
      ...['wx', 'wy', 'wz'].map((name, i) => sing('glass', 0.3 * (1 - Math.exp(-Math.abs(n(name)) / 2)), 0, { ...AXES[i], pitch: 2 * AXES[i].pitch }))
    ]
  }),
  // The mass hangs between two fixed fingers. When it moves, one gap closes and the other opens, and their tones part.
  silicon: n => ({
    notes: [-1, 1].map(side => sing('glass', 0.1 + 0.35 * share(n('shift'), 0.4), side * n('shift') * PULL.gap, { pitch: 2 * PITCH, place: side * 0.5 }))
  }),
  // Averaging takes the scatter away. The offset stays, as a slow beat against the truth.
  signal: n => ({
    haze: share(n('scatter'), 0.06), band: 250 + 900 * share(n('scatter'), 0.06),
    notes: [sing('white', 0.35, 0, { place: 0.2 }), sing('blue', 0.45, n('mean') * PULL.offset, { place: -0.4 })]
  }),
  // Both sources drive along. The pitch of the IMU climbs away from the truth, that of the wheel jumps about it.
  ramp: n => ({
    rejoins: true,
    notes: [sing('blue', 0.45, (n('imu') - n('truth')) * PULL.speed), sing('yellow', 0.45, (n('wheel') - n('truth')) * PULL.speed)]
  }),
  // The car stands still and its wheels know it. The IMU walks off into the dark and takes its voice along.
  strip: n => ({
    rejoins: true,
    notes: [sing('blue', 0.8, n('error') * PULL.metre, { far: Math.abs(n('error')) / (Math.abs(n('error')) + 150) }), sing('yellow', 0.6)]
  }),
  // Many sensors around one truth. Noise spreads the tone into a cloud. A bias carries the whole cloud away.
  cloud: n => {
    const wide = share(n('sigma'), 25)
    return {
      rejoins: true,
      // Spread out, the voices no longer add up as well, so each of them has to be a little louder.
      notes: [sing('white', 0.35), ...CROWD.map(z => sing('blue', 0.14 + 0.09 * wide, (z * n('sigma') + n('shift')) * PULL.metre, { place: z * wide * 0.55 }))]
    }
  },
  // Each lesson is a step up. The lamps leave one number and come on at the next.
  paddock: (_, beat) => {
    const day = Number(/\d+$/.exec(beat)?.[0] ?? 0), pitch = MAINS * STEPS[Math.max(0, day - 1) % STEPS.length]
    return { switched: day > 0, notes: [sing('blue', day ? 0.6 : 0.3, 0, { pitch }), sing('yellow', day ? 0.6 : 0.3, 0, { pitch })] }
  },
  // Each planned sensor has a voice of its own, and the one that is chosen sings. The page ends on an empty screen with
  // both lamps on the car, and there the two voices are one.
  map: (n, beat) => beat
    ? { notes: [sing('blue', 0.7 * n('imu')), sing('yellow', 0.7 * n('wheel')), sing('white', 0.7 * n('load'), 0, { pitch: 2 * MAINS }), sing('white', 0.8 * n('travel'), 0, { pitch: 3 * MAINS })] }
    : { switched: true, notes: [sing('blue', 0.8), sing('yellow', 0.8)] }
}

/** Which lamps are on. In the opening the switches decide at first, and then the story. */
export const lamps = (act: string, beat: string, wanted: Lamps): Lamps =>
  act !== 'apron' ? { blue: true, yellow: true } : beat === 'top' ? { ...wanted } : { blue: beat !== 'second-light', yellow: beat !== 'lights' }

/** No voice gets louder than this, whatever the page says. The numbers of the sensor can come from a phone that somebody shakes. */
const LOUDEST = 1.2

/** What an act sounds like with the numbers it shows. A number that is missing counts as zero. Without an act there are no voices. */
export function score(act: string, beat: string, numbers: Numbers, lit: Lamps): Bed {
  const own: Partial<Bed> = ACTS[act]?.(name => numbers[name] || 0, beat, lit) ?? {}
  return {
    haze: 0, band: 900, open: 6000, meets: false, rejoins: false, switched: false, ...own,
    notes: (own.notes ?? []).map(note => ({ ...note, level: Math.min(LOUDEST, Math.max(0, note.level)) }))
  }
}

/** The motor of the ramp. Speed in window heights per second. It gets higher, brighter and louder with speed, but never runs away. */
export function whine(speed: number) {
  const part = 1 - Math.exp(-Math.abs(speed) / 1.5)
  return { hz: 36 + 130 * part, open: 300 + 2400 * part, level: part ** 0.7 }
}

/** The last mark a fader has passed. Its place goes from 0 to 1, and the marks divide the way into equal parts. The left end is a mark too. */
export const mark = (place: number, parts: number) => place <= 0 ? -1 : Math.floor(place * parts + 1e-6)

/** The number at the start of a text on the page, with a true minus sign and commas between thousands. */
export const number = (text: string | null | undefined) => parseFloat((text ?? '').replace('\u2212', '-').replaceAll(',', '')) || 0

// ----- Knocks -----

/** When something lands, in s, and how hard. */
type Push = [at: number, force: number]
/** A way to ring: pitch in Hz, time to ring down in s, strength. */
type Mode = [hz: number, seconds: number, strength: number]
export interface Knock { seconds: number; /** Length of one push, s. */ width: number; pushes: Push[]; modes: Mode[] }

/** The steel cabinet around the contactor of a lamp. */
const CABINET: Mode[] = [
  [74, 0.1, 0.9], [118, 0.085, 0.9], [187, 0.075, 0.8], [264, 0.07, 0.7], [402, 0.05, 0.65],
  [611, 0.036, 0.6], [930, 0.024, 0.5], [1420, 0.015, 0.4], [2250, 0.009, 0.3], [3400, 0.005, 0.18]
]
export const KNOCKS = {
  // A contactor closes with a slam and bounces.
  close: { seconds: 0.6, width: 0.001, pushes: [[0, 0.2], [0.042, 1], [0.056, 0.4], [0.066, 0.18]], modes: CABINET },
  // It opens lightly. Without the slam the box answers higher and shorter.
  open: {
    seconds: 0.45, width: 0.0009, pushes: [[0, 0.7], [0.019, 0.5], [0.031, 0.2]],
    modes: CABINET.map(([hz, ring, strength], i): Mode => [hz * 1.12, ring * 0.8, strength * (0.35 + i * 0.12)])
  },
  // The cap of a button, and the notch of a fader.
  tick: { seconds: 0.03, width: 0.0004, pushes: [[0, 1]], modes: [[1650, 0.0024, 1], [2700, 0.0016, 0.7], [4300, 0.0008, 0.35]] },
  notch: { seconds: 0.04, width: 0.0009, pushes: [[0, 1]], modes: [[760, 0.004, 1], [1280, 0.0025, 0.55]] }
} satisfies Record<string, Knock>

/** Random numbers from -1 to 1. Always the same ones, so the hall is the same on every visit. The seed is any whole number but 0. */
export function dice(seed = 7919) {
  // Shifts of whole numbers are quick, and the hall needs half a million of these while the reader waits.
  return () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return seed / 2147483648
  }
}

/** The air of the hall, and the noise of a sensor. */
export function noise(seconds: number, rate: number, seed: number) {
  const data = new Float32Array(Math.round(seconds * rate)), roll = dice(seed)
  for (let i = 0; i < data.length; i++) data[i] = roll()
  return data
}

/** Something hard is hit. Short pushes set a few modes ringing. The loudest point of the result is 1. */
export function knock({ seconds, width, pushes, modes }: Knock, rate: number) {
  const data = new Float32Array(Math.ceil(seconds * rate)), force = new Float32Array(data.length), roll = dice()
  const long = Math.max(3, Math.round(width * rate))
  for (const [at, hard] of pushes) {
    // A smooth push with some grit, because metal scrapes as it lands.
    for (let i = 0; i < long; i++) force[Math.round(at * rate) + i] += hard * (1 - Math.cos(2 * Math.PI * (i + 0.5) / long)) * (1 + 0.6 * roll())
  }
  for (const [hz, ring, strength] of modes) {
    // A resonator: each value follows from the push and from the two values before it.
    const turn = 2 * Math.PI * hz / rate, keep = Math.exp(-1 / (ring * rate))
    const push = strength * Math.sin(turn), back = 2 * keep * Math.cos(turn), loss = keep * keep
    let one = 0, two = 0
    for (let i = 0; i < data.length; i++) {
      const next = push * force[i] + back * one - loss * two
      two = one
      one = next
      data[i] += next
    }
  }
  let top = 0
  for (let i = 0; i < data.length; i++) top = Math.max(top, Math.abs(data[i]))
  // The last part fades, so that the end of the recording is not a step.
  for (let i = 0; i < data.length; i++) data[i] *= Math.min(1, (data.length - 1 - i) / (0.02 * data.length)) / top
  return data
}

/**
 * The seats of the two ears. A hall answers each pitch differently, and from most seats one of the voices is loud on one
 * side and gone on the other. From these two, all of them arrive about equally loud.
 */
const SEATS = [94228181, 74058488]

/** The answer of the hall at one ear: a few echoes from the walls, then noise that dies away, the high part first. Its energy is 1. */
export function echo(seconds: number, rate: number, ear: 0 | 1) {
  const data = new Float32Array(Math.ceil(seconds * rate)), roll = dice(SEATS[ear])
  const turn = 2 * Math.PI / rate, fall = Math.exp(-1 / (0.36 * rate)), dull = Math.exp(-1 / (0.22 * rate))
  let low = 0, slow = 0, loud = 1, bright = 1, energy = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate
    // Two simple filters: the upper one closes as time goes on, the lower one keeps the boom out.
    low += (roll() - low) * Math.min(0.9, turn * (600 + 4200 * bright))
    slow += (low - slow) * turn * 90
    data[i] = (low - slow) * loud * Math.min(1, t / 0.03, (seconds - t) / 0.1)
    loud *= fall
    bright *= dull
  }
  for (const [at, force] of [[0.017, 0.5], [0.029, -0.42], [0.043, 0.3], [0.061, -0.24]]) data[Math.round((at + ear * 0.0037) * rate)] += force
  for (let i = 0; i < data.length; i++) energy += data[i] * data[i]
  const level = 1 / Math.sqrt(energy)
  for (let i = 0; i < data.length; i++) data[i] *= level
  return data
}
