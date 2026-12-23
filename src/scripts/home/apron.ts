// The lamp switches of the opening act.

import type { Director } from './director.ts'
import type { ApronSet } from '../../scenes/home/apron.ts'

export function init(director: Director) {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-lamp]')]
  let set: ApronSet | undefined
  const apply = () => { for (const button of buttons) set?.switchLamp(button.dataset.lamp as 'blue' | 'yellow', button.getAttribute('aria-pressed') === 'true') }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'))
      apply()
      document.dispatchEvent(new CustomEvent('fusion:lamp', { detail: { lamp: button.dataset.lamp, on: button.getAttribute('aria-pressed') === 'true' } }))
      director.wake()
    })
  }
  director.ready<ApronSet>('apron', built => { set = built; apply() })
}
