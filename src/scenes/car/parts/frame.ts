// Tubes of the car: the main hoop, the open frame behind it, the cage around
// the electronics, and the part under the front body that shows in the x-ray view.

import * as THREE from 'three'
import { beam, bend, block, move, Part, pose, rod, spread, tube, turned, v, works, type Placing, type Surface } from './kit.ts'
import { finishes } from './materials.ts'

/** The main hoop stands in this plane. */
const HOOP = -0.13
/** Cross tube behind the electronics. The struts of the rear wing stand on it. */
export const STRUTS = { x: -0.545, z: 0.628 }

export function createFrame(low: boolean) {
  const n = (high: number, less: number) => low ? less : high, sides = n(14, 7), both: Placing = { twice: true }
  const frame = new Part('frame')
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing?: Placing) => frame.add(works, shape, surface, placing)
  const bar = (a: THREE.Vector3, b: THREE.Vector3, radius = 0.0105, placing = both) => add(rod(a, b, radius, n(10, 6)), finishes.tube, placing)
  /** Tube from the left side straight across to the right. */
  const across = (a: THREE.Vector3, radius = 0.0105, b = a) => bar(v(a.x, -a.y, a.z), b, radius, {})
  const mirrored = (points: THREE.Vector3[]) => [...points, ...points.slice().reverse().map(p => v(p.x, -p.y, p.z))]

  // Main hoop in one bent tube, with the shoulder bar and its wrapped foam.
  const leg = [v(HOOP, 0.36, 0.062), v(HOOP, 0.36, 0.5), v(HOOP, 0.334, 0.583), v(HOOP, 0.31, 0.65), v(HOOP, 0.246, 0.787), v(HOOP, 0.18, 0.9), v(HOOP, 0.125, 1.045), v(HOOP, 0.088, 1.115)]
  add(tube(bend(mirrored(leg), 0.09, n(5, 2)), 0.0135, n(16, 8)), finishes.tube)
  add(rod(v(HOOP, -0.312, 0.65), v(HOOP, 0.312, 0.65), 0.0165, sides), finishes.tube)
  for (const [a, b] of [[-0.052, 0.052], [0.125, 0.2]]) add(turned([[0.0165, a - 0.003], [0.0205, a], [0.0205, b], [0.0165, b + 0.003]], sides, { crease: 0.6 }), finishes.matt, { at: move(HOOP, 0, 0.65), twice: a > 0 })
  add(rod(v(HOOP, 0.268, 0.74), v(HOOP, 0.205, 0.856), 0.0215, sides), finishes.matt, both)
  across(v(HOOP, 0.352, 0.43), 0.0125); across(v(HOOP - 0.012, 0.21, 0.845), 0.0095)
  for (const z of [0.066, 0.43]) add(turned([[0.0135, -0.012], [0.02, -0.012], [0.02, 0.012], [0.0135, 0.012]], sides, { crease: 0.4 }), finishes.tube, { at: move(HOOP, 0.36, z), twice: true })
  // Signal lamp under the top of the hoop, switched off: a smoked dome in a black socket.
  add(turned([[0, -0.012], [0.026, -0.012], [0.027, -0.01], [0.027, 0.003], [0.0235, 0.006]], n(24, 10), { crease: 0.4 }), finishes.black, { at: pose(HOOP, 0, 1.086, -Math.PI / 2) })
  add(turned([[0.0225, 0.004], [0.0225, 0.022], [0.0195, 0.031], [0.011, 0.0365], [0, 0.038]], n(24, 10), { crease: 0.9 }), finishes.smoked, { at: pose(HOOP, 0, 1.086, -Math.PI / 2) })

  // Rear frame: four rails with braces.
  const low1 = v(HOOP, 0.3, 0.075), low2 = v(-0.56, 0.235, 0.085), low3 = v(-0.955, 0.16, 0.115)
  const top1 = v(HOOP, 0.35, 0.43), top2 = v(-0.56, 0.24, 0.4), top3 = v(-0.955, 0.165, 0.365)
  bar(low1, low2); bar(low2, low3); bar(top1, top2); bar(top2, top3); bar(top2, low2); bar(top3, low3)
  bar(top1, low2, 0.009); bar(low2, top3, 0.009); bar(v(HOOP, 0.225, 0.825), top2, 0.0125); bar(v(HOOP, 0.31, 0.65), v(-0.4, 0.279, 0.411), 0.009)
  for (const node of [top3, low3, low2, top2]) across(node)
  across(top3, 0.008, low3)
  // Cross tubes for the motor and the drive.
  for (const [x, a, z] of [[-0.62, 0.222, 0.0895], [-0.8, 0.188, 0.1035], [-0.8, 0.193, 0.3785]]) across(v(x, a, z), 0.0085)
  // Tube for the quick jack behind the frame.
  add(rod(v(-1.004, -0.155, 0.122), v(-1.004, 0.155, 0.122), 0.0135, sides), finishes.tube)
  add([rod(low3.clone().setY(0.105), v(-1.004, 0.105, 0.122), 0.0085, n(10, 6))], finishes.tube, both)

  // Cage around the electronics. Its rear cross tube carries the struts of the wing.
  const post = v(STRUTS.x, 0.196, STRUTS.z)
  across(post, 0.0095); bar(post, v(HOOP, 0.258, 0.65), 0.0095); bar(post, top2, 0.0095); bar(post, v(-0.3, 0.262, 0.414), 0.0075)
  for (const y of [0.121, 0.092]) add(beam([v(STRUTS.x, y - 0.006, STRUTS.z + 0.005), v(STRUTS.x, y + 0.006, STRUTS.z + 0.005)], [1, 0, 0], [[0.026, 0.024]], low ? 0 : 0.003), finishes.tube, both)

  // Front hoop, the ring at the wishbones and the rails between them, all close under the skin of the front body.
  const hoop = [v(0.602, 0.2078, 0.1), v(0.602, 0.2193, 0.5455), v(0.602, 0.1075, 0.6335)]
  const ring = [v(0.95, 0.181, 0.118), v(0.95, 0.1935, 0.5445), v(0.95, 0.0915, 0.6375)]
  add(tube(bend(mirrored(hoop), 0.045, n(4, 1)), 0.0125, sides), finishes.tube)
  across(hoop[0], 0.0125)
  add(tube(bend(mirrored(ring), 0.03, n(3, 1)), 0.009, n(10, 6)), finishes.tube)
  across(ring[0], 0.009); across(v(0.95, 0.184, 0.207), 0.009)
  bar(v(HOOP, 0.338, 0.098), v(0.3, 0.232, 0.098)); bar(v(0.3, 0.232, 0.098), hoop[0]); bar(hoop[0], ring[0]); bar(ring[0], v(1.385, 0.118, 0.185))
  bar(hoop[1], ring[1], 0.009); bar(hoop[1], ring[0], 0.009); bar(hoop[2], v(1.17, 0.078, 0.637), 0.009); bar(v(1.17, 0.078, 0.637), v(1.385, 0.07, 0.507), 0.009)
  across(v(1.17, 0.078, 0.637), 0.009); across(v(1.385, 0.07, 0.507), 0.009); across(v(1.385, 0.118, 0.185))

  if (!low) {
    // Welded tabs with their bolts along the lower rail.
    for (const x of spread(-0.44, -0.24, 3)) add(block(0.026, 0.004, 0.024, 0.0008), finishes.tube, { at: move(x, 0.284 - (x + 0.24) * -0.12, 0.092), twice: true })
  }
  return frame
}
