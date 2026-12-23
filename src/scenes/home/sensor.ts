// The sensor act. A conceptual IMU the size of a matchbox stands on the night
// apron like a building. In the first beat the reader turns it. In the second it
// opens and its parts hang in the light, drawn a second time by their shadows.
//
// One unit is ten millimetres here, so the lamps stand sixty units away. The camera
// looks along +y. The sensor stands in a mount that is turned about z, and the
// orientation maths of src/sim works in the frame of that mount.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { buildImuModel } from '../imu/model.ts'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps } from '../rig/lamps.ts'
import { glyphShapes } from '../rig/letters.ts'
import { approach, CONCRETE, lerp, ramp, seeded } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'
import * as o from '../../sim/orientation.ts'

/** A part of the window in CSS pixels. */
export type Area = [left: number, top: number, right: number, bottom: number]
export type SensorPoint = 'x' | 'y' | 'z' | 'f' | 'lid' | 'seal' | 'gyroscope' | 'accelerometer' | 'base' | 'connector'

export interface SensorSet extends StageSet {
  /** Orientation on screen, sensor to world. */
  orientation(): o.Quat
  /** Turns the sensor by degrees: yaw about the vertical, pitch about the line across the picture, roll about the line of sight. */
  nudge(yaw: number, pitch: number, roll: number): void
  /** Eases back to the reference orientation. */
  reset(): void
  /** Dragging. Distances in CSS pixels, time in seconds. */
  grab(): void
  drag(dx: number, dy: number, dt: number): void
  release(coast: boolean): void
  /** Follows a real sensor instead of the hand: its orientation, with yaw 0 straight into the picture, and the force it feels in m/s². `null` lets go of it. */
  follow(reading: { q: o.Quat; f: o.Vec3 } | null): void
  /** Raises or lowers the painted rods. */
  show(what: 'axes' | 'force', on: boolean): void
  /** The page tells which part of the window its words, angles and controls leave free, for the closed and for the open housing. */
  room: ((open: boolean) => Area) | null
  /** World positions for labels, refreshed with every frame. */
  readonly points: Readonly<Record<SensorPoint, THREE.Vector3>>
  /** How far the rods are out, how far the housing is open, and which tips are in sight and not behind the housing. 0 to 1. */
  readonly state: Readonly<{ axes: number; force: number; open: number; seen: Readonly<Record<'x' | 'y' | 'z', number>> }>
}

// Measures of the model in src/scenes/imu/model.ts.
const FOOT = 1.2, LID_TOP = 1.2, LID_SIZE = 4.52, WALL = 2.3
/** Heading of the mount in degrees. The connectors face the blue lamp, the long side the yellow one. */
const HEADING = 38
const RAD = Math.PI / 180
/** Lengths of the rods: x and y, z, a specific force of one g. A stronger force makes the white rod longer, up to `LONGEST` times. */
const REACH = 3.2, RISE = 2.9, FORCE = 3.6, LONGEST = 1.7
const UP: o.Vec3 = [0, 0, 1]
/** Turns the x axis straight into the picture. */
const AHEAD = o.fromAxisAngle(UP, (90 - HEADING) * RAD)
/** Foot of the white rod at rest, on the lid. */
const JOINT: o.Vec3 = [0.1, -0.95, LID_TOP]

const paint = (r: number, g: number, b: number, roughness = 0.38) =>
  new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace), roughness, metalness: 0 })

function sheet(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  return { canvas, ctx: canvas.getContext('2d')! }
}

/** Wear of the lid in separate colour channels: red the engraving, green the scratches, blue the smudges. */
function lidDetail(marks: THREE.Texture, high: boolean) {
  const size = high ? 2048 : 1024, unit = size / 2048
  const { canvas, ctx } = sheet(size)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'lighter'
  const { canvas: cut, ctx: pen } = sheet(size)
  pen.drawImage(marks.image as HTMLCanvasElement, 0, 0, size, size)
  pen.globalCompositeOperation = 'source-in'
  pen.fillStyle = '#f00'
  pen.fillRect(0, 0, size, size)
  ctx.drawImage(cut, 0, 0)

  const random = seeded(2024)
  const scratch = (x: number, y: number, angle: number, length: number, width: number, strength: number, bend: number) => {
    ctx.lineWidth = width * unit
    ctx.strokeStyle = `rgba(0,255,0,${strength.toFixed(3)})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    const mx = x + Math.cos(angle) * length / 2 - Math.sin(angle) * bend, my = y + Math.sin(angle) * length / 2 + Math.cos(angle) * bend
    ctx.quadraticCurveTo(mx, my, x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    ctx.stroke()
  }
  for (let i = 0; i < 900; i++) scratch(random() * size, random() * size, 1.571 + (random() - 0.5) * 0.12, (60 + random() * 500) * unit, 0.8 + random() * 0.6, 0.08 + random() * 0.22, 0)
  for (let i = 0; i < 150; i++) scratch(random() * size, random() * size, random() * 6.283, (30 + random() ** 2 * 520) * unit, 0.9 + random() * 0.9, 0.2 + random() * 0.6, (random() - 0.5) * 120 * unit)
  for (let i = 0; i < 9; i++) scratch(random() * size, random() * size, random() * 6.283, (160 + random() * 620) * unit, 2.2, 0.95, (random() - 0.5) * 60 * unit)
  for (let i = 0; i < 26; i++) {
    const x = random() * size, y = random() * size, r = (90 + random() * 330) * unit, g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(0,0,255,${(0.12 + random() * 0.3).toFixed(3)})`)
    g.addColorStop(1, 'rgba(0,0,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = high ? 16 : 4
  return texture
}

/** Cuts the engraving and the scratches into the lid, so that their flanks catch one lamp or the other. */
function engrave(material: THREE.MeshPhysicalMaterial, detail: THREE.Texture) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uDetail = { value: detail }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLid; varying vec3 vLidX, vLidY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLid = vec2(0.5 - position.y / ${LID_SIZE.toFixed(3)}, 0.5 + position.x / ${LID_SIZE.toFixed(3)});
        vLidX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0)); vLidY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec2 vLid; varying vec3 vLidX, vLidY; uniform sampler2D uDetail;
        // The next smaller copy of the drawing has soft edges. They become the flanks of the grooves.
        float depthAt(vec2 at) { return texture2D(uDetail, at, 1.2).r * 0.02 + texture2D(uDetail, at).g * 0.0035; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 wear = texture2D(uDetail, vLid).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8), clamp(wear.g * 0.3, 0.0, 1.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015), smoothstep(0.3, 0.8, wear.r));`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + wear.b * 0.22 + wear.r * 0.2, 0.05, 1.0);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          float e = 1.0 / 2048.0;
          vec2 slope = vec2(depthAt(vLid + vec2(e, 0.0)) - depthAt(vLid - vec2(e, 0.0)), depthAt(vLid + vec2(0.0, e)) - depthAt(vLid - vec2(0.0, e))) / (2.0 * e * ${LID_SIZE.toFixed(3)});
          normal = normalize(normal + vLidX * slope.y - vLidY * slope.x);
        }`)
  }
}

