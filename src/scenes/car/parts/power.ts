// What drives the car: battery box and inverter behind the seat, one motor with
// a chain to the differential, finned coolers and the cables between them.

import * as THREE from 'three'
import { beam, block, curve, frame, hole, make, mix, move, outline, Part, plate, pose, rod, screw, spread, tube, turned, upright, v, works, type Pair, type Placing, type Surface } from './kit.ts'
import { dim, finishes } from './materials.ts'

/** Axes of the motor and of the differential, seen from the side. */
const MOTOR = { x: -0.62, z: 0.232 }
export const DRIVE = { x: -0.8, z: 0.225 }
/** The chain runs in this plane. Its pitch is that of a common half-inch wide motorcycle chain. */
const CHAIN = { y: 0.086, pitch: 0.015875, driver: 13, driven: 40 }
const radius = (teeth: number) => CHAIN.pitch / 2 / Math.sin(Math.PI / teeth)

/** Toothed wheel for the chain with round gaps between pointed teeth, in the xz plane around the origin. */
function sprocket(teeth: number, bore: number, low: boolean, holes: THREE.Path[] = []) {
  const r = radius(teeth), points: THREE.Vector2[] = []
  for (let k = 0; k < teeth; k++) for (const [a, h] of [[-0.5, -0.0048], [-0.2, -0.0012], [-0.07, 0.0046], [0.07, 0.0046], [0.2, -0.0012]]) {
    const angle = (k + a) / teeth * Math.PI * 2
    points.push(new THREE.Vector2(Math.sin(angle) * (r + h), Math.cos(angle) * (r + h)))
  }
  const round = new THREE.Shape(Array.from({ length: 20 }, (_, i) => new THREE.Vector2(Math.cos(i / 10 * Math.PI) * r, Math.sin(i / 10 * Math.PI) * r)))
  return plate(low ? round : new THREE.Shape(points), 0.0062, { holes: [hole(0, 0, bore, low ? 8 : 20), ...holes] }).applyMatrix4(upright(0))
}

/** Chain around both sprockets, link by link. */
function links(low: boolean) {
  const big = radius(CHAIN.driven), small = radius(CHAIN.driver), dx = MOTOR.x - DRIVE.x, dz = MOTOR.z - DRIVE.z, distance = Math.hypot(dx, dz)
  const heading = Math.atan2(dz, dx), lean = Math.acos((big - small) / distance)
  const point = (centre: { x: number; z: number }, r: number, a: number) => v(centre.x + Math.cos(a) * r, CHAIN.y, centre.z + Math.sin(a) * r)
  // Over the top of the motor sprocket, back to the large one and around it.
  const path = [
    ...spread(-lean, lean, 9).map(a => point(MOTOR, small, heading + a)),
    ...spread(lean, Math.PI * 2 - lean, 29).map(a => point(DRIVE, big, heading + a))
  ]
  const loop = new THREE.CurvePath<THREE.Vector3>()
  path.forEach((p, i) => loop.add(new THREE.LineCurve3(p, path[(i + 1) % path.length])))
  const count = low ? 26 : Math.round(loop.getLength() / CHAIN.pitch / 2) * 2, pins = loop.getSpacedPoints(count)
  if (low) return [tube(pins.slice(0, -1), 0.0055, 4, { closed: true })]
  return pins.slice(0, -1).flatMap((pin, i) => {
    // Narrow and wide links take turns.
    const next = pins[i + 1], along = next.clone().sub(pin), at = frame(pin.clone().lerp(next, 0.5), along, v(0, 1, 0)), wide = i % 2 ? 0.0064 : 0.0046
    return [wide, -wide].map(z => block(along.length() + 0.0105, 0.0112, 0.0014).applyMatrix4(at.clone().multiply(move(0, 0, z)))).concat(block(0.0082, 0.0082, 0.0128).applyMatrix4(at.clone().multiply(pose(-along.length() / 2, 0, 0, 0, 0, Math.PI / 4))))
  })
}

