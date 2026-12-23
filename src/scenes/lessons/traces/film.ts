// The camera of the Day 01 scene. The world is drawn once, sharp, and then
// exposed like film: turning spokes smear along their circle, whatever lies in
// front of or behind the wheel falls out of focus, and tyre smoke stands in the
// light of the lamps. Behind the words of the page the light falls off. The result
// goes onto one full-screen triangle, together with the depth of the world so that
// the haze of the stage still fits.

import * as THREE from 'three'
import type { Lamp, Lamps } from '../../rig/lamps.ts'
import { seeded, type Quality } from '../../rig/palette.ts'
import { smokeBehind, type Pause } from './run.ts'
import { FACE, OPENING } from './wheel.ts'

/** How far behind the tyre smoke is followed, in metres. */
const TRAIL = 1.1
const CELLS = 64
/** Metres around the wheel, along the line of sight, that stay sharp. */
const SHARP = 0.2

const vertex = /* glsl */`
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`

const head = /* glsl */`precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
in vec2 vUv;
uniform float seed;
// Lookups without gradients, which are slow to compile inside loops.
vec4 look(sampler2D map, vec2 uv) { return textureLod(map, uv, 0.0); }
vec4 look(sampler3D map, vec3 at) { return textureLod(map, at, 0.0); }
// Even noise that changes from frame to frame while something moves, so that the eye averages it.
float dither(vec2 p) { return fract(52.9829189 * fract(dot(p + 5.588238 * seed, vec2(0.06711056, 0.00583715)))); }
`
/** Blur radius in pixels of the full picture for a distance along the line of sight. */
const lens = /* glsl */`
uniform vec4 uLens; // near, far, distance in focus, blur of the far distance in pixels
float distanceAt(float z) { return uLens.x * uLens.y / (uLens.y - z * (uLens.y - uLens.x)); }
float blurAt(float d) { return min(max(abs(d - uLens.z) - ${SHARP.toFixed(2)}, 0.0) / d, 1.0) * uLens.w; }
`

/** Half size: colour with the blur radius beside it. */
const shrink = head + lens + /* glsl */`
out vec4 result;
uniform sampler2D shot, depthMap;
void main() { result = vec4(min(look(shot, vUv).rgb, vec3(12.0)), blurAt(distanceAt(look(depthMap, vUv).r))); }`

/** A disc of light for every point out of focus. Points in focus never bleed into the rest. */
const gather = (taps: number) => head + /* glsl */`
out vec4 result;
uniform sampler2D small; uniform vec2 pixel;
void main() {
  vec4 here = look(small, vUv);
  if (here.a < 0.5) { result = here; return; }
  float turn = dither(gl_FragCoord.xy) * 6.2831853;
  vec3 sum = here.rgb; float total = 1.0;
  for (int i = 0; i < ${taps}; i++) {
    float r = sqrt((float(i) + 0.5) / float(${taps})) * here.a, a = float(i) * 2.39996323 + turn;
    vec4 next = look(small, vUv + vec2(cos(a), sin(a)) * r * pixel);
    float w = smoothstep(r - 1.5, r + 0.5, next.a + 0.35 * here.a);
    w *= step(0.25, next.a);
    sum += next.rgb * w; total += w;
  }
  result = vec4(sum / total, here.a);
}`

