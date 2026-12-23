// Inside the accelerometer. A perforated slab of silicon hangs on folded springs
// over a polished wafer. Its fingers reach between pairs of fixed fingers that
// stand on the wafer. Push the housing and everything moves with it except the
// slab, which lags behind until the springs pull it along.
//
// The structure is conceptual. Its movement is the model in src/sim/proofmass.ts,
// shown in the units of the picture. x runs along the slab and is the direction
// in which it can move, y runs along the fingers and z is up. The camera looks
// towards +y, so +x is to the right of the picture.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { beamShape, beamSlope, exhibit, follow, shareOfGap, staticDeflection, step, type Housing, type MassState } from '../../sim/proofmass.ts'
import { createAir } from '../rig/air.ts'
import { createLamps } from '../rig/lamps.ts'
import { clamp, lerp, ramp, seeded, type Quality } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'

export interface SiliconSet extends StageSet {
  /**
   * Where the hand holds the housing, -1 to 1 across its travel. `null` lets go. With
   * reduced motion the value is a steady push instead, and the mass is shown where it settles.
   */
  hold(at: number | null): void
  /** Position of the housing, -1 to 1, and shift of the mass as a share of the gap, negative to the left. */
  readonly state: { at: number; share: number }
  /** Two points one metre apart in the direction in which the housing moves, for turning pixels into metres. */
  readonly rail: [THREE.Vector3, THREE.Vector3]
  /** How far the housing travels to each side, in metres. */
  readonly travel: number
}

// Layout in metres of the picture. The slab starts at x = 0 and runs to the right.
const GAP = exhibit.gap
const MOVING = 0.3, FIXED = 0.21, SLIT = 0.12
const PITCH = MOVING + 2 * GAP + 2 * FIXED + SLIT
const TOP = 2.6, THICK = 0.85, UNDER = TOP - THICK
/** Half the width of the slab, and how far its fingers reach out from there. */
const HALF = 4.3, REACH = 6.2
const HOLE = 1.24, ROWS = 4
/** Middle of the first finger. */
const FIRST = 1.1
/** Fixed fingers start and end this far from the middle of the slab. */
const INNER = HALF + 0.9, OUTER = HALF + REACH + 0.9
const PILLAR = 0.86
/** Depth of the contact windows. */
const WINDOW = 0.13
const BEVEL = 0.045
/** Degrees by which the camera stands to the left of the fingers, which shows it the flanks that the blue lamp lights. */
const YAW = -24
const TRAVEL = 3.5
/** The idle hand: how far it moves the housing to each side, how often, and how long it waits after the reader has let go. */
const NUDGE = 0.4, EVERY = 5, WAIT = 3.5

// The spring at the end of the slab, seen from above. The neck carries two leaves
// outwards to a rigid bar. Two more leaves run back from the bar to an anchor on
// the wafer. Each pair of leaves takes half of the movement.
const NECK = 1.2, NOSE = 1.5
const LEAF = 0.11
const OUT = 5.9, BAR = 0.55
const MOVED = [-1.05, -0.55], HELD = [-3.55, -3.05]
const ANCHOR: [number, number] = [-5, -2.75]

const holeX = (column: number) => FIRST + (column + 0.5) * PITCH
const holeY = (row: number) => (row - (ROWS - 1) / 2) * PITCH

type Flat = [number, number]
type Point = [number, number, number]
/** Edges with the material on their left: anticlockwise around a part, clockwise around a hole. Open edges are where the next piece of the same part follows. */
interface Contour { points: Flat[]; open?: number[] }

