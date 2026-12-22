// A conceptual open-wheel single-seater built from primitives. It is not a
// model of any real car, and every proportion is chosen by eye.
// Frame: right handed, x forward, y left, z up. One unit is roughly a metre.

import * as THREE from 'three'

export type SensorKey = 'wheel-speed' | 'load-cell' | 'imu' | 'suspension-travel'

export interface CarModel {
  root: THREE.Group
  /** Bodywork that turns translucent in the x-ray view, with the opacity it fades to. */
  shell: { material: THREE.Material; opacity: number }[]
  anchors: Record<SensorKey, THREE.Object3D>
  dispose(): void
}

const Y = new THREE.Vector3(0, 1, 0)
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** Catmull-Rom through a list of numbers, u in [0, n - 1]. */
function smooth(values: number[], u: number) {
  const n = values.length
  const i = Math.min(n - 2, Math.max(0, Math.floor(u)))
  const t = u - i
  const p0 = values[Math.max(0, i - 1)], p1 = values[i], p2 = values[i + 1], p3 = values[Math.min(n - 1, i + 2)]
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
}

/** Station of a lofted body: x, half width, bottom z, top z, squareness, centre y. */
type Station = [number, number, number, number, number, number?]

/** Skin stretched over rounded sections along x. */
function loft(stations: Station[], rings: number, around: number) {
  const column = (k: number) => stations.map(station => station[k] ?? 0)
  const xs = column(0), ws = column(1), bs = column(2), ts = column(3), ns = column(4), ys = column(5)
  const positions: number[] = []
  for (let i = 0; i < rings; i++) {
    const u = (i / (rings - 1)) * (stations.length - 1)
    const x = smooth(xs, u), w = Math.max(0.004, smooth(ws, u)), b = smooth(bs, u), t = smooth(ts, u)
    const e = 2 / Math.max(2, smooth(ns, u)), y0 = smooth(ys, u)
    const c = (t + b) / 2, h = Math.max(0.004, (t - b) / 2)
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a)
      positions.push(x, y0 + w * Math.sign(ca) * Math.abs(ca) ** e, c + h * Math.sign(sa) * Math.abs(sa) ** e)
    }
  }
  const index: number[] = []
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * around + j, b = (i + 1) * around + j, c = (i + 1) * around + ((j + 1) % around), d = i * around + ((j + 1) % around)
      index.push(a, b, d, b, c, d)
    }
  }
  // Closed ends.
  for (const ring of [0, rings - 1]) {
    const centre = positions.length / 3
    let cy = 0, cz = 0
    for (let j = 0; j < around; j++) { cy += positions[(ring * around + j) * 3 + 1]; cz += positions[(ring * around + j) * 3 + 2] }
    positions.push(positions[ring * around * 3], cy / around, cz / around)
    for (let j = 0; j < around; j++) index.push(centre, ring * around + j, ring * around + ((j + 1) % around))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material, sides = 10) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides), material)
  mesh.position.copy(a).add(b).multiplyScalar(0.5)
  mesh.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize())
  return mesh
}

function box(w: number, d: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), material)
  mesh.position.set(x, y, z)
  return mesh
}

function tube(points: THREE.Vector3[], radius: number, material: THREE.Material) {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, radius, 10, false), material)
}

/** Wing element with a cambered section. The span runs along y. A positive attack lowers the leading edge. */
function wing(chord: number, span: number, attack: number, material: THREE.Material) {
  const upper: [number, number][] = [], lower: [number, number][] = []
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, x = chord / 2 - chord * t
    const camber = 0.1 * chord * t * t
    const thickness = 0.13 * chord * (Math.sqrt(t) * (1 - t) * 2.6 + 0.03)
    upper.push([x, camber + thickness / 2])
    lower.push([x, camber - thickness / 2])
  }
  const shape = new THREE.Shape()
  shape.moveTo(upper[0][0], upper[0][1])
  for (const [x, z] of upper.slice(1)) shape.lineTo(x, z)
  for (const [x, z] of lower.reverse()) shape.lineTo(x, z)
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false })
  geometry.rotateX(Math.PI / 2)
  geometry.translate(0, span / 2, 0)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.rotation.y = attack
  return mesh
}

