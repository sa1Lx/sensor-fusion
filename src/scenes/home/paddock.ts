// The learning path as a yard of monuments. Each lesson is a number three metres
// tall with one object from its figure beside it. At first both lamps stand behind
// the row, so that the numbers are dark shapes in the haze with a blue and a yellow
// shadow each. Then the lamps come round to the front, the blue one first, and the
// number turns blue and then white. The camera walks along the row with them.
//
// On the way to a lesson its object does what the lesson is about. A wheel locks and
// slides, an estimate forms between two measurements, and a light leaves its sensor.
//
// Every monument is built in its own frame: x to the right along the face of the
// number, y away from the reader and z up. The face looks along -y.

import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { createWord } from '../rig/letters.ts'
import { approach, BLUE, clamp, lerp, PAINT, ramp, RED, seeded, WHITE, YELLOW, type Quality } from '../rig/palette.ts'
import type { Frame, SetContext, StageSet } from '../rig/stage.ts'

export interface PaddockSet extends StageSet {
  /** Paints or removes the red strip in front of a number. Lessons are counted from 0. */
  finish(index: number, done: boolean): void
  /** Tells which lesson the reader points at. Its light gets brighter, and in the opening both lamps come round to its number. */
  point(index: number, on: boolean): void
}

const TALL = 3, DEEP = 0.5
const RAD = Math.PI / 180

/** Spread of a lamp in degrees, and how far its light carries as a multiple of its distance. */
const BEAM = 20, REACH = 1.8

/**
 * The opening in a wide and in a tall window. A wide picture shows the row from just below its
 * upper edge, beside the words: the blue lamp hangs over the first number and the yellow one over
 * the third. A tall picture looks down from a crane, with the first number at the bottom.
 */
interface Opening {
  /** Direction of view and height of the lens. */
  heading: number; eye: number
  /** How far the blue mast stands to the left of the line of sight and the yellow one to the right, in degrees, and how high they are. */
  spread: [blue: number, yellow: number]; high: number; beam: number
  /** Numbers that the heads point at, where 0 is the first, and how far in front of them the light lands. */
  aim: [blue: number, yellow: number]; ahead: number
  /** Brightness. Blue looks darker than yellow at the same power, so its lamp gets more. */
  level: [blue: number, yellow: number]
  /** Light from all sides, which decides how dark the shapes are. */
  air: number
}
const OPENING: Record<'wide' | 'tall', Opening> = {
  wide: { heading: 28, eye: 2.8, spread: [17, 26], high: 6.2, beam: 20, aim: [1, 0.7], ahead: 6, level: [2.8, 0.52], air: 0.05 },
  tall: { heading: 52, eye: 9.5, spread: [32, 27], high: 12, beam: 26, aim: [1.6, 1.3], ahead: 2, level: [4.2, 0.85], air: 0.2 }
}
/** Distance of the masts from the middle of the row. */
const MASTS = 27

/** Where the numbers stand, how far each is turned and from which side the reader sees it, in metres and degrees. */
interface Place { x: number; y: number; turn: number; side: number }
const PLACES: Place[] = [{ x: 0, y: 0, turn: -14, side: 16 }, { x: 7.4, y: 4.4, turn: -41, side: -17 }, { x: 16.6, y: 8.5, turn: -8, side: 17 }]
/** The row goes on in the same pattern when there are more lessons. */
const place = (i: number): Place => {
  const at = PLACES[i % 3], lap = Math.floor(i / 3)
  return { ...at, x: at.x + lap * 24, y: at.y + lap * 12.9 }
}

// ---------------------------------------------------------------- materials

/** Tileable noise for worn surfaces: broad patches, streaks and fine grain in three channels. */
function wearTile() {
  const size = 128, random = seeded(7)
  const layer = (cells: number, octaves: number) => {
    const out = new Float32Array(size * size)
    let gain = 1, total = 0
    for (let o = 0; o < octaves; o++, cells *= 2, gain *= 0.55) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      total += gain
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = x / size * cells, v = y / size * cells, iu = Math.floor(u), iv = Math.floor(v)
        const fu = (u - iu) ** 2 * (3 - 2 * (u - iu)), fv = (v - iv) ** 2 * (3 - 2 * (v - iv))
        const at = (a: number, b: number) => grid[((iv + b) % cells) * cells + ((iu + a) % cells)]
        out[y * size + x] += gain * lerp(lerp(at(0, 0), at(1, 0), fu), lerp(at(0, 1), at(1, 1), fu), fv)
      }
    }
    return out.map(value => value / total)
  }
  const broad = layer(4, 4), streak = layer(16, 3), fine = layer(32, 2)
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) pixels.set([broad[i] * 255, streak[i] * 255, fine[i] * 255, 255], i * 4)
  const tile = new THREE.DataTexture(pixels, size, size)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.anisotropy = 4
  tile.needsUpdate = true
  return tile
}