/** Cuts a part out of a plate that lies between two heights. Every edge gets a chamfer that can catch a lamp, except the open ones. */
function cut(contours: Contour[], bottom: number, top: number, bevel = BEVEL) {
  const position: number[] = [], normal: number[] = []
  const face = (n: Point, ...corners: Point[]) => {
    for (let i = 2; i < corners.length; i++) for (const corner of [corners[0], corners[i - 1], corners[i]]) { position.push(...corner); normal.push(...n) }
  }
  // The flat top and bottom are smaller than the part by the chamfer. Each corner moves to where its two edges meet again.
  const inset = contours.map(({ points, open = [] }) => points.map((point, i): Flat => {
    const last = (i + points.length - 1) % points.length
    const [[ax, ay, a], [bx, by, b]] = [last, i].map(edge => {
      const from = points[edge], to = points[(edge + 1) % points.length], length = Math.hypot(to[0] - from[0], to[1] - from[1])
      return [(from[1] - to[1]) / length, (to[0] - from[0]) / length, open.includes(edge) ? 0 : bevel]
    })
    const turn = ax * by - ay * bx
    return Math.abs(turn) < 1e-6 ? [point[0] + bx * b, point[1] + by * b] : [point[0] + (a * by - b * ay) / turn, point[1] + (b * ax - a * bx) / turn]
  }))
  const flat = inset.flat(), [outline, ...holes] = inset.map(points => points.map(([x, y]) => new THREE.Vector2(x, y)))
  for (const triangle of THREE.ShapeUtils.triangulateShape(outline, holes)) {
    const [a, b, c] = triangle.map(i => flat[i])
    const left = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, [d, e] = left ? [b, c] : [c, b]
    face([0, 0, 1], [...a, top], [...d, top], [...e, top])
    face([0, 0, -1], [...a, bottom], [...e, bottom], [...d, bottom])
  }
  const low = bottom + bevel, high = top - bevel, half = Math.SQRT1_2
  contours.forEach(({ points, open = [] }, k) => points.forEach((a, i) => {
    if (open.includes(i)) return
    const j = (i + 1) % points.length, b = points[j], c = inset[k][j], d = inset[k][i]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (b[1] - a[1]) / length, y = (a[0] - b[0]) / length
    face([x, y, 0], [...a, low], [...b, low], [...b, high], [...a, high])
    face([x * half, y * half, half], [...a, high], [...b, high], [...c, top], [...d, top])
    face([x * half, y * half, -half], [...d, bottom], [...c, bottom], [...b, low], [...a, low])
  }))
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return geometry
}

/** A rectangle with its corners cut off. */
function plaque(x: Flat, y: Flat, corner: number): Flat[] {
  const [x0, x1] = [Math.min(...x), Math.max(...x)], [y0, y1] = [Math.min(...y), Math.max(...y)], c = corner
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]]
}
/** A box with all its edges chamfered. */
const block = (x: Flat, y: Flat, z: Flat, bevel = BEVEL) => cut([{ points: plaque(x, y, bevel) }], z[0], z[1], bevel)

/** A pillar that stands on the wafer, with a shallow contact window etched into its top. */
function pillar(x: Flat, y: Flat, rim: number) {
  const within = ([from, to]: Flat): Flat => [Math.min(from, to) + rim, Math.max(from, to) - rim]
  // The rim reaches down into the shaft, which hides its lower chamfer.
  return [
    block(x, y, [0, TOP - WINDOW]),
    cut([{ points: plaque(x, y, BEVEL) }, { points: plaque(within(x), within(y), 0.02).reverse() }], TOP - WINDOW - 2 * BEVEL - 0.02, TOP)
  ]
}

const join = (parts: THREE.BufferGeometry[]) => {
  const whole = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return whole
}

/**
 * The slab with its fingers, its neck and its etched holes. All cells are alike, so one is cut and copied along x.
 * The cuts between them run where the slab is plain, halfway between a finger and the next holes.
 */
