// Modelling kit for the car: turned parts, bent tubes, lofted skins, wing
// sections and cut plates, joined into one geometry per material for each part.
// Frame: x forward, y left, z up, metres.

import * as THREE from 'three'

export type Pair = readonly [number, number]
export type Triple = readonly [number, number, number]

export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
export const vec = (p: Triple) => new THREE.Vector3(p[0], p[1], p[2])
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** Evenly spaced numbers from a to b, both included. */
export const spread = (a: number, b: number, count: number) => Array.from({ length: count }, (_, i) => count > 1 ? mix(a, b, i / (count - 1)) : a)
const Y = v(0, 1, 0), Z = v(0, 0, 1)

/** The four materials of the car. Parts only name them, so that several cars can share their geometry and still fade on their own. */
export type Cloth = 'skin' | 'trim' | 'works' | 'rubber'
export const skin: Cloth = 'skin', trim: Cloth = 'trim', works: Cloth = 'works', rubber: Cloth = 'rubber'
/** Finished geometry of one part, by material. */
export interface Piece { name: string; cloths: Partial<Record<Cloth, THREE.BufferGeometry>> }

/** Colour in linear light, roughness, metalness, and how open the spot is to its surroundings. */
export interface Surface { c: Triple; r: number; m: number; o?: number }

/** Straight-line table: rows of [x, value, value, ...], sorted by x. */
export function table(rows: readonly (readonly number[])[], x: number, column = 1) {
  const last = rows.length - 1
  if (x <= rows[0][0]) return rows[0][column]
  for (let i = 1; i <= last; i++) if (x <= rows[i][0]) return mix(rows[i - 1][column], rows[i][column], (x - rows[i - 1][0]) / (rows[i][0] - rows[i - 1][0]))
  return rows[last][column]
}

/** Smooth curve through a column of evenly numbered rows, u in [0, n - 1]. */
export function through(rows: readonly (readonly number[])[], u: number, column: number) {
  const n = rows.length, i = Math.min(n - 2, Math.max(0, Math.floor(u))), t = u - i
  const b = rows[i][column], c = rows[i + 1][column]
  const a = i > 0 ? rows[i - 1][column] : 2 * b - c, d = i < n - 2 ? rows[i + 2][column] : 2 * c - b
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
}

export function make(positions: number[], index: number[], normals?: number[], uvs?: number[]) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  if (normals) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  else geometry.computeVertexNormals()
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  return geometry
}

/** Matrix that takes the local y axis from `from` towards `to`, keeping real size. */
export function aim(from: THREE.Vector3, to: THREE.Vector3) {
  const matrix = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, to.clone().sub(from).normalize()))
  return matrix.setPosition(from)
}
/** Matrix from an origin and two directions: local x along `x`, local z as close to `z` as it can be. */
export function frame(at: THREE.Vector3, x: THREE.Vector3, z: THREE.Vector3 = Z) {
  const i = x.clone().normalize(), j = z.clone().cross(i).normalize(), k = i.clone().cross(j)
  return new THREE.Matrix4().makeBasis(i, j, k).setPosition(at)
}
export const move = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)
/** Position and Euler angles in radians. */
export const pose = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)

/**
 * Surface over a grid of points. Normals weigh neighbours by area, so large flat
 * panels stay flat and only the narrow strips between them look rounded.
 * `symmetric` keeps the surface smooth across the middle plane of the car.
 */
