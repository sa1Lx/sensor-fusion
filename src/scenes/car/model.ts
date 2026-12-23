// A conceptual open-wheel electric single-seater. Its shape and colours follow
// a real car, its inner parts are simplified, and it carries no lettering.
// Frame: right handed, x forward, y left, z up, one unit is one metre, and the
// tyres stand on z = 0.

import * as THREE from 'three'
import { createFloor, createFrontWing, createRearWing } from './parts/aero.ts'
import { createBody } from './parts/body.ts'
import { createCockpit, createSteeringWheel } from './parts/cockpit.ts'
import { createControls } from './parts/controls.ts'
import { createFrame } from './parts/frame.ts'
import { MIRROR, move, type Cloth, type Piece } from './parts/kit.ts'
import { createLoom } from './parts/loom.ts'
import { createFinish } from './parts/materials.ts'
import { createPower } from './parts/power.ts'
import { inertialUnit, loadCell, pickup, slidePots, toothedRing } from './parts/sensors.ts'
import { createSuspension, placeTie, steeringArm } from './parts/suspension.ts'
import { createWheels, SCRUB, TYRE, type Corner, type Wheel } from './parts/wheels.ts'

export type SensorKey = 'wheel-speed' | 'load-cell' | 'imu' | 'suspension-travel'

export interface CarModel {
  root: THREE.Group
  /** Bodywork that turns translucent in the x-ray view, with the opacity it fades to. */
  shell: { material: THREE.Material; opacity: number }[]
  /** One point on each sensor. */
  anchors: Record<SensorKey, THREE.Object3D>
  /** `spin.rotation.y` rolls a wheel, positive is forward. `steer.rotation.z` turns it, positive is left. */
  wheels: Record<Corner, Wheel>
  /** Steers the front wheels, the tie rods and the steering wheel. Radians at the road, positive is left. */
  setSteer(angle: number): void
  /** Radius of the tyres in metres. */
  wheelRadius: number
  /** Groups to show, hide or light on their own. */
  parts: Record<string, THREE.Object3D>
  dispose(): void
}

/** Turns of the steering wheel for one turn of the front wheels. */
const RATIO = 4

/**
 * Everything that cars of one quality have in common: finished geometry and the places of the moving parts.
 * It stops after each part, so that the work can be spread over several frames.
 */
function* build(low: boolean) {
  const { body, nose } = createBody(low)
  yield
  const suspension = createSuspension(low)
  yield
  const helm = createSteeringWheel(low), frame = createFrame(low)
  // Controls and cables are fixed to the tubes and share their mesh.
  createControls(frame, low); createLoom(frame, low)
  yield
  const corners = yield* createWheels(low, (corner, spin, steer) => {
    if (corner[0] === 'f') steeringArm(steer, low, corner === 'fl' ? new THREE.Matrix4() : MIRROR)
    if (corner !== 'fl') return
    toothedRing(spin, low)
    pickup(steer, low, move(0, SCRUB, 0))
  })
  const cell = loadCell(low, suspension.cell.middle, suspension.cell.along), unit = inertialUnit(low), pots = slidePots(low, suspension.pots.from, suspension.pots.to)
  yield
  const makers: Record<string, () => Piece> = {
    body: () => body.build(), nose: () => nose.build(), frontWing: () => createFrontWing(low).build(), rearWing: () => createRearWing(low).build(), floor: () => createFloor(low).build(),
    frame: () => frame.build(), powertrain: () => createPower(low).build(), cockpit: () => createCockpit(low).build(), suspension: () => suspension.part.build(),
    loadCell: () => cell.build(), imu: () => unit.part.build(), potentiometers: () => pots.part.build()
  }
  const fixed: Record<string, Piece> = {}
  for (const [name, make] of Object.entries(makers)) { fixed[name] = make(); yield }
  return {
    fixed, corners, tie: suspension.tie.build(), helm: { piece: helm.part.build(), place: helm.place },
    points: { 'load-cell': suspension.cell.middle, imu: unit.point, 'suspension-travel': pots.point }
  }
}
type Shared = ReturnType<typeof build> extends Generator<unknown, infer Built> ? Built & { users: number } : never

