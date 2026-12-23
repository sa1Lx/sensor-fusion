// Behaviour shared by every page: theme, navigation, search and progress.

import { excerpt, match, pieces, words, type Entry } from './search.ts'
import { get, save, finished } from './storage.ts'

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const all = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)]
const base = document.documentElement.dataset.base || '/'
const narrow = matchMedia('(max-width: 960px)')

// Theme. The class is set before first paint by an inline script in the head.
$('#theme')?.addEventListener('click', () => {
  const theme = document.documentElement.classList.toggle('light') ? 'light' : 'dark'
  const tint = $<HTMLMetaElement>('meta[name=theme-color]')
  if (tint) tint.content = tint.dataset[theme]!
  save('theme', theme)
})

// The homepage bar gains its surface once the page has scrolled.
const bar = $('.bar')!
if (bar.dataset.kind === 'home') {
  const mark = () => bar.classList.toggle('scrolled', scrollY > 24)
  addEventListener('scroll', mark, { passive: true })
  mark()
}

// Sidebar: a drawer on small screens, collapsible on large ones.
const menuButton = $('#menu')
function drawer(open: boolean) {
  document.body.classList.toggle('open', open)
  // The keyboard stays with the open menu and cannot wander off into the page behind it.
  $('#main')?.toggleAttribute('inert', open && narrow.matches)
  syncMenu()
}
function syncMenu() {
  const visible = narrow.matches ? document.body.classList.contains('open') : !document.body.classList.contains('nav-collapsed')
  menuButton?.setAttribute('aria-expanded', String(visible))
}
if (menuButton) {
  document.body.classList.toggle('nav-collapsed', get('nav') === 'closed')
  menuButton.addEventListener('click', () => {
    if (narrow.matches) return drawer(!document.body.classList.contains('open'))
    save('nav', document.body.classList.toggle('nav-collapsed') ? 'closed' : 'open')
    syncMenu()
  })
  $('#shade')?.addEventListener('click', () => drawer(false))
  $('#sidebar')?.addEventListener('click', event => { if ((event.target as Element).closest('a')) drawer(false) })
  narrow.addEventListener('change', () => drawer(false))
  syncMenu()
}

// Current section and reading progress.
const article = $('article')
const sections = all('article h2')
if (article && sections.length) {
  let queued = false
  const track = () => {
    queued = false
    const section = sections.filter(heading => heading.getBoundingClientRect().top < 140).pop()
    for (const link of all<HTMLAnchorElement>('.topics a')) {
      const current = link.pathname === location.pathname && link.hash === '#' + section?.id
      link.classList.toggle('current', current)
      if (current) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current')
    }
    const span = article.offsetTop + article.offsetHeight - innerHeight
    bar.style.setProperty('--read', String(Math.min(1, Math.max(0, scrollY / Math.max(1, span)))))
  }
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(track) } }
  addEventListener('scroll', request, { passive: true })
  addEventListener('resize', request)
  track()
  if (article.dataset.lesson) save('last', article.dataset.lesson)
}
$('.toc-inline')?.addEventListener('click', event => {
  if ((event.target as Element).closest('a')) (event.currentTarget as HTMLDetailsElement).open = false
})

// Search. The index is fetched once, on first use.
const finder = $<HTMLDialogElement>('#finder')!
const query = $<HTMLInputElement>('#finder input')!
const list = $('#results')!, count = $('#found')!
let entries: Promise<Entry[]> | undefined
const load = () => entries ??= fetch(base + 'search.json').then(response => response.json() as Promise<Entry[]>)
  .catch(() => { entries = undefined; return [] })

