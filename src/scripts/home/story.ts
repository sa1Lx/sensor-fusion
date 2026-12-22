// The scroll story. Native scrolling drives a handful of numbers (camera,
// exploded view, overlays, plots). Nothing is pinned or hijacked: the stage is
// position: sticky and the scenes are ordinary content that scrolls past it.

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { FrameInfo, ImuScene, StageState } from '../../scenes/imu/scene.ts'
import * as o from '../../sim/orientation.ts'
import { gaussianSource, measure, record, sampleRate, type ImuSample } from '../../sim/signal.ts'
import { estimateRun } from '../../sim/estimate.ts'
import { drawEstimate, drawSignal, readPalette, signalView, type Area } from '../../scenes/plots/plots.ts'

gsap.registerPlugin(ScrollTrigger)

interface StoryState extends StageState {
  /** Opacity of the 3D canvas, the readout, the signal plot, the estimate plot and the part labels. */
  model: number; hud: number; signal: number; estimate: number; parts: number
}

const base = { explode: 0, axes: 0, world: 0, rings: 0, gravity: 0, home: 0, sway: 0, model: 1, hud: 0, signal: 0, estimate: 0, parts: 0 }

// One target per scene: instrument, measurements, inside, signal, estimate.
const wide: StoryState[] = [
  { ...base, shiftX: 0.235, shiftY: 0.03, distance: 23, azimuth: -145, elevation: 22, sway: 1, hud: 1 },
  { ...base, shiftX: 0.21, shiftY: 0.02, distance: 24, azimuth: -128, elevation: 27, axes: 1, world: 1, rings: 1, gravity: 1, hud: 1 },
  { ...base, shiftX: 0.12, shiftY: 0, distance: 30, azimuth: -145, elevation: 19, explode: 1, home: 1, parts: 1 },
  { ...base, shiftX: 0.385, shiftY: 0.25, distance: 56, azimuth: -140, elevation: 24, axes: 1, signal: 1 },
  { ...base, shiftX: 0.44, shiftY: 0.25, distance: 68, azimuth: -140, elevation: 24, model: 0, estimate: 1 }
]
const narrow: StoryState[] = [
  { ...base, shiftX: 0, shiftY: 0.15, distance: 34, azimuth: -145, elevation: 22, sway: 1, hud: 1 },
  { ...base, shiftX: 0, shiftY: 0.05, distance: 42, azimuth: -128, elevation: 27, axes: 1, world: 1, rings: 1, gravity: 1, hud: 1 },
  { ...base, shiftX: -0.14, shiftY: 0.2, distance: 46, azimuth: -145, elevation: 19, explode: 1, home: 1, parts: 1 },
  { ...base, shiftX: 0, shiftY: 0.31, distance: 76, azimuth: -140, elevation: 24, axes: 1, signal: 1 },
  { ...base, shiftX: 0, shiftY: 0.31, distance: 92, azimuth: -140, elevation: 24, model: 0, estimate: 1 }
]

const parts: [anchor: string, title: string, note: string][] = [
  ['lid', 'Lid', 'Engraved sensor axes'],
  ['seal', 'Seal', ''],
  ['gyroscope', 'Gyroscopes', 'Conceptual MEMS'],
  ['accelerometer', 'Accelerometers', 'Conceptual MEMS'],
  ['base', 'Milled base', 'Mounting datum'],
  ['connector', 'Power and data', '']
]

const NS = 'http://www.w3.org/2000/svg'
const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T
const degrees = (radians: number) => {
  const value = radians * o.DEG
  return `${value < -0.05 ? '−' : ''}${Math.abs(value).toFixed(1)}°`
}
const fixed = (value: number, digits = 2) => `${value < -0.5 * 10 ** -digits ? '−' : ''}${Math.abs(value).toFixed(digits)}`