export class Loft {
  private normals: THREE.Vector3[][]
  constructor(readonly rows: THREE.Vector3[][], options: { closed?: boolean; flip?: boolean; symmetric?: boolean } = {}) {
    const n = rows.length, m = rows[0].length, { closed = false, symmetric = false } = options
    this.flip = options.flip ?? false
    this.closed = closed
    const sum = rows.map(row => row.map(() => v(0, 0, 0)))
    const a = v(0, 0, 0), b = v(0, 0, 0)
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < (closed ? m : m - 1); j++) {
      const k = (j + 1) % m, p = rows[i][j], q = rows[i + 1][j], r = rows[i + 1][k], s = rows[i][k]
      a.subVectors(r, p); b.subVectors(s, q)
      const face = a.clone().cross(b)
      if (this.flip) face.negate()
      sum[i][j].add(face); sum[i + 1][j].add(face); sum[i + 1][k].add(face); sum[i][k].add(face)
    }
    for (const row of sum.keys()) for (const j of sum[row].keys()) {
      const normal = sum[row][j]
      if (symmetric && Math.abs(rows[row][j].y) < 1e-6) normal.y = 0
      if (normal.lengthSq() < 1e-16) normal.copy(sum[row][Math.max(0, j - 1)])
      normal.normalize()
    }
    this.normals = sum
  }
  private flip: boolean
  private closed: boolean

  /** Part of the surface between two rows and two columns, with an optional texture mapping. */
  piece(options: { r0?: number; r1?: number; c0?: number; c1?: number; uv?: (p: THREE.Vector3, i: number, j: number) => Pair } = {}) {
    const m = this.rows[0].length
    const { r0 = 0, r1 = this.rows.length - 1, c0 = 0, c1 = this.closed ? m : m - 1, uv } = options
    const positions: number[] = [], normals: number[] = [], uvs: number[] = [], index: number[] = []
    const width = c1 - c0 + 1
    for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) {
      const p = this.rows[i][j % m], n = this.normals[i][j % m]
      positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z)
      if (uv) uvs.push(...uv(p, i, j))
    }
    for (let i = 0; i < r1 - r0; i++) for (let j = 0; j < width - 1; j++) {
      const a = i * width + j, b = a + width, c = b + 1, d = a + 1
      if (this.flip) index.push(a, c, b, a, d, c)
      else index.push(a, b, c, a, c, d)
    }
    return make(positions, index, normals, uv ? uvs : undefined)
  }
}

/** Outline of a polygon corner list with a fillet at every inner corner. Each fillet has `arcs` steps, each side `spans` steps. */
export function filleted(points: readonly Triple[], arcs: number, spans: number): Pair[] {
  const out: Pair[] = []
  let from: Pair = [points[0][0], points[0][1]]
  const line = (to: Pair) => { for (let i = 0; i < spans; i++) out.push([mix(from[0], to[0], i / spans), mix(from[1], to[1], i / spans)]) }
  for (let i = 1; i < points.length - 1; i++) {
    const [bx, by, radius] = points[i], [ax, ay] = points[i - 1], [cx, cy] = points[i + 1]
    let ux = ax - bx, uy = ay - by, wx = cx - bx, wy = cy - by
    const lu = Math.hypot(ux, uy) || 1e-9, lw = Math.hypot(wx, wy) || 1e-9
    ux /= lu; uy /= lu; wx /= lw; wy /= lw
    const angle = Math.acos(Math.min(1, Math.max(-1, ux * wx + uy * wy)))
    const cut = Math.min(radius / Math.max(1e-4, Math.tan(angle / 2)), lu * 0.45, lw * 0.45)
    const p: Pair = [bx + ux * cut, by + uy * cut], q: Pair = [bx + wx * cut, by + wy * cut]
    line(p)
    // A quadratic curve is close to an arc for these shallow corners and never fails.
    for (let k = 0; k < arcs; k++) {
      const t = k / arcs, s = 1 - t
      out.push([s * s * p[0] + 2 * s * t * bx + t * t * q[0], s * s * p[1] + 2 * s * t * by + t * t * q[1]])
    }
    from = q
  }
  const end = points[points.length - 1]
  line([end[0], end[1]])
  out.push([end[0], end[1]])
  return out
}

/**
 * Turned part around the local y axis. The profile runs [radius, height] with the
 * material on its left, so a rod starts at the axis below and ends at the axis above.
 */
