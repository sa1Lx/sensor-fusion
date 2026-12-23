// Noise as a skyline. The sensor never moves, and still every reading comes out
// different, so each sample is a slab of concrete that rises out of the apron
// exactly as tall as its reading. A white cord marks the truth and a blue cord
// marks the average. Averaging takes the noise away, and what stays is the blue
// film between the cords: the offset. Both lamps stand behind the wall, so the
// floor in front is lit only by what passes between the slabs.

import * as THREE from 'three'
import { identity } from '../../sim/orientation.ts'
import { gaussianSource, measure, record, sampleRate } from '../../sim/signal.ts'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { BLUE, YELLOW, approach, clamp, lerp, ramp, seeded } from '../rig/palette.ts'
import type { Frame, SetContext, StageSet } from '../rig/stage.ts'

/** Metres of concrete for 1 m/s², so 0.1 m/s² is one metre. Signal.astro says so. */
const SCALE = 10
/** Height of the white cord, a reading of zero, in metres. */
const ZERO = 3
/** The stream runs this many times slower than it is sampled. Signal.astro says so. */
const SLOW = 20
/** Distance from slab to slab, and the size of one slab. Most of its length waits below the floor. */
const PITCH = 0.5, THICK = 0.12, WIDE = 0.3, LONG = 7
/** The newest slab rises here, clear of the joints in the floor. */
const START = 1.7
/** The levelling staff stands at the head of the wall, in line with the edge that the cords run along. */
const STAFF = new THREE.Vector3(WIDE / 2 + 0.02, START - 0.75, 0), TALL = 5.4
/** Both lamps stand behind the wall, blue near its beginning and yellow further along. */
const BLUE_AT = new THREE.Vector3(-12, -1.5, 16), YELLOW_AT = new THREE.Vector3(-9, 13, 12)
const BLUE_AIM = new THREE.Vector3(2, 4, 0), YELLOW_AIM = new THREE.Vector3(2, 5, 0)
/** Angle of view and height of the camera at rest, beside the wall. */
const VIEW = 66, EYE = 2
/** Where the act opens: from a crane, looking down on the pattern. `horizon` is for the view at rest, as a share of the height. */
const OPENING = {
  wide: { horizon: 0.62, eye: new THREE.Vector3(11, -7, 11), at: new THREE.Vector3(1.5, 9, 0) },
  upright: { horizon: 0.39, eye: new THREE.Vector3(8, -14, 14), at: new THREE.Vector3(1, 6, 0) }
}

export interface SignalSet extends StageSet {
  /** Height of the beat in window heights. The entrance and the exit keep their pace however tall the page makes it. */
  length: number
  /** Each slab shows the average of this many samples up to its own. 1 is the reading itself. */
  average(samples: number): void
  /** In m/s²: the average of the readings on stage, and the scatter of the values that the slabs show. */
  readonly stats: { readonly mean: number; readonly scatter: number }
  /** The point on the edge of the staff at the height of a reading in m/s². The same vector every time. */
  mark(reading: number): THREE.Vector3
}

/** Every reading so far as running totals, so that any average is one subtraction. */
function createStream() {
  const SIZE = 1024
  const total = new Float64Array(SIZE)
  const rest = identity(), gaussian = gaussianSource(2718)
  let newest = -1
  const push = (value: number) => { newest++; total[(newest + 1) % SIZE] = total[newest % SIZE] + value }
  for (const sample of record(() => rest, 12)) push(sample.f[0])
  return {
    get newest() { return newest },
    next() { push(measure(rest, rest, 1 / sampleRate, (newest + 2) / sampleRate, gaussian).f[0]) },
    /** Mean of the n readings that end with number `at`. */
    average: (at: number, n: number) => (total[(at + 1) % SIZE] - total[(at + 1 - n) % SIZE]) / n
  }
}

