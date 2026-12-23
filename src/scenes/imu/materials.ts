// Procedural materials and textures for the conceptual IMU.
// Nothing here is loaded from disk. Every texture is generated at runtime.

import * as THREE from 'three'
import type { ImuQuality } from './model.ts'

/** Work in parts of a few milliseconds. It yields wherever the page may take a turn. */
export type Steps<T> = Generator<void, T, void>

/** Layer the contact shadow camera renders. Model meshes that should cast it enable this layer. */
export const SHADOW_LAYER = 1

/** Deterministic pseudo random numbers so the unit looks identical on every visit. */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function dataTexture(data: Uint8Array, size: number, repeat: number, anisotropy: number) {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeat, repeat)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

/** Tileable value noise field in [0, 1]. `cells` sets the feature size. */
function field(size: number, cx: number, cy: number, random: () => number) {
  const cellsX = Math.max(2, Math.round(cx)), cellsY = Math.max(2, Math.round(cy))
  const lattice = new Float32Array(cellsX * cellsY)
  for (let i = 0; i < lattice.length; i++) lattice[i] = random()
  const smooth = (t: number) => t * t * (3 - 2 * t)
  // Every lattice row is blended along x once, because many texture rows share it.
  const rows = new Float64Array(cellsY * size)
  for (let x = 0; x < size; x++) {
    const fx = (x / size) * cellsX
    const x0 = Math.floor(fx) % cellsX
    const x1 = (x0 + 1) % cellsX
    const tx = smooth(fx - Math.floor(fx))
    for (let row = 0; row < cellsY; row++) {
      rows[row * size + x] = lattice[row * cellsX + x0] * (1 - tx) + lattice[row * cellsX + x1] * tx
    }
  }
  const out = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cellsY
    const y0 = Math.floor(fy) % cellsY
    const a = y0 * size, b = ((y0 + 1) % cellsY) * size, line = y * size
    const ty = smooth(fy - Math.floor(fy))
    for (let x = 0; x < size; x++) out[line + x] = rows[a + x] * (1 - ty) + rows[b + x] * ty
  }
  return out
}

/** Tangent space normal map from a tileable height field. */
function normalFromHeight(height: Float32Array, size: number, strength: number) {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    const line = y * size, above = ((y + 1) % size) * size, below = ((y + size - 1) % size) * size
    for (let x = 0; x < size; x++) {
      const dx = (height[line + (x + 1) % size] - height[line + (x + size - 1) % size]) * strength
      const dy = (height[above + x] - height[below + x]) * strength
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1)
      const i = (line + x) * 4
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255)
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255)
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255)
      data[i + 3] = 255
    }
  }
  return data
}

function grey(values: Float32Array, size: number, low: number, high: number) {
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(255 * Math.min(1, Math.max(0, low + (high - low) * values[i])))
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  return data
}

/** Bead blasted surface: fine pitting for the normal map and slow blotches for roughness. */
function* blastedTextures(size: number, anisotropy: number) {
  const random = seeded(7341)
  const fine = field(size, size / 2, size / 2, random)
  const mid = field(size, size / 8, size / 8, random)
  const slow = field(size, 6, 6, random)
  yield
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  for (let i = 0; i < height.length; i++) {
    height[i] = fine[i] * 0.7 + mid[i] * 0.3
    rough[i] = slow[i] * 0.65 + fine[i] * 0.35
  }
  const normal = dataTexture(normalFromHeight(height, size, 2.2), size, 1.6, anisotropy)
  yield
  // Roughness is read from the green channel. Values scale the material roughness.
  return { normal, rough: dataTexture(grey(rough, size, 0.8, 1), size, 0.55, anisotropy) }
}

/** Brushed surface: long streaks along the texture v axis. */
function* brushedTextures(size: number, anisotropy: number) {
  const random = seeded(2917)
  const streak = field(size, size / 2, 3, random)
  const wide = field(size, size / 12, 2, random)
  const slow = field(size, 5, 5, random)
  yield
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  for (let i = 0; i < height.length; i++) {
    height[i] = streak[i] * 0.7 + wide[i] * 0.3
    rough[i] = streak[i] * 0.45 + wide[i] * 0.25 + slow[i] * 0.3
  }
  const normal = dataTexture(normalFromHeight(height, size, 1.4), size, 0.9, anisotropy)
  yield
  return { normal, rough: dataTexture(grey(rough, size, 0.72, 1), size, 0.9, anisotropy) }
}

