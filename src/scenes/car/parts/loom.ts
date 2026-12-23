// Wiring loom: the cables of the four sensors run along the tubes of the frame,
// held by ties, to the electronics box on the main hoop. Most of it shows in the
// x-ray view only. The brake pipes take the same way through the front body.

import * as THREE from 'three'
import { flank } from './body.ts'
import { aim, bend, block, frame, move, nut, Part, plate, pose, rod, tube, turned, v, works, type Placing, type Surface } from './kit.ts'
import { finishes } from './materials.ts'

/** Hole in the side of the front body with a rubber ring. Points to the left. */
const entry = (x: number, z: number) => v(x, flank(x, z), z)

/** Where the cable of each sensor meets the loom. The load cell sits on the right, so its point has a negative y. */
export const MEET = {
  /** Above the top ball joint, on the steering axis, where the cable has to bend the least when the wheel turns. */
  speed: v(0.812, 0.497, 0.3445),
  cell: entry(0.852, 0.497).multiply(v(1, -1, 1)),
  imu: v(0.205, 0.2554, 0.1118),
  travel: v(-0.842, 0.1865, 0.3893)
}
/** Brake hoses end here, on the left at the front and at the back. */
export const BRAKE = { front: entry(0.76, 0.402), rear: v(-0.66, 0.2212, 0.4045) }

/** Tie around a tube and the cable that lies on it, with its small lock. `towards` points from the tube to the cable. */
export function tie(part: Part, at: THREE.Vector3, along: THREE.Vector3, towards: THREE.Vector3, tubeRadius: number, cable: number, placing: Placing = {}) {
  const gap = tubeRadius + cable, points: THREE.Vector2[] = []
  for (let k = 0; k < 14; k++) {
    const a = k / 14 * Math.PI * 2, c = Math.cos(a), far = c * gap + cable > tubeRadius, r = (far ? cable : tubeRadius) + 0.0009
    points.push(new THREE.Vector2(c * r + (far ? gap : 0), Math.sin(a) * r))
  }
  const place = frame(at, along, towards).multiply(new THREE.Matrix4().makeBasis(v(0, 0, 1), v(0, 1, 0), v(-1, 0, 0)))
  part.add(works, plate(new THREE.Shape(points), 0.0036, { crease: 0.9 }), finishes.black, { ...placing, at: place })
  part.add(works, block(0.0042, 0.0052, 0.0056), finishes.black, { ...placing, at: place.clone().multiply(move(gap * 0.5, tubeRadius * 0.5 + cable * 0.5 + 0.0022, 0)) })
}

