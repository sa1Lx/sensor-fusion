// The climax of the story: a graph that can be driven. The true velocity of the
// 12 second run stands on the apron as one cast block. Time runs along it, height
// is speed and the top is a road. A blue cone hangs where the integrated IMU puts
// the road, a yellow one where a wheel speed sample puts it, and a strip of red
// enamel follows the fused estimate.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { estimateRun, type EstimateSample } from '../../sim/estimate.ts'
import { buildCarModel } from '../car/model.ts'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { createWord, glyphShapes } from '../rig/letters.ts'
import { approach, clamp, lerp, PAINT, ramp, RED } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'

export interface RampSet extends StageSet {
  /** The sample that the car has reached. */
  readonly now: EstimateSample
  /** Switches a lamp on the finished graph. During the drive both are on. */
  switchLamp(lamp: 'blue' | 'yellow', on: boolean): void
}

const { samples } = estimateRun()
const LAST = samples.length - 1, STEP = samples[1].t, END = samples[LAST].t

/** Metres along the block for one second, metres of height for one m/s, and a sill that keeps the road off the apron. */
const LONG = 5, RISE = 0.4, SILL = 0.02
/** Width of the road, thickness of its slab, how far it overhangs the block and how deep the grooves are. */
const ROAD = 4.4, SLAB = 0.3, OVER = 0.12, DEEP = 0.15
const LENGTH = END * LONG
/** One cone for this many samples on each side of the road. */
const EVERY = 20
const CONE = 2.6, CAR = 1.3
const RAD = Math.PI / 180

const level = (speed: number) => speed * RISE + SILL
/** Height of the road x metres from the start. */
function road(x: number) {
  const u = clamp(x / LONG / STEP, 0, LAST), i = Math.min(LAST - 1, Math.floor(u))
  return level(lerp(samples[i].truth, samples[i + 1].truth, u - i))
}
const slope = (x: number) => (road(x + 0.1) - road(x - 0.1)) / 0.2
/** Underside of the road slab, which is the top of the block. */
const under = (x: number) => road(x) - SLAB * Math.hypot(1, slope(x))
const stations = (every: number) => Array.from({ length: Math.floor(LAST / every) + 1 }, (_, i) => i * every * STEP * LONG)

// ---- Surfaces ----

const noise = /* glsl */`
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float cells(vec2 p, vec2 period) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash(mod(i, period)), b = hash(mod(i + vec2(1.0, 0.0), period)), c = hash(mod(i + vec2(0.0, 1.0), period)), d = hash(mod(i + 1.0, period));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float cloud(vec2 uv, float n) {
    float sum = 0.0, part = 0.5;
    for (int i = 0; i < 5; i++) { sum += part * cells(uv * n, vec2(n)); n *= 2.0; part *= 0.5; }
    return sum / 0.96875;
  }`

/** Surfaces that repeat, drawn once on the GPU: tone in r, slope in g and b, roughness in a. */
const reliefs = {
  // Boards of the formwork, 26 to a panel of 5 m by 4 m, with their grain, fins, tie holes and air voids. Heights in millimetres.
  boards: /* glsl */`
    vec2 size = vec2(5000.0, 4000.0);
    float relief(vec2 uv, out float tone) {
      uv = fract(uv);
      float b = uv.x * 26.0, id = floor(b), f = b - id;
      float cut = 0.12 + 0.76 * hash(vec2(id, 5.0));
      float piece = id * 2.0 + step(cut, uv.y);
      float r = hash(vec2(piece, 11.0)), q = hash(vec2(piece, 29.0));
      float grain = cells(vec2(uv.x * 340.0, uv.y * 12.0 + floor(r * 12.0)), vec2(340.0, 12.0));
      float fibre = cells(vec2(uv.x * 900.0, uv.y * 40.0 + floor(q * 40.0)), vec2(900.0, 40.0));
      float gap = min(f, 1.0 - f) * 5000.0 / 26.0;
      float fin = (1.0 - smoothstep(2.0, 7.0, gap)) * (0.2 + 0.8 * pow(hash(vec2(mod(floor(b + 0.5), 26.0), 41.0)), 2.0));
      float butt = 1.0 - smoothstep(2.0, 6.0, abs(uv.y - cut) * 4000.0);
      vec2 tie = (fract(uv * vec2(4.0, 3.0)) - 0.5) * vec2(1250.0, 1333.0);
      float hole = 1.0 - smoothstep(22.0, 30.0, length(tie));
      vec2 g = uv * vec2(64.0, 50.0), at = floor(g);
      vec2 off = (vec2(hash(at + 7.0), hash(at + 13.0)) - 0.5) * 0.6;
      float wide = mix(4.0, 13.0, hash(at + 19.0));
      float voids = step(0.74, hash(at + 3.0)) * (1.0 - smoothstep(wide * 0.6, wide, length((fract(g) - 0.5 - off) * 80.0)));
      tone = 0.95 + (r - 0.5) * 0.1 + (grain - 0.5) * 0.06 + (fibre - 0.5) * 0.05 + (cloud(uv, 4.0) - 0.5) * 0.62 + (cloud(uv, 32.0) - 0.5) * 0.22 - hole * 0.7 - voids * 0.5 - fin * 0.06;
      return (r - 0.5) * 8.0 + (f - 0.5) * (q - 0.5) * 5.0 + (grain - 0.5) * 1.3 + (fibre - 0.5) * 0.6 + fin * 3.2 + butt * 1.2 - hole * 30.0 - voids * 7.0;
    }`,
  // The road: concrete drawn across with a broom, 5 m by 5 m.
  broom: /* glsl */`
    vec2 size = vec2(5000.0, 5000.0);
    float relief(vec2 uv, out float tone) {
      uv = fract(uv);
      float lines = cells(vec2(uv.x * 420.0, uv.y * 7.0), vec2(420.0, 7.0)), finer = cells(vec2(uv.x * 1000.0, uv.y * 15.0), vec2(1000.0, 15.0));
      float broad = cloud(uv, 3.0), mid = cloud(uv, 24.0);
      tone = 0.92 + (broad - 0.5) * 0.8 + (mid - 0.5) * 0.5 + (lines - 0.5) * 0.05;
      return (lines - 0.5) * 1.1 + (finer - 0.5) * 0.7 + (mid - 0.5) * 9.0;
    }`,
  // Weather: cloudy patches in r, runs of water in g, slow change in b, speckle in a.
  weather: ''
}