/** Weathering at the scale of a facade: faint streaks down the walls, and less light where the wall meets the flange. */
function weather(material: THREE.MeshPhysicalMaterial, streaks: THREE.Texture) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uStreaks = { value: streaks }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt, vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vFace = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt, vFace; uniform sampler2D uStreaks;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          float wall = 1.0 - smoothstep(0.3, 0.7, abs(vFace.z));
          float along = abs(vFace.x) > abs(vFace.y) ? vAt.y : vAt.x;
          float run = (texture2D(uStreaks, vec2(along * 0.12, vAt.z * 0.045)).g - 0.72) / 0.28;
          float cloud = (texture2D(uStreaks, vAt.xy * 0.31 + vAt.z * 0.23).g - 0.72) / 0.28;
          diffuseColor.rgb *= 1.0 - wall * 0.34 * smoothstep(0.35, 0.9, run) - 0.16 * smoothstep(0.4, 0.8, cloud);
          diffuseColor.rgb *= mix(0.8, 1.06, smoothstep(-0.9, 1.0, vAt.z));
          float reach = max(abs(vAt.x), abs(vAt.y)) - 2.3;
          float corner = vAt.z > -0.8 ? (vAt.z + 0.82) * wall + (1.0 - wall) * 4.0 : (vAt.z > -0.86 && vFace.z > 0.7 ? max(reach, 0.0) : 4.0);
          diffuseColor.rgb *= 1.0 - 0.5 * exp(-corner * 7.0);
        }`)
  }
}

/** A plate on the long side with the name cut through it. */
function namePlate(material: THREE.Material) {
  const height = 0.92, depth = 0.075, bevel = 0.014, scale = height / 800
  const shape = new THREE.Shape()
  const x0 = -1.78, x1 = 1.78, z0 = -0.66, z1 = 0.74, r = 0.09
  shape.moveTo(x0 + r, z0)
  shape.lineTo(x1 - r, z0); shape.quadraticCurveTo(x1, z0, x1, z0 + r)
  shape.lineTo(x1, z1 - r); shape.quadraticCurveTo(x1, z1, x1 - r, z1)
  shape.lineTo(x0 + r, z1); shape.quadraticCurveTo(x0, z1, x0, z1 - r)
  shape.lineTo(x0, z0 + r); shape.quadraticCurveTo(x0, z0, x0 + r, z0)
  let pen = -1.62
  for (const [char, advance] of [['I', 230], ['M', 745], ['U', 487]] as const) {
    for (const outline of glyphShapes(char)) shape.holes.push(new THREE.Path(outline.getPoints(10).map(p => new THREE.Vector2(pen + p.x * scale, -0.42 + p.y * scale)).reverse()))
    pen += advance * scale + 0.05
  }
  shape.holes.push(new THREE.Path(Array.from({ length: 40 }, (_, i) => new THREE.Vector2(1.35 + Math.cos(-i / 40 * Math.PI * 2) * 0.25, 0.3 + Math.sin(-i / 40 * Math.PI * 2) * 0.25))))
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 6 })
  // Drawn flat with x along the wall and y up. Stood up, its front faces -y.
  geometry.rotateX(Math.PI / 2)
  geometry.translate(0, -WALL, 0)
  return new THREE.Mesh(geometry, material)
}

/** A painted rod with a cone, along +z. Its length can change without squeezing the cone. */
function rod(material: THREE.Material, length: number, radius: number) {
  const group = new THREE.Group(), head = radius * 6.4
  // The shadow of a cone starts at its front. From its back it would be too close to the shaft and break up into dots.
  const pointed = material.clone()
  pointed.shadowSide = THREE.FrontSide
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 28).rotateX(Math.PI / 2).translate(0, 0, 0.5), material)
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.5, head, 36).rotateX(Math.PI / 2).translate(0, 0, head / 2), pointed)
  group.add(shaft, tip)
  let now = length
  return {
    group, tip,
    /** `k` is the length as a share of the full one. At 0 the rod is drawn in. */
    extend(k: number) {
      group.visible = k > 0.004
      const size = Math.max(0.001, ramp(k, 0, 0.3))
      now = length * k
      shaft.scale.z = tip.position.z = Math.max(0.001, now - head * size)
      tip.scale.setScalar(size)
    },
    length: () => now,
    dispose() { shaft.geometry.dispose(); tip.geometry.dispose(); pointed.dispose() }
  }
}

/** What is left of a damp night. A drop shows the lid through it. Its rim is dark towards a lamp and bright on the far side, where it gathers the light. */
function water(detail: THREE.Texture, high: boolean) {
  const material = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.7, 0.7, 0.71), roughness: 0.1, ior: 1.33 })
  material.onBeforeCompile = shader => {
    shader.uniforms.uDetail = { value: detail }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUp; varying vec2 vThrough;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUp = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));
        // The ground appears a little displaced, as seen through a lens.
        vec3 lies = (instanceMatrix * vec4(position, 1.0)).xyz, tilt = normalize(mat3(instanceMatrix) * normal);
        vec2 seen = lies.xy - tilt.xy * position.z * length(instanceMatrix[0].xyz) * 0.8;
        vThrough = vec2(0.5 - seen.y / ${LID_SIZE.toFixed(3)}, 0.5 + seen.x / ${LID_SIZE.toFixed(3)});`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUp; varying vec2 vThrough; uniform sampler2D uDetail;')
      .replace('#include <lights_physical_pars_fragment>', /* glsl */`#include <lights_physical_pars_fragment>
        void lens(const in IncidentLight lamp, const in vec3 at, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight sum) {
          vec3 before = sum.directDiffuse;
          RE_Direct_Physical(lamp, at, n, v, cn, m, sum);
          float high = dot(lamp.direction, vUp), rim = smoothstep(0.08, 0.7, 1.0 - dot(n, vUp));
          float away = -dot(n, normalize(lamp.direction - vUp * high));
          float through = high * (1.0 - 0.75 * rim * smoothstep(-0.1, 0.5, -away)) + 0.75 * rim * smoothstep(0.25, 0.95, away);
          vec3 ground = texture2D(uDetail, vThrough).rgb;
          float shade = mix(0.36 + 0.2 * ground.g, 0.012, smoothstep(0.3, 0.8, ground.r)) * mix(0.4, 1.0, smoothstep(0.0, 0.45, dot(n, v)));
          sum.directDiffuse = before + lamp.color * max(through, 0.0) * shade * RECIPROCAL_PI;
        }
        #undef RE_Direct
        #define RE_Direct lens`)
  }
  // A cap of a sphere, a little flatter than half of it. Most drops are tiny and need fewer faces.
  const edge = 1.15, cap = (around: number, up: number) => new THREE.SphereGeometry(1 / Math.sin(edge), around, up, 0, Math.PI * 2, 0, edge)
    .rotateX(Math.PI / 2).translate(0, 0, -1 / Math.tan(edge))
  const large = 0.04, caps = { large: cap(high ? 26 : 14, high ? 9 : 5), small: cap(high ? 12 : 8, 4) }
  const random = seeded(77)
  const meshes: THREE.InstancedMesh[] = []
  const spread = (areas: [count: number, w: number, y0: number, y1: number, most: number, keepOut: [number, number, number][]][], z: number) => {
    const spots: [x: number, y: number, r: number][] = []
    for (const [count, w, y0, y1, most, keepOut] of areas) for (let tries = 0, made = 0; made < count && tries < count * 30; tries++) {
      const x = (random() * 2 - 1) * w, y = lerp(y0, y1, random()), r = 0.012 + most * random() ** 5
      // Drops gather in some places and leave others dry.
      if (random() > 0.55 + 0.45 * Math.sin(x * 1.9 + 0.7) * Math.sin(y * 1.6 + 2.1)) continue
      if ([...keepOut, ...spots].some(([sx, sy, sr]) => Math.hypot(x - sx, y - sy) < (sr + r) * 1.08)) continue
      // A large drop would hide the small print of the engraving.
      if (z > 0 && r > large && x + r > -1.5 && x - r < -0.45 && y + r > -1.5 && y - r < -0.3) continue
      spots.push([x, y, r])
      made++
    }
    const drops = new THREE.Group(), m = new THREE.Matrix4(), turn = new THREE.Matrix4()
    for (const [geometry, some] of [[caps.large, spots.filter(spot => spot[2] > large)], [caps.small, spots.filter(spot => spot[2] <= large)]] as const) {
      const mesh = new THREE.InstancedMesh(geometry, material, some.length)
      some.forEach(([x, y, r], i) => {
        const stretch = 1 + (random() - 0.5) * 0.35
        m.makeScale(r * stretch, r / stretch, r * (0.75 + random() * 0.35)).premultiply(turn.makeRotationZ(random() * 6.283)).setPosition(x, y, z)
        mesh.setMatrixAt(i, m)
      })
      mesh.computeBoundingSphere()
      mesh.receiveShadow = true
      meshes.push(mesh)
      drops.add(mesh)
    }
    return drops
  }
  const corner = (a: number, b: number, r: number) => [[a, b, r], [-a, b, r], [a, -b, r], [-a, -b, r]] as [number, number, number][]
  // Clear of the screws, the feet of the rods and the name.
  const lid = spread([[high ? 380 : 150, 2.2, -2.2, 2.2, 0.095,
    [...corner(1.82, 1.82, 0.28), [0, 0, 0.32], [JOINT[0], JOINT[1], 0.3], [-0.6, -0.45, 0.2], [-0.6, -0.85, 0.2], [-0.6, -1.25, 0.2]]]], LID_TOP)
  const flange = spread([-1, 1].map(side => [high ? 70 : 24, 2.1, side * 2.36, side * 3.12, 0.07, [...corner(1.55, 2.74, 0.31), [0, side * 2.76, 0.24]]]), -0.82)
  return {
    lid, flange,
    show(on: boolean) { lid.visible = flange.visible = on },
    dispose() { for (const item of [caps.large, caps.small, material, ...meshes]) item.dispose() }
  }
}

