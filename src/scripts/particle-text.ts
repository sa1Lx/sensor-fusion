// Headings made of particles. A heading in view breaks into dust and pulls
// itself back together. A heading that scrolls into view assembles from
// scattered dust. Afterwards the pointer can blow the letters apart.
//
// The real text never leaves the page. It is only made transparent while the
// particles stand in for it, and it comes back on any failure and after a
// few seconds at the latest. Nothing here runs with reduced motion.

import '../styles/particle-text.css'

type State = 'new' | 'assemble' | 'disturb' | 'fading' | 'idle'

interface Layer {
  el: HTMLElement
  cap: number
  canvas: HTMLCanvasElement | null
  ctx: CanvasRenderingContext2D | null
  n: number
  x: Float32Array
  y: Float32Array
  vx: Float32Array
  vy: Float32Array
  tx: Float32Array
  ty: Float32Array
  hold: Float32Array
  ink: Uint8Array
  spark: Uint8Array
  palette: string[]
  additive: boolean
  size: number
  pad: number
  width: number
  height: number
  hostW: number
  hostH: number
  dpr: number
  ox: number
  oy: number
  left: number
  top: number
  state: State
  time: number
  longest: number
  kick: number
  spread: number
  inView: boolean
  assembled: boolean
  safety: number
  tries: number
}

const SELECTOR = '.hero-title, #drift-title, article h1, .page h1, .home-main h2.heading'
const NONE = new Float32Array(0)
const STRETCH: [number, string][] = [
  [50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, 'normal'],
  [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded']
]

export function init(): void {
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!('IntersectionObserver' in window)) return
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve()
    void fonts.then(() => start()).catch(() => {})
  } catch {
    // The headings stay as plain text.
  }
}

function parseColour(value: string): [number, number, number, number] | null {
  const match = /^rgba?\(([^)]+)\)/.exec(value.trim())
  if (!match) return null
  const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  if (parts.length < 3 || parts.some(part => !Number.isFinite(part))) return null
  return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1]
}

/** The colour the text is painted in. Text filled through a clipped background reports none, so a theme colour stands in. */
function inkOf(el: Element): string {
  const style = getComputedStyle(el)
  for (const value of [style.getPropertyValue('-webkit-text-fill-color'), style.color]) {
    const colour = parseColour(value)
    if (colour && colour[3] > 0.5) return `rgb(${Math.round(colour[0])}, ${Math.round(colour[1])}, ${Math.round(colour[2])})`
  }
  const dark = Boolean(el.closest('.always-dark')) || !document.documentElement.classList.contains('light')
  return dark ? 'rgb(242, 241, 237)' : 'rgb(19, 21, 23)'
}

function setStretch(g: CanvasRenderingContext2D, value: string): void {
  const percent = parseFloat(value)
  if (!Number.isFinite(percent)) return
  let best = STRETCH[4]
  for (const entry of STRETCH) if (Math.abs(entry[0] - percent) < Math.abs(best[0] - percent)) best = entry
  try {
    (g as unknown as { fontStretch: string }).fontStretch = best[1]
  } catch {
    // Older browsers draw at normal width. Each glyph is still fitted to its measured box.
  }
}

function visible(el: Element | null): boolean {
  if (!el) return false
  const check = (el as Element & { checkVisibility?: (options?: Record<string, boolean>) => boolean }).checkVisibility
  if (typeof check !== 'function') return true
  try {
    return check.call(el, { checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })
  } catch {
    return true
  }
}

