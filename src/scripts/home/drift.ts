// The desk of the drift experiment: a stationary car, a constant acceleration
// bias and the position error that grows from it. Every number comes from
// src/sim/drift.ts. The picture follows the numbers and is not needed for them.

import type { StripSet } from '../../scenes/home/strip.ts'
import { positionError, velocityError } from '../../sim/drift.ts'
import type { Director } from './director.ts'

/** Seconds of real time for a full run, and for the wait before a run that starts by itself. */
const RUN = 6
const WAIT = 0.9
/** Metres between car and light from which each has a label of its own. */
const APART = 4
/** The highest place for a label, clear of the header, in pixels from the top of the window. */
const TOP = 84

/** Fixed decimals, a true minus sign, and no minus in front of a zero. */
export const fixed = (value: number, digits: number) => {
  const text = Math.abs(value).toFixed(digits)
  return value < 0 && Number(text) !== 0 ? `\u2212${text}` : text
}

/** The parts of the window that text and controls take from the picture: at the bottom, in the first and in the second beat, and on the left. */
export interface Taken { cover: [number, number]; aside: number }
/** Measures them whenever the page changes. */
export function watchCover(act: HTMLElement, desk: HTMLElement, tell: (taken: Taken) => void) {
  const words = [...act.querySelectorAll<HTMLElement>('.words')]
  const measure = () => {
    act.style.setProperty('--desk', `${desk.offsetHeight}px`)
    // On an upright window the words stand under the picture. Otherwise they stand beside it.
    // In a very low window the desk does not stay in view, and comes after the last words.
    const under = innerWidth <= innerHeight, stays = getComputedStyle(desk).position === 'sticky'
    const cover = (beat: number) => (stays || beat ? desk.offsetHeight : 0) + (under ? words[beat].offsetHeight + 18 : 0)
    tell({ cover: [cover(0), cover(1)], aside: under ? 0 : words[0].getBoundingClientRect().right })
  }
  for (const element of [desk, ...words]) new ResizeObserver(measure).observe(element)
  addEventListener('resize', measure)
  measure()
}

/** Without WebGL there are no frames. This runs `start` when the act is reached in a page that has given up on the 3D picture. */
export function withoutStage(act: HTMLElement, start: () => void) {
  const root = document.documentElement
  const check = () => { if (root.classList.contains('no-stage') && act.classList.contains('on')) start() }
  document.addEventListener('fusion:act', check)
  new MutationObserver(check).observe(root, { attributes: true, attributeFilter: ['class'] })
}

export interface Tag { readonly width: number; put(on: boolean, x: number, y: number): void }
/** A label over the picture. It is put with the left end of its middle line at a point of the window, and never leaves the window. */
export function tagger(element: HTMLElement): Tag {
  let width = 0
  const measure = () => { width = element.offsetWidth }
  new ResizeObserver(measure).observe(element)
  measure()
  return {
    get width() { return width },
    put(on, x, y) {
      element.classList.toggle('on', on)
      if (on) element.style.transform = `translate(${Math.max(20, Math.min(innerWidth - width - 20, x)).toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`
    }
  }
}

/** Tells which heights of the window the words cover at this moment. Only an upright window has words in front of the picture, and no label lies behind them. */
export function wordsCover(act: HTMLElement) {
  const boxes = innerWidth > innerHeight ? [] : [...act.querySelectorAll('.words')].map(block => block.getBoundingClientRect())
  return (y: number) => boxes.some(({ top, bottom }) => y > top - 16 && y < bottom + 30)
}

