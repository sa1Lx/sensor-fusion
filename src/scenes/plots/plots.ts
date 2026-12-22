// Canvas plots for the signal and estimate scenes. Pure drawing: the data
// comes from src/sim and the layout rectangle from the story controller.

import type { ImuSample } from '../../sim/signal.ts'
import type { EstimateRun } from '../../sim/estimate.ts'

export interface Area { x: number; y: number; w: number; h: number }
export interface Palette {
  fg: string; copy: string; muted: string; faint: string; border: string; strong: string
  red: string; amber: string; blue: string; bg: string; mono: string; sans: string
}

export function readPalette(element: Element): Palette {
  const style = getComputedStyle(element)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    fg: token('--fg'), copy: token('--copy'), muted: token('--muted'), faint: token('--faint'),
    border: token('--border'), strong: token('--border-strong'), red: token('--red'), amber: token('--amber'),
    blue: token('--axis-z'), bg: token('--bg'), mono: token('--font-mono'), sans: token('--font-sans')
  }
}

const hair = (value: number) => Math.round(value) + 0.5

/** A round step that gives roughly `count` divisions across `span`. */
function step(span: number, count: number) {
  const raw = span / count
  const power = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 2.5, 5, 10].find(m => m * power >= raw) ?? 10) * power
}
const tidy = (value: number) => String(Number(value.toPrecision(6))).replace('-', '−')

export interface StripState { centre: number; half: number }

/**
 * One zoomed strip chart: the newest sample is at the right edge. Returns the
 * pixel position of that newest sample so a lead line can be drawn to it.
 */
function strip(
  ctx: CanvasRenderingContext2D, area: Area, palette: Palette, samples: ImuSample[], pick: (sample: ImuSample) => number,
  now: number, seconds: number, view: StripState, minimum: number, title: string, unit: string, colour: string
) {
  const visible = samples.filter(sample => sample.t > now - seconds)
  const values = visible.map(pick)
  const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0
  const spread = values.length ? Math.max(...values.map(value => Math.abs(value - mean))) : 0
  // Ease the window toward the data so a disturbance rescales smoothly.
  view.centre += (mean - view.centre) * 0.08
  view.half += (Math.max(minimum, spread * 1.35) - view.half) * 0.08
  const low = view.centre - view.half, high = view.centre + view.half
  const px = (t: number) => area.x + area.w * (1 - (now - t) / seconds)
  const py = (value: number) => area.y + area.h * (1 - (value - low) / (high - low))

  ctx.font = `500 11.5px ${palette.mono}`
  ctx.lineWidth = 1
  const division = step(high - low, 4)
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  for (let value = Math.ceil(low / division) * division; value <= high + 1e-9; value += division) {
    ctx.strokeStyle = Math.abs(value) < division / 1000 ? palette.strong : palette.border
    ctx.beginPath(); ctx.moveTo(area.x, hair(py(value))); ctx.lineTo(area.x + area.w, hair(py(value))); ctx.stroke()
    ctx.fillStyle = palette.faint
    ctx.fillText(tidy(Math.abs(value) < division / 1000 ? 0 : value), area.x - 8, py(value))
  }
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `500 13px ${palette.sans}`
  ctx.fillStyle = palette.copy
  ctx.fillText(title, area.x, area.y - 12)
  const titleWidth = ctx.measureText(title).width
  ctx.font = `500 11.5px ${palette.mono}`
  ctx.fillStyle = palette.faint
  ctx.textAlign = 'right'
  ctx.fillText(unit, area.x + area.w, area.y - 12)

  if (!visible.length) return undefined
  ctx.save()
  ctx.beginPath(); ctx.rect(area.x, area.y - 2, area.w, area.h + 4); ctx.clip()
  ctx.strokeStyle = colour
  ctx.lineWidth = 1.4
  ctx.lineJoin = 'round'
  ctx.beginPath()
  visible.forEach((sample, i) => {
    const x = px(sample.t), y = py(pick(sample))
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
  })
  ctx.stroke()
  ctx.restore()
  // Mean over the window: the value an average would settle on. Drawn over the trace, named in the header.
  ctx.setLineDash([5, 4])
  ctx.strokeStyle = palette.fg
  ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(area.x, hair(py(mean))); ctx.lineTo(area.x + area.w, hair(py(mean))); ctx.stroke()
  ctx.setLineDash([])
  ctx.textAlign = 'left'
  ctx.fillStyle = palette.fg
  ctx.fillText(`mean ${tidy(Number(mean.toFixed(3)))}`, area.x + titleWidth + 16, area.y - 12)
  const last = visible.at(-1)!
  const tip = { x: px(last.t), y: Math.max(area.y, Math.min(area.y + area.h, py(pick(last)))) }
  ctx.fillStyle = colour
  ctx.beginPath(); ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2); ctx.fill()
  return tip
}

export interface SignalView { accel: StripState; gyro: StripState }
export const signalView = (): SignalView => ({ accel: { centre: 0.05, half: 0.25 }, gyro: { centre: 0, half: 0.025 } })