function massGeometry(cells: number, fine: boolean) {
  const m = MOVING / 2, seam = (m + PITCH / 2 - HOLE / 2) / 2, end = FIRST + cells * PITCH
  const start = FIRST + seam, next = start + PITCH
  const holes = (column: number) => Array.from({ length: ROWS }, (_, row): Contour => {
    const x = holeX(column), y = holeY(row), h = HOLE / 2
    return { points: (fine ? plaque([x - h, x + h], [y - h, y + h], 0.13) : [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]] satisfies Flat[]).reverse() }
  })
  /** The way around one finger, on the near side of the slab (-1) or on the far side (1). */
  const around = (x: number, side: number): Flat[] => [[x + side * m, side * HALF], [x + side * m, side * (HALF + REACH)], [x - side * m, side * (HALF + REACH)], [x - side * m, side * HALF]]
  const first = cut([{
    points: [[0, -HALF], ...around(FIRST, -1), [start, -HALF], [start, HALF], ...around(FIRST, 1), [0, HALF], [0, NECK], [-NOSE, NECK], [-NOSE, -NECK], [0, -NECK]],
    open: [5]
  }], UNDER, TOP)
  const cell = cut([{ points: [[start, -HALF], ...around(FIRST + PITCH, -1), [next, -HALF], [next, HALF], ...around(FIRST + PITCH, 1), [start, HALF]], open: [5, 11] }, ...holes(0)], UNDER, TOP)
  const last = cut([{ points: [[end - PITCH + seam, -HALF], [end, -HALF], [end, HALF], [end - PITCH + seam, HALF]], open: [3] }, ...holes(cells - 1)], UNDER, TOP)
  const { position, normal } = cell.attributes, size = position.array.length
  const places = new Float32Array(size * (cells - 1)), faces = new Float32Array(size * (cells - 1))
  for (let i = 0, at = 0; i < cells - 1; i++) for (let k = 0; k < size; k++, at++) {
    places[at] = position.array[k] + (k % 3 ? 0 : i * PITCH)
    faces[at] = normal.array[k]
  }
  cell.setAttribute('position', new THREE.BufferAttribute(places, 3)).setAttribute('normal', new THREE.BufferAttribute(faces, 3))
  const whole = join([first, cell, last])
  // Neighbours meet at exactly the same places once these lie on a fine grid.
  const all = whole.attributes.position.array
  for (let i = 0; i < all.length; i += 3) all[i] = Math.round(all[i] * 4096) / 4096
  return whole
}

/** Leaves of the springs. Their vertices are moved along the bending line of a clamped beam. */
function createLeaves(material: THREE.Material, segments: number) {
  // Cross-section in (x, z), chamfered at the top, with one normal for each side.
  const w = LEAF / 2, b = 0.025
  const ring: [number, number][] = [[-w, UNDER], [w, UNDER], [w, TOP - b], [w - b, TOP], [-w + b, TOP], [-w, TOP - b]]
  const leaves = [-1, 1].flatMap(side => [...MOVED.map(x => ({ x, side, held: false })), ...HELD.map(x => ({ x, side, held: true }))])
  const perRing = ring.length * 2
  const count = leaves.length * (segments + 1) * perRing
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3)
  const index: number[] = []
  leaves.forEach((leaf, l) => {
    for (let j = 0; j < segments; j++) for (let k = 0; k < ring.length; k++) {
      const a = (l * (segments + 1) + j) * perRing + k * 2, c = a + perRing
      if (leaf.side > 0) index.push(a, c, a + 1, a + 1, c, c + 1)
      else index.push(a, a + 1, c, a + 1, c + 1, c)
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage))
  geometry.setIndex(index)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return {
    mesh,
    /** Bends every leaf for a mass that sits at x relative to the housing. */
    bend(x: number) {
      let v = 0
      for (const leaf of leaves) for (let j = 0; j <= segments; j++) {
        const s = j / segments, start = leaf.held ? 0 : x
        const shift = start + (x / 2 - start) * beamShape(s)
        const slope = (x / 2 - start) * beamSlope(s) / (OUT - NECK) * leaf.side
        // Both ends run a little way into the part that holds them.
        const y = leaf.side * lerp(NECK - 0.06, OUT + 0.06, s)
        for (let k = 0; k < ring.length; k++) {
          const from = ring[k], to = ring[(k + 1) % ring.length]
          const nx = to[1] - from[1], nz = from[0] - to[0], size = Math.hypot(nx, nx * slope, nz)
          for (const point of [from, to]) {
            position[v] = leaf.x + shift + point[0]; position[v + 1] = y; position[v + 2] = point[1]
            normal[v] = nx / size; normal[v + 1] = -nx * slope / size; normal[v + 2] = nz / size
            v += 3
          }
        }
      }
      geometry.attributes.position.needsUpdate = true
      geometry.attributes.normal.needsUpdate = true
    },
    dispose() { geometry.dispose() }
  }
}

