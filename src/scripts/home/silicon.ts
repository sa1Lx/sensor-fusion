// The reader pushes the housing by dragging the picture or with the fader. When
// nobody does, the set nudges it by itself and the fader moves along, like the
// motor faders of a lighting desk.

import type { SiliconSet } from '../../scenes/home/silicon.ts'
import type { Director } from './director.ts'

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.act.silicon')
  const handle = act?.querySelector<HTMLElement>('.handle')
  const fader = act?.querySelector<HTMLInputElement>('#silicon-push')
  const share = act?.querySelector<HTMLElement>('#silicon-share')
  if (!handle || !fader || !share) return

  let set: SiliconSet | undefined
  /** The reader has the fader itself in hand, so it must not move on its own. */
  let atFader = false
  let drag: { id: number; x: number; at: number; pixels: number } | null = null
  const hold = (at: number | null) => { set?.hold(at); director.wake() }

  director.ready<SiliconSet>('silicon', built => {
    set = built
    // Reduced motion: a steady push, so that the still shows the mass behind its middle.
    if (director.still) { fader.value = '70'; hold(0.7) }
  })
  director.frame('silicon', () => {
    if (!set) return
    const text = String(Math.round(Math.abs(set.state.share) * 100))
    if (share.textContent !== text) share.textContent = text
    if (!atFader) fader.value = String(Math.round(set.state.at * 100))
  })

  handle.addEventListener('pointerdown', event => {
    if (!set || drag || event.button !== 0) return
    // The housing follows the hand one to one.
    const [from, to] = set.rail.map(director.project)
    drag = { id: event.pointerId, x: event.clientX, at: set.state.at, pixels: Math.max(8, to.x - from.x) * set.travel }
    handle.setPointerCapture(event.pointerId)
    hold(drag.at)
  })
  handle.addEventListener('pointermove', event => {
    if (event.pointerId === drag?.id) hold(Math.max(-1, Math.min(1, drag.at + (event.clientX - drag.x) / drag.pixels)))
  })
  handle.addEventListener('lostpointercapture', event => {
    if (event.pointerId !== drag?.id) return
    drag = null
    if (!director.still) hold(null)
  })

  const take = () => { atFader = true; hold(Number(fader.value) / 100) }
  const leave = () => { if (!atFader) return; atFader = false; if (!director.still) hold(null) }
  fader.addEventListener('input', take)
  // A mouse lets go here. With the keyboard the fader stays in hand until it loses focus.
  fader.addEventListener('change', () => { if (!fader.matches(':focus-visible')) leave() })
  fader.addEventListener('focus', () => { if (fader.matches(':focus-visible')) take() })
  fader.addEventListener('blur', leave)
}