/** Two strips: the x accelerometer and the y gyroscope of a sensor at rest. */
export function drawSignal(
  ctx: CanvasRenderingContext2D, area: Area, palette: Palette, samples: ImuSample[], now: number,
  view: SignalView, alpha: number, source?: { x: number; y: number }
) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha = alpha
  const gap = Math.min(64, area.h * 0.18)
  const height = (area.h - gap) / 2
  const top = { x: area.x, y: area.y, w: area.w, h: height }
  const bottom = { x: area.x, y: area.y + height + gap, w: area.w, h: height }
  const seconds = 6
  const tips = [
    strip(ctx, top, palette, samples, sample => sample.f[0], now, seconds, view.accel, 0.25, 'x accelerometer', 'm/s²', palette.amber),
    strip(ctx, bottom, palette, samples, sample => sample.w[1], now, seconds, view.gyro, 0.025, 'y gyroscope', 'rad/s', palette.amber)
  ]
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `500 11.5px ${palette.mono}`
  ctx.fillStyle = palette.faint
  ctx.fillText(`last ${seconds} s`, area.x + area.w, area.y + area.h + 22)
  // Lead lines from the sensor to the newest samples: the traces come out of the instrument.
  if (source) {
    ctx.strokeStyle = palette.amber
    ctx.lineWidth = 1
    ctx.globalAlpha = alpha * 0.45
    for (const tip of tips) {
      if (!tip) continue
      const bend = tip.x + (source.x - tip.x) * 0.5
      ctx.beginPath(); ctx.moveTo(tip.x, tip.y); ctx.bezierCurveTo(bend, tip.y, bend, source.y, source.x, source.y); ctx.stroke()
    }
  }
  ctx.restore()
}

/** Velocity against time, revealed from left to right as `reveal` goes from 0 to 1. */
export function drawEstimate(ctx: CanvasRenderingContext2D, area: Area, palette: Palette, run: EstimateRun, reveal: number, alpha: number) {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha = alpha
  const low = -5, high = 40, end = 12
  const px = (t: number) => area.x + area.w * t / end
  const py = (v: number) => area.y + area.h * (1 - (v - low) / (high - low))
  ctx.lineWidth = 1
  ctx.font = `500 11.5px ${palette.mono}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  for (let v = 0; v <= 40; v += 10) {
    ctx.strokeStyle = v === 0 ? palette.strong : palette.border
    ctx.beginPath(); ctx.moveTo(area.x, hair(py(v))); ctx.lineTo(area.x + area.w, hair(py(v))); ctx.stroke()
    ctx.fillStyle = palette.faint
    ctx.fillText(String(v), area.x - 8, py(v))
  }
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'center'
  for (let t = 0; t <= end; t += 2) ctx.fillText(String(t), px(t), area.y + area.h + 20)
  ctx.textAlign = 'right'
  ctx.fillText('Time (s)', area.x + area.w, area.y + area.h + 40)
  ctx.textAlign = 'left'
  ctx.font = `500 13px ${palette.sans}`
  ctx.fillStyle = palette.copy
  ctx.fillText('Forward velocity', area.x, area.y - 12)
  ctx.font = `500 11.5px ${palette.mono}`
  ctx.fillStyle = palette.faint
  ctx.textAlign = 'right'
  ctx.fillText('m/s', area.x + area.w, area.y - 12)

  const samples = run.samples
  const shown = Math.max(1, Math.round(reveal * (samples.length - 1)))
  const path = (key: 'truth' | 'imu' | 'v', until: number) => {
    ctx.beginPath()
    for (let i = 0; i <= until; i++) {
      const x = px(samples[i].t), y = py(samples[i][key])
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
    }
    ctx.stroke()
  }
  ctx.save()
  ctx.beginPath(); ctx.rect(area.x, area.y, area.w, area.h); ctx.clip()
  ctx.lineJoin = 'round'
  // The truth is known for the whole run.
  ctx.setLineDash([5, 5]); ctx.strokeStyle = palette.fg; ctx.lineWidth = 1.1; ctx.globalAlpha = alpha * 0.6
  path('truth', samples.length - 1)
  ctx.setLineDash([]); ctx.globalAlpha = alpha
  // Wheel speed readings: individual samples, every third one, so the scatter reads as scatter.
  ctx.fillStyle = palette.amber
  for (let i = 3; i <= shown; i += 3) {
    ctx.globalAlpha = alpha * 0.75
    ctx.beginPath(); ctx.arc(px(samples[i].t), py(samples[i].wheel), 1.5, 0, Math.PI * 2); ctx.fill()
  }
  ctx.globalAlpha = alpha
  ctx.strokeStyle = palette.blue; ctx.lineWidth = 1.5
  path('imu', shown)
  ctx.strokeStyle = palette.red; ctx.lineWidth = 2.6
  path('v', shown)
  ctx.restore()

  // Read heads at the newest sample.
  const head = samples[shown]
  for (const [key, colour] of [['imu', palette.blue], ['v', palette.red]] as const) {
    ctx.fillStyle = colour
    ctx.beginPath(); ctx.arc(px(head.t), Math.max(area.y, Math.min(area.y + area.h, py(head[key]))), 3.5, 0, Math.PI * 2); ctx.fill()
  }
  // Direct labels once the gap between the traces is wide enough to read.
  if (reveal > 0.55) {
    ctx.globalAlpha = alpha * Math.min(1, (reveal - 0.55) * 6)
    ctx.font = `500 12.5px ${palette.sans}`
    ctx.textAlign = 'right'
    const at = samples[Math.round(0.53 * (samples.length - 1))]
    ctx.fillStyle = palette.blue
    ctx.fillText('IMU integral drifts', px(at.t), py(at.imu) - 12)
    // The dashed reference is the one trace the list beside the plot does not name.
    const fall = samples[Math.round(0.85 * (samples.length - 1))]
    ctx.fillStyle = palette.muted
    ctx.fillText('True velocity', px(fall.t) - 12, py(fall.truth) + 4)
  }
  ctx.restore()
}
