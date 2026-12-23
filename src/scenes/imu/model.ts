// Conceptual inertial measurement unit, built procedurally.
//
// This is an original illustrative design. It does not reproduce any commercial
// sensor, and its internal construction is not based on a real product.
//
// Sensor frame: right handed, z up. +x forward, +y left, +z up through the lid.
// One scene unit is ten millimetres. The origin is the centre of the enclosure
// footprint at mid height. Connectors are on the -x face.

import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { createImuMaterials, boardLayout, SHADOW_LAYER, type Steps } from './materials.ts'

export type ImuQuality = 'high' | 'low'

export interface ImuModel {
  /** Sensor frame root. Rotate this to orient the unit. Children are the part groups. */
  root: THREE.Group
  /** 0 = assembled, 1 = fully exploded along sensor +z. Eased by the caller. */
  setExplode(t: number): void
  /** Empty objects parented inside the model for annotation leader lines. */
  anchors: {
    lid: THREE.Object3D
    datum: THREE.Object3D
    accelerometer: THREE.Object3D
    gyroscope: THREE.Object3D
    board: THREE.Object3D
    seal: THREE.Object3D
    base: THREE.Object3D
    connector: THREE.Object3D
    antenna: THREE.Object3D
  }
  /** Half extents of the assembled body in sensor axes, in scene units. */
  halfExtents: THREE.Vector3
  dispose(): void
}

// Principal dimensions in scene units.
const BODY = 2.3
const BODY_R = 0.45
const Z_BOTTOM = -1.2
const FLANGE_TOP = -0.82
const FLANGE_Y = 3.2
const WALL_TOP = 0.92
const LID_BOTTOM = 0.95
const LID_TOP = 1.2
const LID = 2.26
const LID_R = 0.41
const SCREW = 1.82
const SEAT = 1.01
const CAVITY = 1.95
const BOSS_R = 0.45
const FLOOR = -0.6
const BOARD_BOTTOM = 0.2
const BOARD_TOP = 0.36
const CONNECTOR_Z = 0.1
const DATA_Y = 0.95
const ANTENNA_Y = -1.05

// Travel of each part group along sensor +z at full explosion, and when it starts moving.
const TRAVEL = { screws: 2.87, lid: 1.8, seal: 1.22, board: 0.75, base: -0.9 }
const START = { screws: 0, lid: 0.07, seal: 0.14, board: 0.2, base: 0 }

type Loop = THREE.Vector2[]
type Profile = [number, number][]

const TAU = Math.PI * 2

/** Counter clockwise rounded rectangle centred on the origin. */
function roundedRect(hx: number, hy: number, r: number, segments: number): Loop {
  const points: Loop = []
  const corners = [[hx - r, hy - r, 0], [-hx + r, hy - r, 1], [-hx + r, -hy + r, 2], [hx - r, -hy + r, 3]]
  for (const [cx, cy, quarter] of corners) {
    for (let i = 0; i <= segments; i++) {
      const a = (quarter + i / segments) * (Math.PI / 2)
      points.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)))
    }
  }
  return points
}

function circle(cx: number, cy: number, r: number, segments: number, phase = 0): Loop {
  const points: Loop = []
  for (let i = 0; i < segments; i++) {
    const a = phase + (i / segments) * TAU
    points.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)))
  }
  return points
}

/** Slot with rounded ends along x. */
function slot(cx: number, cy: number, half: number, r: number, segments: number): Loop {
  const points: Loop = []
  for (let i = 0; i <= segments; i++) {
    const a = -Math.PI / 2 + (i / segments) * Math.PI
    points.push(new THREE.Vector2(cx + half + r * Math.cos(a), cy + r * Math.sin(a)))
  }
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI / 2 + (i / segments) * Math.PI
    points.push(new THREE.Vector2(cx - half + r * Math.cos(a), cy + r * Math.sin(a)))
  }
  return points
}

/**
 * Square pocket of half width `h` whose corners are relieved by round screw
 * bosses of radius `r` centred at (+-c, +-c). Counter clockwise.
 */