class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(private a: THREE.Vector3, private b: THREE.Vector3, private radius: number, private turns: number) { super() }
  getPoint(t: number, target = new THREE.Vector3()) {
    const axis = this.b.clone().sub(this.a)
    const u = new THREE.Vector3(0, 0, 1).cross(axis).normalize()
    if (u.lengthSq() < 0.5) u.set(1, 0, 0)
    const w = axis.clone().normalize().cross(u)
    const angle = t * this.turns * Math.PI * 2
    return target.copy(this.a).addScaledVector(axis, t).addScaledVector(u, Math.cos(angle) * this.radius).addScaledVector(w, Math.sin(angle) * this.radius)
  }
}

export function createCarModel(low: boolean): CarModel {
  const root = new THREE.Group()
  const materials: THREE.Material[] = []
  const keep = <T extends THREE.Material>(material: T) => { materials.push(material); return material }
  const side = THREE.DoubleSide

  const body = keep(new THREE.MeshPhysicalMaterial({ color: 0x24272c, metalness: 0.55, roughness: 0.36, clearcoat: 0.85, clearcoatRoughness: 0.26, side }))
  const carbon = keep(new THREE.MeshStandardMaterial({ color: 0x131416, metalness: 0.35, roughness: 0.46, side }))
  const frame = keep(new THREE.MeshStandardMaterial({ color: 0x9399a0, metalness: 1, roughness: 0.3 }))
  const hoop = keep(new THREE.MeshStandardMaterial({ color: 0x41454b, metalness: 0.9, roughness: 0.38 }))
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.1, roughness: 0.86, side }))
  const tyre = keep(new THREE.MeshStandardMaterial({ color: 0x0e0e0f, metalness: 0, roughness: 0.92, side }))
  const rim = keep(new THREE.MeshStandardMaterial({ color: 0xc6cacf, metalness: 1, roughness: 0.24, side }))
  const disc = keep(new THREE.MeshStandardMaterial({ color: 0x747a80, metalness: 1, roughness: 0.42 }))
  const spring = keep(new THREE.MeshStandardMaterial({ color: 0xd2932f, metalness: 0.85, roughness: 0.34 }))
  const sensor = keep(new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.85, roughness: 0.32 }))
  const accent = keep(new THREE.MeshBasicMaterial({ color: 0xff4025, toneMapped: false }))

  const shell = [
    { material: body, opacity: 0.12 },
    { material: carbon, opacity: 0.2 },
    { material: dark, opacity: 0.16 },
    { material: tyre, opacity: 0.3 }
  ]
  const anchors = {} as Record<SensorKey, THREE.Object3D>
  const anchor = (key: SensorKey, parent: THREE.Object3D, position: THREE.Vector3) => {
    const point = new THREE.Object3D()
    point.position.copy(position)
    parent.add(point)
    anchors[key] = point
  }
  const rings = low ? 34 : 56, around = low ? 22 : 36

  // Monocoque, from the nose tip to the rear of the powertrain cover. The top dips at the cockpit.
  root.add(new THREE.Mesh(loft([
    [1.5, 0.035, 0.165, 0.215, 2.2], [1.42, 0.075, 0.15, 0.245, 2.4], [1.25, 0.115, 0.125, 0.29, 2.8],
    [1.0, 0.15, 0.1, 0.345, 3.2], [0.75, 0.175, 0.085, 0.4, 3.4], [0.45, 0.21, 0.075, 0.455, 3.4],
    [0.25, 0.235, 0.07, 0.47, 3.4], [0.05, 0.25, 0.07, 0.4, 3.6], [-0.25, 0.255, 0.07, 0.4, 3.6],
    [-0.45, 0.25, 0.07, 0.5, 3.4], [-0.6, 0.235, 0.075, 0.52, 3.2], [-0.85, 0.2, 0.09, 0.44, 3],
    [-1.08, 0.15, 0.11, 0.34, 2.8], [-1.16, 0.11, 0.13, 0.29, 2.6]
  ], rings, around), body))

  // Side pods.
  for (const s of [1, -1]) {
    root.add(new THREE.Mesh(loft([
      [0.34, 0.02, 0.1, 0.2, 2.6, s * 0.33], [0.26, 0.085, 0.075, 0.285, 3, s * 0.345], [0, 0.105, 0.07, 0.31, 3.2, s * 0.36],
      [-0.35, 0.105, 0.07, 0.31, 3.2, s * 0.36], [-0.6, 0.085, 0.075, 0.27, 3, s * 0.345], [-0.72, 0.03, 0.1, 0.2, 2.6, s * 0.32]
    ], low ? 16 : 26, low ? 16 : 24), body))
  }

  // Cockpit opening, seat back, headrest and steering wheel.
  const opening = new THREE.Shape()
  const ol = 0.3, ow = 0.19, or = 0.11
  opening.moveTo(-ol + or, -ow)
  opening.lineTo(ol - or, -ow); opening.absarc(ol - or, -ow + or, or, -Math.PI / 2, 0, false)
  opening.lineTo(ol, ow - or); opening.absarc(ol - or, ow - or, or, 0, Math.PI / 2, false)
  opening.lineTo(-ol + or, ow); opening.absarc(-ol + or, ow - or, or, Math.PI / 2, Math.PI, false)
  opening.lineTo(-ol, -ow + or); opening.absarc(-ol + or, -ow + or, or, Math.PI, Math.PI * 1.5, false)
  const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(opening, { depth: 0.012, bevelEnabled: false }), dark)
  slab.position.set(-0.1, 0, 0.397)
  root.add(slab)
  const seat = box(0.04, 0.34, 0.32, dark, -0.37, 0, 0.47)
  seat.rotation.y = -0.3
  root.add(seat, box(0.06, 0.22, 0.17, dark, -0.455, 0, 0.66))
  const steering = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 10, low ? 20 : 32), dark)
  steering.position.set(0.12, 0, 0.5)
  steering.rotation.y = Math.PI / 2 - 0.4
  root.add(steering, rod(v(0.12, 0, 0.5), v(0.36, 0, 0.42), 0.011, hoop), box(0.02, 0.2, 0.02, dark, 0.12, 0, 0.5))

  // Roll hoops and braces.
  const arch = (x: number, half: number, base: number, top: number, radius: number) => tube([
    v(x, half, base), v(x, half * 0.96, base + (top - base) * 0.62), v(x, half * 0.56, top - (top - base) * 0.06), v(x, 0, top),
    v(x, -half * 0.56, top - (top - base) * 0.06), v(x, -half * 0.96, base + (top - base) * 0.62), v(x, -half, base)
  ], radius, hoop)
  root.add(arch(-0.5, 0.24, 0.4, 1.04, 0.019), arch(0.26, 0.225, 0.4, 0.64, 0.014))
  for (const s of [1, -1]) root.add(rod(v(-0.5, s * 0.13, 0.985), v(-0.99, s * 0.16, 0.41), 0.013, hoop))

  // Floor and diffuser strakes.
  root.add(box(2.0, 0.94, 0.012, carbon, -0.1, 0, 0.05))
  for (const y of [-0.36, -0.18, 0, 0.18, 0.36]) {
    const strake = box(0.34, 0.008, 0.075, carbon, -1.02, y, 0.09)
    strake.rotation.y = -0.16
    root.add(strake)
  }

  // Front wing.
  const frontMain = wing(0.27, 1.36, 0.06, carbon)
  frontMain.position.set(1.4, 0, 0.085)
  const frontFlap = wing(0.15, 1.36, 0.38, carbon)
  frontFlap.position.set(1.22, 0, 0.16)
  root.add(frontMain, frontFlap)
  for (const s of [1, -1]) {
    root.add(box(0.44, 0.012, 0.2, carbon, 1.33, s * 0.686, 0.14))
    root.add(rod(v(1.37, s * 0.06, 0.17), v(1.4, s * 0.06, 0.095), 0.011, hoop))
  }

  // Rear wing.
  const rearMain = wing(0.32, 0.86, 0.12, carbon)
  rearMain.position.set(-1.2, 0, 0.86)
  const rearFlap = wing(0.17, 0.86, 0.5, carbon)
  rearFlap.position.set(-1.36, 0, 0.955)
  root.add(rearMain, rearFlap)
  for (const s of [1, -1]) {
    root.add(box(0.5, 0.012, 0.36, carbon, -1.27, s * 0.436, 0.88))
    root.add(rod(v(-0.98, s * 0.11, 0.4), v(-1.18, s * 0.11, 0.85), 0.013, hoop))
  }

  // Wheels and suspension. Front axle at x = 0.8, rear at x = -0.75, half track 0.6.
  const R = 0.235, half = 0.6
  const tyreProfile = [[0.136, -0.088], [0.165, -0.099], [0.205, -0.1], [0.226, -0.09], [0.235, -0.066], [0.235, 0.066], [0.226, 0.09], [0.205, 0.1], [0.165, 0.099], [0.136, 0.088]].map(([r, y]) => new THREE.Vector2(r, y))
  const rimProfile = [[0.136, -0.088], [0.128, -0.07], [0.122, -0.02], [0.122, 0.05], [0.13, 0.075], [0.137, 0.088]].map(([r, y]) => new THREE.Vector2(r, y))
  const turn = low ? 36 : 64

  const corner = (ax: number, s: number, front: boolean) => {
    const wheel = new THREE.Group()
    wheel.position.set(ax, s * half, R)
    if (front) wheel.rotation.z = 0.22
    wheel.add(new THREE.Mesh(new THREE.LatheGeometry(tyreProfile, turn), tyre), new THREE.Mesh(new THREE.LatheGeometry(rimProfile, turn), rim))
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.05, 20), rim)
    hub.position.y = s * 0.05
    wheel.add(hub)
    for (let k = 0; k < 5; k++) {
      const arm = new THREE.Group()
      arm.rotation.y = (k / 5) * Math.PI * 2
      arm.add(box(0.02, 0.016, 0.1, rim, 0, s * 0.058, 0.078))
      wheel.add(arm)
    }
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.134, 0.005, 8, turn), rim)
    lip.rotation.x = Math.PI / 2
    lip.position.y = s * 0.088
    wheel.add(lip)
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.008, 40), disc)
    rotor.position.y = -s * 0.03
    wheel.add(rotor, box(0.075, 0.034, 0.05, hoop, -0.062, -s * 0.03, 0.066), box(0.05, 0.036, 0.25, hoop, 0, -s * 0.085, 0))
    root.add(wheel)

    const out = s * (half - 0.105)
    const hw = front ? 0.165 : 0.2, zu = front ? 0.33 : 0.37, lw = front ? 0.125 : 0.165, zl = 0.108
    const upper = v(ax, out, R + 0.1), lower = v(ax, out, R - 0.105)
    root.add(
      rod(upper, v(ax + 0.17, s * hw, zu), 0.009, frame), rod(upper, v(ax - 0.2, s * hw, zu), 0.009, frame),
      rod(lower, v(ax + 0.2, s * lw, zl), 0.009, frame), rod(lower, v(ax - 0.24, s * lw, zl), 0.009, frame),
      rod(v(ax + (front ? 0.1 : -0.1), out, R - 0.01), v(ax + (front ? 0.11 : -0.13), s * (hw - 0.01), 0.21), 0.006, frame)
    )
    const pushA = v(ax, s * (half - 0.15), R - 0.085)
    const pushB = front ? v(ax - 0.01, s * 0.15, 0.415) : v(ax - 0.01, s * 0.19, 0.49)
    root.add(rod(pushA, pushB, 0.008, frame), box(0.06, 0.014, 0.05, hoop, pushB.x, pushB.y, pushB.z))
    const dampA = front ? v(ax - 0.02, s * 0.135, 0.435) : v(ax - 0.02, s * 0.17, 0.505)
    const dampB = front ? v(ax - 0.34, s * 0.07, 0.48) : v(ax - 0.31, s * 0.09, 0.375)
    const mid = dampA.clone().lerp(dampB, 0.58)
    root.add(rod(dampA, mid, 0.021, sensor, 14), rod(mid, dampB, 0.008, frame))
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new Helix(dampA.clone().lerp(dampB, 0.06), dampA.clone().lerp(dampB, 0.9), 0.031, 7), low ? 70 : 130, 0.0052, 6), spring))
    return { wheel, pushA, pushB, dampA, dampB }
  }

  const frontLeft = corner(0.8, 1, true)
  const frontRight = corner(0.8, -1, true)
  const rearLeft = corner(-0.75, 1, false)
  const rearRight = corner(-0.75, -1, false)

  // Wheel speed sensor: a toothed ring on the front left hub and a pickup that faces it.
  const ring = new THREE.Group()
  ring.position.y = -0.062
  const teeth = 20
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 28), frame)
  ring.add(core)
  for (let k = 0; k < teeth; k++) {
    const tooth = new THREE.Group()
    tooth.rotation.y = (k / teeth) * Math.PI * 2
    tooth.add(box(0.008, 0.012, 0.012, frame, 0, 0, 0.054))
    ring.add(tooth)
  }
  const pickup = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 12), sensor)
  pickup.rotation.x = Math.PI / 2
  pickup.position.set(0, -0.062, 0.092)
  const pickupTip = new THREE.Mesh(new THREE.CylinderGeometry(0.0096, 0.0096, 0.01, 12), accent)
  pickupTip.rotation.x = Math.PI / 2
  pickupTip.position.set(0, -0.062, 0.122)
  frontLeft.wheel.add(ring, pickup, pickupTip)
  anchor('wheel-speed', frontLeft.wheel, v(0, -0.062, 0.1))

  // Load cell: in line with the front right pushrod.
  const along = frontRight.pushB.clone().sub(frontRight.pushA)
  const cellAt = frontRight.pushA.clone().addScaledVector(along, 0.5)
  const span = along.clone().normalize().multiplyScalar(0.032)
  root.add(rod(cellAt.clone().sub(span), cellAt.clone().add(span), 0.021, sensor, 16))
  root.add(rod(cellAt.clone().addScaledVector(span, -0.16), cellAt.clone().addScaledVector(span, 0.16), 0.0218, accent, 16))
  anchor('load-cell', root, cellAt)

  // IMU: on the floor of the monocoque, near the middle of the car.
  root.add(box(0.1, 0.1, 0.006, sensor, -0.05, 0, 0.083), box(0.075, 0.075, 0.032, sensor, -0.05, 0, 0.102), box(0.022, 0.022, 0.003, accent, -0.05, 0, 0.1195))
  anchor('imu', root, v(-0.05, 0, 0.12))

  // Suspension potentiometers: a slim travel sensor beside each rear damper.
  for (const each of [rearLeft, rearRight]) {
    const lift = v(0, 0, 0.052)
    const a = each.dampA.clone().add(lift), b = each.dampB.clone().add(lift), m = a.clone().lerp(b, 0.62)
    root.add(rod(a, m, 0.0095, sensor, 12), rod(m, b, 0.004, frame, 8), rod(a.clone().lerp(m, 0.9), m, 0.0101, accent, 12))
    root.add(rod(each.dampA, a, 0.005, hoop, 6), rod(each.dampB, b, 0.005, hoop, 6))
  }
  anchor('suspension-travel', root, rearLeft.dampA.clone().lerp(rearLeft.dampB, 0.5).add(v(0, 0, 0.06)))

  root.traverse(object => {
    if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true }
  })

  return {
    root, shell, anchors,
    dispose() {
      root.traverse(object => { if (object instanceof THREE.Mesh) object.geometry.dispose() })
      for (const material of materials) material.dispose()
    }
  }
}
