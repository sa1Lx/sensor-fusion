// Suspension: double wishbones from round tube, pushrods, and rockers with
// coil dampers that stay in view on the slopes of the front body. The geometry
// is conceptual. It follows the layout of a real car but not its numbers.

import * as THREE from 'three'
import { deck } from './body.ts'
import { RACK } from './controls.ts'
import { aim, beam, block, curve, frame, hole, nut, outline, Part, plate, pose, rod, screw, table, tube, turned, upright, v, vec, works, type Pair, type Placing, type Surface, type Triple } from './kit.ts'
import { BRAKE } from './loom.ts'
import { finishes } from './materials.ts'
import { DRIVE } from './power.ts'
import { FRONT, HUB, REAR, SCRUB, TRACK } from './wheels.ts'

/** Ball joints of the uprights lie on the steering axis. */
const KING = TRACK - SCRUB, UPPER = HUB + 0.096, LOWER = HUB - 0.096
/** Outer eye of the left tie rod, measured from the steering axis, and the length of the rod. */
const ARM = v(0.083, -0.012, 0.006), REACH = v(FRONT, KING, HUB).add(ARM).distanceTo(RACK)

/** Two eyes and what lies between them. */
interface Link { from: THREE.Vector3; to: THREE.Vector3 }
/** Pushrod at the front right, which carries the load cell, and the damper at the rear left. */
const PUSHROD: Link = { from: v(FRONT + 0.003, 0.466, 0.337), to: v(0.807, 0.2096, 0.613) }

/** Local axes on the slope beside the deck at the station x: x stays x, y runs down the slope, z stands on it. */
function slope(x: number, down: number, height: number) {
  const top = table([[0.55, 0.115], [1.175, 0.085]], x), low = table([[0.55, 0.238], [0.87, 0.212], [1.175, 0.186]], x), z = deck(x)
  const run = v(0, low - top, table([[0.55, 0.553], [1.175, 0.547]], x) - z).normalize(), out = v(1, 0, 0).cross(run)
  return frame(v(x, top, z).addScaledVector(run, down).addScaledVector(out, height), v(1, 0, 0), out)
}

/** Coil spring around a damper, with ground flat ends. */
function coil(from: THREE.Vector3, to: THREE.Vector3, radius: number, wire: number, turns: number, low: boolean) {
  const matrix = aim(from, to), length = from.distanceTo(to), count = Math.round(turns * (low ? 8 : 15))
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count, a = t * turns * Math.PI * 2
    // The first and last turn lie flat on their seats.
    const s = turns * t, end = 0.75, rise = (Math.max(0, Math.min(s, turns - end) - end) / (turns - 2 * end))
    return v(Math.cos(a) * radius, wire + rise * (length - 2 * wire), Math.sin(a) * radius).applyMatrix4(matrix)
  })
  return tube(points, wire, low ? 4 : 6)
}

