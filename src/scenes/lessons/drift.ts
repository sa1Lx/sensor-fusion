// Day 03 opening scene: a spotlight that wanders off.
//
// A sensor lies still on a granite plate. The pool of blue light marks where it
// believes it is. As time runs the pool slides away, down a dark hall, while the
// camera backs off from a hand's width to a few hundred metres without a cut.
// The white mark is the true position and never moves. The red line from it to
// the light is the position error.
//
// This is a simulation of e_v = b t and e_x = ½ b t² from src/sim/drift.ts for a
// hypothetical constant bias of 0.01 m/s². It is not measured sensor performance.
// The sensor, the bench and the hall are conceptual.
//
// World frame: right handed, z up, one unit is one metre. The sensor is at x = 0
// and the estimate moves along +x. Distances are true. The size of the pool is
// not a value: it grows with the picture so that it can be seen.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { createImuModel } from '../imu/model.ts'
import { createAir } from '../rig/air.ts'
import { createLamps } from '../rig/lamps.ts'
import { glyphShapes } from '../rig/letters.ts'
import { mountSet } from '../rig/mount.ts'
import { approach, BLUE, clamp, CONCRETE, lerp, mark as tint, ramp, seeded, YELLOW, type Quality } from '../rig/palette.ts'
import type { Frame, SetContext, StageSet } from '../rig/stage.ts'
import { positionError, velocityError } from '../../sim/drift.ts'
import './drift.css'

const BIAS = 0.01 // m/s², the hypothetical bias quoted in the lesson
const DURATION = 300 // s
const END = positionError(BIAS, DURATION) // m, where the estimate ends up
const RUN_SECONDS = 8 // real seconds for the whole run
const WAIT_SECONDS = 3 // the macro view before the run starts by itself
const STILL_AT = 90 // s, the picture for reduced motion
const MARKS = [1, 2, 5, 10, 20, 50, 100, 200, 400] // m, painted on the floor

const deg = THREE.MathUtils.degToRad
/** The estimate: its line, its marker and the dot in its label. */
const ESTIMATE = new THREE.Color(tint.red)
/** Drawing order of the red marker. It comes after the beam, whose blue would turn it pink. */
const OVER_BEAM = 6

// ---------------------------------------------------------------- the clock
// The time lapse itself speeds up, so that every decade of distance gets its
// share of the run. Elapsed time, velocity and position always belong together.
const PACE = 3.5
const clockAt = (phase: number) => DURATION * Math.expm1(PACE * phase) / Math.expm1(PACE)
const phaseAt = (seconds: number) => Math.log1p(seconds / DURATION * Math.expm1(PACE)) / PACE

type Mode = 'wait' | 'run' | 'rewind' | 'rest'
interface Run { t: number; mode: Mode; left: number }

function advance(run: Run, dt: number) {
  if (run.mode === 'wait') {
    run.left -= dt
    if (run.left <= 0) run.mode = 'run'
  } else if (run.mode === 'run') {
    const phase = Math.min(1, phaseAt(run.t) + dt / RUN_SECONDS)
    run.t = phase >= 1 ? DURATION : clockAt(phase)
    if (phase >= 1) run.mode = 'rest'
  } else if (run.mode === 'rewind') {
    const phase = Math.max(0, phaseAt(run.t) - dt / 1.6)
    run.t = clockAt(phase)
    if (phase <= 0) { run.t = 0; run.mode = 'wait'; run.left = 0.9 }
  }
}

// --------------------------------------------------------------- the picture
const TOP = 0.7 // height of the granite surface above the floor
const PLATE = { x0: -0.34, x1: 0.26, y0: -0.15, y1: 0.3, thick: 0.08 }

/** What the page leaves free: whether the title stands over the picture, and the share of the height above the controls. */
interface Room { titled: boolean; free: number }
/** `tall` is the tangent of half the angle of view. `x` and `y` are the place of the sensor, as fractions from the top left. */
interface View { k: number; azimuth: number; ground: number; height: number; tall: number; x: number; y: number }

/**
 * Camera for a position error of `e` metres. Every term is smooth, so the picture never jumps.
 * It is composed for the part above the controls. On wide screens the title stands over the upper left,
 * so the sensor stays to the right of it at first and below it later.
 */
function viewFor(e: number, aspect: number, { titled, free }: Room): View {
  // 0 in the macro view, 1 in the far view, equal steps for equal factors of distance.
  const k = Math.log10(e / 0.05 + 1) / Math.log10(END / 0.05 + 1)
  const back = 1 - Math.exp(-((e / 0.36) ** 1.25)), shape = aspect / free
  const near = titled ? { x: 0.788 - 0.063 / shape, y: 0.44 + 0.39 / shape } : { x: 0.53, y: 0.63 }
  const far = titled ? { x: 0.81 - 0.33 / shape, y: 0.895 } : { x: 0.41, y: 0.915 }
  // While the light falls to the floor the sensor is lifted, so that the light stays above the controls.
  const lift = (titled ? 0.32 : 0.19) * ramp(k, 0.065, 0.23) * (1 - ramp(k, 0.21, 0.37))
  const size = lerp(titled ? Math.max(1, 2 / shape) : 1.15, 1, ramp(k, 0, 0.45))
  // At first the camera keeps to the side, because the bench would hide the light on the floor behind it.
  // Once the light is far enough out, the camera swings to a place behind the sensor, between the two inner rows of the hall.
  const side = lerp(41, 25.5, ramp(k, 0.03, 0.25))
  return {
    k,
    azimuth: deg(lerp(side, 12, ramp(k, 0.305, 0.47))),
    ground: (0.19 + 0.9 * back + 0.45 * e) * size,
    height: (0.12 + 0.72 * back + 0.17 * e) * size,
    tall: (titled ? 0.233 : 0.278) / free,
    x: lerp(near.x, far.x, ramp(k, 0.255, 0.4)),
    y: (lerp(near.y, far.y, ramp(k, 0.1, 0.51)) - lift) * free
  }
}

/** Points the camera so that the sensor appears at the wanted place in the picture. */
function aimCamera(camera: THREE.PerspectiveCamera, view: View) {
  const { azimuth, ground, height, tall } = view
  camera.position.set(-Math.cos(azimuth) * ground, -Math.sin(azimuth) * ground, TOP + 0.012 + height)
  const x = (view.x * 2 - 1) * tall * camera.aspect, y = (1 - view.y * 2) * tall
  const drop = -height / Math.hypot(ground, height)
  const pitch = Math.asin(clamp(Math.hypot(x, y, 1) * drop / Math.hypot(y, 1), -1, 1)) - Math.atan(y)
  const yaw = azimuth + Math.atan2(x, Math.cos(pitch) - y * Math.sin(pitch))
  camera.rotation.set(Math.PI / 2 + pitch, 0, yaw - Math.PI / 2, 'ZYX')
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tall))
}

// --------------------------------------------------------------- materials
/** Repeating noise: broad stains, fine grain, pits and streaks in four channels. */
function noiseTile() {
  const size = 256, random = seeded(303)
  const layer = (cells: number, octaves: number, gain: number) => {
    const out = new Float32Array(size * size)
    // For every pixel along an edge: the cell it lies in, the next one and how far it is on the way there.
    const cell = new Int32Array(size), next = new Int32Array(size), way = new Float64Array(size)
    let amplitude = 1, total = 0
    for (let o = 0; o < octaves; o++, cells *= 2, amplitude *= gain) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      total += amplitude
      for (let i = 0; i < size; i++) {
        const u = i / size * cells, f = u - Math.floor(u)
        cell[i] = Math.floor(u); next[i] = (cell[i] + 1) % cells; way[i] = f * f * (3 - 2 * f)
      }
      for (let y = 0; y < size; y++) {
        const a = cell[y] * cells, b = next[y] * cells, fv = way[y]
        for (let x = 0; x < size; x++) {
          const l = cell[x], r = next[x], fu = way[x]
          out[y * size + x] += amplitude * ((grid[a + l] * (1 - fu) + grid[a + r] * fu) * (1 - fv) + (grid[b + l] * (1 - fu) + grid[b + r] * fu) * fv)
        }
      }
    }
    return out.map(value => value / total)
  }
  const broad = layer(4, 5, 0.55), fine = layer(64, 3, 0.7), pits = layer(48, 2, 0.5), streak = layer(8, 4, 0.6)
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    pixels[i * 4] = broad[i] * 255
    pixels[i * 4 + 1] = fine[i] * 255
    pixels[i * 4 + 2] = Math.max(0, pits[i] - 0.66) * 3 * 255
    pixels[i * 4 + 3] = streak[i] * 255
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