/** With reduced motion the picture stands still while the page scrolls. A new frame then lets the labels see where the words are. */
export function followWords(act: HTMLElement, director: Director) {
  if (director.still) addEventListener('scroll', () => { if (act.classList.contains('on')) director.wake() }, { passive: true })
}

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.act.strip'), rig = document.getElementById('rig')
  if (!act || !rig) return
  const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  const time = find<HTMLInputElement>('rig-time'), bias = find<HTMLInputElement>('rig-bias'), play = find<HTMLButtonElement>('rig-play')
  const car = tagger(act.querySelector<HTMLElement>('[data-tag=car]')!), light = tagger(act.querySelector<HTMLElement>('[data-tag=light]')!)
  const end = Number(rig.dataset.seconds)
  const value = (id: string, text: string) => { find(id).querySelector('b')!.textContent = text }

  let set: StripSet | undefined
  let t = end
  let playing = 0
  /** True once the experiment has run by itself or the reader has used a control. */
  let used = director.still

  function draw() {
    const b = bias.valueAsNumber, whole = `${Math.round(t)}`
    value('rig-t', whole)
    value('rig-v', fixed(velocityError(b, t), 2))
    value('rig-x', fixed(positionError(b, t), 1))
    find('rig-time-label').textContent = `${whole} s`
    find('rig-bias-label').textContent = `${fixed(b, 3)} m/s²`
    time.value = String(t)
    time.setAttribute('aria-valuetext', `${whole} seconds`)
    set?.show(t, b)
    director.wake()
  }
  function settle() {
    cancelAnimationFrame(playing)
    playing = 0
    const word = t >= end ? 'Replay' : 'Play', b = bias.valueAsNumber
    play.classList.remove('playing')
    play.querySelector('span')!.textContent = word
    play.setAttribute('aria-label', `${word} the drift`)
    find('rig-desc').textContent = `The true position stays at zero. With a bias of ${fixed(b, 3)} m/s² the estimated position is ${fixed(positionError(b, t), 1)} m away after ${Math.round(t)} s and moves at ${fixed(velocityError(b, t), 2)} m/s.`
  }
  function run(wait = 0) {
    if (t >= end) t = 0
    if (director.still) { t = end; draw(); settle(); return }
    draw()
    play.classList.add('playing')
    play.querySelector('span')!.textContent = 'Pause'
    play.setAttribute('aria-label', 'Pause the drift')
    let last = performance.now() + wait * 1000
    const step = (now: number) => {
      t = Math.min(end, t + Math.max(0, now - last) / 1000 * end / RUN)
      last = Math.max(last, now)
      draw()
      if (t >= end) settle()
      else playing = requestAnimationFrame(step)
    }
    playing = requestAnimationFrame(step)
  }
  /** Runs once by itself, when the act is on stage for the first time. */
  const first = () => { if (!used) { used = true; run(WAIT) } }

  play.addEventListener('click', () => { used = true; if (playing) settle(); else run() })
  time.addEventListener('input', () => { used = true; t = time.valueAsNumber; draw(); settle() })
  bias.addEventListener('input', () => { used = true; draw(); if (!playing) settle() })
  find('rig-reset').addEventListener('click', () => { used = true; bias.value = bias.defaultValue; t = end; draw(); settle() })
  withoutStage(act, first)

  let taken: Taken = { cover: [0, 0], aside: 0 }
  watchCover(act, rig, now => { taken = now; if (set) Object.assign(set, taken); director.wake() })
  followWords(act, director)
  director.ready<StripSet>('strip', built => { set = Object.assign(built, taken); draw() })
  director.frame('strip', ({ p }) => {
    if (!set) return
    if (p > 0.3) first()
    // The labels stay out of the way while the light is on the car and while the camera flies.
    const on = Math.abs(positionError(bias.valueAsNumber, t)) > APART && (p < 0.72 || p > 1.28)
    const covered = wordsCover(act)
    const at = director.project(set.anchors.car), left = director.project(set.anchors.left), right = director.project(set.anchors.right)
    const upright = innerWidth <= innerHeight, spare = right.x - left.x - light.width
    // The label of the light hangs inside a wide beam and beside a narrow one, on the side where the window has room.
    const inside = Math.min(1, Math.max(0, (spare - 16) / 50)), beside = upright ? left.x - 14 - light.width : right.x + 14
    const x = beside + (left.x + spare / 2 - beside) * inside
    if (p < 1) {
      car.put(on && !covered(at.y), at.x + 14, Math.max(TOP, at.y))
      light.put(on && !covered(right.y), x, Math.max(TOP, right.y))
      return
    }
    // In the second beat the beam leans in from the right, and the car is named on the left.
    const clear = Math.min(innerWidth - light.width - 20, Math.max(x, at.x + 14))
    car.put(on && !covered(at.y - 24), (upright ? at.x : Math.min(at.x, clear)) - 14 - car.width, at.y - 24)
    // An upright window has more room below the lit circle than above it.
    const foot = director.project(set.anchors.foot)
    if (upright) light.put(on && !covered(foot.y + 20), foot.x - light.width / 2, foot.y + 20)
    else light.put(on, clear, Math.max(TOP, right.y))
  })

  if (!used) t = 0
  draw()
  settle()
}
