// Lesson figures, drawn at build time from the same numbers the lessons use.
// A lesson selects one with `figure: name` in its front matter. Each figure has
// a full version for the opening stage and a small one without words.
//
// A figure answers the question that opens its lesson. What the IMU says is an area of blue light, what the
// wheel says is an area of yellow light, and where the two meet the light is white.
// The estimate is the red line and the truth is the white one.

// @ts-ignore The model is plain JavaScript owned by the Day 01 lesson.
import { presets, simulate } from '../../content/day-01/media/model.js'
import { positionError } from '../sim/drift.ts'

export interface Figure {
  /** Inline SVG for the lesson opening. */
  full: string
  /** Inline SVG without words, for small previews. */
  mini: string
  /** Caption shown under the full figure. May contain inline HTML. */
  caption: string
}

type Point = [x: number, y: number]
interface Place { dx?: number; dy?: number; anchor?: 'middle' | 'end' }

const n = (value: number) => Number(value.toFixed(1))
const linear = (d0: number, d1: number, r0: number, r1: number) => (value: number) => r0 + (value - d0) / (d1 - d0) * (r1 - r0)
const key = (name: string, label: string) => `<span class="key ${name}"><i></i>${label}</span>`
const keys = (...items: string[]) => `<span class="keys">${items.join('')}</span>`

/* The plot is a square of 1000 units, pulled to the size of its box. Its lines keep their width. The words stand
   outside the square, at a percentage of the box, and so keep their size on every screen. */
const SIDE = 1000
const list = (points: Point[]) => points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')
const area = (name: string, points: Point[]) =>
  `<polygon class="${name}" points="${n(points[0]![0])},${SIDE} ${list(points)} ${n(points[points.length - 1]![0])},${SIDE}"/>`
/** The light of both lamps. The third area is what they share. */
const lamps = (imu: Point[], wheel: Point[]) =>
  area('imu', imu) + area('wheel', wheel) + area('both', imu.map(([x, y], i): Point => [x, Math.max(y, wheel[i]![1])]))
/** A line and the dark rim under it, which keeps it clear of the light behind. */
const trace = (name: string, points: Point[]) => ['rim ' + name, name].map(names => `<polyline class="${names}" points="${list(points)}"/>`).join('')
/** A line without length and with round ends is a disc, and it stays round when the square is pulled. */
const disc = (name: string, [x, y]: Point) => `<path class="disc ${name}" d="M${n(x)} ${n(y)}h0"/>`
const word = (name: string, [x, y]: Point, text: string, { dx, dy, anchor }: Place = {}) =>
  `<text class="${name}" x="${n(x / SIDE * 100)}%" y="${n(y / SIDE * 100)}%"${dx ? ` dx="${dx}"` : ''}${dy ? ` dy="${dy}"` : ''}${anchor ? ` text-anchor="${anchor}"` : ''}>${text}</text>`
const words = (items: string[], name = '') => `<g class="words${name && ' ' + name}">${items.join('')}</g>`
const unit = (name: string) => `<tspan class="unit" dx="0.2em">${name}</tspan>`

function build(name: string, label: string, caption: string, shapes: string[], groups: string[]): Figure {
  const plot = `<svg viewBox="0 0 ${SIDE} ${SIDE}" preserveAspectRatio="none">${shapes.join('')}</svg>`
  const about = `role="img" aria-label="${label}"`
  return {
    full: `<svg class="fig ${name}" ${about}>${plot}${groups.join('')}</svg>`,
    mini: `<svg class="fig ${name}" viewBox="0 0 360 168" ${about}>${plot.replace('class="v"', 'class="v" pathLength="1"')}</svg>`,
    caption
  }
}

interface Sample { t: number; truth: number; wheel: number; imu: number; v: number }