/** A picture drawn by one fragment shader. */
function pass(fragment: string, uniforms: Record<string, THREE.IUniform> = {}) {
  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms,
    vertexShader: 'in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp float; in vec2 vUv; out vec4 result;\n${fragment}`
  })
  const quad = new THREE.Mesh(triangle, material), scene = new THREE.Scene(), camera = new THREE.Camera()
  quad.frustumCulled = false
  scene.add(quad)
  return {
    /** Lets the driver compile in the background. A drawing without it makes the whole page wait. */
    ready: (renderer: THREE.WebGLRenderer) => renderer.compileAsync(scene, camera),
    draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
      const before = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(before)
    },
    dispose() { triangle.dispose(); material.dispose() }
  }
}

async function bake(renderer: THREE.WebGLRenderer, kind: keyof typeof reliefs, width: number, height: number) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8
  })
  const plate = pass(noise + reliefs[kind] + (kind === 'weather' ? /* glsl */`
    void main() {
      float runs = cells(vec2(vUv.x * 40.0, vUv.y * 2.0), vec2(40.0, 2.0)) * 0.5 + cells(vec2(vUv.x * 110.0, vUv.y * 3.0 + 1.0), vec2(110.0, 3.0)) * 0.32 + cells(vec2(vUv.x * 260.0, vUv.y * 5.0), vec2(260.0, 5.0)) * 0.18;
      result = vec4(cloud(vUv, 4.0), runs, cloud(vUv + 0.37, 9.0), cloud(vUv, 64.0));
    }` : /* glsl */`
    void main() {
      float tone, other; vec2 e = 1.0 / vec2(${width}.0, ${height}.0);
      float u = relief(vUv + vec2(e.x, 0.0), other) - relief(vUv - vec2(e.x, 0.0), other);
      float v = relief(vUv + vec2(0.0, e.y), other) - relief(vUv - vec2(0.0, e.y), other);
      relief(vUv, tone);
      result = vec4(tone, vec2(u, v) / (2.0 * e * size), 0.84 + (tone - 0.9) * 0.2);
    }`))
  await plate.ready(renderer)
  plate.draw(renderer, target)
  plate.dispose()
  return target
}

