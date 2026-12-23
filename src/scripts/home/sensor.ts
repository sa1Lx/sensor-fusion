// The sensor act. The reader turns the sensor by dragging or with the keyboard.
// The six numbers, the angles and the names in the picture follow it. The numbers
// come from the simulated sensor in src/sim, without noise. On a phone they can
// come from the real sensor inside it, and then the picture follows the phone.

import type { Area, SensorPoint, SensorSet } from '../../scenes/home/sensor.ts'
import * as o from '../../sim/orientation.ts'
import { measure } from '../../sim/signal.ts'
import { mayRead, readPhone, type PhoneReading } from '../phone.ts'
import type { Director } from './director.ts'

/** Degrees for one press of an arrow key. */
const STEP = 6
/** Room between a name and the white rod, for the longest value beside a name, and between two names, px. */
const GAP = 28, VALUE = 124, APART = [24, 30]
/** A name keeps this far from the header and from the sides of the window, px. */
const TOP = 20, EDGE = 18
/** A drag that rests for this long before it ends lets the sensor stay where it is, ms. */
const REST = 90
/** Time between two values from a phone, ms. Ten a second can still be read. */
const BEAT = 100
/** What the page says about the sensor in the reader's phone or tablet. */
const phrases = (thing: string) => ({
  on: `These six numbers now come from the sensor in this ${thing}. Lay it on a table: the table pushes up, and z reads about 9.8 m/s². Then tilt it. The browser rounds the readings, and they never leave this ${thing}.`,
  denied: `This ${thing} keeps its sensor to itself. You can still drag the model.`,
  silent: 'This browser gives no readings. You can still drag the model.'
})