/** Day 01. The lesson's own synthetic run with combined sensor errors, and its values ten seconds in, with the wheel locked. */
function traces(): Figure {
  const run = simulate(presets[5].slice(1) as [number, number, number, number, number, number, number]).samples as Sample[]
  const x = linear(0, 12, 0, SIDE), y = linear(0, 34, SIDE, 0)
  const points = (name: keyof Sample) => run.filter((_, i) => i % 2 === 0).map((s): Point => [x(s.t), y(s[name])])
  // Light has no use for every spike of the noise, so its edge follows the mean of each tenth of a second.
  const light = (name: 'wheel' | 'imu') => run.filter((_, i) => i % 5 === 0).map((s, i): Point => {
    const near = run.slice(Math.max(0, i * 5 - 2), i * 5 + 3)
    return [x(s.t), y(Math.max(0, near.reduce((sum, each) => sum + each[name], 0) / near.length))]
  })
  const peak = run.reduce((a, b) => b.wheel > a.wheel ? b : a)
  const locked = run.find(s => s.t >= 9.999)!
  const time = `is the true velocity at ${locked.t.toFixed(0)} s.`
  const value = (name: 'wheel' | 'imu' | 'v') => `<tspan class="${name}">${locked[name].toFixed(1)}</tspan>`
  /** The answer and the sentence that it opens. The sentence stands below the number or, in a low window, beside it. */
  const answer = (name: string, left: number, lines: string[], beside = false) => {
    const last = beside ? -22 : -38, top = last - 24 * (lines.length - 1)
    return words([
      word('value truth', [left, 0], locked.truth.toFixed(1) + unit('m/s'), beside ? { dy: last, anchor: 'end' } : { dy: top - 34 }),
      ...lines.map((text, i) => word('note', [left, 0], text, { dx: beside ? 15 : 3, dy: top + 24 * i }))
    ], name)
  }
  return build('traces',
    'Velocity against time for a synthetic run. During wheelspin the wheel speed rises far above the true velocity. During lockup it falls almost to zero while the car still moves. The integrated IMU reading drifts slowly upward. The fused estimate follows the wheel into both errors, because its gain does not react to them.',
    `Synthetic run from this lesson’s velocity playground, with every error switched on.${keys(key('truth', 'True velocity'), key('wheel', 'Wheel speed'), key('imu', 'IMU integral'), key('v', 'Fused estimate'))}`,
    [
      lamps(light('imu'), light('wheel')),
      ...[10, 20, 30].map(v => `<path class="rule" d="M0 ${n(y(v))}H${SIDE}"/>`),
      trace('truth', points('truth')), trace('v', points('v')),
      `<path class="lead" d="M${n(x(locked.t))} ${n(y(locked.truth))}V-26"/>`, disc('truth', [x(locked.t), y(locked.truth)])
    ],
    [
      words([
        ...[10, 20, 30].map(v => word('tick', [0, y(v)], v === 30 ? '30 m/s' : `${v}<tspan class="roomy"> m/s</tspan>`, { dy: -8 })),
        ...[2, 4, 6, 8, 10, 12].map(t => word(t % 4 ? 'tick roomy' : 'tick', [x(t), SIDE], `${t} s`, { dy: 30, anchor: t === 12 ? 'end' : 'middle' })),
        ...['on-wide', 'narrow'].map(name => word('label wheel ' + name, [x(peak.t), 0], 'Wheelspin', { dy: -10, anchor: 'middle' })),
        word('label wheel on-middle', [x(peak.t), 0], 'Wheelspin', { dx: -22, dy: 6, anchor: 'end' }),
        word('label cut-out roomy', [x(10.57), y(4.1)], 'Lockup', { anchor: 'middle' }),
        word('label imu narrow', [x(locked.t), 0], 'Lockup', { dx: -12, dy: -10, anchor: 'end' }),
        word('agree', [x(4.05), SIDE], 'Both agree', { dy: -22 })
      ]),
      ...(['on-wide', 'narrow'] as const).map(name =>
        answer(name, name === 'narrow' ? 0 : 645, [time, `The wheel reads ${value('wheel')}, the IMU ${value('imu')}`, `and the estimate ${value('v')}.`])),
      answer('on-middle', 590, [time, `The wheel reads ${value('wheel')}, the IMU`, `${value('imu')} and the estimate ${value('v')}.`], true)
    ])
}