/** Height of the block under every point of the road, for stains and dirt that follow the edge. */
function edgeMap() {
  const count = 512, data = new Uint16Array(count)
  for (let i = 0; i < count; i++) data[i] = THREE.DataUtils.toHalfFloat(under(i / (count - 1) * LENGTH))
  const map = new THREE.DataTexture(data, count, 1, THREE.RedFormat, THREE.HalfFloatType)
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

/** Adds the baked surface and its weathering to a standard material. */
function concrete(kind: 'wall' | 'road', colour: THREE.Color, maps: { relief: THREE.Texture; weather: THREE.Texture; edge: THREE.Texture }) {
  const material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.86 })
  const wall = kind === 'wall'
  material.customProgramCacheKey = () => `ramp-${kind}`
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uRelief: { value: maps.relief }, uWeather: { value: maps.weather }, uEdge: { value: maps.edge } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vAt; uniform sampler2D uRelief, uWeather, uEdge; vec4 relief; vec2 tilt;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
      .replace('#include <color_fragment>', wall ? /* glsl */`#include <color_fragment>
        {
          vec2 at = vAt.xz / vec2(${LONG}.0, ${(10 * RISE).toFixed(1)});
          vec2 pour = floor(at + vec2(0.0, 0.0));
          float own = hash(pour + 3.0), other = hash(pour + 17.0);
          vec2 shift = vec2(floor(own * 26.0) / 26.0, 0.0);
          relief = textureGrad(uRelief, at + shift, dFdx(at), dFdy(at));
          tilt = relief.gb + (vec2(own, other) - 0.5) * 0.05;
          vec4 broad = texture2D(uWeather, vAt.xz * vec2(0.031, 0.047)), runs = texture2D(uWeather, vec2(vAt.x * 0.083, vAt.z * 0.011 + 0.2)), slow = texture2D(uWeather, vec2(vAt.x * 0.021, 0.61));
          float edge = texture2D(uEdge, vec2(vAt.x / ${LENGTH.toFixed(1)}, 0.5)).r;
          float below = max(edge - vAt.z, 0.0);
          vec3 c = diffuseColor.rgb * relief.r * mix(0.86, 1.08, own) * (0.72 + 0.56 * broad.r);
          // Each second is one pour. The joint between two pours is a fine line.
          float joint = abs(fract(at.x + 0.5) - 0.5) * ${LONG}.0, soft = fwidth(vAt.x);
          c *= 1.0 - 0.75 * (1.0 - smoothstep(0.012, 0.014 + soft * 1.2, joint)) * min(1.0, 0.03 / max(soft, 0.001));
          // Water runs down from the road and leaves dark tongues.
          float reach = 0.5 + 5.0 * smoothstep(0.35, 0.7, slow.b);
          c *= 1.0 - 0.55 * smoothstep(0.46, 0.66, runs.g) * exp(-below / reach);
          // Rust comes out of the two grooves.
          for (int i = 1; i <= 2; i++) {
            float drop = float(i) * ${(10 * RISE).toFixed(1)} - vAt.z;
            float length_ = 0.25 + 2.3 * smoothstep(0.42, 0.68, i == 1 ? slow.r : slow.b);
            float rust = step(0.0, drop + 0.12) * smoothstep(0.4, 0.62, runs.g + 0.16 * exp(-max(drop, 0.0) * 5.0)) * exp(-max(drop, 0.0) / length_);
            c = mix(c, c * vec3(1.25, 0.5, 0.2), 0.85 * rust);
          }
          c *= 1.0 - 0.4 * exp(-below * 4.0);
          // Soot and moss stay in the grooves and the numerals, so they can be read from far away.
          c *= 1.0 - 0.7 * smoothstep(0.03, 0.12, ${(ROAD / 2 - OVER).toFixed(2)} - abs(vAt.y));
          c *= 1.0 - 0.5 * exp(-max(vAt.z, 0.0) * 1.8) * (0.4 + 0.6 * broad.b);
          diffuseColor.rgb = c;
        }` : /* glsl */`#include <color_fragment>
        {
          bool upright = abs(inverseTransformDirection(normalize(vNormal), viewMatrix).y) > 0.7;
          vec2 at = (upright ? vAt.xz + 0.7 : vAt.xy) / 5.0;
          float own = hash(vec2(floor(at.x), 2.0));
          vec2 shift = vec2(0.0, own);
          relief = textureGrad(uRelief, at + shift, dFdx(at), dFdy(at));
          tilt = relief.gb;
          vec4 broad = texture2D(uWeather, vAt.xy * 0.043), along = texture2D(uWeather, vec2(vAt.y * 0.31, vAt.x * 0.013));
          vec3 c = diffuseColor.rgb * relief.r * mix(0.9, 1.06, own) * (0.7 + 0.6 * broad.r);
          float joint = abs(fract(at.x + 0.5) - 0.5) * 5.0, soft = fwidth(vAt.x);
          c *= 1.0 - 0.8 * (1.0 - smoothstep(0.01, 0.012 + soft * 1.2, joint)) * min(1.0, 0.024 / max(soft, 0.001));
          // Rubber from many runs, then the two white lines that mark the true velocity.
          float lane = abs(abs(vAt.y) - ${(0.6 * CAR).toFixed(3)});
          c *= 1.0 - 0.62 * (1.0 - smoothstep(0.05, 0.24, lane)) * smoothstep(0.25, 0.7, along.g + 0.2 * broad.b);
          float side = abs(vAt.y), feather = fwidth(vAt.y);
          float line = smoothstep(${(ROAD / 2 - 0.36).toFixed(3)} - feather, ${(ROAD / 2 - 0.36).toFixed(3)} + feather, side) * (1.0 - smoothstep(${(ROAD / 2 - 0.2).toFixed(3)} - feather, ${(ROAD / 2 - 0.2).toFixed(3)} + feather, side));
          c = mix(c, vec3(0.78, 0.78, 0.74) * (0.75 + 0.3 * relief.r), line * smoothstep(0.24, 0.42, broad.a * 0.6 + relief.r * 0.24));
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(relief.a, 0.45, 1.0);')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          float flat_ = smoothstep(0.75, 0.95, abs(inverseTransformDirection(normal, viewMatrix).${wall ? 'y' : 'z'} * ${wall ? '1.0' : '1.25'}));
          vec3 lean = ${wall ? 'vec3(tilt.x, 0.0, tilt.y)' : 'vec3(tilt.x, tilt.y, 0.0)'} * flat_;
          normal = normalize(normal - (viewMatrix * vec4(lean, 0.0)).xyz);
        }`)
  }
  return material
}

// ---- Shapes ----

/** Skin over a cross-section that changes along x. Faces are flat across and smooth along the way. */
function sweep(xs: number[], section: (x: number, i: number) => [y: number, z: number][]) {
  const rings = xs.map(section), sides = rings[0].length - 1
  const position: number[] = [], normal: number[] = [], index: number[] = []
  const along = new THREE.Vector3(), across = new THREE.Vector3()
  xs.forEach((x, i) => {
    const a = Math.max(0, i - 1), b = Math.min(xs.length - 1, i + 1)
    for (let j = 0; j < sides; j++) for (const k of [j, j + 1]) {
      const [y, z] = rings[i][k]
      across.set(0, rings[i][j + 1][0] - rings[i][j][0], rings[i][j + 1][1] - rings[i][j][1])
      along.set(xs[b] - xs[a], rings[b][k][0] - rings[a][k][0], rings[b][k][1] - rings[a][k][1]).cross(across).normalize()
      position.push(x, y, z); normal.push(along.x, along.y, along.z)
    }
  })
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < sides; j++) {
    const a = (i * sides + j) * 2, b = a + sides * 2
    index.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setIndex(index)
  return geometry
}

/** Outline of the block between two heights. */
function lift(from: number, to: number) {
  const xs = stations(2).filter(x => under(x) > from + 0.03)
  const points = [new THREE.Vector2(xs[0], from)]
  for (const x of xs) {
    const next = new THREE.Vector2(x, Math.min(to, under(x))), [a, b] = points.slice(-2)
    // Leave out points on a straight line.
    if (b && points.length > 2) {
      const cross = Math.abs((b.x - a.x) * (next.y - a.y) - (b.y - a.y) * (next.x - a.x)) / Math.hypot(next.x - a.x, next.y - a.y)
      if (cross < 0.0015) points.pop()
    }
    points.push(next)
  }
  points.push(new THREE.Vector2(xs[xs.length - 1], from))
  return new THREE.Shape(points)
}

