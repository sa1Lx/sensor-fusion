// Learning path: progress per lesson and the "continue" buttons.

import { lessons, finished, ticked, resume } from '../storage.ts'

const verbs = { start: 'Start', continue: 'Continue', review: 'Review' } as const

function update() {
  let complete = 0
  const next = resume()
  for (const lesson of lessons) {
    const row = document.querySelector<HTMLElement>(`.lesson[data-day="${lesson.id}"]`)
    if (!row) continue
    const done = finished(lesson.id)
    const count = ticked(lesson)
    const total = lesson.track.length
    if (done) complete++
    row.classList.toggle('done', done)
    row.classList.toggle('started', !done && count > 0)
    row.classList.toggle('next', next?.lesson.id === lesson.id && next.state !== 'review')
    row.style.setProperty('--done', String(done ? 1 : total ? count / total : 0))
    row.querySelector('.state')!.textContent = done ? 'Complete'
      : count ? `${count} of ${total} items ticked`
      : total ? `${total} items to tick off` : 'Not started'
    row.querySelector('.go span')!.textContent = done ? 'Review' : count ? 'Continue' : 'Start'
    row.setAttribute('aria-label', `Day ${lesson.number}: ${lesson.title}. ${done ? 'Complete.' : count ? `${count} of ${total} items ticked.` : 'Not started.'}`)
  }
  const counter = document.getElementById('path-count')
  if (counter) counter.textContent = `${complete} / ${lessons.length}`
  if (next) {
    const base = document.documentElement.dataset.base || '/'
    for (const id of ['resume', 'path-resume']) {
      const link = document.getElementById(id) as HTMLAnchorElement | null
      if (!link) continue
      link.href = `${base}${next.lesson.id}/`
      link.querySelector('span')!.textContent = `${verbs[next.state]} Day ${next.lesson.number}`
    }
  }
}

export function initPath() {
  update()
  addEventListener('pageshow', update)
  addEventListener('storage', update)
  document.addEventListener('fusion:progress', update)

  // Each row's figure draws its estimate line once, the first time it is seen.
  const list = document.querySelector('.lessons')
  if (!list || matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return
  list.classList.add('reveal')
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('seen')
      observer.unobserve(entry.target)
    }
  }, { threshold: 0.45 })
  list.querySelectorAll('.lesson').forEach(row => observer.observe(row))
}