/** Weather on a standing surface: rain streaks, splashes near the ground, rubbed edges and a little unevenness. */
function weather(material: THREE.MeshStandardMaterial, tile: THREE.Texture, under: THREE.Color, amount: number) {
  const uniforms = { uWear: { value: tile }, uUnder: { value: under }, uAmount: { value: amount } }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot, vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position; vSide = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vSpot, vSide;
        uniform sampler2D uWear; uniform vec3 uUnder; uniform float uAmount;
        float bare;
        vec4 worn(vec3 p, vec3 w) { return texture2D(uWear, p.yz) * w.x + texture2D(uWear, p.xz) * w.y + texture2D(uWear, p.xy) * w.z; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 side = normalize(vSide);
        vec3 w = side * side * side * side;
        w /= w.x + w.y + w.z;
        // Two scales that never line up, so the tile does not show.
        vec4 patches = worn(vSpot * 0.117, w) * 0.6 + worn(vSpot.yxz * 0.293 + 0.41, w.yxz) * 0.4;
        vec4 close = worn(vSpot * 1.31 + 0.37, w) * 0.5 + worn(vSpot.yxz * 2.17, w.yxz) * 0.5;
        float along = vSpot.x + vSpot.y;
        float run = texture2D(uWear, vec2(along * 0.71, vSpot.z * 0.031)).g * 0.6 + texture2D(uWear, vec2(along * 1.93 + 0.2, vSpot.z * 0.047)).g * 0.4;
        float upright = 1.0 - w.z;
        // Only a bevel faces two ways at once.
        float edge = 1.0 - smoothstep(0.05, 0.6, abs(max(abs(side.x), abs(side.z)) - abs(side.y)));
        float splash = smoothstep(0.5, 0.0, vSpot.z + (patches.r - 0.5) * 1.1 + (close.b - 0.5) * 0.25);
        diffuseColor.rgb *= 1.0 - uAmount * (0.3 * smoothstep(0.45, 0.68, patches.r) + 0.26 * smoothstep(0.5, 0.72, run) * upright * smoothstep(0.1, 2.4, vSpot.z));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.395, 0.36), uAmount * splash * (0.4 + 0.6 * close.b));
        bare = uAmount * edge * smoothstep(0.58, 0.64, close.r * 0.55 + patches.b * 0.45 + splash * 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, uUnder, bare);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (patches.g - 0.5) * 0.35 + bare * 0.2, 0.2, 1.0);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          #define LUMP(d) worn((vSpot + d) * 0.61 + 0.13, w).g
          float here = LUMP(vec3(0.0));
          vec3 slope = vec3(LUMP(vec3(0.03, 0.0, 0.0)), LUMP(vec3(0.0, 0.03, 0.0)), LUMP(vec3(0.0, 0.0, 0.03))) - here;
          normal = normalize(normal - normalMatrix * slope * 0.35 * uAmount);
        }`)
    // The normal matrix belongs to the vertex stage. The fragment stage needs it for the lumps.
    shader.fragmentShader = 'uniform mat3 normalMatrix;\n' + shader.fragmentShader
  }
  material.customProgramCacheKey = () => 'paddock-weather'
}

// ---------------------------------------------------------------- geometry helpers

/** Joins shapes that share a material into one. */
function join(parts: THREE.BufferGeometry[]) {
  const joined = mergeGeometries(parts.map(part => part.index ? part.toNonIndexed() : part))
  for (const part of parts) part.dispose()
  return joined
}
const cylinder = (radius: number, length: number, sides: number, x = 0, y = 0, z = 0, end = radius) =>
  new THREE.CylinderGeometry(end, radius, length, sides).translate(x, y, z)
/** A smooth line through points, turned around the y axis. */
function turned(points: [radius: number, y: number][], steps: number, around: number, from = 0, sweep = Math.PI * 2) {
  const line = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)))
  return new THREE.LatheGeometry(steps ? line.getPoints(steps) : points.map(([r, y]) => new THREE.Vector2(r, y)), around, from, sweep)
}

// ---------------------------------------------------------------- objects

interface Kit {
  quality: Quality
  tile: THREE.Texture
  used: { dispose(): void }[]
  /** Metal and coloured paint reflect more of the lamps than concrete does. */
  shine: THREE.Texture
  /** Everything that does so, with its usual strength. */
  shiny: { material: THREE.MeshStandardMaterial; strength: number }[]
}
/** A steel plate that the number is bolted to. */
function plate(kit: Kit, group: THREE.Group, width: number) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x74787c, metalness: 0.6, roughness: 0.42, envMap: kit.shine, envMapIntensity: 0.7 })
  const wide = width + 0.36, deep = DEEP + 0.24, bolts = [-0.5, -0.18, 0.18, 0.5].flatMap(x => [-1, 1].map(y => cylinder(0.021, 0.026, 6).rotateX(Math.PI / 2).translate(x * (wide - 0.13), y * (deep / 2 - 0.055), 0.035)))
  solid(kit, group, join([new RoundedBoxGeometry(wide, deep, 0.05, 1, 0.006), ...bolts]), steel)
}
interface Prop {
  group: THREE.Group
  /** Room the object needs to the right of the number, in metres. */
  room: number
  /** What the object does while the reader comes to its lesson. t is 0 where the beat of the lesson begins and 0.5 where it rests. */
  act?(t: number): void
}

/** Builds a mesh and remembers what to throw away. */
function solid(kit: Kit, group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) {
  const mesh = new THREE.Mesh(geometry, material)
  // The lit faces go into the shadow map. With the far ones, a shadow would start a hand's width behind its object.
  if (material.side === THREE.FrontSide) material.shadowSide = THREE.FrontSide
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  kit.used.push(geometry, material)
  if (material.envMap) kit.shiny.push({ material, strength: material.envMapIntensity })
  return mesh
}

/** Paint or rubber on the ground, drawn on a canvas and laid over the concrete. */
function groundLayer(kit: Kit, width: number, height: number, colour: THREE.Color, roughness: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  draw(canvas.getContext('2d')!)
  const map = new THREE.CanvasTexture(canvas)
  map.anisotropy = 8
  const material = new THREE.MeshStandardMaterial({ color: colour, alphaMap: map, roughness, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  kit.used.push(map, material)
  return material
}

/** Way of the wheel on the ground, from behind the reader up to its number, in metres. */
const WAY = new THREE.CatmullRomCurve3([[-6.4, -15], [-5.3, -11.6], [-4.2, -8.6], [-3.3, -6.3], [-2.55, -4.4], [-1.7, -2.8], [-0.7, -1.55], [0.15, -0.93], [1.02, -0.604]].map(([x, y]) => new THREE.Vector3(x, y, 0)))
/** Share of the way that is left behind when the wheel locks. */
const LOCK = 0.62
/** A racing wheel. It rolls in past the reader, locks, writes its rubber on the ground and comes to rest against the number. */
function wheel(kit: Kit): Prop {
  const group = new THREE.Group(), high = kit.quality === 'high'
  const R = 0.62, W = 0.44, around = high ? 88 : 44
  const half: [number, number][] = [[0.352, 0.17], [0.372, 0.2], [0.43, 0.219], [0.5, 0.221], [0.558, 0.209], [0.598, 0.186], [0.616, 0.15], [0.621, 0.08], [0.622, 0]]
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.82, side: THREE.DoubleSide })
  const alloy = new THREE.MeshStandardMaterial({ color: 0xb9bdc1, metalness: 1, roughness: 0.3, envMap: kit.shine, envMapIntensity: 0.9, side: THREE.DoubleSide })
  const dark = new THREE.MeshStandardMaterial({ color: 0x17181a, metalness: 0.7, roughness: 0.42, envMap: kit.shine, envMapIntensity: 0.7 })
  const white = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.7, 0.7, 0.69), roughness: 0.38, envMap: kit.shine, envMapIntensity: 0.5 })
  const band = new THREE.MeshStandardMaterial({ color: YELLOW.clone(), roughness: 0.7, side: THREE.DoubleSide })

  const body = new THREE.Group()
  solid(kit, body, turned([...half.map(([r, y]): [number, number] => [r, -y]), ...half.slice(0, -1).reverse()], high ? 44 : 24, around), rubber)
  // The coloured mark on the sidewall, in two arcs.
  const stripe: [number, number][] = [[0.466, -0.2215], [0.482, -0.2222], [0.498, -0.2225]]
  solid(kit, body, join([turned(stripe, 0, around / 2, 0.35, 2.3), turned(stripe, 0, around / 2, 0.35 + Math.PI, 2.3)]), band)

  // Rim: lip, barrel, the bolts of the split halves and the nut in the middle.
  const metal: THREE.BufferGeometry[] = [
    cylinder(0.036, 0.04, 6, 0, -0.143, 0, 0.04), cylinder(0.05, 0.008, 32, 0, -0.127),
    turned([[0.353, -0.176], [0.361, -0.197], [0.352, -0.206], [0.34, -0.2], [0.333, -0.172], [0.327, -0.165]], 0, around),
    turned([[0.327, -0.165], [0.318, -0.15], [0.306, -0.03], [0.3, 0.1], [0.322, 0.17], [0.353, 0.186]], 0, around)
  ]
  if (high) for (let i = 0; i < 20; i++) {
    const a = (i + 0.5) / 20 * Math.PI * 2
    metal.push(cylinder(0.0075, 0.012, 8, Math.cos(a) * 0.3365, -0.19, Math.sin(a) * 0.3365))
  }
  solid(kit, body, join(metal), alloy)

  // The centre is one casting: a disc with five windows, dished towards the hub.
  const centre = new THREE.Shape()
  centre.absarc(0, 0, 0.322, 0, Math.PI * 2, false)
  for (let i = 0; i < 5; i++) {
    const at = (r: number, a: number) => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)
    const mid = (i + 0.5) / 5 * Math.PI * 2, outer = Math.PI / 5 - 0.031 / 0.292, inner = Math.PI / 5 - 0.05 / 0.128
    const corners = [at(0.128, mid - inner), at(0.292, mid - outer), at(0.302, mid - outer / 2), at(0.304, mid), at(0.302, mid + outer / 2), at(0.292, mid + outer), at(0.128, mid + inner)]
    centre.holes.push(rounded(corners, 0.016))
  }
  const casting = new THREE.ExtrudeGeometry(centre, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: high ? 40 : 20 })
  const spots = casting.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < spots.count; i++) spots.setZ(i, spots.getZ(i) - 0.075 * (1 - Math.hypot(spots.getX(i), spots.getY(i)) / 0.322))
  solid(kit, body, toCreasedNormals(casting, 0.3).rotateX(Math.PI / 2).translate(0, -0.135, 0), white)
  solid(kit, body, join([
    cylinder(0.06, 0.05, 32, 0, -0.1, 0, 0.068), cylinder(0.019, 0.004, 24, 0, -0.164), cylinder(0.3, 0.02, high ? 48 : 28, 0, 0.09)
  ]), dark)

  const stand = new THREE.Group()
  stand.add(body)
  group.add(stand)

  // The mark it leaves: a locked tyre writes with its shoulders.
  const random = seeded(3)
  const streaks = groundLayer(kit, 1024, 96, new THREE.Color(0.006, 0.006, 0.007), 0.75, ctx => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 1024, 96)
    const coat = ctx.createLinearGradient(0, 0, 300, 0)
    coat.addColorStop(0, 'rgba(255,255,255,0)'); coat.addColorStop(1, 'rgba(255,255,255,0.8)')
    ctx.fillStyle = coat
    ctx.fillRect(0, 3, 1024, 90)
    for (let i = 0; i < 150; i++) {
      const y = random() * 96, edge = Math.abs(y / 48 - 1), start = random() ** 1.6 * 300
      const shade = Math.round(255 * Math.min(1, 0.45 + 0.5 * edge ** 2 + 0.3 * random()))
      const fade = ctx.createLinearGradient(start, 0, start + 200 + random() * 240, 0)
      fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, `rgba(${shade},${shade},${shade},0.55)`)
      ctx.fillStyle = fade
      ctx.fillRect(start, y, 1024 - start, 0.8 + random() * 3.4)
    }
  })
  const steps = 120, trail = new THREE.Mesh(ribbon(WAY, LOCK, 0.42, steps), streaks)
  trail.receiveShadow = true
  kit.used.push(trail.geometry)
  group.add(trail)

  const length = WAY.getLength(), ahead = new THREE.Vector3()
  return {
    group, room: 0.4,
    act(t) {
      // It brakes evenly: the way that is left goes with the square of the time that is left.
      const left = 1 - clamp((t + 0.02) / 0.38, 0, 1), s = 1 - left * left
      WAY.getPointAt(s, stand.position)
      WAY.getTangentAt(s, ahead)
      stand.rotation.z = lerp(Math.atan2(ahead.y, ahead.x), 0.12, ramp(s, 0.86, 1))
      // In the end it leans back until the inner shoulder touches the number.
      const lean = 13 * RAD * ramp(s, 0.9, 1)
      body.rotation.set(lean, Math.min(0, s - LOCK) * length / R, 0)
      body.position.z = R * Math.cos(lean) + (W / 2 - 0.124) * Math.sin(lean)
      trail.geometry.setDrawRange(0, 6 * Math.round(steps * clamp((s - LOCK) / (1 - LOCK), 0, 1)))
    }
  }
}

/** A closed outline with its corners rounded off. */
function rounded(corners: THREE.Vector2[], radius: number) {
  const path = new THREE.Path(), n = corners.length
  corners.forEach((corner, i) => {
    const cut = (other: THREE.Vector2) => corner.clone().lerp(other, Math.min(0.5, radius / corner.distanceTo(other)))
    const enter = cut(corners[(i + n - 1) % n]), leave = cut(corners[(i + 1) % n])
    if (i) path.lineTo(enter.x, enter.y); else path.moveTo(enter.x, enter.y)
    path.quadraticCurveTo(corner.x, corner.y, leave.x, leave.y)
  })
  path.closePath()
  return path
}

/** A flat band on the ground along the end of a path, which begins at `from`. u runs along it and v across. */
function ribbon(path: THREE.Curve<THREE.Vector3>, from: number, width: number, steps: number) {
  const position: number[] = [], uv: number[] = [], normal: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    const s = lerp(from, 1, i / steps), at = path.getPointAt(s), along = path.getTangentAt(s)
    for (const side of [-0.5, 0.5]) {
      position.push(at.x - along.y * side * width, at.y + along.x * side * width, 0.004)
      uv.push(i / steps, side + 0.5)
      normal.push(0, 0, 1)
    }
    if (i < steps) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  return geometry
}

/** The worked example of the lesson in cut plate: prediction, wheel reading and the estimate between them. */
function bells(kit: Kit): Prop {
  const group = new THREE.Group()
  // Mean in m/s and variance in (m/s)^2, as in the lesson. The outline is the normal density.
  const prediction = { mean: 15.4, variance: 0.1 }, reading = { mean: 15.9, variance: 0.15 }
  const update = (gain: number) => ({ mean: prediction.mean + gain * (reading.mean - prediction.mean), variance: (1 - gain) * prediction.variance })
  const best = prediction.variance / (prediction.variance + reading.variance), estimate = update(best)
  const wide = 0.86, tall = 0.86, thick = 0.1, foot = 0.045, steps = kit.quality === 'high' ? 56 : 32
  const cut = ({ mean, variance }: typeof estimate, colour: THREE.Color, y: number) => {
    const sigma = Math.sqrt(variance), reach = 2.9 * sigma, peak = 1 / Math.sqrt(2 * Math.PI * variance)
    const shape = new THREE.Shape()
    shape.moveTo(-reach * wide, 0)
    for (let i = 0; i <= steps; i++) {
      const v = -reach + 2 * reach * i / steps
      shape.lineTo(v * wide, foot + peak * Math.exp(-(v * v) / (2 * variance)) * tall)
    }
    shape.lineTo(reach * wide, 0)
    shape.closePath()
    const geometry = toCreasedNormals(new THREE.ExtrudeGeometry(shape, { depth: thick - 0.024, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelOffset: -0.012, bevelSegments: 2 }), 0.3)
    geometry.rotateX(Math.PI / 2).translate(0, y + thick / 2, 0)
    const slab = solid(kit, group, geometry, new THREE.MeshStandardMaterial({ color: colour.clone(), roughness: 0.42, envMap: kit.shine, envMapIntensity: 0.4 }))
    slab.position.x = (mean - estimate.mean) * wide
    return slab
  }
  cut(prediction, new THREE.Color(0.012, 0.1, 0.8), -0.21)
  cut(reading, YELLOW, 0.21)
  const red = cut(estimate, RED, 0)
  group.position.set(2.05, -1.25, 0)
  group.rotation.z = 0.2
  return {
    group, room: 1.1,
    act(t) {
      // At first the estimate is a copy of the prediction and stands behind it. As the gain grows to its best
      // value it moves towards the reading and gets sharper. The area under a density stays the same.
      const { mean, variance } = update(best * ramp(t, 0.02, 0.42)), spread = Math.sqrt(variance / estimate.variance)
      red.position.x = (mean - estimate.mean) * wide
      red.scale.set(spread, 1, 1 / spread)
    }
  }
}

/** Where the plinth stands beside its number. */
const PLINTH: [number, number, number] = [2.42, -0.75, 0]
/** A sensor at rest on a plinth. Its blue light wanders off without it. */
function sensor(kit: Kit): Prop {
  const group = new THREE.Group()
  const concrete = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.34, 0.335, 0.33), roughness: 0.85 })
  weather(concrete, kit.tile, new THREE.Color(0.14, 0.135, 0.13), 0.9)
  const top = 1.12
  solid(kit, group, new RoundedBoxGeometry(0.62, 0.62, top, 2, 0.016).translate(0, 0, top / 2), concrete)
  // Bare aluminium, like the sensor that the reader has already seen from close by.
  const housing = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.7, 0.705, 0.715), metalness: 0.6, roughness: 0.5, envMap: kit.shine, envMapIntensity: 0.8 })
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.3, envMap: kit.shine, envMapIntensity: 0.9 })
  solid(kit, group, join([
    new RoundedBoxGeometry(0.57, 0.42, 0.034, 2, 0.013).translate(0, 0, top + 0.017),
    new RoundedBoxGeometry(0.42, 0.39, 0.18, 3, 0.025).translate(0, 0, top + 0.12),
    new RoundedBoxGeometry(0.38, 0.35, 0.05, 3, 0.02).translate(0, 0, top + 0.225)
  ]), housing)
  const bolts = [-1, 1].flatMap(x => [-1, 1].map(y => cylinder(0.022, 0.022, 16).rotateX(Math.PI / 2).translate(x * 0.247, y * 0.155, top + 0.045)))
  solid(kit, group, join([...bolts, cylinder(0.058, 0.08, 28, -0.08, -0.225, top + 0.12), cylinder(0.035, 0.07, 24, 0.105, -0.22, top + 0.12)]), steel)
  group.position.set(...PLINTH)
  group.rotation.z = 0.35
  return { group, room: 0.9 }
}

const objects: Record<string, (kit: Kit) => Prop> = { traces: wheel, gaussians: bells, drift: sensor }

/** The glass of a floodlight: a white-hot middle and a rim in the colour of the lamp. The mast is lost in the dark. */
function glass(kit: Kit, lamp: Lamp) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!, shine = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [at, value] of [[0, 255], [0.36, 255], [0.52, 74], [0.6, 96], [0.7, 58], [0.79, 78], [0.9, 48], [0.97, 40], [1, 0]]) shine.addColorStop(at, `rgb(${value},${value},${value})`)
  ctx.fillStyle = shine
  ctx.fillRect(0, 0, 128, 128)
  const map = new THREE.CanvasTexture(canvas)
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), new THREE.MeshBasicMaterial({ color: lamp.light.color.clone().lerp(WHITE, 0.06).multiplyScalar(9), map, fog: false }))
  kit.used.push(map, mesh.geometry, mesh.material)
  lamp.light.add(mesh)
  return mesh
}

// ---------------------------------------------------------------- the blue pool

/** A round pool of blue light that falls on the ground and nothing else. x, y, radius and level. */
function addPool(material: THREE.MeshStandardMaterial) {
  const pool = new THREE.Vector4(0, 0, 1, 0)
  const before = material.onBeforeCompile, key = material.customProgramCacheKey
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer)
    Object.assign(shader.uniforms, { uPool: { value: pool }, uPoolColour: { value: BLUE } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPool;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPool = (modelMatrix * vec4(transformed, 1.0)).xy;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPool; uniform vec4 uPool; uniform vec3 uPoolColour;')
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        float ring = length(vPool - uPool.xy) / uPool.z;
        float disc = smoothstep(1.0, 0.93, ring) * (0.84 + 0.16 * smoothstep(0.2, 0.95, ring));
        reflectedLight.directDiffuse += BRDF_Lambert(material.diffuseContribution) * uPoolColour * disc * uPool.w;`)
  }
  material.customProgramCacheKey = () => key.call(material) + '-pool'
  return pool
}