/** Marks left by the etch: grooves down the walls, ripples across them and a soft grain on the polished tops. */
async function etchTile(pause: SetContext['pause']) {
  const size = 256, random = seeded(23), ease = (t: number) => t * t * (3 - 2 * t)
  const groove = new Float32Array(size * size), grain = new Float32Array(size * size)
  /** Adds smooth noise on a grid that repeats. Whole rows are blended first, which is several times faster than pixel by pixel. */
  const add = (out: Float32Array, across: number, down: number, weight: number) => {
    const grid = Float32Array.from({ length: across * down }, random), row = new Float32Array(across + 1)
    const cell = Uint16Array.from({ length: size }, (_, x) => x * across / size), part = Float32Array.from({ length: size }, (_, x) => ease(x * across / size % 1))
    for (let y = 0; y < size; y++) {
      const v = y * down / size, above = Math.floor(v) * across, below = (Math.floor(v) + 1) % down * across, t = ease(v % 1)
      for (let i = 0; i <= across; i++) row[i] = lerp(grid[above + i % across], grid[below + i % across], t) * weight
      for (let x = 0, at = y * size; x < size; x++) out[at + x] += row[cell[x]] + (row[cell[x] + 1] - row[cell[x]]) * part[x]
    }
  }
  for (const [across, down, weight] of [[32, 2, 0.45], [80, 3, 0.35], [128, 5, 0.2]]) add(groove, across, down, weight)
  await pause()
  for (const [across, down, weight] of [[5, 5, 0.5], [13, 13, 0.3], [40, 40, 0.2]]) add(grain, across, down, weight)
  await pause()
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    pixels[i * 4] = groove[i] * 255
    pixels[i * 4 + 1] = (0.5 + 0.5 * Math.sin(Math.floor(i / size) / size * Math.PI * 48 + groove[i] * 1.5)) * 255
    pixels[i * 4 + 2] = grain[i] * 255
    pixels[i * 4 + 3] = 255
  }
  const tile = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.anisotropy = 8
  tile.needsUpdate = true
  return tile
}

type Part = 'mass' | 'comb' | 'plain'

/**
 * Pale etched silicon with polished tops, darker walls and bright edges. The lamps
 * are too low to reach the bottom of the gaps, so most of what can be seen in there
 * is light that one wall throws on the wall across from it. That first bounce has a
 * closed form for two parallel walls. It is worked out per pixel from the width of
 * the gap, which changes as the mass moves.
 */
