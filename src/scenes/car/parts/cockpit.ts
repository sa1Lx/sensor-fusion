// Inside the tub: moulded seat, six-point belts, headrest and steering wheel.
// The seat is empty, so the belts lie on its back.

import * as THREE from 'three'
import { LEAN, WHEEL } from './controls.ts'
import { beam, bend, block, hole, Loft, move, outline, Part, plate, pose, screw, spread, through, trim, tube, turned, v, works, type Surface } from './kit.ts'
import { finishes } from './materials.ts'

/** Middle line of the seat, from the top of the back to the front lip: x and z. Then its outer edge: x, y and z. */
const middle = [[-0.108, 0.612], [-0.093, 0.53], [-0.071, 0.43], [-0.045, 0.33], [-0.01, 0.238], [0.042, 0.176], [0.105, 0.152], [0.175, 0.152], [0.238, 0.168]]
const edge = [[-0.1, 0.193, 0.602], [-0.05, 0.208, 0.565], [0.012, 0.22, 0.53], [0.075, 0.229, 0.498], [0.135, 0.236, 0.471], [0.182, 0.241, 0.453], [0.222, 0.244, 0.44], [0.258, 0.243, 0.428], [0.288, 0.238, 0.408]]

/** Point of the seat. u runs from the top to the lip, t from the middle line to the edge. */
function seatPoint(u: number, t: number) {
  const k = u * (middle.length - 1), s = Math.abs(t)
  const across = 1 - (1 - s) ** 2.3, rise = s ** 2.7
  const cx = through(middle, k, 0), cz = through(middle, k, 1)
  return v(cx + (through(edge, k, 0) - cx) * rise, Math.sign(t) * through(edge, k, 1) * across, cz + (through(edge, k, 2) - cz) * rise)
}
/** The same by distance from the middle, and lifted off the surface. */
const onSeat = (u: number, y: number, lift: number) => {
  const k = u * (middle.length - 1), t = Math.sign(y) * (1 - (1 - Math.min(0.999, Math.abs(y) / through(edge, k, 1))) ** (1 / 2.3)), e = 0.004
  const p = seatPoint(u, t), a = seatPoint(Math.min(1, u + e), t).sub(seatPoint(Math.max(0, u - e), t)), b = seatPoint(u, Math.min(1, t + e)).sub(seatPoint(u, Math.max(-1, t - e)))
  return p.addScaledVector(b.cross(a).normalize(), -lift)
}

