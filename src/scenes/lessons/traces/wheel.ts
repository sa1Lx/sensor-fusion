// The front right corner of a conceptual Formula Student car: slick tyre, spoked
// centre-lock rim, brake, upright, suspension links, and the toothed ring with
// its pickup and cable that make up the wheel speed sensor. Proportions are
// chosen by eye and describe no real part.
//
// Frame: the hub is the origin, x points forwards, y towards the car, z up. The
// outer face looks along -y, so most profiles are given as radius and distance
// outwards. Angles run from forwards (0) over the top (90 degrees) to the back.

import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { clamp, lerp, ramp, seeded, type Quality } from '../../rig/palette.ts'
import { HUB, type Pause } from './run.ts'

const deg = THREE.MathUtils.degToRad
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A point at a radius, an angle in degrees and a distance outwards. */
const polar = (r: number, angle: number, out: number) => v(r * Math.cos(deg(angle)), -out, r * Math.sin(deg(angle)))

/** Yellow plastic turns green in blue light, and blue plastic in yellow light. Green says nothing in this picture, so it is held below another channel. */
function withoutGreen(material: THREE.MeshStandardMaterial, limit: string) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight.g = min(outgoingLight.g, ${limit});\n#include <opaque_fragment>`)
  }
  return material
}

/** Collects the pieces of one material into a single geometry. */
class Solid {
  private parts: THREE.BufferGeometry[] = []

  /** A curved sheet. `at` gives the point for u and v from 0 to 1, and the front faces along du x dv. */
  sheet(nu: number, nv: number, at: (u: number, v: number, out: THREE.Vector3) => void) {
    const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
    const p = v(0, 0, 0), a = v(0, 0, 0), b = v(0, 0, 0), c = v(0, 0, 0), d = v(0, 0, 0), h = 1e-4
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv
      at(s, t, p)
      // Where a sheet closes to a point its direction is taken from just beside it.
      for (const inside of [0, 0.02]) {
        const w = t < 0.5 ? t + inside : t - inside
        at(s + h, w, a); at(s - h, w, b); at(s, Math.min(1, w + h), c); at(s, Math.max(0, w - h), d)
        a.sub(b).cross(c.sub(d))
        if (a.lengthSq() > 1e-22) break
      }
      a.normalize()
      position.push(p.x, p.y, p.z); normal.push(a.x, a.y, a.z); uv.push(s, t)
      if (i < nu && j < nv) { const k = j * (nu + 1) + i; index.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1) }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geometry.setIndex(index)
    this.parts.push(geometry)
    return this
  }

  /** A turned part. Each pair of points is a cone with a crisp edge, unless `smooth` asks for a curve through all of them. */
  turned(profile: [r: number, out: number][], around: number, smooth = 0) {
    if (smooth) {
      const curve = spline(profile)
      return this.sheet(around, smooth, (s, t, p) => { const [r, out] = curve(t); p.copy(polar(r, s * 360, out)) })
    }
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, w0] = profile[i], [r1, w1] = profile[i + 1]
      this.sheet(around, 1, (s, t, p) => p.copy(polar(lerp(r0, r1, t), s * 360, lerp(w0, w1, t))))
    }
    return this
  }

  /** A round bar between two points. */
  rod(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1 = r0, sides = 14) {
    const axis = to.clone().sub(from), side = v(0, 0, 1).cross(axis)
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0)
    side.normalize()
    const up = axis.clone().normalize().cross(side)
    this.sheet(sides, 1, (s, t, p) => {
      const a = s * Math.PI * 2, r = lerp(r0, r1, t)
      p.copy(from).addScaledVector(axis, t).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r)
    })
    for (const [end, r, turn] of [[from, r0, -1], [to, r1, 1]] as const) {
      this.sheet(sides, 1, (s, t, p) => {
        const a = s * Math.PI * 2 * turn
        p.copy(end).addScaledVector(side, Math.cos(a) * r * (1 - t)).addScaledVector(up, Math.sin(a) * r * (1 - t))
      })
    }
    return this
  }

  ball(at: THREE.Vector3, r: number) { return this.add(new THREE.SphereGeometry(r, 16, 12), at) }

  /** A flat part cut from sheet, seen from outside, between two distances outwards. */
  plate(shape: THREE.Shape, inner: number, outer: number, bevel = 0.0012, curve = 10) {
    const flat = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(1e-4, outer - inner - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: curve
    })
    flat.rotateX(Math.PI / 2)
    flat.translate(0, -(inner + bevel), 0)
    const geometry = toCreasedNormals(flat, 0.35)
    if (geometry !== flat) flat.dispose()
    return this.add(geometry)
  }

  add(geometry: THREE.BufferGeometry, at?: THREE.Vector3, turn?: THREE.Quaternion) {
    if (turn) geometry.applyQuaternion(turn)
    if (at) geometry.translate(at.x, at.y, at.z)
    for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name)
    if (!geometry.index) geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i))
    geometry.clearGroups()
    this.parts.push(geometry)
    return this
  }

  build() {
    const merged = mergeGeometries(this.parts)
    for (const part of this.parts) part.dispose()
    if (!merged) throw new Error('The wheel parts do not fit together')
    return merged
  }
}