export function turned(profile: readonly Pair[], segments: number, options: { closed?: boolean; crease?: number; from?: number; sweep?: number } = {}) {
  const { closed = false, crease = 0.6, from = 0, sweep = Math.PI * 2 } = options
  const points = closed ? [...profile, profile[0]] : [...profile]
  const count = points.length - 1
  const flat = Array.from({ length: count }, (_, i) => {
    const dr = points[i + 1][0] - points[i][0], dh = points[i + 1][1] - points[i][1], l = Math.hypot(dr, dh) || 1
    return [dh / l, -dr / l] as Pair
  })
  const blend = (a: Pair, b: Pair | undefined): Pair => {
    if (!b || a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return a
    const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1
    return [x / l, y / l]
  }
  const whole = sweep > Math.PI * 1.999, ring = whole ? segments : segments + 1
  const positions: number[] = [], normals: number[] = [], index: number[] = []
  const add = (p: Pair, n: Pair) => {
    const base = positions.length / 3
    for (let k = 0; k < ring; k++) {
      const a = from + k / segments * sweep, s = Math.sin(a), c = Math.cos(a)
      positions.push(p[0] * s, p[1], p[0] * c); normals.push(n[0] * s, n[1], n[0] * c)
    }
    return base
  }
  for (let i = 0; i < count; i++) {
    const before = i > 0 ? flat[i - 1] : closed ? flat[count - 1] : undefined
    const after = i < count - 1 ? flat[i + 1] : closed ? flat[0] : undefined
    const a = add(points[i], blend(flat[i], before)), b = add(points[i + 1], blend(flat[i], after))
    for (let k = 0; k < segments; k++) {
      const l = whole ? (k + 1) % segments : k + 1
      if (points[i][0] > 1e-7) index.push(a + k, a + l, b + l)
      if (points[i + 1][0] > 1e-7) index.push(a + k, b + l, b + k)
    }
  }
  return make(positions, index, normals)
}

/** Path with rounded corners, for bent tubes. */
export function bend(points: readonly THREE.Vector3[], radius: number, steps: number) {
  const out = [points[0].clone()]
  for (let i = 1; i < points.length - 1; i++) {
    const b = points[i], u = points[i - 1].clone().sub(b), w = points[i + 1].clone().sub(b)
    const lu = u.length(), lw = w.length()
    u.normalize(); w.normalize()
    const angle = u.angleTo(w)
    if (angle > Math.PI - 0.02) { out.push(b.clone()); continue }
    const cut = Math.min(radius / Math.tan(angle / 2), lu * 0.48, lw * 0.48), r = cut * Math.tan(angle / 2)
    const centre = b.clone().addScaledVector(u.clone().add(w).normalize(), r / Math.sin(angle / 2))
    const arm = b.clone().addScaledVector(u, cut).sub(centre)
    const axis = arm.clone().cross(b.clone().addScaledVector(w, cut).sub(centre)).normalize()
    for (let k = 0; k <= steps; k++) out.push(centre.clone().add(arm.clone().applyAxisAngle(axis, (Math.PI - angle) * k / steps)))
  }
  out.push(points[points.length - 1].clone())
  return out
}
/** Points along a soft curve, for cables and hoses. */
export const curve = (points: readonly THREE.Vector3[], count: number, closed = false) => new THREE.CatmullRomCurve3([...points], closed, 'centripetal').getSpacedPoints(count)

/** Round tube along a path. The radius may change along the way, t from 0 to 1. */
export function tube(path: readonly THREE.Vector3[], radius: number | ((t: number) => number), sides: number, options: { closed?: boolean; caps?: boolean; squash?: number } = {}) {
  const { closed = false, caps = true, squash = 1 } = options
  const n = path.length, positions: number[] = [], normals: number[] = [], index: number[] = []
  const at = typeof radius === 'number' ? () => radius : radius
  const tangent = (i: number) => {
    const a = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
    return b.clone().sub(a).normalize()
  }
  let t = tangent(0)
  const side = Math.abs(t.z) < 0.9 ? Z.clone().cross(t).normalize() : v(1, 0, 0).cross(t).normalize()
  const total = closed ? n + 1 : n
  const turn = new THREE.Quaternion()
  for (let i = 0; i < total; i++) {
    const next = tangent(i % n)
    side.applyQuaternion(turn.setFromUnitVectors(t, next)).addScaledVector(next, -side.dot(next)).normalize()
    t = next
    const up = t.clone().cross(side), r = at(i / (total - 1)), p = path[i % n]
    for (let k = 0; k < sides; k++) {
      const a = k / sides * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      const nx = side.x * c + up.x * s, ny = side.y * c + up.y * s, nz = side.z * c + up.z * s
      positions.push(p.x + (side.x * c + up.x * s * squash) * r, p.y + (side.y * c + up.y * s * squash) * r, p.z + (side.z * c + up.z * s * squash) * r)
      normals.push(nx, ny, nz)
    }
    if (i) for (let k = 0; k < sides; k++) {
      const a = (i - 1) * sides + k, b = (i - 1) * sides + (k + 1) % sides
      index.push(a, b, b + sides, a, b + sides, a + sides)
    }
  }
  if (caps && !closed) for (const end of [0, n - 1]) {
    const d = tangent(end).multiplyScalar(end ? 1 : -1), base = positions.length / 3
    for (let k = 0; k < sides; k++) { positions.push(...positions.slice((end * sides + k) * 3, (end * sides + k) * 3 + 3)); normals.push(d.x, d.y, d.z) }
    for (let k = 1; k < sides - 1; k++) { if (end) index.push(base, base + k, base + k + 1); else index.push(base, base + k + 1, base + k) }
  }
  return make(positions, index, normals)
}
export const rod = (a: THREE.Vector3, b: THREE.Vector3, radius: number, sides: number) => tube([a, b], radius, sides)

/** Box centred on the origin. Its cut edges are shaded as round ones, so that they catch a line of light from any side. */
export function block(w: number, d: number, h: number, cut = 0) {
  const size = [w / 2, d / 2, h / 2], c = Math.min(cut, ...size.map(s => s * 0.9))
  const positions: number[] = [], normals: number[] = [], index: number[] = []
  // Three points at each corner, one for each side that meets there.
  for (let corner = 0; corner < 8; corner++) for (let axis = 0; axis < 3; axis++) for (let k = 0; k < 3; k++) {
    const s = corner >> k & 1 ? 1 : -1
    positions.push(s * (size[k] - (k === axis ? 0 : c))); normals.push(k === axis ? s : 0)
  }
  const at = (i: number) => vec([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]])
  const face = (...ring: number[]) => {
    const [a, b, q] = ring.map(at), out = ring.reduce((sum, i) => sum.add(at(i)), v(0, 0, 0))
    if (b.clone().sub(a).cross(q.clone().sub(a)).dot(out) < 0) ring.reverse()
    for (let k = 1; k < ring.length - 1; k++) index.push(ring[0], ring[k], ring[k + 1])
  }
  for (let axis = 0; axis < 3; axis++) {
    const u = 1 << (axis + 1) % 3, w = 1 << (axis + 2) % 3
    for (const side of [0, 1 << axis]) face(...[side, side + u, side + u + w, side + w].map(corner => corner * 3 + axis))
    // The four cut edges along this axis.
    if (c > 0) for (const p of [0, u]) for (const q of [0, w]) {
      const a = p + q, b = a + (1 << axis), one = (axis + 1) % 3, two = (axis + 2) % 3
      face(a * 3 + one, a * 3 + two, b * 3 + two, b * 3 + one)
    }
  }
  if (c > 0) for (let corner = 0; corner < 8; corner++) face(corner * 3, corner * 3 + 1, corner * 3 + 2)
  return make(positions, index, normals)
}

