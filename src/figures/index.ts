// Lesson figures, drawn at build time from the same numbers the lessons use.
// A lesson selects one with `figure: name` in its front matter. Each figure has
// a full version for the lesson opening and a compact one for the learning path.

// @ts-ignore The model is plain JavaScript owned by the Day 01 lesson.
import { presets, simulate } from '../../content/day-01/media/model.js'
import { positionError } from '../sim/drift.ts'

export interface Figure {
  /** Inline SVG for the lesson opening. */
  full: string
  /** Inline SVG without labels for the learning path. */
  mini: string
  /** Caption shown under the full figure. May contain inline HTML. */
  caption: string
}

const n = (value: number) => Number(value.toFixed(1))
const linear = (d0: number, d1: number, r0: number, r1: number) => (value: number) => r0 + (value - d0) / (d1 - d0) * (r1 - r0)
const key = (name: string, label: string) => `<span class="key ${name}"><i></i>${label}</span>`
const keys = (...items: string[]) => `<span class="keys">${items.join('')}</span>`

interface Frame { width: number; height: number; left: number; right: number; top: number; bottom: number }
const frames: Record<'full' | 'mini', Frame> = {
  full: { width: 720, height: 300, left: 46, right: 706, top: 18, bottom: 258 },
  mini: { width: 360, height: 168, left: 4, right: 356, top: 10, bottom: 158 }
}
const open = (f: Frame, label: string) =>
  `<svg class="fig" viewBox="0 0 ${f.width} ${f.height}" role="img" aria-label="${label}" preserveAspectRatio="xMidYMid meet">`

/** Day 01. The lesson's own synthetic run with combined sensor errors. */
function traces(): Figure {
  const run = simulate(presets[5].slice(1) as [number, number, number, number, number, number, number]).samples as Record<string, number>[]
  const low = -5, high = 45
  const draw = (size: 'full' | 'mini') => {
    const f = frames[size]
    const x = linear(0, 12, f.left, f.right), y = linear(low, high, f.bottom, f.top)
    const step = size === 'full' ? 2 : 4
    const line = (name: string) => `<polyline class="${name}"${name === 'v' && size === 'mini' ? ' pathLength="1"' : ''} points="${run.filter((_, i) => i % step === 0).map(s => `${n(x(s.t))},${n(y(s[name]))}`).join(' ')}"/>`
    const parts = [open(f, 'Velocity against time for a synthetic run. The wheel speed trace overshoots during wheelspin and collapses during lockup, the integrated IMU trace drifts upward, and the fused estimate stays closest to the true velocity.')]
    for (let v = 0; v <= 40; v += 10) {
      parts.push(`<path class="rule" d="M${f.left} ${n(y(v))}H${f.right}"/>`)
      if (size === 'full') parts.push(`<text x="${f.left - 8}" y="${n(y(v)) + 4}" text-anchor="end">${v}</text>`)
    }
    if (size === 'full') {
      for (let t = 0; t <= 12; t += 2) parts.push(`<text x="${n(x(t))}" y="${f.bottom + 22}" text-anchor="middle">${t}</text>`)
      parts.push(`<text x="${f.left - 8}" y="${f.top + 2}" text-anchor="end">m/s</text><text x="${f.right}" y="${f.bottom + 38}" text-anchor="end">Time (s)</text>`)
    }
    parts.push(line('wheel'), line('imu'), line('v'), line('truth'), '</svg>')
    return parts.join('')
  }
  return {
    full: draw('full'), mini: draw('mini'),
    caption: `Synthetic run from this lesson’s velocity playground, with every error switched on.${keys(key('truth', 'True velocity'), key('wheel', 'Wheel speed'), key('imu', 'IMU integral'), key('v', 'Fused estimate'))}`
  }
}