/** A long prism with chamfered edges. The top is at z = 0 and the rest hangs below it. */
function slabGeometry(chamfer: number) {
  const ring = (z: number, inset: number) => {
    const x = WIDE / 2 - inset, y = THICK / 2 - inset, c = chamfer
    return [[x - c, -y], [x, c - y], [x, y - c], [x - c, y], [c - x, y], [-x, y - c], [-x, c - y], [c - x, -y]].map(([a, b]) => new THREE.Vector3(a, b, z))
  }
  const rings = [ring(-LONG, 0), ring(-chamfer, 0), ring(0, chamfer)]
  const points: THREE.Vector3[] = []
  for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) {
    const a = rings[r][i], b = rings[r][(i + 1) % 8], c = rings[r + 1][(i + 1) % 8], d = rings[r + 1][i]
    points.push(a, b, c, a, c, d)
  }
  for (let i = 1; i < 7; i++) points.push(rings[2][0], rings[2][i], rings[2][i + 1])
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  geometry.computeVertexNormals()
  return geometry
}

/** Tileable noise for the slabs: clouds, grain and air holes. */
async function concreteTile(pause: SetContext['pause']) {
  const size = 256, random = seeded(77)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const layer = (cells: number, octaves: number, gain: number) => {
    const out = new Float32Array(size * size)
    let total = 0
    for (let o = 0, amplitude = 1; o < octaves; o++, cells *= 2, amplitude *= gain) {
      const grid = new Float32Array(cells * cells)
      for (let i = 0; i < grid.length; i++) grid[i] = random()
      // Every row and every column of pixels falls between the same two knots of the grid.
      const left = new Uint16Array(size), right = new Uint16Array(size), share = new Float32Array(size)
      for (let i = 0; i < size; i++) {
        const at = i / size * cells
        left[i] = at
        right[i] = (left[i] + 1) % cells
        share[i] = smooth(at - left[i])
      }
      for (let y = 0, i = 0; y < size; y++) for (let x = 0, a = left[y] * cells, b = right[y] * cells; x < size; x++, i++) {
        const l = left[x], r = right[x], f = share[x]
        const near = grid[a + l] + (grid[a + r] - grid[a + l]) * f, far = grid[b + l] + (grid[b + r] - grid[b + l]) * f
        out[i] += amplitude * (near + (far - near) * share[y])
      }
      total += amplitude
    }
    for (let i = 0; i < out.length; i++) out[i] /= total
    return out
  }
  const clouds = layer(4, 5, 0.55)
  await pause()
  const grain = layer(64, 2, 0.8)
  await pause()
  const holes = layer(36, 2, 0.6)
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = clouds[i] * 255
    data[i * 4 + 1] = grain[i] * 255
    data[i * 4 + 2] = clamp((holes[i] - 0.78) * 12, 0, 1) * 255
    data[i * 4 + 3] = 255
  }
  const tile = new THREE.DataTexture(data, size, size)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.anisotropy = 4
  tile.needsUpdate = true
  return tile
}