/**
 * Bar with flat sides and cut edges along a path. `up` sets the direction of its depth,
 * `sizes` holds width and depth at every point of the path.
 */
export function beam(path: readonly THREE.Vector3[], up: Triple, sizes: readonly Pair[], cut = 0) {
  const rings = path.map((p, i) => {
    const along = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize()
    const side = along.clone().cross(vec(up)).normalize(), top = side.clone().cross(along)
    const [w, d] = sizes[Math.min(i, sizes.length - 1)], x = w / 2, y = d / 2, c = Math.min(cut, x * 0.8, y * 0.8)
    const corners: Pair[] = c > 0 ? [[x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c], [-x + c, -y], [x - c, -y]] : [[x, -y], [x, y], [-x, y], [-x, -y]]
    return corners.map(([a, b]) => p.clone().addScaledVector(side, a).addScaledVector(top, b))
  })
  const positions: number[] = [], normals: number[] = [], index: number[] = []
  const flat = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => b.clone().sub(a).cross(c.clone().sub(a)).normalize()
  const face = (points: THREE.Vector3[], shade: THREE.Vector3[]) => {
    const base = positions.length / 3
    points.forEach((p, i) => { const n = shade[Math.min(i, shade.length - 1)]; positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z) })
    for (let k = 1; k < points.length - 1; k++) index.push(base, base + k, base + k + 1)
  }
  const count = rings[0].length, last = rings.length - 1
  const sides = rings.slice(0, last).map((ring, i) => ring.map((p, k) => flat(p, ring[(k + 1) % count], rings[i + 1][(k + 1) % count])))
  // A soft bend is shaded smooth, a sharp one keeps its edge.
  const normal = (i: number, k: number, next: number) => {
    const own = sides[i][k], other = sides[next]?.[k]
    return other && own.dot(other) > 0.86 ? own.clone().add(other).normalize() : own
  }
  for (let i = 0; i < last; i++) for (let k = 0; k < count; k++) {
    // With cut edges a bar has eight sides and every second one is a cut. It borrows the normals of its neighbours.
    const l = (k + 1) % count, trim = count === 8 && k % 2 === 1, a = trim ? k - 1 : k, b = trim ? l : k
    face([rings[i][k], rings[i][l], rings[i + 1][l], rings[i + 1][k]], [normal(i, a, i - 1), normal(i, b, i - 1), normal(i, b, i + 1), normal(i, a, i + 1)])
  }
  face([...rings[0]].reverse(), [flat(rings[0][2], rings[0][1], rings[0][0])])
  face([...rings[last]], [flat(rings[last][0], rings[last][1], rings[last][2])])
  return make(positions, index, normals)
}