// ---------------------------------------------------------------------------
// Single stroke engraving alphabet. Glyphs are polylines on a 4 x 6 grid, the
// way a laser or pantograph engraver traces lettering. Only the characters the
// markings need are defined.

type Stroke = number[][]
const GLYPHS: Record<string, { w: number; s: Stroke[] }> = {
  A: { w: 4, s: [[[0, 0], [2, 6], [4, 0]], [[0.75, 2.1], [3.25, 2.1]]] },
  C: { w: 4, s: [[[4, 1.1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 4.9]]] },
  D: { w: 4, s: [[[0, 0], [0, 6], [2.8, 6], [4, 4.8], [4, 1.2], [2.8, 0], [0, 0]]] },
  E: { w: 3.6, s: [[[3.6, 0], [0, 0], [0, 6], [3.6, 6]], [[0, 3], [2.8, 3]]] },
  G: { w: 4, s: [[[4, 4.9], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2.9], [2.3, 2.9]]] },
  I: { w: 0.6, s: [[[0.3, 0], [0.3, 6]]] },
  L: { w: 3.4, s: [[[0, 6], [0, 0], [3.4, 0]]] },
  M: { w: 4.6, s: [[[0, 0], [0, 6], [2.3, 2.2], [4.6, 6], [4.6, 0]]] },
  N: { w: 4, s: [[[0, 0], [0, 6], [4, 0], [4, 6]]] },
  O: { w: 4, s: [[[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]]] },
  P: { w: 4, s: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 3.8], [3, 2.8], [0, 2.8]]] },
  R: { w: 4, s: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 3.8], [3, 2.8], [0, 2.8]], [[2, 2.8], [4, 0]]] },
  S: { w: 4, s: [[[0, 1.1], [1, 0], [3, 0], [4, 1], [4, 2.2], [3, 3.1], [1, 3.1], [0, 4], [0, 5], [1, 6], [3, 6], [4, 4.9]]] },
  T: { w: 4, s: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]] },
  U: { w: 4, s: [[[0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]]] },
  X: { w: 4, s: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]] },
  Y: { w: 4, s: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]] },
  Z: { w: 4, s: [[[0, 6], [4, 6], [0, 0], [4, 0]]] },
  '3': { w: 4, s: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 3.9], [3, 3.1], [1.6, 3.1]], [[3, 3.1], [4, 2.2], [4, 1], [3, 0], [1, 0], [0, 1]]] },
  ' ': { w: 2.2, s: [] }
}

/** Draw single stroke text. `x` is the left edge unless `align` says otherwise, `y` the baseline. Returns the width. */
function engrave(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, height: number,
  align: 'left' | 'right' | 'center' = 'left', tracking = 1.5
) {
  const unit = height / 6
  const glyphs = [...text].map(c => GLYPHS[c] ?? GLYPHS[' '])
  const width = glyphs.reduce((sum, g) => sum + g.w + tracking, -tracking) * unit
  let pen = align === 'left' ? x : align === 'right' ? x - width : x - width / 2
  ctx.lineWidth = Math.max(1.25, height * 0.115)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const glyph of glyphs) {
    for (const stroke of glyph.s) {
      ctx.beginPath()
      stroke.forEach(([gx, gy], i) => {
        const px = pen + gx * unit, py = y - gy * unit
        if (i) ctx.lineTo(px, py)
        else ctx.moveTo(px, py)
      })
      ctx.stroke()
    }
    pen += (glyph.w + tracking) * unit
  }
  return width
}

function canvasTexture(canvas: HTMLCanvasElement, anisotropy: number) {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  return { canvas, ctx }
}

/**
 * Lid markings on a transparent ground. The canvas is read with sensor +x
 * pointing up and sensor +y pointing left, which is how the label is applied.
 * `screw` is the offset of the lid screws from the centre as a fraction of the lid width.
 */