/** Cuts a number into an outline, wider than usual because it is read at an angle. The middle of a zero stays as an island. */
function engrave(shape: THREE.Shape, text: string, x: number, z: number, tall: number) {
  const islands: THREE.Shape[] = [], scale = tall / 800, wide = 1.45
  const place = (points: THREE.Vector2[]) => points.map(point => new THREE.Vector2(x + point.x * scale * wide, z + point.y * scale))
  for (const char of text) {
    for (const glyph of glyphShapes(char)) {
      const { shape: outline, holes } = glyph.extractPoints(8)
      shape.holes.push(new THREE.Path(place(outline)))
      for (const hole of holes) islands.push(new THREE.Shape(place(hole)))
    }
    x += (char === '1' ? 274 : 500) * scale * wide
  }
  return islands
}

/** The block: a core and, on each side, three lifts of formwork that leave the grooves at 10 and 20 m/s open. */
async function block(pause: () => Promise<void>) {
  const half = ROAD / 2 - OVER, gap = 0.07, edge = 0.018
  const parts: THREE.BufferGeometry[] = []
  const stand = (shapes: THREE.Shape[], depth: number, bevel: number, y: number) => {
    const geometry = new THREE.ExtrudeGeometry(shapes, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 1 })
    geometry.rotateX(Math.PI / 2)
    parts.push(geometry.translate(0, y + depth - bevel, 0))
  }
  const heights = [-0.4, 10 * RISE, 20 * RISE, 99]
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
    await pause()
    const shape = lift(heights[i] + (i ? gap : 0), heights[i + 1] - gap), shapes = [shape]
    if (side < 0 && i === 1) for (const x of [20.9, 35.9]) shapes.push(...engrave(shape, '10', x, 10 * RISE + 0.6, 2.6))
    if (side < 0 && i === 2) for (const x of [20.9, 35.9]) shapes.push(...engrave(shape, '20', x, 20 * RISE + 0.42, 1.75))
    stand(shapes, DEEP, edge, side < 0 ? -half : half - DEEP)
  }
  stand([lift(-0.4, 99)], 2 * (half - DEEP), 0, DEEP - half)
  const geometry = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return geometry
}

/** A traffic cone to the official size, 228 mm square and 325 mm high, with its stripe as a band of its own. */
function cone(paint: THREE.Color, stripe: THREE.Color, low: boolean) {
  const half = 0.114, r = 0.03, base = new THREE.Shape()
  base.moveTo(-half + r, -half)
  base.lineTo(half - r, -half); base.absarc(half - r, -half + r, r, -Math.PI / 2, 0, false)
  base.lineTo(half, half - r); base.absarc(half - r, half - r, r, 0, Math.PI / 2, false)
  base.lineTo(-half + r, half); base.absarc(-half + r, half - r, r, Math.PI / 2, Math.PI, false)
  base.lineTo(-half, -half + r); base.absarc(-half + r, -half + r, r, Math.PI, Math.PI * 1.5, false)
  const plate = new THREE.ExtrudeGeometry(base, { depth: 0.011, bevelSize: 0.004, bevelOffset: -0.004, bevelThickness: 0.004, bevelSegments: 1, curveSegments: low ? 2 : 3 }).translate(0, 0, 0.004)
  const wall = (z: number) => lerp(0.084, 0.026, (z - 0.03) / 0.28)
  const from = 0.132, to = 0.222
  const profile: [number, number][] = [
    [0.096, 0.018], [0.09, 0.022], [wall(0.03), 0.03], [wall(from), from], [wall(from) + 0.0008, from + 0.0004], [wall(to) + 0.0008, to], [wall(to), to + 0.0004],
    [wall(0.31), 0.31], [0.0245, 0.32], [0.021, 0.325], [0.0175, 0.322], [0.016, 0.3], [0.016, 0.26]
  ]
  const body = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), low ? 14 : 18).rotateX(Math.PI / 2).toNonIndexed()
  const parts = [plate, body].map(part => {
    part.deleteAttribute('uv')
    const at = part.getAttribute('position'), colour = new Float32Array(at.count * 3)
    for (let i = 0; i < at.count; i += 3) {
      let middle = 0, radius = 0
      for (let k = i; k < i + 3; k++) { middle += at.getZ(k) / 3; radius += Math.hypot(at.getX(k), at.getY(k)) / 3 }
      const c = part === body && middle > from && middle < to ? stripe : paint, dim = part === body && radius < 0.0174 ? 0.06 : 1
      for (let k = 0; k < 3; k++) c.toArray(colour, (i + k) * 3)
      for (let k = 0; k < 9; k++) colour[i * 3 + k] *= dim
    }
    part.setAttribute('color', new THREE.BufferAttribute(colour, 3))
    return part
  })
  const geometry = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return geometry.scale(CONE, CONE, CONE)
}

interface Group { material: THREE.Material; parts: THREE.BufferGeometry[] }

/** Joins the parts of a model that share a material, so that it costs a few draw calls and not a hundred. What moves stays apart. */
async function join(root: THREE.Object3D, apart: THREE.Object3D[], pause: () => Promise<void>) {
  const moves = (object: THREE.Object3D | null): boolean => object !== null && (apart.includes(object) || moves(object.parent))
  root.updateWorldMatrix(true, true)
  const home = root.matrixWorld.clone().invert(), groups = new Map<string, Group>()
  const old: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = []
  root.traverse(object => {
    if (object instanceof THREE.Mesh && !(object instanceof THREE.InstancedMesh) && !Array.isArray(object.material) && !moves(object)) old.push(object)
  })
  for (const [i, { geometry, material, matrixWorld }] of old.entries()) {
    if (i % 5 === 4) await pause()
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    part.applyMatrix4(home.clone().multiply(matrixWorld))
    const key = material.uuid + Object.keys(part.attributes).sort().join()
    const group: Group = groups.get(key) ?? { material, parts: [] }
    group.parts.push(part)
    groups.set(key, group)
  }
  await pause()
  // Their geometry is shared with the other cars of the page and stays with the model.
  for (const mesh of old) mesh.removeFromParent()
  const made = [...groups.values()].map(({ material, parts }) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material)
    mesh.castShadow = mesh.receiveShadow = true
    for (const part of parts) part.dispose()
    root.add(mesh)
    return mesh
  })
  return { dispose() { for (const mesh of made) mesh.geometry.dispose() } }
}