/** Closed outline with rounded corners. Points are [x, y, radius]. */
export function outline(points: readonly (readonly [number, number, number?])[]) {
  const shape = new THREE.Shape(), n = points.length
  for (let i = 0; i < n; i++) {
    const [bx, by, r = 0] = points[i], [ax, ay] = points[(i - 1 + n) % n], [cx, cy] = points[(i + 1) % n]
    const lu = Math.hypot(ax - bx, ay - by) || 1, lw = Math.hypot(cx - bx, cy - by) || 1
    const ux = (ax - bx) / lu, uy = (ay - by) / lu, wx = (cx - bx) / lw, wy = (cy - by) / lw
    const angle = Math.acos(Math.min(1, Math.max(-1, ux * wx + uy * wy)))
    const cut = r ? Math.min(r / Math.tan(angle / 2), lu * 0.49, lw * 0.49) : 0
    if (i) shape.lineTo(bx + ux * cut, by + uy * cut)
    else shape.moveTo(bx + ux * cut, by + uy * cut)
    if (cut) shape.quadraticCurveTo(bx, by, bx + wx * cut, by + wy * cut)
  }
  shape.closePath()
  return shape
}
/** Round hole for a plate, with its own number of corners. */
export const hole = (x: number, y: number, radius: number, corners = 9) => new THREE.Path(Array.from({ length: corners }, (_, i) => {
  const a = -i / corners * Math.PI * 2
  return new THREE.Vector2(x + Math.cos(a) * radius, y + Math.sin(a) * radius)
}))