const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** A true minus sign, and none in front of a zero. */
const signed = (value: number, digits: number) => `${value < -0.5 * 10 ** -digits ? '\u2212' : ''}${Math.abs(value).toFixed(digits)}`
const degrees = (radians: number) => `${signed(radians * o.DEG, 1)}°`
const write = (element: Element, text: string) => { if (element.textContent !== text) element.textContent = text }

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.act.sensor')
  const handle = act?.querySelector<HTMLElement>('#imu')
  const desk = act?.querySelector<HTMLElement>('.hud')
  const conventions = act?.querySelector<HTMLDetailsElement>('.conventions')
  const pose = act?.querySelector<HTMLElement>('.pose')
  if (!act || !handle || !desk || !conventions || !pose) return

  const cells = (...ids: string[]) => ids.map(id => act.querySelector<HTMLElement>(`#${id}`)!)
  const angles = cells('hud-yaw', 'hud-pitch', 'hud-roll')
  const components = cells('hud-fx', 'hud-fy', 'hud-fz')
  const force = cells('m-fx', 'm-fy', 'm-fz'), rate = cells('m-wx', 'm-wy', 'm-wz')
  const [say, note, phone] = cells('imu-say', 'imu-note', 'hud-phone')
  /** The length of the force: at the white rod, and below the angles in a small window. */
  const pull = [act.querySelector<HTMLElement>('.tip[data-tip=f] span')!, ...cells('hud-f')]
  const tips = [...act.querySelectorAll<HTMLElement>('.tip')].map(element => ({ element, point: element.dataset.tip as SensorPoint, side: 1 }))
  const leaders = act.querySelectorAll('.leaders g')
  const parts = [...act.querySelectorAll<HTMLElement>('.part')].map((element, i) => ({
    element, point: element.dataset.part as SensorPoint, line: leaders[i].children[0], dot: leaders[i].children[1]
  }))

  let set: SensorSet | undefined
  const waiting: ((set: SensorSet) => void)[] = []
  /** Does it now, or as soon as the set has been built. */
  const ask = (what: (set: SensorSet) => void) => { if (set) what(set); else waiting.push(what) }

  const switches = cells('hud-axes', 'hud-gravity')
  const flip = (button: HTMLElement) => set?.show(button.id === 'hud-axes' ? 'axes' : 'force', button.getAttribute('aria-pressed') === 'true')

  // ----- Room for the sensor -----
  const beats = [...act.querySelectorAll<HTMLElement>('[data-beat]')].map(beat => ({ beat, words: beat.querySelector('.words')! }))
  const header = document.querySelector('.bar')
  /** What has a fixed place in the window: the header, the words on the left, the desk and the block of angles. Measured again only when the window changes. */
  let fixed = { of: '', head: 0, words: 0, desk: 0, left: 0, right: 0, top: 0, bottom: 0 }
  function places() {
    const of = `${innerWidth} ${innerHeight} ${act!.className}`
    if (fixed.of !== of) {
      const { left, right, top, bottom } = pose!.getBoundingClientRect()
      fixed = { of, left, right, top, bottom, head: header?.getBoundingClientRect().height ?? 0, words: beats[0].words.getBoundingClientRect().right, desk: desk!.getBoundingClientRect().top }
    }
    return fixed
  }
  /** A phone on its side. The same limits stand in src/styles/home/sensor.css. */
  const low = (width: number, height: number) => width > height && width <= 1180 && height <= 520
  /** The least height of the room in an upright window, px. A still picture gets more, because it does not make way for the words. The styles count on 28 percent. */
  const strip = () => director.still ? innerHeight * 0.28 : Math.max(118, innerHeight * 0.17)
  const room = (open: boolean): Area => {
    const width = innerWidth, height = innerHeight, at = places()
    if (width > height) {
      const flat = low(width, height), left = at.words + (flat ? 24 : 44), top = at.head + (flat ? 28 : 48)
      if (open) return [left, top, at.right - (flat ? 118 : 186), height - (flat ? 16 : 44)]
      const bottom = at.desk - 16, all: Area = [left, top, at.right, bottom]
      // The white rod stands a little to the right of the middle. Where it would meet the angles, the sensor goes below them or to their left, whichever leaves it larger.
      if ((left + at.right) / 2 < at.left - 60) return all
      const below: Area = [left, at.bottom + 40, at.right, bottom]
      // The rod and its name need room between the middle and the angles, more of it for a larger sensor.
      const beside: Area = [left, top, left + Math.min((2 * (at.left - left) - 56) / 1.17, Math.max(at.left - 12 - left, bottom - top)), bottom]
      const size = ([x0, y0, x1, y1]: Area) => Math.min(x1 - x0, y1 - y0)
      return size(below) > size(beside) ? below : beside
    }
    const least = strip(), most = height * 0.4, from = at.head + 48
    const [first, second] = beats.map(({ beat, words }) => {
      const box = words.getBoundingClientRect()
      // With reduced motion the picture does not follow the page. It is composed for a beat that begins at the top of the window.
      const shift = director.still ? beat.getBoundingClientRect().top : 0
      return { top: box.top - shift, bottom: box.bottom - shift }
    })
    // The right side belongs to the angles, and later to the names of the parts.
    if (!open) return [width * 0.06, from, width * 0.66, Math.min(from + most, Math.max(from + least, first.top - 18))]
    // The open sensor comes out below the first words and rises with the page until the second words stand under it.
    const top = director.still ? from : Math.min(height * 0.44, Math.max(from, first.bottom + 90))
    return [width * 0.06, top, width * 0.94 - 118, Math.min(top + most, Math.max(top + least, second.top - 18))]
  }

  if (director.still) {
    const look = () => act.classList.toggle('early', act.getBoundingClientRect().top > 60)
    addEventListener('scroll', look, { passive: true })
    look()
  }

  // ----- Numbers -----
  let before = o.identity(), turning: o.Vec3 = [0, 0, 0], clock = 0, calm = 0
  function print(f: o.Vec3, digits: number, w: o.Vec3, q: o.Quat) {
    f.forEach((value, i) => { write(force[i], signed(value, digits)); write(components[i], signed(value, digits)) })
    w.forEach((value, i) => write(rate[i], signed(value, 2)))
    const { yaw, pitch, roll } = o.toEuler(q)
    ;[yaw, pitch, roll].forEach((value, i) => write(angles[i], degrees(value)))
  }
  function read(q: o.Quat, dt: number) {
    // With reduced motion time stands still in the picture. A hand that turns the sensor has a rate all the same.
    if (director.still) { const now = performance.now(); dt = drag ? Math.min(0.1, (now - clock) / 1000) : 0; clock = now }
    const { f, w } = measure(before, q, dt, 0), moving = w.some(Boolean)
    before = q
    // A hand moves in small jerks. Smoothing over a few frames keeps the digits readable.
    const keep = director.still && !moving ? 0 : 0.7
    turning = [lerp(w[0], turning[0], keep), lerp(w[1], turning[1], keep), lerp(w[2], turning[2], keep)]
    print(f, 2, turning, q)
    // No frame follows when the hand pauses, so ask for one that shows the rest.
    clearTimeout(calm)
    if (director.still && moving) calm = window.setTimeout(director.wake, 80)
  }

  // ----- Names in the picture -----
  const move = (element: HTMLElement, x: number, y: number) => { element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }
  function nameTips({ state, points }: SensorSet, width: number) {
    const block = places(), top = director.project(points.f), placed: { x: number; y: number }[] = []
    for (const tip of tips) {
      const { element, point } = tip
      const alpha = point === 'f' ? state.force : state.axes * state.seen[point as 'x' | 'y' | 'z']
      element.style.opacity = alpha.toFixed(2)
      if (alpha < 0.01) continue
      let { x, y } = director.project(points[point])
      y = Math.max(block.head + TOP, y)
      if (point !== 'f') {
        // A name stays on its own side of the white rod, with its value on the far side. It changes sides only when it is well past.
        if (state.force > 0.01) {
          if ((x - top.x) * tip.side < -8) tip.side *= -1
          if (y > top.y - 24) x = tip.side < 0 ? Math.min(x, top.x - GAP) : Math.max(x, top.x + GAP)
        }
        // Two rods can point the same way in the picture. Then the later name steps aside, away from the white rod.
        for (const other of placed) if (Math.abs(other.x - x) < APART[0] && Math.abs(other.y - y) < APART[1]) x = other.x + tip.side * APART[0]
        placed.push({ x, y })
      }
      // The edge of the window and the angles come first. Larger windows show a value beside each name, which needs room too.
      x = Math.min(width - EDGE, Math.max(EDGE, x))
      const need = point !== 'f' && tip.side > 0 && width > 1180 ? 82 : 18
      if (x > block.left - need && y > block.top - 18 && y < block.bottom + 14) {
        if (x < block.left + 44) x = block.left - need
        else if (point !== 'f') y = block.bottom + 14
        // A hard shake can throw the white rod across the angles. Its name would be lost there, and its length stands among them anyway.
        else { element.style.opacity = '0'; continue }
      }
      if (point === 'f') tip.side = x + VALUE > block.left && y + 18 > block.top && y - 18 < block.bottom ? -1 : 1
      element.classList.toggle('left', tip.side < 0)
      move(element, x, y)
    }
    for (const cell of components) cell.style.opacity = state.force.toFixed(2)
  }
  function nameParts({ points }: SensorSet, alpha: number, width: number, tall: number) {
    for (const { element, line } of parts) element.style.opacity = line.parentElement!.style.opacity = alpha.toFixed(2)
    if (alpha < 0.01) return
    const flat = low(width, tall), tight = flat || width <= tall
    const placed = parts.map(part => ({ ...part, ...director.project(points[part.point]) }))
    const column = Math.max(...placed.map(part => part.x)) + (tight ? 16 : 44)
    // The connectors look away from the column, and their name hangs below them. In an upright window it has to clear the base, half as far down as the lid is up.
    const height = (name: SensorPoint) => placed.find(part => part.point === name)!.y
    const hang = flat ? 50 : tight ? (height('base') - height('lid')) / 2 : 96
    let last = -Infinity
    for (const { element, point, line, dot, x, y } of placed.sort((a, b) => a.y - b.y)) {
      dot.setAttribute('cx', x.toFixed(1))
      dot.setAttribute('cy', y.toFixed(1))
      if (point === 'connector') {
        const under = y + hang
        line.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}V${(under - 15).toFixed(1)}`)
        move(element, x - 10, under)
        continue
      }
      const at = Math.max(y, last + (tight ? 26 : 50))
      last = at
      line.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}L${(column - (tight ? 14 : 26)).toFixed(1)} ${at.toFixed(1)}H${(column - 8).toFixed(1)}`)
      move(element, column, at)
    }
  }

  director.ready<SensorSet>('sensor', built => {
    set = built
    set.room = room
    before = built.orientation()
    turning = [0, 0, 0]
    for (const button of switches) flip(button)
    for (const what of waiting.splice(0)) what(built)
  })
  director.frame('sensor', ({ p, dt, width, height }) => {
    if (!set) return
    if (!last) read(set.orientation(), dt)
    nameTips(set, width)
    nameParts(set, smooth(set.state.open, 0.6, 1) * (1 - smooth(p, 1.6, 1.68)), width, height)
    // The sensor can be turned while it stands whole in front of the reader.
    const near = p > 0.42 && p < 0.88
    if (near === act.classList.contains('near')) return
    act.classList.toggle('near', near)
    desk.inert = !near
    if (!near) conventions.open = false
  })

  // ----- For screen readers -----
  let soon = 0
  /** Says something now. Whatever was still waiting to be said is out of date. */
  const speak = (line: string) => { clearTimeout(soon); say.textContent = line }
  /** Tells where the sensor has come to rest. */
  const announce = () => {
    clearTimeout(soon)
    soon = window.setTimeout(() => {
      const [yaw, pitch, roll] = angles.map(cell => cell.textContent), [x, y, z] = force.map(cell => cell.textContent)
      speak(`Yaw ${yaw}, pitch ${pitch}, roll ${roll}. Specific force x ${x}, y ${y}, z ${z} metres per second squared.`)
    }, 1000)
  }

  // ----- The reader's own phone -----
  /** The last reading while the numbers come from the phone, and the turn that makes the way it points straight ahead. */
  let last: PhoneReading | undefined, ahead = o.identity(), written = 0
  let stop: (() => void) | undefined, asked = false
  const model = { note: note.textContent, pull: pull[0].textContent }
  const thing = Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet', text = phrases(thing)
  const tell = (line: string) => { note.textContent = line; speak(line) }

  const behavior = director.still ? 'auto' : 'smooth'
  function use(reading: PhoneReading) {
    // The phone keeps reading while the reader is elsewhere on the page. Nothing is done with it there.
    if (!set || !act!.classList.contains('on')) return
    if (!last) {
      act!.classList.add('own')
      tell(text.on)
      // On a phone the words may cover the picture by now. Go back to where the model and its numbers are both in sight.
      const covered = places().head + 48 + strip() + 18 - beats[0].words.getBoundingClientRect().top
      if (innerWidth <= innerHeight && covered > 0) scrollBy({ top: -covered, behavior })
    }
    last = reading
    const q = o.multiply(ahead, reading.q), now = performance.now()
    set.follow({ q, f: reading.f })
    if (now - written < BEAT) return
    written = now
    print(reading.f, 1, reading.w, q)
    for (const cell of pull) write(cell, `${Math.hypot(...reading.f).toFixed(1)} m/s²`)
  }
  /** The model takes over again and settles back to rest. */
  function part() {
    stop?.()
    stop = last = undefined
    ahead = o.identity()
    act!.classList.remove('own')
    phone.setAttribute('aria-pressed', 'false')
    note.textContent = model.note
    for (const cell of pull) cell.textContent = model.pull
    speak('The six numbers come from the model again.')
    if (!set) return
    before = set.orientation()
    turning = [0, 0, 0]
    set.follow(null)
  }
  async function meet() {
    if (asked) return
    if (stop) return part()
    asked = true
    phone.setAttribute('aria-pressed', 'true')
    const answer = await readPhone(use)
    asked = false
    if (typeof answer === 'function') { stop = answer; return }
    phone.setAttribute('aria-pressed', 'false')
    tell(text[answer])
    note.scrollIntoView({ block: 'nearest', behavior })
  }
  /** Alpha of the browser: like yaw, but it keeps its value when the phone leans over past the vertical. */
  const heading = (q: o.Quat) => o.toEuler(q).yaw + (o.rotate(q, [0, 0, 1])[2] < 0 ? Math.PI : 0)
  if (mayRead()) {
    phone.lastChild!.textContent = `Use this ${thing}`
    phone.hidden = false
    phone.addEventListener('click', () => void meet())
  }

  // ----- Hands -----
  let drag: { id: number; x: number; y: number; at: number } | null = null
  handle.addEventListener('pointerdown', event => {
    if (!set || drag || last || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp }
    handle.setPointerCapture(event.pointerId)
    set.grab()
  })
  handle.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return
    set?.drag(event.clientX - drag.x, event.clientY - drag.y, (event.timeStamp - drag.at) / 1000)
    drag = { id: drag.id, x: event.clientX, y: event.clientY, at: event.timeStamp }
  })
  const drop = (event: PointerEvent) => {
    if (event.pointerId !== drag?.id) return
    const coast = event.type === 'pointerup' && event.timeStamp - drag.at < REST
    drag = null
    set?.release(coast)
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) handle.addEventListener(type, drop)

  const reset = () => {
    if (last) {
      ahead = o.fromAxisAngle([0, 0, 1], (screen.orientation?.angle ?? 0) / o.DEG - heading(last.q))
      speak(`The ${thing} now points straight ahead.`)
      return
    }
    ask(set => set.reset())
    announce()
  }
  handle.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const turns: Record<string, [yaw: number, pitch: number, roll: number]> = {
      ArrowLeft: event.shiftKey ? [0, 0, -STEP] : [-STEP, 0, 0],
      ArrowRight: event.shiftKey ? [0, 0, STEP] : [STEP, 0, 0],
      ArrowUp: [0, -STEP, 0],
      ArrowDown: [0, STEP, 0]
    }
    const turn = turns[event.key]
    if (turn) { if (!last) { ask(set => set.nudge(...turn)); announce() } }
    else if (event.key === 'Home') reset()
    else return
    event.preventDefault()
  })
  // The keyboard can arrive here before the picture has got to the sensor.
  handle.addEventListener('focus', () => requestAnimationFrame(() => {
    if (handle.matches(':focus-visible') && !act.classList.contains('near')) act.querySelector('#measurements')?.scrollIntoView()
  }))

  // ----- Desk -----
  for (const button of switches) {
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'))
      flip(button)
    })
  }
  desk.querySelector('#hud-reset')?.addEventListener('click', reset)
  document.addEventListener('pointerdown', event => { if (!conventions.contains(event.target as Node)) conventions.open = false })
  conventions.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !conventions.open) return
    conventions.open = false
    conventions.querySelector('summary')?.focus()
  })
}