/** Smoke behind the contact patch, followed along the line of sight. */
const march = (high: boolean) => head + /* glsl */`
#define LAMP_SHADOW ${high ? 'sampler2D' : 'sampler2DShadow'}
out vec4 result;
uniform sampler2D depthMap, trail; uniform sampler3D billow;
uniform LAMP_SHADOW shadowA, shadowB;
uniform mat4 unproject, matrixA, matrixB;
uniform vec3 eye, foot, placeA, placeB, aimA, aimB, lightA, lightB;
uniform vec2 edge; uniform float time;

float smoke(vec3 p) {
  vec3 q = p - foot;
  float s = -q.x / ${TRAIL.toFixed(2)};
  if (s < -0.06 || s > 1.0 || q.z < 0.0) return 0.0;
  vec2 row = look(trail, vec2(clamp(s, 0.008, 1.0), 0.5)).rg;
  if (row.x < 0.002) return 0.0;
  // It leaves the tyre flat on the road, rolls up to a hand's width, tears and is gone within a metre.
  float age = row.y, tall = 0.03 + 0.17 * (1.0 - exp(-age * 1.7)), wide = 0.085 + 0.1 * (1.0 - exp(-age * 1.2));
  float side = (q.y + 0.01) / wide, up = q.z / tall;
  float body = exp(-side * side * 1.2 - up * up * 0.9) * smoothstep(-0.06, 0.01, s) * smoothstep(1.0, 0.7, s);
  vec3 n = vec3(p.x, p.y, p.z - age * 0.12) * 2.2 + vec3(0.0, 0.0, time * 0.03);
  float broad = look(billow, n).r, lumps = broad * 0.66 + look(billow, n * 2.7 + 0.37).r * 0.34;
  float left = body - (1.0 - lumps) * mix(0.62, 1.12, smoothstep(0.0, 0.5, age));
  return smoothstep(0.0, 0.42, left) * (0.25 + 1.5 * broad * broad) * min(row.x, 2.5) * 13.0 * exp(-age * 1.7);
}
vec3 beam(vec3 at, vec3 ray, vec3 place, vec3 aim, vec3 light, float slope, mat4 toShadow, LAMP_SHADOW shadow) {
  vec3 from = at - place;
  float along = dot(from, aim), r = length(from - aim * along) / (along * slope);
  float shape = clamp((1.0 - r) / 0.62, 0.0, 1.0);
  shape = shape * shape * (3.0 - 2.0 * shape);
  vec4 c = toShadow * vec4(at, 1.0);
  c.xyz /= c.w;
  float lit = ${high ? 'step(c.z - 0.0012, textureLod(shadow, c.xy, 0.0).r)' : 'texture(shadow, vec3(c.xy, c.z - 0.0016))'};
  float d2 = dot(from, from), forward = 0.5 + 0.5 * dot(ray, from) / sqrt(d2);
  // The smoke in front of this point dims the lamp.
  vec3 back = -from / sqrt(d2);
  float dim = exp(-(smoke(at + back * 0.025) * 0.08 + ${high ? 'smoke(at + back * 0.08) * 0.17' : '0.0'}));
  // Thick smoke passes light on from fold to fold, so its shaded side is never quite black.
  return light * shape / d2 * (lit * dim * (0.34 + 0.62 * forward * forward * forward) + 0.016);
}
void main() {
  vec4 far = unproject * vec4(vUv * 2.0 - 1.0, look(depthMap, vUv).r * 2.0 - 1.0, 1.0);
  vec3 line = far.xyz / far.w - eye, ray = normalize(line);
  vec3 low = (foot + vec3(-${TRAIL.toFixed(2)}, -0.42, 0.0) - eye) / ray, high = (foot + vec3(0.09, 0.42, 0.46) - eye) / ray;
  vec3 a = min(low, high), b = max(low, high);
  float from = max(max(max(a.x, a.y), a.z), 0.0), to = min(min(min(b.x, b.y), b.z), length(line));
  result = vec4(0.0, 0.0, 0.0, 1.0);
  if (to <= from) return;
  const int STEPS = ${high ? 34 : 16};
  float stride = (to - from) / float(STEPS), start = dither(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    vec3 at = eye + ray * (from + (float(i) + start) * stride);
    float thick = smoke(at);
    if (thick < 0.02) continue;
    vec3 seen = vec3(0.0);
    if (lightA.b > 0.0) seen += beam(at, ray, placeA, aimA, lightA, edge.x, matrixA, shadowA);
    if (lightB.r > 0.0) seen += beam(at, ray, placeB, aimB, lightB, edge.y, matrixB, shadowB);
    float clear = exp(-thick * stride);
    result.rgb += result.a * (1.0 - clear) * seen;
    result.a *= clear;
    if (result.a < 0.02) break;
  }
}`

