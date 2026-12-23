// Wheels: slick tyres on black six-spoke centre-lock rims, drilled brake discs,
// calipers and uprights. Built around the wheel centre with y pointing outwards,
// then mirrored for the right side.

import * as THREE from 'three'
import { beam, bend, block, hole, make, MIRROR, move, outline, Part, plate, pose, rod, rubber, screw, spread, tube, turned, v, works, type Pair, type Piece } from './kit.ts'
import { dim, finishes } from './materials.ts'

/** Tyre radius, height of the wheel centres above the road, axle positions and half track, in metres. */
export const TYRE = 0.2286, HUB = 0.2225, FRONT = 0.8, REAR = -0.75, TRACK = 0.58
/** Sideways distance from the wheel centre to the steering axis. */
export const SCRUB = 0.072

/** Half of the tyre section from the middle of the tread to the rim: distance from the wheel plane and radius. */
const section: Pair[] = [
  [0, 0.2286], [0.03, 0.2284], [0.055, 0.2278], [0.071, 0.2264], [0.0815, 0.2229], [0.0885, 0.2165], [0.0925, 0.2065], [0.0952, 0.194],
  [0.096, 0.18], [0.0953, 0.1665], [0.0932, 0.154], [0.0905, 0.1443], [0.0885, 0.1385], [0.0862, 0.1345], [0.0825, 0.132]
]

/** Slick tyre. The uv holds the distance from the middle of the tread along the rubber and the turn around the wheel. */
function tyre(low: boolean) {
  const curve = new THREE.CatmullRomCurve3(section.map(([y, r]) => v(y, r, 0)), false, 'centripetal')
  const count = low ? 8 : 15, around = low ? 28 : 60
  // Denser where the shoulder turns.
  const half = spread(0, 1, count).map(t => curve.getPoint(t))
  const lengths = [0]
  for (let i = 1; i < count; i++) lengths.push(lengths[i - 1] + half[i].distanceTo(half[i - 1]))
  const profile = [...half.slice(1).reverse().map((p, i) => [-p.x, p.y, -lengths[count - 1 - i]]), ...half.map((p, i) => [p.x, p.y, lengths[i]])]
  const m = profile.length, positions: number[] = [], normals: number[] = [], uvs: number[] = [], index: number[] = []
  for (let i = 0; i <= around; i++) {
    const a = i / around * Math.PI * 2, s = Math.sin(a), c = Math.cos(a)
    for (let j = 0; j < m; j++) {
      const [y, r, u] = profile[j], p = profile[Math.max(0, j - 1)], q = profile[Math.min(m - 1, j + 1)]
      const dy = q[0] - p[0], dr = q[1] - p[1], l = Math.hypot(dy, dr)
      positions.push(r * s, y, r * c); normals.push(dy / l * s, -dr / l, dy / l * c); uvs.push(u, i / around)
      if (i < around && j < m - 1) { const k = i * m + j; index.push(k, k + m, k + m + 1, k, k + m + 1, k + 1) }
    }
  }
  return make(positions, index, normals, uvs)
}

const at = (angle: number, radius: number, y: number) => v(Math.sin(angle) * radius, y, Math.cos(angle) * radius)

/** Back of the barrel under the tyre. It only shows in the x-ray view, so it belongs to the rubber and turns to glass with it. */
function seat(low: boolean) {
  const shape = turned([[0.1335, -0.083], [0.1255, -0.079], [0.1235, -0.071], [0.1215, -0.055], [0.1195, -0.045], [0.1195, 0.052], [0.1215, 0.058], [0.1235, 0.071], [0.1255, 0.079], [0.1335, 0.083]], low ? 14 : 36, { crease: 0.9 })
  return shape.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(shape.getAttribute('position').count * 2).fill(0.3), 2))
}