function siliconMaterial(part: Part, tile: THREE.Texture, shift: THREE.IUniform<number>) {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.72, 0.725, 0.74, THREE.LinearSRGBColorSpace), roughness: 0.4, metalness: 0 })
  const f = (value: number) => value.toFixed(4)
  const room = {
    mass: /* glsl */`
      if (q.x < 0.03) return 9.0;
      if (abs(q.y) > ${f(HALF + 0.02)}) return abs(n.x) > 0.5 ? ${f(GAP)} - n.x * uShift : 1.1;
      if (abs(q.y) > ${f(HALF - 0.02)}) return 0.9;
      return ${f(HOLE)};`,
    comb: /* glsl */`
      if (abs(q.y) > ${f(OUTER - 0.04)}) return abs(n.x) > 0.5 ? 0.9 : 6.0;
      if (abs(n.y) > 0.5) return 0.9;
      float cell = (fract((q.x - ${f(FIRST)}) / ${f(PITCH)}) - 0.5) * ${f(PITCH)};
      return abs(cell) < ${f(SLIT / 2 + 0.02)} ? ${f(SLIT)} : ${f(GAP)} + n.x * uShift;`,
    plain: 'return 9.0;'
  }[part]
  material.customProgramCacheKey = () => `silicon-${part}`
  material.onBeforeCompile = shader => {
    shader.uniforms.uEtch = { value: tile }
    shader.uniforms.uShift = shift
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPart; varying vec3 vFace;')
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vPart = position; vFace = normal;
        #ifdef USE_INSTANCING
          vPart = (instanceMatrix * vec4(position, 1.0)).xyz; vFace = mat3(instanceMatrix) * normal;
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vPart; varying vec3 vFace;
        uniform sampler2D uEtch; uniform float uShift;
        /** Free space in front of a wall, measured along its normal n. */
        float room(vec3 q, vec3 n) {${room}}
        /** Share of what depth d can see that is taken up by a strip 0 to h deep on the wall across a gap r wide. */
        float facing(float d, float h, float r) { return 0.5 * (d / length(vec2(d, r)) + (h - d) / length(vec2(h - d, r))); }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 face = normalize(vFace);
        float wall = smoothstep(0.85, 0.95, 1.0 - abs(face.z));
        float edge = smoothstep(0.2, 0.4, abs(face.z)) * (1.0 - smoothstep(0.9, 0.99, abs(face.z)));
        vec2 along = vec2(abs(face.x) > abs(face.y) ? vPart.y : vPart.x, vPart.z) * 0.7;
        vec4 etch = texture2D(uEtch, along), sheen = texture2D(uEtch, vPart.xy * 0.11);
        diffuseColor.rgb *= mix(mix(0.78 + 0.16 * sheen.b, 0.52 + 0.03 * etch.r, wall), 1.25, edge);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = mix(0.3 + 0.16 * sheen.b, 0.6, wall);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        if (wall > 0.0) {
          vec2 e = vec2(1.0 / 256.0, 0.0);
          float across = (texture2D(uEtch, along + e.xy).r - etch.r) * 0.25, down = (texture2D(uEtch, along + e.yx).g - etch.g) * 0.08;
          vec3 side = abs(face.x) > abs(face.y) ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          normal = normalize(normal - wall * (viewMatrix * vec4(side * across + vec3(0.0, 0.0, down), 0.0)).xyz);
        }`)
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        #if NUM_SPOT_LIGHT_MAPS == 2
        if (wall > 0.0) {
          float r = max(room(vPart, face), 0.02), d = max(${f(TOP)} - vPart.z, 0.0);
          float sky = 1.0 - d / length(vec2(d, r));
          vec3 thrown = vec3(0.0);
          #define THROW(I) { \
            IncidentLight lamp; getSpotLightInfo(spotLights[I], geometryPosition, lamp); \
            vec3 beam = lamp.color * texture2D(spotLightMap[I], vSpotLightCoord[I].xy / vSpotLightCoord[I].w).rgb; \
            vec3 to = inverseTransformDirection(lamp.direction, viewMatrix); \
            float hit = max(-dot(face, to), 0.0); \
            thrown += beam * hit * facing(d, min(r * to.z / max(hit, 0.01), ${f(THICK)}), r); }
          THROW(0)
          THROW(1)
          reflectedLight.indirectDiffuse *= mix(1.0, sky, wall);
          reflectedLight.indirectDiffuse += wall * thrown * material.diffuseContribution * BRDF_Lambert(material.diffuseContribution);
          reflectedLight.indirectSpecular *= mix(1.0, sky, wall);
        }
        #endif`)
  }
  return material
}

