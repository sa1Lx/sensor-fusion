// Wings and floor. The front wing is a wide flat plane with two stacked flaps
// ahead of each wheel. The rear wing hangs between two tall endplates on a
// light truss. The floor on each side sweeps up ahead of the rear wheel.

import * as THREE from 'three'
import { STRUTS } from './frame.ts'
import { beam, block, curve, filleted, hole, Loft, mix, move, outline, Part, plate, pose, rod, screw, skin, spread, through, trim, tube, upright, v, wing, works, type Pair, type Triple } from './kit.ts'
import { spot } from './livery.ts'
import { dim, finishes } from './materials.ts'

/** Corner of an outline: position and radius. */
type Corner = [number, number, number]

/** Thin sheet that follows a line in the plane of a plate. */
function band(path: readonly Pair[], thickness: number) {
  const side = (s: number) => path.map(([x, y], i) => {
    const [ax, ay] = path[Math.max(0, i - 1)], [bx, by] = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1
    return new THREE.Vector2(x - (by - ay) / l * s * thickness / 2, y + (bx - ax) / l * s * thickness / 2)
  })
  return new THREE.Shape([...side(1), ...side(-1).reverse()])
}
/** Copies the texture positions of a chart onto the outer face of a plate and leaves the rest plain. */
function painted(geometry: THREE.BufferGeometry, axis: 0 | 1 | 2, sign: number, map: (p: THREE.Vector3) => Pair) {
  const p = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = new Float32Array(p.count * 2), q = v(0, 0, 0)
  for (let i = 0; i < p.count; i++) uv.set(normal.getComponent(i, axis) * sign > 0.8 ? map(q.fromBufferAttribute(p, i)) : spot('side', 1.7, 0.05), i * 2)
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return geometry
}
const plain = () => spot('side', 1.7, 0.05)
/** The same outline, smaller by a margin all around. */
const inset = (points: readonly Corner[], by: number): Corner[] => {
  const n = points.length, turn = Math.sign(points.reduce((sum, [x, y], i) => { const [a, b] = points[(i + 1) % n]; return sum + x * b - a * y }, 0))
  return points.map(([x, y, r], i) => {
    const [ax, ay] = points[(i - 1 + n) % n], [cx, cy] = points[(i + 1) % n]
    const lu = Math.hypot(x - ax, y - ay), lw = Math.hypot(cx - x, cy - y)
    const u = [-(y - ay) / lu * turn, (x - ax) / lu * turn], w = [-(cy - y) / lw * turn, (cx - x) / lw * turn], d = 1 + u[0] * w[0] + u[1] * w[1]
    return [x + (u[0] + w[0]) / d * by, y + (u[1] + w[1]) / d * by, Math.max(0, r - by)]
  })
}