/** Catmull-Rom through the points of a profile, followed at an even pace. */
function spline(points: [number, number][]) {
  const curve = new THREE.SplineCurve(points.map(([r, out]) => new THREE.Vector2(r, out)))
  curve.arcLengthDivisions = 400
  // A turned part asks for the same few points again and again on its way around.
  const at = new THREE.Vector2(), known = new Map<number, [number, number]>()
  return (t: number): [number, number] => {
    let found = known.get(t)
    if (!found) {
      curve.getPointAt(clamp(t, 0, 1), at)
      known.set(t, found = [at.x, at.y])
    }
    return found
  }
}

/** A ring segment with rounded corners, angles in degrees. */
function segment(r0: number, r1: number, a0: number, a1: number, corner: number) {
  const shape = new THREE.Shape(), A0 = deg(a0), A1 = deg(a1)
  const outer = corner / r1, inner = corner / r0
  const at = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r]
  shape.moveTo(...at(r0 + corner, A0))
  shape.lineTo(...at(r1 - corner, A0))
  shape.quadraticCurveTo(...at(r1, A0), ...at(r1, A0 + outer))
  shape.absarc(0, 0, r1, A0 + outer, A1 - outer, false)
  shape.quadraticCurveTo(...at(r1, A1), ...at(r1 - corner, A1))
  shape.lineTo(...at(r0 + corner, A1))
  shape.quadraticCurveTo(...at(r0, A1), ...at(r0, A1 - inner))
  shape.absarc(0, 0, r0, A1 - inner, A0 + inner, true)
  shape.quadraticCurveTo(...at(r0, A0), ...at(r0 + corner, A0))
  return shape
}
const hole = (x: number, y: number, r: number) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true) as THREE.Path

// Radius and width of the tyre from bead to bead. The first and last points sit under the rim flange.
const HALF_TYRE: [number, number][] = [
  [0.2626, 0], [0.2624, 0.03], [0.2616, 0.055], [0.2602, 0.0725], [0.2572, 0.0845], [0.2515, 0.0935],
  [0.242, 0.0995], [0.23, 0.1035], [0.215, 0.1045], [0.2, 0.1022], [0.186, 0.0968], [0.1755, 0.0895], [0.168, 0.0835]
]
const TYRE = spline([...HALF_TYRE.slice(1).reverse().map(([r, out]): [number, number] => [r, -out]), ...HALF_TYRE])

/** The surface that the faces of the spokes sweep as they turn. The film needs the same numbers. */
export const FACE = { base: 0.041, rise: 0.034, from: 0.045, span: 0.115, curve: 1.6 }
/** Distance outwards of the face of a spoke at a radius. */
const spokeFace = (r: number) => FACE.base + FACE.rise * Math.pow(clamp((r - FACE.from) / FACE.span, 0, 1), FACE.curve)
/** Radius of the opening of the rim, inside which everything turns or shows through the spokes. */
export const OPENING = 0.171