interface Dress {
  key: string
  uniforms: Record<string, THREE.IUniform>
  head: string
  colour: string
  rough?: string
  bump?: string
  last?: string
}
/** Adds a surface worked out per pixel from the place in the world to a standard material. */
function dress(material: THREE.MeshStandardMaterial, { key, uniforms, head, colour, rough = '', bump = '', last = '' }: Dress) {
  material.customProgramCacheKey = () => `drift-${key}`
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;')
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        vec4 place = vec4(transformed, 1.0); vec3 facing = objectNormal;
        #ifdef USE_INSTANCING
          place = instanceMatrix * place; facing = mat3(instanceMatrix) * facing;
        #endif
        vPlace = (modelMatrix * place).xyz; vFacing = mat3(modelMatrix) * facing;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPlace; varying vec3 vFacing;\n${head}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${bump}`)
      .replace('#include <opaque_fragment>', `${last}\n#include <opaque_fragment>`)
  }
  return material
}

const vec3 = ({ r, g, b }: THREE.Color) => `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`

/** Light thrown back by the pool, as from a flat bright disc. The disc and its radius come in `uPool`. */
const BOUNCE_GLSL = /* glsl */`
  uniform vec4 uPool;
  vec3 bounced(vec3 at, vec3 n) {
    vec3 to = uPool.xyz - at; float d2 = dot(to, to), r2 = uPool.w * uPool.w; to /= sqrt(d2);
    return ${vec3(BLUE)} * r2 * max(dot(n, to), 0.0) * max(-to.z, 0.12) / (d2 + r2);
  }`

/** What the big surfaces of the hall share: noise, joints and the reach of both lamps. */
const HALL_GLSL = /* glsl */`
  uniform sampler2D uTile; uniform float uAmber, uHall;
  float grain(vec2 p) { return texture2D(uTile, p * 2.3).g * 0.45 + texture2D(uTile, p * 0.61 + 0.37).g * 0.33 + texture2D(uTile, vec2(p.x * 0.09, p.y * 0.21)).a * 0.22; }
  float stains(vec2 p) {
    return texture2D(uTile, p * 0.0043 + 0.7).r * 0.3 + texture2D(uTile, p * 0.021).r * 0.42 + texture2D(uTile, p * 0.083 + 0.31).r * 0.28;
  }
  // Share of a pixel covered by joints of a given width, one every so many metres. It fades instead of flickering far away.
  float lines(float p, float foot, float every, float width) {
    float a = (p + 0.5 * foot) / every + 0.5, b = (p - 0.5 * foot) / every + 0.5;
    float ia = floor(a) * width + clamp(fract(a) * every - 0.5 * (every - width), 0.0, width);
    float ib = floor(b) * width + clamp(fract(b) * every - 0.5 * (every - width), 0.0, width);
    return clamp((ia - ib) / foot, 0.0, 1.0);
  }
  // On neutral concrete the two lamps can be told apart by colour. Keeps a share of the yellow one.
  vec3 amber(vec3 light, float keep) {
    return light - ${vec3(YELLOW)} * max(0.0, light.r - ${BLUE.r.toFixed(4)} * light.b) * (1.0 - keep);
  }
  float reached(vec2 at) { return 1.0 - smoothstep(0.2, 1.0, length(at) / uAmber); }`

const MIRROR_GLSL = /* glsl */`
  uniform sampler2D uMirror; uniform mat4 uMirrorMatrix; uniform float uGloss;
  vec3 mirrored(vec3 at, vec2 shake, float blur) {
    vec4 c = uMirrorMatrix * vec4(at, 1.0);
    vec2 uv = c.xy / c.w + shake;
    vec3 sum = vec3(0.0);
    for (int i = -2; i <= 2; i++) sum += textureLod(uMirror, uv + vec2(0.0, float(i) * 0.007 * blur), blur).rgb * (3.0 - abs(float(i)));
    return sum / 9.0;
  }`