function start(): void {
  const root = document.documentElement
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
  const targets = [...new Set(document.querySelectorAll<HTMLElement>(SELECTOR))]
  if (!targets.length) return

  const tokens = getComputedStyle(root)
  const ember = tokens.getPropertyValue('--red').trim() || '#ff4025'
  const amber = tokens.getPropertyValue('--amber').trim() || '#e9a23b'
  const pointer = { x: -9999, y: -9999, known: false, moved: 0 }
  let frameId = 0
  let last = 0
  let dead = false

  const layers: Layer[] = targets.map(el => ({
    el, cap: el.matches('h1, #drift-title') ? 5000 : 2200,
    canvas: null, ctx: null, n: 0,
    x: NONE, y: NONE, vx: NONE, vy: NONE, tx: NONE, ty: NONE, hold: NONE,
    ink: new Uint8Array(0), spark: new Uint8Array(0), palette: [], additive: true,
    size: 2, pad: 0, width: 0, height: 0, hostW: 0, hostH: 0, dpr: 1, ox: 0, oy: 0, left: 0, top: 0,
    state: 'new', time: 0, longest: 0, kick: 0, spread: 0, inView: false, assembled: false, safety: 0, tries: 0
  }))

  const active = () => layers.reduce((sum, layer) => sum + (layer.state === 'assemble' || layer.state === 'disturb' ? layer.n : 0), 0)

  /** Reads the letter shapes of a heading into target points. The DOM is not changed. */
  function sample(layer: Layer): boolean {
    const el = layer.el
    const host = el.getBoundingClientRect()
    if (host.width < 8 || host.height < 8) return false
    const fontSize = parseFloat(getComputedStyle(el).fontSize) || 16
    const margin = Math.ceil(fontSize * 0.3)
    const w = Math.ceil(host.width) + margin * 2
    const h = Math.ceil(host.height) + margin * 2
    if (w * h > 2_600_000) return false
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const g = off.getContext('2d', { willReadFrequently: true })
    if (!g) return false
    g.textBaseline = 'alphabetic'
    const palette: string[] = []
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let drawn = 0
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? ''
      const parent = node.parentElement
      if (!parent || !text.trim()) continue
      const style = getComputedStyle(parent)
      g.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      setStretch(g, style.fontStretch)
      const colour = inkOf(parent)
      let index = palette.indexOf(colour)
      if (index < 0 && palette.length < 5) index = palette.push(colour) - 1
      if (index < 0) index = 0
      // The red channel carries the palette index, so each particle keeps the colour of its own span.
      g.fillStyle = `rgb(${40 * (index + 1)}, 0, 0)`
      const spacing = parseFloat(style.letterSpacing) || 0
      const upper = style.textTransform === 'uppercase'
      const size = parseFloat(style.fontSize) || fontSize
      const metrics = g.measureText('Hxg')
      const ascent = metrics.fontBoundingBoxAscent || size * 0.8
      const descent = metrics.fontBoundingBoxDescent || size * 0.2
      for (let i = 0; i < text.length; i++) {
        const raw = text[i]
        if (!raw.trim()) continue
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const box = range.getClientRects()[0]
        if (!box || box.width < 0.5) continue
        const glyph = upper ? raw.toUpperCase() : raw
        const advance = g.measureText(glyph).width
        const scale = advance > 0 ? Math.min(1.5, Math.max(0.6, (box.width - spacing) / advance)) : 1
        const baseline = box.top - host.top + (box.height - (ascent + descent)) / 2 + ascent
        g.setTransform(scale, 0, 0, 1, box.left - host.left + margin, margin)
        g.fillText(glyph, 0, baseline)
        drawn++
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0)
    if (!drawn) return false

    const data = g.getImageData(0, 0, w, h).data
    let filled = 0
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (data[(y * w + x) * 4 + 3] > 110) filled++
    filled *= 4
    if (filled < 40) return false
    const step = Math.max(1.6, Math.sqrt(filled / layer.cap))
    const points: number[] = []
    const inks: number[] = []
    for (let y = step / 2; y < h; y += step) {
      for (let x = step / 2; x < w; x += step) {
        const at = ((y | 0) * w + (x | 0)) * 4
        if (data[at + 3] > 110) {
          points.push(x - margin, y - margin)
          inks.push(Math.min(palette.length - 1, Math.max(0, Math.round(data[at] / 40) - 1)))
        }
      }
    }
    const n = inks.length
    if (!n) return false
    layer.n = n
    layer.x = new Float32Array(n)
    layer.y = new Float32Array(n)
    layer.vx = new Float32Array(n)
    layer.vy = new Float32Array(n)
    layer.tx = new Float32Array(n)
    layer.ty = new Float32Array(n)
    layer.hold = new Float32Array(n)
    layer.ink = new Uint8Array(inks)
    layer.spark = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      layer.tx[i] = points[i * 2]
      layer.ty[i] = points[i * 2 + 1]
      const roll = Math.random()
      layer.spark[i] = roll < 0.09 ? 1 : roll < 0.15 ? 2 : 0
    }
    layer.palette = palette
    const first = parseColour(palette[0])
    layer.additive = first ? first[0] * 0.3 + first[1] * 0.59 + first[2] * 0.11 > 140 : true
    layer.size = Math.max(1.3, step * 0.96)
    layer.hostW = host.width
    layer.hostH = host.height
    layer.pad = Math.round(Math.min(190, Math.max(70, innerWidth * 0.12)))
    return true
  }

  /** Makes or resizes the canvas that draws a heading's particles. */
  function stage(layer: Layer): boolean {
    if (!layer.canvas) {
      const canvas = document.createElement('canvas')
      canvas.className = 'particle-text'
      canvas.setAttribute('aria-hidden', 'true')
      canvas.hidden = true
      document.body.append(canvas)
      layer.canvas = canvas
      layer.ctx = canvas.getContext('2d')
    }
    const canvas = layer.canvas
    if (!layer.ctx) return false
    layer.dpr = Math.min(2, devicePixelRatio || 1)
    // The canvas is never wider than the viewport, so it cannot widen the page.
    layer.width = Math.min(root.clientWidth, Math.ceil(layer.hostW + layer.pad * 2))
    layer.height = Math.ceil(layer.hostH + layer.pad * 2)
    canvas.width = Math.round(layer.width * layer.dpr)
    canvas.height = Math.round(layer.height * layer.dpr)
    canvas.style.width = layer.width + 'px'
    canvas.style.height = layer.height + 'px'
    return true
  }

  /** Keeps the canvas over its heading, wherever scrolling or an animation has put it. */
  function place(layer: Layer): DOMRect {
    const rect = layer.el.getBoundingClientRect()
    layer.left = Math.min(Math.max(rect.left - layer.pad, 0), Math.max(0, root.clientWidth - layer.width))
    layer.top = rect.top - layer.pad
    layer.ox = rect.left - layer.left
    layer.oy = layer.pad
    if (layer.canvas) layer.canvas.style.transform = `translate3d(${layer.left}px, ${layer.top}px, 0)`
    return rect
  }

  /** Gives the heading back at once and puts the particles away. */
  function restore(layer: Layer): void {
    clearTimeout(layer.safety)
    layer.el.classList.remove('pt-wait', 'pt-dim', 'pt-fade')
    if (layer.canvas) {
      layer.canvas.hidden = true
      layer.canvas.classList.remove('out')
    }
    if (layer.state !== 'new') layer.state = 'idle'
  }

  /** Cross-fades from the particles to the real text. */
  function settle(layer: Layer): void {
    clearTimeout(layer.safety)
    const { n, x, y, vx, vy, tx, ty } = layer
    for (let i = 0; i < n; i++) {
      x[i] = tx[i]
      y[i] = ty[i]
      vx[i] = 0
      vy[i] = 0
    }
    draw(layer)
    layer.state = 'fading'
    layer.assembled = true
    layer.el.classList.add('pt-fade')
    layer.el.classList.remove('pt-wait', 'pt-dim')
    layer.canvas?.classList.add('out')
    layer.safety = window.setTimeout(() => {
      if (layer.state !== 'fading') return
      layer.el.classList.remove('pt-fade')
      if (layer.canvas) layer.canvas.hidden = true
      layer.state = 'idle'
    }, 420)
  }

  /** Starts the entrance. "snap" blows a visible heading apart first. "gather" brings dust in from around it. */
  function begin(layer: Layer, mode: 'snap' | 'gather'): void {
    layer.assembled = true
    if (active() > 11000 || !sample(layer) || !stage(layer)) {
      layer.state = 'idle'
      layer.n = 0
      return
    }
    const rect = place(layer)
    const { n, x, y, vx, vy, tx, ty, hold, hostW, hostH, pad } = layer
    const cx = hostW / 2
    const cy = hostH / 2
    const near = pointer.known && Math.abs(pointer.x - rect.left - cx) < hostW / 2 + 500 && Math.abs(pointer.y - rect.top - cy) < hostH / 2 + 400
    const lx = near ? pointer.x - rect.left : cx
    const ly = near ? pointer.y - rect.top : hostH + pad * 0.8
    let longest = 0
    for (let i = 0; i < n; i++) {
      const sweep = tx[i] / hostW
      if (mode === 'snap') {
        x[i] = tx[i]
        y[i] = ty[i]
        const angle = Math.atan2(ty[i] - cy, tx[i] - cx) + (Math.random() - 0.5) * 1.9
        const speed = 120 + Math.random() * Math.random() * 980
        vx[i] = Math.cos(angle) * speed
        vy[i] = Math.sin(angle) * speed - 70
        hold[i] = 0.3 + Math.random() * 0.32 + sweep * 0.24
      } else {
        const roll = Math.random()
        if (roll < 0.5) {
          const angle = Math.random() * Math.PI * 2
          const distance = 110 + Math.random() * 330
          x[i] = tx[i] + Math.cos(angle) * distance
          y[i] = ty[i] + Math.sin(angle) * distance
        } else if (roll < 0.8) {
          // Beyond the left or right edge of the window, spread out so they arrive as a stream and not as a line.
          const beyond = 20 + Math.random() * 220
          x[i] = Math.random() < 0.5 ? -rect.left - beyond : window.innerWidth - rect.left + beyond
          y[i] = ty[i] + (Math.random() - 0.5) * (hostH + pad)
        } else if (near) {
          const angle = Math.random() * Math.PI * 2
          const distance = Math.sqrt(Math.random()) * 64
          x[i] = lx + Math.cos(angle) * distance
          y[i] = ly + Math.sin(angle) * distance
        } else {
          x[i] = tx[i] + (Math.random() - 0.5) * 260
          y[i] = hostH + pad + 20 + Math.random() * 170
        }
        vx[i] = (Math.random() - 0.5) * 140
        vy[i] = (Math.random() - 0.5) * 140
        hold[i] = sweep * 0.42 + Math.random() * 0.26
      }
      if (hold[i] > longest) longest = hold[i]
    }
    layer.longest = longest
    layer.time = 0
    layer.kick = 0
    layer.state = 'assemble'
    layer.el.classList.remove('pt-fade', 'pt-dim')
    layer.el.classList.add('pt-wait')
    clearTimeout(layer.safety)
    // Whatever happens, the text is back within a few seconds.
    layer.safety = window.setTimeout(() => restore(layer), 3600)
    if (layer.canvas) {
      layer.canvas.classList.remove('out')
      layer.canvas.hidden = false
    }
    draw(layer)
    wake()
  }

  function attempt(layer: Layer, mode: 'snap' | 'gather'): void {
    if (dead || layer.assembled || layer.state !== 'new' || !layer.inView) return
    if (!visible(layer.el.parentElement)) {
      // The heading is in view but its section is still faded out. Look again shortly.
      if (layer.tries++ < 24) window.setTimeout(() => attempt(layer, 'gather'), 250)
      return
    }
    try {
      begin(layer, mode)
    } catch {
      restore(layer)
    }
  }

  /** Hands a settled heading over to its particles so the pointer can push them around. */
  function arm(layer: Layer): boolean {
    const rect = layer.el.getBoundingClientRect()
    if (!layer.n || Math.abs(rect.width - layer.hostW) > 1 || Math.abs(rect.height - layer.hostH) > 1) {
      if (active() > 11000 || !sample(layer)) return false
    }
    if (!stage(layer)) return false
    const { n, x, y, vx, vy, tx, ty } = layer
    for (let i = 0; i < n; i++) {
      x[i] = tx[i]
      y[i] = ty[i]
      vx[i] = 0
      vy[i] = 0
    }
    clearTimeout(layer.safety)
    layer.state = 'disturb'
    layer.kick = 0
    layer.spread = 0
    place(layer)
    draw(layer)
    if (layer.canvas) {
      layer.canvas.classList.remove('out')
      layer.canvas.hidden = false
    }
    layer.el.classList.add('pt-fade', 'pt-dim')
    layer.el.classList.remove('pt-wait')
    return true
  }

  function draw(layer: Layer): void {
    const ctx = layer.ctx
    if (!ctx) return
    const { n, x, y, tx, ty, ink, spark, palette, ox, oy, size } = layer
    const half = size / 2
    ctx.setTransform(layer.dpr, 0, 0, layer.dpr, 0, 0)
    ctx.clearRect(0, 0, layer.width, layer.height)
    ctx.globalCompositeOperation = layer.additive ? 'lighter' : 'source-over'
    // Settled particles take the colour of the text. In flight, some burn vermilion or amber.
    for (let p = 0; p < palette.length; p++) {
      ctx.fillStyle = palette[p]
      for (let i = 0; i < n; i++) {
        if (ink[i] !== p) continue
        if (spark[i] && Math.abs(tx[i] - x[i]) + Math.abs(ty[i] - y[i]) > 2) continue
        ctx.fillRect(ox + x[i] - half, oy + y[i] - half, size, size)
      }
    }
    for (let s = 1; s <= 2; s++) {
      ctx.fillStyle = s === 1 ? ember : amber
      const big = size * 1.25
      for (let i = 0; i < n; i++) {
        if (spark[i] !== s) continue
        if (Math.abs(tx[i] - x[i]) + Math.abs(ty[i] - y[i]) <= 2) continue
        ctx.fillRect(ox + x[i] - big / 2, oy + y[i] - big / 2, big, big)
      }
    }
  }

  function stepAssemble(layer: Layer, dt: number): void {
    const { n, x, y, vx, vy, tx, ty, hold } = layer
    layer.time += dt
    const t = layer.time
    let far = 0
    let fast = 0
    for (let i = 0; i < n; i++) {
      const age = t - hold[i]
      const dx = tx[i] - x[i]
      const dy = ty[i] - y[i]
      const off = Math.abs(dx) + Math.abs(dy)
      let ax = 0
      let ay = 0
      let drag = 2.4
      if (age > 0) {
        const pull = 52 * Math.min(1, age / 0.22)
        ax = dx * pull
        ay = dy * pull
        drag = 10.5
      }
      // Diffusion: the dust jitters while it travels and calms as it arrives.
      const jitter = Math.min(1, off / 70) * 460
      ax += (Math.random() - 0.5) * jitter
      ay += (Math.random() - 0.5) * jitter
      const keep = Math.max(0, 1 - drag * dt)
      vx[i] = (vx[i] + ax * dt) * keep
      vy[i] = (vy[i] + ay * dt) * keep
      x[i] += vx[i] * dt
      y[i] += vy[i] * dt
      if (off > far) far = off
      const speed = Math.abs(vx[i]) + Math.abs(vy[i])
      if (speed > fast) fast = speed
    }
    if ((t > layer.longest + 0.3 && far < 0.9 && fast < 8) || t > 2.7) settle(layer)
  }

  function stepDisturb(layer: Layer, dt: number, rect: DOMRect, now: number): void {
    const { n, x, y, vx, vy, tx, ty } = layer
    const px = pointer.x - rect.left
    const py = pointer.y - rect.top
    const reach = 135
    const reach2 = reach * reach
    if (layer.kick > 0) layer.kick -= dt
    const pull = layer.kick > 0 ? 0 : 36
    let far = 0
    for (let i = 0; i < n; i++) {
      const dx = tx[i] - x[i]
      const dy = ty[i] - y[i]
      const off = Math.abs(dx) + Math.abs(dy)
      let ax = dx * pull
      let ay = dy * pull
      const rx = x[i] - px
      const ry = y[i] - py
      const d2 = rx * rx + ry * ry
      if (d2 < reach2) {
        const d = Math.sqrt(d2) + 0.001
        const push = 1 - d / reach
        const force = 9500 * push * push
        ax += rx / d * force
        ay += ry / d * force
      }
      if (off > 1.5) {
        const jitter = Math.min(1, off / 50) * 560
        ax += (Math.random() - 0.5) * jitter
        ay += (Math.random() - 0.5) * jitter - 26
      }
      const keep = Math.max(0, 1 - (layer.kick > 0 ? 2.2 : 7) * dt)
      vx[i] = (vx[i] + ax * dt) * keep
      vy[i] = (vy[i] + ay * dt) * keep
      x[i] += vx[i] * dt
      y[i] += vy[i] * dt
      if (off > far) far = off
    }
    layer.spread = far
    const away = pointer.x < rect.left - 80 || pointer.x > rect.right + 80 || pointer.y < rect.top - 80 || pointer.y > rect.bottom + 80
    if (layer.kick <= 0 && far < 0.8 && (away || now - pointer.moved > 2600)) settle(layer)
  }

  function frame(now: number): void {
    frameId = 0
    if (dead) return
    const dt = Math.min(0.034, last ? (now - last) / 1000 : 0.016)
    last = now
    let more = false
    try {
      for (const layer of layers) {
        if (layer.state === 'idle' && fine && layer.assembled && layer.inView && pointer.known && now - pointer.moved < 400) {
          const rect = layer.el.getBoundingClientRect()
          const inside = pointer.x > rect.left - 34 && pointer.x < rect.right + 34 && pointer.y > rect.top - 34 && pointer.y < rect.bottom + 34
          if (inside && visible(layer.el)) arm(layer)
        }
        if (layer.state === 'assemble') {
          place(layer)
          stepAssemble(layer, dt)
          if (layer.state === 'assemble') draw(layer)
          more = true
        } else if (layer.state === 'disturb') {
          const rect = place(layer)
          stepDisturb(layer, dt, rect, now)
          if (layer.state === 'disturb') draw(layer)
          // A calm heading under a resting pointer needs no more frames until something moves.
          if (layer.state !== 'disturb' || layer.spread > 0.4 || layer.kick > 0 || now - pointer.moved < 2700) more = true
        } else if (layer.state === 'fading') {
          place(layer)
          more = true
        }
      }
    } catch {
      stop()
      return
    }
    if (more) frameId = requestAnimationFrame(frame)
    else last = 0
  }

  function wake(): void {
    if (!frameId && !dead && !document.hidden) frameId = requestAnimationFrame(frame)
  }

  /** Something went wrong, or the page is being left: give every heading back and do no more. */
  function stop(): void {
    dead = true
    cancelAnimationFrame(frameId)
    for (const layer of layers) {
      restore(layer)
      layer.canvas?.remove()
      layer.canvas = null
      layer.ctx = null
    }
  }

  let first = true
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const layer = layers.find(each => each.el === entry.target)
      if (!layer) continue
      layer.inView = entry.isIntersecting
      if (entry.isIntersecting) {
        // A heading that is already on screen breaks apart and reforms. One that arrives later gathers from dust.
        if (!layer.assembled && layer.state === 'new') attempt(layer, first ? 'snap' : 'gather')
      } else if (layer.state === 'assemble' || layer.state === 'disturb' || layer.state === 'fading') {
        restore(layer)
      }
    }
    first = false
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.2 })
  for (const layer of layers) observer.observe(layer.el)

  if (fine) {
    addEventListener('pointermove', event => {
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.known = true
      pointer.moved = performance.now()
      wake()
    }, { passive: true })
    addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.known = true
      pointer.moved = performance.now()
      for (const layer of layers) {
        if (!layer.inView || !layer.assembled || (layer.state !== 'idle' && layer.state !== 'disturb')) continue
        const rect = layer.el.getBoundingClientRect()
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) continue
        if (!visible(layer.el)) continue
        try {
          if (layer.state === 'idle' && !arm(layer)) continue
          // A full burst from the point that was pressed, then the letters pull back together.
          const { n, x, y, vx, vy } = layer
          const px = event.clientX - rect.left
          const py = event.clientY - rect.top
          for (let i = 0; i < n; i++) {
            const dx = x[i] - px
            const dy = y[i] - py
            const d = Math.hypot(dx, dy) + 0.001
            const speed = (520 + Math.random() * 700) / (1 + d / 220)
            const angle = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.9
            vx[i] += Math.cos(angle) * speed
            vy[i] += Math.sin(angle) * speed
          }
          layer.kick = 0.3
        } catch {
          restore(layer)
        }
      }
      wake()
    }, { passive: true })
  }
  addEventListener('scroll', wake, { passive: true })
  let resizing = 0
  addEventListener('resize', () => {
    clearTimeout(resizing)
    // Old measurements no longer fit. Give the text back and measure again when it is next needed.
    resizing = window.setTimeout(() => {
      for (const layer of layers) {
        if (layer.state !== 'new') restore(layer)
        layer.n = 0
      }
    }, 120)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      for (const layer of layers) if (layer.state === 'assemble' || layer.state === 'disturb' || layer.state === 'fading') restore(layer)
    }
  })
  addEventListener('pagehide', stop, { once: true })
}