/** Everything that turns with the wheel except the tyre. */
function rim(low: boolean) {
  const part = new Part('rim'), n = (high: number, less: number) => low ? less : high
  const add = (shape: Parameters<Part['add']>[1], surface: Parameters<Part['add']>[2]) => part.add(works, shape, surface)
  const black = { ...finishes.tube, r: 0.32 }, deep = dim(black, 0.45)
  // Barrel seen from outside, then from inside, with the ridges that stiffen it. The second
  // piece starts just behind the first, so that no light shows through the joint.
  const outer: Pair[] = [[0.1335, 0.083], [0.1343, 0.0885], [0.1325, 0.0915], [0.129, 0.0915], [0.1262, 0.0885], [0.1248, 0.082], [0.1236, 0.0755], [0.1196, 0.0735], [0.1188, 0.0715], [0.1188, 0.062], [0.1176, 0.0595], [0.1176, 0.05], [0.116, 0.047], [0.116, 0.02]]
  const inner: Pair[] = [[0.1168, 0.0198], [0.1135, 0.015], [0.1135, -0.03], [0.1185, -0.04], [0.1195, -0.075], [0.1248, -0.082], [0.1262, -0.0885], [0.129, -0.0915], [0.1325, -0.0915], [0.1343, -0.0885], [0.1335, -0.083]]
  add(turned(low ? outer.filter((_, i) => i !== 1 && i !== 8 && i !== 10) : outer, n(54, 24), { crease: 0.9 }), black)
  add(turned(inner, n(36, 18), { crease: 0.9 }), deep)

  // Six split spokes: two ribs that part on the way out, with a thin web between them.
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2 + 0.26
    for (const s of [1, -1]) {
      const root = at(a + s * 0.2, 0.033, 0.046), knee = at(a + s * 0.135, 0.075, 0.047), foot = at(a + s * 0.142, 0.1172, 0.043)
      // Each rib widens at its end, where it runs into the barrel.
      if (low) add(beam([root, knee, foot], [0, 1, 0], [[0.0095, 0.023], [0.0082, 0.02], [0.0095, 0.026]]), black)
      else add(beam([root, knee, at(a + s * 0.139, 0.1075, 0.0438), at(a + s * 0.141, 0.1135, 0.0434), at(a + s * 0.142, 0.1178, 0.043)], [0, 1, 0], [[0.0095, 0.023], [0.0082, 0.02], [0.0088, 0.0245], [0.0118, 0.0275], [0.0195, 0.033]], 0.0022), black)
    }
    add(beam([at(a, 0.035, 0.035), at(a, 0.1172, 0.033)], [0, 1, 0], [[0.013, 0.006], [0.031, 0.006]], 0), deep)
  }
  // Centre: hub shell, drive pins and the single nut that holds the wheel.
  add(turned([[0.0395, 0.018], [0.0395, 0.05], [0.0375, 0.0535], [0.031, 0.0535], [0.029, 0.051], [0.0275, 0.051]], n(36, 16), { crease: 0.5 }), black)
  add(turned([[0.0275, 0.049], [0.0275, 0.0645], [0.0262, 0.0662], [0.0205, 0.0662], [0.0188, 0.0645], [0.0178, 0.05], [0.0178, 0.03]], n(32, 14), { crease: 0.4 }), finishes.anodised)
  add(turned([[0.0178, 0.03], [0, 0.03]], n(18, 8)), finishes.void)
  if (!low) {
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2 - 0.26
      add(turned([[0.0036, 0.05], [0.0036, 0.0555], [0.0028, 0.0564], [0, 0.0564]], 8, { crease: 0.4 }).translate(Math.sin(a) * 0.0345, 0, Math.cos(a) * 0.0345), finishes.steel)
      add(block(0.0075, 0.005, 0.0042).applyMatrix4(new THREE.Matrix4().makeRotationY(a + 0.26)).translate(Math.sin(a + 0.26) * 0.0245, 0.0662, Math.cos(a + 0.26) * 0.0245), finishes.void)
    }
    // Valve on the barrel, and stick-on weights that balance the wheel, on the other side of the valve.
    add(rod(at(1.1, 0.1175, 0.066), at(1.1, 0.107, 0.0725), 0.0027, 8), finishes.black)
    add(rod(at(1.1, 0.1075, 0.0722), at(1.1, 0.104, 0.0744), 0.0036, 8), finishes.anodised)
    for (const a of spread(4.1, 4.3, 3)) add(block(0.0112, 0.017, 0.0036, 0.0008).applyMatrix4(new THREE.Matrix4().makeRotationY(a).multiply(move(0, 0.0675, 0.1164))), dim(finishes.cast, 0.6, 0.3))
  }

  // Axle, disc carrier and brake disc.
  add(turned([[0.0225, -0.07], [0.0225, -0.052], [0.0385, -0.05], [0.0385, -0.044], [0.0255, -0.042], [0.0255, 0.012], [0.0385, 0.018]], n(24, 12), { crease: 0.5 }), finishes.cast)
  const holes: THREE.Path[] = []
  if (!low) for (let k = 0; k < 30; k++) { const a = k / 30 * Math.PI * 2, r = [0.0685, 0.0755, 0.0825][k % 3]; holes.push(hole(Math.sin(a) * r, Math.cos(a) * r, 0.0033)) }
  const disc = new THREE.Shape().absarc(0, 0, 0.0905, 0, Math.PI * 2, false)
  const eye = new THREE.Path().absarc(0, 0, 0.0615, 0, Math.PI * 2, true)
  add(plate(disc, 0.0046, { curve: n(20, 12), holes: [eye, ...holes] }).applyMatrix4(pose(0, -0.034, 0, Math.PI / 2, 0, 0)), finishes.disc)
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2
    add(beam([at(a, 0.034, -0.045), at(a, 0.065, -0.036)], [0, 1, 0], [[0.02, 0.006], [0.0125, 0.005]], low ? 0 : 0.001), finishes.dull)
    if (!low) add(turned([[0.0062, -0.0372], [0.0062, -0.0305], [0.0052, -0.0298], [0, -0.0298]], 10, { crease: 0.4 }).translate(Math.sin(a) * 0.0655, 0, Math.cos(a) * 0.0655), finishes.steel)
  }
  return part.build()
}

