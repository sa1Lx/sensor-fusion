// Behaviour shared by every page: theme, navigation, search and progress.

import { get, save, finished } from './storage.ts'

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)
const all = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)]
const base = document.documentElement.dataset.base || '/'
const narrow = matchMedia('(max-width: 960px)')

// Theme. The class is set before first paint by an inline script in the head.
$('#theme')?.addEventListener('click', () => {
  save('theme', document.documentElement.classList.toggle('light') ? 'light' : 'dark')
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
interface Entry { day: string; label: string; body: string; href: string }
const finder = $<HTMLDialogElement>('#finder')!
const query = $<HTMLInputElement>('#finder input')!
const list = $('#results')!
let entries: Promise<Entry[]> | undefined
const load = () => entries ??= fetch(base + 'search.json').then(response => response.json() as Promise<Entry[]>)
  .catch(() => { entries = undefined; return [] })

async function results() {
  const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = (await load()).filter(entry => {
    const haystack = `${entry.day} ${entry.label} ${entry.body}`.toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
  list.replaceChildren()
  if (!terms.length) return
  for (const entry of found.slice(0, 40)) {
    const link = document.createElement('a')
    const day = document.createElement('span')
    link.href = base + entry.href
    link.setAttribute('role', 'option')
    day.textContent = entry.day
    link.append(day, entry.label)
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
  if (event.key === 'Escape') drawer(false)
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    openSearch()
  }
})

// The pointer reticle is decoration. It loads after the page, for a mouse only, and never under reduced motion.
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const reticle = () => { import('./cursor.ts').then(({ initCursor }) => initCursor()).catch(() => {}) }
  if (document.readyState === 'complete') reticle()
  else addEventListener('load', reticle, { once: true })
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
    $('#shares')!.textContent = `Weight of A ${100 - Math.round(weight * 100)}% · Weight of B ${Math.round(weight * 100)}%`
  }
  sigma.addEventListener('input', update)
  update()
}

// Site-wide effects: the molecular field, the particle headings and the page
// atmosphere. Each is optional. The page is complete without them, they load
// after it, and a failure in one is ignored.
const effects = () => {
  import('./field.ts').then(module => module.init()).catch(() => {})
  import('./particle-text.ts').then(module => module.init()).catch(() => {})
  import('./atmosphere.ts').then(module => module.init()).catch(() => {})
}
if (document.readyState === 'complete') effects()
else addEventListener('load', effects, { once: true })
