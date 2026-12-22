// The molecular field: atoms that diffuse, bond and break across every page.
// The physics is in src/sim/particles.ts (Brownian diffusion and a
// Lennard-Jones style pair force). This file adds the pointer, the scroll
// drift and the drawing. It is decoration: the page is complete without it,
// and it is left out when reduced motion is requested.

import '../styles/field.css'
import { createState, defaults, normalSource, seeded, step, type World } from '../sim/particles.ts'

const TAU = Math.PI * 2
const LEVEL = 0.6          // brightness of the resting field. 1 is the full effect
const QUIET = 0.88         // share of the field that is wiped behind a reading column
const DENSITY = 1250       // square pixels of viewport for each atom
const TEXT = 'p, li, td, th, dd, dt, blockquote, figcaption, h1, h2, h3, h4, h5, h6'
const BOND = 34            // pairs closer than this are drawn as bonds, px
const REACH = 150          // radius of the pointer's pull, px
const CLUSTER = 120        // atoms and bonds inside this radius are drawn bright
const WAVE_LIFE = 0.9      // seconds a shockwave lasts
const WAVE_SPEED = 780     // px per second
const WAVE_BAND = 48       // half width of the shockwave front, px
const PARALLAX = [0.03, 0.07, 0.13]
const RADIUS = [0.9, 1.35, 2]

const palettes = {
  dark: { ink: '242,241,237', hot: '255,64,37', amber: '255,176,58', core: '255,244,236', alpha: [0.26, 0.38, 0.5], bond: [0.05, 0.1, 0.17] },
  light: { ink: '24,26,30', hot: '205,44,20', amber: '168,98,0', core: '120,22,8', alpha: [0.22, 0.32, 0.44], bond: [0.05, 0.09, 0.15] }
}

interface Wave { x: number; y: number; age: number; power: number }

export function init(): void {
  try {
    start()
  } catch {
    // The page is complete without the field.
    document.querySelector('canvas.field')?.remove()
  }
}