/** Puts the exposure together. All positions are relative to the hub. */
const expose = (samples: number) => head + lens + /* glsl */`
out vec4 result;
uniform sampler2D shot, depthMap, soft, smokeMap;
uniform mat4 unproject, project;
uniform vec3 eye; uniform vec4 face; uniform vec2 smokePixel, softPixel;
uniform float curve, arc; uniform bool smoky;
uniform vec2 page; uniform vec4 words; uniform vec3 rows;

vec3 placeAt(vec2 uv) { vec4 p = unproject * vec4(uv * 2.0 - 1.0, look(depthMap, uv).r * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
vec2 seenAt(vec3 p) { vec4 c = project * vec4(p, 1.0); return c.xy / c.w * 0.5 + 0.5; }
vec3 turned(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
float faceAt(float r) { return face.x + face.y * pow(clamp((r - face.z) / face.w, 0.0, 1.0), curve); }

// The world leaves 0 in the alpha channel of everything that turns with the wheel, and 1 elsewhere.
vec3 wheel(vec4 here, vec3 behind, vec3 p) {
  vec3 ray = p - eye, at = p;
  float y = -0.06, r = 0.0;
  // Where the line of sight meets the surface that the spokes sweep.
  for (int i = 0; i < 4; i++) { at = eye + ray * ((y - eye.y) / ray.y); r = length(at.xz); y = -faceAt(r); }
  if (r > ${OPENING.toFixed(4)}) return behind;
  float own = length(p.xz);
  bool turns = here.a < 0.5, nut = turns && -p.y > faceAt(own) + 0.0035;
  // The side of the tyre stands in front of part of the rim.
  if (!turns && dot(p - eye, p - eye) < dot(at - eye, at - eye) * 0.996) return behind;
  bool spoke = turns && !nut && own > 0.049 && -p.y > faceAt(own) - 0.027;
  vec4 mine = vec4(behind, 1.0), arms = vec4(0.0), gaps = vec4(0.0);
  float start = dither(gl_FragCoord.xy);
  for (int i = 0; i < ${samples}; i++) {
    float a = ((float(i) + start) / float(${samples}) - 0.5) * arc;
    if (!nut) {
      vec2 uv = seenAt(turned(at, a));
      vec4 c = look(shot, uv);
      vec3 q = placeAt(uv);
      float arm = c.a < 0.5 && -q.y > faceAt(length(q.xz)) - 0.027 ? 1.0 : 0.0;
      arms += vec4(c.rgb, 1.0) * arm; gaps += vec4(c.rgb, 1.0) * (1.0 - arm);
    }
    if (turns && !spoke) {
      vec2 uv = seenAt(turned(p, a));
      vec4 c = look(shot, uv);
      vec3 q = placeAt(uv);
      if (c.a < 0.5 && (nut || -q.y < faceAt(length(q.xz)) - 0.027)) mine += vec4(c.rgb, 1.0);
    }
  }
  vec3 back = spoke && gaps.a > 0.5 ? gaps.rgb / gaps.a : mine.rgb / mine.a;
  return arms.a > 0.5 ? mix(back, arms.rgb / arms.a, arms.a / float(${samples})) : back;
}
// 1 behind words, 0 where the picture is free. In CSS pixels from the upper left corner.
float covered() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * page;
  float title = (1.0 - smoothstep(words.x - 50.0, words.x + 120.0, p.x)) * (1.0 - smoothstep(words.y - 40.0, words.y + 80.0, p.y));
  float read = (1.0 - smoothstep(words.z, words.z + 190.0, p.x)) * smoothstep(rows.x, rows.y, p.y);
  float traces = smoothstep(words.w - 36.0, words.w + 40.0, p.y);
  return 1.0 - (1.0 - 0.8 * title) * (1.0 - read) * (1.0 - traces);
}
void main() {
  vec4 here = look(shot, vUv);
  float z = look(depthMap, vUv).r, d = distanceAt(z);
  vec3 c = here.rgb;
  float loose = smoothstep(0.6, 2.4, blurAt(d));
  if (loose > 0.0) {
    vec4 sum = vec4(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec4 near = look(soft, vUv + vec2(x, y) * softPixel);
      sum += vec4(near.rgb, 1.0) * float((2 - abs(x)) * (2 - abs(y))) * (0.001 + smoothstep(0.3, 1.6, near.a));
    }
    c = mix(c, sum.rgb / sum.a, loose);
  }
  if (arc > 0.004) c = wheel(here, c, placeAt(vUv));
  if (smoky) {
    // Smoke is drawn small. Take it from neighbours at the same distance so that edges stay clean.
    vec4 sum = vec4(0.0); float total = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 uv = vUv + vec2(x, y) * smokePixel;
      float w = float((2 - abs(x)) * (2 - abs(y))) / (0.02 + abs(distanceAt(look(depthMap, uv).r) - d));
      sum += look(smokeMap, uv) * w; total += w;
    }
    sum /= total;
    c = c * sum.a + sum.rgb;
  }
  // The light falls off behind words, most of all in the brightest places. Done here, before the film
  // curve, a dark place keeps the colour of its lamp. A black sheet over the finished picture would grey it.
  c *= pow(0.2 / (1.0 + 4.0 * max(c.r, max(c.g, c.b))), covered());
  c *= min((1.0 - vUv.y) * page.y / max(rows.z, 1.0), 1.0);
  result = vec4(c, 1.0);
  gl_FragDepth = z;
}`