export function createFrontWing(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('front wing')
  const tip = 0.717

  // Main plane: one flat wing from side to side.
  const main = [-tip, -0.4, 0, 0.4, tip].map(y => ({ y, x: 1.7, z: 0.126, chord: 0.325, pitch: 0.02, camber: 0.052, thick: 0.075 }))
  part.add(skin, wing(main, n(18, 8), (p, upper) => upper ? spot('plane', p.x, Math.abs(p.y)) : plain()))
  // Two flaps in front of each wheel. They grow and flatten towards the endplate.
  const flap = (rows: readonly (readonly [number, number, number, number, number, number, number])[]) => rows.map(([y, lx, lz, tx, tz, camber, thick]) => {
    const dx = lx - tx, dz = tz - lz, chord = Math.hypot(dx, dz)
    return { y, x: lx, z: lz, chord, pitch: Math.atan2(dz, dx), camber, thick }
  })
  const top = (p: THREE.Vector3, upper: boolean) => upper ? spot('flap', p.x, Math.abs(p.y)) : plain()
  part.add(skin, wing(flap([
    [0.29, 1.392, 0.158, 1.258, 0.24, 0.07, 0.085], [0.44, 1.412, 0.157, 1.255, 0.242, 0.075, 0.08], [0.58, 1.43, 0.158, 1.253, 0.244, 0.08, 0.075], [tip, 1.446, 0.158, 1.25, 0.246, 0.08, 0.07]
  ]), n(14, 6), top), null, { twice: true })
  part.add(skin, wing(flap([
    [0.29, 1.243, 0.234, 1.182, 0.294, 0.07, 0.11], [0.44, 1.248, 0.238, 1.153, 0.298, 0.075, 0.095], [0.58, 1.252, 0.241, 1.126, 0.302, 0.08, 0.08], [tip, 1.255, 0.243, 1.1, 0.305, 0.08, 0.07]
  ]), n(14, 6), top), null, { twice: true })

  // Endplates: a thin panel in a stiffer frame that is widest at the front, with a rail along the ground.
  const corners: Corner[] = [[1.703, 0.273, 0.01], [1.098, 0.308, 0.012], [1.04, 0.088, 0.01], [1.683, 0.058, 0.012]]
  const window: Corner[] = [[1.65, 0.262, 0.012], [1.124, 0.2905, 0.01], [1.071, 0.1005, 0.01], [1.634, 0.0745, 0.012]]
  const y = 0.7225
  part.add(skin, painted(plate(outline(corners), 0.0045, { edge: 0.0008, curve: n(4, 2) }).applyMatrix4(upright(y)), 1, 1, p => spot('fence', p.x, p.z)), null, { twice: true })
  part.add(trim, plate(outline(corners), 0.0115, { edge: 0.0034, curve: n(4, 2), holes: [outline(window)] }).applyMatrix4(upright(y)), finishes.satin, { twice: true })
  part.add(trim, beam([v(1.681, y + 0.011, 0.0545), v(1.026, y + 0.011, 0.0842)], [0, 0, 1], [[0.034, 0.013]], 0.0045), finishes.satin, { twice: true })
  part.add(trim, beam([v(1.665, y + 0.009, 0.0735), v(1.05, y + 0.009, 0.1015)], [0, 0, 1], [[0.0095, 0.006]], 0.002), finishes.satin, { twice: true })
  // Curved strake on the outer face.
  const strake = new THREE.CatmullRomCurve3([[1.244, 0.251], [1.276, 0.205], [1.321, 0.171], [1.391, 0.142], [1.468, 0.125], [1.541, 0.121], [1.61, 0.133]].map(([x, z]) => v(x, z, 0)), false, 'centripetal')
  const line = strake.getPoints(n(22, 9)).map((p): Pair => [p.x, p.y])
  part.add(trim, plate(band(line, 0.0026), 0.034, { edge: 0.0006, crease: 0.7 }).applyMatrix4(upright(y + 0.0175)), finishes.satin, { twice: true })
  // Rounded plate that closes the flaps towards the nose.
  const fender = outline([[1.174, 0.318, 0.012], [1.3, 0.326, 0.05], [1.398, 0.3, 0.09], [1.468, 0.232, 0.08], [1.497, 0.118, 0.01], [1.4, 0.108, 0.02], [1.3, 0.142, 0.05], [1.205, 0.205, 0.04]])
  part.add(trim, plate(fender, 0.0042, { edge: 0.0009, curve: n(8, 3) }).applyMatrix4(upright(0.288)), finishes.satin, { twice: true })

  // Two hangers carry the wing under the nose, joined by a cross bar.
  const hanger = outline([[1.425, 0.2, 0.004], [1.575, 0.252, 0.004], [1.565, 0.215, 0.02], [1.545, 0.127, 0.01], [1.44, 0.116, 0.01], [1.452, 0.16, 0.02]])
  part.add(trim, plate(hanger, 0.0055, { edge: 0.0011, curve: n(5, 2), holes: low ? [] : [hole(1.505, 0.175, 0.013)] }).applyMatrix4(upright(0.062)), finishes.satin, { twice: true })
  part.add(works, rod(v(1.47, -0.075, 0.139), v(1.47, 0.075, 0.139), 0.006, n(10, 6)), finishes.aluminium)
  part.add(works, block(0.1, 0.022, 0.006, 0.001), finishes.dull, { at: pose(1.495, 0.074, 0.1255, 0, 0.03, 0), twice: true })
  if (!low) {
    for (const [x, z] of [[1.112, 0.2975], [1.0565, 0.0965], [1.672, 0.216], [1.66, 0.112]]) part.add(works, screw(0.004, 8), finishes.steel, { at: move(x, y + 0.0055, z), twice: true })
    // Slot spacers between the elements.
    for (const g of [0.36, 0.5, 0.64]) part.add(trim, plate(outline([[1.285, 0.21, 0.004], [1.225, 0.262, 0.004], [1.21, 0.25, 0.004], [1.25, 0.215, 0.004]]), 0.0025).applyMatrix4(upright(g)), finishes.satin, { twice: true })
  }
  return part
}

