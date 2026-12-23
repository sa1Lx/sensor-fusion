// Thin haze in the light of the lamps. The beams become visible, and whatever
// stands in them cuts dark shafts out of the light. Each lamp is followed along
// the line of sight with a few steps, using the shadow map that is already there.
// Used on high quality only.

import * as THREE from 'three'
import type { Lamp, Lamps } from './lamps.ts'

export interface HazeOptions {
  lamps: Lamps
  /** Brightness of the beams. About 0.003 is a clear night with visible beams, 0.03 is fog. */
  density: number
  /** How far from the camera the beams are followed, in metres. */
  reach?: number
}

const vertex = /* glsl */`
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const STEPS = 22

const march = /* glsl */`precision highp float;
in vec2 vUv; out vec4 result;
uniform sampler2D depthMap, shadowA, shadowB;
uniform mat4 unproject, matrixA, matrixB;
uniform vec3 eye, placeA, placeB, aimA, aimB, lightA, lightB;
uniform vec2 edge;
uniform float density, reach, time;
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec3 beam(vec3 at, vec3 ray, vec3 place, vec3 aim, vec3 light, float slope, mat4 toShadow, sampler2D shadow) {
  vec3 from = at - place;
  float along = dot(from, aim);
  if (along < 0.2) return vec3(0.0);
  float r = length(from - aim * along) / (along * slope);
  if (r > 1.0) return vec3(0.0);
  float shape = clamp((1.0 - r) / 0.62, 0.0, 1.0);
  shape = shape * shape * (3.0 - 2.0 * shape);
  vec4 c = toShadow * vec4(at, 1.0);
  c.xyz /= c.w;
  float lit = c.z > 1.0 ? 1.0 : step(c.z - 0.0008, textureLod(shadow, c.xy, 0.0).r);
  float d2 = dot(from, from);
  // Haze throws a little more light forwards than sideways.
  float turn = dot(ray, from) / sqrt(d2);
  return light * lit * shape * (0.8 + 0.5 * turn * turn - 0.3 * turn) / max(d2, 6.0);
}
void main() {
  vec4 far = unproject * vec4(vUv * 2.0 - 1.0, texture(depthMap, vUv).r * 2.0 - 1.0, 1.0);
  vec3 line = far.xyz / far.w - eye;
  float full = min(length(line), reach);
  vec3 ray = normalize(line);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${STEPS}; i++) {
    vec3 at = eye + ray * full * (float(i) + jitter) / float(${STEPS});
    if (at.z < 0.0) break;
    vec3 seen = vec3(0.0);
    if (lightA.b > 0.0) seen += beam(at, ray, placeA, aimA, lightA, edge.x, matrixA, shadowA);
    if (lightB.r > 0.0) seen += beam(at, ray, placeB, aimB, lightB, edge.y, matrixB, shadowB);
    float smoke = 0.35 + 1.3 * noise(at * 0.55 + vec3(time * 0.12, time * 0.05, -time * 0.04)) * noise(at * 1.7 - vec3(time * 0.09, 0.0, time * 0.06));
    sum += seen * smoke * exp(-at.z * 0.16);
  }
  result = vec4(sum * full / float(${STEPS}) * density, 1.0);
}`
const smooth4 = /* glsl */`precision highp float;
in vec2 vUv; out vec4 result;
uniform sampler2D map; uniform vec2 texel;
void main() {
  vec3 c = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) c += texture(map, vUv + (vec2(x, y) - 1.5) * texel).rgb;
  result = vec4(c / 16.0, 1.0);
}`

export function createHaze(renderer: THREE.WebGLRenderer) {
  const options: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }
  const raw = new THREE.WebGLRenderTarget(1, 1, options), clean = new THREE.WebGLRenderTarget(1, 1, options)
  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const value = <T>(v: T) => ({ value: v })
  const uniforms = {
    depthMap: value<THREE.Texture | null>(null), shadowA: value<THREE.Texture | null>(null), shadowB: value<THREE.Texture | null>(null),
    unproject: value(new THREE.Matrix4()), matrixA: value(new THREE.Matrix4()), matrixB: value(new THREE.Matrix4()),
    eye: value(new THREE.Vector3()), placeA: value(new THREE.Vector3()), placeB: value(new THREE.Vector3()), aimA: value(new THREE.Vector3()), aimB: value(new THREE.Vector3()),
    lightA: value(new THREE.Color()), lightB: value(new THREE.Color()), edge: value(new THREE.Vector2()), density: value(0), reach: value(20), time: value(0)
  }
  const plain = { glslVersion: THREE.GLSL3, vertexShader: vertex, depthTest: false, depthWrite: false, blending: THREE.NoBlending } as const
  const material = new THREE.RawShaderMaterial({ ...plain, fragmentShader: march, uniforms })
  const blur = new THREE.RawShaderMaterial({ ...plain, fragmentShader: smooth4, uniforms: { map: value(raw.texture), texel: value(new THREE.Vector2()) } })
  const quad = new THREE.Mesh(triangle, material)
  quad.frustumCulled = false
  const scene = new THREE.Scene(), camera = new THREE.Camera()
  scene.add(quad)

  const dark = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
  dark.needsUpdate = true
  const load = (lamp: Lamp, place: THREE.Vector3, aim: THREE.Vector3, light: THREE.Color, matrix: THREE.Matrix4) => {
    place.copy(lamp.light.position)
    aim.copy(lamp.target).sub(place).normalize()
    light.copy(lamp.light.color).multiplyScalar(lamp.light.visible ? lamp.light.intensity : 0)
    matrix.copy(lamp.light.shadow.matrix)
    const map = lamp.light.shadow.map as (THREE.WebGLRenderTarget & { depthTexture: THREE.DepthTexture | null }) | null
    return map?.depthTexture ?? map?.texture ?? dark
  }
  // Hand the shaders to the compiler now, so that they are ready when the first picture is.
  for (const each of [material, blur]) { quad.material = each; renderer.compile(scene, camera) }
  return {
    texture: clean.texture,
    resize(width: number, height: number) {
      const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1)
      raw.setSize(w, h); clean.setSize(w, h)
      blur.uniforms.texel.value.set(1 / w, 1 / h)
    },
    /** Call it after the picture has been drawn, so that depth and shadows belong to this frame. */
    draw(options: HazeOptions, view: THREE.PerspectiveCamera, depth: THREE.Texture, time: number) {
      const u = uniforms
      u.shadowA.value = load(options.lamps.blue, u.placeA.value, u.aimA.value, u.lightA.value, u.matrixA.value)
      u.shadowB.value = load(options.lamps.yellow, u.placeB.value, u.aimB.value, u.lightB.value, u.matrixB.value)
      u.edge.value.set(Math.tan(options.lamps.blue.light.angle), Math.tan(options.lamps.yellow.light.angle))
      u.unproject.value.copy(view.matrixWorld).multiply(view.projectionMatrixInverse)
      u.eye.value.setFromMatrixPosition(view.matrixWorld)
      u.depthMap.value = depth
      u.density.value = options.density
      u.reach.value = options.reach ?? 20
      u.time.value = time
      const shadows = renderer.shadowMap.autoUpdate
      renderer.shadowMap.autoUpdate = false
      quad.material = material
      renderer.setRenderTarget(raw)
      renderer.render(scene, camera)
      quad.material = blur
      renderer.setRenderTarget(clean)
      renderer.render(scene, camera)
      renderer.shadowMap.autoUpdate = shadows
    },
    dispose() { raw.dispose(); clean.dispose(); triangle.dispose(); material.dispose(); blur.dispose(); dark.dispose() }
  }
}