// ---------------------------------------------------------------- camera and lamps

/** Values between two sets of the same names. */
const mix = <K extends string>(a: Record<K, number>, b: Record<K, number>, k: number) => {
  const out = { ...a }
  for (const name in out) out[name] = lerp(a[name], b[name], k)
  return out
}

interface Shot {
  /** The spot on the ground that the camera walks around. */
  x: number
  y: number
  /** Direction of view in degrees, from +y towards +x. */
  heading: number
  /** Height of the lens and its distance from the spot, in metres. */
  eye: number
  distance: number
  /** How large a metre at the spot appears, in pixels. The lens follows from it. */
  metre: number
  /** Where a point above the spot at half height appears, as fractions of the picture from the top left. */
  across: number
  down: number
}
/** The spot a lamp points at, and the lamp as seen from there: angles in degrees, length in metres, brightness and spread. */
interface Pose { x: number; y: number; z: number; azimuth: number; elevation: number; distance: number; level: number; beam: number }

/** Phones and upright tablets have the picture above the words. All other windows have it beside them. */
const upright = (frame: Frame) => frame.compact || frame.aspect < 1

export const create = async ({ renderer, quality, still, wake, pause }: SetContext): Promise<PaddockSet> => {
  const rows = [...document.querySelectorAll<HTMLElement>('.lesson[data-number]')]
  const lessons = rows.length ? rows.map(row => ({ number: row.dataset.number!, figure: row.dataset.figure ?? '' })) : [{ number: '01', figure: 'traces' }, { number: '02', figure: 'gaussians' }, { number: '03', figure: 'drift' }]
  const last = lessons.length - 1, end = place(last)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 140)
  const air = createAir(renderer)
  scene.environment = air.texture
  scene.environmentIntensity = 0.3
  const night = scene.fog = new THREE.Fog(0x000000)
  await pause()
  const tile = wearTile()
  await pause()
  const used: { dispose(): void }[] = [air, tile]
  const kit: Kit = { quality, tile, used, shine: air.texture, shiny: [] }

  const floor = createFloor({ size: 120 + Math.max(end.x, end.y), quality, joints: 4.5, wet: 0.7 })
  floor.mesh.position.set(end.x / 2, end.y / 2, 0)
  scene.add(floor.mesh)
  used.push(floor)
  const pool = addPool(floor.mesh.material)
  await pause()

  const lamps = createLamps(quality, {}, {}, { beam: BEAM, reach: REACH, radius: 0.12, shadow: quality === 'high' ? 2048 : 1024 })
  scene.add(lamps.group)
  used.push(lamps)
  const glasses = [lamps.blue, lamps.yellow].map(lamp => ({ lamp, mesh: glass(kit, lamp) }))
  const haze = { lamps, density: 0.0016, reach: 50 }

  const paint = new THREE.MeshStandardMaterial({ color: PAINT.clone(), roughness: 0.5, shadowSide: THREE.FrontSide })
  weather(paint, tile, new THREE.Color(0.1, 0.1, 0.1), 0.6)
  used.push(paint)
  const red = strip(kit)

  const raise = async (lesson: typeof lessons[number], i: number) => {
    const at = place(i)
    const word = createWord(lesson.number, paint, { height: TALL, depth: DEEP, bevel: 0.03, tracking: 0.05, curve: quality === 'high' ? 12 : 7 })
    const geometry = join(word.letters.map(letter => toCreasedNormals(letter.geometry, 0.3).translate(letter.position.x, 0, 0)))
    const mesh = new THREE.Mesh(geometry, paint)
    mesh.castShadow = mesh.receiveShadow = true
    const group = new THREE.Group()
    await pause()
    const object = objects[lesson.figure]?.(kit)
    const done = new THREE.Mesh(new THREE.PlaneGeometry(word.width + 0.1, 0.52), red)
    // Seen from the right, a strip in front of the number slides towards the words. Put it back below the number.
    done.position.set(Math.max(0, -1.8 * Math.sin(at.side * RAD)), -1.8, 0.004)
    done.renderOrder = 1
    done.receiveShadow = true
    done.visible = false
    group.add(mesh, done)
    plate(kit, group, word.width)
    if (object) group.add(object.group)
    group.position.set(at.x, at.y, 0)
    group.rotation.z = at.turn * RAD
    scene.add(group)
    used.push(geometry, done.geometry)
    return { ...at, group, width: word.width, room: object?.room ?? 0, act: object?.act, done, warmth: 0, wanted: 0 }
  }
  const monuments: Awaited<ReturnType<typeof raise>>[] = []
  for (const [i, lesson] of lessons.entries()) {
    await pause()
    monuments.push(await raise(lesson, i))
  }

  /** Top and right edge of the words of each beat while it rests in the window, in CSS pixels. */
  let words: { top: number; right: number }[] = [], measured = ''
  function measure({ width, height }: Frame) {
    const size = `${width} ${height}`
    if (size === measured) return
    measured = size
    words = [document.querySelector('#path .words'), ...lessons.map((_, i) => rows[i])].map(block => {
      const beat = block?.closest('.beat')?.getBoundingClientRect(), box = block?.getBoundingClientRect()
      return beat && box ? { top: box.top - beat.top - (beat.height - height) / 2, right: box.right } : { top: height * 0.58, right: width * 0.39 }
    })
  }

  /** Camera for the whole row, or for one number. */
  function shoot(index: number, frame: Frame): Shot {
    const { width, height } = frame, tall = upright(frame), text = words[index + 1]
    // On a tall screen the picture has the room between the header and the words.
    const header = 60, free = Math.max(90, text.top - header), middle = header + free / 2
    if (index < 0) {
      const { heading, eye } = OPENING[tall ? 'tall' : 'wide']
      const left = tall ? width * 0.07 : text.right + 8, right = tall ? width : width * 0.985
      const sin = Math.sin(heading * RAD), cos = Math.cos(heading * RAD), near = monuments[0], far = monuments[Math.min(2, last)]
      const depth = far.x * sin + far.y * cos, lateral = far.x * cos - far.y * sin
      // Step back with a lens of 30 degrees until the first three numbers fit. Room that is left over goes to both sides.
      const scale = height / (2 * Math.tan(15 * RAD))
      const broad = (d: number) => ((far.width / 2 + far.room + 0.4 + lateral) / (d + depth) + near.width / 2 / d) * scale
      const high = (d: number) => (eye - Math.min(eye - TALL, (eye - TALL) * d / (d + depth))) / d * scale
      let distance = 9
      while (distance < 40 && (broad(distance) > right - left || high(distance) > (tall ? free * 0.84 : height * 0.5))) distance += 0.25
      const metre = scale / distance, spare = Math.max(0, right - left - broad(distance))
      return {
        x: 0, y: 0, heading, eye, distance, metre, across: (left + spare / 2 + near.width / 2 * metre) / width,
        down: tall ? (middle + high(distance) / 2 - TALL / 2 * metre) / height : 0.44
      }
    }
    const at = monuments[index]
    const left = tall ? width * 0.05 : text.right, right = width * 0.96
    const metre = Math.min((right - left) / (at.width + at.room + 0.5), (tall ? free * 0.8 : height * 0.56) / TALL)
    return {
      x: at.x, y: at.y, heading: at.side - at.turn, eye: tall ? 2.2 : 1.7, distance: tall ? 13 : 10, metre,
      across: ((left + right) / 2 - at.room / 2 * metre) / width, down: tall ? middle / height : 0.44
    }
  }

  /** A place along the row, where 0 is the first number and 1 the second. */
  const along = (u: number) => {
    const i = clamp(Math.floor(u), 0, Math.max(0, last - 1)), a = monuments[i], b = monuments[Math.min(last, i + 1)]
    return { x: lerp(a.x, b.x, u - i), y: lerp(a.y, b.y, u - i) }
  }
  /** On a mast behind the row. Its light comes towards the reader and leaves the faces of the numbers dark. */
  function behind(side: number, frame: Frame): Pose {
    const { heading, spread, high, beam, aim, ahead, level } = OPENING[upright(frame) ? 'tall' : 'wide'], { time, pointer } = frame, which = side < 0 ? 0 : 1
    // The heads pan along the row. The pointer moves the masts, and all the shadows turn.
    const spot = along(Math.min(last, aim[which] + Math.sin(time * (0.3 - which * 0.07)) * 0.3)), middle = along(Math.min(1, last / 2))
    const from = (90 - heading - side * spread[which] - pointer.x * 6) * RAD, h = heading * RAD
    const x = spot.x - Math.sin(h) * ahead, y = spot.y - Math.cos(h) * ahead, z = 1
    const dx = middle.x + Math.cos(from) * MASTS - x, dy = middle.y + Math.sin(from) * MASTS - y, flat = Math.hypot(dx, dy)
    return { x, y, z, azimuth: Math.atan2(dy, dx) / RAD, elevation: Math.atan2(high - z, flat) / RAD, distance: Math.hypot(flat, high - z), level: level[which], beam }
  }
  /** In front of a number, where both lamps reach its face. The blue one comes round by the left, hence the full turn. */
  const before = (at: Place, side: number, { time, pointer }: Frame): Pose => ({
    x: at.x, y: at.y, z: 1.2, azimuth: at.turn - 90 + side * 52 + (side < 0 ? 360 : 0) + Math.sin(time * 0.4 + side) * 3 - pointer.x * 6,
    elevation: 27 - pointer.y * 3, distance: 14, level: 1.2, beam: BEAM
  })

  const target = new THREE.Vector3()
  const drifting = lessons.findIndex(lesson => lesson.figure === 'drift')
  return {
    scene, camera, haze,
    look: { exposure: 0.95, glow: 0.4, vignette: 0.3 },
    busy: () => !still,
    update(frame) {
      const { p, time, width, height, pointer } = frame
      measure(frame)
      // Beat 0 shows the row and beat i + 1 shows number i. The picture rests around the middle of a beat.
      const leg = clamp(Math.floor(p + 0.5) - 1, 0, last)
      const here = shoot(leg - 1, frame), there = shoot(leg, frame), way = ramp(p, leg + 0.74, leg + 1.3)
      const shot: Shot = { ...mix(here, there, way), metre: here.metre * (there.metre / here.metre) ** way }
      // The pointer walks the camera around the number by a step.
      const h = (shot.heading + pointer.x * 1.6) * RAD
      camera.position.set(shot.x - Math.sin(h) * shot.distance, shot.y - Math.cos(h) * shot.distance, shot.eye)
      target.set(shot.x, shot.y, shot.eye)
      camera.lookAt(target)
      // A small window has the camera further away. The darkness begins behind the number all the same.
      night.near = shot.distance + 8
      night.far = shot.distance + 50
      // A shifted lens keeps uprights upright and leaves the left of the picture to the words.
      camera.fov = 2 / RAD * Math.atan(height / (2 * shot.metre * shot.distance))
      camera.setViewOffset(width, height, (0.5 - shot.across) * width, (0.5 - shot.down) * height + (shot.eye - TALL / 2) * shot.metre, width, height)

      monuments.forEach((one, i) => one.act?.(p - i - 1))
      const to = monuments[leg], from = monuments[Math.max(0, leg - 1)]
      for (const one of monuments) one.warmth = still ? one.wanted : approach(one.warmth, one.wanted, 4, frame.dt)
      // The lamps move on before the camera does, so a number is dark by the time it passes behind
      // the words. On a tall screen the words scroll over the picture itself and the lamps step back.
      const dim = upright(frame) ? 1 - 0.88 * (ramp(p, leg + 0.52, leg + 0.67) - ramp(p, leg + 1.2, leg + 1.38)) : 1
      const light = (lamp: Lamp, side: number, lag: number) => {
        const k = ramp(p, leg + 0.64 + lag, leg + 0.86 + lag)
        let pose = leg ? before(from, side, frame) : behind(side, frame)
        // The button of the opening calls the lamps to the number it leads to, first the blue one and then the yellow one.
        if (!leg) for (const one of monuments) if (one.warmth > 0.001) pose = mix(pose, before(one, side, frame), side < 0 ? ramp(one.warmth, 0, 0.8) : ramp(one.warmth, 0.2, 0.98))
        const { x, y, z, beam, ...aimed } = mix(pose, before(to, side, frame), k)
        lamp.target.set(x, y, z)
        Object.assign(lamp.pose, aimed)
        lamp.pose.level *= dim * (1 + 0.35 * lerp(from.warmth, to.warmth, k))
        lamp.light.angle = beam * RAD
        lamp.light.distance = aimed.distance * REACH
      }
      light(lamps.blue, -1, 0)
      light(lamps.yellow, 1, 0.12)
      lamps.aim()
      for (const { lamp, mesh } of glasses) mesh.lookAt(lamp.target)

      // In the opening nothing but the two lamps may light the shapes. They are strong, so the haze is thin,
      // and thinner still when the camera stands far away, or the last number would drown in it.
      const dark = leg ? 0 : (1 - ramp(p, 0.7, 1)) * (1 - Math.max(...monuments.map(one => one.warmth)))
      scene.environmentIntensity = lerp(0.3, OPENING[upright(frame) ? 'tall' : 'wide'].air, dark)
      haze.density = lerp(0.0016, 0.0145 / here.distance, dark)
      for (const { material, strength } of kit.shiny) material.envMapIntensity = strength * lerp(1, 0.25, dark)

      // The pool leaves the sensor as a double integrated offset does, with the square of time.
      if (drifting >= 0) {
        const t = ramp(p, drifting + 0.95, drifting + 1.42), k = t * t
        // It does not come to rest there either.
        target.set(lerp(PLINTH[0], 0.46 + Math.sin(time * 0.31) * 0.24, k), lerp(PLINTH[1], -3.28 + Math.sin(time * 0.19) * 0.3, k), 0)
        monuments[drifting].group.localToWorld(target)
        pool.set(target.x, target.y, 0.8, 3.8 * ramp(p, drifting + 0.8, drifting + 1.1))
      }
    },
    finish(index, done) {
      const at = monuments[index]
      if (!at || at.done.visible === done) return
      at.done.visible = done
      wake()
    },
    point(index, on) {
      const at = monuments[index]
      if (!at) return
      at.wanted = on ? 1 : 0
      wake()
    },
    before: r => floor.reflect(r, scene, camera),
    dispose() { for (const item of used) item.dispose() }
  }
}

/** Racing red paint for the ground, put down with a wide roller and driven over since. */
function strip(kit: Kit) {
  const random = seeded(19)
  return groundLayer(kit, 1024, 96, RED.clone(), 0.5, ctx => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 1024, 96)
    ctx.fillStyle = '#f2f2f2'; ctx.fillRect(6, 5, 1012, 86)
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.12 + random() * 0.4})`
      ctx.fillRect(random() * 1024, random() * 96, 8 + random() * 90, 0.6 + random() * 1.4)
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0,0,0,${random() * 0.7})`
      ctx.beginPath(); ctx.arc(random() * 1024, random() * 96, random() ** 3 * 5, 0, 7); ctx.fill()
    }
  })
}