export function createRearWing(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('rear wing')
  const tip = 0.466, y = 0.471
  const flat = (x: number, z: number, tx: number, tz: number, camber: number, thick: number) => {
    const dx = x - tx, dz = tz - z
    return [-tip, 0, tip].map(at => ({ y: at, x, z, chord: Math.hypot(dx, dz), pitch: Math.atan2(dz, dx), camber, thick }))
  }
  // Three stacked elements above, two below.
  for (const [element, points] of [
    [flat(-0.607, 0.946, -0.898, 1.032, 0.085, 0.1), 18], [flat(-0.893, 1.049, -1.018, 1.121, 0.08, 0.1), 14], [flat(-1.018, 1.139, -1.128, 1.196, 0.07, 0.095), 12],
    [flat(-0.655, 0.662, -0.83, 0.697, 0.08, 0.11), 14], [flat(-0.822, 0.712, -0.905, 0.757, 0.07, 0.11), 10]
  ] as const) part.add(skin, wing(element, n(points, Math.round(points / 2.4)), plain))

  // Shield-shaped endplates with a raised border.
  const corners: Corner[] = [
    [-1.176, 1.186, 0.03], [-0.62, 1.198, 0.05], [-0.582, 1.1, 0.05], [-0.582, 0.84, 0.06], [-0.69, 0.728, 0.08], [-0.782, 0.63, 0.08], [-0.838, 0.507, 0.04], [-1.018, 0.503, 0.05], [-1.122, 0.56, 0.05], [-1.162, 0.86, 0.2]
  ]
  part.add(skin, painted(plate(outline(corners), 0.0055, { edge: 0.001, curve: n(7, 3) }).applyMatrix4(upright(y)), 1, 1, p => spot('tail', p.x, p.z)), null, { twice: true })
  part.add(trim, plate(outline(corners), 0.0115, { edge: 0.0034, curve: n(7, 3), holes: [outline(inset(corners, 0.0145))] }).applyMatrix4(upright(y)), finishes.satin, { twice: true })

  // Truss: two light frames side by side, tied together. It starts at the hoop and rests in the hollow of the main element.
  const r = 0.0058, sides = n(9, 5)
  const nodes = { root: v(-0.13, 0.105, 1.045), apex: v(-0.6, 0.118, 1.085), tail: v(-0.8, 0.205, 1.002), base: v(-0.13, 0.17, 0.925), low: v(-0.586, 0.106, 0.934), step: v(-0.375, 0.135, 0.93) }
  const bar = (a: THREE.Vector3, b: THREE.Vector3) => part.add(trim, rod(a, b, r, sides), finishes.tube, { twice: true })
  const across = (a: THREE.Vector3, b = a) => part.add(trim, rod(v(a.x, -a.y, a.z), b, r, sides), finishes.tube)
  bar(nodes.root, nodes.apex); bar(nodes.apex, nodes.tail); bar(nodes.base, nodes.low); bar(nodes.low, nodes.tail)
  bar(nodes.apex, nodes.low); bar(nodes.step, nodes.root); bar(nodes.step, nodes.apex)
  across(nodes.apex); across(nodes.low); across(nodes.step); across(nodes.low, nodes.apex); across(nodes.root, nodes.step)
  // Bent struts carry the truss on the frame. A third pair holds the lower wing.
  const strut = (...points: THREE.Vector3[]) => part.add(trim, tube(curve(points, n(9, 4)), 0.0066, sides), finishes.tube, { twice: true })
  strut(nodes.low, v(-0.594, 0.112, 0.84), v(-0.576, 0.118, 0.73), v(STRUTS.x, 0.121, STRUTS.z))
  strut(nodes.step.clone().lerp(nodes.low, 0.42), v(-0.476, 0.112, 0.84), v(-0.512, 0.1, 0.73), v(STRUTS.x + 0.004, 0.092, STRUTS.z))
  strut(nodes.low, v(-0.628, 0.114, 0.84), v(-0.676, 0.126, 0.75), v(-0.716, 0.13, 0.69))
  for (const [x, side, z, lean] of [[-0.8, 0.205, 0.9965, -0.2], [-0.601, 0.106, 0.9365, -0.1], [-0.717, 0.13, 0.6865, -0.12]]) part.add(works, block(0.036, 0.02, 0.009, 0.0015), finishes.anodised, { at: pose(x, side, z, 0, lean, 0), twice: true })
  if (!low) {
    for (const node of [nodes.apex, nodes.low, nodes.step]) part.add(trim, new THREE.SphereGeometry(0.0088, 10, 7), finishes.tube, { at: move(node.x, node.y, node.z), twice: true })
    for (const [x, z] of [[-0.68, 0.972], [-0.8, 1.004], [-0.94, 1.07], [-1.06, 1.158], [-0.73, 0.678], [-0.855, 0.726]]) part.add(works, screw(0.0036, 8), finishes.steel, { at: move(x, y + 0.003, z), twice: true })
  }
  return part
}

