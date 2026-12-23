// The four sensors, modelled for a camera that comes close: a toothed ring with
// its pickup, a load cell in a pushrod, an inertial unit on the cockpit floor
// and slide potentiometers beside the rear dampers. All conceptual.

import * as THREE from 'three'
import { belly } from './body.ts'
import { aim, beam, block, curve, hole, move, nut, outline, Part, plate, pose, rod, screw, tube, turned, v, works, type Pair, type Placing, type Surface } from './kit.ts'
import { MEET, tie } from './loom.ts'
import { finishes } from './materials.ts'
import { FRONT, HUB, TRACK } from './wheels.ts'

/** Marks in the colours of the two lamps. The other two sensors carry none. */
const blue: Surface = { c: [0.012, 0.09, 0.62], r: 0.4, m: 0.3 }, yellow: Surface = { c: [0.8, 0.5, 0.02], r: 0.45, m: 0.1 }

/** Cable that leaves a plug along one direction and hangs into a path. */
const cable = (part: Part, points: THREE.Vector3[], radius: number, low: boolean, placing: Placing = {}) =>
  part.add(works, tube(curve(points, low ? 12 : 44), radius, low ? 5 : 9), finishes.cable, placing)

/** Toothed ring on the inner end of the hub. It turns with the wheel. Origin: wheel centre, y outwards. */
export function toothedRing(part: Part, low: boolean) {
  const teeth = 28, root = 0.0485, tip = 0.0555, points: THREE.Vector2[] = []
  for (let k = 0; k < teeth; k++) for (const [a, r] of [[-0.27, root], [-0.2, tip], [0.2, tip], [0.27, root]]) {
    const angle = (k + a) / teeth * Math.PI * 2
    points.push(new THREE.Vector2(Math.sin(angle) * r, Math.cos(angle) * r))
  }
  const holes = [hole(0, 0, 0.0195, low ? 10 : 22)]
  if (!low) for (let k = 0; k < 6; k++) holes.push(hole(Math.sin(k * Math.PI / 3 + 0.5) * 0.0355, Math.cos(k * Math.PI / 3 + 0.5) * 0.0355, 0.0068, 12))
  part.add(works, plate(new THREE.Shape(points), 0.0065, { edge: low ? 0 : 0.0006, holes, crease: 0.3 }), finishes.aluminium, { at: pose(0, -0.1015, 0, Math.PI / 2) })
  part.add(works, turned([[0, -0.1105], [0.0125, -0.1105], [0.0142, -0.109], [0.0142, -0.1065], [0.0265, -0.1065], [0.0275, -0.1055], [0.0275, -0.088]], low ? 12 : 26, { crease: 0.4 }), finishes.cast)
  if (!low) for (let k = 0; k < 6; k++) part.add(works, screw(0.0034, 8), finishes.steel, { at: pose(Math.sin(k * Math.PI / 3) * 0.0225, -0.1062, Math.cos(k * Math.PI / 3) * 0.0225, Math.PI) })
}
/** Pickup that looks at the teeth, on a bracket of the upright. Origin: wheel centre, y outwards. */
export function pickup(part: Part, low: boolean, at: THREE.Matrix4) {
  const angle = 0.62, out = v(Math.sin(angle), 0, Math.cos(angle)), point = (r: number, y = -0.1015) => v(out.x * r, y, out.z * r), n = (high: number, less: number) => low ? less : high
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, local?: THREE.Matrix4) => part.add(works, shape, surface, { at: local ? at.clone().multiply(local) : at })
  // Threaded barrel with a dark face, two nuts and a yellow collar.
  const barrel: Pair[] = [[0, 0.0572], [0.0044, 0.0572], [0.0052, 0.058]]
  for (let k = 0; k < n(17, 0); k++) barrel.push([0.0061, 0.059 + k * 0.0021], [0.0055, 0.06 + k * 0.0021])
  barrel.push([0.006, 0.0955], [0.0074, 0.0965], [0.0074, 0.1035], [0.0062, 0.1045])
  const axis = aim(point(0), point(1))
  add(turned(barrel, n(16, 8), { crease: 0.4 }), finishes.aluminium, axis)
  add(turned([[0.0043, 0.057], [0, 0.057]], n(12, 6)), finishes.black, axis)
  add(turned([[0.0062, 0.0975], [0.0078, 0.0975], [0.0078, 0.1025], [0.0062, 0.1025]], n(16, 8), { crease: 0.4 }), yellow, axis)
  add([nut(0.0098, 0.0042).translate(0, 0.0705, 0), nut(0.0098, 0.0042).translate(0, 0.0805, 0)], finishes.steel, axis)
  add(turned([[0.0062, 0.1045], [0.0058, 0.1125], [0.0034, 0.1195], [0.0028, 0.1195]], n(12, 6), { crease: 0.9 }), finishes.rubber, axis)
  // Bracket: a tab across the barrel and a leg back to the upright.
  const tab = new THREE.Matrix4().makeBasis(v(0, 1, 0), v(out.z, 0, -out.x), out).setPosition(point(0.0774))
  add(plate(outline([[-0.0115, -0.0105, 0.006], [0.036, -0.0105, 0.003], [0.036, 0.0105, 0.003], [-0.0115, 0.0105, 0.006]]), 0.0042, { edge: low ? 0 : 0.0006, curve: n(6, 2), holes: [hole(0, 0, 0.0058, n(14, 6))] }), finishes.aluminium, tab)
  add(beam([point(0.0774, -0.0668), point(0.045, -0.0668)], [0, 1, 0], [[0.021, 0.004], [0.026, 0.004]], low ? 0 : 0.0006), finishes.aluminium)
  // Cable: a bow from the pickup back to the steering axis, where the loom takes over.
  const tail = point(0.119), meet = MEET.speed.clone().sub(v(FRONT, TRACK, HUB))
  cable(part, [tail, tail.clone().addScaledVector(out, 0.012), v(0.082, -0.1005, 0.13), v(0.052, -0.093, 0.1375), meet.clone().add(v(0.012, 0.004, 0.0055)), meet], 0.0029, low, { at })
}

