// The planned sensors. The list, the flags on the car and the picture follow one
// choice. The names are real links, so the list works without any of this.

import type { MapSet, SensorKey } from '../../scenes/home/map.ts'
import type { Director } from './director.ts'

/** How long the pointer has to rest on a name before the camera leaves, in milliseconds. Passing over a name does nothing. */
const REST = 140
/** Radians for each pixel of a drag, and for each press of an arrow key. */
const DRAG = 0.0055
const STEP = 0.22
/** Two flags never stand closer than this, in pixels, so that a finger can always hit the right one. */
const APART = 46
/** The same from line to line where their names would run into each other. */
const LINE = 30
/** Height of a flag over its sensor in pixels: on a small screen, on a large one, and up close, where it has to leave the sensor free. */
const STEM = { small: 26, large: 38, close: 120 }

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.sensor-map')
  const handle = act?.querySelector<HTMLElement>('.handle')
  const lead = act?.querySelector<HTMLElement>('.car-lead')
  const panel = act?.querySelector<HTMLElement>('.car-panel')
  const xray = act?.querySelector<HTMLButtonElement>('.car-xray')
  const reset = act?.querySelector<HTMLButtonElement>('.car-reset')
  if (!act || !handle || !lead || !panel || !xray || !reset) return

  const sensors = [...act.querySelectorAll<HTMLAnchorElement>('.sensors a[data-sensor]')].map(link => {
    const key = link.dataset.sensor as SensorKey
    const mark = act.querySelector<HTMLButtonElement>(`[data-spot="${key}"]`)!
    return {
      key, link, mark, item: link.parentElement!, name: mark.querySelector('span')!,
      note: link.parentElement!.querySelector('p')?.textContent ?? '',
      // The flag in the window: its place, the point it marks, its height, what it is lifted above that, the width of its name and how much of it shows.
      flag: { x: 0, y: 0, foot: 0, last: 0, stem: STEM.large, lift: 0, wide: 0, shows: 1, seen: false }
    }
  })
  type Flag = (typeof sensors)[number]['flag']

  let set: MapSet | undefined
  let chosen: SensorKey | null = null
  /** True when the pointer chose the sensor by resting on it. The click that follows confirms the choice and does not undo it. */
  let rested = false
  let timer = 0
  /** The sensor the pointer rests on, until the time is up. */
  let pending: SensorKey | null = null
  /** True while the page ends on the whole car. Nothing can be chosen there. */
  let ending = false

  function choose(key: SensorKey | null, byRest = false) {
    forget()
    rested = byRest
    chosen = key
    set?.choose(key)
    act!.classList.toggle('chosen', key !== null)
    panel!.hidden = key === null
    lead!.hidden = key !== null
    for (const sensor of sensors) {
      const on = sensor.key === key
      sensor.item.classList.toggle('on', on)
      sensor.mark.setAttribute('aria-pressed', String(on))
      if (!on) continue
      panel!.querySelector('p')!.textContent = sensor.note
      panel!.querySelector('a')!.href = sensor.link.href
    }
  }
  function forget() { clearTimeout(timer); pending = null }

  // Names scroll and flags move under a resting pointer. Only a pointer that has moved itself chooses one.
  let lastX = -1, lastY = -1
  addEventListener('pointermove', event => { lastX = event.clientX; lastY = event.clientY }, { passive: true })
  const rest = (event: PointerEvent, key: SensorKey) => {
    if (event.pointerType !== 'mouse' || chosen === key || pending === key || (event.clientX === lastX && event.clientY === lastY)) return
    forget()
    pending = key
    timer = window.setTimeout(() => choose(key, true), REST)
  }

  for (const { key, link, mark } of sensors) {
    let touched = false
    link.addEventListener('pointermove', event => rest(event, key))
    link.addEventListener('pointerleave', forget)
    link.addEventListener('focus', () => { if (link.matches(':focus-visible')) choose(key) })
    // A tap on a phone shows the sensor on the car. The next tap follows the link.
    link.addEventListener('pointerdown', event => { touched = event.pointerType !== 'mouse' && chosen !== key && !ending })
    link.addEventListener('click', event => { if (touched && set) { event.preventDefault(); choose(key) } touched = false })

    mark.addEventListener('pointermove', event => { if (chosen === null) rest(event, key) })
    mark.addEventListener('pointerleave', forget)
    mark.addEventListener('focus', () => { if (mark.matches(':focus-visible')) choose(key) })
    mark.addEventListener('click', () => { if (chosen === key && rested) rested = false; else choose(chosen === key ? null : key) })
  }

  // Turning the car. A press that does not move chooses the sensor under it, or gives the whole car back.
  let from: { x: number; y: number; at: number; far: number; speed: number } | undefined
  handle.addEventListener('pointerdown', event => {
    if (event.button || !set) return
    handle.setPointerCapture(event.pointerId)
    from = { x: event.clientX, y: event.clientY, at: event.timeStamp, far: 0, speed: 0 }
    set.grab(true)
  })
  handle.addEventListener('pointermove', event => {
    if (!from) return
    const dx = event.clientX - from.x, dy = event.clientY - from.y
    const dt = Math.max(8, event.timeStamp - from.at) / 1000
    set?.turn(-dx * DRAG, event.pointerType === 'mouse' ? dy * DRAG * 0.6 : 0)
    from = { x: event.clientX, y: event.clientY, at: event.timeStamp, far: from.far + Math.abs(dx) + Math.abs(dy), speed: from.speed * 0.6 - (dx * DRAG / dt) * 0.4 }
  })
  const drop = (event: PointerEvent) => {
    if (!from) return
    const { far, at, speed } = from
    from = undefined
    set?.grab(false, event.timeStamp - at < 60 ? speed : 0)
    if (event.type !== 'pointerup' || far >= 5) return
    const away = ({ flag }: { flag: Flag }) => flag.seen ? Math.hypot(flag.x - event.clientX, flag.foot - event.clientY) : Infinity
    const under = sensors.reduce((best, sensor) => away(sensor) < away(best) ? sensor : best)
    choose(chosen === null && away(under) < 34 ? under.key : null)
  }
  handle.addEventListener('pointerup', drop)
  handle.addEventListener('pointercancel', drop)
  handle.addEventListener('keydown', event => {
    const step = ({ ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP / 2], ArrowDown: [0, -STEP / 2] } as Record<string, [number, number]>)[event.key]
    if (step) { event.preventDefault(); set?.turn(...step) }
    else if (event.key === 'Home') { event.preventDefault(); clear() }
  })
  // The pointer can choose without moving the focus here, so the key counts wherever the focus is.
  addEventListener('keydown', event => { if (event.key === 'Escape' && chosen !== null) choose(null) })

  /** The X-ray view is a switch of its own. It works for the whole car and close to a sensor. */
  const look = (through: boolean) => { set?.xray(through); xray.setAttribute('aria-pressed', String(through)) }
  const seesThrough = () => xray.getAttribute('aria-pressed') === 'true'
  xray.addEventListener('click', () => look(!seesThrough()))
  function clear() {
    choose(null)
    look(false)
    set?.reset()
  }
  reset.addEventListener('click', clear)

  /** What the header and the footer leave free at the very end of the page. */
  const bar = document.querySelector<HTMLElement>('.bar'), footer = document.querySelector<HTMLElement>('.site-footer')
  function measure() {
    set?.room((bar?.offsetHeight ?? 0) / innerHeight, 1 - (footer?.offsetHeight ?? 0) / innerHeight)
    for (const { flag, name } of sensors) flag.wide = name.offsetWidth
  }
  addEventListener('resize', measure)

  /** For two flags that are close to each other: does the first one stand above the second? They keep their order until they
      have parted again, so a turning car never makes them jump over each other. */
  const over = new Map<number, boolean>()
  /** Lifts flags until none stands on another one or on its name. */
  function spread(flags: Flag[]) {
    for (let round = 0; round < flags.length; round++) for (let i = 1; i < flags.length; i++) for (let j = 0; j < i; j++) {
      const a = flags[i], b = flags[j], pair = i * 8 + j, across = Math.abs(a.x - b.x)
      // Pixels that the two flags with their names share across the window. It starts to count before they touch.
      const shared = a.wide || b.wide ? Math.min(a.x + a.wide, b.x + b.wide) + 30 + LINE - Math.max(a.x, b.x) : 0
      if (!a.seen || !b.seen || (across >= APART && shared <= 0)) { over.delete(pair); continue }
      // In the very first picture no flag has a place yet, so the place it asks for decides.
      const first = over.get(pair) ?? (a.last === b.last ? a.y < b.y : a.last < b.last)
      over.set(pair, first)
      const [high, low] = first ? [a, b] : [b, a]
      high.y = Math.min(high.y, low.y - Math.max(Math.sqrt(Math.max(0, APART ** 2 - across ** 2)), Math.min(LINE, Math.max(0, shared))))
    }
  }

  director.ready<MapSet>('map', built => {
    set = built
    measure()
    set.xray(seesThrough())
    set.choose(chosen)
    act.classList.add('ready')
  })
  director.frame('map', frame => {
    if (!set) return
    const ease = frame.dt ? 1 - Math.exp(-frame.dt * 7) : 1
    for (const { key, flag } of sensors) {
      const at = director.project(set.point(key)), own = chosen === key
      flag.stem += ((own ? STEM.close : frame.width <= 760 ? STEM.small : STEM.large) - flag.stem) * ease
      flag.shows += ((own || chosen === null ? 1 : 0) - flag.shows) * ease
      flag.seen = at.visible && flag.shows > 0.02
      // A lifted flag sinks back slowly once it has room.
      flag.lift -= flag.lift * ease
      flag.x = at.x; flag.foot = at.y; flag.y = at.y - flag.stem - flag.lift
    }
    spread(sensors.map(({ flag }) => flag))
    for (const { key, mark, flag } of sensors) {
      const light = set.shown(key), level = flag.seen ? light * flag.shows : 0
      flag.last = flag.y
      flag.lift = flag.foot - flag.y - flag.stem
      mark.style.transform = `translate3d(${flag.x.toFixed(1)}px, ${flag.y.toFixed(1)}px, 0)`
      mark.style.setProperty('--stem', `${(flag.foot - flag.y).toFixed(1)}px`)
      mark.style.opacity = level.toFixed(2)
      // A flag that stands back stays within reach of the keyboard, but not in the way of the pointer.
      mark.style.pointerEvents = level > 0.4 ? '' : 'none'
      mark.style.visibility = light > 0.05 ? '' : 'hidden'
    }
    // The ending shows the whole car.
    ending = frame.p > 0.8
    if (chosen !== null && ending) choose(null)
  })
  document.addEventListener('fusion:act', event => {
    if (chosen !== null && (event as CustomEvent<{ act: string }>).detail.act !== 'map') choose(null)
  })
}