/** Rubber: colour in one texture, height and roughness in the other. Both run once around the tyre. */
async function rubber(quality: Quality, pause: Pause) {
  const width = quality === 'high' ? 2048 : 1024, height = width / 4
  const random = seeded(7), cells = 256
  const noise = Float32Array.from({ length: cells * cells }, random)
  /** Smooth repeating noise. x repeats after `cells`. */
  const soft = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
    const at = (a: number, b: number) => noise[(((iy + b) % cells + cells) % cells) * cells + ((ix + a) % cells + cells) % cells]
    return lerp(lerp(at(0, 0), at(1, 0), ux), lerp(at(0, 1), at(1, 1), ux), uy)
  }

  // Chalk on the outer side makes the turning visible: a stripe across the side wall and a short dash opposite it.
  const brush = document.createElement('canvas')
  brush.width = width; brush.height = height
  const ctx = brush.getContext('2d', { willReadFrequently: true })!
  const unit = width / 2048
  ctx.scale(unit, unit)
  ctx.strokeStyle = ctx.fillStyle = '#fff'
  ctx.lineCap = ctx.lineJoin = 'round'
  const stroke = (points: [number, number][], thick: number) => {
    for (let pass = 0; pass < 3; pass++) {
      ctx.lineWidth = thick * (0.72 + 0.2 * pass); ctx.globalAlpha = 0.55
      ctx.beginPath()
      points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x + (random() - 0.5) * 2.2, y + (random() - 0.5) * 2.2))
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
  const stripe = 2048 * 47 / 360
  stroke([[stripe, 12], [stripe + 2, 128]], 11)
  stroke([[stripe + 1024, 66], [stripe + 1025, 100]], 11)
  // Shallow holes across the tread show how much rubber is left.
  ctx.fillStyle = '#f00'
  for (let k = 0; k < 9; k++) for (const across of [-58, 0, 58]) { ctx.beginPath(); ctx.arc(2048 * (k + 0.4) / 9, 256 + across, 3.4, 0, 7); ctx.fill() }
  const drawn = ctx.getImageData(0, 0, width, height).data

  const colour = new Uint8Array(width * height * 4), relief = new Uint8Array(width * height * 4)
  const toScreen = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
  for (let y = 0; y < height; y++) {
    const across = 1 - (y + 0.5) / height, [r, out] = TYRE(across), middle = Math.abs(out)
    const tread = 1 - ramp(middle, 0.074, 0.088), edge = ramp(middle, 0.05, 0.072) * tread, wall = ramp(middle, 0.086, 0.096)
    const rib = wall * (Math.exp(-(((r - 0.2415) / 0.0011) ** 2)) + Math.exp(-(((r - 0.2375) / 0.0011) ** 2)) + 0.8 * Math.exp(-(((r - 0.1905) / 0.0016) ** 2)))
    const line = height - 1 - y, dirt = wall * ramp(r, 0.2, 0.248)
    if (y % 32 === 0) await pause()
    for (let x = 0; x < width; x++) {
      const j = (y * width + x) * 4, u = x / width * cells
      const paint = drawn[j + 1] / 255 * (drawn[j + 3] / 255), pin = drawn[j] > 128 && drawn[j + 1] < 90 ? drawn[j + 3] / 255 : 0
      const scuff = tread ? soft(u * 0.25, across * 230) * 0.6 + soft(u, across * 470 + 9) * 0.4 : 0
      const patch = soft(u * 0.125, across * 9 + 40), speck = soft(u * 4, across * 256 + 90)
      const grain = edge ? edge * (Math.sin(u / cells * Math.PI * 2 * 210 + soft(u * 0.5, across * 30) * 7) * 0.5 + 0.5) * (0.35 + 0.65 * patch) : 0
      const dust = dirt ? dirt * soft(u * 0.5, across * 60 + 17) : 0
      const worn = 0.011 + 0.012 * scuff + 0.01 * patch * speck - 0.005 * grain
      let c = lerp(0.0135 + 0.006 * speck + 0.022 * dust, worn, tread)
      const chipped = paint * ramp(speck * 0.6 + patch * 0.4, 0.16, 0.4)
      c = lerp(c, 0.62, chipped) * (1 - 0.8 * pin)
      const s = toScreen(c)
      const o = (line * width + x) * 4
      colour[o] = s * 1.01; colour[o + 1] = s; colour[o + 2] = lerp(s * 0.97, s, chipped); colour[o + 3] = 255
      const heightHere = 0.42 + tread * (0.12 * scuff + 0.13 * grain + 0.1 * speck) + rib * 0.42 + chipped * 0.06 - pin * 0.4
      const rough = lerp(0.5 + 0.12 * speck + 0.2 * dust, 0.66 + 0.24 * scuff - 0.16 * patch * tread, tread)
      relief[o] = clamp(heightHere, 0, 1) * 255; relief[o + 1] = clamp(lerp(rough, 0.55, chipped), 0, 1) * 255; relief[o + 3] = 255
    }
  }
  const make = (pixels: Uint8Array, space: THREE.ColorSpace) => {
    const map = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat)
    map.colorSpace = space
    map.wrapS = THREE.RepeatWrapping
    map.magFilter = THREE.LinearFilter
    map.minFilter = THREE.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.anisotropy = 8
    map.needsUpdate = true
    return map
  }
  return { colour: make(colour, THREE.SRGBColorSpace), relief: make(relief, THREE.NoColorSpace) }
}

export interface Corner {
  /** Hub at the origin. Place it at the height of the hub. */
  root: THREE.Group
  /** Everything that turns apart from the tyre, whose surface slides around a shape that stays flat on the road. */
  spin: THREE.Group
  /** Slides the rubber around the tyre, in radians. `arc` is the part of it that passes while the shutter is open. */
  roll(angle: number, arc: number): void
  /** Lifts or drops the car end of the suspension links, in metres per metre. */
  dive(slope: number): void
  /** Warms the brake disc, from 0 to 1. */
  warm(heat: number): void
  /** Lights up each time a tooth passes the pickup, as on many inductive sensors. */
  light: THREE.MeshBasicMaterial
  /** Teeth on the ring. */
  teeth: number
  /** Materials whose parts turn, and the rest. */
  turning: THREE.MeshStandardMaterial[]
  fixed: THREE.MeshStandardMaterial[]
  dispose(): void
}