/** Load cell in line with a pushrod: a waisted steel body between two threaded studs, with its cable. */
export function loadCell(low: boolean, middle: THREE.Vector3, along: THREE.Vector3) {
  const part = new Part('load cell'), n = (high: number, less: number) => low ? less : high
  const at = aim(middle, middle.clone().add(along))
  const put = (shape: Parameters<Part['add']>[1], surface: Surface, local?: THREE.Matrix4) => part.add(works, shape, surface, { at: local ? at.clone().multiply(local) : at })
  put(turned([
    [0.0055, -0.0245], [0.0125, -0.0245], [0.0168, -0.0225], [0.0175, -0.021], [0.0175, -0.0095], [0.0168, -0.0082], [0.0152, -0.0072], [0.0152, 0.0072], [0.0168, 0.0082], [0.0175, 0.0095], [0.0175, 0.021], [0.0168, 0.0225], [0.0125, 0.0245], [0.0055, 0.0245]
  ], n(36, 14), { crease: 0.35 }), finishes.steel)
  put(turned([[0.0153, -0.0068], [0.0158, -0.006], [0.0158, 0.006], [0.0153, 0.0068]], n(36, 14), { crease: 0.5 }), finishes.anodised)
  for (const s of [1, -1]) {
    // Thread and lock nut on both sides.
    const flip = s > 0 ? new THREE.Matrix4() : new THREE.Matrix4().makeRotationX(Math.PI), thread: Pair[] = []
    for (let k = 0; k < n(8, 1); k++) thread.push([0.0056, 0.0245 + k * 0.0018], [0.0049, 0.0254 + k * 0.0018])
    put(turned([...thread, [0.0056, 0.0395]], n(14, 7), { crease: 0.4 }), finishes.steel, flip)
    put(nut(0.0102, 0.006).translate(0, 0.0275, 0), finishes.steel, flip)
  }
  // Gland on the side that faces up and to the front, then the cable along the rod to the body.
  const side = v(0.86, 0, 0).add(v(0, -along.z, along.y).multiplyScalar(0.5)).normalize(), root = middle.clone().addScaledVector(side, 0.014)
  part.add(works, turned([[0.0062, 0], [0.0062, 0.005], [0.0048, 0.0055], [0.0048, 0.013], [0.0036, 0.015], [0.0028, 0.0215]], n(14, 7), { crease: 0.4 }), finishes.black, { at: aim(root, root.clone().add(side)) })
  // The cable bends up to the rod, is tied to it twice and leaves it in a bow that lets the rod move.
  const end = root.clone().addScaledVector(side, 0.021), beside = (d: number, off = 0.0078 + 0.0029) => middle.clone().addScaledVector(along, d).addScaledVector(side, off), gate = MEET.cell
  cable(part, [end, end.clone().addScaledVector(side, 0.011).addScaledVector(along, 0.002), end.clone().addScaledVector(side, 0.013).addScaledVector(along, 0.022), beside(0.058, 0.017), beside(0.08), beside(0.1), gate.clone().add(v(-0.027, -0.049, 0.071)), gate.clone().add(v(-0.012, -0.046, 0.069)), gate.clone().add(v(-0.002, -0.042, 0.045)), gate.clone().add(v(0, -0.027, 0.013)), gate], 0.0029, low)
  if (!low) for (const d of [0.081, 0.1]) tie(part, beside(d, 0), along, side, 0.0078, 0.0029)
  return part
}