export function createSuspension(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('suspension'), both: Placing = { twice: true }
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing: Placing = both) => part.add(works, shape, surface, placing)

  /** Rod end: a ball in a ring on a threaded shank, as at the end of every link. */
  const eye = (at: THREE.Vector3, towards: THREE.Vector3, axis: Triple = [0, 0, 1], size = 1, placing: Placing = both) => {
    const along = towards.clone().sub(at).normalize(), spin = vec(axis)
    add(rod(at.clone().addScaledVector(along, 0.008 * size), at.clone().addScaledVector(along, 0.03 * size), 0.0036 * size, n(8, 5)), finishes.steel, placing)
    if (low) { add(rod(at.clone().addScaledVector(spin, -0.0045 * size), at.clone().addScaledVector(spin, 0.0045 * size), 0.0092 * size, 6), finishes.steel, placing); return }
    add(turned([[0.0062, -0.0036], [0.0096, -0.0034], [0.0096, 0.0034], [0.0062, 0.0036]].map(([r, h]): Pair => [r * size, h * size]), 11, { closed: true, crease: 0.5 }), finishes.steel, { ...placing, at: aim(at, at.clone().add(spin)) })
    add(turned([[0.0042, -0.0058], [0.0067, 0], [0.0042, 0.0058]].map(([r, h]): Pair => [r * size, h * size]), 9, { crease: 1.2 }), finishes.aluminium, { ...placing, at: aim(at, at.clone().add(spin)) })
    add(turned([[0.0036, 0.021], [0.0058, 0.021], [0.0058, 0.0265], [0.0036, 0.0265]].map(([r, h]): Pair => [r * size, h * size]), 6, { crease: 0.1 }), finishes.steel, { ...placing, at: aim(at, towards) })
  }
  /** Fork that holds a rod end on the body or the frame. `axis` is the direction of its bolt. */
  const fork = (at: THREE.Vector3, axis: Triple, out: Triple, placing: Placing = both) => {
    const bolt = vec(axis).normalize(), base = frame(at, vec(out), bolt)
    if (low) { add(block(0.038, 0.026, 0.0186), finishes.aluminium, { ...placing, at: base.multiply(pose(-0.009, 0, 0)) }); return }
    for (const s of [1, -1]) add(plate(outline([[-0.026, -0.013, 0.003], [-0.004, -0.013, 0.004], [0.0105, -0.006, 0.006], [0.0105, 0.006, 0.006], [-0.004, 0.013, 0.004], [-0.026, 0.013, 0.003]]), 0.003, { curve: 3 }), finishes.aluminium, { ...placing, at: base.clone().multiply(pose(0, 0, s * 0.0078)) })
    add(block(0.004, 0.03, 0.03), finishes.aluminium, { ...placing, at: base.clone().multiply(pose(-0.026, 0, 0)) })
    add(rod(at.clone().addScaledVector(bolt, -0.0135), at.clone().addScaledVector(bolt, 0.0135), 0.0032, 8), finishes.steel, placing)
  }
  /** Tube with tapered ends between two rod ends. */
  const link = (a: THREE.Vector3, b: THREE.Vector3, radius: number, surface: Surface = finishes.tube, placing: Placing = both, start = 0.024, stop = 0.024) => {
    const along = b.clone().sub(a).normalize(), length = a.distanceTo(b)
    const points: Pair[] = [[0, start], [radius * 0.62, start], [radius, start + 0.012], [radius, length - stop - 0.012], [radius * 0.62, length - stop], [0, length - stop]]
    add(turned(points, n(12, 6), { crease: 0.5 }), surface, { ...placing, at: aim(a, a.clone().add(along)) })
  }
  const wishbone = (outer: THREE.Vector3, front: THREE.Vector3, back: THREE.Vector3, radius = 0.0085) => {
    for (const inner of [front, back]) {
      link(outer, inner, radius, finishes.tube, both, 0.014)
      eye(inner, outer)
      fork(inner, [0, 0, 1], [outer.x - inner.x > 0 ? 0.25 : -0.25, 1, 0])
    }
    // Welded nose with the ball joint, and a gusset between the two arms.
    add(turned([[0.0062, -0.0075], [0.0125, -0.0075], [0.0135, -0.006], [0.0135, 0.006], [0.0125, 0.0075], [0.0062, 0.0075]], n(16, 8), { closed: true, crease: 0.4 }), finishes.tube, { ...both, at: pose(outer.x, outer.y, outer.z, Math.PI / 2) })
    if (!low) {
      const a = outer.clone().lerp(front, 0.2), b = outer.clone().lerp(back, 0.2)
      add(rod(a, b, 0.005, 8), finishes.tube)
    }
  }

  // Front wishbones.
  const upper = v(FRONT, KING, UPPER), lower = v(FRONT, KING, LOWER)
  wishbone(upper, v(0.948, 0.236, 0.305), v(0.652, 0.252, 0.31))
  wishbone(lower, v(0.95, 0.228, 0.124), v(0.64, 0.25, 0.12), 0.0092)

  // Front rockers: two plates on a post, parallel to the slope of the body.
  const pivot = slope(0.862, 0.044, 0.046)
  const shape = (s: 1 | -1) => outline([[-0.066, 0.049 * s, 0.01], [-0.046, 0.062 * s, 0.011], [0.004, 0.0135 * s, 0.02], [0.05, 0.0035 * s, 0.01], [0.055, -0.016 * s, 0.01], [0.006, -0.0145 * s, 0.02], [-0.045, -0.046 * s, 0.01], [-0.063, -0.034 * s, 0.01], [-0.03, 0.004 * s, 0.03]])
  const rocker = (at: THREE.Matrix4, s: 1 | -1) => {
    for (const h of [-0.0105, 0.0105]) add(plate(shape(s), 0.0042, { edge: low ? 0 : 0.0007, curve: n(5, 2), holes: low ? [] : [hole(-0.026, -0.018 * s, 0.0062, 10), hole(-0.028, 0.03 * s, 0.0058, 10)] }), finishes.aluminium, { ...both, at: at.clone().multiply(pose(0, 0, h)) })
    for (const [x, y, r] of [[0, 0, 0.0105], [-0.055, 0.05 * s, 0.0062], [0.043, -0.0065 * s, 0.0062], [-0.052, -0.037 * s, 0.0055]]) {
      add(turned([[0, -0.0165], [r, -0.0165], [r, -0.0125], [r * 0.72, -0.0125], [r * 0.72, 0.0125], [r, 0.0125], [r, 0.0165], [0, 0.0165]], n(r > 0.01 ? 14 : 9, 7), { crease: 0.4 }), r > 0.01 ? finishes.anodised : finishes.steel, { ...both, at: at.clone().multiply(pose(x, y, 0, Math.PI / 2)) })
    }
  }
  rocker(pivot, 1)
  const on = (matrix: THREE.Matrix4, x: number, y: number, z = 0) => v(x, y, z).applyMatrix4(matrix)
  // Post and bent foot, bolted to the slope.
  add(rod(on(pivot, 0, 0, -0.047), on(pivot, 0, 0, -0.012), 0.0085, n(14, 7)), finishes.aluminium)
  add(plate(outline([[-0.03, -0.028, 0.008], [0.046, -0.028, 0.008], [0.06, 0.06, 0.016], [0.022, 0.06, 0.016]]), 0.0045, { edge: low ? 0 : 0.0008, curve: n(5, 2) }), finishes.aluminium, { ...both, at: pivot.clone().multiply(pose(0, 0, -0.0435)) })
  add(beam([on(pivot, 0.034, 0.034, -0.042), on(pivot, 0.012, 0.008, -0.013)], [1, 0, 0], [[0.036, 0.0042], [0.022, 0.0042]], low ? 0 : 0.0008), finishes.aluminium)
  if (!low) for (const [x, y] of [[-0.018, -0.018], [0.034, -0.018], [0.032, 0.05], [0.049, 0.05]]) add(screw(0.0044, 8), finishes.steel, { ...both, at: pivot.clone().multiply(pose(x, y, -0.0412, Math.PI / 2)) })

  /** Damper: coil on the rocker side, a machined head on the other side and a small reservoir along it. */
  const damper = (from: THREE.Vector3, to: THREE.Vector3, tankSide: THREE.Vector3) => {
    const matrix = aim(from, to), length = from.distanceTo(to), at = { ...both, at: matrix }
    const along = to.clone().sub(from).normalize(), point = (d: number) => from.clone().addScaledVector(along, d)
    const seat = 0.03, end = length * 0.66
    add(turned([[0, 0.006], [0.0075, 0.006], [0.0075, seat - 0.004], [0.0225, seat - 0.004], [0.0235, seat - 0.002], [0.0235, seat], [0.005, seat], [0.005, end], [0, end]], n(20, 9), { crease: 0.4 }), finishes.aluminium, at)
    add(turned([[0.0055, seat + 0.012], [0.0125, seat + 0.012], [0.0125, end + 0.002]], n(18, 8), { crease: 0.4 }), finishes.anodised, at)
    add(turned([[0.0125, end], [0.0235, end], [0.0245, end + 0.0015], [0.0245, end + 0.005], [0.0185, end + 0.0065], [0.0185, length - 0.03], [0.0165, length - 0.026], [0.009, length - 0.024], [0.009, length - 0.006], [0, length - 0.006]], n(20, 9), { crease: 0.4 }), finishes.aluminium, at)
    add(coil(point(seat), point(end), 0.0178, 0.0031, n(6.5, 5), low), finishes.spring)
    // Reservoir beside the coil, joined to the head.
    const a = point(length * 0.36).add(tankSide), b = point(length * 0.72).add(tankSide)
    add(turned([[0, 0], [0.0088, 0], [0.0108, 0.002], [0.0108, a.distanceTo(b) - 0.004], [0.0092, a.distanceTo(b)], [0, a.distanceTo(b)]], n(16, 8), { crease: 0.4 }), finishes.gold, { ...both, at: aim(a, b) })
    add(rod(point(length * 0.72).addScaledVector(tankSide, 0.4), b.clone().addScaledVector(along, -0.01), 0.0075, n(10, 6)), finishes.aluminium)
    eye(from, point(0.05), [0, 0.66, 0.75], 1.05); eye(to, point(length - 0.05), [0, 0.66, 0.75], 1.05)
  }
  const nearEye = on(pivot, 0.043, -0.0065), stand = slope(1.093, 0.034, 0.046), farEye = on(stand, 0, 0)
  damper(nearEye, farEye, v(0, 0.026, -0.0225))
  // Bracket for the front eye: two cheeks on a foot.
  for (const s of [-0.0095, 0.0095]) add(plate(outline([[-0.012, -0.012, 0.01], [0.013, -0.013, 0.01], [0.04, 0.046, 0.012], [0.004, 0.046, 0.012]]), 0.0036, { edge: low ? 0 : 0.0006, curve: n(5, 2) }), finishes.aluminium, { ...both, at: stand.clone().multiply(pose(0, 0, s)) })
  add(beam([on(stand, 0.022, 0.044, 0.012), on(stand, 0.016, 0.05, -0.04)], [1, 0, 0], [[0.005, 0.036]], low ? 0 : 0.0008), finishes.aluminium)
  add(plate(outline([[-0.024, -0.006, 0.008], [0.042, -0.006, 0.008], [0.048, 0.062, 0.014], [0.004, 0.062, 0.014]]), 0.0045, { edge: low ? 0 : 0.0008, curve: n(5, 2) }), finishes.aluminium, { ...both, at: stand.clone().multiply(pose(0, 0, -0.0435)) })
  add(rod(on(stand, 0, 0, -0.016), on(stand, 0, 0, 0.016), 0.004, n(10, 6)), finishes.steel)
  if (!low) for (const [x, y] of [[0.016, 0.006], [0.032, 0.006], [0.018, 0.052], [0.035, 0.052]]) add(screw(0.0044, 8), finishes.steel, { ...both, at: stand.clone().multiply(pose(x, y, -0.0412, Math.PI / 2)) })

  // Anti-roll bar behind the rockers. The links can move to another hole in the blades to make it softer or stiffer.
  const bar = v(0.708, 0, deck(0.71) + 0.013), arm = outline([[-0.017, -0.012, 0.004], [0.017, -0.012, 0.004], [0.0115, 0.072, 0.009], [-0.0115, 0.072, 0.009]])
  const steps = [0.022, 0.041, 0.06].map(z => hole(0, z, 0.0042, n(12, 6)))
  for (const y of [0.112, 0.084]) add(plate(arm.clone(), 0.0072, { edge: low ? 0 : 0.0011, curve: n(5, 2), holes: low ? [] : steps }).applyMatrix4(upright(0)), finishes.aluminium, { ...both, at: pose(bar.x, y, bar.z, 0, y > 0.1 ? 0 : -0.16, 0) })
  add(rod(v(bar.x, -0.134, bar.z), v(bar.x, 0.134, bar.z), 0.0075, n(12, 6)), finishes.steel, {})
  add(block(0.034, 0.013, 0.027, 0.002), finishes.anodised, { ...both, at: pose(bar.x, 0.0985, bar.z - 0.001) })
  const high = v(bar.x - 0.0095, 0, bar.z + 0.0592)
  add(rod(high.clone().setY(-0.092), high.clone().setY(0.092), 0.0032, n(8, 5)), finishes.steel, {})
  const near = on(pivot, -0.052, -0.037, 0.018), far = v(bar.x, 0.1215, bar.z + 0.06)
  link(near, far, 0.0034, finishes.steel, both, 0.008, 0.008)
  if (!low) for (const [p, q] of [[near, far], [far, near]]) eye(p, q, p === far ? [0, 1, 0] : [0, 0.66, 0.75], 0.72)

  /** Six-sided adjuster between two lock nuts. Turning it changes the length of the rod, and with it the ride height. */
  const adjuster = (from: THREE.Vector3, to: THREE.Vector3, share: number, placing: Placing) => {
    const at = { ...placing, at: aim(from.clone().lerp(to, share), to) }
    add(turned([[0.0076, 0], [0.0108, 0.0012], [0.0108, 0.0228], [0.0076, 0.024]], 6, { crease: 0.1 }), finishes.anodised, at)
    if (!low) add([nut(0.0104, 0.0045).translate(0, -0.0052, 0), nut(0.0104, 0.0045).translate(0, 0.0247, 0)], finishes.steel, at)
  }

  // Pushrods. The one on the right is cut in half for the load cell, which another file adds.
  eye(PUSHROD.from, PUSHROD.to, [1, 0, 0]); eye(PUSHROD.to, PUSHROD.from, [0, 0.66, 0.75])
  fork(PUSHROD.from, [1, 0, 0], [0, -0.68, 0.73])
  link(PUSHROD.from, PUSHROD.to, 0.0078, finishes.tube, {}); adjuster(PUSHROD.from, PUSHROD.to, 0.2, both)
  const right = { from: PUSHROD.from.clone().setY(-PUSHROD.from.y), to: PUSHROD.to.clone().setY(-PUSHROD.to.y) }, middle = right.from.clone().lerp(right.to, 0.5)
  const span = right.to.clone().sub(right.from).normalize().multiplyScalar(0.034)
  link(right.from, middle.clone().sub(span), 0.0078, finishes.tube, {}, 0.024, 0); link(right.to, middle.clone().add(span), 0.0078, finishes.tube, {}, 0.024, 0)

  // Rear wishbones, toe links and drive shafts.
  const rearUpper = v(REAR, KING, UPPER), rearLower = v(REAR, KING, LOWER)
  wishbone(rearUpper, v(-0.585, 0.262, 0.308), v(-0.925, 0.196, 0.3))
  wishbone(rearLower, v(-0.585, 0.262, 0.112), v(-0.925, 0.19, 0.122), 0.0092)
  const toe = v(REAR - 0.086, KING - 0.012, HUB + 0.004), anchor = v(-0.948, 0.19, 0.226)
  link(toe, anchor, 0.0065); eye(toe, anchor); eye(anchor, toe); fork(anchor, [0, 0, 1], [0.2, 1, 0])
  add(beam([v(REAR - 0.03, KING, HUB), toe.clone().add(v(0.004, 0.002, -0.009))], [0, 0, 1], [[0.022, 0.012], [0.015, 0.007]], low ? 0 : 0.0012), finishes.aluminium)
  const inner = v(DRIVE.x, 0.124, DRIVE.z), outerEnd = v(REAR, TRACK - 0.098, HUB)
  add(rod(inner, outerEnd, 0.0105, n(14, 7)), finishes.steel)
  const boot = (at: THREE.Vector3, to: THREE.Vector3) => {
    const rings: Pair[] = [[0.0385, 0], [0.0385, 0.014]]
    for (let k = 0; k < n(5, 3); k++) { const t = k / n(5, 3), r = 0.036 - 0.021 * t; rings.push([r, 0.016 + 0.052 * t], [r - 0.0045, 0.016 + 0.052 * (t + 0.5 / n(5, 3))]) }
    rings.push([0.0128, 0.07], [0.0128, 0.08], [0.0105, 0.081])
    add(turned(rings, n(18, 10), { crease: 0.9 }), finishes.rubber, { ...both, at: aim(at, to) })
  }
  boot(inner, outerEnd); boot(outerEnd, inner)

  // Rear rockers and dampers on top of the frame.
  const tilt = v(0, 0.68, 0.733), rear = frame(v(-0.742, 0.212, 0.522), v(-1, 0, 0), tilt)
  rocker(rear, -1)
  add(rod(on(rear, 0, 0, -0.012), v(-0.742, 0.188, 0.458), 0.0085, n(12, 6)), finishes.aluminium)
  add(beam([v(-0.7, 0.188, 0.448), v(-0.785, 0.176, 0.446)], [0, 0, 1], [[0.03, 0.012]], low ? 0 : 0.0015), finishes.aluminium)
  const rearPush = on(rear, -0.055, -0.05), foot = v(REAR + 0.003, 0.462, 0.342)
  link(foot, rearPush, 0.0078); adjuster(foot, rearPush, 0.2, both); eye(foot, rearPush, [1, 0, 0]); eye(rearPush, foot, [0, 0.68, 0.733]); fork(foot, [1, 0, 0], [0, -0.68, 0.73])
  const rearNear = on(rear, 0.043, 0.0065), rearFar = v(-0.978, 0.172, 0.492)
  damper(rearNear, rearFar, v(0, -0.028, -0.02))
  for (const s of [-0.012, 0.012]) add(plate(outline([[-0.012, 0.012, 0.01], [0.012, 0.012, 0.01], [0.022, -0.066, 0.004], [-0.022, -0.066, 0.004]]), 0.0036, { edge: low ? 0 : 0.0006, curve: n(5, 2) }), finishes.aluminium, { ...both, at: pose(rearFar.x, rearFar.y + s, rearFar.z, Math.PI / 2) })
  add(rod(rearFar.clone().add(v(0, -0.017, 0)), rearFar.clone().add(v(0, 0.017, 0)), 0.004, n(10, 6)), finishes.steel)

  if (!low) {
    // Brake hoses from the body to the uprights.
    const { front, rear } = BRAKE
    add(tube(curve([front.clone().add(v(0, 0.014, 0)), front.clone().add(v(0.001, 0.032, 0)), v(0.768, 0.32, 0.383), v(0.792, 0.4, 0.365), v(0.83, 0.42, 0.3475)], 22), 0.0032, 8), finishes.cable)
    add(tube(curve([rear.clone().add(v(-0.0015, 0.0125, 0.0055)), rear.clone().add(v(-0.003, 0.027, 0.01)), v(-0.675, 0.31, 0.384), v(-0.7, 0.39, 0.357), v(-0.72, 0.42, 0.3475)], 22), 0.0032, 8), finishes.cable)
  }

  // Bellows over the ends of the rack.
  add(turned([[0.012, 0], [0.02, 0.001], [0.0165, 0.007], [0.019, 0.011], [0.0145, 0.017], [0.016, 0.021], [0.0095, 0.028], [0.007, 0.028]], n(16, 8), { crease: 0.9 }), finishes.rubber, { ...both, at: aim(v(RACK.x, 0.193, RACK.z), v(0.94, 0.3, RACK.z)) })

  // Tie rods move with the uprights. Both are built along their own y axis from the rack outwards.
  const tie = new Part('tie rod')
  tie.add(works, turned([[0, 0.02], [0.0046, 0.02], [0.0066, 0.032], [0.0066, REACH - 0.032], [0.0046, REACH - 0.02], [0, REACH - 0.02]], n(12, 6), { crease: 0.5 }), finishes.tube)
  for (const y of [0, REACH]) {
    const s = y ? -1 : 1
    tie.add(works, rod(v(0, y + s * 0.006, 0), v(0, y + s * 0.026, 0), 0.0034, n(8, 5)), finishes.steel)
    tie.add(works, low ? block(0.013, 0.013, 0.009) : turned([[0.0055, -0.0034], [0.0086, -0.0034], [0.0092, -0.0022], [0.0092, 0.0022], [0.0086, 0.0034], [0.0055, 0.0034]], 14, { closed: true, crease: 0.5 }), finishes.steel, { at: pose(0, y, 0, Math.PI / 2) })
  }
  return { part, tie, pots: { from: rearNear, to: rearFar }, cell: { middle, along: span.normalize() } }
}

