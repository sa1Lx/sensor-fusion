// Two small lights on the pointer. Blue is an inertial reading of its position:
// smooth, a little ahead, and it drifts off when the hand stops. Yellow is a
// counted reading: always a little late. A Kalman filter in src/sim/pointer.ts
// fuses them, so when the hand rests they meet, their light adds up to white, and
// the dot goes out. The cursor shows on every page what the site is about.
//
// The system pointer is never hidden and stays exact. site.ts loads this file
// after the page, for a mouse only, and never under reduced motion.
//
// The lights stay away from words. Over a control they stand at its two sides
// like its two shadows, and a press snaps them together. Over a picture that can
// be dragged they wait to the left and right of the pointer. An element can
// choose with data-cursor="drag", "text", "free" or "none".

import { advance, createPointer, fix, settled, spread, squeeze, start } from '../sim/pointer.ts'

type Mode = 'free' | 'control' | 'drag' | 'text' | 'none'

/** A text field, another document, or a dialog that lies above this layer. */
const NONE = 'dialog, iframe, video, textarea, [contenteditable=""], [contenteditable="true"], [data-cursor="none"], '
  + 'input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit], [type=reset])'
const CONTROL = 'a[href], button, summary, label, select, input, [role="button"]'
const DRAG = '.handle, [data-cursor="drag"]'
const FREE = '[data-cursor="free"]'
/** Things to read: words, equations, tables and charts. */
const TEXT = 'p, li, dl, table, pre, blockquote, figcaption, legend, output, h1, h2, h3, h4, h5, h6, .katex, svg[role="img"], .words, .desk, [data-cursor="text"]'
/** Words that let the pointer through to the picture behind them. They have to be found by their boxes. */
const THROUGH = '.lesson-title > *'

/** Words closer than this to the pointer keep the lights out, px. Wide enough to bridge the gap between two paragraphs. */
const BESIDE = 40, ABOVE = 72
/** The inertial light runs ahead by this many seconds of its own velocity. A screen shows a frame about that late. */
const LEAD = 0.05
/** The counted light slides to each new report instead of jumping there. Time constant in s. */
const SLIDE = 0.04
/** Farthest distance of each light from the pointer, px. */
const AHEAD = 34, BEHIND = 24
/** Distance to each side over a picture that can be dragged, px. */
const PARTED = 23
/** Room between a light at the side of a control and the words inside the control, px. */
const AIR = 9
/** A resting pointer has to move this far before the lights come back, px. */
const NUDGE = 3
/** While the pointer moves over one element, look at its surroundings this often, ms. */
const LOOK = 100

let running = false

