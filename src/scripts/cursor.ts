// The pointer reticle: a thin ring that trails the system cursor and changes
// shape over things that can be pressed, turned or measured. The system cursor
// is never hidden, so an enlarged or high-contrast pointer keeps working.
//
// site.ts loads this file after the page, for a mouse only, and not at all
// under reduced motion. If anything here fails, the page is unchanged.
//
// Any element can choose its state with data-cursor="drag", "measure", "link",
// "default" or "none". Without the attribute the state follows the element type.

type State = 'default' | 'link' | 'drag' | 'measure' | 'hidden'

const HIDE = 'dialog, iframe, video, textarea, select, [contenteditable=""], [contenteditable="true"], '
  + 'input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit], [type=reset])'
const DRAG = 'canvas.stage-canvas'
const PRESS = 'a[href], button, summary, label, [role="button"], input[type=checkbox], input[type=radio], input[type=button], input[type=submit]'
const MEASURE = 'figure svg, figure canvas, svg[role="img"]'

/** Ring size as a scale of its 36 px box. */
const SIZE: Record<State, number> = { default: 0.7, link: 1.24, drag: 1, measure: 0.5, hidden: 0.7 }
/** Spring that pulls the reticle to the pointer: stiffness in 1/s², damping ratio. */
const SPRING: Record<State, [number, number]> = {
  default: [340, 0.78], link: [300, 0.8], drag: [420, 0.85], measure: [1500, 1], hidden: [340, 0.78]
}
const LABEL = { rest: 'Drag', down: 'Rotating' }

let started = false

export function initCursor(): void {
  if (started) return
  const fine = matchMedia('(hover: hover) and (pointer: fine)')
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  if (!fine.matches || calm.matches) return
  started = true

  const root = document.createElement('div')
  root.className = 'cursor'
  root.setAttribute('aria-hidden', 'true')
  root.innerHTML = '<div class="cursor-ring"></div><div class="cursor-ticks"><i></i><i></i><i></i><i></i></div><span class="cursor-label"></span>'
  const ring = root.firstElementChild as HTMLElement
  const label = root.lastElementChild as HTMLElement
  document.body.append(root)

  let state: State = 'hidden'
  let target: Element | null = null
  let magnet: DOMRect | null = null
  let px = 0, py = 0, x = 0, y = 0, vx = 0, vy = 0, scale = SIZE.default
  let seen = false, inside = false, down = false, visible = false
  let frame = 0, last = 0, fastUntil = 0, settle = 0, lastScrollY = scrollY, lastScrollAt = 0

  const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))

  function classify(element: Element | null): [State, Element | null] {
    if (!element || !(element instanceof Element)) return ['hidden', null]
    if (element.closest(HIDE)) return ['hidden', null]
    const chosen = element.closest<HTMLElement>('[data-cursor]')
    if (chosen) {
      const wish = chosen.dataset.cursor
      if (wish === 'drag' || wish === 'measure' || wish === 'link' || wish === 'default') return [wish, chosen]
      if (wish === 'none') return ['hidden', null]
    }
    if (element.closest(DRAG)) return ['drag', null]
    if (element.closest('input[type=range]')) return ['measure', null]
    const press = element.closest(PRESS)
    if (press) return press.matches(':disabled') ? ['default', null] : ['link', press]
    if (element.closest(MEASURE)) return ['measure', null]
    return ['default', null]
  }

  function write() {
    root.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`
    ring.style.transform = `scale(${scale.toFixed(3)})`
  }

  function show() {
    const next = seen && inside && state !== 'hidden' && performance.now() >= fastUntil
    if (next === visible) return
    visible = next
    root.classList.toggle('on', visible)
    if (visible) { x = px; y = py; vx = vy = 0; write(); wake() }
  }

  function retarget(element: Element | null) {
    if (element === target && state !== 'hidden') return
    target = element
    const [next, owner] = classify(element)
    // The ring leans toward the centre of small controls. Large cards and long links are left alone.
    magnet = null
    if (next === 'link' && owner) {
      const box = owner.getBoundingClientRect()
      if (box.width <= 260 && box.height <= 84) magnet = box
    }
    root.classList.toggle('on-dark', Boolean(element?.closest('.always-dark')))
    if (next !== state) {
      state = next
      root.dataset.state = next
      if (next === 'drag') label.textContent = down ? LABEL.down : LABEL.rest
    }
    show()
  }

  function tick(now: number) {
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000))
    last = now
    let tx = px, ty = py
    if (state === 'link' && magnet) {
      tx += clamp((magnet.left + magnet.width / 2 - px) * 0.3, 10)
      ty += clamp((magnet.top + magnet.height / 2 - py) * 0.3, 10)
    }
    const [stiffness, ratio] = SPRING[state]
    const damping = 2 * Math.sqrt(stiffness) * ratio
    vx += (stiffness * (tx - x) - damping * vx) * dt
    vy += (stiffness * (ty - y) - damping * vy) * dt
    x += vx * dt
    y += vy * dt
    const goal = SIZE[state] * (down ? 0.8 : 1)
    scale += (goal - scale) * (1 - Math.exp(-dt * 18))
    write()
    const resting = Math.abs(tx - x) + Math.abs(ty - y) < 0.05 && Math.abs(vx) + Math.abs(vy) < 1 && Math.abs(goal - scale) < 0.002
    frame = resting || !visible ? 0 : requestAnimationFrame(tick)
  }
  function wake() {
    if (frame || !visible) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  function press(isDown: boolean) {
    if (down === isDown) return
    down = isDown
    root.classList.toggle('down', down)
    if (state === 'drag') label.textContent = down ? LABEL.down : LABEL.rest
    wake()
  }

  const options = { passive: true, capture: true } as const
  addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') { inside = false; show(); return }
    px = event.clientX
    py = event.clientY
    seen = inside = true
    retarget(event.target as Element | null)
    show()
    wake()
  }, options)
  addEventListener('pointerdown', event => { if (event.pointerType !== 'touch') press(true) }, options)
  addEventListener('pointerup', () => press(false), options)
  addEventListener('pointercancel', () => press(false), options)
  document.documentElement.addEventListener('pointerleave', () => { inside = false; press(false); show() }, { passive: true })
  addEventListener('blur', () => { inside = false; press(false); show() })

  // A fast scroll hides the reticle. When the page settles, whatever is now under the pointer is read again.
  addEventListener('scroll', () => {
    const now = performance.now()
    const gap = now - lastScrollAt
    const moved = Math.abs(scrollY - lastScrollY)
    lastScrollY = scrollY
    lastScrollAt = now
    if (gap > 0 && gap < 120 && moved / gap > 1.6) { fastUntil = now + 200; show() }
    clearTimeout(settle)
    settle = window.setTimeout(() => {
      if (seen && inside) { target = null; retarget(document.elementFromPoint(px, py)) }
      show()
    }, 210)
  }, { passive: true })
  addEventListener('resize', () => { magnet = null }, { passive: true })

  // Reduced motion switched on while the page is open: take the reticle away.
  calm.addEventListener('change', () => { if (calm.matches) { cancelAnimationFrame(frame); frame = 0; root.remove() } })
}