export function createFloor(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('floor')
  // Height of the upper face along the car. The rear sweeps up ahead of the wheel.
  const line = [[-0.42, 0.285], [-0.35, 0.223], [-0.3, 0.188], [-0.2, 0.128], [-0.1, 0.095], [0, 0.083], [0.13, 0.083], [0.25, 0.1], [0.36, 0.126], [0.545, 0.172]]
  const count = n(40, 14)
  const rows = spread(0, line.length - 1, count).map(u => {
    const x = through(line, u, 0), z = through(line, u, 1), ground = 0.052 + 0.02 * Math.max(0, (x - 0.2) / 0.35)
    const near = x < 0 ? mix(0.3, 0.33, -x / 0.42) : 0.236, out = 0.652 - 0.05 * Math.max(0, (x - 0.3) / 0.25) ** 2
    // Across: upper face, rounded outer edge, then the skirt that leans in towards the ground.
    const points: Triple[] = [[near, z, 0], [out, z, Math.min(0.016, (z - ground) * 0.45)], [out - 0.045 * Math.min(1, (z - ground) / 0.12), ground, 0]]
    return filleted(points, n(5, 2), n(3, 1)).map(([y, h]) => v(x, y, h))
  })
  const loft = new Loft(rows), edge = n(3, 1) + n(3, 1), last = rows[0].length - 1
  part.add(skin, [
    loft.piece({ c1: edge, uv: p => spot('floor', p.x, p.y) }),
    loft.piece({ c0: edge, uv: p => spot('skirt', p.x, p.z) })
  ], null, { twice: true })
  // Underside and inner face, five millimetres in.
  const under = new Loft(rows.map(row => row.map((p, j) => v(p.x, p.y - (j > edge ? 0.005 : j === edge ? 0.0035 : 0), p.z - (j < edge ? 0.005 : j === edge ? 0.0035 : 0)))), { flip: true })
  part.add(trim, under.piece(), dim(finishes.satin, 0.4), { twice: true })
  // Rounded lips close the sheet at the front, the back and along the ground.
  const lip = (path: THREE.Vector3[]) => part.add(trim, tube(path, 0.0032, n(8, 4)), finishes.satin, { twice: true })
  lip(rows[0].map(p => p.clone().add(v(0, -0.001, -0.0022)))); lip(rows[rows.length - 1].map(p => p.clone().add(v(0, -0.001, -0.0022)))); lip(rows.map(row => row[last]))

  // Bent tabs along the inner edge hold the floor on the frame. A thin stay carries its outer half.
  for (const [x, inner, z] of [[-0.29, 0.318, 0.183], [-0.06, 0.32, 0.0865]]) {
    part.add(works, beam([v(x, inner + 0.03, z + 0.004), v(x, inner, z + 0.004), v(x, inner - 0.012, z + 0.03)], [1, 0, 0], [[0.004, 0.034]], low ? 0 : 0.0008), finishes.dull, { twice: true })
    if (!low) for (const s of [-0.009, 0.009]) part.add(works, screw(0.0038, 8), finishes.steel, { at: pose(x + s, inner + 0.02, z + 0.006, Math.PI / 2), twice: true })
  }
  part.add(trim, rod(v(-0.152, 0.572, 0.11), v(-0.133, 0.366, 0.34), 0.0042, n(8, 5)), finishes.tube, { twice: true })
  part.add(works, block(0.024, 0.018, 0.014, 0.002), finishes.dull, { at: move(-0.152, 0.574, 0.11), twice: true })
  return part
}