export function createPower(low: boolean) {
  const n = (high: number, less: number) => low ? less : high, both: Placing = { twice: true }
  const power = new Part('powertrain')
  const add = (shape: Parameters<Part['add']>[1], surface: Surface | null, placing?: Placing) => power.add(works, shape, surface, placing)
  const boxed = (w: number, d: number, h: number, x: number, y: number, z: number, surface: Surface = finishes.black, cut = 0.004) => add(block(w, d, h, cut), surface, { at: move(x, y, z) })
  const hose = (points: THREE.Vector3[], thick: number, surface: Surface = finishes.cable, placing: Placing = {}) => add(tube(curve(points, n(17, 8)), thick, n(8, 5)), surface, placing)

  // Electronics box on the hoop, with a lid and a row of plugs below it.
  boxed(0.1, 0.25, 0.19, -0.226, 0.012, 0.803, finishes.black, 0.008)
  boxed(0.006, 0.226, 0.166, -0.279, 0.012, 0.803, finishes.satin, 0.0025)
  if (!low) for (const y of [-0.08, -0.02, 0.05, 0.1]) add(turned([[0, -0.0185], [0.0085, -0.0185], [0.0085, -0.006], [0.011, -0.004], [0.011, 0.002]], 12, { crease: 0.4 }), finishes.anodised, { at: pose(-0.2, y, 0.706, Math.PI / 2) })

  // Battery box with a ribbed lid, inverter and its cover on top of it.
  boxed(0.34, 0.44, 0.33, -0.345, 0, 0.255, finishes.black, 0.01)
  boxed(0.352, 0.452, 0.012, -0.345, 0, 0.421, finishes.satin, 0.003)
  if (!low) for (const y of spread(-0.18, 0.18, 7)) boxed(0.3, 0.012, 0.007, -0.345, y, 0.43, finishes.satin, 0.002)
  boxed(0.22, 0.3, 0.11, -0.35, 0.01, 0.49, finishes.anodised, 0.006)
  boxed(0.19, 0.24, 0.06, -0.345, 0, 0.592, finishes.black, 0.005)
  add(plate(outline([[-0.115, -0.155, 0.02], [0.115, -0.155, 0.02], [0.115, 0.155, 0.02], [-0.115, 0.155, 0.02]]), 0.006, { edge: low ? 0 : 0.0016, curve: n(4, 2) }), finishes.dull, { at: move(-0.345, 0, 0.6255) })
  if (!low) {
    for (const x of spread(-0.44, -0.26, 10)) boxed(0.004, 0.286, 0.014, x, 0.01, 0.552, finishes.anodised, 0.0008)
    for (const x of [-0.445, -0.245]) for (const y of [-0.14, 0, 0.14]) add(screw(0.0046, 10), finishes.steel, { at: pose(x, y, 0.6285, Math.PI / 2) })
  }

  // Motor with a ribbed water jacket. Its shaft carries the small sprocket.
  const axle = move(MOTOR.x, 0, MOTOR.z), final = move(DRIVE.x, 0, DRIVE.z)
  const ribs = low ? [] : spread(-0.128, 0.04, 9).flatMap((h): Pair[] => [[0.082, h - 0.0046], [0.0875, h - 0.0034], [0.0875, h + 0.0034], [0.082, h + 0.0046]])
  add(turned([[0.03, -0.158], [0.07, -0.158], [0.082, -0.146], ...ribs, [0.082, 0.052], [0.07, 0.064], [0.034, 0.064], [0.032, 0.07], [0.016, 0.07], [0.016, 0.098], [0, 0.098]], n(34, 16), { crease: 0.5 }), finishes.cast, { at: axle })
  add(turned([[0, -0.172], [0.05, -0.172], [0.053, -0.169], [0.053, -0.156]], n(28, 12), { crease: 0.4 }), finishes.anodised, { at: axle })
  boxed(0.074, 0.096, 0.038, MOTOR.x, -0.1, MOTOR.z + 0.098, finishes.anodised, 0.004)
  for (const y of [0.044, -0.128]) add(beam([v(MOTOR.x, y, 0.158), v(MOTOR.x, y, 0.088)], [1, 0, 0], [[0.012, 0.07], [0.012, 0.13]], low ? 0 : 0.002), finishes.aluminium)
  add(sprocket(CHAIN.driver, 0.012, low), finishes.steel, { at: move(MOTOR.x, CHAIN.y, MOTOR.z) })

  // Differential between two machined plates, with the large sprocket on its left.
  add(turned([[0.02, -0.128], [0.036, -0.128], [0.036, -0.066], [0.05, -0.06], [0.067, -0.034], [0.069, 0.012], [0.055, 0.034], [0.055, 0.08], [0.0365, 0.0825], [0.0365, 0.128], [0.02, 0.128]], n(30, 14), { crease: 0.4 }), finishes.dull, { at: final })
  const windows = low ? [] : spread(0, 5 / 3 * Math.PI, 6).map(a => hole(Math.cos(a) * 0.0745, Math.sin(a) * 0.0745, 0.0135, 14))
  add(sprocket(CHAIN.driven, 0.037, low, windows), finishes.steel, { at: move(DRIVE.x, CHAIN.y, DRIVE.z) })
  add(links(low), finishes.chain)
  const shape: [number, number, number][] = [[-0.026, -0.128, 0.006], [0.026, -0.128, 0.006], [0.05, -0.045, 0.03], [0.05, 0.03, 0.03], [0.022, 0.162, 0.008], [-0.022, 0.162, 0.008], [-0.05, 0.03, 0.03], [-0.05, -0.045, 0.03]]
  for (const y of [-0.099, 0.113]) {
    const cut = low ? [] : [hole(0, 0.092, 0.0165, 18), hole(0, 0.13, 0.009, 14), hole(0, -0.082, 0.0125, 16)]
    add(plate(outline(shape), 0.009, { edge: low ? 0 : 0.0012, curve: n(5, 2), holes: [hole(0, 0, 0.0365, n(24, 10)), ...cut] }).applyMatrix4(upright(0)), finishes.aluminium, { at: move(DRIVE.x, y, DRIVE.z) })
  }
  if (!low) for (let k = 0; k < 6; k++) add(screw(0.0044, 8), finishes.anodised, { at: pose(DRIVE.x + Math.cos(k * Math.PI / 3 + 0.5) * 0.047, 0.09, DRIVE.z + Math.sin(k * Math.PI / 3 + 0.5) * 0.047) })

  // Finned coolers ahead of the rear wheels, one on each side.
  const cooler = new Part('cooler'), width = 0.29, tall = 0.15, deep = 0.046, tubes = n(9, 5)
  const put = (shape: Parameters<Part['add']>[1], surface: Surface, x = 0, y = 0, z = 0) => cooler.add(works, shape, surface, { at: move(x, y, z) })
  for (const s of [1, -1]) {
    put(block(deep, width, 0.022, 0.003), finishes.aluminium, 0, 0, s * (tall / 2 + 0.011))
    put(block(deep, 0.008, tall + 0.044, 0.0015), finishes.aluminium, 0, s * (width / 2 - 0.004), 0)
  }
  for (const z of spread(-tall / 2 + 0.009, tall / 2 - 0.009, tubes)) put(block(deep * 0.96, width - 0.016, 0.0028), dim(finishes.dull, 0.8, 0.6), 0, 0, z)
  // Folded fins between the tubes, as one row of slats for each gap and face.
  for (const x of [deep * 0.42, -deep * 0.42]) for (let row = 0; row < tubes - 1; row++) {
    const gap = (tall - 0.018) / (tubes - 1), z = -tall / 2 + 0.009 + gap * (row + 0.5), folds = n(44, 12)
    const positions: number[] = [], normals: number[] = [], index: number[] = []
    for (let k = 0; k < folds; k++) {
      const a = mix(-width / 2 + 0.009, width / 2 - 0.009, k / folds), b = a + (width - 0.018) / folds * 0.34, s = Math.sign(x), i = positions.length / 3
      positions.push(x, a, z - gap / 2, x, b, z - gap / 2, x, b, z + gap / 2, x, a, z + gap / 2)
      for (let q = 0; q < 4; q++) normals.push(s, 0, 0)
      if (s > 0) index.push(i, i + 1, i + 2, i, i + 2, i + 3); else index.push(i, i + 2, i + 1, i, i + 3, i + 2)
    }
    put(make(positions, index, normals), finishes.fin)
  }
  put(block(0.004, width - 0.016, tall), finishes.void)
  for (const y of [-0.08, 0.09]) put(turned([[0.012, -0.012], [0.012, 0.004], [0.0145, 0.006], [0.0145, 0.012], [0.009, 0.014], [0, 0.014]], n(16, 8), { crease: 0.4 }).rotateX(Math.PI / 2), finishes.aluminium, 0, y, tall / 2 + 0.03)
  add(cooler.build().cloths.works!, null, { at: pose(-0.262, 0.484, 0.412, 0, 0.4, 0), twice: true })
  // Stays and hoses of the coolers.
  for (const y of [0.37, 0.6]) add(rod(v(-0.292, y, 0.335), v(-0.32, y, 0.214), 0.0052, n(8, 5)), finishes.steel, both)
  add(rod(v(-0.24, 0.345, 0.45), v(-0.17, 0.335, 0.43), 0.006, n(8, 5)), finishes.aluminium, both)
  hose([v(-0.226, 0.405, 0.512), v(-0.235, 0.36, 0.545), v(-0.29, 0.28, 0.53), v(-0.4, 0.22, 0.47)], 0.0105, finishes.black, both)
  hose([v(-0.226, 0.575, 0.512), v(-0.26, 0.52, 0.575), v(-0.36, 0.4, 0.54), v(-0.49, 0.26, 0.46), v(-0.585, 0.11, 0.385), v(MOTOR.x, 0.03, MOTOR.z + 0.084)], 0.0105, finishes.black, both)

  // Orange cables between battery, inverter and motor.
  const plug = (x: number, y: number, z: number, side: number) => add(turned([[0.0135, 0], [0.0135, 0.02], [0.016, 0.022], [0.016, 0.03], [0.011, 0.033], [0.009, 0.045]], n(14, 7), { crease: 0.4 }).rotateZ(side > 0 ? 0 : Math.PI), finishes.orange, { at: move(x, y, z) })
  for (const [i, x] of [-0.405, -0.35, -0.295].entries()) {
    plug(x, -0.14, 0.5, -1)
    hose([v(x, -0.18, 0.5), v(x - 0.03, -0.225, 0.492 - i * 0.006), v(-0.49, -0.218 + i * 0.014, 0.462), v(-0.572, -0.17 + i * 0.024, 0.424), v(MOTOR.x + 0.01, -0.128 + i * 0.028, 0.386), v(MOTOR.x, -0.128 + i * 0.028, 0.345)], 0.0072, finishes.orange)
  }
  for (const [i, x] of [-0.4, -0.31].entries()) {
    plug(x, 0.16, 0.51, 1)
    hose([v(x, 0.2, 0.51), v(x + 0.005, 0.25, 0.5), v(x - 0.01, 0.246, 0.44), v(x - 0.02 - i * 0.02, 0.225, 0.39)], 0.0082, finishes.orange)
  }
  if (!low) {
    // Low-voltage loom behind the hoop.
    for (const [i, y] of [-0.08, -0.02, 0.05, 0.1].entries()) hose([v(-0.2, y, 0.69), v(-0.21 - i * 0.008, y * 0.9, 0.668), v(-0.25, y * 0.6 + 0.01, 0.648), v(-0.31, y * 0.7, 0.6285)], 0.0042, i === 2 ? finishes.orange : finishes.cable)
    hose([v(-0.18, 0.12, 0.9), v(-0.16, 0.13, 0.95), v(-0.138, 0.11, 1.02), v(-0.136, 0.07, 1.075), v(-0.132, 0.02, 1.092)], 0.0036)
    for (const [x, y] of [[-0.225, -0.205], [-0.225, 0.205], [-0.465, -0.205], [-0.465, 0.205]]) add(screw(0.0055, 10), finishes.steel, { at: pose(x, y, 0.427, Math.PI / 2) })
    for (const [y, z] of [[-0.1, 0.72], [0.144, 0.72], [-0.1, 0.886], [0.144, 0.886]]) add(screw(0.0036, 8), finishes.steel, { at: pose(-0.282, y * 0.86, z, 0, 0, Math.PI / 2) })
  }
  return power
}