/** Grit from the paddock. Beside a box of a few centimetres each grain is a boulder with two shadows of its own. */
function grit(high: boolean) {
  const random = seeded(58), group = new THREE.Group()
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 })
  const owned: { dispose(): void }[] = [material]
  /** A ball cut by random planes, like stone from a crusher. */
  const stone = (detail: number) => {
    const geometry = new THREE.IcosahedronGeometry(1, detail), at = geometry.attributes.position, v = new THREE.Vector3()
    const cuts = Array.from({ length: 13 }, () => ({ n: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), h: 0.55 + random() * 0.36 }))
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).normalize()
      const rough = 1 + 0.03 * Math.sin(v.x * 17 + v.y * 9) * Math.sin(v.y * 15 - v.z * 13)
      const depth = Math.min(1, ...cuts.map(({ n, h }) => { const d = v.dot(n); return d > 0.05 ? h / d : 1 }))
      v.multiplyScalar(depth * rough)
      at.setXYZ(i, v.x, v.y, v.z)
    }
    geometry.computeVertexNormals()
    owned.push(geometry)
    return geometry
  }
  // Grains lie in drifts, with bare concrete between them and none where the sensor turns.
  const drifts: [x: number, y: number, spread: number][] = [[-6.4, -4.6, 2.2], [5.6, -5.4, 1.7], [-1.2, -8.2, 2.4], [7.8, 0.6, 1.8], [-8.6, 1.5, 2], [2.6, 6.6, 2.6]]
  const place = (count: number, smallest: number, largest: number, bias: number) => {
    const list: [x: number, y: number, r: number][] = []
    for (let tries = 0; list.length < count && tries < count * 40; tries++) {
      const [cx, cy, spread] = drifts[Math.floor(random() * drifts.length)], loose = random() < 0.3
      const angle = random() * 6.283, far = loose ? 4.7 + random() * 6.5 : Math.sqrt(-2 * Math.log(1 - random() * 0.98)) * spread
      const x = (loose ? 0 : cx) + Math.cos(angle) * far, y = (loose ? 0 : cy) + Math.sin(angle) * far, r = lerp(smallest, largest, random() ** bias)
      if (Math.hypot(x, y) < 4.5 + r || Math.hypot(x, y) > 11.5 || list.some(([a, b, c]) => Math.hypot(x - a, y - b) < (c + r) * 1.1)) continue
      list.push([x, y, r])
    }
    return list
  }
  const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), pose = new THREE.Euler(), at = new THREE.Vector3(), tone = new THREE.Color(), press = new THREE.Matrix4()
  const spread = (geometry: THREE.BufferGeometry, list: [number, number, number][]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length)
    list.forEach(([x, y, r], i) => {
      turn.setFromEuler(pose.set(random() * 6.283, random() * 6.283, random() * 6.283))
      const flat = 0.62 + random() * 0.3
      // Turned first and then pressed flat, so that each grain lies on the floor.
      m.makeRotationFromQuaternion(turn).premultiply(press.makeScale(r * (0.9 + random() * 0.4), r, r * flat)).setPosition(at.set(x, y, r * flat * 0.62))
      mesh.setMatrixAt(i, m)
      // Mostly basalt, some quartz.
      const pale = random() > 0.82 ? 0.55 + random() * 0.2 : 0.12 + random() * 0.2
      mesh.setColorAt(i, tone.setRGB(pale, pale, pale * 1.02, THREE.LinearSRGBColorSpace))
    })
    mesh.castShadow = mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    owned.push(mesh)
    group.add(mesh)
  }
  for (let i = 0; i < 2; i++) spread(stone(high ? 6 : 3), place(high ? 11 : 8, 0.09, 0.27, 1.6))
  spread(stone(2), place(high ? 110 : 50, 0.022, 0.09, 1.8))
  if (high) spread(stone(1), place(320, 0.008, 0.024, 1.2))
  return { group, dispose() { for (const item of owned) item.dispose() } }
}

