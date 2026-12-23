// The noise experiment: how many samples each slab averages, the values that go with it,
// and the readings beside the staff. Every number comes from src/sim/signal.ts.

import { identity } from '../../sim/orientation.ts'
import { record } from '../../sim/signal.ts'
import type { SignalSet } from '../../scenes/home/signal.ts'
import type { Director } from './director.ts'

/** Milliseconds between two changes of a value. Nobody can read it any faster. */
const PACE = 250
/** Milliseconds until the whole wall has settled on a new average. */
const SETTLE = 3000

interface Values { readonly mean: number; readonly scatter: number }

/**
 * The first six seconds that the wall shows, with each reading replaced by the average of the last few.
 * The page is built with these values, and they answer the reader where there is no picture.
 */
export function averaged(samples: number): Values {
  const readings = record(() => identity(), 12).map(sample => sample.f[0])
  const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const shown = readings.slice(-300).map((_, i) => average(readings.slice(301 + i - samples, 301 + i))), middle = average(shown)
  return { mean: average(readings.slice(-300)), scatter: Math.sqrt(average(shown.map(value => (value - middle) ** 2))) }
}
/** The outcome in words, for those who do not see the wall. */
export const outcome = ({ mean, scatter }: Values) =>
  `The slabs scatter by ${scatter.toFixed(3)} m/s² around an average of ${mean.toFixed(3)} m/s². The true value is zero.`

export function init(director: Director) {
  const act = document.querySelector<HTMLElement>('.act.signal'), beat = document.getElementById('signal')
  const scatter = document.getElementById('signal-scatter'), mean = document.getElementById('signal-mean'), result = document.getElementById('signal-result')
  if (!act || !beat || !scatter || !mean || !result) return
  const choices = [...act.querySelectorAll<HTMLInputElement>('[name=signal-average]')]
  const labels = [...act.querySelectorAll<HTMLElement>('.gauge [data-reading]')], words = [...act.querySelectorAll('.words > *')]
  const middle = labels.findIndex(label => label.dataset.reading === 'average')
  let set: SignalSet | undefined
  let written = 0, telling = 0, tall = 0
  /** Where the readings stand in the window. Empty while the camera is on its way. */
  let spots: { x: number; y: number }[] = []

  const picked = () => Number(choices.find(choice => choice.checked)?.value ?? 1)
  /** The set keeps its values up to date only while it can draw. */
  const values = () => set && !document.documentElement.classList.contains('no-stage') ? set.stats : averaged(picked())
  const write = () => {
    const now = values()
    written = performance.now()
    scatter.textContent = now.scatter.toFixed(3)
    mean.textContent = now.mean.toFixed(3)
  }
  const choose = () => { set?.average(picked()); write(); director.wake() }
  for (const choice of choices) choice.addEventListener('change', () => {
    choose()
    clearTimeout(telling)
    telling = window.setTimeout(() => { result.textContent = outcome(values()) }, SETTLE)
  })
  // The browser may have kept a choice from an earlier visit.
  if (picked() !== 1) write()

  /** The entrance and the exit keep their pace, however tall the words make the act. */
  const measure = () => {
    if (set) set.length = beat.offsetHeight / innerHeight
    tall = labels[0]?.offsetHeight ?? 0
    director.wake()
  }
  new ResizeObserver(measure).observe(beat)
  addEventListener('resize', measure)
  director.ready<SignalSet>('signal', built => { set = built; measure(); choose() })

  /** Words that pass over the picture put out the readings behind them. So do the words of the acts before and after. */
  const show = () => {
    const own = beat.getBoundingClientRect(), over = spots.length ? words.map(block => block.getBoundingClientRect()) : []
    labels.forEach((label, i) => {
      const spot = spots[i]
      label.classList.toggle('on', Boolean(spot) && own.top + 40 < spot.y && own.bottom - 40 > spot.y
        && !over.some(box => box.left < spot.x && box.top - 40 < spot.y && box.bottom + 40 > spot.y))
    })
  }
  // With reduced motion the picture is not drawn again while the page scrolls.
  if (director.still) addEventListener('scroll', show, { passive: true })

  director.frame('signal', ({ p }) => {
    if (!set) return
    const { stats, length, mark } = set
    if (performance.now() - written > PACE) write()
    // The readings stand beside the staff while the camera rests.
    const seen = p * length, rest = seen > 0.44 && length - seen > 0.48
    spots = rest ? labels.map(({ dataset: { reading } }) => director.project(mark(reading === 'average' ? stats.mean : Number(reading)))) : []
    // The average hangs close to its neighbours. In a small window they make room for it.
    if (rest) {
      for (let i = middle - 1; i >= 0; i--) spots[i].y = Math.min(spots[i].y, spots[i + 1].y - tall)
      for (let i = middle + 1; i < spots.length; i++) spots[i].y = Math.max(spots[i].y, spots[i - 1].y + tall)
    }
    spots.forEach(({ x, y }, i) => { labels[i].style.transform = `translate(calc(${Math.round(x)}px - 100%), ${Math.round(y - tall / 2)}px)` })
    show()
  })
}