function pocket(h: number, c: number, r: number, segments: number): Loop {
  const d = h - c
  const dy = Math.sqrt(r * r - d * d)
  const start = Math.atan2(-dy, d)
  const sweep = TAU - (Math.atan2(d, -dy) - start)
  const corner: Loop = []
  for (let i = 0; i <= segments; i++) {
    const a = start - (sweep * i) / segments
    corner.push(new THREE.Vector2(c + r * Math.cos(a), c + r * Math.sin(a)))
  }
  const points: Loop = []
  for (let quarter = 0; quarter < 4; quarter++) {
    for (const p of corner) {
      let { x, y } = p
      for (let i = 0; i < quarter; i++) [x, y] = [-y, x]
      points.push(new THREE.Vector2(x, y))
    }
  }
  return points
}

function build(positions: number[], uvs: number[], crease = Math.PI / 6) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  return toCreasedNormals(geometry, crease)
}

/**
 * Wall between loop `a` at height `za` and loop `b` at height `zb`. With counter
 * clockwise loops the faces point outwards when zb > za and inwards when zb < za.
 */
function ribbon(a: Loop, za: number, b: Loop, zb: number) {
  const positions: number[] = []
  const uvs: number[] = []
  let u = 0
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length
    const length = a[i].distanceTo(a[j])
    if (length < 1e-6 && b[i].distanceTo(b[j]) < 1e-6) continue
    positions.push(
      a[i].x, a[i].y, za, a[j].x, a[j].y, za, b[j].x, b[j].y, zb,
      a[i].x, a[i].y, za, b[j].x, b[j].y, zb, b[i].x, b[i].y, zb
    )
    uvs.push(u, za, u + length, za, u + length, zb, u, za, u + length, zb, u, zb)
    u += length
  }
  return build(positions, uvs)
}

/** Flat face bounded by `outer` with `holes`, at height z, facing up or down. */
function cap(outer: Loop, holes: Loop[], z: number, up = true) {
  const shape = new THREE.Shape(outer)
  for (const hole of holes) shape.holes.push(new THREE.Path(hole))
  const indexed = new THREE.ShapeGeometry(shape)
  const geometry = indexed.toNonIndexed()
  indexed.dispose()
  geometry.translate(0, 0, z)
  if (!up) {
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = geometry.getAttribute(name) as THREE.BufferAttribute
      const size = attribute.itemSize
      const array = attribute.array as Float32Array
      for (let t = 0; t < attribute.count; t += 3) {
        for (let k = 0; k < size; k++) {
          const b = (t + 1) * size + k, c = (t + 2) * size + k
          const swap = array[b]
          array[b] = array[c]
          array[c] = swap
        }
      }
      if (name === 'normal') for (let i = 2; i < array.length; i += 3) array[i] = -1
    }
  }
  return geometry
}

/**
 * Surface of revolution about +z. List the profile as [radius, z] pairs running
 * up the outside, inwards across the top and down any bore so faces point outwards.
 * `knurl` pulls every other meridian inwards to cut straight knurling.
 */
function revolve(profile: Profile, segments: number, knurl = 0) {
  const positions: number[] = []
  const uvs: number[] = []
  let v = 0
  const point = (r: number, j: number, z: number) => {
    const a = (j / segments) * TAU
    const radius = r > 1e-6 && knurl && j % 2 ? r - knurl : r
    positions.push(radius * Math.cos(a), radius * Math.sin(a), z)
  }
  for (let k = 0; k < profile.length - 1; k++) {
    const [r0, z0] = profile[k]
    const [r1, z1] = profile[k + 1]
    const length = Math.hypot(r1 - r0, z1 - z0)
    for (let j = 0; j < segments; j++) {
      const u0 = j / segments, u1 = (j + 1) / segments
      if (r0 > 1e-6) {
        point(r0, j, z0); point(r0, j + 1, z0); point(r1, j + 1, z1)
        uvs.push(u0, v, u1, v, u1, v + length)
      }
      if (r1 > 1e-6) {
        point(r0, j, z0); point(r1, j + 1, z1); point(r1, j, z1)
        uvs.push(u0, v, u1, v + length, u0, v + length)
      }
    }
    v += length
  }
  return build(positions, uvs)
}