/** Geometry on loan, by quality. It is built for the first car and leaves with the last one. */
const stock: Partial<Record<'high' | 'low', Shared>> = {}

/** Builds the car in short steps with a `pause` between them, so that the page can still scroll meanwhile. A second car of the same quality is ready at once. */
export async function buildCarModel(low: boolean, pause: () => Promise<void>): Promise<CarModel> {
  const grade = low ? 'low' : 'high'
  if (!stock[grade]) {
    const steps = build(low)
    let step = steps.next()
    while (!step.done) { await pause(); step = steps.next() }
    // Two sets may have asked for the same car at the same time. The first one to finish serves both.
    stock[grade] ??= { ...step.value, users: 0 }
  }
  return assemble(stock[grade])
}

function assemble(shared: Shared): CarModel {
  shared.users++
  // The materials belong to this car alone, so that it can fade while the others stay solid.
  const finish = createFinish()
  const dress = ({ name, cloths }: Piece) => {
    const group = new THREE.Group()
    group.name = name
    for (const [cloth, geometry] of Object.entries(cloths) as [Cloth, THREE.BufferGeometry][]) {
      const mesh = new THREE.Mesh(geometry, finish[cloth])
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
    return group
  }
  const anchor = (parent: THREE.Object3D, position: THREE.Vector3) => {
    const point = new THREE.Object3D()
    point.position.copy(position)
    parent.add(point)
    return point
  }

  const root = new THREE.Group(), wheels = {} as CarModel['wheels'], all = new THREE.Group()
  root.name = 'car'; all.name = 'wheels'
  for (const [corner, { steer: upright, spin: wheel, at, out }] of Object.entries(shared.corners) as [Corner, typeof shared.corners.fl][]) {
    const steer = dress(upright), spin = dress(wheel)
    steer.position.copy(at); spin.position.y = out
    steer.add(spin); all.add(steer)
    wheels[corner] = { steer, spin }
  }
  const helm = new THREE.Group(), turning = dress(shared.helm.piece)
  helm.applyMatrix4(shared.helm.place); helm.add(turning)
  const ties = [1, -1].map(side => ({ side, rod: dress(shared.tie) }))
  const parts: CarModel['parts'] = { ...Object.fromEntries(Object.entries(shared.fixed).map(([name, piece]) => [name, dress(piece)])), steeringWheel: helm, wheels: all }
  root.add(...Object.values(parts), ...ties.map(tie => tie.rod))

  const setSteer = (angle: number) => {
    wheels.fl.steer.rotation.z = wheels.fr.steer.rotation.z = angle
    turning.rotation.z = angle * RATIO
    for (const { side, rod } of ties) placeTie(rod, side, angle)
  }
  setSteer(0)

  let gone = false
  return {
    root, wheels, parts, setSteer, wheelRadius: TYRE,
    shell: [{ material: finish.skin, opacity: 0.13 }, { material: finish.trim, opacity: 0.16 }, { material: finish.rubber, opacity: 0.3 }],
    anchors: {
      'wheel-speed': anchor(wheels.fl.steer, new THREE.Vector3(0.0335, SCRUB - 0.1015, 0.0472)),
      'load-cell': anchor(root, shared.points['load-cell']),
      imu: anchor(root, shared.points.imu),
      'suspension-travel': anchor(root, shared.points['suspension-travel'])
    },
    dispose() {
      if (gone) return
      gone = true
      finish.dispose()
      if (--shared.users > 0) return
      for (const grade of ['high', 'low'] as const) if (stock[grade] === shared) delete stock[grade]
      const pieces = [...Object.values(shared.fixed), ...Object.values(shared.corners).flatMap(({ steer, spin }) => [steer, spin]), shared.tie, shared.helm.piece]
      for (const { cloths } of pieces) for (const geometry of Object.values(cloths)) geometry.dispose()
    }
  }
}