export async function createCorner(quality: Quality, pause: Pause): Promise<Corner> {
  const high = quality === 'high'
  const around = high ? 192 : 96
  const root = new THREE.Group(), spin = new THREE.Group(), links = new THREE.Group()
  const geometries: THREE.BufferGeometry[] = [], turning: THREE.MeshStandardMaterial[] = [], fixed: THREE.MeshStandardMaterial[] = []
  const metal = (list: THREE.MeshStandardMaterial[], color: number, roughness: number, metalness = 1) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness })
    list.push(material)
    return material
  }
  const mesh = <M extends THREE.Material>(parent: THREE.Object3D, solid: Solid, material: M) => {
    const geometry = solid.build()
    geometries.push(geometry)
    const made = new THREE.Mesh(geometry, material)
    made.castShadow = made.receiveShadow = true
    parent.add(made)
    return made
  }

  // ---- Tyre ----
  const { colour, relief } = await rubber(quality, pause)
  await pause()
  const bump = high ? 1.4 : 0.8, passing = { value: 0 }
  const tyreMaterial = new THREE.MeshStandardMaterial({ name: 'tyre', map: colour, bumpMap: relief, bumpScale: bump, roughnessMap: relief, roughness: 1, metalness: 0 })
  tyreMaterial.onBeforeCompile = shader => {
    // Chalk and scuffs smear along the tyre while the shutter is open.
    shader.uniforms.uPassing = passing
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      uniform float uPassing;
      vec4 rolled(sampler2D map, vec2 uv) {
        vec2 across = dFdx(uv), up = dFdy(uv);
        vec4 sum = vec4(0.0);
        across.x += (across.x < 0.0 ? -1.0 : 1.0) * uPassing / 8.0;
        for (int i = 0; i < 8; i++) sum += textureGrad(map, uv + vec2(((float(i) + 0.5) / 8.0 - 0.5) * uPassing, 0.0), across, up);
        return sum / 8.0;
      }`)
      .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace(/texture2D\(\s*map\s*,/, 'rolled(map,'))
      .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment.replace(/texture2D\(\s*roughnessMap\s*,/, 'rolled(roughnessMap,'))
  }
  fixed.push(tyreMaterial)
  const carcass = new Solid().sheet(around, high ? 64 : 36, (s, t, p) => {
    const [r, out] = TYRE(t), a = s * 360
    p.copy(polar(r, a, out))
    // The load presses the tyre flat on the road and pushes its sides out a little.
    const low = ((a + 90 + 540) % 360) - 180, near = Math.exp(-((low / 24) ** 2)) * ramp(r, 0.19, 0.24)
    const press = Math.max(0, -HUB - p.z)
    p.y -= Math.sign(out) * ramp(Math.abs(out), 0.06, 0.1) * (0.0055 * near + press * 0.7)
    if (press > 0) p.z = -HUB + 0.0004
  })
  mesh(root, carcass, tyreMaterial)
  await pause()

  // ---- Rim, spokes and centre nut ----
  const alu = metal(turning, 0xd3d6d9, 0.3, 0.62), satin = metal(turning, 0x7e8287, 0.46, 0.7), steel = metal(turning, 0xc9ccce, 0.32, 0.8), dark = metal(turning, 0x24272b, 0.42, 0.8)
  const bright = new Solid(), barrel = new Solid(), small = new Solid(), bell = new Solid()
  // The flange that holds the tyre: a rolled edge, polished on top.
  bright.turned([[0.1665, 0.0835], [0.1745, 0.0885], [0.1782, 0.0935], [0.1787, 0.0962], [0.1772, 0.0983], [0.1742, 0.0985], [0.1718, 0.0968], [0.1702, 0.0935], [0.169, 0.0885], [0.1672, 0.0862], [0.164, 0.085]], around, high ? 28 : 16)
  bright.turned([[0.164, 0.085], [0.1622, 0.0842], [0.161, 0.0815], [0.1606, 0.077]], around, 6)
  bright.turned([[0.1672, -0.0862], [0.1702, -0.0935], [0.1742, -0.0985], [0.1787, -0.0962], [0.1745, -0.0885], [0.1665, -0.0835]], around, 12)
  barrel.turned([[0.1606, 0.077], [0.1602, 0.052], [0.1545, 0.04], [0.1545, -0.012], [0.1602, -0.03], [0.1606, -0.074], [0.1672, -0.0862]], around)

  // Five spokes, each split into two arms with a machined channel. The turn puts
  // an open window over the pickup and another over the caliper when the wheel locks.
  const FIRST = 129, SPREAD = 15.5
  for (let k = 0; k < 5; k++) for (const side of [-1, 1]) {
    const angle = FIRST + k * 72
    const line = (s: number): [number, number] => {
      const r = lerp(0.036, 0.1625, s), open = ramp(r, 0.03, 0.175)
      const a = deg(angle) + side * (deg(SPREAD) * open + 0.0045 / r * (1 - open))
      return [Math.cos(a) * r, Math.sin(a) * r]
    }
    const half = (r: number) => 0.0062 + 0.0022 * (1 - ramp(r, 0.05, 0.09)) + 0.0052 * ramp(r, 0.128, 0.163)
    const thick = (r: number) => lerp(0.024, 0.013, ramp(r, 0.05, 0.16))
    // Outline across an arm as shares of its half width, and depths behind its face.
    const outline = (h: number, t: number, r: number): [number, number][] => {
      const b = 0.0013, e = h * 0.46, d = 0.0042 * ramp(r, 0.056, 0.068) * (1 - ramp(r, 0.14, 0.15))
      return [[-h, -t], [-h, -b], [-h + b, 0], [-e - 0.0009, 0], [-e, -d], [e, -d], [e + 0.0009, 0], [h - b, 0], [h, -b], [h, -t], [-h, -t]]
    }
    const point = (s: number, i: number, t: number, p: THREE.Vector3) => {
      const [x0, z0] = line(s - 1e-3), [x1, z1] = line(s + 1e-3), [x, z] = line(s)
      const l = Math.hypot(x1 - x0, z1 - z0), tx = (x1 - x0) / l, tz = (z1 - z0) / l, r = Math.hypot(x, z)
      const edge = outline(half(r), thick(r), r), q = lerp(edge[i][0], edge[i + 1][0], t), d = lerp(edge[i][1], edge[i + 1][1], t)
      p.set(x - tz * q, -(spokeFace(r) + d), z + tx * q)
    }
    for (let i = 0; i < 10; i++) bright.sheet(high ? 18 : 10, 1, (s, t, p) => point(clamp(s, 0, 1), i, t, p))
  }
  await pause()
  bright.turned([[0.012, 0.0395], [0.012, 0.0432], [0.0465, 0.0432], [0.0485, 0.0418], [0.0498, 0.036], [0.0498, 0.012]].reverse() as [number, number][], high ? 72 : 40)

  // Centre nut with a washer, the bored end of the axle, five drive pegs and the valve.
  const hexagon = new THREE.Shape()
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.2; hexagon[k ? 'lineTo' : 'moveTo'](Math.cos(a) * 0.0272, Math.sin(a) * 0.0272) }
  hexagon.closePath()
  hexagon.holes.push(hole(0, 0, 0.0148))
  small.turned([[0.0318, 0.0425], [0.0318, 0.0462], [0.0302, 0.0478], [0.02, 0.0478]], 56)
  small.plate(hexagon, 0.0478, 0.0668, 0.0018, 24)
  small.turned([[0.0146, 0.05], [0.0146, 0.0705], [0.0134, 0.0717], [0.0096, 0.0717], [0.0088, 0.0709], [0.0088, 0.03]], 40)
  for (let k = 0; k < 5; k++) small.rod(polar(0.0405, FIRST + 36 + k * 72, 0.04), polar(0.0405, FIRST + 36 + k * 72, 0.0475), 0.0042, 0.0038, 18)
  small.rod(polar(0.0125, 20, 0.0675), polar(0.0125, 200, 0.0675), 0.0011, 0.0011, 8)

  // ---- Brake disc: floating ring, drilled, on a dark carrier ----
  const ring = new THREE.Shape()
  for (let k = 0; k <= 240; k++) { const a = k / 240 * Math.PI * 2, r = 0.1192 - 0.0016 * Math.pow(0.5 + 0.5 * Math.cos(a * 10), 6); ring[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r) }
  ring.holes.push(hole(0, 0, 0.0845))
  const rows = high ? 15 : 10
  for (let k = 0; k < rows; k++) for (let n = 0; n < 4; n++) {
    const a = (k + n * 0.24) / rows * Math.PI * 2 + 0.1, r = 0.0905 + n * 0.0077
    ring.holes.push(hole(Math.cos(a) * r, Math.sin(a) * r, 0.00285))
  }
  const disc = new THREE.MeshPhysicalMaterial({ name: 'disc', color: 0xb9bcbf, metalness: 1, roughness: 0.34, anisotropy: 0.86, emissive: 0xffffff })
  const warmth = { value: 0 }
  disc.onBeforeCompile = shader => {
    shader.uniforms.uWarmth = warmth
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDisc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDisc = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDisc;\nuniform float uWarmth;\nuniform mat3 normalMatrix;')
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        float discRadius = length(vDisc.xz);
        // Wear leaves rings, some smoother than others.
        roughnessFactor *= 1.0 + 0.2 * sin(discRadius * 2100.0 + 3.0 * sin(discRadius * 700.0)) + 0.1 * sin(discRadius * 610.0);`)
      .replace('#include <normal_fragment_begin>', /* glsl */`#include <normal_fragment_begin>
        tbn[0] = normalize(normalMatrix * vec3(vDisc.x, 0.0, vDisc.z));
        tbn[1] = normalize(normalMatrix * vec3(vDisc.z, 0.0, -vDisc.x));`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
        // Hot iron: brightest where the pads press hardest, dull red towards the edges, which cool first.
        float glow = uWarmth * (0.42 + 0.58 * exp(-pow((discRadius - 0.1045) / 0.0085, 2.0)));
        totalEmissiveRadiance = vec3(1.0, 0.13 + 0.15 * glow, 0.012) * glow * glow * glow * 0.085;`)
  }
  turning.push(disc)
  await pause()
  const rotor = new Solid().plate(ring, -0.0024, 0.0024, 0.0004, high ? 7 : 4)
  await pause()
  const spider = new THREE.Shape()
  for (let k = 0; k <= 200; k++) { const a = k / 200 * Math.PI * 2, r = 0.0705 + 0.0125 * Math.pow(0.5 + 0.5 * Math.cos(a * 10), 1.4); spider[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r) }
  spider.holes.push(hole(0, 0, 0.03))
  for (let k = 0; k < 5; k++) { const a = (k + 0.5) / 5 * Math.PI * 2; spider.holes.push(hole(Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0.0075)) }
  bell.plate(spider, -0.002, 0.004, 0.0008)
  bell.turned([[0.049, 0.004], [0.049, 0.036]], 64)
  for (let k = 0; k < 10; k++) small.rod(polar(0.0808, k * 36, -0.003), polar(0.0808, k * 36, 0.0058), 0.0052, 0.0046, 16)

  // ---- The toothed ring of the wheel speed sensor ----
  const TEETH = 30, RING = 0.0125
  const gear = new THREE.Shape()
  for (let k = 0; k < TEETH; k++) for (const [share, r] of [[-0.27, 0.0672], [-0.2, 0.0742], [0.2, 0.0742], [0.27, 0.0672]] as const) {
    const a = (k + share) / TEETH * Math.PI * 2
    gear[k || share !== -0.27 ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r)
  }
  gear.closePath()
  gear.holes.push(hole(0, 0, 0.0535))
  small.plate(gear, RING, RING + 0.0045, 0.0005, 28)
  for (let k = 0; k < 5; k++) small.rod(polar(0.0605, k * 72 + 21, 0.003), polar(0.0605, k * 72 + 21, RING + 0.0062), 0.0035, 0.0032, 14)
  const valve = new Solid().rod(polar(0.1575, 57, 0.064), polar(0.15, 57, 0.0815), 0.0032, 0.003, 12).rod(polar(0.151, 57, 0.0792), polar(0.1488, 57, 0.0843), 0.0042, 0.0042, 14)
  const black = metal(turning, 0x0c0c0d, 0.55, 0)

  await pause()
  mesh(spin, bright, alu)
  mesh(spin, barrel, satin)
  await pause()
  mesh(spin, small, steel)
  mesh(spin, bell, dark)
  mesh(spin, rotor, disc)
  mesh(spin, valve, black)
  await pause()

  // ---- Caliper, upright, pickup: they ride with the wheel and never turn ----
  const anodised = metal(fixed, 0x2b2e33, 0.38, 0.9), bolt = metal(fixed, 0xb5b9bd, 0.32), plastic = metal(fixed, 0x0d0d0e, 0.5, 0), cast = metal(fixed, 0x85898e, 0.46)
  const caliper = new Solid(), bolts = new Solid(), dull = new Solid(), upright = new Solid()
  const AT = 93, HALF = 27
  caliper.plate(segment(0.08, 0.141, AT - HALF, AT + HALF, 0.011), 0.0062, 0.0285, 0.0032, 14)
  caliper.plate(segment(0.08, 0.141, AT - HALF, AT + HALF, 0.011), -0.032, -0.0062, 0.003, 14)
  caliper.plate(segment(0.1225, 0.141, AT - HALF, AT - HALF + 13, 0.004), -0.007, 0.007, 0.0008, 6)
  caliper.plate(segment(0.1225, 0.141, AT + HALF - 13, AT + HALF, 0.004), -0.007, 0.007, 0.0008, 6)
  for (const s of [-1, 1]) {
    const boss = polar(0.1045, AT + s * 11.5, 0)
    caliper.add(new THREE.CylinderGeometry(0.0158, 0.0168, 0.0052, 36), v(boss.x, -0.0306, boss.z), new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI))
    bolts.add(new THREE.CylinderGeometry(0.0098, 0.0104, 0.0022, 30), v(boss.x, -0.0339, boss.z), new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), Math.PI))
    for (const r of [0.0885, 0.1325]) {
      const at = polar(r, AT + s * (HALF - (r < 0.1 ? 6 : 4.5)), 0)
      bolts.rod(v(at.x, -0.028, at.z), v(at.x, -0.0335, at.z), 0.0046, 0.0044, 18)
      dull.rod(v(at.x, -0.0333, at.z), v(at.x, -0.0337, at.z), 0.0024, 0.0024, 6)
    }
  }
  // Fluid line across the bridge of the caliper, and a bleed screw.
  const pipe = new THREE.CatmullRomCurve3([polar(0.1315, AT - 7, 0.0285), polar(0.139, AT - 7, 0.035), polar(0.149, AT - 5, 0.026), polar(0.1492, AT, 0.002), polar(0.146, AT + 3, -0.02)])
  bolts.add(new THREE.TubeGeometry(pipe, 30, 0.0019, 10))
  bolts.rod(polar(0.139, AT + 9, 0.018), polar(0.1515, AT + 9, 0.018), 0.0034, 0.0026, 12)

  const body = new THREE.Shape()
  body.moveTo(-0.022, -0.128); body.lineTo(0.022, -0.128); body.quadraticCurveTo(0.03, -0.09, 0.05, -0.045); body.lineTo(0.088, -0.018); body.lineTo(0.088, 0.006)
  body.lineTo(0.05, 0.03); body.quadraticCurveTo(0.036, 0.075, 0.024, 0.125); body.lineTo(-0.024, 0.125); body.quadraticCurveTo(-0.036, 0.075, -0.052, 0.03); body.lineTo(-0.052, -0.045)
  body.quadraticCurveTo(-0.032, -0.09, -0.022, -0.128)
  for (const [x, y, r] of [[0, 0.088, 0.013], [0, -0.09, 0.013], [0.064, -0.006, 0.008]]) body.holes.push(hole(x, y, r))
  upright.plate(body, -0.082, -0.04, 0.002, 12)
  upright.turned([[0.045, -0.095], [0.045, -0.024], [0.041, -0.02], [0.02, -0.02]], 48)

  await pause()
  // The pickup points at the teeth from the back of the wheel. Its bracket reaches around the edge of the disc.
  const SPOT = 165, OUT = RING + 0.0022
  const along = polar(1, SPOT, 0)
  dull.rod(polar(0.0752, SPOT, OUT), polar(0.0798, SPOT, OUT), 0.0051, 0.0051, 22)
  bolts.rod(polar(0.0798, SPOT, OUT), polar(0.119, SPOT, OUT), 0.0055, 0.0055, 22)
  for (let k = 0; k < (high ? 17 : 0); k++) bolts.rod(polar(0.0815 + k * 0.0016, SPOT, OUT), polar(0.0823 + k * 0.0016, SPOT, OUT), 0.0055, 0.0061, 22)
  for (const r of [0.0955, 0.1115]) {
    const nut = new THREE.CylinderGeometry(0.0098, 0.0098, 0.0044, 6)
    bolts.add(toCreasedNormals(nut, 0.3), polar(r, SPOT, OUT), new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), along))
  }
  caliper.plate(segment(0.0985, 0.1085, SPOT - 7.5, SPOT + 7.5, 0.003), OUT - 0.011, OUT + 0.0095, 0.0012, 5)
  caliper.plate(segment(0.1085, 0.1385, SPOT - 13, SPOT - 6.8, 0.0025), OUT - 0.011, OUT - 0.0055, 0.001, 5)
  caliper.plate(segment(0.1255, 0.1385, SPOT - 13, SPOT - 6.8, 0.002), -0.05, OUT - 0.0055, 0.001, 5)
  dull.rod(polar(0.119, SPOT, OUT), polar(0.1265, SPOT, OUT), 0.0062, 0.0046, 20)

  await pause()

  // ---- Suspension links, reaching far past the edge of the picture ----
  const tube = metal(fixed, 0x6d7278, 0.3, 0.95)
  // The links stand in the shadow of the wheel. Without more of the hall in them they would float in the dark.
  tube.userData.share = 3
  const bars = new Solid(), joints = new Solid()
  const top = v(-0.004, 0.072, 0.112), low = v(0.002, 0.066, -0.116), LONGER = 2
  const arm = (from: THREE.Vector3, towards: THREE.Vector3, radius: number) => {
    const line = towards.clone().sub(from), step = line.clone().normalize(), to = from.clone().addScaledVector(line, LONGER)
    joints.ball(from, radius * 1.55)
    joints.rod(from.clone().addScaledVector(step, 0.008), from.clone().addScaledVector(step, 0.045), radius * 0.62, radius * 0.62, 12)
    joints.add(toCreasedNormals(new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, 0.007, 6), 0.3), from.clone().addScaledVector(step, 0.036), new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), step))
    bars.rod(from.clone().addScaledVector(step, 0.041), from.clone().addScaledVector(step, 0.062), radius * 0.72, radius, 18)
    bars.rod(from.clone().addScaledVector(step, 0.062), to, radius, radius, 18)
  }
  const topFront = v(0.31, 1.02, 0.135)
  arm(top, topFront, 0.0085)
  arm(top, v(-0.27, 1.02, 0.135), 0.0085)
  arm(low, v(0.33, 1.08, -0.1), 0.0095)
  arm(low, v(-0.33, 1.08, -0.1), 0.0095)
  arm(v(0.004, 0.115, -0.104), v(0.05, 0.86, 0.52), 0.0095)
  arm(v(0.078, 0.07, -0.006), v(0.15, 1.05, 0.008), 0.0072)

  // ---- The cable: from the pickup around the disc, then along the top link into the car ----
  const lead = topFront.clone().sub(top), beside = v(-0.0075, 0, 0.012)
  const onLink = (s: number, lift = 1) => top.clone().addScaledVector(lead, s).addScaledVector(beside, lift)
  const path = new THREE.CatmullRomCurve3([
    polar(0.1255, SPOT, OUT), polar(0.137, SPOT + 0.6, OUT - 0.001), polar(0.1445, SPOT - 1.5, 0.0), polar(0.143, SPOT - 6, -0.028), polar(0.133, SPOT - 18, -0.058),
    polar(0.128, SPOT - 42, -0.077), polar(0.134, SPOT - 62, -0.09), onLink(0.07, 1.4), onLink(0.16), onLink(0.3, 1.2), onLink(0.46), onLink(0.62, 1.15), onLink(0.8), onLink(1.1, 1.2), onLink(LONGER)
  ], false, 'centripetal')
  const cable = withoutGreen(new THREE.MeshStandardMaterial({ name: 'cable', color: 0xffb400, roughness: 0.42, metalness: 0 }), 'outgoingLight.r')
  fixed.push(cable)
  const lay = new Solid().add(new THREE.TubeGeometry(path, high ? 150 : 80, 0.0026, high ? 10 : 7))
  for (const s of [0.16, 0.46, 0.8, 1.2]) {
    const at = top.clone().addScaledVector(lead, s), dir = lead.clone().normalize()
    dull.rod(at.clone().addScaledVector(dir, -0.003), at.clone().addScaledVector(dir, 0.003), 0.0118, 0.0118, 18)
  }

  await pause()
  mesh(root, caliper, anodised)
  mesh(root, bolts, bolt)
  mesh(root, dull, plastic)
  mesh(root, upright, cast)
  mesh(links, bars, tube)
  mesh(links, joints, bolt)
  mesh(root, lay, cable)
  const light = new THREE.MeshBasicMaterial({ color: 0xffc91f })
  const lampGeometry = new THREE.SphereGeometry(0.0021, 12, 8)
  geometries.push(lampGeometry)
  const lamp = new THREE.Mesh(lampGeometry, light)
  lamp.position.copy(polar(0.1215, SPOT, OUT + 0.0056))
  root.add(lamp)

  // Two unseen shutters keep the shadow of the wheel in one clean shape. The one on the inner side of
  // the rim stops light that falls through the turning spokes and would flicker on the road. The one
  // inside the tyre stops light at the contact patch, where the rubber lies too close to the road to do so.
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
  const shutter = mesh(root, new Solid().turned([[0.0005, -0.07], [0.158, -0.07]], 48).turned([[0.163, 0], [0.254, 0]], 64), unseen)
  shutter.receiveShadow = false

  links.matrixAutoUpdate = false
  root.add(spin, links)
  return {
    root, spin, light, teeth: TEETH, turning, fixed,
    roll(angle, arc) {
      colour.offset.x = relief.offset.x = (angle / (Math.PI * 2)) % 1
      passing.value = arc / (Math.PI * 2)
      tyreMaterial.bumpScale = bump * (1 - 0.8 * ramp(arc, 0.02, 0.2))
    },
    warm(heat) { warmth.value = heat },
    dive(slope) {
      // A shear in z that leaves the joints at the upright where they are.
      links.matrix.set(1, 0, 0, 0, 0, 1, 0, 0, 0, slope, 1, -slope * 0.07, 0, 0, 0, 1)
      links.matrixWorldNeedsUpdate = true
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      for (const material of [...turning, ...fixed, light, unseen]) material.dispose()
      colour.dispose(); relief.dispose()
    }
  }
}

/**
 * Cones that mark the left border of the track: 228 x 228 x 325 mm, blue with one
 * white stripe. Drawn as instances from one geometry with vertex colours.
 */
export function createCones(places: { x: number; y: number; turn: number }[], quality: Quality) {
  const around = quality === 'high' ? 40 : 24
  const parts: THREE.BufferGeometry[] = []
  const BLUE_PLASTIC = new THREE.Color().setRGB(0.012, 0.075, 0.5, THREE.LinearSRGBColorSpace), STRIPE = new THREE.Color().setRGB(0.78, 0.78, 0.76, THREE.LinearSRGBColorSpace)
  const tint = (geometry: THREE.BufferGeometry, colour: THREE.Color) => {
    const n = geometry.attributes.position.count, values = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) colour.toArray(values, i * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(values, 3))
    parts.push(geometry)
  }
  const foot = new THREE.Shape(), h = 0.114, c = 0.02
  foot.moveTo(-h + c, -h); foot.lineTo(h - c, -h); foot.quadraticCurveTo(h, -h, h, -h + c); foot.lineTo(h, h - c); foot.quadraticCurveTo(h, h, h - c, h)
  foot.lineTo(-h + c, h); foot.quadraticCurveTo(-h, h, -h, h - c); foot.lineTo(-h, -h + c); foot.quadraticCurveTo(-h, -h, -h + c, -h)
  const plinth = toCreasedNormals(new THREE.ExtrudeGeometry(foot, { depth: 0.018, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelOffset: -0.004, bevelSegments: 2, curveSegments: 5 }), 0.5)
  plinth.translate(0, 0, 0.004)
  plinth.setIndex(Array.from({ length: plinth.attributes.position.count }, (_, i) => i))
  tint(plinth, BLUE_PLASTIC)
  const radius = (z: number) => lerp(0.079, 0.021, (z - 0.024) / 0.301)
  const shell = (z0: number, z1: number, colour: THREE.Color, r0 = radius(z0), r1 = radius(z1)) => {
    const geometry = new THREE.CylinderGeometry(r1, r0, z1 - z0, around, 1, true)
    geometry.rotateX(Math.PI / 2)
    geometry.translate(0, 0, (z0 + z1) / 2)
    tint(geometry, colour)
  }
  shell(0.024, 0.142, BLUE_PLASTIC); shell(0.142, 0.222, STRIPE); shell(0.222, 0.318, BLUE_PLASTIC); shell(0.318, 0.325, BLUE_PLASTIC, radius(0.318), 0.015)
  const geometry = mergeGeometries(parts.map(part => { part.clearGroups(); return part }))
  for (const part of parts) part.dispose()
  if (!geometry) throw new Error('The cone parts do not fit together')
  const material = withoutGreen(new THREE.MeshStandardMaterial({ name: 'cone', vertexColors: true, roughness: 0.42, metalness: 0, side: THREE.DoubleSide }), 'max(outgoingLight.r, outgoingLight.b)')
  const mesh = new THREE.InstancedMesh(geometry, material, places.length)
  const at = new THREE.Matrix4()
  places.forEach(({ x, y, turn }, i) => mesh.setMatrixAt(i, at.makeRotationZ(turn).setPosition(x, y, 0)))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  return { mesh, material, dispose() { geometry.dispose(); material.dispose(); mesh.dispose() } }
}
