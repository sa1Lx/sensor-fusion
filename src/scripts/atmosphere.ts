// Page atmosphere: a lit, layered surface behind the chrome and the reading pages.
// It adds an overlay (lattice, pointer light, vignette, grain), moves a specular
// highlight across display headings, lights the border of the panel under the
// cursor, tilts cards slightly and lets figures rise into place once.
//
// The page is complete without this file. With reduced motion nothing follows
// the pointer and nothing moves: only the static look in atmosphere.css remains.

const METAL = '.display, .heading, article h1, .page h1'
const EDGES = '.resource, .lesson, .rig, .pages a, .sensor-map, .lesson-stage, .button, .hud-tools button, .car-tools button'
const TILTS = '.resource, .lesson, .pages a'
const RISERS = 'figure, table, .resource, .katex-display, blockquote, .sheet, .callout'

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function init(): void {
  const root = document.documentElement
  if (root.classList.contains('atmos-on')) return
  root.classList.add('atmos-on')
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
  if (!calm) root.classList.add('atmos-motion')

  // ---------- Overlay ----------
  const layer = document.createElement('div')
  layer.className = 'atmos'
  layer.setAttribute('aria-hidden', 'true')
  for (const name of ['lattice', 'light', 'vignette', 'grain']) {
    const part = document.createElement('i')
    part.className = 'atmos-' + name
    layer.append(part)
  }
  const lattice = layer.querySelector<HTMLElement>('.atmos-lattice')!
  const light = layer.querySelector<HTMLElement>('.atmos-light')!
  lattice.append(document.createElement('b'))
  const back = document.createElement('div')
  back.className = 'atmos-back'
  back.setAttribute('aria-hidden', 'true')
  document.body.append(back, layer)
  requestAnimationFrame(() => layer.classList.add('on', 'lit'))

  // The 3D story on the homepage keeps its own lighting: the overlay waits below it.
  const story = document.getElementById('story')
  if (story) {
    let queued = false
    const check = () => {
      queued = false
      layer.classList.toggle('quiet', story.getBoundingClientRect().bottom > innerHeight * 0.45)
    }
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(check) } }
    addEventListener('scroll', queue, { passive: true })
    addEventListener('resize', queue, { passive: true })
    check()
  }

  // ---------- Lesson headings draw their bond, figures rise once ----------
  if ('IntersectionObserver' in window) {
    const arrive = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('atmos-in')
        arrive.unobserve(entry.target)
      }
    }, { rootMargin: '0px 0px -10% 0px' })
    for (const heading of document.querySelectorAll('article h2')) arrive.observe(heading)

    if (!calm) {
      const rise = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const element = entry.target
          rise.unobserve(element)
          element.classList.remove('atmos-wait')
          setTimeout(() => element.classList.remove('atmos-rise'), 900)
        }
      }, { rootMargin: '0px 0px -6% 0px' })
      for (const element of document.querySelectorAll<HTMLElement>('article :is(' + RISERS + ')')) {
        // The opening of a lesson has its own entrance, and nested blocks move with their parent.
        if (element.closest('.lesson-head') || element.parentElement?.closest(RISERS)) continue
        // Anything already on screen, or above it, is never hidden.
        if (element.getBoundingClientRect().top < innerHeight * 0.92) continue
        element.classList.add('atmos-rise', 'atmos-wait')
        rise.observe(element)
      }
      // Whatever happens to the observer, nothing stays hidden for printing or for good.
      const showAll = () => {
        for (const element of document.querySelectorAll('.atmos-wait')) element.classList.remove('atmos-wait')
      }
      addEventListener('beforeprint', showAll)
      addEventListener('pagehide', showAll)
    }
  } else {
    for (const heading of document.querySelectorAll('article h2')) heading.classList.add('atmos-in')
  }

  if (calm || !fine) return

  // ---------- Pointer: light, specular highlight, border light, tilt ----------
  for (const element of document.querySelectorAll<HTMLElement>(EDGES)) {
    const style = getComputedStyle(element)
    if (style.position === 'static') element.classList.add('atmos-rel')
    const edge = document.createElement('i')
    edge.className = style.overflow === 'visible' ? 'atmos-edge' : 'atmos-edge in'
    edge.setAttribute('aria-hidden', 'true')
    element.append(edge)
    element.classList.add('atmos-host')
  }

  const lit = new Set<HTMLElement>()
  if ('IntersectionObserver' in window) {
    const seen = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) lit.add(entry.target as HTMLElement)
        else lit.delete(entry.target as HTMLElement)
      }
    })
    for (const heading of document.querySelectorAll<HTMLElement>(METAL)) seen.observe(heading)
  }

  let x = innerWidth * 0.7
  let y = innerHeight * 0.24
  let host: HTMLElement | null = null
  let tilted: HTMLElement | null = null
  let queued = false

  const settle = (element: HTMLElement | null) => {
    if (!element) return
    element.style.setProperty('--rx', '0deg')
    element.style.setProperty('--ry', '0deg')
  }

  const apply = () => {
    queued = false
    // Read first, then write, so one pointer move costs one layout at most.
    const headings = [...lit].map(heading => [heading, heading.getBoundingClientRect()] as const)
    const box = host?.getBoundingClientRect()

    root.style.setProperty('--mx', x.toFixed(1) + 'px')
    root.style.setProperty('--my', y.toFixed(1) + 'px')
    light.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
    lattice.style.setProperty('--ax', x.toFixed(1) + 'px')
    lattice.style.setProperty('--ay', y.toFixed(1) + 'px')

    for (const [heading, rect] of headings) {
      if (!rect.width) continue
      // The bright band of the gradient lands under the pointer.
      const across = clamp((x - rect.left) / rect.width, -0.4, 1.4)
      heading.style.setProperty('--hx', clamp((1.056 - across) / 1.4 * 100, 0, 100).toFixed(1) + '%')
    }

    if (host && box && box.width && box.height) {
      host.style.setProperty('--px', (x - box.left).toFixed(1) + 'px')
      host.style.setProperty('--py', (y - box.top).toFixed(1) + 'px')
      if (host === tilted) {
        // Wide rows turn less, so the far end never swings far.
        const most = 4 * Math.min(1, 440 / box.width)
        const tip = 4 * Math.min(1, 320 / box.height)
        host.style.setProperty('--ry', (((x - box.left) / box.width - 0.5) * 2 * most).toFixed(2) + 'deg')
        host.style.setProperty('--rx', ((0.5 - (y - box.top) / box.height) * 2 * tip).toFixed(2) + 'deg')
      }
    }
  }

  addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return
    x = event.clientX
    y = event.clientY
    const next = event.target instanceof Element ? event.target.closest<HTMLElement>('.atmos-host') : null
    if (next !== host) {
      settle(tilted)
      host = next
      tilted = host && innerWidth >= 760 && host.matches(TILTS) ? host : null
      tilted?.classList.add('atmos-tilt')
    }
    if (!queued) { queued = true; requestAnimationFrame(apply) }
  }, { passive: true })

  document.documentElement.addEventListener('pointerleave', () => {
    settle(tilted)
    host = tilted = null
  })
}
