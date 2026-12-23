// The learning path: progress of each lesson, the buttons that lead to the next
// one, and the link between the text and the monuments on stage. The page is
// complete without the stage.

import type { Director } from './director.ts'
import type { PaddockSet } from '../../scenes/home/paddock.ts'
import { finished, lessons, resume, ticked } from '../storage.ts'

const verbs = { start: 'Start', continue: 'Continue', review: 'Review' } as const

export function init(director: Director) {
  // The set builds its row from the same links, so both count alike.
  const rows = [...document.querySelectorAll<HTMLElement>('.lesson[data-day]')]
  let set: PaddockSet | undefined

  function update() {
    let complete = 0
    const next = resume()
    for (const lesson of lessons) {
      const index = rows.findIndex(row => row.dataset.day === lesson.id), row = rows[index]
      if (!row) continue
      const done = finished(lesson.id), count = ticked(lesson), total = lesson.track.length
      if (done) complete++
      row.classList.toggle('done', done)
      row.classList.toggle('started', !done && count > 0)
      row.classList.toggle('next', next?.lesson.id === lesson.id && next.state !== 'review')
      row.style.setProperty('--done', String(done ? 1 : total ? count / total : 0))
      const state = done ? 'Complete' : count ? `${count} of ${total} items ticked` : total ? `${total} items to tick off` : 'Not started'
      const action = `${done ? 'Review' : count ? 'Continue' : 'Start'} Day ${lesson.number}`
      row.querySelector('.state')!.textContent = state
      row.querySelector('.go span')!.textContent = action
      set?.finish(index, done)
    }
    const counter = document.getElementById('path-count')
    if (counter) counter.textContent = `${complete} / ${lessons.length}`
    if (!next) return
    const base = document.documentElement.dataset.base || '/'
    for (const id of ['resume', 'path-resume']) {
      const link = document.getElementById(id) as HTMLAnchorElement | null
      if (!link) continue
      link.href = `${base}${next.lesson.id}/`
      link.querySelector('span')!.textContent = `${verbs[next.state]} Day ${next.lesson.number}`
    }
  }

  update()
  addEventListener('pageshow', update)
  addEventListener('storage', update)
  document.addEventListener('fusion:progress', update)
  director.ready<PaddockSet>('paddock', built => { set = built; update() })

  /** The browser scrolls a link into sight and no further. Go on to the place where its picture rests. */
  const rest = (link: HTMLElement) => {
    const beat = link.closest('.beat')
    if (beat && link.matches(':focus-visible') && beat.clientHeight <= innerHeight + 1) beat.scrollIntoView({ block: 'start' })
  }

  // Pointing at a lesson, or reaching it with the keyboard, brings up its light. The button does so for the lesson it leads to.
  const watch = (link: HTMLElement, lesson: () => number) => {
    let over = false, lit = 0
    const light = () => {
      const on = over || link.matches(':focus-visible')
      if (on) lit = lesson()
      set?.point(lit, on)
    }
    link.addEventListener('pointerenter', () => { over = true; light() })
    link.addEventListener('pointerleave', () => { over = false; light() })
    link.addEventListener('blur', light)
    // The focus also comes back when the reader returns to this window. Leave the page where it is then.
    link.addEventListener('focus', event => { light(); if (event.relatedTarget) rest(link) })
  }
  rows.forEach((row, index) => watch(row, () => index))
  const button = document.getElementById('path-resume')
  if (button) watch(button, () => rows.findIndex(row => row.dataset.day === resume()?.lesson.id))
}