/** Inertial unit: a small machined box on the floor ahead of the seat. */
export function inertialUnit(low: boolean) {
  const part = new Part('imu'), n = (high: number, less: number) => low ? less : high
  const x = 0.318, z = belly(x) + 0.014, at = move(x, 0, z)
  const put = (shape: Parameters<Part['add']>[1], surface: Surface, local?: THREE.Matrix4) => part.add(works, shape, surface, { at: local ? at.clone().multiply(local) : at })
  // Foot with four slots, body with a cooling groove around it, lid with four screws.
  put(plate(outline([[-0.034, -0.041, 0.006], [0.034, -0.041, 0.006], [0.034, 0.041, 0.006], [-0.034, 0.041, 0.006]]), 0.004, { edge: low ? 0 : 0.0006, curve: n(6, 2) }), finishes.aluminium, move(0, 0, 0.002))
  put(block(0.058, 0.056, 0.0085, 0.0012), finishes.aluminium, move(0, 0, 0.0082))
  put(block(0.0555, 0.0535, 0.003, 0), finishes.anodised, move(0, 0, 0.0137))
  put(block(0.058, 0.056, 0.0085, 0.0012), finishes.aluminium, move(0, 0, 0.0192))
  put(plate(outline([[-0.0265, -0.0255, 0.004], [0.0265, -0.0255, 0.004], [0.0265, 0.0255, 0.004], [-0.0265, 0.0255, 0.004]]), 0.0014, { edge: low ? 0 : 0.0004, curve: n(6, 2) }), finishes.dull, move(0, 0, 0.0238))
  // Engraved cross for the two level axes, with a blue dot where they meet.
  put([block(0.026, 0.0011, 0.0004), block(0.0011, 0.026, 0.0004)], finishes.void, move(0, 0, 0.0246))
  put(turned([[0.0034, 0], [0.0034, 0.0006], [0, 0.0006]], n(20, 8), { crease: 0.4 }), blue, pose(0, 0, 0.0246, Math.PI / 2))
  if (!low) {
    for (const [a, b] of [[-0.0225, -0.0215], [0.0225, -0.0215], [-0.0225, 0.0215], [0.0225, 0.0215]]) put(screw(0.0026, 10), finishes.steel, pose(a, b, 0.0243, Math.PI / 2))
    for (const [a, b] of [[-0.025, -0.035], [0.025, -0.035], [-0.025, 0.035], [0.025, 0.035]]) put(screw(0.0036, 10), finishes.steel, pose(a, b, 0.004, Math.PI / 2))
  }
  // Round plug at the back with a blue collar, and the cable to the side of the tub.
  const plug = aim(v(-0.028, 0.012, 0.0125), v(-1, 0.012, 0.0125))
  put(turned([[0.0078, 0], [0.0078, 0.004], [0.0066, 0.0045], [0.0066, 0.007], [0.0076, 0.0075], [0.0076, 0.0155], [0.006, 0.0165], [0.0045, 0.0245], [0.003, 0.0265]], n(20, 8), { crease: 0.4 }), finishes.anodised, plug)
  put(turned([[0.0076, 0.0095], [0.0081, 0.0099], [0.0081, 0.0131], [0.0076, 0.0135]], n(20, 8), { crease: 0.4 }), blue, plug)
  const s = v(x - 0.054, 0.012, z + 0.0125)
  cable(part, [s, s.clone().add(v(-0.017, 0.001, -0.0005)), v(x - 0.083, 0.045, z + 0.007), v(x - 0.066, 0.1, z + 0.0035), v(x - 0.058, 0.17, z + 0.0035), v(x - 0.075, 0.222, z + 0.011), MEET.imu.clone().add(v(0.026, -0.0075, 0.0005)), MEET.imu], 0.0029, low)
  return { part, point: v(x, 0, z + 0.024) }
}