/** Upright, caliper and joints. They steer but do not spin. The origin is the wheel centre. */
function carrier(part: Part, low: boolean, matrix: THREE.Matrix4, front: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const add = (shape: Parameters<Part['add']>[1], surface: Parameters<Part['add']>[2], local?: THREE.Matrix4) => part.add(works, shape, surface, { at: local ? matrix.clone().multiply(local) : matrix })
  // Machined plate with lightening pockets, standing in the xz plane.
  const shape = outline([[-0.017, 0.075, 0.004], [0.017, 0.075, 0.004], [0.023, 0.05, 0.02], [0.04, 0.02, 0.012], [0.04, -0.02, 0.012], [0.024, -0.055, 0.02], [0.018, -0.104, 0.006], [-0.018, -0.104, 0.006], [-0.024, -0.055, 0.02], [-0.043, -0.022, 0.012], [-0.043, 0.022, 0.012], [-0.023, 0.05, 0.02]])
  const holes = [hole(0, 0, 0.0305), outline([[-0.0085, 0.0665, 0.004], [-0.011, 0.046, 0.005], [0.011, 0.046, 0.005], [0.0085, 0.0665, 0.004]]), outline([[0.0095, -0.086, 0.004], [0.013, -0.052, 0.005], [-0.013, -0.052, 0.005], [-0.0095, -0.086, 0.004]])]
  add(plate(shape, 0.026, { edge: 0.0014, curve: n(6, 3), holes: low ? holes.slice(0, 1) : holes }), finishes.aluminium, pose(0, -0.067, 0, Math.PI / 2, 0, 0))
  add(turned([[0.0345, -0.0855], [0.0345, -0.05], [0.031, -0.05], [0.0265, -0.052], [0.0265, -0.083], [0.031, -0.0855]], n(28, 14), { closed: true, crease: 0.5 }), finishes.dull)
  // The upper joint sits on its own bracket. Thin shims under the bracket set the camber of the wheel.
  const flange = outline([[-0.0175, 0.05, 0.003], [0.0175, 0.05, 0.003], [0.0175, 0.1145, 0.006], [-0.0175, 0.1145, 0.006]])
  add(plate(flange, 0.0065, { edge: low ? 0 : 0.0009, curve: n(5, 2) }), finishes.aluminium, pose(0, -0.0565, 0, Math.PI / 2))
  if (!low) {
    for (const [i, y] of [-0.0607, -0.0619, -0.0631].entries()) add(block(0.0325, 0.0008, 0.0365 - i * 0.0008).translate(0, y, 0.0961), i === 1 ? finishes.steel : finishes.dull)
    for (const x of [-0.0118, 0.0118]) for (const z of [0.084, 0.108]) add(screw(0.0036, 8), finishes.steel, pose(x, -0.0676, z, Math.PI))
  }
  add(block(0.034, 0.0042, 0.038, low ? 0 : 0.0009).translate(0, -0.0656, 0.096), finishes.aluminium)
  // Fork and ball joint at both ends.
  for (const s of [1, -1]) {
    const z = s * 0.096
    add([block(0.03, 0.026, 0.004, 0.0008).translate(0, -SCRUB, z + 0.0115), block(0.03, 0.026, 0.004, 0.0008).translate(0, -SCRUB, z - 0.0115)], finishes.aluminium)
    add(rod(v(0, -SCRUB, z - 0.017), v(0, -SCRUB, z + 0.017), 0.0042, n(8, 6)), finishes.steel)
    if (!low) add(new THREE.SphereGeometry(0.0088, 12, 8).translate(0, -SCRUB, z), finishes.steel)
  }
  // Caliper over the disc, ahead of the axle on the front wheels and behind it at the back.
  const side = front ? 0.72 : -0.9
  const grip = new THREE.Matrix4().makeRotationY(side)
  const half = outline([[-0.036, 0.055, 0.008], [0.036, 0.055, 0.008], [0.03, 0.0985, 0.01], [-0.03, 0.0985, 0.01]])
  for (const [y, w] of [[-0.0465, 0.017], [-0.0195, 0.017]] as const) add(plate(half.clone(), w, { edge: 0.0016, curve: n(5, 2) }), finishes.anodised, grip.clone().multiply(pose(0, y, 0, Math.PI / 2)))
  add(block(0.05, 0.028, 0.0095, 0.002).translate(0, -0.033, 0.0965), finishes.anodised, grip)
  // Ear of the upright that carries the caliper, with its two bolts.
  const ear = outline([[-0.02, 0.018, 0.004], [0.02, 0.018, 0.004], [0.0345, 0.06, 0.012], [0.031, 0.0775, 0.007], [-0.031, 0.0775, 0.007], [-0.0345, 0.06, 0.012]])
  add(plate(ear, 0.0085, { edge: low ? 0 : 0.0011, curve: n(5, 2), holes: low ? [] : [outline([[-0.0125, 0.0385, 0.004], [0.0125, 0.0385, 0.004], [0.0165, 0.058, 0.005], [-0.0165, 0.058, 0.005]])] }), finishes.aluminium, grip.clone().multiply(pose(0, -0.0592, 0, Math.PI / 2)))
  if (!low) {
    for (const x of [-0.0235, 0.0235]) add(screw(0.0052, 10), finishes.steel, grip.clone().multiply(pose(x, -0.0634, 0.0685, Math.PI)))
    for (const x of [-0.021, 0.021]) add(screw(0.0042, 8).applyMatrix4(pose(x, -0.011, 0.088)), finishes.steel, grip)
    // Bleed nipples on both halves, and the pipe that joins the halves over the disc.
    for (const y of [-0.0465, -0.0195]) add(turned([[0.0036, 0], [0.0036, 0.0036], [0.0021, 0.0046], [0.0021, 0.0085], [0.0027, 0.0094], [0.0027, 0.0116], [0, 0.0124]], 8, { crease: 0.4 }), finishes.steel, grip.clone().multiply(pose(0.024, y, 0.0972, Math.PI / 2, 0, -0.35)))
    add(tube(bend([v(-0.0335, -0.0465, 0.079), v(-0.0415, -0.0465, 0.082), v(-0.0415, -0.0465, 0.1005), v(-0.0415, -0.0195, 0.1005), v(-0.0415, -0.0195, 0.082), v(-0.0335, -0.0195, 0.079)], 0.006, 3), 0.0017, 6), finishes.steel, grip)
    // Brake hose: from the caliper around the upright towards the body.
    const from = v(0.02, -0.052, 0.09).applyMatrix4(grip)
    add(tube(bend([from, from.clone().add(v(0.004, -0.02, 0.012)), v(0.02, -0.1, 0.115), v(0.03, -0.16, 0.125)], 0.02, 5), 0.0032, 8), finishes.cable)
  }
}

