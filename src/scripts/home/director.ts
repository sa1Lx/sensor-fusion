// Decides what is on stage. The homepage is a column of acts. Each act names a
// set and holds one or more beats of text. Scrolling is native: this file only
// reads where the page is, and turns that into a set, a progress and a dimmer.

import type { Vector3 } from 'three'
import type { CreateSet, Frame, ScreenPoint, Stage, StageSet } from '../../scenes/rig/stage.ts'

export interface Director {
  /** True with reduced motion. */
  readonly still: boolean
  /** Runs each time the set has been built. Never runs without WebGL, so the page has to work before it. */
  ready<T extends StageSet>(name: string, use: (set: T) => void): void
  /** Runs after each drawn frame while the set is on stage. */
  frame(name: string, draw: (frame: Frame) => void): void
  /** Where a point of the set on stage appears, in CSS pixels from the top left of the window. */
  project(point: Vector3): ScreenPoint
  /** Ask for another frame after changing the set. */
  wake(): void
}

interface Act { name: string; label: string; from: number; top: number; bottom: number; beats: { top: number; height: number }[]; element: HTMLElement; items: HTMLElement[] }

const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export function direct(sets: Record<string, () => Promise<CreateSet>>, parts: ((director: Director) => void)[]) {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')
  const root = document.documentElement
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const onReady = new Map<string, ((set: never) => void)[]>()
  const onFrame = new Map<string, ((frame: Frame) => void)[]>()
  let stage: Stage | undefined
  let acts: Act[] = []
  let active = ''

  const push = <T>(map: Map<string, T[]>, name: string, item: T) => { map.set(name, [...(map.get(name) ?? []), item]) }
  const director: Director = {
    still,
    ready(name, use) { push(onReady, name, use as (set: never) => void); const set = stage?.get(name); if (set) use(set as never) },
    frame(name, draw) { push(onFrame, name, draw) },
    project: point => stage?.project(point) ?? { x: 0, y: 0, visible: false },
    wake: () => stage?.wake()
  }
  for (const part of parts) {
    try { part(director) } catch (error) { console.error(error) }
  }

  function measure() {
    acts = [...document.querySelectorAll<HTMLElement>('.act[data-set]')].map(element => {
      const box = element.getBoundingClientRect()
      const items = [...element.querySelectorAll<HTMLElement>('[data-beat]')]
      return {
        name: element.dataset.set!, label: element.dataset.label ?? '', from: Number(element.dataset.from ?? 0), element, items,
        top: box.top + scrollY, bottom: box.bottom + scrollY,
        beats: items.map(beat => { const b = beat.getBoundingClientRect(); return { top: b.top + scrollY, height: b.height } })
      }
    })
    follow()
  }

  /** The act under the middle of the window is on stage. The lights are down where one act gives way to another. */
  function follow() {
    if (!acts.length) return
    const view = innerHeight, middle = scrollY + view / 2
    let index = acts.findIndex(act => middle < act.bottom)
    if (index < 0) index = acts.length - 1
    const act = acts[index], before = acts[index - 1], after = acts[index + 1]
    let p = 0
    act.beats.forEach((beat, i) => { if (middle >= beat.top) p = i + Math.min(1, (middle - beat.top) / beat.height) })
    if (still) p = Math.min(act.beats.length - 1, Math.floor(p)) + 0.5
    let level = 1
    if (!still) {
      if (before && before.name !== act.name) level = Math.min(level, smooth((middle - act.top) / view, 0.03, 0.34))
      if (after && after.name !== act.name) level = Math.min(level, smooth((act.bottom - middle) / view, 0.03, 0.34))
    }
    const beat = act.items[Math.min(act.items.length - 1, Math.floor(p))]
    const mark = act.name + (beat?.id ?? '')
    if (mark !== active) {
      active = mark
      root.dataset.act = act.name
      root.dataset.beat = beat?.id ?? ''
      canvas?.setAttribute('aria-label', act.label)
      for (const other of acts) other.element.classList.toggle('on', other === act)
      document.dispatchEvent(new CustomEvent('fusion:act', { detail: { act: act.name, beat: beat?.id ?? '' } }))
    }
    stage?.cue(act.name, act.from + p, level)
    // Stop drawing once the footer has covered the picture.
    stage?.setActive(!document.hidden && scrollY < acts.at(-1)!.bottom)
  }

  let queued = false
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; follow() }) } }
  addEventListener('scroll', request, { passive: true })
  document.addEventListener('visibilitychange', request)
  new ResizeObserver(measure).observe(document.body)
  addEventListener('resize', measure)
  measure()

  /** Without WebGL, or after the graphics card has dropped the page, each act shows a still in place of the picture. */
  function fallback() {
    const held = acts.flatMap(act => act.items).find(beat => beat.getBoundingClientRect().bottom > innerHeight / 2)
    const top = held?.getBoundingClientRect().top ?? 0
    root.classList.remove('live')
    root.classList.add('no-stage')
    stage?.dispose()
    stage = undefined
    // Some acts are shorter without the picture. Keep the reader at the same words, or where the link points.
    if (held?.id && location.hash === '#' + held.id) held.scrollIntoView({ behavior: 'instant' })
    else if (held) scrollBy({ top: held.getBoundingClientRect().top - top, behavior: 'instant' })
    const tall = matchMedia('(max-width: 760px), (max-aspect-ratio: 1/1)').matches
    for (const image of document.querySelectorAll<HTMLImageElement>('.still[data-wide]')) {
      image.addEventListener('load', () => image.closest('.act')?.classList.add('has-still'), { once: true })
      image.loading = 'lazy'
      image.src = (tall ? image.dataset.tall : image.dataset.wide)!
      image.hidden = false
    }
  }
  async function open() {
    if (!canvas) return
    try {
      const rig = await import('../../scenes/rig/stage.ts')
      const context = rig.openContext(canvas)
      if (!context) return fallback()
      stage = rig.createStage({
        canvas, context, still,
        onShow: () => root.classList.add('live'),
        onFrame: (name, frame) => { for (const draw of onFrame.get(name) ?? []) draw(frame) },
        onBuilt: (name, set) => { for (const use of onReady.get(name) ?? []) use(set as never) },
        onLost: fallback
      })
      for (const [name, load] of Object.entries(sets)) stage.add(name, load)
      ;(window as unknown as { __stage?: Stage }).__stage = stage
      follow()
      const order = [...new Set(acts.map(act => act.name))]
      await stage.prepare(order[0])
      // Let the lamps come up undisturbed. Then build the other sets one by one, or at once if the reader moves on.
      await new Promise<void>(resolve => { setTimeout(resolve, 3400); addEventListener('scroll', () => resolve(), { once: true, passive: true }) })
      const idle = () => new Promise<void>(resolve => 'requestIdleCallback' in window ? requestIdleCallback(() => resolve(), { timeout: 2500 }) : setTimeout(resolve, 400))
      for (const name of order) { await idle(); await stage?.prepare(name).catch(error => { console.error(`Set ${name} failed`, error) }) }
    } catch (error) {
      console.warn('The stage is not available', error)
      fallback()
    }
  }
  if (document.readyState === 'complete') void open()
  else addEventListener('load', () => void open(), { once: true })
}