/** Rounded lumps in a cube that repeats in every direction. */
async function lumps(pause: Pause) {
  const size = 48, random = seeded(91), pixels = new Uint8Array(size ** 3)
  const layer = (cells: number) => {
    const points = Float32Array.from({ length: cells ** 3 * 3 }, random), scale = cells / size
    return (x: number, y: number, z: number) => {
      const px = (x + 0.5) * scale, py = (y + 0.5) * scale, pz = (z + 0.5) * scale, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz)
      let nearest = 9
      for (let k = cz - 1; k <= cz + 1; k++) for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
        const at = (((k + cells) % cells) * cells * cells + ((j + cells) % cells) * cells + (i + cells) % cells) * 3
        const dx = i + points[at] - px, dy = j + points[at + 1] - py, dz = k + points[at + 2] - pz
        nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz)
      }
      return 1 - Math.min(1, Math.sqrt(nearest))
    }
  }
  const broad = layer(4), fine = layer(9)
  for (let z = 0, i = 0; z < size; z++) {
    if (z % 8 === 0) await pause()
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++, i++) pixels[i] = 255 * (broad(x, y, z) * 0.7 + fine(x, y, z) * 0.45)
  }
  const map = new THREE.Data3DTexture(pixels, size, size, size)
  map.format = THREE.RedFormat
  map.type = THREE.UnsignedByteType
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.unpackAlignment = 1
  map.needsUpdate = true
  return map
}

/** Where words lie over the picture, in CSS pixels from its upper left corner. */
export interface Words {
  width: number
  height: number
  /** Right and lower edge of the title. */
  title: { right: number; bottom: number }
  /** Right edge of the readings, and the rows between which the light above them falls off. */
  read: { right: number; from: number; to: number }
  /** Upper edge of the traces. */
  strip: number
  /** Rows at the top in which the picture rises out of black. */
  rise: number
}
export interface Exposure {
  /** Position of the hub in the world. */
  hub: THREE.Vector3
  /** Angle that the wheel turns while the shutter is open, in radians. */
  arc: number
  /** Second of the run, for the smoke. */
  t: number
  /** Changes with every frame while something moves. */
  seed: number
  words: Words
}
export interface Film {
  /** Holds the finished picture. This is what the stage draws. */
  scene: THREE.Scene
  /** Compiles every pass ahead of time, so that the smoke does not stop the picture when it first appears. */
  ready(): Promise<unknown>
  expose(world: THREE.Scene, camera: THREE.PerspectiveCamera, exposure: Exposure): void
  dispose(): void
}