export function createLoom(part: Part, low: boolean) {
  const n = (high: number, less: number) => low ? less : high, both: Placing = { twice: true }
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing?: Placing) => part.add(works, shape, surface, placing)
  const lay = (points: THREE.Vector3[], radius: number, placing: Placing = {}, corner = 0.035) => add(tube(bend(points, corner, n(5, 2)), radius, n(8, 4)), finishes.cable, placing)
  /** Holds a cable at some of the points where it lies on a tube. Each row: point on the axis of the tube, its direction, side of the cable, radius of the tube. */
  const hold = (rows: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number][], cable: number, placing: Placing = {}) => {
    if (!low) for (const [at, along, towards, radius] of rows) tie(part, at, along, towards, radius, cable, placing)
  }
  /** Shrink sleeve over a place where two cables join. */
  const sleeve = (at: THREE.Vector3, to: THREE.Vector3, radius: number, placing: Placing = {}) => {
    const l = at.distanceTo(to)
    add(turned([[radius * 0.72, 0], [radius, 0.003], [radius, l - 0.003], [radius * 0.72, l]], n(10, 6), { crease: 0.9 }), finishes.rubber, { ...placing, at: aim(at, to) })
  }
  const grommet = (at: THREE.Vector3, side: 1 | -1) => add(turned([[0.0026, -0.003], [0.0082, -0.003], [0.0094, 0.0006], [0.0084, 0.0032], [0.0052, 0.0044], [0.0026, 0.0048]], n(16, 8), { crease: 0.9 }), finishes.rubber, { at: pose(at.x, at.y, at.z, side > 0 ? 0 : Math.PI) })
  const up = v(0, 0, 1), back = v(-1, 0, 0)

  // The lower rails, from the ring at the wishbones to the main hoop, and a cable on top of them.
  const rail = [v(0.95, 0.181, 0.118), v(0.602, 0.2078, 0.1), v(0.3, 0.232, 0.098), v(-0.13, 0.338, 0.098)]
  const on = (k: number, t: number, lift: number, inwards = 0) => rail[k].clone().lerp(rail[k + 1], t).add(v(0, -inwards, lift))
  const thin = 0.0029, thick = 0.0046, lift = 0.0105 + thin

  // Wheel speed, front left: along the front arm of the upper wishbone, through the wall, down the ring and back along the rail.
  const outer = v(0.8, 0.508, 0.3185), inner = v(0.948, 0.236, 0.305), arm = inner.clone().sub(outer).normalize(), over = up.clone().addScaledVector(arm, -arm.z).normalize()
  const onArm = (d: number, high = 0.0085 + thin) => outer.clone().addScaledVector(arm, d).addScaledVector(over, high)
  const wall = entry(0.926, 0.362)
  lay([MEET.speed, onArm(0.05), onArm(0.235), wall.clone().add(v(-0.002, 0.036, -0.008)), wall, wall.clone().add(v(0.004, -0.018, -0.004))], thin, {}, 0.03)
  lay([wall.clone().add(v(0.004, -0.018, -0.004)), v(0.9378, 0.1868, 0.32), v(0.9378, 0.1828, 0.14), on(0, 0.12, lift), on(0, 0.9, lift), v(0.602, 0.1918, 0.1155), on(1, 0.1, lift), on(1, 0.9, lift), on(2, 0.12, lift), on(2, 0.235, 0.0105 + thick)], thin)
  grommet(wall, 1)
  hold([[onArm(0.075, 0), arm, over, 0.0085], [onArm(0.15, 0), arm, over, 0.0085], [onArm(0.222, 0), arm, over, 0.0085]], thin)
  for (const [z, y] of [[0.29, 0.186], [0.19, 0.1831]] as const) hold([[v(0.95, y, z), up, back, 0.009]], thin)
  // A sleeve where the cable leaves the moving upright.
  sleeve(MEET.speed.clone().lerp(onArm(0.05), -0.16), MEET.speed.clone().lerp(onArm(0.05), 0.26), 0.0046)

  // Load cell, front right: from the wall to the upper rail, back to the front hoop and down its leg.
  const gate = MEET.cell, flip = (p: THREE.Vector3) => p.clone().setY(-p.y)
  const upper = [v(0.95, -0.1935, 0.5445), v(0.602, -0.2193, 0.5455)], onUpper = (x: number) => upper[0].clone().lerp(upper[1], (0.95 - x) / 0.348).add(v(0, 0.0065, -0.0097))
  lay([gate, gate.clone().add(v(-0.004, 0.017, 0.002)), onUpper(0.806), onUpper(0.65), v(0.6175, -0.2055, 0.51), v(0.6175, -0.2135, 0.46), v(0.6175, -0.2058, 0.15), flip(on(1, 0.1, 0.0134)), flip(on(1, 0.9, 0.0134)), flip(on(2, 0.12, 0.0134)), flip(on(2, 0.235, 0.0151))], thin)
  grommet(gate, -1)
  const down = v(0, 0.0115, 0.445).normalize(), below = v(0, 0.55, -0.83).normalize()
  for (const x of [0.79, 0.69]) hold([[upper[0].clone().lerp(upper[1], (0.95 - x) / 0.348), v(0.348, 0.0258, 0).normalize(), below, 0.009]], thin)
  for (const z of [0.44, 0.32, 0.2]) hold([[v(0.602, -0.2078 - 0.0115 * (z - 0.1) / 0.4455, z), down, v(1, 0, 0), 0.0125]], thin)

  // From here one thicker loom runs on each side, up the main hoop and into the electronics box.
  const climb = [on(2, 0.94, 0.0151, 0.006), v(-0.1475, 0.3585, 0.15), v(-0.1482, 0.3605, 0.25), v(-0.1482, 0.3605, 0.49), v(-0.1482, 0.328, 0.598), v(-0.1482, 0.2465, 0.7865), v(-0.158, 0.19, 0.822), v(-0.172, 0.13, 0.822)]
  lay([on(2, 0.235, 0.0151), ...climb], thick, both)
  sleeve(on(2, 0.21, 0.0151), on(2, 0.285, 0.0151), 0.0064, both)
  const run = rail[3].clone().sub(rail[2]).normalize()
  for (const t of [0.4, 0.62, 0.84]) hold([[on(2, t, 0), run, up, 0.0105]], thick, both)
  for (const z of [0.2, 0.33]) hold([[v(-0.13, 0.36, z), up, back, 0.0135]], thick, both)
  hold([[v(-0.13, 0.327, 0.6), v(0, -0.41, 0.91).normalize(), back, 0.0135], [v(-0.13, 0.2705, 0.735), v(0, -0.42, 0.907).normalize(), back, 0.0135]], thick, both)

  // Slide potentiometers: along the upper rails of the rear frame to the loom on the hoop.
  const top = [v(-0.955, 0.165, 0.365), v(-0.56, 0.24, 0.4), v(-0.13, 0.35, 0.43)]
  const onTop = (k: number, t: number, high = 0.0105 + 0.0026) => top[k].clone().lerp(top[k + 1], t).add(v(0, 0, high))
  lay([MEET.travel, onTop(0, 0.42), onTop(0, 0.92), onTop(1, 0.08), onTop(1, 0.9), v(-0.158, 0.349, 0.447), v(-0.1525, 0.357, 0.49), v(-0.1525, 0.3515, 0.53)], 0.0026, both)
  for (const [k, t] of [[0, 0.35], [0, 0.72], [1, 0.3], [1, 0.62]] as const) hold([[onTop(k, t, 0), top[k + 1].clone().sub(top[k]).normalize(), up, 0.0105]], 0.0026, both)

  if (low) return
  // Brake pipes: a union in each side wall, a pipe down the slanted tube and one across to the other side.
  const { front, rear } = BRAKE, slant = [v(0.602, 0.2193, 0.5455), v(0.95, 0.181, 0.118)], onSlant = (t: number) => slant[0].clone().lerp(slant[1], t).add(v(-0.0089, 0, -0.0072))
  add([turned([[0, -0.02], [0.0042, -0.02], [0.0042, -0.004], [0.0088, -0.004], [0.0088, 0.0012], [0.005, 0.0012], [0.005, 0.013], [0.0033, 0.015]], 12, { crease: 0.4 }), nut(0.0082, 0.0055).translate(0, 0.0015, 0)], finishes.steel, { ...both, at: move(front.x, front.y, front.z) })
  add(tube(bend([front.clone().add(v(0, -0.018, 0)), front.clone().add(v(0, -0.026, -0.006)), onSlant(0.52), onSlant(0.94), v(0.9385, 0.15, 0.1105), v(0.9385, 0, 0.1105)], 0.02, 4), 0.0021, 6), finishes.steel, both)
  // At the back the hose ends in a union on the upper rail.
  add([turned([[0, -0.004], [0.0066, -0.004], [0.0066, 0.007], [0.0046, 0.009], [0.0046, 0.013], [0.0033, 0.0145]], 10, { crease: 0.4 })], finishes.steel, { ...both, at: aim(rear, rear.clone().add(v(-0.1, 0.8, 0.35))) })
  add(rod(rear.clone().add(v(0.002, 0, 0)), onTop(0, 0.05, 0.0126), 0.0021, 6), finishes.steel, both)
}