/** Day 02. The worked example: prediction, wheel reading and corrected estimate. */
function gaussians(): Figure {
  const low = 14.1, high = 17.2
  const imu = { mean: 15.4, variance: 0.10 }, wheel = { mean: 15.9, variance: 0.15 }, v = { mean: 15.6, variance: 0.06 }
  const density = (value: number, mean: number, variance: number) => Math.exp(-((value - mean) ** 2) / (2 * variance)) / Math.sqrt(2 * Math.PI * variance)
  const x = linear(low, high, 0, SIDE), y = linear(0, density(v.mean, v.mean, v.variance), SIDE, 0)
  const bell = ({ mean, variance }: typeof v) =>
    Array.from({ length: 125 }, (_, i): Point => { const value = low + (high - low) * i / 124; return [x(value), y(density(value, mean, variance))] })
  return build('gaussians',
    'Three bell curves on a velocity axis. The prediction is centred on 15.4 metres per second and the wheel reading on 15.9. The corrected estimate at 15.6 is narrower than both.',
    `With the values of the worked example in this lesson, the estimate sits 40% of the way from the prediction to the wheel reading and is narrower than either.${keys(key('imu', 'Prediction'), key('wheel', 'Wheel reading'), key('v', 'Estimate'))}`,
    [lamps(bell(imu), bell(wheel)), trace('v', bell(v))],
    [words([
      word('value outcome v', [x(v.mean), SIDE], v.mean.toFixed(1), { dx: 4, dy: -22, anchor: 'middle' }),
      word('label v', [x(v.mean + 0.135), y(0.86 * density(v.mean, v.mean, v.variance))], 'Estimate', { dx: 22 }),
      word('value imu', [x(imu.mean), SIDE], imu.mean.toFixed(1) + unit('m/s'), { dx: -14, dy: 50, anchor: 'end' }),
      word('label imu', [x(imu.mean), SIDE], 'Prediction', { dx: -14, dy: 78, anchor: 'end' }),
      word('value wheel', [x(wheel.mean), SIDE], wheel.mean.toFixed(1) + unit('m/s'), { dx: 4, dy: 50 }),
      word('label wheel', [x(wheel.mean), SIDE], 'Wheel reading', { dx: 4, dy: 78 })
    ])])
}

/** Day 03. Displacement error of a stationary sensor with a constant 0.01 m/s² bias. */
function drift(): Figure {
  const bias = 0.01, end = 300
  const x = linear(0, end, 0, SIDE), y = linear(0, positionError(bias, end), SIDE, 0)
  const at = (t: number): Point => [x(t), y(positionError(bias, t))]
  const curve = Array.from({ length: 61 }, (_, i) => at(i * 5))
  const marks = [60, 120, 180, 240]
  return build('drift',
    'Displacement error against time for a stationary sensor with a constant acceleration bias. The curve rises with time squared and reaches 450 metres after 300 seconds, while the true position stays at zero.',
    `Hypothetical constant bias of 0.01 m/s² on a sensor that never moves.${keys(key('v', 'Displacement error'), key('truth', 'True position'))}`,
    [
      area('imu', curve), `<path class="truth" d="M0 ${SIDE}H${SIDE}"/>`, trace('v', curve),
      ...[...marks, end].map(t => disc('v', at(t)))
    ],
    [words([
      word('label truth', [0, SIDE], 'True position', { dy: 30 }),
      ...[...marks, end].map(t => word(t === 60 ? 'tick on-wide' : t % 180 && t !== end ? 'tick roomy' : 'tick', [x(t), SIDE], `${t} s`, { dy: 30, anchor: t === end ? 'end' : 'middle' })),
      ...marks.map(t => word('label v', at(t), `${positionError(bias, t)} m`, { dx: -14, dy: -16, anchor: 'end' })),
      word('value outcome cut-out', [SIDE, SIDE], positionError(bias, end) + unit('m'), { dx: -20, dy: -24, anchor: 'end' })
    ])])
}

const registry: Record<string, () => Figure> = { traces, gaussians, drift }
const cache = new Map<string, Figure>()

/** The figure a lesson asked for, or undefined when it has none. */
export function figure(name: string): Figure | undefined {
  if (!registry[name]) return undefined
  if (!cache.has(name)) cache.set(name, registry[name]())
  return cache.get(name)
}