function start(): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (document.querySelector('canvas.field')) return
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return
  const ctx = context
  canvas.className = 'field'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.append(canvas)

  const root = document.documentElement
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
  const cap = fine ? 1600 : 450
  const floor = fine ? 160 : 120
  const random = seeded((Math.random() * 4294967296) >>> 0)
  const normal = normalSource(random)
  // Created on a unit square and scaled to the viewport by the first resize.
  const state = createState(cap, 1, 1, random)
  const layer = new Uint8Array(cap)
  const tint = new Uint8Array(cap)
  for (let i = 0; i < cap; i++) {
    const depth = random()
    layer[i] = depth < 0.42 ? 0 : depth < 0.78 ? 1 : 2
    const colour = random()
    tint[i] = colour < 0.07 ? 1 : colour < 0.12 ? 2 : 0
  }
  const world: World = { width: 1, height: 1, wrap: true, pairs: true, bond: BOND }
  let width = 1
  let height = 1
  let dpr = 1
  let target = cap

  // ---------- Colours, which follow the theme ----------
  let pal = palettes.dark
  let atomStyle: string[][] = []
  let haloStyle: string[] = []
  let bondStyle: string[] = []
  let tone = ''
  const restyle = () => {
    // The light theme keeps some surfaces dark, such as the homepage stage. The field follows the surface.
    const light = root.classList.contains('light')
    const under = light ? document.elementFromPoint(root.clientWidth / 2, innerHeight / 2) : null
    const next = light && !under?.closest('.always-dark') ? 'light' : 'dark'
    if (next === tone) return
    tone = next
    canvas.dataset.tone = tone
    pal = tone === 'light' ? palettes.light : palettes.dark
    const colours = [pal.ink, pal.hot, pal.amber]
    atomStyle = pal.alpha.map(alpha => colours.map((colour, t) => `rgba(${colour},${Math.min(1, alpha * LEVEL * (t ? 1.5 : 1)).toFixed(3)})`))
    haloStyle = colours.map(colour => `rgba(${colour},${(0.09 * LEVEL).toFixed(3)})`)
    bondStyle = pal.bond.map(alpha => `rgba(${pal.ink},${(alpha * LEVEL).toFixed(3)})`)
  }
  restyle()
  new MutationObserver(restyle).observe(root, { attributes: true, attributeFilter: ['class'] })

  // ---------- Size, atom count and the quiet zone over the reading column ----------
  let quietLeft = 0
  let quietRight = 0
  const measure = () => {
    restyle()
    const column = document.querySelector('article[data-lesson]')
    if (!column) { quietLeft = quietRight = 0; return }
    const box = column.getBoundingClientRect()
    quietLeft = box.left
    quietRight = box.right
  }
  const publish = () => { canvas.dataset.atoms = String(state.count) }
  const resize = () => {
    const w = root.clientWidth
    const h = innerHeight
    if (!w || !h) return
    const sx = w / width
    const sy = h / height
    for (let i = 0; i < cap; i++) { state.x[i] *= sx; state.y[i] *= sy }
    width = w
    height = h
    dpr = Math.min(devicePixelRatio || 1, 1.5)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    world.width = w
    world.height = h
    target = Math.max(floor, Math.min(cap, Math.round(w * h / DENSITY)))
    state.count = Math.min(state.count, target)
    publish()
    measure()
  }
  resize()
  addEventListener('resize', resize, { passive: true })

  // ---------- Pointer, on devices that have a precise one ----------
  const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false, down: false, moved: 0, text: false }
  const waves: Wave[] = []
  let charge = 0
  // How lively the cluster is: 1 while the pointer moves, falling to 0 once it rests, so a
  // pointer left over a paragraph does not keep a bright clump of atoms on the text.
  let lively = 0
  // How much the cluster steps back: 1 over text and inside a reading column, 0 elsewhere.
  let hush = 0
  let stirred = performance.now()
  const wake = () => { stirred = performance.now() }
  if (fine) {
    addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return
      const now = performance.now()
      if (pointer.active) {
        const gap = Math.max(8, now - pointer.moved) / 1000
        pointer.vx += ((event.clientX - pointer.x) / gap - pointer.vx) * 0.5
        pointer.vy += ((event.clientY - pointer.y) / gap - pointer.vy) * 0.5
      }
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.active = true
      pointer.moved = now
      pointer.text = event.target instanceof Element && event.target.closest(TEXT) !== null
      wake()
    }, { passive: true })
    addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch' || event.button !== 0) return
      pointer.x = event.clientX
      pointer.y = event.clientY
      pointer.active = true
      pointer.down = true
      wake()
    }, { passive: true })
    const release = () => {
      if (!pointer.down) return
      pointer.down = false
      // A shockwave: an immediate push on the cluster, then a front that travels outward.
      const power = 0.55 + 0.75 * charge
      const reach = REACH * 1.2
      const { x, y, vx, vy, count } = state
      for (let i = 0; i < count; i++) {
        const dx = x[i] - pointer.x
        const dy = y[i] - pointer.y
        const d2 = dx * dx + dy * dy
        if (d2 > reach * reach) continue
        const d = Math.sqrt(d2) || 1
        const push = (260 + 520 * charge) * (1 - d / reach)
        vx[i] += dx / d * push
        vy[i] += dy / d * push
      }
      if (waves.length < 6) waves.push({ x: pointer.x, y: pointer.y, age: 0, power })
      wake()
    }
    addEventListener('pointerup', release, { passive: true })
    addEventListener('pointercancel', () => { pointer.down = false }, { passive: true })
    root.addEventListener('pointerleave', () => { pointer.active = false; pointer.down = false }, { passive: true })
    addEventListener('blur', () => { pointer.active = false; pointer.down = false })
  }

  // ---------- Scroll gives the layers a drift, the near ones more ----------
  let lastScroll = scrollY
  let pendingScroll = 0
  addEventListener('scroll', () => {
    pendingScroll += scrollY - lastScroll
    lastScroll = scrollY
    wake()
  }, { passive: true })

  function interact(dt: number): void {
    const { x, y, vx, vy, count } = state
    charge += ((pointer.down ? 1 : 0) - charge) * Math.min(1, dt * (pointer.down ? 1.6 : 5))
    const moving = pointer.active && (pointer.down || performance.now() - pointer.moved < 700)
    lively += ((moving ? 1 : 0) - lively) * Math.min(1, dt * (moving ? 7 : 0.9))
    const reading = pointer.text || (quietRight > quietLeft && pointer.x > quietLeft && pointer.x < quietRight)
    hush += ((reading ? 1 : 0) - hush) * Math.min(1, dt * 6)
    if (performance.now() - pointer.moved > 60) { pointer.vx *= 0.8; pointer.vy *= 0.8 }

    if (pendingScroll) {
      const shift = Math.max(-240, Math.min(240, pendingScroll))
      pendingScroll = 0
      for (let i = 0; i < count; i++) y[i] -= shift * PARALLAX[layer[i]]
    }

    if (pointer.active) {
      // Atoms are pulled toward a shell around the pointer, where they crowd
      // together and bond. Holding the button tightens and spins the cluster.
      // Over text nothing is gathered, so the words under the pointer stay clear.
      const pull = 420 * (0.3 + 0.7 * lively) * (1 - hush) + 1500 * charge
      const swirl = 900 * charge
      const core = 30 - 12 * charge
      const drag = 2.2 * dt
      const reach2 = REACH * REACH
      for (let i = 0; i < count; i++) {
        const dx = pointer.x - x[i]
        const dy = pointer.y - y[i]
        const d2 = dx * dx + dy * dy
        if (d2 > reach2) continue
        const d = Math.sqrt(d2) || 1
        const nx = dx / d
        const ny = dy / d
        const k = 1 - d / REACH
        const a = d > core ? pull * k : -pull * 0.5 * (1 - d / core)
        vx[i] += (nx * a - ny * swirl * k) * dt + pointer.vx * k * drag
        vy[i] += (ny * a + nx * swirl * k) * dt + pointer.vy * k * drag
      }
    }

    for (let w = waves.length - 1; w >= 0; w--) {
      const wave = waves[w]
      wave.age += dt
      if (wave.age > WAVE_LIFE) { waves.splice(w, 1); continue }
      const radius = 50 + WAVE_SPEED * wave.age
      const fade = 1 - wave.age / WAVE_LIFE
      const outer = radius + WAVE_BAND
      const inner = Math.max(0, radius - WAVE_BAND)
      for (let i = 0; i < count; i++) {
        const dx = x[i] - wave.x
        const dy = y[i] - wave.y
        const d2 = dx * dx + dy * dy
        if (d2 > outer * outer || d2 < inner * inner) continue
        const d = Math.sqrt(d2) || 1
        const push = wave.power * 2600 * fade * (1 - Math.abs(d - radius) / WAVE_BAND) * dt
        vx[i] += dx / d * push
        vy[i] += dy / d * push
      }
    }
  }

  function draw(): void {
    const { x, y, count, bondA, bondB, bondR, bonds } = state
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    // Bonds, in three strengths: the closer the pair, the stronger the line.
    ctx.lineWidth = 1
    for (let level = 0; level < 3; level++) {
      ctx.beginPath()
      for (let k = 0; k < bonds; k++) {
        const s = 1 - bondR[k] / BOND
        if ((s < 0.3 ? 0 : s < 0.6 ? 1 : 2) !== level) continue
        const a = bondA[k]
        const b = bondB[k]
        // An atom that wrapped around an edge this step leaves its bond behind.
        if (Math.abs(x[a] - x[b]) > BOND * 2 || Math.abs(y[a] - y[b]) > BOND * 2) continue
        ctx.moveTo(x[a], y[a])
        ctx.lineTo(x[b], y[b])
      }
      ctx.strokeStyle = bondStyle[level]
      ctx.stroke()
    }

    // Atoms, on three depth layers. A few carry the accent colours and a halo.
    for (let l = 0; l < 3; l++) {
      for (let t = 0; t < 3; t++) {
        const r = RADIUS[l] * (t ? 1.25 : 1)
        ctx.beginPath()
        for (let i = 0; i < count; i++) {
          if (layer[i] !== l || tint[i] !== t) continue
          ctx.moveTo(x[i] + r, y[i])
          ctx.arc(x[i], y[i], r, 0, TAU)
        }
        ctx.fillStyle = atomStyle[l][t]
        ctx.fill()
      }
    }
    for (let t = 1; t < 3; t++) {
      ctx.beginPath()
      for (let i = 0; i < count; i++) {
        if (tint[i] !== t) continue
        const r = RADIUS[layer[i]] * 3.6
        ctx.moveTo(x[i] + r, y[i])
        ctx.arc(x[i], y[i], r, 0, TAU)
      }
      ctx.fillStyle = haloStyle[t]
      ctx.fill()
    }

    // The reading column of a lesson stays quiet: most of the field is wiped there.
    if (quietRight > quietLeft) {
      const edge = 70
      const span = quietRight - quietLeft + 2 * edge
      const wipe = ctx.createLinearGradient(quietLeft - edge, 0, quietRight + edge, 0)
      wipe.addColorStop(0, 'rgba(0,0,0,0)')
      wipe.addColorStop(edge / span, `rgba(0,0,0,${QUIET})`)
      wipe.addColorStop(1 - edge / span, `rgba(0,0,0,${QUIET})`)
      wipe.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = wipe
      ctx.fillRect(quietLeft - edge, 0, span, height)
      ctx.globalCompositeOperation = 'source-over'
    }

    // The cluster held by the pointer: a glow, bright bonds and bright atoms. It is at full
    // strength while the pointer moves or is held down, and quieter at rest and over text.
    if (pointer.active) {
      const level = Math.min(1, (0.25 + 0.75 * lively) * (1 - 0.9 * hush) + charge)
      const glow = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, REACH)
      glow.addColorStop(0, `rgba(${pal.hot},${(0.08 * level + 0.26 * charge).toFixed(3)})`)
      glow.addColorStop(0.45, `rgba(${pal.hot},${(0.025 * level + 0.08 * charge).toFixed(3)})`)
      glow.addColorStop(1, `rgba(${pal.hot},0)`)
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(pointer.x, pointer.y, REACH, 0, TAU)
      ctx.fill()

      const near2 = CLUSTER * CLUSTER
      ctx.beginPath()
      for (let k = 0; k < bonds; k++) {
        const a = bondA[k]
        const b = bondB[k]
        const mx = (x[a] + x[b]) / 2 - pointer.x
        const my = (y[a] + y[b]) / 2 - pointer.y
        if (mx * mx + my * my > near2) continue
        if (Math.abs(x[a] - x[b]) > BOND * 2 || Math.abs(y[a] - y[b]) > BOND * 2) continue
        ctx.moveTo(x[a], y[a])
        ctx.lineTo(x[b], y[b])
      }
      ctx.strokeStyle = `rgba(${pal.hot},${Math.min(1, 0.3 * level + 0.4 * charge).toFixed(3)})`
      ctx.lineWidth = 1.25
      ctx.stroke()

      ctx.beginPath()
      for (let i = 0; i < count; i++) {
        const dx = x[i] - pointer.x
        const dy = y[i] - pointer.y
        if (dx * dx + dy * dy > near2) continue
        const r = RADIUS[layer[i]] + 0.9
        ctx.moveTo(x[i] + r, y[i])
        ctx.arc(x[i], y[i], r, 0, TAU)
      }
      ctx.fillStyle = `rgba(${pal.core},${(0.04 + 0.6 * level).toFixed(3)})`
      ctx.fill()
    }

    // Shockwave fronts.
    for (const wave of waves) {
      const fade = (1 - wave.age / WAVE_LIFE) ** 2
      const radius = 50 + WAVE_SPEED * wave.age
      ctx.beginPath()
      ctx.arc(wave.x, wave.y, radius, 0, TAU)
      ctx.strokeStyle = `rgba(${pal.hot},${Math.min(1, 0.5 * fade * wave.power).toFixed(3)})`
      ctx.lineWidth = 0.6 + 2.6 * fade
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(wave.x, wave.y, radius * 0.82, 0, TAU)
      ctx.strokeStyle = `rgba(${pal.ink},${(0.16 * fade).toFixed(3)})`
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }

  // ---------- The loop, with a governor that sheds atoms when frames run slow ----------
  let raf = 0
  let last = 0
  let average = 1 / 60
  let frames = 0
  let skip = false
  function frame(now: number): void {
    raf = requestAnimationFrame(frame)
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60
    last = now
    average += (dt - average) * 0.06
    frames++
    if (frames % 45 === 0) {
      if (average > 0.024 && state.count > floor) {
        state.count = Math.max(floor, Math.floor(state.count * 0.8))
        publish()
      } else if (average < 0.0185 && state.count < target) {
        state.count = Math.min(target, Math.ceil(state.count * 1.06) + 4)
        publish()
      }
    }
    if (frames % 90 === 0) measure()
    // At rest the field runs at half rate. Any movement brings it back to full rate.
    const resting = now - stirred > 2500 && !waves.length && charge < 0.02
    if (resting) {
      skip = !skip
      if (skip) return
    }
    const h = Math.min(resting ? dt * 2 : dt, 1 / 30)
    interact(h)
    step(state, h, defaults, normal, world)
    draw()
  }
  const run = () => {
    if (raf || document.hidden) return
    last = 0
    raf = requestAnimationFrame(frame)
    canvas.dataset.state = 'running'
  }
  const halt = () => {
    cancelAnimationFrame(raf)
    raf = 0
    canvas.dataset.state = 'paused'
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? halt() : run()))
  addEventListener('pagehide', halt)
  addEventListener('pageshow', run)
  run()
}
