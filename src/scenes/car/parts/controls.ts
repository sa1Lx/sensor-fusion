// Steering between the wheel and the tie rods: column, joint and rack. Most of
// it lies under the front body and shows in the x-ray view.

import * as THREE from 'three'
import { aim, block, move, Part, plate, hole, outline, pose, rod, screw, turned, v, works, type Pair, type Placing, type Surface } from './kit.ts'
import { finishes } from './materials.ts'

/** Middle of the steering wheel and the lean of its column in radians. */
export const WHEEL = v(0.398, 0, 0.522), LEAN = 0.35
/** Inner eye of the left tie rod. */
export const RACK = v(0.955, 0.196, 0.232)

export function createControls(part: Part, low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const add = (shape: Parameters<Part['add']>[1], surface: Surface, placing?: Placing) => part.add(works, shape, surface, placing)
  const toDriver = v(-Math.cos(LEAN), 0, Math.sin(LEAN)), along = (d: number) => WHEEL.clone().addScaledVector(toDriver, -d)
  const joint = along(0.32), pinion = v(RACK.x - 0.012, 0, RACK.z + 0.03)

  // Upper column in a bearing under the front hoop, with a collar behind the wheel.
  add(rod(along(0.02), along(0.302), 0.0105, n(14, 7)), finishes.dull)
  add(turned([[0.0105, 0], [0.0165, 0], [0.0165, 0.012], [0.0105, 0.013]], n(18, 8), { crease: 0.4 }), finishes.anodised, { at: aim(along(0.06), along(0.4)) })
  const support = along(0.217), seat = aim(support, along(0.4))
  add(turned([[0.0105, -0.011], [0.0215, -0.011], [0.0225, -0.0095], [0.0225, 0.0095], [0.0215, 0.011], [0.0105, 0.011]], n(24, 10), { crease: 0.4 }), finishes.aluminium, { at: seat })
  for (const s of [1, -1]) add(rod(support.clone().add(v(0, s * 0.018, 0.008)), v(0.602, s * 0.098, 0.628), 0.0062, n(8, 5)), finishes.tube)
  // Lower column to the pinion, and the universal joint between the two.
  add(rod(joint.clone().lerp(pinion, 0.07), pinion.clone().lerp(joint, 0.09), 0.0085, n(12, 6)), finishes.steel)
  for (const [to, turn] of [[along(0.2), 0], [pinion, Math.PI / 2]] as const) {
    const yoke = aim(joint, to).multiply(new THREE.Matrix4().makeRotationY(turn))
    add(turned([[0, 0.013], [0.0135, 0.013], [0.0135, 0.03], [0.0115, 0.032]], n(16, 8), { crease: 0.4 }), finishes.steel, { at: yoke })
    for (const s of [1, -1]) add(block(0.0045, 0.022, 0.017, low ? 0 : 0.0015), finishes.steel, { at: yoke.clone().multiply(move(s * 0.0112, 0.004, 0)) })
  }
  if (!low) for (const axis of [v(1, 0, 0), v(0, 1, 0)]) add(turned([[0, -0.0125], [0.0042, -0.0125], [0.0042, 0.0125], [0, 0.0125]], 10, { crease: 0.4 }), finishes.anodised, { at: aim(joint, joint.clone().add(axis)) })

  // Rack in a round housing, clamped to a cross tube of the frame, with the pinion housing on top.
  const housing: Pair[] = [[0.012, -0.176], [0.0185, -0.176], [0.0195, -0.173], [0.0195, -0.152], [0.0165, -0.149], [0.0165, 0.149], [0.0195, 0.152], [0.0195, 0.173], [0.0185, 0.176], [0.012, 0.176]]
  add(turned(housing, n(22, 10), { crease: 0.4 }), finishes.anodised, { at: move(RACK.x, 0, RACK.z) })
  add(turned([[0.0085, -0.016], [0.0215, -0.016], [0.0225, -0.014], [0.0225, 0.014], [0.0245, 0.016], [0.0245, 0.021], [0.0085, 0.022]], n(22, 10), { crease: 0.4 }), finishes.aluminium, { at: aim(pinion, joint) })
  const clamp = outline([[-0.026, -0.0255, 0.004], [0.026, -0.0255, 0.004], [0.026, 0.004, 0.02], [0.014, 0.024, 0.014], [-0.014, 0.024, 0.014], [-0.026, 0.004, 0.02]])
  for (const s of [1, -1]) {
    add(plate(clamp.clone(), 0.013, { edge: low ? 0 : 0.0014, curve: n(5, 2), holes: [hole(0, 0, 0.0166, n(18, 8))] }), finishes.aluminium, { at: pose(RACK.x, s * 0.108, RACK.z, Math.PI / 2) })
    if (!low) for (const x of [-0.0205, 0.0205]) add(screw(0.0042, 8), finishes.steel, { at: pose(RACK.x + x, s * 0.108, RACK.z + 0.0035, Math.PI / 2) })
  }
}
