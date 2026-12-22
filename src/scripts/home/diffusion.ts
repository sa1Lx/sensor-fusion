// The diffusion exhibit. Its numbers and its still are in the HTML already.
// This script makes the controls live and fetches the 3D view when the section
// comes near the viewport. Every value is computed in src/sim/randomwalk.ts.

import { errorModel, sampleRate } from '../../sim/signal.ts'
import { biasShift, cloud, cloudSpread, paths, positionSpread, type Paths } from '../../sim/randomwalk.ts'
import type { CloudScene } from '../../scenes/diffusion/scene.ts'

const metres = (value: number) => value.toFixed(value < 10 ? 2 : 1) + ' m'
const SHOWN = 700

export function initDiffusion(): void {
  const section = document.querySelector<HTMLElement>('#diffusion')
  const stage = document.querySelector<HTMLElement>('#cloud-stage')
  const time = document.querySelector<HTMLInputElement>('#cloud-time')
  const noise = document.querySelector<HTMLInputElement>('#cloud-noise')
  const bias = document.querySelector<HTMLInputElement>('#cloud-bias')
  const play = document.querySelector<HTMLButtonElement>('#cloud-play')
  const reset = document.querySelector<HTMLButtonElement>('#cloud-reset')
  if (!section || !stage || !time || !noise || !bias || !play || !reset) return
  const text = (id: string, value: string) => { const element = document.getElementById(id); if (element) element.textContent = value }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const dt = 1 / sampleRate
  let data: Paths | undefined
  let scene: CloudScene | undefined
  let t = Number(time.value)
  let playing = false
  let frame = 0, stamp = 0
  let autoplayed = false

  const current = () => ({ t, sigma: Number(noise.value), bias: bias.checked ? cloud.bias : 0 })
  const ensure = () => (data ??= paths(cloud.count, cloud.seconds, sampleRate, cloud.seed))

  // The top view, redrawn for the current settings. It is what shows without WebGL.
  function still(run: Paths) {
    const { sigma, bias: b } = current()
    const whole = Math.round(t)
    const one = positionSpread(sigma, dt, whole * sampleRate)
    const shift = biasShift(b, whole)
    const centre = shift / 2
    const half = Math.max(3.4 * one, shift / 2 + 3.4 * one, 1e-6)
    const px = (value: number) => 300 + 300 * value / half
    const start = whole * run.count
    let d = ''
    for (let i = 0; i < SHOWN; i++) d += `M${px(sigma * run.x[start + i] + shift - centre).toFixed(0)} ${px(-sigma * run.y[start + i]).toFixed(0)}h0`
    document.getElementById('cloud-dots')?.setAttribute('d', d)
    for (const [id, k] of [['cloud-ring1', 1], ['cloud-ring2', 2]] as const) {
      const ring = document.getElementById(id)
      ring?.setAttribute('cx', px(shift - centre).toFixed(1))
      ring?.setAttribute('r', (300 * k * one / half).toFixed(1))
    }
    document.getElementById('cloud-origin')?.setAttribute('transform', `translate(${(px(-centre) - 300).toFixed(1)} 0)`)
  }

  function show() {
    const { sigma, bias: b } = current()
    const whole = Math.round(t)
    const one = positionSpread(sigma, dt, whole * sampleRate)
    const run = ensure()
    const measured = sigma * cloudSpread(run.x, run.y, whole * run.count, run.count)
    const shift = biasShift(b, whole)
    text('cloud-t', `${whole} s`)
    text('cloud-time-label', `${whole} s`)
    text('cloud-noise-label', `${sigma.toFixed(2)} m/s²`)
    text('cloud-sigma', metres(one))
    text('cloud-measured', metres(measured))
    text('cloud-shift', metres(shift))
    if (!playing) {
      text('cloud-desc', `Top view of the position estimates of ${cloud.count.toLocaleString('en-GB')} simulated sensors after ${whole} s. They are scattered around ${shift > 0 ? `a point ${metres(shift)} from the true position` : 'the true position'} with a one sigma spread of ${metres(one)}.`)
    }
    if (scene) scene.set(current())
    else still(run)
  }

  function stop() {
    if (!playing) return
    playing = false
    cancelAnimationFrame(frame)
    play!.classList.remove('playing')
    play!.setAttribute('aria-label', 'Play the diffusion')
    play!.querySelector('span')!.textContent = 'Play'
    show()
  }
  function tick(now: number) {
    // The first frame only sets the clock. A frame stamp can be earlier than the time read in start().
    const elapsed = stamp ? Math.min(0.05, Math.max(0, (now - stamp) / 1000)) : 0
    stamp = now
    t = Math.min(cloud.seconds, Math.max(0, t + elapsed * cloud.seconds / 8))
    time!.value = String(Math.round(t))
    show()
    if (t >= cloud.seconds) stop()
    else frame = requestAnimationFrame(tick)
  }
  function start() {
    if (calm || playing) return
    if (t >= cloud.seconds) t = 0
    playing = true
    play!.classList.add('playing')
    play!.setAttribute('aria-label', 'Pause the diffusion')
    play!.querySelector('span')!.textContent = 'Pause'
    stamp = 0
    frame = requestAnimationFrame(tick)
  }

  // Once the reader uses a control, the exhibit no longer starts on its own.
  // Otherwise the first play would discard a setting made before it began.
  const claim = () => { autoplayed = true }
  for (const [control, type] of [[play, 'click'], [reset, 'click'], [time, 'input'], [noise, 'input'], [bias, 'change']] as const) control.addEventListener(type, claim)

  play.addEventListener('click', () => (playing ? stop() : start()))
  time.addEventListener('input', () => { stop(); t = Number(time.value); show() })
  noise.addEventListener('input', show)
  bias.addEventListener('change', show)
  reset.addEventListener('click', () => {
    stop()
    noise.value = String(errorModel.accelNoise)
    bias.checked = false
    t = cloud.seconds
    time.value = String(cloud.seconds)
    show()
  })

  // The 3D view is fetched when the section comes near, and only if WebGL is there.
  const near = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    near.disconnect()
    const run = ensure()
    import('../../scenes/diffusion/scene.ts')
      .then(({ createCloud, webglAvailable }) => {
        if (!webglAvailable()) return
        scene = createCloud(stage, run, { reducedMotion: calm, onReady: () => stage.classList.add('live') })
        scene.set(current())
        addEventListener('pagehide', () => scene?.dispose(), { once: true })
      })
      .catch(() => { scene = undefined; stage.classList.remove('live') })
  }, { rootMargin: '100% 0px' })
  near.observe(section)

  // It plays once when it is first seen.
  if (!calm) {
    const seen = new IntersectionObserver(entries => {
      if (autoplayed || !entries.some(entry => entry.isIntersecting)) return
      autoplayed = true
      seen.disconnect()
      t = 0
      start()
    }, { threshold: 0.45 })
    seen.observe(stage)
  }
}