/** Polished wafer: a dark satin surface that mirrors what stands on it. */
function createWafer(quality: Quality) {
  const target = quality === 'high' ? new THREE.WebGLRenderTarget(1280, 800, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }) : null
  const matrix = new THREE.Matrix4()
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.042, 0.042, 0.045, THREE.LinearSRGBColorSpace), roughness: 0.42, metalness: 0 })
  material.customProgramCacheKey = () => `wafer-${target ? 'mirror' : 'plain'}`
  if (target) material.onBeforeCompile = shader => {
    shader.uniforms.uMirror = { value: target.texture }
    shader.uniforms.uMirrorMatrix = { value: matrix }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uMirrorMatrix; varying vec4 vMirror;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMirror = uMirrorMatrix * modelMatrix * vec4(position, 1.0);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMirror; varying vec4 vMirror;')
      .replace('#include <opaque_fragment>', /* glsl */`
        float graze = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 5.0);
        // Four samples in a turned square smooth the edges, which the small reflection is drawn without.
        vec2 at = vMirror.xy / vMirror.w, texel = 1.5 / vec2(textureSize(uMirror, 0));
        vec3 seen = vec3(0.0);
        for (int i = 0; i < 4; i++) seen += textureLod(uMirror, at + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * mat2(1.0, 0.5, -0.5, 1.0) * texel, 1.0).rgb * 0.25;
        outgoingLight += seen * (0.16 + 0.84 * graze);
        #include <opaque_fragment>`)
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), material)
  mesh.receiveShadow = true

  const mirror = new THREE.PerspectiveCamera()
  mirror.matrixAutoUpdate = mirror.matrixWorldAutoUpdate = false
  const flip = new THREE.Matrix4().makeScale(1, 1, -1), handed = new THREE.Matrix4().makeScale(1, -1, 1)
  const half = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  return {
    mesh,
    /** Draws the reflection. The shadow maps are drawn here once and kept for the main picture. */
    reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      if (!target) return
      camera.updateMatrixWorld()
      mirror.projectionMatrix.copy(camera.projectionMatrix)
      // The mirrored camera is upside down, so a picture that is shifted upwards has to shift the other way.
      mirror.projectionMatrix.elements[9] *= -1
      mirror.matrixWorld.copy(flip).multiply(camera.matrixWorld).multiply(handed)
      mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert()
      matrix.copy(half).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse)
      const before = renderer.getRenderTarget()
      mesh.visible = false
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, mirror)
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(before)
      mesh.visible = true
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); target?.dispose() }
  }
}