export function createCockpit(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('cockpit')
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing?: Parameters<Part['add']>[3]) => part.add(trim, shape, surface, placing)

  // Seat shell with a rolled edge.
  const rows = spread(0, 1, n(26, 11)).map(u => spread(-1, 1, n(23, 11)).map(t => seatPoint(u, t)))
  const shell = new Loft(rows, { flip: true })
  add(shell.piece(), { ...finishes.matt, o: 0.7 })
  add(new Loft(rows.map(row => row.map(p => p.clone().add(v(-0.004, Math.sign(p.y) * 0.003, -0.004))))).piece(), finishes.inside)
  const last = rows[0].length - 1
  const border = [...rows.map(row => row[0]).reverse(), ...rows[0].slice(1, -1), ...rows.map(row => row[last]), ...rows[rows.length - 1].slice(1, -1).reverse()]
  add(tube(border, 0.0052, n(8, 4), { closed: true }), finishes.black)
  // Pads on the back and the base.
  if (!low) for (const [u0, u1, w] of [[0.07, 0.3, 0.3], [0.34, 0.52, 0.32], [0.62, 0.9, 0.34]]) {
    const pad = spread(0, 1, 9).map(a => spread(-1, 1, 11).map(b => {
      const u = u0 + (u1 - u0) * a, dome = (1 - (2 * a - 1) ** 8) * (1 - b ** 8)
      return onSeat(u, b * w / 2 * (1 - 0.1 * (2 * a - 1) ** 6), 0.001 + 0.011 * dome)
    }))
    add(new Loft(pad, { flip: true }).piece(), { ...finishes.webbing, o: 0.8 })
  }

  // Belts. Yellow pads on the shoulders, black webbing below them.
  const strap = (points: THREE.Vector3[], width: number, surface: Surface, thick = 0.0024) => add(beam(points, [1, 0, 0.7], [[width, thick]], low ? 0 : 0.0008), surface)
  for (const s of [1, -1]) {
    const lie = (u: number, y: number, lift = 0.0145) => onSeat(u, y * s, lift)
    strap([v(-0.153, 0.088 * s, 0.632), v(-0.153, 0.088 * s, 0.662), v(-0.14, 0.088 * s, 0.6735), v(-0.12, 0.088 * s, 0.6735), v(-0.1055, 0.088 * s, 0.658), v(-0.101, 0.088 * s, 0.63), lie(0.02, 0.088, 0.012), ...spread(0.06, 0.55, n(12, 6)).map(u => lie(u, 0.09 - 0.07 * u))], 0.046, finishes.webbing)
    // Two short yellow pads with a black seam between them.
    for (const [a, b] of [[0.035, 0.105], [0.118, 0.19]]) strap(spread(a, b, n(4, 2)).map(u => lie(u, 0.09 - 0.07 * u, 0.0185)), 0.05, finishes.belt, 0.0045)
    // Adjuster below them.
    const at = lie(0.3, 0.069, 0.018)
    add(block(0.007, 0.058, 0.026, 0.002), finishes.anodised, { at: pose(at.x, at.y, at.z, 0, -0.24, 0) })
    if (s < 0) strap(spread(0.33, 0.46, n(5, 3)).map(u => lie(u, 0.066 - 0.02 * u, 0.0205)), 0.036, finishes.belt, 0.0022)
    // Lap belt from the hip point to the buckle.
    strap([v(0.052, 0.236 * s, 0.33), v(0.056, 0.19 * s, 0.262), v(0.06, 0.12 * s, 0.214), v(0.062, 0.03 * s, 0.199)], 0.046, finishes.belt)
  }
  strap([v(0.062, 0, 0.196), v(0.1, 0, 0.176), v(0.15, 0, 0.166)], 0.044, finishes.webbing)
  const buckle = pose(0.058, 0, 0.207, Math.PI / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(-0.62))
  add(turned([[0, -0.006], [0.03, -0.006], [0.031, -0.004], [0.031, 0.004], [0.027, 0.008], [0.013, 0.0095], [0.012, 0.0125], [0, 0.0125]], n(26, 10), { crease: 0.4 }), finishes.anodised, { at: buckle })
  if (!low) add(plate(outline([[-0.024, -0.005, 0.002], [0.024, -0.005, 0.002], [0.024, 0.005, 0.002], [-0.024, 0.005, 0.002]]), 0.004, { edge: 0.0006 }), finishes.black, { at: buckle.clone().multiply(pose(0, 0.013, 0, Math.PI / 2)) })

  // Headrest on the hoop, and the panel behind the seat.
  const cushion = plate(outline([[-0.132, -0.098, 0.026], [0.132, -0.098, 0.026], [0.126, 0.1, 0.03], [-0.126, 0.1, 0.03]]), 0.052, { edge: low ? 0.004 : 0.012, curve: n(6, 3), crease: 0.9 })
  add(cushion, finishes.webbing, { at: pose(-0.142, 0, 0.802, Math.PI / 2, 0, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)) })
  add(plate(outline([[-0.29, 0.44, 0.02], [0.29, 0.44, 0.02], [0.275, 0.625, 0.03], [-0.275, 0.625, 0.03]]), 0.0045, { edge: low ? 0 : 0.0008, curve: n(5, 2) }), finishes.matt, { at: pose(-0.152, 0, 0, Math.PI / 2, Math.PI / 2, 0) })
  return part
}