export function initCursor(): void {
  const mouse = matchMedia('(hover: hover) and (pointer: fine)'), calm = matchMedia('(prefers-reduced-motion: reduce)')
  if (running || !mouse.matches || calm.matches) return
  running = true

  const root = document.createElement('div')
  root.className = 'cursor'
  root.setAttribute('aria-hidden', 'true')
  const [blue, yellow] = ['blue', 'yellow'].map(name => {
    const light = document.createElement('span')
    light.className = 'cursor-' + name
    light.append(document.createElement('i'), document.createElement('b'))
    root.append(light)
    return light
  })
  document.body.append(root)

  const model = createPointer(0, 0)
  /** The pointer as the system reports it. */
  let px = 0, py = 0
  /** Where the counted light is on its way to the last report. */
  let lateX = 0, lateY = 0
  let mode: Mode = 'none'
  let target: Element | null = null, control: Element | null = null
  let inside = false, down = false
  /** Where the bars of the control belong, and the range of heights they may take next to it. */
  const side = { left: 0, right: 0, top: 0, bottom: 0 }
  /** Where the bars are, on their way there. */
  const bar = { left: 0, right: 0, y: 0 }
  /** How far the lights have gone to the sides of a control, apart for dragging, and together for a press. 0 to 1. */
  let atSides = 0, apart = 0, held = 0
  let frame = 0, last = 0, pause = 0
  /** When and where the page under the pointer was last looked at. */
  const look = { at: 0, x: 0, y: 0 }

  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  const dark = () => mode === 'text' || mode === 'none'

  /** True when there is something to read where the lights could go. */
  function wordsNear(): boolean {
    // Until the next look the pointer may go as far again as it went since the last one.
    const [aheadX, aheadY] = squeeze(px - look.x, py - look.y, 200)
    const reach = [[aheadX, aheadY], [0, -ABOVE], [0, ABOVE], [-BESIDE, 0], [BESIDE, 0]]
    if (reach.some(([x, y]) => document.elementFromPoint(px + x, py + y)?.closest(TEXT))) return true
    return [...document.querySelectorAll(THROUGH)].some(words => {
      const box = words.getBoundingClientRect()
      return px > box.left - BESIDE && px < box.right + BESIDE && py > box.top - BESIDE && py < box.bottom + BESIDE
    })
  }

  function choose(element: Element): [Mode, Element | null] {
    if (element.closest(NONE)) return ['none', null]
    const press = element.closest(CONTROL)
    if (press) {
      // A link inside a sentence is part of the words. A mark on the car moves with it, away from any lights at its sides.
      const { display, willChange } = getComputedStyle(press), inline = display === 'inline' && press.parentElement?.closest(TEXT)
      return inline || willChange === 'transform' || press.matches(':disabled') ? ['text', null] : ['control', press]
    }
    const around = element.closest(`${DRAG}, ${TEXT}, ${FREE}`)
    if (around?.matches(TEXT) || !around?.matches(FREE) && wordsNear()) return ['text', null]
    return [around?.matches(DRAG) ? 'drag' : 'free', null]
  }

  /** True where the page behind an element is light, so that the lights have to be inks. */
  function onPaper(element: Element | null): boolean {
    if (!document.documentElement.classList.contains('light')) return false
    for (let one = element; one; one = one.parentElement) {
      if (one instanceof HTMLCanvasElement) return false
      const colour = getComputedStyle(one).backgroundColor
      const [r, g, b, a = 1] = (colour.match(/[\d.]+/g) ?? []).map(Number)
      if (a > 0.5) return (0.3 * r + 0.6 * g + 0.1 * b) / (colour.startsWith('rgb') ? 255 : 1) > 0.5
    }
    return true
  }

  function measure(control: Element) {
    const box = control.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(control)
    const content = range.getBoundingClientRect()
    const tall = clamp(box.height, 14, 56), middle = box.top + box.height / 2
    // Next to a tall control the bars keep level with the pointer.
    const room = box.height > 96 ? (box.height - tall) / 2 : 0
    // A shadow touches the thing that throws it. Without air inside the control the bar stands off a little.
    const off = (air: number) => 1.5 + (content.width ? clamp(AIR - air, 0, AIR) : 6)
    side.left = Math.max(2, box.left - off(content.left - box.left))
    side.right = Math.min(innerWidth - 2, box.right + off(box.right - content.right))
    side.top = middle - room
    side.bottom = middle + room
    root.style.setProperty('--tall', (tall / 100).toFixed(3))
  }

  /** Takes in what is under the pointer. */
  function aim(element: Element | null) {
    target = element
    const [next, press]: [Mode, Element | null] = element ? choose(element) : ['none', null]
    Object.assign(look, { at: performance.now(), x: px, y: py })
    if (press) measure(press)
    // A control that already throws two shadows needs no bars. The lights go into the shadows.
    if (press !== control) root.classList.toggle('lift', press !== null && getComputedStyle(press).boxShadow !== 'none')
    control = press
    root.classList.toggle('ink', onPaper(press?.parentElement ?? element))
    if (next === mode) return
    const hidden = dark()
    mode = root.dataset.mode = next
    if (dark()) return
    if (hidden) begin()
    wake()
  }

  /** Both lights at the pointer, which is where a press or the end of a text leaves them. */
  function begin() {
    fix(model, px, py)
    lateX = px
    lateY = py
  }

  function draw(now: number) {
    frame = 0
    // Nothing to see. The loop starts again when the pointer leaves the words.
    if (dark()) return void (atSides = apart = held = 0)
    const dt = clamp((now - last) / 1000, 0.001, 0.05)
    last = now
    advance(model, px, py, dt)
    const { across, down: along } = model
    const slide = 1 - Math.exp(-dt / SLIDE)
    lateX += (across.counted - lateX) * slide
    lateY += (along.counted - lateY) * slide

    const ease = (value: number, to: number, seconds: number) => {
      const next = value + (to - value) * (1 - Math.exp(-dt / seconds))
      return Math.abs(to - next) < 0.002 ? to : next
    }
    const sides = mode === 'control' ? 1 : 0, parted = mode === 'drag' ? (down ? 0.5 : 1) : 0
    atSides = ease(atSides, sides, 0.07)
    apart = ease(apart, parted, 0.09)
    held = ease(held, down && mode !== 'drag' ? 1 : 0, down ? 0.03 : 0.08)

    // From one control to the next the bars slide. From the open the lights go straight to the sides.
    const level = clamp(py, side.top, side.bottom), glide = atSides < 0.2 ? 1 : 1 - Math.exp(-dt / 0.045)
    bar.left += (side.left - bar.left) * glide
    bar.right += (side.right - bar.right) * glide
    bar.y += (level - bar.y) * glide

    // The less certain the filter is, the larger the lights. The bars keep their size.
    const size = mix(0.7 + 0.3 * Math.min(1, spread(model) / 8), 1, atSides * (1 - held))
    place(blue, squeeze(across.inertial + across.drift * LEAD - px, along.inertial + along.drift * LEAD - py, AHEAD), -1, bar.left, size)
    place(yellow, squeeze(lateX - px, lateY - py, BEHIND), 1, bar.right, size)

    const arrived = atSides === sides && apart === parted && held === 0
      && Math.abs(lateX - across.counted) + Math.abs(lateY - along.counted) < 0.3
      && sides * (Math.abs(side.left - bar.left) + Math.abs(side.right - bar.right) + Math.abs(level - bar.y)) < 0.3
    const resting = !down && arrived && settled(model)
    root.classList.toggle('still', resting)
    if (!resting) frame = requestAnimationFrame(draw)
  }

  function place(light: HTMLElement, [x, y]: [number, number], hand: -1 | 1, edge: number, size: number) {
    // In the open, around the pointer. Parted lights follow the readings only half as far.
    const loose = 1 - 0.5 * apart
    x = mix(px + x * loose + hand * PARTED * apart, edge, atSides)
    y = mix(py + y * loose, bar.y, atSides)
    light.style.transform = `translate3d(${mix(x, px, held).toFixed(2)}px,${mix(y, py, held).toFixed(2)}px,0) scale(${size.toFixed(3)})`
  }

  function wake() {
    if (frame || !inside || dark()) return
    if (root.classList.contains('still')) {
      start(model)
      root.classList.remove('still')
    }
    // Assume one frame since the last position, so that the first step is not taken for a jump.
    last = performance.now() - 16
    frame = requestAnimationFrame(draw)
  }

  function press(isDown: boolean) {
    if (down === isDown) return
    down = isDown
    root.classList.toggle('down', down)
    // A press says exactly where the hand is.
    if (down) begin()
    // It may also change the page under the pointer.
    else later()
    wake()
  }

  function leave() {
    if (!inside) return
    press(false)
    inside = false
    aim(null)
    root.classList.remove('on')
  }

  /** Looks again once the hand and the page have come to rest. */
  function later() {
    clearTimeout(pause)
    pause = window.setTimeout(() => { if (inside && !down) aim(document.elementFromPoint(px, py)) }, 140)
  }

  const off = new AbortController()
  const listen = { passive: true, capture: true, signal: off.signal } as const

  addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return leave()
    px = event.clientX
    py = event.clientY
    const under = event.target instanceof Element ? event.target : null
    if (!inside) {
      inside = true
      root.classList.add('on')
      aim(under)
    } else if (!down) {
      // While a button is down the lights stay with what was pressed.
      if (under !== target || performance.now() - look.at > LOOK) aim(under)
      // The hand may stop before the next look is due.
      later()
    }
    if (Math.hypot(px - model.across.hand, py - model.down.hand) >= NUDGE) wake()
  }, listen)
  addEventListener('pointerdown', event => { if (event.pointerType !== 'touch' && event.button === 0) press(true) }, listen)
  addEventListener('pointerup', () => press(false), listen)
  addEventListener('pointercancel', () => press(false), listen)
  addEventListener('blur', leave, { signal: off.signal })
  document.documentElement.addEventListener('pointerleave', leave, { signal: off.signal })

  // The sides of a control move away with the page, so the lights let go of it while it scrolls.
  addEventListener('scroll', () => {
    if (down) return
    if (control) aim(null)
    later()
  }, listen)
  addEventListener('resize', later, listen)

  calm.addEventListener('change', () => {
    off.abort()
    clearTimeout(pause)
    cancelAnimationFrame(frame)
    root.remove()
    running = false
  }, { once: true })
}