export async function createFilm(renderer: THREE.WebGLRenderer, quality: Quality, lamps: Lamps, pause: Pause): Promise<Film> {
  const high = quality === 'high'
  const plain: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }
  const shot = new THREE.WebGLRenderTarget(1, 1, { ...plain, depthBuffer: true, samples: high ? 4 : 2 })
  shot.depthTexture = new THREE.DepthTexture(1, 1)
  const small = new THREE.WebGLRenderTarget(1, 1, plain), soft = new THREE.WebGLRenderTarget(1, 1, plain), smoke = new THREE.WebGLRenderTarget(1, 1, plain)
  const rows = new Float32Array(CELLS * 2), trail = new THREE.DataTexture(new Uint16Array(CELLS * 4), CELLS, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  trail.minFilter = trail.magFilter = THREE.LinearFilter
  const billow = await lumps(pause)

  const value = <T>(v: T) => ({ value: v })
  const seed = value(0)
  const seen = {
    seed,
    uLens: value(new THREE.Vector4()), shot: value(shot.texture), depthMap: value<THREE.Texture>(shot.depthTexture),
    unproject: value(new THREE.Matrix4()), project: value(new THREE.Matrix4()), eye: value(new THREE.Vector3())
  }
  const smokeUniforms = {
    seed, depthMap: seen.depthMap, trail: value(trail), billow: value(billow), shadowA: value<THREE.Texture | null>(null), shadowB: value<THREE.Texture | null>(null),
    unproject: value(new THREE.Matrix4()), matrixA: value(new THREE.Matrix4()), matrixB: value(new THREE.Matrix4()), eye: value(new THREE.Vector3()), foot: value(new THREE.Vector3()),
    placeA: value(new THREE.Vector3()), placeB: value(new THREE.Vector3()), aimA: value(new THREE.Vector3()), aimB: value(new THREE.Vector3()),
    lightA: value(new THREE.Color()), lightB: value(new THREE.Color()), edge: value(new THREE.Vector2()), time: value(0)
  }
  const lastUniforms = {
    ...seen, soft: value(soft.texture), smokeMap: value(smoke.texture), smokePixel: value(new THREE.Vector2()), softPixel: value(new THREE.Vector2()),
    face: value(new THREE.Vector4(FACE.base, FACE.rise, FACE.from, FACE.span)), curve: value(FACE.curve), arc: value(0), smoky: value(false),
    page: value(new THREE.Vector2()), words: value(new THREE.Vector4()), rows: value(new THREE.Vector3())
  }
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending
  })
  const shrinkPass = pass(shrink, seen), gatherPass = pass(gather(high ? 40 : 16), { seed, small: value(small.texture), pixel: value(new THREE.Vector2()) })
  const smokePass = pass(march(high), smokeUniforms), last = pass(expose(high ? 20 : 12), lastUniforms)
  last.depthTest = last.depthWrite = true
  last.depthFunc = THREE.AlwaysDepth

  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const make = (material: THREE.Material) => {
    const scene = new THREE.Scene(), quad = new THREE.Mesh(triangle, material)
    quad.frustumCulled = false
    scene.add(quad)
    return { scene, quad }
  }
  const inner = make(shrinkPass), outer = make(last), flat = new THREE.Camera()
  const draw = (material: THREE.Material, target: THREE.WebGLRenderTarget) => {
    inner.quad.material = material
    renderer.setRenderTarget(target)
    renderer.render(inner.scene, flat)
  }

  const size = new THREE.Vector2(), aside = new THREE.Matrix4()
  let warm = false
  const load = (lamp: Lamp, place: THREE.Vector3, aim: THREE.Vector3, light: THREE.Color, matrix: THREE.Matrix4) => {
    place.copy(lamp.light.position)
    aim.copy(lamp.target).sub(place).normalize()
    const map = lamp.light.shadow.map as (THREE.WebGLRenderTarget & { depthTexture: THREE.DepthTexture | null }) | null
    light.copy(lamp.light.color).multiplyScalar(lamp.light.visible && map ? lamp.light.intensity : 0)
    matrix.copy(lamp.light.shadow.matrix)
    return map?.depthTexture ?? map?.texture ?? null
  }

  return {
    scene: outer.scene,
    ready: () => Promise.all([shrinkPass, gatherPass, smokePass].map(material => { inner.quad.material = material; return renderer.compileAsync(inner.scene, flat) }).concat(renderer.compileAsync(outer.scene, flat))),
    expose(world, camera, { hub, arc, t, seed: turn, words }) {
      seed.value = turn % 64
      renderer.getDrawingBufferSize(size)
      if (size.x !== shot.width || size.y !== shot.height) {
        const half = (n: number, by: number) => Math.max(1, Math.round(n / by))
        shot.setSize(size.x, size.y)
        for (const target of [small, soft]) target.setSize(half(size.x, 2), half(size.y, 2))
        smoke.setSize(half(size.x, high ? 2 : 3), half(size.y, high ? 2 : 3))
        gatherPass.uniforms.pixel.value.set(1 / size.x, 1 / size.y)
        lastUniforms.smokePixel.value.set(1 / smoke.width, 1 / smoke.height)
        lastUniforms.softPixel.value.set(1 / soft.width, 1 / soft.height)
      }
      renderer.setRenderTarget(shot)
      renderer.render(world, camera)

      const eye = camera.position, toHub = aside.makeTranslation(-hub.x, -hub.y, -hub.z)
      seen.unproject.value.copy(toHub).multiply(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
      seen.project.value.copy(seen.unproject.value).invert()
      seen.eye.value.copy(eye).sub(hub)
      const ahead = camera.matrixWorldInverse.elements
      const focus = -(ahead[2] * hub.x + ahead[6] * hub.y + ahead[10] * hub.z + ahead[14])
      seen.uLens.value.set(camera.near, camera.far, focus, size.y * 0.026)
      draw(shrinkPass, small)
      draw(gatherPass, soft)

      const smoky = smokeBehind(t, TRAIL, rows) > 0.002
      lastUniforms.smoky.value = smoky
      // Drivers finish a shader when it is first used, which can hold the picture for a moment. The smoke is
      // therefore drawn once as the lights come up, unseen, and not for the first time in the lockup.
      if (smoky || !warm) {
        const pixels = trail.image.data as Uint16Array, half = THREE.DataUtils.toHalfFloat
        for (let i = 0; i < CELLS; i++) { pixels[i * 4] = half(rows[i * 2]); pixels[i * 4 + 1] = half(rows[i * 2 + 1]) }
        trail.needsUpdate = true
        const u = smokeUniforms
        u.shadowA.value = load(lamps.blue, u.placeA.value, u.aimA.value, u.lightA.value, u.matrixA.value)
        u.shadowB.value = load(lamps.yellow, u.placeB.value, u.aimB.value, u.lightB.value, u.matrixB.value)
        // The film curve pushes strong blue towards cyan. A little less green keeps thick smoke the colour of its lamp.
        u.lightA.value.g *= 0.68
        u.edge.value.set(Math.tan(lamps.blue.light.angle), Math.tan(lamps.yellow.light.angle))
        u.unproject.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse)
        u.eye.value.copy(eye)
        u.foot.value.set(hub.x, hub.y, 0)
        u.time.value = t
        draw(smokePass, smoke)
        warm ||= Boolean(u.shadowA.value && u.shadowB.value)
      }
      lastUniforms.arc.value = arc
      lastUniforms.page.value.set(words.width, words.height)
      lastUniforms.words.value.set(words.title.right, words.title.bottom, words.read.right, words.strip)
      lastUniforms.rows.value.set(words.read.from, words.read.to, words.rise)
    },
    dispose() {
      shot.depthTexture?.dispose()
      for (const target of [shot, small, soft, smoke]) target.dispose()
      for (const material of [shrinkPass, gatherPass, smokePass, last]) material.dispose()
      triangle.dispose(); trail.dispose(); billow.dispose()
    }
  }
}