// ---- Light ----

/** Four shutters and an iris, as on a profile spotlight, in halves of the beam. The shutters can be turned, in degrees. */
interface Opening { left: number; bottom: number; right: number; top: number; turn: number; iris: number; soft: number }

/** Shapes the light of a lamp: a round pool with a crisp edge, or a slab cut by the shutters. */
function shape(lamp: Lamp, size: number) {
  const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false })
  const blades = new THREE.Vector4(), iris = new THREE.Vector2(), turn = new THREE.Vector2()
  const plate = pass(/* glsl */`uniform vec4 blades; uniform vec2 iris, turn;
    void main() {
      vec2 at = vUv * 2.0 - 1.0; float r = length(at);
      at = vec2(dot(at, turn), dot(at, vec2(-turn.y, turn.x)));
      vec4 inside = smoothstep(vec4(0.0), vec4(iris.y), vec4(at - blades.xy, blades.zw - at));
      float open = (1.0 - smoothstep(iris.x - iris.y, iris.x, r)) * inside.x * inside.y * inside.z * inside.w;
      result = vec4(vec3(open * (1.0 - 0.16 * r * r) * (1.0 + 0.03 * sin(r * 40.0) * (1.0 - r))), 1.0);
    }`, { blades: { value: blades }, iris: { value: iris }, turn: { value: turn } })
  lamp.light.map = target.texture
  lamp.light.penumbra = 0.04
  return {
    ready: plate.ready,
    draw(renderer: THREE.WebGLRenderer, open: Opening) {
      blades.set(open.left, open.bottom, open.right, open.top)
      iris.set(open.iris, open.soft)
      turn.set(Math.cos(open.turn * RAD), Math.sin(open.turn * RAD))
      plate.draw(renderer, target)
    },
    dispose() { target.dispose(); plate.dispose() }
  }
}

// ---- The set ----

/** Smooth curve through values that belong to points of the scroll. */
function track<K extends string>(keys: ({ p: number } & Record<K, number>)[]) {
  const names = Object.keys(keys[0]).filter(name => name !== 'p') as K[]
  const out = {} as Record<K, number>
  return (p: number) => {
    let i = 0
    while (i < keys.length - 2 && p > keys[i + 1].p) i++
    const a = keys[i], b = keys[i + 1], span = b.p - a.p, t = clamp((p - a.p) / span, 0, 1)
    const before = keys[Math.max(0, i - 1)], after = keys[Math.min(keys.length - 1, i + 2)]
    for (const name of names) {
      const ma = i ? (b[name] - before[name]) / (b.p - before.p) * span : 0
      const mb = i < keys.length - 2 ? (after[name] - a[name]) / (after.p - a.p) * span : 0
      const t2 = t * t, t3 = t2 * t
      out[name] = (2 * t3 - 3 * t2 + 1) * a[name] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[name] + (t3 - t2) * mb
    }
    return out
  }
}

/** Seconds of the run for each point of the scroll. The climb lasts as long as the first words stand beside it. */
const clock = track([{ p: 0, t: 0 }, { p: 0.115, t: 0 }, { p: 0.42, t: 4 }, { p: 0.62, t: 9 }, { p: 0.745, t: END }, { p: 1, t: END }])