// ----------------------------------------------------------------- the light
/** Beam of a profile spot: an even disc with a clean edge and a trace of spill around it. */
const BEAM = deg(9.5)
const DISC = 0.8 // radius of the disc over the radius of the cone
function discTexture() {
  const size = 512, pixels = new Uint8Array(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1)
    const disc = (1 - ramp(r, DISC - 0.07, DISC + 0.02)) * (1 - 0.22 * (r / DISC) ** 2 + 0.05 * Math.exp(-(((r - 0.68) / 0.05) ** 2)))
    const spill = 0.045 * (1 - ramp(r, 0.5, 1))
    const at = (y * size + x) * 4
    pixels[at] = pixels[at + 1] = pixels[at + 2] = Math.round(255 * Math.min(1, Math.max(disc, spill)))
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** The beam in the air. Each pixel adds up the light along its path through the cone. */
function createShaft(tile: THREE.Texture) {
  const uniforms = {
    uTile: { value: tile }, uDrift: { value: 0 },
    uToBeam: { value: new THREE.Matrix4() }, uLength: { value: 1 }, uPower: { value: 0 },
    uSlope: { value: Math.tan(BEAM) * DISC }, uColour: { value: BLUE.clone() }
  }
  const geometry = new THREE.ConeGeometry(1.12, 1.25, 48, 1, true)
  geometry.translate(0, -0.625, 0)
  geometry.rotateX(-Math.PI / 2)
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec3 vPlace;
      void main() { vec4 p = modelMatrix * vec4(position, 1.0); vPlace = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uTile; uniform mat4 uToBeam; uniform float uLength, uPower, uSlope, uDrift; uniform vec3 uColour; varying vec3 vPlace;
      void main() {
        vec3 ray = normalize(vPlace - cameraPosition);
        vec3 o = (uToBeam * vec4(cameraPosition, 1.0)).xyz, d = mat3(uToBeam) * ray * uLength;
        float k = uSlope * uSlope;
        float a = dot(d.xy, d.xy) - k * d.z * d.z, b = dot(o.xy, d.xy) - k * o.z * d.z, c = dot(o.xy, o.xy) - k * o.z * o.z;
        float q = b * b - a * c;
        if (q <= 0.0 || a <= 0.0) discard;
        float root = sqrt(q), from = (-b - root) / a, to = (-b + root) / a;
        // The floor cuts the beam. In the mirror image the view comes from below it.
        float ground = -cameraPosition.z / ray.z / uLength;
        if (ray.z < 0.0) to = min(to, ground); else from = max(from, ground);
        from = max(from, 0.0);
        if (to <= from) discard;
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0, step = (to - from) / 10.0;
        for (int i = 0; i < 10; i++) {
          vec3 p = o + d * (from + (float(i) + noise) * step);
          float r = length(p.xy) / (uSlope * max(p.z, 0.05));
          // Thin smoke stands in the hall, and the beam sweeps through it.
          float smoke = textureLod(uTile, vec2(p.x * 3.3 + uDrift, p.z * 1.2), 0.0).r + textureLod(uTile, vec2(p.y * 4.9 - uDrift, p.z * 2.3 + 0.4), 0.0).r;
          sum += (1.0 - smoothstep(0.25, 1.0, r)) * smoothstep(0.02, 0.75, p.z) * (0.4 + 1.2 * smoothstep(0.72, 1.28, smoke));
        }
        gl_FragColor = vec4(uColour * uPower * sum * step / uSlope, 1.0);
      }`
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  const frame = new THREE.Matrix4(), size = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0)
  return {
    mesh, uniforms,
    follow(light: THREE.SpotLight, target: THREE.Vector3) {
      const length = light.position.distanceTo(target)
      // Beam frame: the lamp at the origin, +z along the light, the target at z = 1.
      frame.lookAt(target, light.position, up).setPosition(light.position)
      mesh.position.copy(light.position)
      mesh.quaternion.setFromRotationMatrix(frame)
      mesh.scale.set(length * Math.tan(BEAM), length * Math.tan(BEAM), length)
      uniforms.uToBeam.value.copy(frame).multiply(size.makeScale(length, length, length)).invert()
      uniforms.uLength.value = length
    },
    dispose() { geometry.dispose(); material.dispose() }
  }
}

// ---------------------------------------------------------------- the mirror
/** A blurred reflection for the lapped granite and the polished floor, taken in whichever plane is in view. */
function createMirror() {
  const target = new THREE.WebGLRenderTarget(960, 600, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const camera = new THREE.PerspectiveCamera()
  camera.matrixAutoUpdate = camera.matrixWorldAutoUpdate = false
  const matrix = new THREE.Matrix4(), flip = new THREE.Matrix4(), turn = new THREE.Matrix4().makeScale(1, -1, 1)
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4()
  const up = new THREE.Vector3(0, 0, 1), at = new THREE.Vector3()
  const picture: { value: THREE.Texture | null } = { value: target.texture }
  return {
    matrix, picture,
    draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, height: number, hide: THREE.Object3D[]) {
      view.updateMatrixWorld()
      camera.projectionMatrix.copy(view.projectionMatrix)
      flip.set(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 2 * height, 0, 0, 0, 1)
      // Reflect the camera, then turn its picture upside down so that triangles keep their winding.
      camera.matrixWorld.copy(flip).multiply(view.matrixWorld).multiply(turn)
      camera.matrix.copy(camera.matrixWorld)
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
      // The near plane lies in the mirror, so nothing below the surface is drawn.
      plane.setFromNormalAndCoplanarPoint(up, at.set(0, 0, height)).applyMatrix4(camera.matrixWorldInverse)
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
      const p = camera.projectionMatrix.elements
      corner.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
      clip.multiplyScalar(2 / clip.dot(corner))
      p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      matrix.copy(bias).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
      camera.layers.mask = view.layers.mask
      const before = renderer.getRenderTarget(), shown = hide.map(object => object.visible)
      for (const object of hide) object.visible = false
      // Whatever is mirrored must not look into the mirror itself.
      picture.value = null
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.setRenderTarget(before)
      picture.value = target.texture
      hide.forEach((object, i) => { object.visible = shown[i] })
    },
    dispose() { target.dispose() }
  }
}

// ----------------------------------------------------------------- the props
function merged(list: THREE.BufferGeometry[]) {
  const flat = list.map(geometry => {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(plain.attributes)) if (!['position', 'normal'].includes(name)) plain.deleteAttribute(name)
    if (plain !== geometry) geometry.dispose()
    return plain
  })
  const out = mergeGeometries(flat, false)
  for (const geometry of flat) geometry.dispose()
  return out
}
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, radius: number, segments = 2) =>
  new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, segments, radius).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)

/** What a reflecting surface needs from the mirror. */
interface MirrorLink { picture: THREE.IUniform<THREE.Texture | null>; matrix: THREE.Matrix4 }

/** Where the red line starts and ends on the plate, in metres from the true position. */
const LINE = { from: 0.034, to: PLATE.x1 - 0.002 }

/** Everything on the bench, in metres. */
async function createBench(quality: Quality, tile: THREE.Texture, air: THREE.Texture, mirror: MirrorLink, pool: THREE.IUniform<THREE.Vector4>, pause: () => Promise<void>) {
  const high = quality === 'high'
  const group = new THREE.Group(), small = new THREE.Group()
  const owned: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { owned.push(item); return item }
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // Granite. Crystals of three sizes, worked out in millimetres so that they stay crisp up close.
  const gloss = { value: 0 }, focus = { value: 1 }
  const granite = keep(dress(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 }), {
    key: high ? 'granite' : 'granite-low',
    uniforms: { uMirror: mirror.picture, uMirrorMatrix: { value: mirror.matrix }, uGloss: gloss, uFocus: focus, uTile: { value: tile }, uPool: pool },
    head: /* glsl */`
      uniform sampler2D uTile; uniform float uFocus;
      ${BOUNCE_GLSL}
      vec2 seed(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      // Nearest crystal: two random numbers, and the distance to its edge.
      vec3 crystal(vec2 p) {
        vec2 i = floor(p), f = p - i, id = vec2(0.0); float d1 = 9.0, d2 = 9.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(x, y), r = g + seed(i + g) - f; float d = dot(r, r);
          if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
        }
        return vec3(seed(id + 7.3), sqrt(d2) - sqrt(d1));
      }
      float strip(float at, float low, float high, float soft) { return smoothstep(low - soft, low + soft, at) * (1.0 - smoothstep(high - soft, high + soft, at)); }
      float stoneRough = 0.0;
      ${high ? MIRROR_GLSL : ''}`,
    colour: /* glsl */`
      vec3 way = abs(normalize(vFacing));
      vec2 mm = (way.z > 0.6 ? vPlace.xy : way.x > way.y ? vPlace.yz : vPlace.xz) * 1000.0;
      float foot = max(length(dFdx(mm)), length(dFdy(mm)));
      // Stone in front of the sensor and behind it is out of focus. Each size of crystal goes when the blur is wider than it.
      float blur = max(foot, 3.4 * abs(length(vViewPosition) / uFocus - 1.0)), fine = 1.0 - smoothstep(0.2, 0.75, blur), coarse = 1.0 - smoothstep(0.55, 2.1, blur);
      vec3 big = crystal(mm / 2.1), mid = crystal(mm / 0.9 + 17.0), tiny = crystal(mm / 0.42 + 41.0);
      float tone = 0.062 * (1.0 + 0.6 * (big.x - 0.5) * coarse);
      tone *= mix(1.0, 0.45, mix(0.3, step(0.62, mid.x) * smoothstep(0.0, 0.16, mid.z), coarse * 0.4 + fine * 0.6));
      tone = mix(tone, 0.12 + 0.2 * tiny.y, step(0.93, tiny.x) * smoothstep(0.0, 0.3, tiny.z) * fine);
      stoneRough = (mid.y - 0.5) * 0.24 * coarse + (tiny.y - 0.5) * 0.1 * fine;
      tone *= 0.8 + 0.4 * texture2D(uTile, mm * 0.0037).r;
      // The lower half of the sides is left as it came from the saw.
      float sawn = (1.0 - step(0.6, way.z)) * (1.0 - smoothstep(${(TOP - 0.03).toFixed(3)}, ${(TOP - 0.026).toFixed(3)}, vPlace.z));
      tone = mix(tone, tone * 0.6 + 0.05, sawn);
      diffuseColor.rgb = vec3(tone) * vec3(0.98, 1.0, 1.03);
      // White corner marks show where the sensor belongs.
      vec2 corner = abs(vPlace.xy) * 1000.0 - vec2(29.0, 38.0);
      float soft = max(blur * 0.5, 0.12), mark = max(strip(corner.x, -0.22, 0.22, soft) * strip(corner.y, -7.0, 0.22, soft), strip(corner.y, -0.22, 0.22, soft) * strip(corner.x, -7.0, 0.22, soft));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6), mark * step(0.9, way.z) * (1.0 - smoothstep(0.8, 2.4, foot)));`,
    rough: 'roughnessFactor = clamp(roughnessFactor + stoneRough + sawn * 0.4, 0.2, 1.0);',
    last: /* glsl */`outgoingLight += bounced(vPlace, normalize(vFacing)) * diffuseColor.rgb * 9.0;` + (high ? /* glsl */`
      if (way.z > 0.9 && uGloss > 0.0) {
        float graze = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 5.0);
        outgoingLight += min(mirrored(vPlace, vec2(0.0), 2.6), 1.2) * uGloss * (0.03 + 0.95 * graze);
      }` : '')
  }))
  const plate = add(merged([box(PLATE.x0, PLATE.x1, PLATE.y0, PLATE.y1, TOP - PLATE.thick, TOP, 0.0035, 2)]), granite)

  // The stand under it: two frames of steel box section on wide levelling feet. They support the plate a fifth
  // of its length from the ends, as is usual for a surface plate, which also leaves the view of the floor free.
  const paint = keep(dress(new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.46, metalness: 0.1 }), {
    key: 'steel', uniforms: { uPool: pool }, head: BOUNCE_GLSL, colour: '',
    last: 'outgoingLight += bounced(vPlace, normalize(vFacing)) * diffuseColor.rgb * 14.0;'
  }))
  const { x0, x1, y0, y1 } = PLATE, under = TOP - PLATE.thick, ends = [x0 + 0.13, x1 - 0.18], sides = [y0 + 0.12, y1 - 0.17]
  const bars: THREE.BufferGeometry[] = []
  const pad = (x: number, y: number, z: number, radius: number, tall: number) => bars.push(new THREE.CylinderGeometry(radius, radius, tall, 24).rotateX(Math.PI / 2).translate(x, y, z + tall / 2))
  for (const x of ends) {
    for (const y of sides) {
      bars.push(box(x, x + 0.05, y, y + 0.05, 0.08, under - 0.05, 0.004))
      pad(x + 0.025, y + 0.025, under - 0.013, 0.016, 0.014)
    }
    bars.push(box(x - 0.004, x + 0.054, y0 + 0.05, y1 - 0.05, under - 0.055, under - 0.012, 0.004))
    bars.push(box(x - 0.004, x + 0.054, y0 - 0.01, y1 + 0.01, 0.04, 0.085, 0.004))
    for (const y of [y0 + 0.02, y1 - 0.02]) { pad(x + 0.025, y, 0, 0.036, 0.016); pad(x + 0.025, y, 0.014, 0.01, 0.03) }
  }
  for (const z of [under - 0.052, 0.17]) for (const y of sides) bars.push(box(ends[0] + 0.05, ends[1], y + 0.005, y + 0.045, z, z + 0.04, 0.004))
  bars.push(box(ends[0], ends[1] + 0.05, sides[0] - 0.01, sides[1] + 0.06, 0.21, 0.222, 0.003))
  add(merged(bars), paint)
  await pause()

  // The sensor, lid up, with its x axis along the hall.
  const imu = createImuModel(quality)
  owned.push(imu)
  imu.root.scale.setScalar(0.01)
  imu.root.position.z = TOP + 0.012
  const shiny: THREE.MeshStandardMaterial[] = []
  imu.root.traverse(object => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    if (!high && !(mesh.material as THREE.Material).transparent) mesh.castShadow = mesh.receiveShadow = true
    shiny.push(mesh.material as THREE.MeshStandardMaterial)
  })
  const lid = (imu.root.getObjectByName('lid')!.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
  small.add(imu.root)
  await pause()

  // The mating plug and its cable, off to the logger that records the readings.
  const plugMetal = keep(new THREE.MeshStandardMaterial({ color: 0x9a9da1, metalness: 1, roughness: 0.34 }))
  const rubber = keep(new THREE.MeshStandardMaterial({ color: 0x0b0c0e, metalness: 0, roughness: 0.52 }))
  const axis = { y: 0.0095, z: TOP + 0.013 }
  const turned = (profile: [number, number][], knurl = 0) => {
    const geometry = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r / 1000, h / 1000)), high ? 72 : 28)
    if (knurl) {
      const p = geometry.getAttribute('position')
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i), p.getZ(i))
        if (r > 0.0072 && Math.round(Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2) * 72) % 2) { p.setX(i, p.getX(i) * knurl); p.setZ(i, p.getZ(i) * knurl) }
      }
      geometry.computeVertexNormals()
    }
    return geometry.rotateZ(Math.PI / 2).translate(-0.0245, axis.y, axis.z)
  }
  add(merged([
    turned([[6.2, 0], [7.3, 0.4], [7.5, 1.2], [7.5, 9.6], [7.2, 10.4]], 0.965),
    turned([[7.2, 10.4], [6.4, 10.8], [6.4, 13.4], [6.9, 13.8], [6.9, 19], [6.2, 20.4], [5.6, 20.6]])
  ]), plugMetal, small)
  add(merged([turned([[5.5, 20.4], [5.3, 24], [4.2, 33], [3.2, 40], [2.7, 41]])]), rubber, small)
  const lay = TOP + 0.0028
  const path = new THREE.CatmullRomCurve3([
    [-0.06, axis.y, axis.z], [-0.073, axis.y + 0.0004, axis.z - 0.0016], [-0.09, 0.012, lay + 0.0024], [-0.108, 0.021, lay], [-0.13, 0.043, lay],
    [-0.146, 0.08, lay], [-0.17, 0.125, lay], [-0.215, 0.15, lay], [-0.27, 0.148, lay], [-0.325, 0.142, lay + 0.0005], [-0.352, 0.14, TOP - 0.012], [-0.358, 0.14, TOP - 0.1],
    [-0.362, 0.142, 0.4], [-0.358, 0.13, 0.29], [-0.315, 0.1, 0.236], [-0.235, 0.08, 0.2256], [-0.15, 0.08, 0.24]
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.5)
  add(merged([new THREE.TubeGeometry(path, high ? 220 : 90, 0.0027, high ? 14 : 8)]), rubber, small)
  add(merged([box(-0.16, 0.02, 0.025, 0.125, 0.222, 0.272, 0.004)]), paint)

  await pause()

  // A steel rule with its zero at the true position, so the first centimetres can be read as well.
  const rule = ruleTexture(high ? 4096 : 2048)
  keep(rule)
  const black = keep(new THREE.MeshStandardMaterial({ color: 0x17191b, metalness: 0.6, roughness: 0.42 }))
  const face = keep(new THREE.MeshStandardMaterial({ map: rule, metalness: 0.1, roughness: 0.5 }))
  const strip = { x0: -0.004, x1: 0.251, y0: -0.082, y1: -0.056 }
  add(merged([box(strip.x0, strip.x1, strip.y0, strip.y1, TOP, TOP + 0.0012, 0.0003, 1)]), black, small)
  const top = new THREE.PlaneGeometry(strip.x1 - strip.x0, strip.y1 - strip.y0).translate((strip.x0 + strip.x1) / 2, (strip.y0 + strip.y1) / 2, TOP + 0.00125)
  const printed = add(top, face, small)
  printed.castShadow = false

  // On the plate the error is a thin red line from the sensor to the estimate. It goes on along the floor.
  const red = keep(new THREE.MeshBasicMaterial({ color: ESTIMATE, transparent: true }))
  const trace = add(new THREE.PlaneGeometry(1, 0.0011).translate(0.5, 0, 0), red, small)
  trace.castShadow = trace.receiveShadow = false
  trace.renderOrder = OVER_BEAM
  trace.position.set(LINE.from, 0, TOP + 0.0003)

  for (const material of [...shiny, plugMetal, rubber, black, face, granite, paint]) material.envMap = air
  group.add(small)
  return {
    group, small, plate, lid, trace, focus, shiny, metals: [plugMetal, rubber, black, face], stone: [granite, paint], gloss,
    dispose() { for (const item of owned) item.dispose() }
  }
}

/** Black anodised rule with white engraving, 250 mm long. */
function ruleTexture(width: number) {
  const canvas = document.createElement('canvas')
  const scale = width / 255
  canvas.width = width
  canvas.height = Math.round(26 * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#121416'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(scale, scale)
  ctx.fillStyle = '#eceae2'
  for (let mm = 0; mm <= 250; mm++) {
    const long = mm % 10 === 0 ? 9 : mm % 5 === 0 ? 6.6 : 4.4
    ctx.fillRect(4 + mm - 0.09, 0.6, 0.18, long)
  }
  ctx.font = '700 4.1px "Atkinson Hyperlegible Next", Arial, sans-serif'
  ctx.textBaseline = 'alphabetic'
  for (let mm = 10; mm <= 240; mm += 10) ctx.fillText(String(mm), 4 + mm + 0.7, 13.4)
  ctx.font = '600 3.1px "Atkinson Hyperlegible Next", Arial, sans-serif'
  ctx.fillText('mm', 5, 22)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

// ------------------------------------------------------------------ the hall
/** The second lamp stands far down the hall and never moves, so its shadows stand still. */
const FAR_LAMP = new THREE.Vector3(1350, -950, 290)
/** Middle of the part of the hall that it lights. */
const FAR_AIM = new THREE.Vector3(220, 0, 0)
const HALL = { rows: [42, 84, 126, -62, -104, -146], bay: 60, first: -5, bays: 20, wide: 4.4, tall: 80 }

function createHall(quality: Quality, tile: THREE.Texture, mirror: MirrorLink, pool: THREE.IUniform<THREE.Vector4>) {
  const high = quality === 'high'
  const owned: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { owned.push(item); return item }
  const group = new THREE.Group()
  const gloss = { value: 0 }, reach = { value: 0 }, bench = { value: 0 }
  const shared = { uTile: { value: tile }, uPool: pool, uAmber: { value: 1 }, uHall: { value: 0 } }

  // A power-floated slab, poured in rows of long bays.
  const slant = (TOP - PLATE.thick / 2) / FAR_LAMP.z
  const ground = keep(dress(new THREE.MeshStandardMaterial({ color: CONCRETE.clone().multiplyScalar(0.62), roughness: 0.56, metalness: 0 }), {
    key: high ? 'floor' : 'floor-low',
    uniforms: { ...shared, uMirror: mirror.picture, uMirrorMatrix: { value: mirror.matrix }, uGloss: gloss, uBench: bench },
    head: `${HALL_GLSL}${high ? MIRROR_GLSL : ''}
      uniform float uBench; uniform vec4 uPool;
      // Shadow of the plate on the bench in the light of the second lamp, for views in which a shadow map is too coarse for it.
      float shade(vec2 p) {
        vec2 d = abs(p + vec2(${(FAR_LAMP.x * slant).toFixed(3)}, ${(FAR_LAMP.y * slant).toFixed(3)}) - vec2(${(PLATE.x0 + PLATE.x1) / 2}, ${(PLATE.y0 + PLATE.y1) / 2})) - vec2(0.36, 0.3);
        return 1.0 - smoothstep(-0.08, 0.08, length(max(d, 0.0)) + min(max(d.x, d.y), 0.0));
      }`,
    colour: /* glsl */`
      vec2 fp = vPlace.xy, foot = max(fwidth(fp), 1e-5);
      float g = grain(fp), stain = stains(fp);
      vec4 mid = texture2D(uTile, fp * 0.083 + 0.31);
      diffuseColor.rgb *= 0.42 + 1.08 * stain + (g - 0.5) * 0.2;
      diffuseColor.rgb *= 1.0 - 0.4 * mid.b;
      vec2 slab = fp + vec2(0.0, 2.25);
      float row = floor(slab.y / 4.5);
      slab.x += fract(sin(row * 12.9898) * 43758.5453) * 7.6;
      float seam = 1.0 - (1.0 - lines(slab.y, foot.y, 4.5, 0.014)) * (1.0 - lines(slab.x, foot.x, 7.6, 0.014));
      float pour = 0.8 + 0.4 * fract(sin(dot(vec2(row, floor(slab.x / 7.6)), vec2(41.3, 289.1))) * 15731.743);
      diffuseColor.rgb *= mix(pour, 1.0, smoothstep(1.0, 5.0, max(foot.x, foot.y))) * (1.0 - 0.85 * seam);`,
    rough: 'roughnessFactor = clamp(roughnessFactor + (g - 0.5) * 0.4 + (stain - 0.5) * 0.3 + seam * 0.3, 0.3, 1.0);',
    bump: /* glsl */`{
      float fade = 1.0 - smoothstep(2.0, 16.0, length(vViewPosition));
      vec2 e = vec2(0.006, 0.0);
      vec2 slope = vec2(grain(fp + e.xy) - g, grain(fp + e.yx) - g) * 0.3 * fade;
      normal = normalize(normal - (viewMatrix * vec4(slope, 0.0, 0.0)).xyz);
    }`,
    last: /* glsl */`
      outgoingLight = amber(outgoingLight, reached(fp) * (1.0 - 0.9 * uBench * shade(fp)));
      // The air above the pool glows as well and lights the floor around it.
      vec2 off = (fp - uPool.xy) / uPool.w;
      outgoingLight += ${vec3(BLUE)} * diffuseColor.rgb * 0.9 * pow(1.0 + dot(off, off), -1.5) * step(uPool.z, 0.05);
      ${high ? /* glsl */`if (uGloss > 0.0) {
        float graze = pow(1.0 - clamp(dot(normalize(vViewPosition), normalize(vNormal)), 0.0, 1.0), 5.0);
        vec2 shake = (vec2(texture2D(uTile, fp * 0.11).r, texture2D(uTile, fp * 0.11 + 0.43).r) - 0.5) * 0.02;
        outgoingLight += mirrored(vPlace, shake, 2.4) * uGloss * (0.04 + 0.96 * graze) * (0.55 + 0.9 * stain);
      }` : ''}`
  }))
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(3600, 2400).translate(500, 0, 0)), ground)
  floor.receiveShadow = true
  group.add(floor)

  // Distances painted on the floor, measured from the sensor. Each mark is as large as its distance asks for.
  const paint = keep(dress(new THREE.MeshStandardMaterial({ color: 0xe9e9e2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
    key: 'paint', uniforms: { ...shared, uReach: reach },
    head: HALL_GLSL + '\nuniform float uReach; varying vec3 vMark;',
    colour: /* glsl */`
      vec2 fp = vPlace.xy;
      float g = grain(fp);
      float cover = smoothstep(0.2, 0.42, g * 0.6 + stains(fp) * 0.45);
      diffuseColor.rgb *= mix(0.32, 1.0, cover) * (0.9 + 0.2 * g);`,
    last: /* glsl */`
      outgoingLight = amber(outgoingLight, reached(fp));
      // White paint in the middle of the pool would glow over the red marker and turn it pink.
      outgoingLight *= min(1.0, 1.0 / max(1e-3, max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b))));
      // The paint stores light. It comes up where the pool has crossed it and then settles at a steady level.
      float passed = smoothstep(vMark.x * 0.985, vMark.x * 1.005, uReach);
      float fresh = exp(-1.6 * max(0.0, uReach / vMark.x - 1.0));
      float size = max(length(dFdx(vPlace.xy)), length(dFdy(vPlace.xy)));
      vec3 stored = vec3(0.86, 0.95, 1.0) * passed * (0.2 + 0.34 * fresh) * mix(0.4, 1.0, cover) * smoothstep(0.2, 1.0, vMark.y / size);
      // The line between the marks is the position error. It is red as far as the estimate has come.
      vec3 error = ${vec3(ESTIMATE)} * 0.9 * smoothstep(0.1, 0.7, vMark.y / size);
      outgoingLight = mix(outgoingLight + stored * (1.0 - vMark.z), error, passed * vMark.z);`
  }))
  const compile = paint.onBeforeCompile
  paint.onBeforeCompile = (shader, renderer) => {
    compile.call(paint, shader, renderer)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 mark; varying vec3 vMark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMark = mark;')
  }
  const marks = new THREE.Mesh(keep(markGeometry()), paint)
  marks.receiveShadow = true
  marks.renderOrder = 1
  group.add(marks)

  // Rows of slender columns that end somewhere in the dark.
  const concrete = keep(dress(new THREE.MeshStandardMaterial({ color: CONCRETE.clone().multiplyScalar(1.25), roughness: 0.85, metalness: 0 }), {
    key: 'column', uniforms: shared,
    head: HALL_GLSL + BOUNCE_GLSL,
    colour: /* glsl */`
      vec3 way = normalize(vFacing);
      vec2 fp = vec2(abs(way.x) > abs(way.y) ? vPlace.y : vPlace.x, vPlace.z);
      float g = grain(fp);
      diffuseColor.rgb *= 0.5 + 0.8 * stains(fp * vec2(1.0, 0.35)) + (g - 0.5) * 0.3;
      diffuseColor.rgb *= 1.0 - 0.45 * lines(vPlace.z, max(fwidth(vPlace.z), 1e-5), 3.0, 0.04);`,
    last: /* glsl */`
      outgoingLight = amber(outgoingLight, uHall * (1.0 - smoothstep(6.0, 42.0, vPlace.z)));
      outgoingLight += bounced(vPlace, way) * diffuseColor.rgb * 30.0 * (1.0 - smoothstep(24.0, 72.0, vPlace.z));`
  }))
  const half = HALL.wide / 2, cut = half - 0.35
  const outline = new THREE.Shape([[half, -cut], [half, cut], [cut, half], [-cut, half], [-half, cut], [-half, -cut], [-cut, -half], [cut, -half]].map(([x, y]) => new THREE.Vector2(x, y)))
  const columns = new THREE.InstancedMesh(keep(new THREE.ExtrudeGeometry(outline, { depth: HALL.tall, bevelEnabled: false })), concrete, HALL.rows.length * HALL.bays)
  const place = new THREE.Matrix4()
  HALL.rows.forEach((y, row) => {
    // Light from the second lamp to the bench passes midway between two columns of every row.
    const shift = (FAR_LAMP.x * Math.abs(y / FAR_LAMP.y) / HALL.bay + 0.5) % 1
    for (let i = 0; i < HALL.bays; i++) columns.setMatrixAt(row * HALL.bays + i, place.makeTranslation((HALL.first + i + shift) * HALL.bay, y, 0))
  })
  columns.castShadow = columns.receiveShadow = true
  columns.frustumCulled = false
  columns.layers.set(COLUMNS)
  group.add(columns)

  return {
    group, floor, marks, columns, reach, gloss, bench, amber: shared.uAmber, lit: shared.uHall,
    dispose() { columns.dispose(); for (const item of owned) item.dispose() }
  }
}
/** The columns have a layer of their own, because only the second lamp casts their shadows. */
const COLUMNS = 3

/** Bars, small ticks and numerals as flat shapes just above the floor. `mark` holds the distance, the width of a stroke and 1 for the line along the lane. */
function markGeometry() {
  const position: number[] = [], mark: number[] = []
  const lift = (d: number) => d * 3e-4
  const rect = (d: number, xa: number, xb: number, ya: number, yb: number, stroke: number) => {
    for (const [x, y] of [[xa, ya], [xb, ya], [xb, yb], [xa, ya], [xb, yb], [xa, yb]]) { position.push(x, y, lift(d)); mark.push(d, stroke, 0) }
  }
  const half = (d: number) => Math.min(d * 0.17, 13)
  // A line along the lane. It widens with distance, so it looks equally thin in every view.
  const lane = (xa: number, xb: number) => {
    const steps = 6, w = (x: number) => x * 0.003
    for (let i = 0; i < steps; i++) {
      const a = lerp(xa, xb, i / steps), b = lerp(xa, xb, (i + 1) / steps)
      for (const [x, side] of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) { position.push(x, side * w(x), lift(x)); mark.push(x, w(x) * 2, 1) }
    }
  }
  let from = 0.3
  for (const d of MARKS) {
    const thick = d * 0.012
    rect(d, d - thick / 2, d + thick / 2, -half(d), half(d), thick)
    // Numerals are read by someone looking along the hall, so they are drawn long, as on a road.
    const text = String(d), tall = d * 0.2, wide = Math.min(d * 0.08, 6.4) / 500, gap = d * 0.03
    let across = [...text].reduce((sum, char) => sum + (ADVANCE[char] ?? 500), 0) * wide / 2
    for (const char of text) {
      const shape = new THREE.ShapeGeometry(glyphShapes(char), 8)
      const p = shape.getAttribute('position'), index = shape.getIndex()!
      for (let i = 0; i < index.count; i++) {
        const v = index.getX(i)
        position.push(d - gap - tall + p.getY(v) / 800 * tall, across - p.getX(v) * wide, lift(d))
        mark.push(d, tall * 0.12, 0)
      }
      across -= (ADVANCE[char] ?? 500) * wide
      shape.dispose()
    }
    lane(from + thick * 1.6, d - tall - gap * 2.2)
    from = d
  }
  lane(from * 1.02, 760)
  for (const decade of [1, 10, 100]) for (let n = 1; n < 10; n++) {
    const d = decade * n
    if (MARKS.includes(d) || d > 740) continue
    const thick = d * 0.006, reach = half(d)
    for (const side of [-1, 1]) rect(d, d - thick / 2, d + thick / 2, side > 0 ? reach * 0.72 : -reach, side > 0 ? reach : -reach * 0.72, thick)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => i % 3 === 2 ? 1 : 0), 3))
  geometry.setAttribute('mark', new THREE.Float32BufferAttribute(mark, 3))
  return geometry
}
/** Widths of the numerals in the display typeface, in thousandths of an em. */
const ADVANCE: Record<string, number> = { 0: 507, 1: 274, 2: 490, 4: 511, 5: 515 }

// ------------------------------------------------------------------- the set
interface DriftSet extends StageSet {
  /** Where the light falls and its radius in metres, for the labels. */
  readonly light: THREE.Vector3
  readonly radius: number
  /** Progress of the zoom, 0 in the macro view and 1 in the far view. */
  readonly k: number
}

async function createDrift({ renderer, quality, still, pause }: SetContext, run: Run, room: Room): Promise<DriftSet> {
  const high = quality === 'high'
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100)
  camera.layers.enable(COLUMNS)
  // Built in parts, so that the page can answer the reader in between.
  const tile = noiseTile()
  await pause()
  const disc = discTexture()
  await pause()
  const air = createAir(renderer, { blue: 0.8, yellow: 0.5, top: 0.7 }), sheen = createAir(renderer, { blue: 1, yellow: 0, top: 0 })
  await pause()
  const mirror = high ? createMirror() : null
  const glass: MirrorLink = mirror ?? { picture: { value: null }, matrix: new THREE.Matrix4() }
  const pool = { value: new THREE.Vector4() }
  const bench = await createBench(quality, tile, air.texture, glass, pool, pause)
  await pause()
  const hall = createHall(quality, tile, glass, pool)
  await pause()
  const shaft = createShaft(tile)
  scene.add(bench.group, hall.group, shaft.mesh)

  const lamps = createLamps(quality, { azimuth: 158, elevation: 46, distance: 0.4 }, { distance: 3 }, { beam: 9.5, reach: 3.6, shadow: high ? 2048 : 1024 })
  const { blue, yellow } = lamps
  blue.light.map = disc
  blue.light.penumbra = 0.03
  // The second lamp has an even beam. Its reach over the floor is set in the concrete instead.
  yellow.light.map = null
  yellow.light.penumbra = 0.15
  blue.light.shadow.camera.layers.enable(2)
  scene.add(lamps.group)

  // The estimate itself: a red marker that keeps its size on the screen.
  const dot = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: ESTIMATE, transparent: true }))
  dot.renderOrder = OVER_BEAM
  scene.add(dot)

  const light = new THREE.Vector3(0, 0, TOP), beam = new THREE.Vector3(), zero = new THREE.Vector3()
  const state = { radius: 0.05, k: 0 }
  let seen = Math.log(0.05), settled = true, arriving = !still
  let present = () => {}, ending = () => {}
  const look = { exposure: 1, glow: 0.45, threshold: 1.2, vignette: 0.25 }

  function update(frame: Frame) {
    if (!still) advance(run, frame.dt)
    arriving = !still && frame.time < WAIT_SECONDS
    const e = positionError(BIAS, run.t)
    // The camera follows the error in equal steps for equal factors, and comes to rest softly.
    const goal = Math.log(e + 0.05)
    seen = still || !frame.dt ? goal : approach(seen, goal, 6, frame.dt)
    settled = Math.abs(goal - seen) < 1e-4
    present = () => compose(e, Math.max(0, Math.exp(seen) - 0.05), frame)
    ending = () => compose(END, END, frame)
    present()
  }

  /** Poses the whole picture for a position error of `e` metres, seen by the camera for an error of `eye` metres. */
  function compose(e: number, eye: number, { time, pointer, aspect }: Frame) {
    // The lamps come up one after the other.
    const strike = (from: number, to: number) => still ? 1 : ramp(time, from, to) ** 2
    const first = strike(0.1, 1.3), second = strike(0.8, 2.4)
    const view = viewFor(eye, aspect, room)
    // While the lamps come up the camera moves round the sensor in a slow arc. It has settled when the run starts.
    const arc = still ? 0 : 1 - ramp(time, 0, WAIT_SECONDS), calm = 1 - 0.6 * view.k
    view.azimuth += deg(16) * arc - deg(4.5) * pointer.x * calm
    view.height *= 1 + 0.35 * arc + 0.1 * pointer.y * calm
    aimCamera(camera, view)
    const scale = Math.hypot(view.ground, view.height)
    camera.near = scale * 0.05
    camera.far = scale * 40

    // The light sits on whatever is under the estimate: the plate, then the floor.
    light.set(e, 0, TOP * (1 - ramp(e, 0.23, 0.34)))
    const radius = 0.046 + 0.06 * e
    state.radius = radius
    state.k = view.k
    blue.target.copy(light)
    blue.pose.distance = radius / DISC / Math.tan(BEAM)
    blue.pose.azimuth = lerp(158, 120, ramp(view.k, 0.02, 0.3))
    blue.pose.elevation = lerp(46, 67, ramp(view.k, 0.02, 0.24))
    blue.pose.level = lerp(4.5, 5.5, ramp(view.k, 0.2, 0.7)) * first

    // The second lamp shines from one direction only. Close to the bench a nearer stand-in does it, so that
    // the shadow map covers just what is in the picture. Farther out the lamp itself lights the whole hall.
    const whole = e > 6
    if (whole) yellow.target.copy(FAR_AIM)
    else yellow.target.set(0, 0, TOP * (1 - ramp(e, 0.5, 5)))
    beam.copy(FAR_LAMP).sub(whole ? FAR_AIM : zero)
    yellow.pose.azimuth = THREE.MathUtils.radToDeg(Math.atan2(beam.y, beam.x))
    yellow.pose.elevation = THREE.MathUtils.radToDeg(Math.asin(beam.z / beam.length()))
    yellow.pose.distance = whole ? beam.length() : scale * 10
    yellow.pose.level = lerp(0.55, 1.3, ramp(view.k, 0.05, 0.3)) * (1 - 0.35 * ramp(view.k, 0.5, 0.8)) * second
    yellow.light.angle = whole ? deg(20) : Math.atan(0.27)
    if (whole) yellow.light.shadow.camera.layers.set(COLUMNS)
    else yellow.light.shadow.camera.layers.mask = 1 | 1 << 2
    lamps.aim()
    blue.light.shadow.radius = high ? 0.03 / (0.36 * Math.tan(BEAM)) : 2.5
    blue.light.shadow.normalBias = radius * 0.006
    blue.light.shadow.bias = -0.00018
    yellow.light.shadow.radius = high ? 0.09 : 2.5
    yellow.light.shadow.normalBias = whole ? 0.8 : scale * 0.005
    yellow.light.shadow.bias = -0.00025

    shaft.follow(blue.light, light)
    shaft.uniforms.uPower.value = 0.6 * ramp(Math.log10(e + 0.01), -1.5, 0.3) * first
    // How far the beam has moved, counted in its own widths.
    shaft.uniforms.uDrift.value = Math.log1p(1.3 * e) * 0.9
    shaft.mesh.visible = shaft.uniforms.uPower.value > 0

    // Reflections of the lamps in the metal go out with the light.
    const lit = (1 - ramp(e, 0.03, 0.09)) * first
    const turn = view.azimuth - Math.PI / 2
    for (const material of [...bench.shiny, ...bench.metals]) { material.envMapIntensity = lerp(0.2, 1.1, lit); material.envMapRotation.z = turn }
    for (const material of bench.stone) { material.envMapIntensity = 0.05; material.envMapRotation.z = turn }
    // The lid mirrors a wide blue panel that stands behind it.
    bench.lid.envMap = sheen.texture
    bench.lid.envMapIntensity = 2.2 * lit
    bench.lid.envMapRotation.z = view.azimuth - deg(258.7)
    bench.small.visible = scale < 40
    bench.focus.value = scale
    bench.trace.scale.x = clamp(e, LINE.from + 1e-4, LINE.to) - LINE.from
    // A little in front of the floor, on the line from the eye to the estimate, so that the floor does not cut it.
    dot.position.copy(light).lerp(camera.position, 0.04)
    dot.quaternion.copy(camera.quaternion)
    dot.scale.setScalar(dot.position.distanceTo(camera.position) * view.tall * 0.0155)
    hall.reach.value = e
    pool.value.set(light.x, light.y, light.z, radius)
    hall.amber.value = scale * lerp(1.6, 2.25, ramp(view.k, 0.5, 0.8))
    hall.lit.value = ramp(e, 12, 50)
    hall.bench.value = whole ? 1 : 0
    hall.columns.visible = e > 5
    bench.gloss.value = 0.9 * (1 - ramp(e, 1.4, 2.6))
    hall.gloss.value = 0.7 * ramp(e, 2.6, 5)
  }

  /** Takes the mirror image for the surface that is in view. */
  function reflect(r: THREE.WebGLRenderer) {
    if (!mirror) return
    if (bench.gloss.value > 0) mirror.draw(r, scene, camera, TOP, [bench.plate, hall.floor, hall.marks])
    else if (hall.gloss.value > 0) mirror.draw(r, scene, camera, 0, [hall.floor, hall.marks])
  }

  // The end of the run is drawn once, very small, in the fifth frame, which is still dark. A browser finishes a shader
  // only when it is first used, so without this rehearsal the run would stand still for a moment when the columns come in.
  let rehearsal = still ? 0 : 5
  function rehearse(r: THREE.WebGLRenderer) {
    const tiny = new THREE.WebGLRenderTarget(64, 40, { type: THREE.HalfFloatType }), before = r.getRenderTarget()
    ending()
    camera.updateProjectionMatrix()
    // The stage leaves out the shadows of a dark lamp unless they are asked for.
    for (const { light: { shadow } } of [blue, yellow]) shadow.needsUpdate = true
    reflect(r)
    r.setRenderTarget(tiny)
    r.render(scene, camera)
    r.setRenderTarget(before)
    tiny.dispose()
    present()
    camera.updateProjectionMatrix()
  }

  return {
    scene, camera, look, update,
    before(r) {
      if (rehearsal && !--rehearsal) rehearse(r)
      reflect(r)
    },
    busy: () => run.mode !== 'rest' || !settled || arriving,
    get light() { return light },
    get radius() { return state.radius },
    get k() { return state.k },
    dispose() {
      for (const item of [bench, hall, shaft, lamps, air, sheen, tile, disc, dot.geometry, dot.material]) item.dispose()
      mirror?.dispose()
    }
  }
}

// ------------------------------------------------------------------ the page
const LABEL = 'Conceptual model of a small sensor on a bench. A round pool of blue light marks where the sensor believes it is. '
  + `The light leaves the sensor and stands ${END} metres away in a dark hall after ${DURATION} seconds, while the sensor has not moved.`

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const still = options.reducedMotion
  // The same width at which the lesson page puts the title above the picture.
  const wide = matchMedia('(min-width: 761px)'), room: Room = { titled: wide.matches, free: 0.87 }
  const run: Run = still ? { t: STILL_AT, mode: 'rest', left: 0 } : { t: 0, mode: 'wait', left: WAIT_SECONDS }

  const ui = document.createElement('div')
  ui.className = 'drift-ui'
  ui.innerHTML = `
    <div class="drift-labels" aria-hidden="true">
      <svg class="drift-pin" width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#000" stroke="#f5f5f1" stroke-width="2"/><path d="M10 10V1a9 9 0 0 1 9 9zM10 10v9a9 9 0 0 1-9-9z" fill="#f5f5f1"/></svg>
      <span class="drift-label truth">True position</span>
      <span class="drift-label estimate">Estimate <span data-at></span></span>
    </div>
    <div class="drift-desk">
      ${still ? '' : `<button type="button" class="drift-play" data-shows="play">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path class="play" d="M5 2.5v15L17.5 10z"/><path class="pause" d="M4 3h4.4v14H4zM11.6 3H16v14h-4.4z"/></svg>
      </button>`}
      <label class="drift-time"><span>Time</span><input type="range" aria-label="Time" min="0" max="${DURATION}" step="1" value="${run.t}"></label>
      ${still ? '' : `<span class="drift-note">${DURATION} s in ${RUN_SECONDS} s</span>`}
      <dl class="drift-readouts">
        <div><dt>Elapsed</dt><dd><span data-t></span> s</dd></div>
        <div><dt>Velocity error</dt><dd><span data-v></span> m/s</dd></div>
        <div><dt>Position error</dt><dd><span data-x></span> m</dd></div>
      </dl>
    </div>`

  const find = <T extends Element>(selector: string) => ui.querySelector<T>(selector)!
  const write = (element: Element, text: string) => { if (element.textContent !== text) element.textContent = text }
  const fader = find<HTMLInputElement>('input'), play = ui.querySelector<HTMLButtonElement>('.drift-play')
  const out = { t: find('[data-t]'), v: find('[data-v]'), x: find('[data-x]'), at: find('[data-at]') }
  const desk = find<HTMLElement>('.drift-desk'), truth = find<HTMLElement>('.truth'), pin = find<HTMLElement>('.drift-pin'), estimate = find<HTMLElement>('.estimate')
  const listeners = new AbortController(), { signal } = listeners

  let set: DriftSet | undefined
  const sensor = new THREE.Vector3(0, 0, TOP + 0.012), corner = new THREE.Vector3(0.021, 0.021, TOP + 0.024), edge = new THREE.Vector3(), right = new THREE.Vector3(), back = new THREE.Vector3()

  function readouts() {
    const position = positionError(BIAS, run.t)
    write(out.t, run.t.toFixed(0))
    write(out.v, velocityError(BIAS, run.t).toFixed(2))
    write(out.x, position.toFixed(1))
    write(out.at, `${position.toFixed(1)} m`)
    const whole = String(Math.round(run.t))
    if (fader.value !== whole) fader.value = whole
    fader.setAttribute('aria-valuetext', `${whole} seconds, position error ${position.toFixed(1)} metres`)
    if (!play) return
    const running = run.mode === 'run' || run.mode === 'rewind'
    const name = running ? 'Pause' : run.t >= DURATION ? 'Play again' : 'Play'
    play.dataset.shows = running ? 'pause' : 'play'
    if (play.getAttribute('aria-label') !== name) play.setAttribute('aria-label', name)
  }

  let shade = ''
  /** Puts the labels next to the sensor and the light. */
  function place({ width, height }: Frame) {
    if (!set) return
    const { stage } = mounted, { light, radius, camera, k } = set
    // The columns come up behind the title, so its ground gets darker with them.
    const next = ramp(k, 0.5, 0.75).toFixed(2)
    if (next !== shade) ui.style.setProperty('--shade', shade = next)
    const home = stage.project(sensor), spot = stage.project(light), crown = stage.project(corner)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    const body = Math.abs(stage.project(edge.copy(sensor).addScaledVector(right, 0.042)).x - home.x)
    const across = Math.abs(stage.project(edge.copy(light).addScaledVector(right, radius)).x - spot.x)
    const along = Math.abs(stage.project(edge.copy(light).addScaledVector(back.set(right.y, -right.x, 0), radius)).y - spot.y)
    // The name stands above the sensor while it is large and moves to its left when the lane needs the room.
    // It goes sideways first and down second, so it never crosses the sensor. Under a title it waits until the sensor is below the text.
    const aside = (1 - ramp(body, 27, 64)) * (room.titled ? ramp(home.y / height, 0.54, 0.62) : 1)
    const long = truth.offsetWidth, tall = truth.offsetHeight
    // Its own mark is hidden once the pin stands on the sensor, so the name may then start that much farther left.
    const left = lerp(-10, 12, ramp(body, 26, 40))
    const tx = clamp(lerp(crown.x - long / 2, home.x - Math.max(body, 10) - 12 - long, ramp(aside, 0, 0.7)), left, width - long - 12)
    const ty = lerp(crown.y - tall - 14, home.y - tall / 2, ramp(aside, 0.4, 1))
    truth.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`
    pin.style.transform = `translate(${home.x.toFixed(1)}px, ${home.y.toFixed(1)}px)`
    pin.classList.toggle('on', body < 26)
    // The estimate starts right above it, because both are the same at first. Then it leaves with the light
    // and stands at the upper right of the pool, just outside its edge.
    const ex = clamp(lerp(crown.x - long / 2, spot.x + across * 0.8 + 12, ramp(k, 0.004, 0.05)), 12, width - estimate.offsetWidth - 16)
    const ey = lerp(ty - tall - 7, spot.y - along * 0.6 - 30, ramp(k, 0.03, 0.09))
    // Where the two names would touch, the estimate stays a line higher until its light is well below the sensor.
    const above = Math.min(ey, ty - tall - 7), over = ramp(tx + long - ex, -20, 10) * (1 - aside) * (1 - ramp(ey - ty, 20, 70))
    estimate.style.transform = `translate(${ex.toFixed(1)}px, ${clamp(lerp(ey, above, over), 16, height - 40).toFixed(1)}px)`
  }

  const mounted = mountSet(host, async context => { set = await createDrift(context, run, room); return set }, {
    still, label: LABEL,
    onShow: () => ui.classList.add('ready'),
    onFrame: frame => { readouts(); place(frame) },
    onLost: () => { run.mode = 'rest'; ui.classList.remove('ready') }
  })
  host.append(ui)
  readouts()
  // The controls may take two rows. The picture is composed for what is left above them.
  const measure = () => {
    room.titled = wide.matches
    room.free = clamp(desk.offsetTop / Math.max(1, ui.clientHeight), 0.4, 1)
    mounted.stage.wake()
  }
  const sizes = new ResizeObserver(measure)
  sizes.observe(ui)
  sizes.observe(desk)
  measure()

  fader.addEventListener('input', () => {
    run.t = Number(fader.value)
    run.mode = 'rest'
    readouts()
    mounted.stage.wake()
  }, { signal })
  play?.addEventListener('click', () => {
    if (run.mode === 'run' || run.mode === 'rewind') run.mode = 'rest'
    else run.mode = run.t >= DURATION ? 'rewind' : 'run'
    readouts()
    mounted.stage.wake()
  }, { signal })

  return { dispose() { sizes.disconnect(); listeners.abort(); mounted.dispose(); ui.remove() } }
}