/** Sheet cut from an outline in the local xy plane, centred on z = 0. `edge` breaks its edges by that many metres and shades them round. */
export function plate(shape: THREE.Shape, thickness: number, options: { edge?: number; curve?: number; holes?: THREE.Path[]; crease?: number } = {}) {
  const { edge = 0, curve: segments = 6, holes = [], crease = 0.6 } = options
  const clean = (points: THREE.Vector2[], clockwise: boolean) => {
    const out = points.filter((p, i) => p.distanceToSquared(points[(i + 1) % points.length]) > 1e-12)
    return THREE.ShapeUtils.isClockWise(out) === clockwise ? out : out.reverse()
  }
  const loops = [clean(shape.getPoints(segments), false), ...holes.map(path => clean(path.getPoints(segments), true))]
  const positions: number[] = [], normals: number[] = [], index: number[] = [], half = thickness / 2, limit = Math.cos(crease)
  const rim: THREE.Vector2[][] = []
  for (const loop of loops) {
    const n = loop.length
    const side = loop.map((p, i) => { const q = loop[(i + 1) % n], l = p.distanceTo(q); return new THREE.Vector2((q.y - p.y) / l, (p.x - q.x) / l) })
    const corner = side.map((b, i) => { const a = side[(i - 1 + n) % n], sum = a.clone().add(b).normalize(); return { smooth: a.dot(b) > limit, normal: sum, reach: Math.min(2, 1 / Math.max(0.5, sum.dot(b))) } })
    rim.push(loop.map((p, i) => p.clone().addScaledVector(corner[i].normal, -edge * corner[i].reach)))
    const inner = rim[rim.length - 1]
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = corner[i].smooth ? corner[i].normal : side[i], b = corner[j].smooth ? corner[j].normal : side[i]
      // `up` and `down` say how far the normal leans out of the sheet at the two ends of a strip.
      const strip = (p: THREE.Vector2, q: THREE.Vector2, top: number, up: number, r: THREE.Vector2, t: THREE.Vector2, bottom: number, down: number) => {
        const k = positions.length / 3
        positions.push(p.x, p.y, top, q.x, q.y, top, r.x, r.y, bottom, t.x, t.y, bottom)
        for (const lean of [up, down]) { const c = 1 - Math.abs(lean); normals.push(a.x * c, a.y * c, lean, b.x * c, b.y * c, lean) }
        index.push(k, k + 2, k + 3, k, k + 3, k + 1)
      }
      if (edge > 0) {
        strip(inner[i], inner[j], half, 1, loop[i], loop[j], half - edge, 0)
        if (half > edge) strip(loop[i], loop[j], half - edge, 0, loop[i], loop[j], edge - half, 0)
        strip(loop[i], loop[j], edge - half, 0, inner[i], inner[j], -half, -1)
      } else strip(loop[i], loop[j], half, 0, loop[i], loop[j], -half, 0)
    }
  }
  const faces = THREE.ShapeUtils.triangulateShape(rim[0], rim.slice(1)), all = rim.flat()
  for (const s of [1, -1]) {
    const k = positions.length / 3
    for (const p of all) { positions.push(p.x, p.y, s * half); normals.push(0, 0, s) }
    for (const [a, b, c] of faces) if (s > 0) index.push(k + a, k + b, k + c); else index.push(k + a, k + c, k + b)
  }
  return make(positions, index, normals)
}
/** Places a cut plate upright along the car: outline x stays x, outline y becomes z. */
export const upright = (y: number) => new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, y, 0)