/** The board gets a pale solder mask, so that its parts and their two shadows show from across the apron. Gold stays, the rest turns from light on dark to dark on light. */
function paleBoard(material: THREE.MeshPhysicalMaterial) {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
      {
        vec3 drawn = pow(texture2D(map, vMapUv).rgb, vec3(1.0 / 2.2));
        float gold = clamp((drawn.r - drawn.b) * 4.25 - 0.23, 0.0, 1.0), pale = max(0.16, 0.9 - drawn.r * 1.25);
        diffuseColor.rgb = pow(mix(vec3(pale), drawn, gold), vec3(2.2));
      }`)
  }
}

/** A camera position, and the place of the subject in the window. */
interface View {
  /** The camera seen from the subject: degrees and units. */
  azimuth: number
  elevation: number
  distance: number
  /** Middle of the subject. */
  at: [number, number, number]
  /** Pixels per unit at the subject, and where its middle appears, 0 to 1 from the top left of the window. */
  scale: number
  left: number
  top: number
}

const blend = (a: View, b: View, t: number): View => {
  const mix = (x: number, y: number) => lerp(x, y, t), grow = (x: number, y: number) => x * (y / x) ** t
  return {
    azimuth: mix(a.azimuth, b.azimuth), elevation: mix(a.elevation, b.elevation), distance: grow(a.distance, b.distance),
    at: [mix(a.at[0], b.at[0]), mix(a.at[1], b.at[1]), mix(a.at[2], b.at[2])],
    scale: grow(a.scale, b.scale), left: mix(a.left, b.left), top: mix(a.top, b.top)
  }
}

/** How far the sensor reaches in the direction `d`, both in its own frame. `out` is how far its rods are out. */
function reach(d: o.Vec3, out: number) {
  const [x, y, z] = d, flat = Math.hypot(x, y)
  const parts = [
    // Flange, lid, the two connectors.
    1.8 * Math.abs(x) + 2.7 * Math.abs(y) + 0.5 * flat + Math.max(-1.2 * z, -0.82 * z),
    1.85 * (Math.abs(x) + Math.abs(y)) + 0.41 * flat + LID_TOP * z,
    -3.18 * x + 0.95 * y + 0.1 * z + 0.47 * Math.hypot(y, z),
    -3.04 * x - 1.05 * y + 0.1 * z + 0.26 * Math.hypot(y, z)
  ]
  if (out > 0.01) {
    const long = REACH * out, tall = LID_TOP + 0.1 + RISE * out, cone = 0.48, rim = 0.19
    parts.push(long * x + 1.4 * z, (long - cone) * x + 1.4 * z + rim * Math.hypot(y, z), long * y + 1.4 * z, (long - cone) * y + 1.4 * z + rim * Math.hypot(x, z), tall * z, (tall - cone) * z + rim * flat)
  }
  return Math.max(...parts)
}

/** Where a vertical line from just under the joint leaves the housing. The white rod stands there, on whichever side is up. */
function stand(up: o.Vec3): o.Vec3 {
  const from: o.Vec3 = [JOINT[0], JOINT[1], JOINT[2] - 0.22]
  const leave = (half: o.Vec3) => Math.min(...up.map((u, i) => Math.abs(u) < 1e-6 ? Infinity : ((u > 0 ? half[i] : -half[i]) - from[i]) / u))
  const at = (t: number): o.Vec3 => [from[0] + up[0] * t, from[1] + up[1] * t, from[2] + up[2] * t]
  const wall = at(leave([WALL, WALL, LID_TOP]))
  return wall[2] < -0.82 ? at(leave([WALL, 3.2, FOOT])) : wall
}

/** Room for the sensor without a page around it: the upper half of an upright window, the right side of a wide one. */
function free(width: number, height: number, open: boolean): Area {
  if (width <= height) return [width * 0.06, 104, width * (open ? 0.66 : 0.94), height * 0.52]
  return [width * 0.05 + 540, 112, width * 0.95 - (open ? 186 : 0), height - (open ? 44 : 108)]
}

export const create = async ({ renderer, quality, still, wake, pause }: SetContext): Promise<SensorSet> => {
  const high = quality === 'high'
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x000000, 45, 150)
  const camera = new THREE.PerspectiveCamera(20, 1, 1, 400)
  const air = createAir(renderer)
  await pause()
  scene.environment = air.texture
  scene.environmentIntensity = 0.45
  const floor = createFloor({ size: 700, quality, joints: 11, wet: 0.65, colour: CONCRETE.clone().multiplyScalar(1.6) })
  floor.mesh.material.envMap = air.texture
  floor.mesh.material.envMapIntensity = 0.12
  scene.add(floor.mesh)
  const lamps = createLamps(quality, { distance: 60, level: 1.1 }, { distance: 60, level: 1.1 },
    { beam: 11, radius: 1, shadow: high ? 3072 : 1024, bias: -0.00004, normalBias: high ? 0.02 : 0.07 })
  // Each lamp aims a little to its own side and lights the shadow that the other one leaves there.
  lamps.blue.target.set(-3, 0, 1.5)
  lamps.yellow.target.set(3, 0, 1.5)
  scene.add(lamps.group)
  // A weak neutral light from the camera, for the sides that neither lamp reaches once the sensor is turned.
  const fill = new THREE.DirectionalLight(0xffffff, 0)
  scene.add(fill, fill.target)

  await pause()

  // ----- The sensor -----
  const model = await buildImuModel(quality, pause)
  await pause()
  const mount = new THREE.Group()
  mount.rotation.z = HEADING * RAD
  mount.add(model.root)
  scene.add(mount)
  const group = (name: string) => model.root.getObjectByName(name)!
  const base = group('base'), board = group('board'), seal = group('seal'), lid = group('lid'), screws = group('screws')
  const piece = (parent: THREE.Object3D, index: number) => parent.children[index] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>
  const owned: { dispose(): void }[] = []
  const own = <T extends { dispose(): void }>(item: T) => { owned.push(item); return item }

  // Clear anodised aluminium instead of black, so that each side takes the colour of its lamp.
  const housing = piece(base, 0).material, top = piece(lid, 0).material
  housing.setValues({ color: new THREE.Color(0.7, 0.705, 0.715), metalness: 0.6, roughness: 0.58, shadowSide: THREE.DoubleSide })
  top.setValues({ color: new THREE.Color(0.66, 0.665, 0.675), metalness: 0.5, roughness: 0.5, anisotropy: 0, shadowSide: THREE.DoubleSide })
  piece(base, 1).material.setValues({ color: new THREE.Color(0.9, 0.9, 0.91), metalness: 0.5, roughness: 0.28 })
  piece(base, 5).material.setValues({ color: new THREE.Color(0.55, 0.56, 0.58), metalness: 0.75, roughness: 0.34 })
  // Colour belongs to the lamps. The small parts are steel, pale rubber, white and black.
  piece(base, 8).material.color.set(0x2a2c2f)
  piece(screws, 0).material.setValues({ color: new THREE.Color(0.78, 0.78, 0.8), metalness: 0.55, roughness: 0.32 })
  piece(seal, 0).material = own(paint(0.5, 0.5, 0.5, 0.75)) as THREE.MeshPhysicalMaterial
  piece(board, 0).material.setValues({ metalness: 0, roughness: 0.5 })
  paleBoard(piece(board, 0).material)
  piece(board, 1).material.color.setRGB(0.4, 0.4, 0.39)
  piece(board, 7).material.color.set(0x3a3b3d)

  const marks = piece(lid, 3)
  marks.visible = false
  const detail = own(lidDetail(marks.material.map!, high))
  engrave(top, detail)
  weather(housing, top.roughnessMap!)
  const plate = namePlate(housing)
  own(plate.geometry)
  // A dark sheet behind the plate, seen through the letters.
  const well = new THREE.Mesh(own(new THREE.PlaneGeometry(2, 1.1).rotateX(Math.PI / 2).translate(-0.75, -WALL - 0.004, 0.04)), own(paint(0.012, 0.012, 0.014, 0.7)))
  base.add(plate, well)
  // Move the origin of each screw to its own axis, so that it can turn.
  for (const child of screws.children) {
    const screw = child as THREE.Mesh
    screw.geometry.computeBoundingBox()
    const middle = screw.geometry.boundingBox!.getCenter(new THREE.Vector3())
    screw.geometry.translate(-middle.x, -middle.y, 0)
    screw.position.set(middle.x, middle.y, 0)
  }

  await pause()

  // ----- Rods -----
  const frame = new THREE.Group()
  const rods = [paint(0.8, 0.025, 0.02), paint(0.03, 0.5, 0.11), paint(0.03, 0.13, 0.95)].map((material, i) => {
    const item = rod(own(material), [REACH, REACH, RISE][i], 0.075)
    item.group.rotation.set(i === 1 ? -Math.PI / 2 : 0, i === 0 ? Math.PI / 2 : 0, 0)
    item.group.position.z = i === 2 ? 0.1 : 0.2
    frame.add(item.group)
    return item
  })
  frame.add(new THREE.Mesh(own(new RoundedBoxGeometry(0.42, 0.42, 0.36, 3, 0.05)), housing))
  const cup = new THREE.Mesh(own(new THREE.CylinderGeometry(0.23, 0.26, 0.13, 40).rotateX(Math.PI / 2)), housing)
  lid.add(frame, cup)
  const white = own(paint(0.86, 0.86, 0.84))
  const force = rod(white, FORCE, 0.09)
  force.group.add(new THREE.Mesh(own(new THREE.SphereGeometry(0.17, 32, 20)), white))
  scene.add(force.group)
  for (const root of [model.root, force.group]) root.traverse(object => {
    if (object instanceof THREE.Mesh) object.castShadow = object.receiveShadow = true
  })
  // Its front faces are in the shadow map, so a cone would shade itself.
  for (const item of [...rods, force]) item.tip.receiveShadow = false
  // Added last, because drops are too small for shadows that would show.
  const wet = own(water(detail, high))
  lid.add(wet.lid)
  base.add(wet.flange)

  await pause()
  const stones = own(grit(high))
  scene.add(stones.group)

  await pause()

  // ----- Points for the labels -----
  const names = ['x', 'y', 'z', 'f', 'lid', 'seal', 'gyroscope', 'accelerometer', 'base', 'connector'] as const
  const points = Object.fromEntries(names.map(name => [name, new THREE.Vector3()])) as Record<SensorPoint, THREE.Vector3>
  const spots: [SensorPoint, THREE.Object3D][] = [
    ['gyroscope', model.anchors.gyroscope], ['accelerometer', model.anchors.accelerometer], ['connector', model.anchors.connector]
  ]
  // These three start at the corner that is nearest to the labels.
  for (const [name, parent, x, y, z] of [['lid', lid, 2.05, -2.05, 1.08], ['seal', seal, 2.02, -2.02, 0.94], ['base', base, 2.2, -2.75, -0.95]] as const) {
    const spot = new THREE.Object3D()
    spot.position.set(x, y, z)
    parent.add(spot)
    spots.push([name, spot])
  }

  // ----- State -----
  let q = o.identity(), goal = o.identity(), shown = o.identity()
  let omega: o.Vec3 = [0, 0, 0], held = false, pull = 14
  const wanted = { axes: true, force: true }, raised = { axes: 1, force: 1 }
  const state = { axes: 0, force: 0, open: 0, seen: { x: 1, y: 1, z: 1 } }
  // A real sensor: its last reading, how long it has been followed, and how far the picture has gone over to it.
  let real: { q: o.Quat; f: o.Vec3 } | null = null, since = 0, given = 0
  /** The force that the white rod shows, in the frame of the mount. */
  let felt: o.Vec3 = [0, 0, o.G]
  // Pitch turns about the line across the picture and roll about the line of sight. Both stay put, so that opposite keys cancel.
  const across: o.Vec3 = [Math.cos(-HEADING * RAD), Math.sin(-HEADING * RAD), 0]
  const towards: o.Vec3 = [Math.cos((-90 - HEADING) * RAD), Math.sin((-90 - HEADING) * RAD), 0]
  let shortSide = 900, crown = -1
  const glance = { x: 0, y: 0 }
  const target = new THREE.Vector3(), eye = new THREE.Vector3(), lift = new THREE.Vector3(), upward = new THREE.Vector3(...UP)
  const body = new THREE.Box3(new THREE.Vector3(-WALL, -WALL, -FOOT), new THREE.Vector3(WALL, WALL, LID_TOP))
  const sight = new THREE.Ray(), hit = new THREE.Vector3(), inward = new THREE.Matrix4()
  const haze = { lamps, density: 0, reach: 60 }

  function turn(dt: number) {
    // The model comes round to a real sensor in a moment and then keeps close to it. The short delay hides the steps between two readings.
    since += dt
    const share = still ? 1 : 1 - Math.exp(-dt / (0.08 + 0.3 * Math.exp(-since / 0.3)))
    if (real) goal = o.multiply(AHEAD, real.q)
    const push = real ? o.rotate(goal, real.f) : [0, 0, o.G]
    felt = [lerp(felt[0], push[0], share), lerp(felt[1], push[1], share), lerp(felt[2], push[2], share)]
    if (real) { q = o.slerp(q, goal, share); return }
    if (held) return
    if (still) q = goal
    else if (Math.hypot(...omega) > 0.01) {
      q = goal = o.integrate(q, omega, dt)
      const fade = Math.exp(-dt / 0.42)
      omega = [omega[0] * fade, omega[1] * fade, omega[2] * fade]
    } else {
      omega = [0, 0, 0]
      q = o.angleBetween(q, goal) < 0.0006 ? goal : o.slerp(q, goal, 1 - Math.exp(-dt * pull))
    }
  }

  /** Where a line along `d` leaves the housing, in the scene. */
  const foot = (d: o.Vec3, out: THREE.Vector3) => model.root.localToWorld(out.set(...stand(o.rotateInverse(shown, d))))

  function shoot(view: View, height: number, aspect: number) {
    const a = view.azimuth * RAD, e = view.elevation * RAD, half = height / (2 * view.scale * view.distance)
    target.set(...view.at)
    camera.position.copy(eye.set(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)).multiplyScalar(view.distance)).add(target)
    camera.fov = 2 * Math.atan(half) / RAD
    camera.lookAt(target)
    // The camera always looks straight at the subject, and the frame is shifted to put it in its place.
    // Turning the camera instead would stretch the subject towards the edge, a lot in a tall window.
    camera.setViewOffset(aspect, 1, (0.5 - view.left) * aspect, 0.5 - view.top, aspect, 1)
  }

  const set: SensorSet = {
    scene, camera, points, state, haze, room: null,
    look: { exposure: 1.05, glow: 0.45, vignette: 0.4 },
    busy: () => !still,
    update({ time, dt, p, pointer, width, height, aspect }) {
      shortSide = Math.min(width, height)
      turn(dt)
      given = still ? Number(real !== null) : approach(given, Number(real !== null), 3, dt)
      // The act opens and closes on the reference orientation, whatever the reader did in between.
      shown = o.slerp(o.identity(), q, ramp(p, 0.28, 0.46) * (1 - ramp(p, 0.84, 1.02)))
      model.root.quaternion.set(shown[1], shown[2], shown[3], shown[0])

      // ----- Rods -----
      const out = ramp(p, 0.3, 0.48) * (1 - ramp(p, 0.84, 0.98))
      for (const name of ['axes', 'force'] as const) {
        raised[name] = still ? Number(wanted[name]) : approach(raised[name], Number(wanted[name]), 7, dt)
        state[name] = raised[name] * out
      }
      for (const item of rods) item.extend(state.axes)
      const strength = Math.hypot(...felt), along: o.Vec3 = strength > 0.3 ? [felt[0] / strength, felt[1] / strength, felt[2] / strength] : UP
      force.extend(state.force * Math.min(LONGEST, strength / o.G))
      // Their feet sink into the lid.
      frame.position.z = LID_TOP - 0.2 * (1 - ramp(state.axes, 0, 0.12))
      cup.position.set(JOINT[0], JOINT[1], LID_TOP + 0.065 - 0.14 * (1 - ramp(state.force, 0, 0.12)))

      // ----- Opening the housing -----
      const open = state.open = ramp(p, 0.88, 1.36), rise = ramp(p, 0.88, 1.24)
      screws.position.z = rise * 5.2
      screws.children.forEach((screw, i) => { screw.rotation.z = rise * (15 + i * 1.3) })
      lid.position.z = ramp(p, 0.95, 1.28) * 3.7
      seal.position.z = ramp(p, 1, 1.32) * 2.8
      board.position.z = ramp(p, 1.05, 1.36) * 1.7

      // The lowest point rests on the floor. The white rod stands on whichever side the force comes out of. At rest that side is up.
      mount.position.z = reach(o.rotateInverse(shown, [0, 0, -1]), state.axes)
      model.root.updateWorldMatrix(true, false)
      lift.set(...along).applyAxisAngle(upward, HEADING * RAD)
      foot(along, force.group.position).addScaledVector(lift, 0.12)
      force.group.quaternion.setFromUnitVectors(upward, lift)

      // ----- Camera -----
      // Step back while the sensor stands on its edge, so that the white rod stays in the picture.
      const above = Math.max(0, foot(UP, eye).z + 0.12 + FORCE - 6.2)
      crown = still || crown < 0 ? above : approach(crown, above, 4, dt)
      if (!held) { glance.x = pointer.x; glance.y = pointer.y }
      const sway = still ? 0 : Math.sin(time * 0.24)
      // While the reader's phone turns the sensor, nothing else in the picture turns. The camera looks down a little more, as one does at a phone.
      const swing = 1 - given
      const place = ([x0, y0, x1, y1]: Area, l: number, r: number, u: number, d: number) => {
        const scale = Math.min((x1 - x0) / (l + r), (y1 - y0) / (u + d))
        return { scale, left: ((x0 + x1) / 2 + (l - r) / 2 * scale) / width, top: ((y0 + y1) / 2 + (u - d) / 2 * scale) / height }
      }
      const room = (open: boolean) => set.room?.(open) ?? free(width, height, open)
      // Four views: the engraving from close by, the monolith, the open housing and the accelerometer.
      const slide = 0.2 - Math.min(p, 0.34), size = Math.max(width * 0.7, height)
      const near: View = { azimuth: -112 - slide * 60, elevation: 22, distance: 5.5, at: [0.02 - slide * 3.2, -1 + slide * 1.2, FOOT + LID_TOP], scale: size * 0.6, left: 0.56, top: 0.5 }
      const shut: View = { azimuth: -90, elevation: lerp(5.5, 15, given), distance: 21, at: [0, 0, FOOT + crown * 0.5], ...place(room(false), 3.95, 3.75, 5.2 + crown * 0.5, 2.4 + crown * 0.3) }
      const apart: View = { azimuth: -90, elevation: 20, distance: 26, at: [0, 0, FOOT], ...place(room(true), 4, 3.75, 6.9, 2.7) }
      const chip: View = { azimuth: -100, elevation: 34, distance: 5, at: [0.84, -0.26, FOOT + 2.16], scale: size * 0.9, left: 0.5, top: 0.5 }
      const view = p < 0.6 ? blend(near, shut, ramp(p, 0.22, 0.48)) : p < 1.55 ? blend(shut, apart, ramp(p, 0.86, 1.34)) : blend(apart, chip, ramp(p, 1.68, 2.1))
      view.azimuth += (glance.x * 3 + sway * 1.1) * (1 - 0.4 * open) * swing
      view.elevation += glance.y * 0.8 * swing
      shoot(view, height, aspect)

      // ----- Light -----
      // At rest the lamps stand a little behind the sensor and its shadows come forward. They step to the front when it is turned.
      const turned = ramp(o.angleBetween(shown, o.identity()), 0, 1.2), side = 99 - 24 * turned + sway * 1.6
      lamps.blue.pose.azimuth = -90 - side; lamps.yellow.pose.azimuth = -90 + side
      lamps.blue.pose.elevation = lamps.yellow.pose.elevation = lerp(17, 40, open)
      lamps.aim()
      fill.position.copy(camera.position)
      fill.intensity = 0.22 * turned
      haze.density = lerp(0.0014, 0.002, open)

      // ----- Labels -----
      scene.updateMatrixWorld()
      // The names of the rods stand the same number of pixels beyond the tips on every screen.
      rods.forEach((item, i) => item.group.localToWorld(points[names[i]].set(0, 0, item.length() + 0.05 + 34 / view.scale)))
      inward.copy(model.root.matrixWorld).invert()
      for (const name of ['x', 'y', 'z'] as const) {
        sight.origin.copy(camera.position)
        const far = sight.lookAt(points[name]).origin.distanceTo(points[name])
        const wall = sight.applyMatrix4(inward).intersectBox(body, hit)
        const seen = wall && wall.distanceTo(sight.origin) < far ? 0 : 1
        state.seen[name] = still ? seen : approach(state.seen[name], seen, 9, dt)
      }
      points.f.copy(force.group.position).addScaledVector(lift, force.length() + 0.05 + 20 / view.scale)
      for (const [name, spot] of spots) spot.getWorldPosition(points[name])
    },
    before(r) {
      // The reflection is too soft for drops, and they have no shadow that would be missing afterwards.
      wet.show(false)
      floor.reflect(r, scene, camera)
      wet.show(true)
    },
    orientation: () => shown,
    nudge(yaw, pitch, roll) {
      const steps = [o.fromAxisAngle([0, 0, 1], yaw * RAD), o.fromAxisAngle(across, pitch * RAD), o.fromAxisAngle(towards, roll * RAD)]
      goal = o.normalize(steps.reduce((result, step) => o.multiply(step, result), goal))
      omega = [0, 0, 0]
      pull = 14
      wake()
    },
    reset() { goal = o.identity(); omega = [0, 0, 0]; pull = 5; wake() },
    grab() { held = true; goal = q; omega = [0, 0, 0]; wake() },
    drag(dx, dy, dt) {
      const scale = 2.6 / shortSide
      const next = o.normalize(o.multiply(o.multiply(o.fromAxisAngle([0, 0, 1], dx * scale), o.fromAxisAngle(across, dy * scale)), q))
      if (dt > 0) {
        const now = o.angularVelocity(q, next, dt)
        omega = [omega[0] * 0.4 + now[0] * 0.6, omega[1] * 0.4 + now[1] * 0.6, omega[2] * 0.4 + now[2] * 0.6]
      }
      q = goal = next
      wake()
    },
    release(coast) { held = false; if (!coast || still) omega = [0, 0, 0]; wake() },
    follow(reading) {
      if (Boolean(reading) !== Boolean(real)) { since = 0; held = false; set.reset() }
      real = reading
      wake()
    },
    show(what, on) { wanted[what] = on; wake() },
    dispose() {
      floor.dispose(); lamps.dispose(); model.dispose(); air.dispose()
      for (const item of [...rods, force, ...owned]) item.dispose()
    }
  }
  return set
}