export const create = async ({ renderer, quality, still, pause }: SetContext): Promise<SiliconSet> => {
  const high = quality === 'high'
  /** Pairs of fingers along the slab, and where along it the flight begins. */
  const cells = high ? 40 : 28, start = high ? 34 : 22
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, 1, 1, 200)
  const air = createAir(renderer)
  scene.environment = air.texture
  scene.environmentIntensity = 0.35
  scene.environmentRotation.set(0, 0, THREE.MathUtils.degToRad(YAW))
  const mist = scene.fog = new THREE.Fog(0x000000, 50, 110)
  await pause()

  // Both lamps stand far off and behind the structure, blue on the left and yellow on the right, so that
  // their pools cover it evenly. The walls that face the camera then show how the light passes on from wall to wall.
  const far = { elevation: 26, distance: 60, level: 1.9 }
  const lamps = createLamps(quality, { azimuth: YAW + 148, ...far }, { azimuth: YAW + 16, ...far }, { radius: 0.9, normalBias: 0.012, bias: high ? 0 : -0.0001 })
  scene.add(lamps.group)
  const haze = { lamps, density: 0.00025, reach: 70 }

  await pause()
  const tile = await etchTile(pause)
  const shift: THREE.IUniform<number> = { value: 0 }
  const skin = { mass: siliconMaterial('mass', tile, shift), comb: siliconMaterial('comb', tile, shift), plain: siliconMaterial('plain', tile, shift) }

  /** Everything that belongs to the housing, and the mass that lags behind it. */
  const housing = new THREE.Group(), mass = new THREE.Group()
  scene.add(housing, mass)
  const solid = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  await pause()
  const slab = solid(massGeometry(cells, high), skin.mass, mass)
  await pause()

  // Fixed fingers. The two of a pair belong to different electrodes, so each has its own pillar and the pillars are staggered.
  const finger = (side: number, out: number) => {
    const x = side * (SLIT + FIXED) / 2, inside = side * (side > 0 ? SLIT / 2 - 0.12 : SLIT / 2)
    return join([
      block([x - FIXED / 2, x + FIXED / 2], [-out - 0.2, -INNER], [UNDER, TOP]),
      ...pillar([inside, inside + side * PILLAR], [-out - PILLAR, -out], 0.21)
    ])
  }
  const pairs = [finger(-1, OUTER), finger(1, OUTER + 1.5)].map(geometry => {
    const mesh = new THREE.InstancedMesh(geometry, skin.comb, cells * 2)
    const pose = new THREE.Matrix4()
    for (let i = 0; i < cells; i++) {
      mesh.setMatrixAt(i * 2, pose.makeTranslation(holeX(i), 0, 0))
      mesh.setMatrixAt(i * 2 + 1, pose.makeRotationZ(Math.PI).setPosition(holeX(i), 0, 0))
    }
    mesh.castShadow = mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    housing.add(mesh)
    return mesh
  })

  // The anchor of the springs, two posts that stop the slab before its fingers can touch, and the conductors under the pillars.
  const post = 0.4, stopX = holeX(0) + (HOLE - post) / 2 - exhibit.suspension.stop, end = FIRST + cells * PITCH
  const fixed = solid(join([
    ...pillar(ANCHOR, [-NECK, NECK], 0.5),
    block([ANCHOR[0] - 0.3, ANCHOR[1] + 0.3], [-NECK - 0.3, NECK + 0.3], [-0.02, 0.16], 0.03),
    ...[0, ROWS - 1].map(row => block([stopX - post / 2, stopX + post / 2], [holeY(row) - post / 2, holeY(row) + post / 2], [0, TOP])),
    ...[-1, 1].flatMap(side => [OUTER + 0.43, OUTER + 1.93].map(y => block([FIRST - 0.4, end], [side * y - 0.62, side * y + 0.62], [-0.02, 0.07], 0.02)))
  ]), skin.plain, housing)
  const bars = solid(join([-1, 1].map(side => block([HELD[0] - 0.3, MOVED[1] + 0.3], [side * OUT, side * (OUT + BAR)], [UNDER, TOP]))), skin.plain, housing)
  const leaves = createLeaves(skin.plain, high ? 28 : 14)
  housing.add(leaves.mesh)
  const wafer = createWafer(quality)
  housing.add(wafer.mesh)

  // The movement. A hand holds the housing, the housing carries the springs and the springs carry the mass.
  const hand: Housing = { position: 0, velocity: 0 }, body: Housing = { position: 0, velocity: 0 }, weight: MassState = { x: 0, v: 0 }
  let held = false, idle = WAIT - 0.8, left = 0
  const rail: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  const state = { at: 0, share: 0 }
  const move = (dt: number) => {
    if (!held) idle += dt
    // Nobody is pushing: bring the housing back to the middle and nudge it to and fro.
    const alone = !held && idle > WAIT
    const nudge = alone ? (Math.floor((idle - WAIT) / EVERY) % 2 ? -NUDGE : NUDGE) : 0
    for (left += dt; left >= exhibit.tick; left -= exhibit.tick) {
      if (alone) follow(hand, 0, 1.6, exhibit.tick)
      step(weight, follow(body, hand.position + nudge, exhibit.hand, exhibit.tick), exhibit.suspension, exhibit.tick)
    }
  }

  const eye = new THREE.Vector3(), look = new THREE.Vector3()
  return {
    scene, camera, state, rail, haze, travel: TRAVEL,
    look: { exposure: 1, glow: 0.45, vignette: 0.4 },
    busy: () => true,
    hold(at) {
      held = at !== null
      if (at === null) { idle = 0; return }
      hand.position = clamp(at, -1, 1) * TRAVEL
      hand.velocity = 0
    },
    before: r => wafer.reflect(r, scene, camera),
    update({ dt, p, pointer, aspect, height }) {
      if (still) {
        const push = hand.position / TRAVEL
        weight.x = staticDeflection(push * exhibit.suspension.stop * exhibit.suspension.omega ** 2, exhibit.suspension.omega)
        body.position = push * NUDGE
      } else move(dt)
      state.at = clamp((still ? hand.position : body.position) / TRAVEL, -1, 1)
      state.share = shareOfGap(weight.x)
      housing.position.x = body.position
      mass.position.x = body.position + weight.x
      shift.value = weight.x
      leaves.bend(weight.x)
      bars.position.x = weight.x / 2

      // An upright window needs its lower part for the words, so there the light ends below the near pillars.
      const tall = 1 - ramp(aspect, 0.85, 1.25), short = ramp(900 - height, 0, 260)
      const mix = (wide: number, upright: number) => lerp(wide, upright, tall)
      // The act begins with a flight. The camera runs low along the pillars, then climbs and backs away until the
      // springs come into view, and arrives before the words do. Once they have gone it lifts off again.
      const along = still ? 1 : ramp(p, 0.04, 0.6), climb = still ? 1 : ramp(p, 0.2, 0.62), leave = still ? 0 : Math.max(0, p - 0.84) / 0.16
      const fly = (from: number, to: number) => lerp(from, to, climb)
      const yaw = THREE.MathUtils.degToRad(fly(-42, YAW) + 1.6 * pointer.x), pitch = THREE.MathUtils.degToRad(fly(9, mix(24, 30)) + 7 * leave * leave - 0.8 * pointer.y)
      look.set(lerp(start, mix(6, 4.3), along) - 9 * leave * leave, fly(-9.5, mix(-2, -1)), fly(1.7, 1.5))
      eye.set(Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch))
        .multiplyScalar(fly(13, mix(31 + 4 * short, 35)) + 6 * leave * leave).add(look)
      camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(0.384, lerp(0.3, 0.44, ramp(aspect, 0.4, 0.9)) / aspect) * fly(mix(1.21, 1), 1)))
      camera.position.copy(eye)
      camera.lookAt(look)
      camera.setViewOffset(aspect, 1, fly(0, mix(-0.02, 0)) * aspect, fly(0.02, mix(0.17 + 0.06 * short, 0.305)), aspect, 1)
      mist.near = fly(22, 50)
      mist.far = fly(high ? 62 : 48, 110)
      rail[0].set(look.x, look.y, TOP)
      rail[1].set(look.x + 1, look.y, TOP)

      // The pools of light fly along. The yellow lamp starts in front of the pillars and moves round behind them.
      lamps.blue.light.angle = THREE.MathUtils.degToRad(fly(22, mix(23, 19)))
      lamps.yellow.light.angle = THREE.MathUtils.degToRad(fly(13, mix(13, 12)))
      lamps.yellow.pose.azimuth = YAW + fly(-6, 16)
      lamps.yellow.pose.level = mix(1.9, 1.7)
      lamps.blue.target.set(look.x + fly(6, mix(5, 5.2)), fly(-5, mix(-6, 1)), 1)
      lamps.yellow.target.set(look.x - fly(3, mix(2, 1.8)), fly(-6, mix(-3, -1)), 1)
      lamps.aim()
    },
    dispose() {
      wafer.dispose(); lamps.dispose(); air.dispose(); tile.dispose(); leaves.dispose()
      for (const material of Object.values(skin)) material.dispose()
      for (const mesh of [slab, fixed, bars, ...pairs]) mesh.geometry.dispose()
      for (const mesh of pairs) mesh.dispose()
    }
  }
}