async function results() {
  const typed = query.value, terms = words(typed)
  const found = match(await load(), terms)
  // A slower answer to an earlier query must not replace a newer one.
  if (query.value !== typed) return
  list.replaceChildren()
  count.textContent = !terms.length ? '' : found.length === 1 ? '1 result' : `${found.length || 'No'} results`
  if (!terms.length) return
  for (const entry of found.slice(0, 40)) {
    const link = document.createElement('a')
    const day = document.createElement('span'), title = document.createElement('strong'), passage = document.createElement('small')
    link.href = base + entry.href
    day.textContent = entry.day
    title.textContent = entry.label
    passage.append(...pieces(excerpt(entry.body, terms), terms).map((piece, i) => {
      if (i % 2 === 0) return piece
      const mark = document.createElement('mark')
      mark.textContent = piece
      return mark
    }))
    link.append(day, title, passage)
    link.addEventListener('click', () => finder.close())
    list.append(link)
  }
  if (!found.length) {
    const empty = document.createElement('p')
    empty.textContent = 'Nothing matches. Try a shorter term such as bias, gain or drift.'
    list.append(empty)
  }
}
query.addEventListener('input', results)
$('#finder form')!.addEventListener('submit', async event => {
  event.preventDefault()
  await results()
  list.querySelector('a')?.click()
})
$('#finder form button')!.addEventListener('click', () => finder.close())
finder.addEventListener('click', event => { if (event.target === finder) finder.close() })
list.addEventListener('keydown', event => {
  const links = [...list.querySelectorAll('a')]
  const index = links.indexOf(document.activeElement as HTMLAnchorElement)
  if (event.key === 'ArrowDown') { event.preventDefault(); links[Math.min(index + 1, links.length - 1)]?.focus() }
  if (event.key === 'ArrowUp') { event.preventDefault(); (index <= 0 ? query : links[index - 1]).focus() }
})
query.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown') { event.preventDefault(); list.querySelector('a')?.focus() }
  // A search field with text clears itself on Escape and leaves the dialog open. Close on the first press.
  if (event.key === 'Escape') { event.preventDefault(); finder.close() }
})
function openSearch() {
  drawer(false)
  query.value = ''
  list.replaceChildren()
  load()
  if (!finder.open) finder.showModal()
  query.focus()
}
$('#search')!.addEventListener('click', openSearch)
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('open')) {
    drawer(false)
    menuButton?.focus()
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    openSearch()
  }
})

// The two lights that follow the pointer are an extra. They load after the page, for a mouse only, and never with reduced motion.
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const lights = () => { import('./cursor.ts').then(({ initCursor }) => initCursor()).catch(() => {}) }
  if (document.readyState === 'complete') lights()
  else addEventListener('load', lights, { once: true })
}

// Sound is off until the reader switches it on. The audio code is fetched only then.
const soundButton = $('#sound')
if (soundButton) {
  let on = get('sound') === 'on'
  let fetched = false
  const apply = () => {
    soundButton.setAttribute('aria-pressed', String(on))
    if (!on && !fetched) return
    fetched = true
    import('./sound.ts').then(sound => on ? sound.start() : sound.stop()).catch(() => {})
  }
  soundButton.addEventListener('click', () => {
    on = !on
    save('sound', on ? 'on' : 'off')
    apply()
  })
  apply()
}

// Checklists and resource cards remember their state.
for (const box of all<HTMLInputElement>('[data-question]')) {
  box.checked = get(box.dataset.question!) === 'true'
  box.addEventListener('change', () => {
    save(box.dataset.question!, String(box.checked))
    progress()
  })
}

// Completion.
const done = $('#complete')
function progress() {
  const meter = $<HTMLProgressElement>('.progress progress')
  if (meter) {
    meter.value = all<HTMLAnchorElement>('.nav-title').filter(link => finished(link.pathname.split('/').at(-2)!)).length
    $('#count')!.textContent = `${meter.value} / ${meter.max} ${meter.max === 1 ? 'day' : 'days'}`
  }
  for (const mark of all('.done-mark')) mark.classList.toggle('done', finished(mark.dataset.done!))
  if (done) {
    const complete = finished(done.dataset.day!)
    done.setAttribute('aria-pressed', String(complete))
    done.querySelector('.state')!.textContent = complete ? 'Day complete' : 'Mark day complete'
  }
  document.dispatchEvent(new CustomEvent('fusion:progress'))
}
done?.addEventListener('click', () => {
  save(done.dataset.day!, String(done.getAttribute('aria-pressed') !== 'true'))
  progress()
})
progress()
addEventListener('pageshow', progress)
addEventListener('storage', progress)

// Day 01: inverse variance weighting of two readings.
const sigma = $<HTMLInputElement>('#sigma')
if (sigma) {
  const update = () => {
    const weight = 1 / (1 + Number(sigma.value) ** 2)
    $<HTMLOutputElement>('#sigmaValue')!.value = Number(sigma.value).toFixed(1) + ' m/s'
    $('#estimate')!.textContent = (20 + 4 * weight).toFixed(2) + ' m/s'
    $('.weights .scale')!.style.setProperty('--position', weight * 100 + '%')
    $('#shares')!.textContent = `Weight of A ${100 - Math.round(weight * 100)}%, weight of B ${Math.round(weight * 100)}%`
  }
  sigma.addEventListener('input', update)
  update()
}