const UP = v(0, 0, 1), ALONG = v(0, 1, 0), inner = v(0, 0, 0), outer = v(0, 0, 0)
/** Puts a tie rod in place for a steering angle in radians. Its end at the rack slides, so its length stays the same. `side` is 1 on the left. */
export function placeTie(rod: THREE.Object3D, side: number, angle: number) {
  outer.set(ARM.x, ARM.y * side, ARM.z).applyAxisAngle(UP, angle)
  outer.x += FRONT; outer.y += KING * side; outer.z += HUB
  const dx = outer.x - RACK.x, dz = outer.z - RACK.z
  inner.set(RACK.x, outer.y - side * Math.sqrt(Math.max(0, REACH * REACH - dx * dx - dz * dz)), RACK.z)
  rod.position.copy(inner)
  rod.quaternion.setFromUnitVectors(ALONG, outer.sub(inner).normalize())
}

/** Steering arm on the front uprights, in the frame of the steering axis. */
export function steeringArm(part: Part, low: boolean, matrix: THREE.Matrix4) {
  part.add(works, beam([v(0.022, 0, 0), ARM.clone().add(v(0, 0.001, -0.0095))], [0, 0, 1], [[0.024, 0.013], [0.016, 0.007]], low ? 0 : 0.0012), finishes.aluminium, { at: matrix })
  part.add(works, rod(ARM.clone().add(v(0, 0, -0.016)), ARM.clone().add(v(0, 0, 0.01)), 0.0036, low ? 5 : 8), finishes.steel, { at: matrix })
}