/** Cast concrete that belongs to the slab: the marks travel with it when it rises or moves. */
function concreteMaterial(tile: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82 })
  material.color.setRGB(0.42, 0.42, 0.41, THREE.LinearSRGBColorSpace)
  material.onBeforeCompile = shader => {
    shader.uniforms.uTile = { value: tile }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float seed;\nvarying vec3 vSlab, vFace;\nvarying float vSeed, vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlab = position; vFace = normal; vSeed = seed; vUp = position.z + instanceMatrix[3].z;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform sampler2D uTile; varying vec3 vSlab, vFace; varying float vSeed, vUp;
        float castHeight(vec2 at) { return texture2D(uTile, at * 2.3).g * 0.45 - texture2D(uTile, at * 4.1).b * 0.9 + texture2D(uTile, at * 0.61).r * 1.1; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec3 side = abs(vFace);
        vec2 plain = side.z > 0.6 ? vSlab.xy : side.x > 0.6 ? vec2(vSlab.y + 0.6, vSlab.z) : vSlab.xz;
        vec2 mould = plain + vec2(vSeed * 7.31, vSeed * 3.17);
        float grain = texture2D(uTile, mould * 2.3).g, air = texture2D(uTile, mould * 4.1).b;
        float clouds = texture2D(uTile, mould * vec2(0.43, 0.19)).r, runs = texture2D(uTile, mould * vec2(1.9, 0.05)).r;
        diffuseColor.rgb *= (0.35 + 1.25 * clouds) * (0.8 + 0.4 * grain) * (0.7 + 0.6 * fract(vSeed * 5.3));
        diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.5, 0.75, runs);
        diffuseColor.rgb *= 1.0 - 0.6 * air;
        // Each pour leaves a faint line, and the form ties leave a pair of holes in the broad face.
        float lift = mod(-vSlab.z, 0.9), pour = smoothstep(0.014, 0.004, abs(lift - 0.45));
        vec2 tie = vec2(abs(vSlab.x) - 0.1, lift - 0.22);
        float hole = side.y > 0.6 ? 1.0 - smoothstep(0.014, 0.018, length(tie)) : 0.0;
        diffuseColor.rgb *= (1.0 - 0.3 * pour) * (1.0 - 0.85 * hole);
        // Little light finds its way down between the slabs.
        diffuseColor.rgb *= 0.4 + 0.6 * smoothstep(0.0, 0.9, vUp);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          float fade = 1.0 - smoothstep(5.0, 24.0, length(vViewPosition)), e = 0.008, here = castHeight(mould);
          vec2 slope = vec2(castHeight(mould + vec2(e, 0.0)), castHeight(mould + vec2(0.0, e))) - here;
          slope = slope * 1.1 * fade + vec2(0.0, pour * sign(lift - 0.45) * 0.25) * fade;
          if (hole > 0.0) slope += normalize(tie + 1e-4) * hole * 0.8;
          vec3 bump = side.z > 0.6 ? vec3(slope, 0.0) : side.x > 0.6 ? vec3(0.0, slope) : vec3(slope.x, 0.0, slope.y);
          normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz);
        }`)
  }
  return material
}

/**
 * The glow of the lamps in the air, for the surfaces behind the wall. With nothing in the beam it
 * has a closed form, so it costs next to nothing. `cover` darkens what lies below.
 */
function mistMaterial(tile: THREE.Texture, cover: number) {
  const vector = () => ({ value: new THREE.Vector3() }), colour = () => ({ value: new THREE.Color(0) })
  return new THREE.ShaderMaterial({
    uniforms: { tile: { value: tile }, cover: { value: cover }, blueAt: vector(), yellowAt: vector(), blueLight: colour(), yellowLight: colour() },
    vertexShader: 'varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }',
    fragmentShader: /* glsl */`
      varying vec3 vAt; uniform vec3 blueAt, yellowAt, blueLight, yellowLight; uniform sampler2D tile; uniform float cover;
      vec3 glow(vec3 ray, float from, float to, vec3 place, vec3 light) {
        vec3 start = cameraPosition - place;
        float along = dot(ray, start), away = 1.0 / sqrt(max(dot(start, start) - along * along, 2.0));
        float high = max(0.0, cameraPosition.z + ray.z * clamp(-along, from, to));
        return light * away * (atan((to + along) * away) - atan((from + along) * away)) * exp(-high * 0.11);
      }
      void main() {
        vec3 line = vAt - cameraPosition;
        float full = length(line);
        vec3 ray = line / full;
        // The lamps light nothing in front of the wall, so the glow starts where the line of sight passes it.
        float from = ray.x < 0.0 ? min(full, -cameraPosition.x / ray.x) : full;
        float smoke = 0.4 + 0.75 * texture2D(tile, ray.xz * 0.9 + 0.3).r * (0.6 + 0.8 * texture2D(tile, ray.xz * 2.3).r);
        gl_FragColor = vec4((glow(ray, from, full, blueAt, blueLight) + glow(ray, from, full, yellowAt, yellowLight)) * smoke, cover);
      }`,
    transparent: true, premultipliedAlpha: true, depthWrite: false
  })
}

/** Thin blue foil that the lamp shines on. `calm` says how much of it is there. */
function filmMaterial(tile: THREE.Texture) {
  return new THREE.ShaderMaterial({
    uniforms: { tile: { value: tile }, light: { value: new THREE.Color(0.03, 0.156, 0.6) } },
    vertexShader: `
      attribute float calm; varying float vCalm, vHigh; varying vec3 vAt;
      void main() { vCalm = calm; vHigh = uv.y; vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }`,
    fragmentShader: `
      varying float vCalm, vHigh; varying vec3 vAt; uniform sampler2D tile; uniform vec3 light;
      void main() {
        float folds = 0.7 + 0.6 * texture2D(tile, vAt.yz * vec2(0.13, 0.9)).r;
        gl_FragColor = vec4(light * folds * (0.6 + 0.4 * vHigh), 0.45) * vCalm;
      }`,
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide
  })
}

/** The painted face of the levelling staff. Every block is 0.02 m/s², every full bar 0.1 m/s². */
function staffPaint(length: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 64; canvas.height = 2048
  const ctx = canvas.getContext('2d')!
  const y = (metres: number) => canvas.height * (1 - metres / length)
  ctx.fillStyle = '#eceae2'
  ctx.fillRect(0, 0, 64, 2048)
  ctx.fillStyle = '#0b0c0d'
  for (let z = 0, i = 0; z < length; z += 0.2, i++) {
    const bar = Math.floor(z + 1e-6) % 2
    if (i % 2) ctx.fillRect(bar ? 32 : 0, y(z + 0.2), 32, y(z) - y(z + 0.2))
  }
  for (let z = 0; z <= length; z++) ctx.fillRect(0, y(z) - 5, 64, 10)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** Built in short steps, because the reader may be scrolling while it happens. */
export const create = async ({ renderer, quality, still, wake, pause }: SetContext): Promise<SignalSet> => {
  const high = quality === 'high'
  const count = high ? 300 : 150
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(VIEW, 1, 0.3, 500)
  const used: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { used.push(item); return item }
  const air = keep(createAir(renderer))
  scene.environment = air.texture
  scene.environmentIntensity = 0.25
  await pause()

  const floor = keep(createFloor({ size: 280, quality, joints: 5, wet: 0.45 }))
  floor.mesh.position.y = 90
  const lamps = keep(createLamps(quality, {}, {}, { beam: 34, radius: 0.24, shadow: high ? 3072 : 1024, normalBias: 0.012, reach: 5 }))
  // The only other light: a weak one from the front, so the shaded faces keep their shape.
  const fill = new THREE.DirectionalLight(0xffffff, 0.1)
  fill.position.set(9, -6, 4)
  scene.add(floor.mesh, lamps.group, fill)
  await pause()

  // The wall. Slabs only ever move, so their surface never stretches.
  const geometry = keep(slabGeometry(0.012))
  const seeds = new THREE.InstancedBufferAttribute(new Float32Array(count), 1)
  geometry.setAttribute('seed', seeds)
  const tile = keep(await concreteTile(pause))
  await pause()
  const wall = keep(new THREE.InstancedMesh(geometry, keep(concreteMaterial(tile)), count))
  wall.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  wall.frustumCulled = false
  wall.castShadow = wall.receiveShadow = true
  const plain = new THREE.Matrix4()
  for (let i = 0; i < count; i++) wall.setMatrixAt(i, plain)
  scene.add(wall)

  // Steel rails on both sides of the slot the slabs come out of.
  const end = START + count * PITCH + 2
  const steel = keep(new THREE.MeshStandardMaterial({ color: 0x9a9da0, metalness: 1, roughness: 0.38 }))
  const black = keep(new THREE.MeshBasicMaterial({ color: 0 }))
  const box = keep(new THREE.BoxGeometry(1, 1, 1))
  const block = (material: THREE.Material, w: number, d: number, h: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(box, material)
    mesh.scale.set(w, d, h); mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }
  const railFrom = START - 0.42, railLong = end - railFrom
  block(black, WIDE + 0.06, railLong, 0.004, 0, railFrom + railLong / 2, 0.004)
  for (const side of [-1, 1]) block(steel, 0.05, railLong, 0.03, side * (WIDE / 2 + 0.055), railFrom + railLong / 2, 0.008).receiveShadow = true
  block(steel, WIDE + 0.16, 0.05, 0.03, 0, railFrom, 0.008).receiveShadow = true

  // Behind the wall: dark ground, so that the light there does not compete with the light in front,
  // and a backdrop beyond its far end. Both carry the glow in the air.
  const sheet = keep(new THREE.PlaneGeometry(1, 1))
  const ground = keep(mistMaterial(tile, 0.85)), backdrop = keep(mistMaterial(tile, 0))
  const shade = new THREE.Mesh(sheet, ground), sky = new THREE.Mesh(sheet, backdrop)
  shade.scale.set(500, 260, 1)
  shade.position.set(-250 - WIDE / 2 - 0.08, 30, 0.005)
  sky.scale.set(500, 300, 1)
  sky.rotation.x = Math.PI / 2
  sky.position.set(-250, 160, 150)
  scene.add(shade, sky)

  await pause()

  // The levelling staff and the two cords that start at it.
  const paint = keep(staffPaint(TALL))
  const face = keep(new THREE.MeshStandardMaterial({ map: paint, roughness: 0.6, emissive: 0xffffff, emissiveMap: paint, emissiveIntensity: 0.12 }))
  const staff = new THREE.Mesh(box, [steel, steel, steel, face, steel, steel])
  staff.scale.set(0.15, 0.05, TALL)
  staff.position.set(STAFF.x, STAFF.y, TALL / 2)
  staff.castShadow = staff.receiveShadow = true
  scene.add(staff)
  block(steel, 0.3, 0.3, 0.02, STAFF.x, STAFF.y, 0.01).receiveShadow = true
  // Slightly thicker in the distance, so that the far end does not break up into dots.
  const cord = keep(new THREE.CylinderGeometry(0.07, 0.016, end - STAFF.y, 8).translate(0, (end - STAFF.y) / 2, 0))
  const truth = new THREE.Mesh(cord, keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 1.25, 1.2) })))
  const mean = new THREE.Mesh(cord, keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.42, 1.5) })))
  truth.position.set(STAFF.x, STAFF.y, ZERO)
  mean.position.set(STAFF.x, STAFF.y, ZERO)
  scene.add(truth, mean)

  // A film between the two cords, for the offset. It shows as far as the noise has gone.
  const calm = new THREE.BufferAttribute(new Float32Array((count + 1) * 2), 1)
  calm.setUsage(THREE.DynamicDrawUsage)
  const film = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1, count, 1)), keep(filmMaterial(tile)))
  film.geometry.setAttribute('calm', calm)
  film.rotation.set(Math.PI / 2, Math.PI / 2, 0)
  film.frustumCulled = false
  film.renderOrder = 2
  scene.add(film)

  // Boards that nobody sees shape the light, as black flags do on a film set.
  const unseen = keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }))
  const flag = (long: number, x: number, y: number) => {
    const mesh = new THREE.Mesh(sheet, unseen)
    mesh.scale.set(long, 40, 1)
    mesh.rotation.set(Math.PI / 2, Math.PI / 2, 0)
    mesh.position.set(x, y, 20)
    mesh.castShadow = true
    scene.add(mesh)
    return mesh
  }
  // The first hangs in front of the wall and cuts the light on the floor to one clean band, so the words stand on black.
  const board = flag(300, STAFF.x + 0.1, 60)
  // The others keep the blue lamp off the floor before the first slab, on both sides of the staff.
  flag(60, STAFF.x + 0.1, START - 30.15)
  flag(60, -WIDE / 2 - 0.08, STAFF.y - 30.13)

  // The yellow lamp hangs on a mast behind the skyline. Its foot is lost in the haze.
  const thin = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]), 1, 2))
  thin.magFilter = thin.minFilter = THREE.LinearFilter
  thin.repeat.set(1, 2)
  thin.needsUpdate = true
  const iron = { color: 0x101113, roughness: 0.7 }
  const pole = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(0.09, 0.14, YELLOW_AT.z + 1, 8).rotateX(Math.PI / 2)),
    keep(new THREE.MeshStandardMaterial({ ...iron, alphaMap: thin, transparent: true }))
  )
  pole.position.set(-0.7, 0.55, -(YELLOW_AT.z - 1) / 2)
  const hood = new THREE.Mesh(box, keep(new THREE.MeshStandardMaterial(iron)))
  hood.scale.set(1.15, 1.15, 0.7)
  hood.position.z = -0.4
  const lens = new THREE.Mesh(keep(new THREE.CircleGeometry(0.42, 32)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.9, 0.7) })))
  lens.position.z = -0.03
  const head = new THREE.Group()
  head.add(hood, lens)
  const mast = new THREE.Group()
  mast.add(pole, head)
  scene.add(mast)
  await pause()

  // Heights. Every slab is held by a spring, so it arrives with a small settle.
  const stream = createStream()
  const first = stream.newest
  const height = new Float32Array(count), speed = new Float32Array(count)
  /** Changes of the average that are on their way along the wall. The last one that has passed a slab counts. */
  let waves = [{ from: 0, samples: 1 }]
  // Real seconds. The clock of the stage runs slow when frames are scarce, and an answer should not.
  const clock = () => performance.now() / 1000
  let last = 0, travelled = 0
  const stats = { mean: 0, scatter: 0 }
  const samplesAt = (j: number, now: number) => {
    // A change takes its time where the camera is close and hurries through the distance.
    const passing = 2 * (1 - Math.exp(-j / 45))
    for (let i = waves.length - 1; i > 0; i--) if (now - waves[i].from > passing) return waves[i].samples
    return waves[0].samples
  }
  const born = (k: number, z: number) => { height[k % count] = z; speed[k % count] = 0; seeds.setX(k % count, (k * 0.61803) % 1); seeds.needsUpdate = true }
  for (let j = 0; j < count; j++) born(first - j, ZERO + SCALE * stream.average(first - j, 1))

  function pose(now: number, rise: number) {
    // After a pause the wall goes on from where it was.
    const dt = still ? 0 : Math.min(now - last, 0.5)
    last = now
    travelled += dt * sampleRate / SLOW
    const target = Math.floor(travelled)
    while (stream.newest - first < target) { stream.next(); born(stream.newest, -0.4) }
    const travel = travelled - target, newest = stream.newest, array = wall.instanceMatrix.array
    // The exact answer of a damped spring, so that long steps are as good as short ones.
    const w = 7, z = 0.72, wd = w * Math.sqrt(1 - z * z), fall = Math.exp(-z * w * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt)
    let sum = 0, square = 0
    for (let j = 0; j < count; j++) {
      const samples = samplesAt(j, now)
      const i = (newest - j) % count, value = stream.average(newest - j, samples), goal = ZERO + SCALE * value
      sum += value; square += value * value
      if (still) height[i] = goal
      else {
        const x = height[i] - goal, v = speed[i]
        height[i] = goal + fall * (x * (c + z * w / wd * s) + v * s / wd)
        speed[i] = fall * (v * (c - z * w / wd * s) - x * w * w / wd * s)
      }
      // The oldest sink back into the floor. When the act opens the wall comes up from the near end.
      const up = (1 - ramp(j + travel, count - 7, count - 1)) * ramp(rise * 2.2 - Math.min(1.2, j / 70), 0, 1)
      array[i * 16 + 13] = START + (j + travel) * PITCH
      array[i * 16 + 14] = lerp(-0.1, Math.max(0.03, height[i]), up)
      // An average of n samples leaves one part in the square root of n of the noise.
      const quiet = (1 - 1 / Math.sqrt(samples)) ** 2, shown = still ? quiet : approach(calm.getX(j), quiet, 3, dt)
      calm.setX(j, shown).setX(j + count + 1, shown)
    }
    calm.setX(count, calm.getX(count - 1)).setX(count * 2 + 1, calm.getX(count - 1))
    wall.instanceMatrix.needsUpdate = calm.needsUpdate = true
    if (waves.length > 1 && now - waves.at(-1)!.from > 2) waves = waves.slice(-1)
    stats.mean = stream.average(newest, count)
    stats.scatter = Math.sqrt(Math.max(0, square / count - (sum / count) ** 2))
    mean.position.z = ZERO + SCALE * stats.mean
    film.scale.set(end - STAFF.y, SCALE * stats.mean, 1)
    film.position.set(STAFF.x - 0.012, (end + STAFF.y) / 2, ZERO + SCALE * stats.mean / 2)
  }

  const eye = new THREE.Vector3(), look = new THREE.Vector3(), place = new THREE.Vector3(), point = new THREE.Vector3()

  /** Stands a lamp at a point, moved along the wall by `slide`, and turns it to its target. */
  const aim = (lamp: Lamp, from: THREE.Vector3, at: THREE.Vector3, slide: number, level: number) => {
    place.copy(from).y += slide
    const d = place.distanceTo(lamp.target.copy(at))
    lamp.pose.azimuth = THREE.MathUtils.radToDeg(Math.atan2(place.y - at.y, place.x - at.x))
    lamp.pose.elevation = THREE.MathUtils.radToDeg(Math.asin((place.z - at.z) / d))
    lamp.pose.distance = d
    lamp.pose.level = level
    lamp.aim()
  }

  /**
   * The camera looks straight along the wall and the picture is shifted, as with a view camera:
   * uprights stay upright, and the vanishing point lands exactly beside the words.
   */
  function shoot({ width, height: tallness, aspect, pointer }: Frame, seen: number, left: number) {
    const half = Math.tan(THREE.MathUtils.degToRad(VIEW / 2)), upright = aspect < 1
    const opening = upright ? OPENING.upright : OPENING.wide, { horizon } = opening
    // Where the wall ends and where the staff stands, as shares of the width. The words are 496 pixels wide,
    // and the readings beside the staff need about 80.
    const gutter = clamp(width * 0.044, 20, 72)
    const vanish = upright ? 0.88 : clamp(1 - (gutter + 522) / width, 0.42, 0.66)
    const near = upright ? clamp(84 / width, 0.12, 0.27) : (gutter + 78) / width
    const slope = (vanish - near) * 2 * aspect * half
    // Far enough away for the staff to end below the bar at the top of the page.
    const clear = (TALL - EYE) / (2 * half * (horizon - 82 / tallness))
    const depth = Math.max(clear, upright ? 0 : Math.min(7.5, 5.4 / slope))
    const lateral = STAFF.x + slope * depth
    // Down from the crane as the act opens, and a few steps along the wall as it leaves.
    const crane = 1 - ramp(seen, 0.1, 0.52), walk = 3 * ramp(left, 0.5, 0)
    eye.set(lateral + pointer.x * 0.25, STAFF.y - depth + walk, EYE + pointer.y * 0.25)
    look.set(eye.x, eye.y + 14, eye.z)
    camera.position.lerpVectors(eye, opening.eye, crane)
    camera.lookAt(look.lerp(opening.at, crane))
    camera.fov = lerp(VIEW, 50, crane)
    // The sideways shift comes last, so that the far end of the wall passes clear of the heading.
    camera.setViewOffset(width, tallness, (0.5 - vanish) * width * (1 - crane) ** 2, (0.5 - horizon) * tallness * (1 - crane), width, tallness)
    // The board hangs at the height where light from the blue lamp lands on the edge of the band.
    const band = Math.min(8, lateral - 1.1)
    board.position.z = BLUE_AT.z * (band - board.position.x) / (band - BLUE_AT.x) + 20
  }

  const set: SignalSet = {
    scene, camera, stats, length: 1,
    look: { exposure: 1, glow: 0.35, vignette: 0.25 },
    haze: { lamps, density: 0.0016, reach: 60 },
    busy: () => !still,
    average(samples) {
      if (samples === waves.at(-1)!.samples) return
      if (still) waves = [{ from: 0, samples }]
      else waves.push({ from: clock(), samples })
      wake()
    },
    mark: value => point.set(STAFF.x - 0.075, STAFF.y, ZERO + SCALE * value),
    update(frame) {
      // Window heights since the act took the stage, and window heights until it leaves.
      const seen = frame.p * set.length, left = set.length - seen
      pose(clock(), ramp(seen, 0.03, 0.34))
      shoot(frame, seen, left)
      // The pointer slides both lamps along the wall, and all the shadows turn.
      aim(lamps.blue, BLUE_AT, BLUE_AIM, frame.pointer.x * 2.5, 2.4)
      aim(lamps.yellow, YELLOW_AT, YELLOW_AIM, frame.pointer.x * 2.5, 1.3)
      mast.position.copy(lamps.yellow.light.position)
      head.lookAt(lamps.yellow.target)
      // In an upright window the lamp hangs behind the bar at the top of the page, and its mast alone would be a dark stripe.
      camera.updateMatrixWorld()
      const below = (0.5 - place.copy(mast.position).project(camera).y / 2) * frame.height
      pole.material.opacity = ramp(below, 40, 90)
      pole.visible = below > 40
      // Low quality has no haze pass, so the glow has to do the work of both.
      const thickness = high ? 0.00026 : 0.00048
      for (const { uniforms } of [ground, backdrop]) {
        uniforms.blueAt.value.copy(lamps.blue.light.position)
        uniforms.yellowAt.value.copy(lamps.yellow.light.position)
        uniforms.blueLight.value.copy(BLUE).multiplyScalar(lamps.blue.light.intensity * thickness)
        uniforms.yellowLight.value.copy(YELLOW).multiplyScalar(lamps.yellow.light.intensity * thickness * 1.85)
      }
    },
    before(r) {
      truth.visible = mean.visible = film.visible = false
      floor.reflect(r, scene, camera)
      truth.visible = mean.visible = film.visible = true
    },
    dispose() { for (const item of used) item.dispose() }
  }
  // The stage goes on with the shaders, which are work enough for a step of their own.
  await pause()
  return set
}
