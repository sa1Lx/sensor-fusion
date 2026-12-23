// The desk of the diffusion experiment: many stationary sensors that integrate
// their own noise. Every value is computed in src/sim/randomwalk.ts. The
// picture follows the numbers and is not needed for them.

import type { CloudSet } from '../../scenes/home/cloud.ts'
import { advance, biasShift, cloud, cloudSpread, createEnsemble, positionSpread, type Paths } from '../../sim/randomwalk.ts'
import { gaussianSource, sampleRate } from '../../sim/signal.ts'
import type { Director } from './director.ts'
import { followWords, tagger, watchCover, withoutStage, wordsCover, type Taken } from './drift.ts'

/** Seconds of real time for a full run, and for the wait before a run that starts by itself. */
const RUN = 8
const WAIT = 0.4
/** How far one press of an arrow key turns the view, in fractions of the window. */
const STEP = 0.12

const digits = (value: number) => value.toFixed(value < 10 ? 2 : 1)

/** The histories that paths() in the sim module returns for this seed, worked out in slices so that the page does not stop for them. */
function simulate() {
  const { count, seconds, seed } = cloud, gaussian = gaussianSource(seed), sensors = createEnsemble(count)
  const data: Paths = { count, seconds, x: new Float32Array((seconds + 1) * count), y: new Float32Array((seconds + 1) * count) }
  let second = 0
  return {
    data,
    /** Works for some milliseconds, or to the end. Returns true when all of it is done. */
    work(budget = Infinity) {
      for (const until = performance.now() + budget; second < seconds && performance.now() < until;) {
        advance(sensors, sampleRate, 1, 1 / sampleRate, gaussian)
        second++
        data.x.set(sensors.x, second * count)
        data.y.set(sensors.y, second * count)
      }
      return second === seconds
    }
  }
}

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.act.cloud'), desk = document.getElementById('cloud'), handle = document.getElementById('cloud-view')
  if (!act || !desk || !handle) return
  const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  const time = find<HTMLInputElement>('cloud-time'), noise = find<HTMLInputElement>('cloud-noise'), bias = find<HTMLInputElement>('cloud-bias')
  const play = find<HTMLButtonElement>('cloud-play'), reset = find<HTMLButtonElement>('cloud-reset')
  const tag = (name: string) => tagger(act.querySelector<HTMLElement>(`[data-tag=${name}]`)!)
  const truth = tag('truth'), one = tag('one'), two = tag('two'), leader = act.querySelector<HTMLElement>('.leader')!
  const value = (id: string, text: string) => { find(id).querySelector('b')!.textContent = text }
  const end = cloud.seconds

  let set: CloudSet | undefined, run: ReturnType<typeof simulate> | undefined
  let t = end
  let playing = 0
  /** True once the experiment has run by itself or the reader has used a control. */
  let used = director.still

  /** The histories, complete. They are only worked out when a value or the picture needs them. */
  const histories = () => { run ??= simulate(); run.work(); return run.data }
  /** The same in the idle time of the page, for a picture that is not on stage yet. */
  const prepare = (then: () => void) => {
    const work = run ??= simulate()
    const next = () => { if ('requestIdleCallback' in window) requestIdleCallback(idle => step(idle.timeRemaining()), { timeout: 40 }); else setTimeout(step, 8, 5) }
    const step = (spare: number) => { if (work.work(Math.max(5, spare - 2))) then(); else next() }
    next()
  }
  const offset = () => bias.checked ? cloud.bias : 0

  function draw() {
    const sigma = noise.valueAsNumber, whole = Math.round(t)
    value('cloud-t', String(whole))
    value('cloud-sigma', digits(positionSpread(sigma, 1 / sampleRate, whole * sampleRate)))
    const { x, y, count } = histories()
    value('cloud-measured', digits(sigma * cloudSpread(x, y, whole * count, count)))
    value('cloud-shift', digits(biasShift(offset(), whole)))
    find('cloud-time-label').textContent = `${whole} s`
    find('cloud-noise-label').textContent = `${sigma.toFixed(2)} m/s²`
    time.value = String(t)
    time.setAttribute('aria-valuetext', `${whole} seconds`)
    set?.show(t, sigma, offset())
    director.wake()
  }
  function settle() {
    cancelAnimationFrame(playing)
    playing = 0
    const word = t >= end ? 'Replay' : 'Play', whole = Math.round(t), shift = biasShift(offset(), whole)
    play.classList.remove('playing')
    play.querySelector('span')!.textContent = word
    play.setAttribute('aria-label', `${word} the diffusion`)
    find('cloud-desc').textContent = `After ${whole} s the position estimates of ${cloud.count.toLocaleString('en-GB')} simulated sensors are scattered around ${shift > 0 ? `a point ${digits(shift)} m from the true position` : 'the true position'} with a one sigma spread of ${digits(positionSpread(noise.valueAsNumber, 1 / sampleRate, whole * sampleRate))} m.`
  }
  function start(wait = 0) {
    if (t >= end) t = 0
    if (director.still) { t = end; draw(); settle(); return }
    draw()
    play.classList.add('playing')
    play.querySelector('span')!.textContent = 'Pause'
    play.setAttribute('aria-label', 'Pause the diffusion')
    let last = performance.now() + wait * 1000
    const step = (now: number) => {
      t = Math.min(end, t + Math.min(0.1, Math.max(0, now - last) / 1000) * end / RUN)
      last = Math.max(last, now)
      draw()
      if (t >= end) settle()
      else playing = requestAnimationFrame(step)
    }
    playing = requestAnimationFrame(step)
  }
  /** Runs once by itself, when the act is on stage for the first time. */
  const first = () => { if (!used) { used = true; start(WAIT) } }

  play.addEventListener('click', () => { used = true; if (playing) settle(); else start() })
  time.addEventListener('input', () => { used = true; t = time.valueAsNumber; draw(); settle() })
  for (const control of [noise, bias]) control.addEventListener('input', () => { used = true; draw(); if (!playing) settle() })
  reset.addEventListener('click', () => {
    used = true
    noise.value = noise.defaultValue
    bias.checked = false
    t = end
    set?.reset()
    draw()
    settle()
  })
  withoutStage(act, first)

  // Drag to turn the view.
  let from: { x: number; y: number } | undefined
  handle.addEventListener('pointerdown', event => { if (!event.button && set) { handle.setPointerCapture(event.pointerId); from = { x: event.clientX, y: event.clientY } } })
  handle.addEventListener('pointermove', event => {
    if (!from) return
    set?.turn((event.clientX - from.x) / innerWidth, event.pointerType === 'mouse' ? (from.y - event.clientY) / innerHeight : 0)
    from = { x: event.clientX, y: event.clientY }
  })
  for (const type of ['pointerup', 'pointercancel'] as const) handle.addEventListener(type, () => { from = undefined })
  handle.addEventListener('keydown', event => {
    const step = ({ ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] } as Record<string, [number, number]>)[event.key]
    if (step) { event.preventDefault(); set?.turn(...step) }
    else if (event.key === 'Home') { event.preventDefault(); set?.reset() }
  })

  let taken: Taken = { cover: [0, 0], aside: 0 }
  watchCover(act, desk, now => { taken = now; if (set) Object.assign(set, taken); director.wake() })
  followWords(act, director)
  let loaded = false
  director.ready<CloudSet>('cloud', built => {
    set = Object.assign(built, taken)
    set.show(t, noise.valueAsNumber, offset())
    prepare(() => { loaded = true; built.load(histories()) })
  })
  director.frame('cloud', ({ p }) => {
    if (!set) return
    if (p > 0.3 && loaded) first()
    const covered = wordsCover(act)
    // The names of the circles stand beside them, one above the other, once the circles are large enough to tell apart.
    const inner = director.project(set.anchors.one), outer = director.project(set.anchors.two)
    const apart = Math.hypot(outer.x - inner.x, outer.y - inner.y) > 26
    one.put(apart && !covered(inner.y), inner.x + 8, inner.y)
    two.put(apart && !covered(outer.y), outer.x + 8, Math.min(outer.y, inner.y - 25))
    // The name of the true position stands outside the light, with a line to its mark.
    const mark = director.project(set.anchors.truth), tip = director.project(set.anchors.name), length = Math.hypot(tip.x - mark.x, tip.y - mark.y)
    // The line meets the near side of the name, or its near corner.
    const lean = (along: number) => Math.min(1, Math.max(-1, along / length * 1.45))
    truth.put(!covered(tip.y), tip.x + (lean(tip.x - mark.x) - 1) * truth.width / 2, tip.y + lean(tip.y - mark.y) * 11)
    leader.style.opacity = covered(tip.y) ? '0' : '1'
    leader.style.transform = `translate(${mark.x.toFixed(1)}px, ${mark.y.toFixed(1)}px) rotate(${Math.atan2(tip.y - mark.y, tip.x - mark.x).toFixed(4)}rad) scaleX(${length.toFixed(1)})`
  })

  // The page holds the values of the full run, and zero needs no simulation.
  if (!used) {
    t = 0
    for (const id of ['cloud-t', 'cloud-sigma', 'cloud-measured', 'cloud-shift']) value(id, id === 'cloud-t' ? '0' : digits(0))
    find('cloud-time-label').textContent = '0 s'
    time.value = '0'
  }
  settle()
}