interface WingSection {
  y: number
  /** Leading edge. */
  x: number; z: number
  chord: number
  /** Radians. Positive lifts the trailing edge, which presses the car down. */
  pitch: number
  camber: number
  thick: number
}
/** Wing with its hollow side up. Sections run along y, `points` steps along the chord. */
export function wing(sections: readonly WingSection[], points: number, uv?: (p: THREE.Vector3, upper: boolean) => Pair) {
  const steps = Array.from({ length: points + 1 }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / points))
  const rows = sections.map(({ y, x, z, chord, pitch, camber, thick }) => {
    const c = Math.cos(pitch), s = Math.sin(pitch), p = 0.42
    const at = (t: number, side: number) => {
      const line = t < p ? camber / (p * p) * (2 * p * t - t * t) : camber / ((1 - p) * (1 - p)) * (1 - 2 * p + 2 * p * t - t * t)
      const half = 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4) + 0.0012 / chord * t
      const h = (-line + side * half) * chord, l = t * chord
      return v(x - l * c + h * s, y, z + l * s + h * c)
    }
    return [...steps.slice().reverse().map(t => at(t, 1)), ...steps.slice(1).map(t => at(t, -1))]
  })
  // The upper side runs from the trailing edge forward, then the lower side runs back.
  const up = rows[rows.length - 1][0].y > rows[0][0].y
  const loft = new Loft(rows, { flip: up })
  const parts = [loft.piece({ c0: 0, c1: points, uv: uv && (p => uv(p, true)) }), loft.piece({ c0: points, c1: points * 2, uv: uv && (p => uv(p, false)) })]
  for (const [row, dir] of [[rows[0], up ? -1 : 1], [rows[rows.length - 1], up ? 1 : -1]] as const) {
    const positions: number[] = [], normals: number[] = [], index: number[] = [], uvs: number[] = []
    for (let i = 0; i <= points; i++) for (const p of [row[i], row[points * 2 - i]]) { positions.push(p.x, p.y, p.z); normals.push(0, dir, 0); if (uv) uvs.push(...uv(p, false)) }
    for (let i = 0; i < points; i++) { const a = i * 2; if (dir > 0) index.push(a, a + 3, a + 1, a, a + 2, a + 3); else index.push(a, a + 1, a + 3, a, a + 3, a + 2) }
    parts.push(make(positions, index, normals, uv ? uvs : undefined))
  }
  return parts
}

/** Button-head screw standing on the origin along +y. */
export const screw = (radius: number, segments = 8) => turned([[radius, 0], [radius, radius * 0.45], [radius * 0.72, radius * 0.9], [radius * 0.5, radius * 0.9], [radius * 0.42, radius * 0.35], [0, radius * 0.35]], segments, { crease: 0.3 })
/** Six-sided nut standing on the origin along +y. */
export const nut = (radius: number, height: number) => turned([[0, 0], [radius * 0.9, 0], [radius, height * 0.15], [radius, height * 0.85], [radius * 0.9, height], [0, height]], 6, { crease: 0.1 })