/** Day 02. The worked example: prediction, wheel reading and corrected estimate. */
function gaussians(): Figure {
  const curves = [
    { name: 'imu', mean: 15.4, variance: 0.10, label: 'Prediction' },
    { name: 'wheel', mean: 15.9, variance: 0.15, label: 'Wheel reading' },
    { name: 'v', mean: 15.6, variance: 0.06, label: 'Estimate' }
  ]
  const pdf = (v: number, mean: number, variance: number) => Math.exp(-((v - mean) ** 2) / (2 * variance)) / Math.sqrt(2 * Math.PI * variance)
  const draw = (size: 'full' | 'mini') => {
    const f = { ...frames[size] }
    if (size === 'full') f.bottom = 232
    const x = linear(14.3, 17, f.left, f.right), y = linear(0, 1.78, f.bottom, f.top)
    const parts = [open(f, 'Three bell curves on a velocity axis. The prediction is centred on 15.4 metres per second and the wheel reading on 15.9. The corrected estimate at 15.6 is narrower than both.')]
    parts.push(`<path class="rule strong" d="M${f.left} ${f.bottom}H${f.right}"/>`)
    for (const { name, mean, variance } of curves) {
      const points: string[] = []
      for (let v = 14.3; v <= 17.0001; v += 0.02) points.push(`${n(x(v))},${n(y(pdf(v, mean, variance)))}`)
      if (name === 'v') parts.push(`<polygon class="fill-v" points="${n(x(14.3))},${f.bottom} ${points.join(' ')} ${n(x(17))},${f.bottom}"/>`)
      parts.push(`<polyline class="${name}"${name === 'v' && size === 'mini' ? ' pathLength="1"' : ''} points="${points.join(' ')}"/>`)
      parts.push(`<path class="drop ${name}" d="M${n(x(mean))} ${f.bottom}V${n(y(pdf(mean, mean, variance)))}"/>`)
    }
    if (size === 'full') {
      for (let v = 14.5; v <= 17; v += 0.5) parts.push(`<path class="tick" d="M${n(x(v))} ${f.bottom}v5"/><text x="${n(x(v))}" y="${f.bottom + 20}" text-anchor="middle">${v.toFixed(1)}</text>`)
      parts.push(`<text x="${f.right}" y="${f.bottom + 38}" text-anchor="end">Forward velocity (m/s)</text>`)
      for (const { name, mean, variance, label } of curves) {
        const end = name === 'wheel' ? 'start' : name === 'imu' ? 'end' : 'middle'
        const dx = name === 'wheel' ? 10 : name === 'imu' ? -10 : 0
        const peak = y(pdf(mean, mean, variance))
        parts.push(`<text class="label ${name}" x="${n(x(mean)) + dx}" y="${n(peak) + (name === 'v' ? -8 : 6)}" text-anchor="${end}">${label} ${mean.toFixed(1)}</text>`)
      }
      // The gain places the estimate 40% of the way from prediction to reading.
      const base = f.bottom + 52
      parts.push(`<path class="dim" d="M${n(x(15.4))} ${base - 5}v10M${n(x(15.9))} ${base - 5}v10M${n(x(15.4))} ${base}H${n(x(15.9))}"/>`,
        `<circle class="dot-v" cx="${n(x(15.6))}" cy="${base}" r="3.5"/>`,
        `<text class="label v" x="${n(x(15.6))}" y="${base + 20}" text-anchor="middle">K = 0.40</text>`)
    }
    parts.push('</svg>')
    return parts.join('')
  }
  return {
    full: draw('full'), mini: draw('mini'),
    caption: `The worked example in this lesson. The estimate sits 40% of the way from the prediction to the wheel reading and is narrower than either.${keys(key('imu', 'Prediction'), key('wheel', 'Wheel reading'), key('v', 'Estimate'))}`
  }
}

/** Day 03. Displacement error of a stationary sensor with a constant 0.01 m/s² bias. */
function drift(): Figure {
  const bias = 0.01
  const marks = [10, 30, 60, 120, 300]
  const draw = (size: 'full' | 'mini') => {
    const f = frames[size]
    const x = linear(0, 300, f.left, f.right), y = linear(0, 500, f.bottom, f.top)
    const parts = [open(f, 'Displacement error against time for a stationary sensor with a constant acceleration bias. The curve rises with time squared and reaches 450 metres after 300 seconds, while the true position stays at zero.')]
    for (let d = 100; d <= 500; d += 100) {
      parts.push(`<path class="rule" d="M${f.left} ${n(y(d))}H${f.right}"/>`)
      if (size === 'full') parts.push(`<text x="${f.left - 8}" y="${n(y(d)) + 4}" text-anchor="end">${d}</text>`)
    }
    const points: string[] = []
    for (let t = 0; t <= 300; t += 5) points.push(`${n(x(t))},${n(y(positionError(bias, t)))}`)
    parts.push(`<path class="truth" d="M${f.left} ${f.bottom}H${f.right}"/>`, `<polyline class="v"${size === 'mini' ? ' pathLength="1"' : ''} points="${points.join(' ')}"/>`)
    for (const t of marks) parts.push(`<circle class="dot-v" cx="${n(x(t))}" cy="${n(y(positionError(bias, t)))}" r="${size === 'full' ? 3.5 : 3}"/>`)
    if (size === 'full') {
      for (let t = 0; t <= 300; t += 60) parts.push(`<text x="${n(x(t))}" y="${f.bottom + 22}" text-anchor="middle">${t}</text>`)
      parts.push(`<text x="${f.left - 8}" y="${f.top + 2}" text-anchor="end">m</text><text x="${f.right}" y="${f.bottom + 38}" text-anchor="end">Time (s)</text>`)
      for (const t of [60, 120, 300]) {
        parts.push(`<text class="label v" x="${n(x(t)) - 9}" y="${n(y(positionError(bias, t))) - 9}" text-anchor="end">${positionError(bias, t)} m</text>`)
      }
      parts.push(`<text class="label truth" x="${n(x(150))}" y="${f.bottom - 9}" text-anchor="middle">True position 0 m</text>`)
    }
    parts.push('</svg>')
    return parts.join('')
  }
  return {
    full: draw('full'), mini: draw('mini'),
    caption: `Hypothetical constant bias of 0.01 m/s² on a sensor that never moves.${keys(key('v', 'Displacement error'), key('truth', 'True position'))}`
  }
}

const registry: Record<string, () => Figure> = { traces, gaussians, drift }
const cache = new Map<string, Figure>()

/** The figure a lesson asked for, or undefined when it has none. */
export function figure(name: string): Figure | undefined {
  if (!registry[name]) return undefined
  if (!cache.has(name)) cache.set(name, registry[name]())
  return cache.get(name)
}