export interface Wheel { /** Turns around z. Its origin lies on the steering axis at hub height. */ steer: THREE.Object3D; /** Turns around y. Its origin is the wheel centre. */ spin: THREE.Object3D }
export type Corner = 'fl' | 'fr' | 'rl' | 'rr'

/** Finished geometry of one wheel, and where its two axes lie. */
interface CornerPieces { steer: Piece; spin: Piece; /** Origin of `steer` in the car. */ at: THREE.Vector3; /** Sideways step from there to the wheel centre. */ out: number }

/** `extra` adds the arm of the steering and the parts of a sensor before a corner is finished. */
/** Stops after each wheel, so that the work can be spread over several frames. */
export function* createWheels(low: boolean, extra: (corner: Corner, spin: Part, steer: Part) => void) {
  // One rim and one tyre serve both axles. The right side gets mirrored copies.
  const hub = rim(low).cloths.works!, tread = [tyre(low), seat(low)]
  const corners = {} as Record<Corner, CornerPieces>
  yield
  for (const corner of ['fl', 'fr', 'rl', 'rr'] as const) {
    const left = corner[1] === 'l', front = corner[0] === 'f', s = left ? 1 : -1, at = left ? undefined : MIRROR
    const steer = new Part(`${corner} upright`), spin = new Part(`${corner} wheel`)
    spin.add(works, hub, null, { at }).add(rubber, tread, null, { at })
    carrier(steer, low, left ? move(0, SCRUB, 0) : MIRROR.clone().multiply(move(0, SCRUB, 0)), front)
    extra(corner, spin, steer)
    corners[corner] = { steer: steer.build(), spin: spin.build(), at: v(front ? FRONT : REAR, s * (TRACK - SCRUB), HUB), out: s * SCRUB }
    yield
  }
  return corners
}