/** Steering wheel in its own frame: z points at the driver, y up along the wheel, x to the right hand. */
export function createSteeringWheel(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const part = new Part('steering wheel'), add = (shape: Parameters<Part['add']>[1], surface: Surface, at?: THREE.Matrix4) => part.add(works, shape, surface, { at })
  // Rim: flat at the top and the bottom, with thicker grips at the sides.
  const corner: [number, number, number][] = [[-0.07, 0.083, 0], [0.07, 0.083, 0], [0.128, 0.058, 0], [0.133, 0, 0], [0.112, -0.062, 0], [0.066, -0.086, 0], [-0.066, -0.086, 0], [-0.112, -0.062, 0], [-0.133, 0, 0], [-0.128, 0.058, 0]]
  const ring = new THREE.CatmullRomCurve3(corner.map(([x, y]) => v(x, y, 0)), true, 'centripetal').getSpacedPoints(n(72, 26)).slice(0, -1)
  add(tube(ring, 0.0118, n(12, 6), { closed: true }), { ...finishes.rubber, r: 0.7 })
  for (const s of [1, -1]) {
    const grip = bend([v(s * 0.122, 0.062, 0.002), v(s * 0.1345, 0.0, 0.004), v(s * 0.114, -0.056, 0.002)], 0.12, n(8, 4))
    add(tube(grip, t => 0.0152 - 0.0022 * Math.cos(t * Math.PI * 8) ** 2 - 0.004 * Math.abs(2 * t - 1) ** 6, n(12, 6)), finishes.webbing)
  }
  // Centre plate with a dark screen, six plain buttons and two dials.
  const board: [number, number, number][] = [[-0.075, 0.074, 0.012], [0.075, 0.074, 0.012], [0.088, 0.045, 0.012], [0.12, 0.022, 0.01], [0.12, -0.016, 0.01], [0.075, -0.03, 0.02], [0.056, -0.077, 0.012], [-0.056, -0.077, 0.012], [-0.075, -0.03, 0.02], [-0.12, -0.016, 0.01], [-0.12, 0.022, 0.01], [-0.088, 0.045, 0.012]]
  add(plate(outline(board), 0.0055, { edge: low ? 0 : 0.0009, curve: n(6, 2) }), finishes.carbon, move(0, 0, 0.002))
  add(block(0.108, 0.05, 0.017, 0.003), finishes.black, move(0, 0.043, 0.0085))
  add(block(0.094, 0.0385, 0.002, 0.0006), finishes.smoked, move(0, 0.0435, 0.0174))
  if (!low) {
    for (const [x, y] of [[-0.066, 0.002], [0.066, 0.002], [-0.046, -0.018], [0.046, -0.018], [-0.087, 0.006], [0.087, 0.006]]) {
      add(turned([[0.0074, 0], [0.0074, 0.0035], [0.0064, 0.0042], [0.0058, 0.0042], [0.0055, 0.0068], [0.0045, 0.0076], [0, 0.0076]], 14, { crease: 0.4 }), Math.abs(x) < 0.05 ? finishes.white : finishes.black, pose(x, y, 0.0045, Math.PI / 2))
    }
    for (const x of [-0.026, 0.026]) {
      add(turned([[0.0115, 0], [0.0115, 0.004], [0.0095, 0.0055], [0.0088, 0.0125], [0.0076, 0.0135], [0, 0.0135]], 18, { crease: 0.35 }), finishes.anodised, pose(x, -0.052, 0.0045, Math.PI / 2))
      add(block(0.0022, 0.009, 0.0012), finishes.white, pose(x, -0.049, 0.0182))
    }
  }
  // Quick release behind the plate and two paddles.
  add(turned([[0, 0], [0.027, 0], [0.027, 0.004], [0.02, 0.006], [0.02, 0.016], [0.026, 0.018], [0.026, 0.028], [0.018, 0.031], [0, 0.031]], n(24, 10), { crease: 0.4 }), finishes.aluminium, pose(0, -0.012, 0, -Math.PI / 2))
  for (const s of [1, -1]) add(plate(outline([[s * 0.02, -0.02, 0.004], [s * 0.104, -0.006, 0.01], [s * 0.106, 0.036, 0.01], [s * 0.084, 0.04, 0.008], [s * 0.02, 0.008, 0.004]]), 0.0022, { edge: low ? 0 : 0.0005, curve: n(5, 2), holes: low ? [] : [hole(s * 0.04, -0.004, 0.0046, 10)] }), finishes.dull, move(0, 0, -0.0165))
  if (!low) for (const [x, y] of [[-0.017, -0.012], [0.017, -0.012], [0, 0.005], [0, -0.029]]) add(screw(0.0032, 8), finishes.steel, pose(x, y, 0.0045, Math.PI / 2))
  // Places that frame in the car.
  const toDriver = v(-Math.cos(LEAN), 0, Math.sin(LEAN)), up = v(Math.sin(LEAN), 0, Math.cos(LEAN))
  return { part, place: new THREE.Matrix4().makeBasis(v(0, -1, 0), up, toDriver).setPosition(WHEEL) }
}