/** Box with softened edges, centred on (x, y) with its underside at z. */
function block(w: number, d: number, h: number, x: number, y: number, z: number, radius = 0.02, segments = 2) {
  const safe = Math.min(radius, Math.min(w, d, h) * 0.45)
  const rounded = new RoundedBoxGeometry(w, d, h, segments, safe)
  const geometry = rounded.index ? rounded.toNonIndexed() : rounded
  if (geometry !== rounded) rounded.dispose()
  geometry.translate(x, y, z + h / 2)
  return geometry
}

function merge(list: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(list, false)
  for (const geometry of list) geometry.dispose()
  return merged
}

/** The whole unit in one go. */
export function createImuModel(quality: ImuQuality): ImuModel {
  const steps = imuModel(quality)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/** The same unit, built in short steps with a `pause` between them, so that the page can still scroll meanwhile. */
export async function buildImuModel(quality: ImuQuality, pause: () => Promise<void>): Promise<ImuModel> {
  const steps = imuModel(quality)
  let step = steps.next()
  while (!step.done) {
    await pause()
    step = steps.next()
  }
  return step.value
}

function* imuModel(quality: ImuQuality): Steps<ImuModel> {
  const high = quality === 'high'
  const arc = high ? 10 : 5
  const round = high ? 32 : 16
  const turn = high ? 48 : 24

  const materials = yield* createImuMaterials({
    quality,
    lidSize: LID * 2,
    screwOffset: SCREW,
    boardSpan: 3.9,
    rear: { width: 3.8, height: 0.16, marks: [{ text: 'DATA', at: (1.9 - DATA_Y) / 3.8 }, { text: 'ANT', at: (1.9 - ANTENNA_Y) / 3.8 }] }
  })
  const geometries: THREE.BufferGeometry[] = []

  const root = new THREE.Group()
  root.name = 'imu'
  const groups = {
    base: new THREE.Group(), board: new THREE.Group(), seal: new THREE.Group(),
    lid: new THREE.Group(), screws: new THREE.Group()
  }
  for (const [name, group] of Object.entries(groups)) {
    group.name = name
    root.add(group)
  }

  function mesh(parent: THREE.Object3D, list: THREE.BufferGeometry[], material: THREE.Material, shadow = true) {
    const geometry = list.length === 1 ? list[0] : merge(list)
    geometries.push(geometry)
    const object = new THREE.Mesh(geometry, material)
    if (shadow) {
      object.castShadow = high
      object.receiveShadow = high
      object.layers.enable(SHADOW_LAYER)
    }
    parent.add(object)
    return object
  }
  const anchor = (parent: THREE.Object3D, x: number, y: number, z: number, name: string) => {
    const object = new THREE.Object3D()
    object.name = name
    object.position.set(x, y, z)
    parent.add(object)
    return object
  }
  const screwSpots: [number, number][] = [[SCREW, SCREW], [-SCREW, SCREW], [-SCREW, -SCREW], [SCREW, -SCREW]]

  yield
  // ----------------------------------------------------------------- base
  {
    const chamfer = 0.04
    const flange = roundedRect(BODY, FLANGE_Y, 0.5, arc)
    const flangeInset = roundedRect(BODY - chamfer, FLANGE_Y - chamfer, 0.5 - chamfer, arc)
    const holeX = 1.55, holeY = 2.74
    const mounts: [number, number][] = [[holeX, holeY], [-holeX, holeY], [-holeX, -holeY], [holeX, -holeY]]
    const dowel = circle(0, holeY + 0.02, 0.1, round / 2)
    const key = slot(0, -holeY - 0.02, 0.13, 0.1, round / 4)
    const sinks = mounts.map(([x, y]) => circle(x, y, 0.3, round))
    const bores = mounts.map(([x, y]) => circle(x, y, 0.17, round))

    const outer = roundedRect(BODY, BODY, BODY_R, arc)
    const edge = 0.05
    const outerInset = roundedRect(BODY - edge, BODY - edge, BODY_R - edge, arc)
    const cavity = pocket(CAVITY, SCREW, BOSS_R, arc + 2)
    const taps = screwSpots.map(([x, y]) => circle(x, y, 0.085, round / 2))
    const tapDepth = 0.45

    // Anodised surfaces.
    mesh(groups.base, [
      cap(flangeInset, [...sinks, dowel, key], FLANGE_TOP),
      cap(flangeInset, [...bores, dowel, key], Z_BOTTOM, false),
      ribbon(flange, Z_BOTTOM + chamfer, flange, FLANGE_TOP - chamfer),
      ribbon(dowel, FLANGE_TOP, dowel, Z_BOTTOM),
      ribbon(key, FLANGE_TOP, key, Z_BOTTOM),
      ribbon(outer, FLANGE_TOP, outer, WALL_TOP - edge),
      cap(outerInset, [cavity, ...taps], WALL_TOP),
      ribbon(cavity, WALL_TOP, cavity, FLOOR)
    ], materials.body)

    // Bright cut edges and countersinks.
    const sinkLining = mounts.map(([x, y]) =>
      revolve([[0.3, FLANGE_TOP], [0.17, FLANGE_TOP - 0.13], [0.17, Z_BOTTOM]], round).translate(x, y, 0))
    mesh(groups.base, [
      ribbon(flange, FLANGE_TOP - chamfer, flangeInset, FLANGE_TOP),
      ribbon(flangeInset, Z_BOTTOM, flange, Z_BOTTOM + chamfer),
      ribbon(outer, WALL_TOP - edge, outerInset, WALL_TOP),
      ...sinkLining
    ], materials.machined)

    // Pocket floor and board standoffs.
    const { mounts: posts } = boardLayout()
    mesh(groups.base, [
      cap(cavity, [], FLOOR),
      ...posts.map(([x, y]) => revolve([
        [0.17, FLOOR], [0.17, FLOOR + 0.05], [0.12, FLOOR + 0.09], [0.12, BOARD_BOTTOM], [0.04, BOARD_BOTTOM]
      ], round / 2).translate(x, y, 0))
    ], materials.milled)

    // Tapped holes for the lid screws.
    mesh(groups.base, [
      ...taps.map(loop => ribbon(loop, WALL_TOP, loop, tapDepth)),
      ...taps.map(loop => cap(loop, [], tapDepth))
    ], materials.cavity, false)

    // Connector legends on the rear face. Plane x runs along sensor -y and plane y along sensor +z.
    const legend = new THREE.PlaneGeometry(3.8, 0.16)
    legend.applyMatrix4(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)
    ))
    legend.translate(-BODY - 0.003, 0, WALL_TOP - 0.13)
    mesh(groups.base, [legend], materials.rearMarks, false)

    // A small breather vent on the right hand face.
    const vent = [
      revolve([[0.2, 0], [0.2, 0.035], [0.17, 0.055], [0.11, 0.055], [0.11, 0.02]], round / 2),
    ].map(g => g.rotateX(Math.PI / 2).translate(1.35, -BODY, 0.3))
    mesh(groups.base, vent, materials.chrome)
    mesh(groups.base, [revolve([[0.11, 0.02], [0, 0.02]], round / 2).rotateX(Math.PI / 2).translate(1.35, -BODY, 0.3)],
      materials.elastomer, false)
  }

  yield
  // ----------------------------------------------------------- connectors
  // Each connector is built along +z from the panel face, then turned to point along sensor -x.
  const mount = (geometry: THREE.BufferGeometry, y: number) =>
    geometry.rotateY(-Math.PI / 2).translate(-BODY, y, CONNECTOR_Z)
  {
    const fine = high ? 72 : 36
    // Circular multi pin connector.
    mesh(groups.base, [
      revolve([[0.5, 0], [0.6, 0], [0.6, 0.1], [0.555, 0.14], [0.47, 0.14]], 6).rotateZ(Math.PI / 6),
      revolve([[0.47, 0.14], [0.47, 0.25], [0.455, 0.265]], turn),
      revolve([[0.455, 0.365], [0.475, 0.385], [0.475, 0.675], [0.455, 0.695]], fine, 0.02),
      revolve([[0.455, 0.695], [0.42, 0.72], [0.42, 0.855], [0.4, 0.88], [0.335, 0.88], [0.335, 0.6]], turn),
      block(0.07, 0.08, 0.24, 0.31, 0, 0.61, 0.008, 1)
    ].map(g => mount(g, DATA_Y)), materials.chrome)
    mesh(groups.base, [
      mount(revolve([[0.455, 0.265], [0.492, 0.278], [0.492, 0.352], [0.455, 0.365]], turn), DATA_Y)
    ], materials.collar)
    mesh(groups.base, [mount(revolve([[0.335, 0.6], [0, 0.6]], turn), DATA_Y)], materials.insulator, false)
    const pins: THREE.BufferGeometry[] = []
    const pin = () => revolve([[0.034, 0.6], [0.034, 0.775], [0.02, 0.8], [0, 0.8]], high ? 12 : 8)
    pins.push(pin())
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6
      pins.push(pin().translate(0.185 * Math.cos(a), 0.185 * Math.sin(a), 0))
    }

    // Coaxial antenna connector.
    const thread: Profile = []
    for (let i = 0; i <= 26; i++) thread.push([i % 2 ? 0.262 : 0.237, 0.18 + i * 0.02])
    mesh(groups.base, [
      ...pins.map(g => mount(g, DATA_Y)),
      ...[
        revolve([[0.37, 0.03], [0.4, 0.055], [0.4, 0.15], [0.365, 0.18], [0.262, 0.18]], 6),
        revolve([...thread, [0.225, 0.74], [0.19, 0.74], [0.19, 0.66]], turn / 2),
        revolve([[0.052, 0.66], [0.052, 0.715], [0.028, 0.715], [0.028, 0.65]], high ? 16 : 8)
      ].map(g => mount(g, ANTENNA_Y))
    ], materials.gold)
    mesh(groups.base, [mount(revolve([[0.44, 0], [0.44, 0.03], [0.3, 0.03]], turn / 2), ANTENNA_Y)], materials.tin)
    mesh(groups.base, [mount(revolve([[0.19, 0.66], [0.052, 0.66]], turn / 2), ANTENNA_Y)], materials.ptfe, false)
  }

  yield
  // ---------------------------------------------------------------- board
  let accelTop = BOARD_TOP
  let gyroTop = BOARD_TOP
  const { parts, mounts: boardMounts } = boardLayout()
  const accelPart = parts.find(p => p.kind === 'accel')!
  const corePart = parts.find(p => p.kind === 'core')!
  {
    const outline = pocket(CAVITY - 0.05, SCREW, BOSS_R + 0.05, arc + 2)
    mesh(groups.board, [cap(outline, [], BOARD_TOP)], materials.board)
    mesh(groups.board, [
      cap(outline, [], BOARD_BOTTOM, false),
      ribbon(outline, BOARD_BOTTOM, outline, BOARD_TOP)
    ], materials.boardEdge)

    const by = (kind: string) => parts.filter(p => p.kind === kind)
    const blocks = (kind: string, radius: number) =>
      by(kind).map(p => block(p.w, p.d, p.h, p.x, p.y, BOARD_TOP, radius, radius > 0.012 ? 2 : 1))

    // Hermetic ceramic package with a gold lid, built flat then placed on a face.
    const packageParts = (size: number) => ({
      body: block(size, size, 0.07, 0, 0, 0, 0.012, 1),
      lid: block(size * 0.74, size * 0.74, 0.028, 0, 0, 0.07, 0.008, 1)
    })
    const ceramics: THREE.BufferGeometry[] = []
    const lids: THREE.BufferGeometry[] = []
    const place = (size: number, transform: (g: THREE.BufferGeometry) => THREE.BufferGeometry) => {
      const pack = packageParts(size)
      ceramics.push(transform(pack.body))
      lids.push(transform(pack.lid))
    }
    // Accelerometer: one flat three axis package.
    place(accelPart.w, g => g.translate(accelPart.x, accelPart.y, BOARD_TOP))
    accelTop = BOARD_TOP + 0.098
    // Gyroscopes: three single axis packages on orthogonal faces of a machined block.
    const { x: cx, y: cy, w: cw, d: cd, h: ch } = corePart
    const side = Math.min(cw, ch) * 0.78
    place(cw * 0.7, g => g.translate(cx, cy, BOARD_TOP + ch))
    place(side, g => g.rotateY(-Math.PI / 2).translate(cx - cw / 2, cy, BOARD_TOP + ch / 2))
    place(side, g => g.rotateX(Math.PI / 2).translate(cx, cy - cd / 2, BOARD_TOP + ch / 2))
    gyroTop = BOARD_TOP + ch + 0.098

    mesh(groups.board, blocks('core', 0.035), materials.milled)
    mesh(groups.board, ceramics, materials.ceramic)

    // Header pins reaching towards the rear connector, and the board screws.
    const header = by('header')[0]
    const leads: THREE.BufferGeometry[] = []
    for (let i = 0; i < 8; i++) {
      const y = header.y - header.d / 2 + (header.d * (i + 0.5)) / 8
      leads.push(block(0.2, 0.034, 0.034, header.x - header.w / 2 - 0.06, y, BOARD_TOP + 0.14, 0.006, 1))
      leads.push(block(0.12, 0.04, 0.02, header.x + header.w / 2 + 0.07, y, BOARD_TOP, 0.004, 1))
    }
    mesh(groups.board, [...lids, ...leads], materials.gold)
    mesh(groups.board, [...blocks('shield', 0.03), ...blocks('crystal', 0.025)], materials.tin)
    mesh(groups.board, [...blocks('header', 0.02), ...blocks('chip', 0.012), ...blocks('regulator', 0.012)], materials.plastic)
    mesh(groups.board, blocks('tantalum', 0.015), materials.tantalum)
    mesh(groups.board, by('passive').map(p => {
      const g = new THREE.BoxGeometry(p.w, p.d, p.h).toNonIndexed()
      return g.translate(p.x, p.y, BOARD_TOP + p.h / 2)
    }), materials.passive, false)
    mesh(groups.board, boardMounts.map(([x, y]) =>
      revolve([[0.1, BOARD_TOP], [0.1, BOARD_TOP + 0.035], [0.07, BOARD_TOP + 0.06], [0, BOARD_TOP + 0.06]], round / 2)
        .translate(x, y, 0)), materials.chrome)
  }

  yield
  // ----------------------------------------------------------------- seal
  {
    const outer = roundedRect(2.2, 2.2, 0.37, arc)
    const inner = pocket(CAVITY + 0.04, SCREW, BOSS_R - 0.04, arc + 2)
    const holes = screwSpots.map(([x, y]) => circle(x, y, 0.12, round / 2))
    mesh(groups.seal, [
      cap(outer, [inner, ...holes], LID_BOTTOM),
      cap(outer, [inner, ...holes], WALL_TOP, false),
      ribbon(outer, WALL_TOP, outer, LID_BOTTOM),
      ribbon(inner, LID_BOTTOM, inner, WALL_TOP),
      ...holes.map(loop => ribbon(loop, LID_BOTTOM, loop, WALL_TOP))
    ], materials.elastomer)
  }

  // ------------------------------------------------------------------ lid
  {
    const edge = 0.035
    const outer = roundedRect(LID, LID, LID_R, arc)
    const inset = roundedRect(LID - edge, LID - edge, LID_R - edge, arc)
    const bores = screwSpots.map(([x, y]) => circle(x, y, 0.27, round))
    const shanks = screwSpots.map(([x, y]) => circle(x, y, 0.1, round / 2))
    mesh(groups.lid, [cap(inset, bores, LID_TOP)], materials.lid)
    mesh(groups.lid, [
      ribbon(outer, LID_BOTTOM, outer, LID_TOP - edge),
      cap(outer, shanks, LID_BOTTOM, false),
      ...screwSpots.map(([x, y]) =>
        revolve([[0.25, LID_TOP - 0.02], [0.25, SEAT], [0.1, SEAT], [0.1, LID_BOTTOM]], round).translate(x, y, 0))
    ], materials.body)
    mesh(groups.lid, [
      ribbon(outer, LID_TOP - edge, inset, LID_TOP),
      ...screwSpots.map(([x, y]) => revolve([[0.27, LID_TOP], [0.25, LID_TOP - 0.02]], round).translate(x, y, 0))
    ], materials.machined)

    // Engraved markings. The label reads with +x up and +y to the left.
    const label = new THREE.PlaneGeometry(LID * 2, LID * 2)
    label.rotateZ(-Math.PI / 2)
    label.translate(0, 0, LID_TOP + 0.002)
    mesh(groups.lid, [label], materials.lidMarks, false)
  }

  yield
  // --------------------------------------------------------------- screws
  {
    const head = 0.18
    const socket = circle(0, 0, 0.112, 6)
    const rim = circle(0, 0, 0.184, round)
    const thread: Profile = []
    for (let i = 0; i <= 16; i++) thread.push([i % 2 ? 0.068 : 0.086, -0.62 + i * 0.03])
    const screw = () => merge([
      revolve([[0, -0.62], ...thread, [0.086, -0.1], [0.086, 0], [0.19, 0], [0.2, 0.01], [0.2, head - 0.025], [0.184, head]], round),
      cap(rim, [socket], head),
      ribbon(socket, head, socket, head - 0.11),
      cap(socket, [], head - 0.11)
    ])
    screwSpots.forEach(([x, y], i) => {
      const geometry = screw().rotateZ(0.6 + i * 1.9).translate(x, y, SEAT)
      geometries.push(geometry)
      const object = new THREE.Mesh(geometry, materials.screw)
      object.castShadow = high
      object.receiveShadow = high
      object.layers.enable(SHADOW_LAYER)
      groups.screws.add(object)
    })
  }

  const anchors: ImuModel['anchors'] = {
    lid: anchor(groups.lid, 0, 0, LID_TOP, 'anchor-lid'),
    datum: anchor(groups.lid, 0, 0, LID_TOP + 0.01, 'anchor-datum'),
    accelerometer: anchor(groups.board, accelPart.x, accelPart.y, accelTop, 'anchor-accelerometer'),
    gyroscope: anchor(groups.board, corePart.x, corePart.y, gyroTop, 'anchor-gyroscope'),
    board: anchor(groups.board, 0.95, -1.72, BOARD_TOP, 'anchor-board'),
    seal: anchor(groups.seal, 0, -2.1, LID_BOTTOM, 'anchor-seal'),
    base: anchor(groups.base, 0, -BODY, -0.1, 'anchor-base'),
    connector: anchor(groups.base, -BODY - 0.88, DATA_Y, CONNECTOR_Z, 'anchor-connector'),
    antenna: anchor(groups.base, -BODY - 0.74, ANTENNA_Y, CONNECTOR_Z, 'anchor-antenna')
  }

  const names = Object.keys(groups) as (keyof typeof groups)[]
  function setExplode(t: number) {
    const amount = Math.min(1, Math.max(0, t))
    for (const name of names) {
      const local = Math.min(1, Math.max(0, (amount - START[name]) / (1 - START[name])))
      groups[name].position.z = TRAVEL[name] * local
    }
  }

  return {
    root,
    setExplode,
    anchors,
    halfExtents: new THREE.Vector3(BODY, BODY, -Z_BOTTOM),
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      materials.dispose()
      root.removeFromParent()
    }
  }
}
