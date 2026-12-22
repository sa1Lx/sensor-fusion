// The 3D car in the sensor map. The picture, the sensor links and the caption
// are in the HTML. This loads the 3D scene when the figure comes near the
// viewport, and leaves the picture in place when WebGL is not available.

import type { CarPoint, CarScene, SensorKey } from '../../scenes/car/scene.ts'

const SVG = 'http://www.w3.org/2000/svg'

export function initCar() {
  const figure = document.querySelector<HTMLElement>('.sensor-map')
  const stage = figure?.querySelector<HTMLElement>('.car-stage')
  const canvas = stage?.querySelector<HTMLCanvasElement>('.car-canvas')
  const layer = stage?.querySelector<HTMLElement>('.car-labels')
  const leaders = stage?.querySelector<SVGSVGElement>('.car-leaders')
  const panel = stage?.querySelector<HTMLElement>('.car-panel')
  if (!figure || !stage || !canvas || !layer || !leaders || !panel) return

  const links = [...figure.querySelectorAll<HTMLAnchorElement>('.sensors a[data-sensor]')]
  const resetButton = stage.querySelector<HTMLButtonElement>('.car-reset')
  const xrayButton = stage.querySelector<HTMLButtonElement>('.car-xray')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let scene: CarScene | undefined
  let selected: SensorKey | null = null
  let manualXray = false
  let visible = false

  const spots = new Map<SensorKey, { button: HTMLButtonElement; line: SVGLineElement; link: HTMLAnchorElement }>()
  for (const link of links) {
    const name = link.dataset.sensor as SensorKey
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'car-spot'
    button.setAttribute('aria-label', `Show the ${link.textContent?.trim()} on the car`)
    button.setAttribute('aria-pressed', 'false')
    button.innerHTML = '<i></i><span></span>'
    button.querySelector('span')!.textContent = link.textContent?.trim() ?? ''
    button.addEventListener('click', () => select(selected === name ? null : name))
    layer.append(button)
    const line = document.createElementNS(SVG, 'line')
    leaders.append(line)
    spots.set(name, { button, line, link })
    link.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') select(name) })
    link.addEventListener('focus', () => select(name))
  }

  function select(name: SensorKey | null) {
    selected = name
    scene?.focus(name)
    for (const [each, { button, link }] of spots) {
      button.classList.toggle('on', each === name)
      button.setAttribute('aria-pressed', String(each === name))
      link.classList.toggle('on', each === name)
    }
    stage!.classList.toggle('focused', Boolean(name))
    const spot = name && spots.get(name)
    panel!.hidden = !spot
    if (spot) {
      panel!.querySelector('strong')!.textContent = spot.link.textContent?.trim() ?? ''
      panel!.querySelector('p')!.textContent = spot.link.dataset.note ?? ''
      panel!.querySelector('a')!.href = spot.link.href
    }
    xrayButton?.setAttribute('aria-pressed', String(manualXray || Boolean(name)))
  }

  // Labels sit beside their marker and are nudged apart when two would collide.
  function place(points: CarPoint[], first: boolean) {
    const width = stage!.clientWidth, height = stage!.clientHeight
    const compact = width < 700
    const placed: { x: number; y: number }[] = []
    for (const point of [...points].sort((a, b) => a.y - b.y)) {
      const spot = spots.get(point.key)
      if (!spot) continue
      const show = point.visible
      spot.button.style.visibility = spot.line.style.visibility = show ? 'visible' : 'hidden'
      if (!show) continue
      let x = point.x, y = point.y
      if (!compact) {
        const side = point.x < width / 2 ? -1 : 1
        x = Math.min(width - 110, Math.max(110, point.x + side * 84))
        y = Math.min(height - 28, Math.max(64, point.y - 58))
        for (const other of placed) if (Math.abs(other.x - x) < 200 && Math.abs(other.y - y) < 34) y = other.y + 34
        placed.push({ x, y })
      }
      spot.button.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`
      spot.line.setAttribute('x1', point.x.toFixed(1)); spot.line.setAttribute('y1', point.y.toFixed(1))
      spot.line.setAttribute('x2', x.toFixed(1)); spot.line.setAttribute('y2', (y + (compact ? 0 : 13)).toFixed(1))
    }
    if (first) figure!.classList.add('ready')
  }

  async function start() {
    try {
      const { createCarScene, webglAvailable } = await import('../../scenes/car/scene.ts')
      if (!webglAvailable()) return
      scene = createCarScene({
        canvas: canvas!,
        reducedMotion: reduced,
        low: innerWidth < 700 || matchMedia('(pointer: coarse)').matches,
        onFrame: place,
        onClear: () => select(null),
        onLost: () => figure!.classList.remove('ready')
      })
      scene.setActive(visible && !document.hidden)
      addEventListener('pagehide', () => scene?.dispose(), { once: true })
    } catch {
      // The picture stays.
    }
  }

  resetButton?.addEventListener('click', () => { manualXray = false; scene?.reset(); select(null) })
  xrayButton?.addEventListener('click', () => {
    manualXray = !(xrayButton.getAttribute('aria-pressed') === 'true')
    if (!manualXray && selected) select(null)
    scene?.setXray(manualXray)
    xrayButton.setAttribute('aria-pressed', String(manualXray))
  })
  document.addEventListener('visibilitychange', () => scene?.setActive(visible && !document.hidden))

  // Draw only while the stage is on screen. Fetch the 3D code one viewport early.
  new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting)
    scene?.setActive(visible && !document.hidden)
  }).observe(stage)
  const near = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    near.disconnect()
    if (document.readyState === 'complete') start()
    else addEventListener('load', start, { once: true })
  }, { rootMargin: '100% 0px' })
  near.observe(figure)
}