export function initStory(loadScene: () => Promise<typeof import('../../scenes/imu/scene.ts')>) {
  const stage = $('stage')
  const canvas = $<HTMLCanvasElement>('imu')
  const plot = $<HTMLCanvasElement>('plot')
  const hud = $('hud')
  if (!stage || !canvas || !plot) return

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const small = matchMedia('(max-width: 860px)')
  const ease = gsap.parseEase('power2.inOut')
  const sceneElements = [...document.querySelectorAll<HTMLElement>('.scene')]
  const progress = { p1: 0, p2: 0, p3: 0, p4: 0, reveal: reduced ? 1 : 0 }
  const state: StoryState = { ...(small.matches ? narrow : wide)[0] }
  const override: { axes: boolean | null; gravity: boolean | null } = { axes: null, gravity: null }
  let scene: ImuScene | undefined
  let activeIndex = 0
  let stageVisible = true

  // ----- Blend the scene targets by scroll progress -----
  function blend() {
    const targets = small.matches ? narrow : wide
    const weights = [progress.p1, progress.p2, progress.p3, progress.p4].map(ease)
    for (const key of Object.keys(state) as (keyof StoryState)[]) {
      let value = targets[0][key]
      weights.forEach((weight, i) => { value += (targets[i + 1][key] - value) * weight })
      state[key] = value
    }
    // A tall, narrow stage is limited by its width: step back so the sensor still fits.
    // The sensor is sized by the stage height. Step back when the stage is too narrow for that.
    state.distance *= Math.max(1, stage.clientHeight / stage.clientWidth / (small.matches ? 1.45 : 0.62))
    const index = [progress.p1, progress.p2, progress.p3, progress.p4].filter(p => p > 0.5).length
    if (index !== activeIndex) {
      activeIndex = index
      override.axes = override.gravity = null
      document.querySelectorAll('#rail a').forEach((link, i) => {
        link.classList.toggle('on', i === index)
        if (i === index) link.setAttribute('aria-current', 'step'); else link.removeAttribute('aria-current')
      })
    }
    // A toggle overrides the scene until the next scene takes over.
    if (override.axes !== null) state.axes = state.world = state.rings = override.axes ? 1 : 0
    if (override.gravity !== null) state.gravity = override.gravity ? 1 : 0
    const axesOn = state.axes > 0.5, gravityOn = state.gravity > 0.5
    $('hud-axes').setAttribute('aria-pressed', String(axesOn))
    $('hud-gravity').setAttribute('aria-pressed', String(gravityOn))
    // The measurement scene prints the same components beside its copy, so the readout adds its
    // own row only when the reader switches the overlay on.
    $('hud-force').hidden = override.gravity !== true
    stage.style.setProperty('--model', state.model.toFixed(3))
    stage.style.setProperty('--hud', state.hud.toFixed(3))
    stage.style.setProperty('--poster-a', (1 - weights[1]).toFixed(3))
    stage.style.setProperty('--poster-b', (weights[1] * (1 - weights[2])).toFixed(3))
    hud.toggleAttribute('inert', state.hud < 0.5)
    canvas.style.pointerEvents = state.model < 0.5 ? 'none' : ''
    if (scene) scene.invalidate()
    else updateLabels()
    plotDirty = true
  }

  // ----- Scroll progress, smoothed so the camera glides instead of stepping -----
  const setters = Object.fromEntries((Object.keys(progress) as (keyof typeof progress)[]).map(key =>
    [key, gsap.quickTo(progress, key, { duration: 0.5, ease: 'power3.out', onUpdate: blend })])) as unknown as Record<keyof typeof progress, (value: number) => void>
  const drive = (key: keyof typeof progress, value: number) => {
    if (reduced) {
      // No camera travel: each scene is shown complete as soon as it is the nearer one.
      progress[key] = key === 'reveal' ? 1 : value > 0.5 ? 1 : 0
      blend()
    } else setters[key](value)
  }
  small.addEventListener('change', blend)

  // ----- Labels and leader lines, positioned from the 3D scene every frame -----
  const labelLayer = $('labels'), leaderLayer = $<SVGSVGElement>('leaders')
  const label = (className: string, html: string, colour?: string) => {
    const span = document.createElement('span')
    span.className = className
    span.innerHTML = html
    if (colour) span.style.setProperty('--c', colour)
    span.style.opacity = '0'
    labelLayer.append(span)
    return span
  }
  const axisLabels: [string, HTMLElement, 'axes' | 'world' | 'gravity'][] = [
    ['axis-x', label('axis', 'x', 'var(--axis-x)'), 'axes'], ['axis-y', label('axis', 'y', 'var(--axis-y)'), 'axes'], ['axis-z', label('axis', 'z', 'var(--axis-z)'), 'axes'],
    ['world-x', label('axis', 'x<sub>W</sub>', 'var(--alu)'), 'world'], ['world-y', label('axis', 'y<sub>W</sub>', 'var(--alu)'), 'world'], ['world-z', label('axis', 'z<sub>W</sub>', 'var(--alu)'), 'world'],
    ['force', label('axis', 'f', 'var(--amber)'), 'gravity']
  ]
  const partLabels = parts.map(([anchor, title, note]) => {
    const span = label('part', note ? `${title}<small>${note}</small>` : title)
    const line = document.createElementNS(NS, 'path')
    const dot = document.createElementNS(NS, 'circle')
    dot.setAttribute('r', '2.5')
    leaderLayer.append(line, dot)
    return { anchor, span, line, dot }
  })
  function updateLabels() {
    for (const [name, span, group] of axisLabels) {
      const alpha = scene ? state[group] * state.model * (group === 'axes' ? 1 - state.explode * 0.65 : 1) : 0
      span.style.opacity = alpha.toFixed(2)
      if (!scene || alpha < 0.02) continue
      const at = scene.point(name)
      span.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`
    }
    const alpha = scene ? Math.max(0, (state.parts - 0.55) / 0.45) : 0
    leaderLayer.style.opacity = alpha.toFixed(2)
    if (!scene || alpha < 0.02) { partLabels.forEach(part => { part.span.style.opacity = '0' }); return }
    const points = partLabels.map(part => ({ part, at: scene!.point(part.anchor) })).sort((a, b) => a.at.y - b.at.y)
    const compact = small.matches
    const column = Math.max(...points.map(point => point.at.x)) + (compact ? 44 : 150)
    let floor = -Infinity
    for (const { part, at } of points) {
      const y = Math.max(at.y, floor + (compact ? 27 : 40))
      floor = y
      part.span.style.opacity = alpha.toFixed(2)
      part.span.style.transform = `translate(${column.toFixed(1)}px, ${y.toFixed(1)}px) translate(0, -50%)`
      part.line.setAttribute('d', `M${at.x.toFixed(1)} ${at.y.toFixed(1)}L${(column - 22).toFixed(1)} ${y.toFixed(1)}H${(column - 8).toFixed(1)}`)
      part.dot.setAttribute('cx', at.x.toFixed(1))
      part.dot.setAttribute('cy', at.y.toFixed(1))
    }
  }

  // ----- Readouts -----
  const out = Object.fromEntries(['hud-yaw', 'hud-pitch', 'hud-roll', 'hud-fx', 'hud-fy', 'hud-fz', 'm-fx', 'm-fy', 'm-fz', 'm-wx', 'm-wy', 'm-wz']
    .map(id => [id, $<HTMLOutputElement>(id)])) as Record<string, HTMLOutputElement>
  let previousQ = o.identity()
  let rate: o.Vec3 = [0, 0, 0]
  function onFrame({ q, dt }: FrameInfo) {
    const { yaw, pitch, roll } = o.toEuler(q)
    out['hud-yaw'].value = degrees(yaw)
    out['hud-pitch'].value = degrees(pitch)
    out['hud-roll'].value = degrees(roll)
    const f = o.specificForce(q)
    const w = o.rotateInverse(q, o.angularVelocity(previousQ, q, dt))
    previousQ = q
    rate = [rate[0] * 0.7 + w[0] * 0.3, rate[1] * 0.7 + w[1] * 0.3, rate[2] * 0.7 + w[2] * 0.3]
    ;['x', 'y', 'z'].forEach((axis, i) => {
      out[`hud-f${axis}`].value = out[`m-f${axis}`].value = fixed(f[i])
      out[`m-w${axis}`].value = fixed(rate[i])
    })
    updateLabels()
  }

  // ----- Plots: the simulated stream and the Day 01 estimate run -----
  const ctx = plot.getContext('2d')!
  const palette = readPalette(stage)
  const run = estimateRun()
  const view = signalView()
  const gaussian = gaussianSource(2718)
  const period = 1 / sampleRate
  const estimateBody = document.querySelector<HTMLElement>('#estimate .scene-body')
  let samples: ImuSample[] = record(() => o.identity(), 6)
  let streamTime = 6, sampleQ = o.identity(), carry = 0
  let plotDirty = true, plotWidth = 0, plotHeight = 0, drawn = false
  function sizePlot() {
    const ratio = Math.min(devicePixelRatio || 1, 2)
    plotWidth = stage.clientWidth; plotHeight = stage.clientHeight
    plot.width = Math.round(plotWidth * ratio); plot.height = Math.round(plotHeight * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    plotDirty = true
  }
  function areas(): { signal: Area; estimate: Area } {
    const W = plotWidth, H = plotHeight
    if (small.matches) {
      return {
        signal: { x: 52, y: H * 0.4, w: W - 52 - 24, h: Math.min(H * 0.25, 230) },
        estimate: { x: 44, y: Math.max(88, H * 0.12), w: W - 44 - 22, h: Math.min(H * (H < 700 ? 0.2 : 0.24), 260) }
      }
    }
    // Beside the copy on a wide stage. On a narrower one the signal strips drop below the sensor.
    const left = Math.max(W * 0.43, (estimateBody?.getBoundingClientRect().right ?? 0) - stage.getBoundingClientRect().left + 72)
    const tight = W < 1240
    return {
      signal: { x: left, y: H * (tight ? 0.4 : 0.24), w: Math.min(W * 0.32, W - left - 56), h: H * (tight ? 0.42 : 0.5) },
      estimate: { x: left + 12, y: H * 0.2, w: Math.min(W * 0.48, 820, W - left - 68), h: H * 0.54 }
    }
  }
  function drawPlots(dt: number) {
    const live = state.signal > 0.01 && !reduced
    if (live) {
      // Sample the on-screen orientation at a fixed rate, with the stated error model.
      carry += Math.min(dt, 0.1)
      while (carry >= period) {
        carry -= period
        streamTime += period
        const q = scene ? scene.orientation() : o.identity()
        samples.push(measure(sampleQ, q, period, streamTime, gaussian))
        sampleQ = q
      }
      if (samples.length > 500) samples = samples.slice(-400)
    }
    if (!live && !plotDirty) return
    plotDirty = false
    const visible = state.signal > 0.01 || state.estimate > 0.01
    if (!visible && !drawn) return
    ctx.clearRect(0, 0, plotWidth, plotHeight)
    drawn = visible
    if (!visible) return
    const area = areas()
    // On a phone the plots sit under the sensor, so lead lines would cross them.
    const source = scene && state.model > 0.3 && !small.matches ? scene.point('datum') : undefined
    drawSignal(ctx, area.signal, palette, samples, streamTime + carry, view, state.signal, source)
    drawEstimate(ctx, area.estimate, palette, run, progress.reveal, state.estimate)
  }
  new ResizeObserver(sizePlot).observe(stage)
  sizePlot()
  gsap.ticker.add((_time, delta) => { if (stageVisible && !document.hidden) drawPlots(delta / 1000) })
  document.fonts?.ready.then(() => { plotDirty = true })

  // ----- Controls -----
  $('hud-axes').addEventListener('click', () => { override.axes = !(state.axes > 0.5); blend() })
  $('hud-gravity').addEventListener('click', () => { override.gravity = !(state.gravity > 0.5); blend() })
  $('hud-reset').addEventListener('click', () => scene?.reset())
  const convention = document.querySelector<HTMLDetailsElement>('.hud-convention')
  document.addEventListener('click', event => {
    if (convention?.open && !convention.contains(event.target as Node)) convention.open = false
  })
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && convention?.open) convention.open = false })
  canvas.addEventListener('keydown', event => {
    if (!scene) return
    const step = 6
    const moves: Record<string, [number, number, number]> = {
      ArrowLeft: event.shiftKey ? [0, 0, -step] : [-step, 0, 0],
      ArrowRight: event.shiftKey ? [0, 0, step] : [step, 0, 0],
      ArrowUp: [0, -step, 0],
      ArrowDown: [0, step, 0]
    }
    if (moves[event.key]) { event.preventDefault(); scene.nudge(...moves[event.key]) }
    if (event.key === 'Home') { event.preventDefault(); scene.reset() }
  })

  // ----- Visibility: stop rendering when the stage is off screen or the tab is hidden -----
  const sync = () => scene?.setActive(stageVisible && !document.hidden)
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => { stageVisible = entries[0].isIntersecting; sync() }).observe(stage)
  }
  document.addEventListener('visibilitychange', sync)

  // ----- The 3D scene itself: loaded on demand, optional -----
  const fallback = () => { scene?.dispose(); scene = undefined; stage.classList.add('static'); stage.classList.remove('ready'); blend() }
  const start = async () => {
    try {
      const { createImuScene, webglAvailable } = await loadScene()
      if (!webglAvailable()) return fallback()
      const cores = navigator.hardwareConcurrency || 4
      const quality = small.matches || cores <= 4 ? 'low' : 'high'
      scene = await createImuScene({
        canvas, quality, reducedMotion: reduced, state, onFrame,
        onReady: () => stage.classList.add('ready'),
        onLost: fallback,
        onInteract: () => { $('stage-note').textContent = 'Conceptual model. Not a reproduction of any commercial sensor.' }
      })
      addEventListener('pagehide', event => { if (!event.persisted) scene?.dispose() })
      blend()
      sync()
    } catch (error) {
      console.warn('3D scene unavailable', error)
      fallback()
    }
  }
  // Scroll triggers are created last: they report progress as soon as they exist.
  sceneElements.slice(1).forEach((element, i) => {
    const key = `p${i + 1}` as keyof typeof progress
    ScrollTrigger.create({
      trigger: element, start: 'top 88%', end: 'top 26%',
      onUpdate: self => drive(key, self.progress),
      onRefresh: self => drive(key, self.progress)
    })
  })
  ScrollTrigger.create({
    trigger: sceneElements.at(-1), start: 'top 12%', end: 'bottom 100%',
    onUpdate: self => drive('reveal', self.progress),
    onRefresh: self => drive('reveal', self.progress)
  })
  blend()
  ScrollTrigger.refresh()
  if ('requestIdleCallback' in window) requestIdleCallback(() => start(), { timeout: 1200 })
  else setTimeout(start, 200)
}