/** Collects geometry for one material and copies it into one buffer at the end. */
class Batch {
  private items: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 | null; surface: Surface | null }[] = []
  /** Pass null as the surface for painted geometry, or for geometry that already carries its own surfaces. */
  add(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4 | null, surface: Surface | null) { this.items.push({ geometry, matrix, surface }) }

  build() {
    let count = 0, corners = 0
    for (const { geometry } of this.items) { const n = geometry.getAttribute('position').count; count += n; corners += geometry.index ? geometry.index.count : n }
    const dressed = this.items.some(({ geometry, surface }) => surface || geometry.hasAttribute('surface'))
    const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), index = new Uint32Array(corners)
    const colours = new Float32Array(dressed ? count * 3 : 0), surfaces = new Float32Array(dressed ? count * 3 : 0), uvs = new Float32Array(dressed ? 0 : count * 2)
    let base = 0, at = 0
    for (const { geometry, matrix, surface } of this.items) {
      const p = geometry.getAttribute('position').array, n = geometry.getAttribute('normal').array, uv = geometry.getAttribute('uv')?.array, size = p.length / 3
      // Only turns, moves and mirrors are used, so the same matrix serves points and normals.
      const m = (matrix ?? STILL).elements
      for (let i = 0, o = base * 3; i < p.length; i += 3, o += 3) {
        const x = p[i], y = p[i + 1], z = p[i + 2], a = n[i], b = n[i + 1], c = n[i + 2]
        positions[o] = m[0] * x + m[4] * y + m[8] * z + m[12]; positions[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; positions[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
        normals[o] = m[0] * a + m[4] * b + m[8] * c; normals[o + 1] = m[1] * a + m[5] * b + m[9] * c; normals[o + 2] = m[2] * a + m[6] * b + m[10] * c
      }
      if (surface) for (let i = 0, o = base * 3; i < size; i++, o += 3) {
        colours[o] = surface.c[0]; colours[o + 1] = surface.c[1]; colours[o + 2] = surface.c[2]
        surfaces[o] = surface.r; surfaces[o + 1] = surface.m; surfaces[o + 2] = surface.o ?? 1
      } else if (dressed) { colours.set(geometry.getAttribute('color').array, base * 3); surfaces.set(geometry.getAttribute('surface').array, base * 3) }
      else if (uv) uvs.set(uv, base * 2)
      else for (let i = 0; i < size; i++) { uvs[(base + i) * 2] = PLAIN[0]; uvs[(base + i) * 2 + 1] = PLAIN[1] }
      const source = geometry.index?.array, length = source ? source.length : size, mirrored = matrix ? matrix.determinant() < 0 : false
      for (let i = 0; i < length; i += 3) {
        const a = source ? source[i] : i, b = source ? source[i + 1] : i + 1, c = source ? source[i + 2] : i + 2
        index[at++] = base + a; index[at++] = base + (mirrored ? c : b); index[at++] = base + (mirrored ? b : c)
      }
      base += size
    }
    for (const { geometry } of this.items) geometry.dispose()
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    result.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    if (dressed) { result.setAttribute('color', new THREE.BufferAttribute(colours, 3)); result.setAttribute('surface', new THREE.BufferAttribute(surfaces, 3)) }
    else result.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    result.setIndex(new THREE.BufferAttribute(index, 1))
    return result
  }
}
const STILL = new THREE.Matrix4()
/** Texture spot that stays unpainted. */
const PLAIN: Pair = [0.998, 0.998]
export const MIRROR = new THREE.Matrix4().makeScale(1, -1, 1)

type Shape = THREE.BufferGeometry | readonly THREE.BufferGeometry[]
export interface Placing { at?: THREE.Matrix4; /** Adds a second copy mirrored to the other side of the car. */ twice?: boolean }

/** One movable part of the car. Everything added to it ends up in one geometry per material. */
export class Part {
  private batches = new Map<Cloth, Batch>()
  constructor(readonly name: string) {}

  add(cloth: Cloth, shape: Shape, surface: Surface | null = null, placing: Placing = {}) {
    let batch = this.batches.get(cloth)
    if (!batch) this.batches.set(cloth, batch = new Batch())
    for (const geometry of Array.isArray(shape) ? shape as readonly THREE.BufferGeometry[] : [shape as THREE.BufferGeometry]) {
      batch.add(geometry, placing.at ?? null, surface)
      if (placing.twice) batch.add(geometry, placing.at ? MIRROR.clone().multiply(placing.at) : MIRROR, surface)
    }
    return this
  }
  build(): Piece {
    const cloths: Piece['cloths'] = {}
    for (const [cloth, batch] of this.batches) cloths[cloth] = batch.build()
    this.batches.clear()
    return { name: this.name, cloths }
  }
}
