// The readouts of the drive: the time and the velocities where the car is now. They show during
// the run and make room for the scores at the end. Beside the scores are the switches of the lamps.

import type { Director } from './director.ts'
import type { RampSet } from '../../scenes/home/ramp.ts'

type Key = 't' | 'truth' | 'imu' | 'wheel' | 'v'

const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** One decimal, a true minus sign, and no minus in front of a zero. */
const speed = (value: number) => {
  const text = Math.abs(value).toFixed(1)
  return value < 0 && text !== '0.0' ? `\u2212${text}` : text
}

export function init(director: Director) {
  const stick = document.querySelector<HTMLElement>('.ramp .act-stick')
  const cells = [...document.querySelectorAll<HTMLElement>('#ramp-now [data-now]')]
  if (!stick) return
  let set: RampSet | undefined, shown = -1
  const lamps = [...document.querySelectorAll<HTMLButtonElement>('.ramp [data-light]')]
  const on = (lamp: HTMLButtonElement) => lamp.getAttribute('aria-pressed') === 'true'
  const apply = () => { for (const lamp of lamps) set?.switchLamp(lamp.dataset.light as 'blue' | 'yellow', on(lamp)) }
  for (const lamp of lamps) lamp.addEventListener('click', () => { lamp.setAttribute('aria-pressed', String(!on(lamp))); apply() })
  // The scores rise into the place of the readouts. On a small phone they do so early, so the moment
  // when the readouts have to be gone is measured, once for every size of the window.
  const readouts = document.querySelector('#ramp-now'), scores = document.querySelector('.ramp .scores'), pane = scores?.closest('.run-pane')
  const beat = pane?.closest('.beat'), part = pane?.parentElement
  let size = '', gone = 0.685
  const measure = (width: number, height: number) => {
    if (!readouts || !scores || !pane || !beat || !part || size === `${width} ${height}`) return
    size = `${width} ${height}`
    const top = (element: Element) => element.getBoundingClientRect().top, box = beat.getBoundingClientRect()
    const rise = top(part) - box.top + top(scores) - top(pane), foot = readouts.getBoundingClientRect().bottom - top(stick)
    gone = Math.min(0.685, (rise + height / 2 - foot) / box.height)
  }
  director.ready<RampSet>('ramp', built => { set = built; apply() })
  director.frame('ramp', ({ p, still, compact, width, height }) => {
    measure(width, height)
    // A phone has no room for the readouts until the first words leave the window.
    const tight = compact || height < 520, from = tight ? 0.41 : 0.07, rest = tight ? '0' : '1'
    stick.style.setProperty('--live', still ? rest : (smooth(p, from, from + 0.05) * (1 - smooth(p, gone - 0.03, gone))).toFixed(3))
    stick.style.setProperty('--shade', still ? rest : (smooth(p, from, from + 0.05) * (1 - smooth(p, 0.76, 0.83))).toFixed(3))
    if (!set || set.now.t === shown) return
    const { now } = set
    shown = now.t
    for (const cell of cells) {
      const key = cell.dataset.now as Key
      cell.textContent = key === 't' ? now.t.toFixed(2) : speed(now[key])
    }
  })
}