export const create = async ({ renderer, quality, still, wake, pause }: SetContext): Promise<RampSet> => {
  const low = quality === 'low'
  const used: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T) => { used.push(item); return item }
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 260)
  const air = keep(createAir(renderer, { rim: 1.1 })).texture
  scene.environment = air
  // Black bodywork and enamel show little more than what they reflect, so they get more of it than the concrete.
  const glossy = new Map<THREE.MeshStandardMaterial, number>()
  const gloss = (material: THREE.Material, strength: number) => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return
    material.envMap = air
    glossy.set(material, strength)
  }

  await pause()
  const floor = keep(createFloor({ size: 320, quality, joints: 6, wet: 0.55 }))
  floor.mesh.position.set(LENGTH / 2, 0, 0)
  scene.add(floor.mesh)
  await pause()
  const lamps = keep(createLamps(quality, {}, {}, { radius: 0.22, shadow: low ? 1024 : 3072, normalBias: 0.03, bias: -0.00005 }))
  scene.add(lamps.group)
  const blueShape = keep(shape(lamps.blue, 512)), yellowShape = keep(shape(lamps.yellow, 512))

  await pause()
  const size = low ? 512 : 1024
  const [boards, broom, weather] = await Promise.all([bake(renderer, 'boards', size, size), bake(renderer, 'broom', size, size), bake(renderer, 'weather', 512, 512), blueShape.ready(renderer)])
  for (const surface of [boards, broom, weather]) keep(surface)
  await pause()
  const edge = keep(edgeMap())
  const linear = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace)
  const solid = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(keep(geometry), material)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  const cast = keep(concrete('wall', linear(0.32, 0.32, 0.315), { relief: boards.texture, weather: weather.texture, edge }))
  const deck = keep(concrete('road', linear(0.36, 0.36, 0.355), { relief: broom.texture, weather: weather.texture, edge }))
  solid(await block(pause), cast)
  await pause()
  const w = ROAD / 2, c = 0.03
  solid(sweep(stations(2), x => {
    const top = road(x), base = under(x)
    return [[OVER + 0.1 - w, base], [-w, base], [-w, top - c], [c - w, top], [w - c, top], [w, top - c], [w, base], [w - OVER - 0.1, base]]
  }), deck)

  // The fused estimate is a ribbon of red enamel through every tenth sample. It hangs above the road by its error.
  const enamel = keep(new THREE.MeshStandardMaterial({ color: RED.clone(), roughness: 0.22 }))
  gloss(enamel, 0.6)
  const line = new THREE.CatmullRomCurve3(samples.filter((_, i) => i % 10 === 0).map(({ t, v }) => new THREE.Vector3(t * LONG, 0, level(v))))
  const ribbon = Array.from({ length: LAST / 2 + 1 }, (_, i) => line.getPoint(i / (LAST / 2)))
  const strip = solid(sweep(ribbon.map(point => point.x), (x, i) => {
    const top = Math.max(ribbon[i].z, road(x)) + 0.016, base = top - 0.045, half = 0.17
    return [[half, base], [-half, base], [-half, top - 0.01], [0.01 - half, top], [half - 0.01, top], [half, top - 0.01], [half, base]]
  }), enamel)

  await pause()
  // Seconds stand along the foot.
  const paint = keep(new THREE.MeshStandardMaterial({ color: PAINT.clone(), roughness: 0.6 }))
  const digits: THREE.BufferGeometry[] = []
  for (let second = 0; second <= END; second++) {
    const word = createWord(String(second), paint, { height: 1.1, depth: 0.22, bevel: 0.012, tracking: 0.03, curve: low ? 2 : second < 2 ? 8 : 3 })
    for (const letter of word.letters) digits.push(letter.geometry.clone().translate(letter.position.x + second * LONG, -w - 1.7, 0))
    word.dispose()
    if (second % 4 === 3) await pause()
  }
  solid(mergeGeometries(digits), paint)
  for (const digit of digits) digit.dispose()

  await pause()
  // Cones on brackets just outside the road, one pair for every bracket.
  const count = Math.floor(LAST / EVERY)
  const stops = Array.from({ length: count }, (_, i) => samples[(i + 1) * EVERY])
  const plastic = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }))
  // Under the lamp of the other source both pigments would turn green. Let them go dark instead.
  plastic.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */`
      if (vColor.b < vColor.g * 0.2) outgoingLight.g = min(outgoingLight.g, outgoingLight.r * 0.8);
      else if (vColor.r < vColor.b * 0.2) outgoingLight.rg = min(outgoingLight.rg, outgoingLight.b * vec2(0.12, 0.34));
      #include <opaque_fragment>`)
  }
  const steel = keep(new THREE.MeshStandardMaterial({ color: linear(0.5, 0.5, 0.5), metalness: 0.4, roughness: 0.4 }))
  const many = (geometry: THREE.BufferGeometry, material: THREE.Material, n: number) => {
    const mesh = keep(new THREE.InstancedMesh(keep(geometry), material, n))
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const sides = [
    { key: 'imu' as const, y: w + 0.36, cones: many(cone(linear(0.015, 0.11, 1), linear(0.85, 0.85, 0.85), low), plastic, count) },
    { key: 'wheel' as const, y: -w - 0.36, cones: many(cone(linear(1, 0.6, 0.015), linear(0.015, 0.015, 0.015), low), plastic, count) }
  ]
  const posts = many(new THREE.CylinderGeometry(0.022, 0.022, 1, low ? 5 : 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), steel, count * 2)
  const arms = many(new THREE.BoxGeometry(0.07, 0.42, 0.025), steel, count * 2)
  stops.forEach((stop, i) => sides.forEach(({ y }, side) => {
    arms.setMatrixAt(side * count + i, new THREE.Matrix4().makeTranslation(stop.t * LONG, y - Math.sign(y) * 0.21, level(stop.truth) - 0.05))
  }))

  await pause()
  // The light version of the car. It is never closer than ten metres, and every part of it is drawn four times.
  const car = keep(await buildCarModel(true, pause)), wheels = Object.values(car.wheels)
  await pause()
  keep(await join(car.root, wheels.map(wheel => wheel.spin), pause))
  await pause()
  // The rims lie in the shadow of their tyres.
  for (const { spin } of wheels) spin.traverse(object => {
    if (object instanceof THREE.Mesh) object.castShadow = new THREE.Box3().setFromBufferAttribute(object.geometry.attributes.position).max.z > car.wheelRadius * 0.9
  })
  const axle = (wheel: { spin: THREE.Object3D }) => wheel.spin.getWorldPosition(new THREE.Vector3()).x * CAR
  const ahead = axle(car.wheels.fl), behind = axle(car.wheels.rl)
  car.root.scale.setScalar(CAR)
  car.root.traverse(object => { if (object instanceof THREE.Mesh) gloss(object.material, 1.4) })
  scene.add(car.root)
  // Metres of road up to each sample, for the wheels.
  const way = [0]
  for (let i = 1; i <= LAST; i++) way.push(way[i - 1] + Math.hypot(STEP * LONG, (samples[i].truth - samples[i - 1].truth) * RISE))

  /** Puts the car on the road with both axles on the ground and its wheels turned by the way they have come. */
  function park(x: number) {
    let pitch = 0, front = 0, rear = 0
    for (let i = 0; i < 4; i++) {
      front = x + ahead * Math.cos(pitch); rear = x + behind * Math.cos(pitch)
      pitch = Math.atan2(road(front) - road(rear), front - rear)
    }
    car.root.position.set(x, 0, lerp(road(rear), road(front), -behind / (ahead - behind)))
    car.root.rotation.set(0, -pitch, 0)
    const u = clamp(x / LONG / STEP, 0, LAST), i = Math.min(LAST - 1, Math.floor(u))
    for (const { spin } of wheels) spin.rotation.y = lerp(way[i], way[i + 1], u - i) / (car.wheelRadius * CAR)
  }

  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tip = new THREE.Vector3(0, 1, 0)
  /** Moves a cone from the edge of the road to its reading as the car goes by. */
  function place(t: number) {
    stops.forEach((stop, i) => sides.forEach(({ key, y, cones }, side) => {
      const k = clamp((t - stop.t + 0.1) / 0.34, 0, 1)
      const move = k >= 1 ? 1 : 1 - Math.pow(1 - k, 3) * Math.cos(k * 7.5)
      const from = level(stop.truth), to = lerp(from, level(stop[key]), move)
      turn.setFromAxisAngle(tip, k > 0 && k < 1 ? Math.sin(k * 11) * (1 - k) * 0.22 : 0)
      cones.setMatrixAt(i, matrix.compose(at.set(stop.t * LONG, y, to), turn, one))
      posts.setMatrixAt(side * count + i, matrix.makeScale(1, 1, Math.max(0.001, Math.abs(to - from))).setPosition(at.x, y, Math.min(to, from)))
    }))
    for (const { cones } of sides) cones.instanceMatrix.needsUpdate = true
    posts.instanceMatrix.needsUpdate = true
  }

  // The camera walks around a point near the car: azimuth and elevation in degrees, the rest in metres.
  // `free` moves that point from the car to the middle of the block. The lamps stand `b` degrees to the left
  // of the camera and `y` to the right of it, `hb` and `hy` high. `pool` is the radius of their light and
  // `lead` is how far it runs ahead of the car.
  const shot = track([
    { p: 0, az: -153, el: -4, far: 11, fov: 42, lx: 3.4, lz: 2.1, free: 0, sx: 0.16, sy: 0.04, b: 6, y: 78, hb: 28, hy: 24, pool: 10, lead: 1 },
    { p: 0.16, az: -148, el: -3, far: 10.6, fov: 41, lx: 3, lz: 1.9, free: 0, sx: 0.17, sy: 0.07, b: 10, y: 76, hb: 28, hy: 27, pool: 10, lead: 2.5 },
    { p: 0.28, az: -134, el: 5, far: 11, fov: 38, lx: 2.2, lz: 1.5, free: 0, sx: 0.18, sy: 0.07, b: 24, y: 64, hb: 29, hy: 34, pool: 9.5, lead: 2.5 },
    { p: 0.41, az: -102, el: 9, far: 11, fov: 38, lx: 1.2, lz: 1, free: 0, sx: 0.2, sy: 0, b: 55, y: 38, hb: 30, hy: 41, pool: 9, lead: 2.5 },
    { p: 0.52, az: -60, el: 11, far: 10.5, fov: 40, lx: 0.4, lz: 1.2, free: 0, sx: 0.1, sy: 0, b: 62, y: 28, hb: 30, hy: 38, pool: 8.5, lead: 1.5 },
    { p: 0.61, az: -42, el: 13, far: 14, fov: 36, lx: -1, lz: 1.6, free: 0, sx: 0.12, sy: -0.02, b: 66, y: 32, hb: 31, hy: 28, pool: 8.5, lead: -1 },
    { p: 0.7, az: -37, el: 14, far: 40, fov: 29.5, lx: 1.5, lz: 3.4, free: 0.6, sx: 0.07, sy: -0.02, b: 65, y: 14, hb: 35, hy: 26, pool: 9, lead: 0 },
    { p: 0.785, az: -32, el: 10.6, far: 64, fov: 28, lx: 4, lz: 3.4, free: 1, sx: 0, sy: 0.08, b: 63, y: 1, hb: 38, hy: 24, pool: 9, lead: 0 },
    { p: 1, az: -30, el: 10.2, far: 65, fov: 28, lx: 4, lz: 3.4, free: 1, sx: 0, sy: 0.08, b: 63, y: 1, hb: 38, hy: 24, pool: 9, lead: 0 }
  ])
  // An upright phone looks along the road more, so that the block fills a tall picture. Here `fov` is the
  // horizontal angle and `up` lifts the subject by so many pixels. While the first words stand at the top
  // of the window the car stays below them, in a smaller pool of light.
  const upright = track([
    { p: 0, az: -160, el: -2, far: 12, fov: 36, lx: 2, lz: 1.1, free: 0, sx: 0.02, up: -205, pool: 7 },
    { p: 0.16, az: -152, el: 2, far: 12, fov: 36, lx: 1.6, lz: 0.9, free: 0, sx: 0.02, up: -205, pool: 7 },
    { p: 0.28, az: -134, el: 9, far: 13, fov: 34, lx: 0.9, lz: 0.6, free: 0, sx: 0.02, up: -205, pool: 7 },
    { p: 0.41, az: -104, el: 11, far: 13.5, fov: 33, lx: 0.4, lz: 0.6, free: 0, sx: 0.02, up: -190, pool: 7 },
    { p: 0.52, az: -60, el: 14, far: 14, fov: 34, lx: -0.2, lz: 0.9, free: 0, sx: 0.04, up: 25, pool: 8 },
    { p: 0.61, az: -36, el: 16, far: 16, fov: 33, lx: -1.4, lz: 1.2, free: 0, sx: 0.06, up: 45, pool: 8.5 },
    { p: 0.7, az: -25, el: 17, far: 40, fov: 29, lx: 2.6, lz: 3, free: 0.6, sx: 0, up: 60, pool: 9 },
    { p: 0.785, az: -18.5, el: 15, far: 62, fov: 27, lx: 4, lz: 2.6, free: 1, sx: -0.075, up: 136, pool: 9 },
    { p: 1, az: -17, el: 14.6, far: 63, fov: 27, lx: 4, lz: 2.6, free: 1, sx: -0.075, up: 136, pool: 9 }
  ])
  const middle = new THREE.Vector3(LENGTH / 2, 0, 0), look = new THREE.Vector3(), bright = new THREE.Vector3(LENGTH / 2 + 3, 0, 4.6)
  const blue: Opening = { left: -1, bottom: -1, right: 1, top: 1, turn: 0, iris: 1, soft: 0.1 }, yellow = { ...blue }
  const wanted = { blue: 1, yellow: 1 }, lit = { ...wanted }
  let now = samples[0]

  return {
    scene, camera,
    look: { exposure: 1.05, glow: 0.35, vignette: 0.3 },
    // The lamps sway a little, held by hand. A phone rests instead while nothing is scrolled.
    busy: () => !low || Math.abs(lit.blue - wanted.blue) + Math.abs(lit.yellow - wanted.yellow) > 0.003,
    get now() { return now },
    switchLamp(lamp, on) { wanted[lamp] = on ? 1 : 0; wake() },
    update({ p, time, dt, pointer, width, height, aspect, compact }) {
      const q = still ? 0.9 : p
      const t = clamp(clock(q).t, 0, END)
      now = samples[Math.round(t / STEP)]
      park(t * LONG)
      place(t)
      strip.geometry.setDrawRange(0, Math.round(t / STEP / 2) * 6 * 6)

      const s = shot(q), u = upright(q), c = compact ? u : s
      // Both spots open on the car as the first words reach their place, and open up on the whole graph at the end.
      const dawn = ramp(q, 0.075, 0.155), open = ramp(q, 0.63, 0.785), sway = still || low ? 0 : time
      // In a low window the scores and the switches leave less room for the finished graph.
      const lack = clamp((800 - height) / (compact ? 240 : 300), 0, 1)
      c.far *= 1 + (compact ? 0.35 : 0.24) * lack * open; s.sy += 0.035 * lack * open
      u.up *= 1 - (u.up > 0 ? 0.42 : 0.12) * lack
      // A still shows the finished graph smaller and further from the words, which are all there at once.
      if (still) { c.far *= compact ? 1.12 : 1.24; s.sx = 0.14; s.sy = -0.02; u.up = -205 }
      // In a small window the first words reach further across and down. The car keeps to the right of them.
      const across = clamp(560 / width - 0.39, 0, 0.13) * clamp((960 - height) / 160, 0, 1), down = 0.13 * clamp((760 - height) / 240, 0, 1)
      s.sx += Math.max(across, down) * (1 - ramp(q, 0.41, 0.55))
      look.copy(car.root.position).lerp(middle, clamp(c.free, 0, 1))
      look.x += c.lx; look.z += c.lz
      const azimuth = (c.az + pointer.x * 3) * RAD, elevation = (c.el + pointer.y * 1.5) * RAD
      camera.position.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation)).multiplyScalar(c.far).add(look)
      // A narrow window keeps the width of the picture and gets more of the dark above and below it.
      camera.fov = 2 * Math.atan(Math.tan(c.fov / 2 * RAD) * (compact ? 1 / aspect : Math.max(1, 1.6 / aspect))) / RAD
      camera.lookAt(look)
      camera.setViewOffset(width, height, -c.sx * width, compact ? u.up : s.sy * height, width, height)

      for (const name of ['blue', 'yellow'] as const) lit[name] = still ? wanted[name] : approach(lit[name], wanted[name], 7, dt)
      const on = { blue: lerp(1, lit.blue, open), yellow: lerp(1, lit.yellow, open) }
      const aim = (lamp: Lamp, level: number, turned: number, high: number, wander: number, half: number) => {
        // The pointer walks the lamps around the car, and every shadow moves with them.
        lamp.pose.azimuth = s.az + turned + pointer.x * lerp(9, 5, open); lamp.pose.elevation = high + pointer.y * lerp(5, 3, open)
        lamp.pose.distance = lerp(60, 80, open); lamp.pose.level = 1.35 * level
        lamp.light.angle = lerp(Math.atan(c.pool / 60) / RAD, half, open) * RAD * 1.03
        lamp.target.set(t * LONG + s.lead, 0, road(t * LONG + s.lead) + 0.3)
        lamp.target.x += Math.sin(sway * 0.7 + wander) * 0.22; lamp.target.y += Math.sin(sway * 0.53 + wander * 2) * 0.18
        lamp.target.lerp(bright, open)
        lamp.aim()
      }
      // One lamp alone is dim. The picture opens up for it, as an eye would.
      aim(lamps.blue, on.blue * lerp(1.7, 1, on.yellow), -s.b, s.hb, 0, 25)
      aim(lamps.yellow, on.yellow * lerp(1.4, 1, on.blue), s.y, s.hy, 1.7, 24)
      // What shiny things reflect turns with the camera, so that there is always a strip of light behind the car.
      // It holds both colours, so it fades when one of them is off.
      const share = 0.15 + 0.85 * Math.min(on.blue, on.yellow)
      scene.environmentIntensity = 0.12 * share
      for (const [material, strength] of glossy) { material.envMapIntensity = strength * share; material.envMapRotation.z = azimuth + Math.PI / 2 }
      const shut = (from: Opening, to: number[]) => {
        from.left = lerp(-1.1, to[0], open); from.bottom = lerp(-1.1, to[1], open); from.right = lerp(1.1, to[2], open); from.top = lerp(1.1, to[3], open)
        from.turn = to[4]; from.iris = lerp(0.97 * dawn, 1.4, open); from.soft = lerp(0.1, 0.13, open)
      }
      shut(blue, [-0.94, -0.36, 0.88, 0.32, 3])
      shut(yellow, [-0.62, -0.31, 0.92, 0.3, -34])
    },
    before(r) {
      blueShape.draw(r, blue)
      yellowShape.draw(r, yellow)
      floor.reflect(r, scene, camera)
    },
    dispose() { for (const item of used.reverse()) item.dispose() }
  }
}