/** Slide potentiometers beside the rear dampers, between the same two eyes. */
export function slidePots(low: boolean, from: THREE.Vector3, to: THREE.Vector3) {
  const part = new Part('potentiometers'), n = (high: number, less: number) => low ? less : high, both: Placing = { twice: true }
  const lift = v(0, 0.026, 0.0275), a = from.clone().add(lift), b = to.clone().add(lift), along = b.clone().sub(a).normalize(), length = a.distanceTo(b), at = { ...both, at: aim(b, a) }
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing: Placing = both) => part.add(works, shape, surface, placing)
  // Body on the frame side, rod on the rocker side.
  const body = length * 0.56
  add(turned([[0, 0.012], [0.0066, 0.012], [0.0082, 0.0135], [0.0082, 0.0225], [0.0074, 0.0235], [0.0074, body - 0.011], [0.0082, body - 0.01], [0.0082, body - 0.001], [0.007, body], [0.0028, body]], n(20, 8), { crease: 0.35 }), finishes.anodised, at)
  add(turned([[0.0075, body - 0.0085], [0.0085, body - 0.008], [0.0085, body - 0.0035], [0.0075, body - 0.003]], n(20, 8), { crease: 0.4 }), finishes.aluminium, at)
  add(turned([[0.0024, body], [0.0024, length - 0.014], [0.0044, length - 0.014], [0.0044, length - 0.008]], n(12, 6), { crease: 0.4 }), finishes.aluminium, at)
  for (const [p, q, d] of [[a, from, -1], [b, to, 1]] as const) {
    const bolt = lift.clone().normalize()
    add(turned([[0.0038, -0.0028], [0.0066, -0.0028], [0.0072, -0.0018], [0.0072, 0.0018], [0.0066, 0.0028], [0.0038, 0.0028]], n(14, 7), { closed: true, crease: 0.5 }), finishes.steel, { ...both, at: aim(p, p.clone().add(bolt)) })
    add(rod(p.clone().addScaledVector(along, 0.006 * -d), p.clone().addScaledVector(along, 0.016 * -d), 0.0029, n(8, 5)), finishes.steel)
    add(rod(q, p.clone().addScaledVector(bolt, 0.006), 0.0034, n(10, 6)), finishes.steel)
    add(nut(0.0062, 0.004), finishes.steel, { ...both, at: aim(p.clone().addScaledVector(bolt, 0.004), p.clone().addScaledVector(bolt, 1)) })
  }
  // Cable from the end of the body, down to the frame.
  const start = b.clone().addScaledVector(along, -0.03).add(v(0, 0.006, 0.005))
  add(turned([[0.0036, 0], [0.0036, 0.006], [0.0026, 0.012]], n(10, 6), { crease: 0.5 }), finishes.rubber, { ...both, at: aim(start, start.clone().add(v(0, 0.7, 0.4))) })
  const s = start.clone().add(v(0, 0.0095, 0.0055))
  cable(part, [s, s.clone().add(v(-0.003, 0.011, 0.002)), s.clone().add(v(-0.004, 0.019, -0.018)), v(-0.9, 0.203, 0.446), v(-0.885, 0.19, 0.404), MEET.travel.clone().add(v(-0.018, -0.0034, -0.001)), MEET.travel], 0.0026, low, both)
  return { part, point: a.clone().lerp(b, 0.5) }
}