function lidEngraving(size: number, lidSize: number, screw: number, anisotropy: number) {
  const { canvas, ctx } = makeCanvas(size, size)
  const s = size
  const mm = s / (lidSize * 10) // pixels per millimetre
  const c = s / 2
  ctx.strokeStyle = ctx.fillStyle = '#ffffff'
  ctx.lineCap = 'butt'
  const line = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
  }
  const thin = Math.max(1, s * 0.0016)
  const bold = Math.max(2, s * 0.0052)

  // Axis triad from the centre of measurement. X up, Y left, Z towards the viewer.
  const reach = 0.29 * s
  const ring = 0.034 * s
  const head = 0.03 * s
  line(c, c - ring, c, c - reach + head * 0.9, bold)
  line(c - ring, c, c - reach + head * 0.9, c, bold)
  ctx.beginPath()
  ctx.moveTo(c, c - reach)
  ctx.lineTo(c - head * 0.42, c - reach + head)
  ctx.lineTo(c + head * 0.42, c - reach + head)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(c - reach, c)
  ctx.lineTo(c - reach + head, c - head * 0.42)
  ctx.lineTo(c - reach + head, c + head * 0.42)
  ctx.closePath()
  ctx.fill()
  // Z symbol: a ring with a centre dot means the axis points out of the surface.
  ctx.lineWidth = bold
  ctx.beginPath()
  ctx.arc(c, c, ring, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(c, c, ring * 0.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineCap = 'round'
  engrave(ctx, 'X', c + 0.03 * s, c - reach + 0.052 * s, 0.042 * s)
  engrave(ctx, 'Y', c - reach + 0.006 * s, c - 0.034 * s, 0.042 * s)
  engrave(ctx, 'Z', c + 0.05 * s, c + 0.084 * s, 0.042 * s)
  ctx.lineCap = 'butt'

  // Datum cross through the centre of measurement, broken around the triad.
  ctx.setLineDash([s * 0.012, s * 0.008])
  line(c + ring * 1.9, c, c + 0.2 * s, c, thin)
  line(c, c + ring * 1.9, c, c + 0.2 * s, thin)
  ctx.setLineDash([])

  // Degree ticks around the datum. Longer every 30 degrees.
  for (let deg = 0; deg < 360; deg += 10) {
    const a = (deg * Math.PI) / 180
    const r0 = 0.066 * s
    const r1 = r0 + (deg % 30 === 0 ? 0.017 : 0.009) * s
    line(c + Math.cos(a) * r0, c + Math.sin(a) * r0, c + Math.cos(a) * r1, c + Math.sin(a) * r1, thin)
  }

  // Centre line witness marks on each edge.
  const edge = 0.028 * s
  for (const [x, y, dx, dy] of [[c, 0.02 * s, 0, 1], [c, 0.98 * s, 0, -1], [0.02 * s, c, 1, 0], [0.98 * s, c, -1, 0]]) {
    line(x, y, x + dx * edge, y + dy * edge, bold * 0.8)
  }

  // Millimetre scale along the rear edge. One scene unit is ten millimetres.
  const scaleY = 0.962 * s
  const span = 26
  for (let i = -span / 2; i <= span / 2; i++) {
    const x = c + i * mm
    const long = i % 5 === 0
    line(x, scaleY, x, scaleY - (long ? 0.02 : 0.011) * s, thin)
  }

  // Designation, lower right of the datum.
  const right = c + screw * s - 0.07 * s
  ctx.lineCap = 'round'
  engrave(ctx, 'IMU', right, 0.672 * s, 0.078 * s, 'right', 1.7)
  ctx.lineCap = 'butt'
  line(right - 0.262 * s, 0.697 * s, right, 0.697 * s, thin)
  ctx.lineCap = 'round'
  engrave(ctx, 'INERTIAL MEASUREMENT UNIT', right, 0.729 * s, 0.0155 * s, 'right', 1.9)

  // Nameplate block.
  const plateW = 0.262 * s, plateH = 0.074 * s
  const plateX = right - plateW, plateY = 0.765 * s
  ctx.lineWidth = thin
  ctx.strokeRect(plateX, plateY, plateW, plateH)
  engrave(ctx, 'CONCEPT MODEL', plateX + plateW / 2, plateY + 0.03 * s, 0.0165 * s, 'center', 2)
  engrave(ctx, '3 ACCEL  3 GYRO', plateX + plateW / 2, plateY + 0.059 * s, 0.0135 * s, 'center', 2)

  return canvasTexture(canvas, anisotropy)
}

/** Short connector legends for the rear face. Canvas x runs along sensor -y, canvas up is sensor +z. */
function rearEngraving(width: number, height: number, anisotropy: number, marks: { text: string; at: number }[]) {
  const { canvas, ctx } = makeCanvas(width, height)
  ctx.strokeStyle = '#ffffff'
  for (const { text, at } of marks) {
    engrave(ctx, text, at * width, height * 0.78, height * 0.56, 'center', 2)
  }
  return canvasTexture(canvas, anisotropy)
}

export interface BoardPart {
  kind: 'core' | 'accel' | 'shield' | 'header' | 'chip' | 'crystal' | 'tantalum' | 'regulator' | 'passive'
  x: number; y: number; w: number; d: number; h: number
}

/** Conceptual component placement, shared by the board texture and the board geometry. */
export function boardLayout(): { parts: BoardPart[]; mounts: [number, number][] } {
  const random = seeded(5120)
  const parts: BoardPart[] = [
    { kind: 'core', x: 0.62, y: 0.58, w: 0.7, d: 0.7, h: 0.46 },
    { kind: 'accel', x: 0.5, y: -0.72, w: 0.5, d: 0.5, h: 0.11 },
    { kind: 'shield', x: -0.82, y: -0.86, w: 1.2, d: 1.24, h: 0.2 },
    { kind: 'header', x: -1.5, y: 0.95, w: 0.3, d: 0.84, h: 0.3 },
    { kind: 'chip', x: -0.52, y: 0.5, w: 0.62, d: 0.62, h: 0.08 },
    { kind: 'chip', x: 1.28, y: -0.2, w: 0.34, d: 0.34, h: 0.07 },
    { kind: 'crystal', x: -0.5, y: 1.22, w: 0.32, d: 0.22, h: 0.1 },
    { kind: 'tantalum', x: 1.3, y: -0.82, w: 0.3, d: 0.17, h: 0.15 },
    { kind: 'tantalum', x: 1.3, y: -1.12, w: 0.3, d: 0.17, h: 0.15 },
    { kind: 'regulator', x: 0.7, y: -1.42, w: 0.3, d: 0.16, h: 0.11 }
  ]
  // Decoupling passives, placed beside the larger parts where there is room.
  const spots: [number, number, boolean][] = [
    [-0.52, 0.02, false], [-0.3, 0.02, false], [-0.74, 0.02, false], [-0.98, 0.36, true], [-0.98, 0.6, true],
    [-0.06, 0.4, true], [-0.06, 0.62, true], [0.12, 1.24, false], [0.34, 1.24, false], [1.2, 0.72, true],
    [1.2, 0.48, true], [0.05, -0.56, true], [0.05, -0.82, true], [0.5, -0.24, false], [0.72, -0.24, false],
    [1.05, 0.18, false], [0.25, -1.4, false], [1.42, 1.0, true], [-1.0, 1.36, false], [0.95, -0.52, false]
  ]
  for (const [x, y, upright] of spots) {
    const tall = random() > 0.6
    parts.push({ kind: 'passive', x, y, w: upright ? 0.06 : 0.12, d: upright ? 0.12 : 0.06, h: tall ? 0.07 : 0.045 })
  }
  return { parts, mounts: [[1.62, 0.02], [-1.62, 0.02], [0, 1.62], [0, -1.62]] }
}

/** Board artwork: matte black solder mask, faint copper under the mask, gold lands. Canvas right is +x, up is +y. */
function boardArtwork(size: number, span: number, anisotropy: number) {
  const { canvas, ctx } = makeCanvas(size, size)
  const random = seeded(8842)
  const px = (v: number) => (v / span + 0.5) * size
  const py = (v: number) => (0.5 - v / span) * size
  const u = size / span
  ctx.fillStyle = '#0c0e0f'
  ctx.fillRect(0, 0, size, size)

  // Copper pour seen through the mask as a faint hatch.
  ctx.strokeStyle = 'rgba(255,255,255,0.022)'
  ctx.lineWidth = Math.max(1, u * 0.012)
  for (let i = -size; i < size * 2; i += u * 0.07) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i + size, size)
    ctx.stroke()
  }

  // Routed traces on a grid with 45 degree jogs.
  const grid = 0.06
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const vias: [number, number][] = []
  for (let n = 0; n < 70; n++) {
    let x = Math.round((random() * 3.3 - 1.65) / grid) * grid
    let y = Math.round((random() * 3.3 - 1.65) / grid) * grid
    let dir = Math.floor(random() * 4)
    ctx.strokeStyle = n % 9 === 0 ? 'rgba(201,166,84,0.20)' : 'rgba(255,255,255,0.075)'
    ctx.lineWidth = u * (n % 9 === 0 ? 0.03 : 0.016)
    ctx.beginPath()
    ctx.moveTo(px(x), py(y))
    vias.push([x, y])
    const legs = 2 + Math.floor(random() * 4)
    for (let leg = 0; leg < legs; leg++) {
      const run = (2 + Math.floor(random() * 9)) * grid
      const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][dir]
      x = Math.max(-1.75, Math.min(1.75, x + dx * run))
      y = Math.max(-1.75, Math.min(1.75, y + dy * run))
      ctx.lineTo(px(x), py(y))
      // A short diagonal before turning.
      const turn = random() > 0.5 ? 1 : 3
      const next = (dir + turn) % 4
      const [nx, ny] = [[1, 0], [0, 1], [-1, 0], [0, -1]][next]
      x = Math.max(-1.75, Math.min(1.75, x + (dx + nx) * grid))
      y = Math.max(-1.75, Math.min(1.75, y + (dy + ny) * grid))
      ctx.lineTo(px(x), py(y))
      dir = next
    }
    ctx.stroke()
    vias.push([x, y])
  }
  // Vias.
  for (const [x, y] of vias) {
    ctx.fillStyle = 'rgba(201,166,84,0.55)'
    ctx.beginPath()
    ctx.arc(px(x), py(y), u * 0.022, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#060707'
    ctx.beginPath()
    ctx.arc(px(x), py(y), u * 0.009, 0, Math.PI * 2)
    ctx.fill()
  }

  const gold = '#c7a352'
  const silk = 'rgba(214,217,220,0.55)'
  const { parts, mounts } = boardLayout()
  const rect = (x: number, y: number, w: number, d: number) => ctx.fillRect(px(x - w / 2), py(y + d / 2), w * u, d * u)
  for (const part of parts) {
    const { kind, x, y, w, d } = part
    ctx.fillStyle = gold
    if (kind === 'passive' || kind === 'tantalum' || kind === 'crystal' || kind === 'regulator') {
      const along = w > d
      const pad = (along ? w : d) * 0.36
      if (along) {
        rect(x - w / 2, y, pad, d * 1.15)
        rect(x + w / 2, y, pad, d * 1.15)
      } else {
        rect(x, y - d / 2, w * 1.15, pad)
        rect(x, y + d / 2, w * 1.15, pad)
      }
    } else if (kind === 'chip' || kind === 'accel') {
      const count = Math.max(4, Math.round(w / 0.075))
      for (let i = 0; i < count; i++) {
        const o = -w / 2 + (w * (i + 0.5)) / count
        rect(x + o, y + d / 2 + 0.03, 0.034, 0.09)
        rect(x + o, y - d / 2 - 0.03, 0.034, 0.09)
        rect(x + w / 2 + 0.03, y + o, 0.09, 0.034)
        rect(x - w / 2 - 0.03, y + o, 0.09, 0.034)
      }
    } else if (kind === 'shield') {
      const fence = 0.05
      rect(x, y + d / 2, w + fence, fence)
      rect(x, y - d / 2, w + fence, fence)
      rect(x + w / 2, y, fence, d + fence)
      rect(x - w / 2, y, fence, d + fence)
    } else if (kind === 'core') {
      rect(x, y, w + 0.1, d + 0.1)
      ctx.fillStyle = '#0c0e0f'
      rect(x, y, w - 0.16, d - 0.16)
    } else if (kind === 'header') {
      for (let i = 0; i < 8; i++) rect(x + 0.24, y - d / 2 + (d * (i + 0.5)) / 8, 0.16, 0.05)
    }
    // Silkscreen outline with a pin one mark.
    if (kind !== 'passive') {
      ctx.strokeStyle = silk
      ctx.lineWidth = Math.max(1, u * 0.01)
      const m = kind === 'shield' ? 0.09 : 0.075
      ctx.strokeRect(px(x - w / 2 - m), py(y + d / 2 + m), (w + m * 2) * u, (d + m * 2) * u)
      ctx.fillStyle = silk
      ctx.beginPath()
      ctx.arc(px(x - w / 2 - m - 0.045), py(y + d / 2 + m), u * 0.016, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  // Mounting lands and fiducials.
  for (const [x, y] of mounts) {
    ctx.fillStyle = gold
    ctx.beginPath()
    ctx.arc(px(x), py(y), u * 0.17, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const [x, y] of [[1.55, -1.36], [-1.36, 1.56], [1.36, 1.5]]) {
    ctx.fillStyle = '#060707'
    ctx.beginPath()
    ctx.arc(px(x), py(y), u * 0.075, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = gold
    ctx.beginPath()
    ctx.arc(px(x), py(y), u * 0.034, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvasTexture(canvas, anisotropy)
}

export interface ImuMaterials {
  body: THREE.MeshPhysicalMaterial
  machined: THREE.MeshPhysicalMaterial
  milled: THREE.MeshPhysicalMaterial
  lid: THREE.MeshPhysicalMaterial
  screw: THREE.MeshStandardMaterial
  gold: THREE.MeshStandardMaterial
  chrome: THREE.MeshStandardMaterial
  collar: THREE.MeshPhysicalMaterial
  tin: THREE.MeshStandardMaterial
  insulator: THREE.MeshStandardMaterial
  elastomer: THREE.MeshStandardMaterial
  cavity: THREE.MeshStandardMaterial
  ptfe: THREE.MeshStandardMaterial
  board: THREE.MeshStandardMaterial
  boardEdge: THREE.MeshStandardMaterial
  ceramic: THREE.MeshStandardMaterial
  plastic: THREE.MeshStandardMaterial
  tantalum: THREE.MeshStandardMaterial
  passive: THREE.MeshStandardMaterial
  lidMarks: THREE.MeshStandardMaterial
  rearMarks: THREE.MeshStandardMaterial
  dispose(): void
}

export interface MaterialOptions {
  quality: ImuQuality
  /** Edge length of the square lid label in scene units. */
  lidSize: number
  /** Lid screw offset from the centre in scene units. */
  screwOffset: number
  /** Edge length of the square the board artwork covers in scene units. */
  boardSpan: number
  /** Width and height of the rear legend strip in scene units, with legend positions as fractions of the width. */
  rear: { width: number; height: number; marks: { text: string; at: number }[] }
}

export function* createImuMaterials(options: MaterialOptions): Steps<ImuMaterials> {
  const high = options.quality === 'high'
  const anisotropy = high ? 8 : 2
  const blasted = yield* blastedTextures(high ? 512 : 256, anisotropy)
  yield
  const brushed = yield* brushedTextures(high ? 512 : 256, anisotropy)
  yield
  const lidMap = lidEngraving(high ? 2048 : 1024, options.lidSize, options.screwOffset / options.lidSize, anisotropy)
  yield
  const boardMap = boardArtwork(high ? 1024 : 512, options.boardSpan, anisotropy)
  boardMap.wrapS = boardMap.wrapT = THREE.ClampToEdgeWrapping
  boardMap.repeat.set(1 / options.boardSpan, 1 / options.boardSpan)
  boardMap.offset.set(0.5, 0.5)
  const rearScale = high ? 256 : 128
  const rearMap = rearEngraving(
    Math.round(options.rear.width * rearScale), Math.round(options.rear.height * rearScale), anisotropy, options.rear.marks
  )
  const textures: THREE.Texture[] = [blasted.normal, blasted.rough, brushed.normal, brushed.rough, lidMap, boardMap, rearMap]

  const body = new THREE.MeshPhysicalMaterial({
    color: 0x494b4f, metalness: 0.92, roughness: 0.56,
    normalMap: blasted.normal, normalScale: new THREE.Vector2(0.42, 0.42), roughnessMap: blasted.rough
  })
  // Diamond cut chamfers and other bare aluminium left bright after anodising.
  const machined = new THREE.MeshPhysicalMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.2 })
  // Pocket floors and standoffs: bare milled aluminium, duller than the chamfers.
  const milled = new THREE.MeshPhysicalMaterial({
    color: 0x8d9196, metalness: 1, roughness: 0.42, roughnessMap: brushed.rough
  })
  const lid = new THREE.MeshPhysicalMaterial({
    color: 0x5d6064, metalness: 0.96, roughness: 0.4,
    normalMap: brushed.normal, normalScale: new THREE.Vector2(0.12, 0.12), roughnessMap: brushed.rough,
    anisotropy: high ? 0.25 : 0, anisotropyRotation: Math.PI / 2
  })
  const screw = new THREE.MeshStandardMaterial({ color: 0x303236, metalness: 1, roughness: 0.3 })
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a84a, metalness: 1, roughness: 0.27 })
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 1, roughness: 0.26 })
  const collar = new THREE.MeshPhysicalMaterial({ color: 0xff4025, metalness: 0.85, roughness: 0.38 })
  const tin = new THREE.MeshStandardMaterial({ color: 0xa9adb1, metalness: 1, roughness: 0.38, roughnessMap: brushed.rough })
  const insulator = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0, roughness: 0.6 })
  const elastomer = new THREE.MeshStandardMaterial({ color: 0x232427, metalness: 0, roughness: 0.7 })
  const cavity = new THREE.MeshStandardMaterial({ color: 0x050505, metalness: 0.2, roughness: 0.8 })
  const ptfe = new THREE.MeshStandardMaterial({ color: 0xe6e3da, metalness: 0, roughness: 0.55 })
  const board = new THREE.MeshStandardMaterial({ map: boardMap, metalness: 0.35, roughness: 0.5 })
  const boardEdge = new THREE.MeshStandardMaterial({ color: 0x23201a, metalness: 0, roughness: 0.8 })
  const ceramic = new THREE.MeshStandardMaterial({ color: 0x40372f, metalness: 0, roughness: 0.62 })
  const plastic = new THREE.MeshStandardMaterial({ color: 0x121314, metalness: 0, roughness: 0.48 })
  const tantalum = new THREE.MeshStandardMaterial({ color: 0xe9a23b, metalness: 0, roughness: 0.5 })
  const passive = new THREE.MeshStandardMaterial({ color: 0x7a6a55, metalness: 0.1, roughness: 0.6 })
  const marks = {
    color: 0xe4e6e8, metalness: 0.1, roughness: 0.95, transparent: true, depthWrite: false,
    emissive: 0xffffff, emissiveIntensity: 0.14, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }
  const lidMarks = new THREE.MeshStandardMaterial({ ...marks, map: lidMap, emissiveMap: lidMap })
  const rearMarks = new THREE.MeshStandardMaterial({ ...marks, map: rearMap, emissiveMap: rearMap })

  const all = {
    body, machined, milled, lid, screw, gold, chrome, collar, tin, insulator, elastomer, cavity, ptfe,
    board, boardEdge, ceramic, plastic, tantalum, passive, lidMarks, rearMarks
  }
  return {
    ...all,
    dispose() {
      for (const material of Object.values(all)) material.dispose()
      for (const texture of textures) texture.dispose()
    }
  }
}
