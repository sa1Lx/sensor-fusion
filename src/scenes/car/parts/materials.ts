// Paint, metal and rubber. Four materials dress the whole car, so that each
// part costs one or two draw calls: every vertex carries its own colour,
// roughness and metalness, and the painted panels read theirs from one sheet.

import * as THREE from 'three'
import { seeded } from '../../rig/palette.ts'
import type { Surface } from './kit.ts'
import { paintSheet, SHEET, SPREAD } from './livery.ts'

const surface = (r: number, g: number, b: number, rough: number, metal = 0, open = 1): Surface => ({ c: [r, g, b], r: rough, m: metal, o: open })

/** Finishes of everything that is not painted. Colours are in linear light. */
export const finishes = {
  satin: surface(0.012, 0.012, 0.014, 0.42),
  black: surface(0.013, 0.013, 0.014, 0.6),
  matt: surface(0.017, 0.017, 0.018, 0.82),
  /** Inside of the body, where little of the surroundings can be seen. */
  inside: surface(0.011, 0.011, 0.012, 0.75, 0, 0.35),
  void: surface(0.004, 0.004, 0.004, 0.95, 0, 0.06),
  /** Dark lens or screen. */
  smoked: surface(0.006, 0.006, 0.007, 0.1),
  carbon: surface(0.016, 0.016, 0.018, 0.33),
  tube: surface(0.014, 0.014, 0.015, 0.36),
  aluminium: surface(0.62, 0.63, 0.65, 0.3, 1),
  dull: surface(0.42, 0.43, 0.45, 0.46, 1),
  cast: surface(0.3, 0.305, 0.31, 0.6, 1),
  steel: surface(0.4, 0.39, 0.38, 0.33, 1),
  chain: surface(0.2, 0.19, 0.175, 0.4, 1),
  /** Fins of the coolers: thin dull sheet that sees little light. */
  fin: surface(0.13, 0.125, 0.115, 0.7, 0.5, 0.6),
  disc: surface(0.3, 0.295, 0.29, 0.42, 1),
  anodised: surface(0.055, 0.057, 0.062, 0.42, 1),
  gold: surface(0.5, 0.34, 0.1, 0.34, 1),
  spring: surface(0.016, 0.016, 0.018, 0.3),
  rubber: surface(0.014, 0.014, 0.014, 0.85),
  cable: surface(0.012, 0.012, 0.013, 0.55),
  /** Sleeves of the high-voltage cables. Close to amber, so that they never turn red in the shade. */
  orange: surface(0.9, 0.29, 0.016, 0.5),
  webbing: surface(0.02, 0.02, 0.022, 0.92),
  /** A little blue keeps the yellow webbing from turning green under the blue lamp. */
  belt: surface(0.82, 0.47, 0.06, 0.8),
  white: surface(0.62, 0.62, 0.6, 0.6)
} satisfies Record<string, Surface>

/** The same finish where less of the surroundings reaches it. */
export const dim = (from: Surface, open: number, shade = 1): Surface => ({ c: [from.c[0] * shade, from.c[1] * shade, from.c[2] * shade], r: from.r, m: from.m, o: (from.o ?? 1) * open })

let grain: Uint8Array<ArrayBuffer> | undefined
const GRAIN = 128
/** Repeating noise: fine grain in red, blotches in green. */
function noise() {
  if (grain) return grain
  const random = seeded(23), out = new Uint8Array(new ArrayBuffer(GRAIN * GRAIN * 4))
  const layer = (cells: number, octaves: number) => {
    const sum = new Float32Array(GRAIN * GRAIN)
    let weight = 0.5
    for (let o = 0; o < octaves; o++, cells *= 2, weight /= 2) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      for (let y = 0; y < GRAIN; y++) for (let x = 0; x < GRAIN; x++) {
        const u = x / GRAIN * cells, w = y / GRAIN * cells, i = Math.floor(u), j = Math.floor(w)
        const a = (u - i) ** 2 * (3 - 2 * (u - i)), b = (w - j) ** 2 * (3 - 2 * (w - j))
        const at = (p: number, q: number) => grid[((j + q) % cells) * cells + (i + p) % cells]
        sum[y * GRAIN + x] += weight * ((at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b)
      }
    }
    return sum
  }
  const fine = layer(32, 2), broad = layer(4, 4)
  for (let i = 0; i < GRAIN * GRAIN; i++) { out[i * 4] = fine[i] * 340; out[i * 4 + 1] = broad[i] * 272; out[i * 4 + 3] = 255 }
  return grain = out
}

/** The materials of one car. */
interface Finish {
  /** Satin black wrap with the painted shapes. Uses uv. Fades in the x-ray view. */
  skin: THREE.MeshStandardMaterial
  /** Black parts around it. Uses a surface for each vertex. Fades in the x-ray view. */
  trim: THREE.MeshStandardMaterial
  /** Metal and machinery. Uses a surface for each vertex. Always solid. */
  works: THREE.MeshStandardMaterial
  /** Tyres. The uv runs across the tread from edge to edge and around the wheel in turns. */
  rubber: THREE.MeshStandardMaterial
  dispose(): void
}

/** How far the flat faces of metal parts swell. */
const SWELL = 0.55
/** Distance of the ring on the sidewall from the middle of the tread, along the rubber. */
const RING = 0.1652

/** Tilts the normal after a height in metres. */
const relief = /* glsl */`
  vec3 bumped(vec3 n, float h) {
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), a = cross(py, n), b = cross(n, px);
    float d = dot(px, a);
    return normalize(abs(d) * n - sign(d) * (dFdx(h) * a + dFdy(h) * b));
  }`

/** How sharply the surface turns: 0 on a flat panel, 1 along an edge. */
const crest = /* glsl */`
  float crest(vec3 n) {
    vec3 nx = dFdx(n), ny = dFdy(n), px = dFdx(vViewPosition), py = dFdy(vViewPosition);
    return smoothstep(20.0, 80.0, sqrt((dot(nx, nx) + dot(ny, ny)) / max(dot(px, px) + dot(py, py), 1e-12)));
  }`

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0]
const swap = (shader: Shader, stage: 'vertexShader' | 'fragmentShader', name: string, code: string) => {
  shader[stage] = shader[stage].replace(`#include <${name}>`, code)
}

/** The two pictures that all cars share. They leave the graphics card with the last car. */
let pictures: { sheet: THREE.DataTexture; tile: THREE.DataTexture } | undefined, users = 0
function usePictures() {
  users++
  if (pictures) return pictures
  const smooth = (pixels: Uint8Array<ArrayBuffer>, size: number) => {
    const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.needsUpdate = true
    return texture
  }
  const sheet = smooth(paintSheet(), SHEET), tile = smooth(noise(), GRAIN)
  sheet.anisotropy = 8
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  return pictures = { sheet, tile }
}
function leavePictures() {
  if (--users > 0 || !pictures) return
  pictures.sheet.dispose(); pictures.tile.dispose()
  pictures = undefined
}

export function createFinish(): Finish {
  const { sheet, tile } = usePictures()
  const uniforms = { uSheet: { value: sheet }, uGrain: { value: tile } }

  /** One lookup along two slanted planes gives grain on every side of a part without a texture layout. */
  const local = /* glsl */`#include <common>
    varying vec3 vLocal; uniform sampler2D uGrain;
    vec2 grain(float size) { return texture2D(uGrain, vec2(vLocal.x + vLocal.z * 0.73, vLocal.y - vLocal.z * 0.61) / size).rg; }`

  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0 })
  skin.customProgramCacheKey = () => 'car skin'
  skin.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    swap(shader, 'vertexShader', 'common', '#include <common>\nvarying vec2 vPaint; varying vec3 vLocal;')
    swap(shader, 'vertexShader', 'begin_vertex', '#include <begin_vertex>\nvPaint = uv; vLocal = position;')
    swap(shader, 'fragmentShader', 'common', local + /* glsl */`
      varying vec2 vPaint; uniform sampler2D uSheet;
      float inkJoint, inkEdge;${crest}
      // Covered part of the pixel, from the distance to the edge and how fast it changes on screen.
      float covered(float d, float w) { return clamp(d / w * 0.5 + 0.5, 0.0, 1.0); }`)
    swap(shader, 'fragmentShader', 'color_fragment', /* glsl */`
      vec3 away = (texture2D(uSheet, vPaint).rgb * 255.0 - 128.0) / 127.0;
      vec3 soft = max(fwidth(away) * 0.6, vec3(0.012));
      float gap = 0.0026 / ${SPREAD.toFixed(4)};
      float inkA = covered(away.r, soft.r), inkB = covered(away.g, soft.g) * (1.0 - covered(away.r + gap, soft.r));
      inkJoint = covered(away.b, soft.b);
      // The black is mixed in the paint itself. Under one lamp alone each ink keeps only the part of its colour that the lamp holds.
      vec3 ink = mix(mix(vec3(0.0115, 0.0115, 0.0135), vec3(0.07, 0.024, 0.22), inkB), vec3(0.76, 0.012, 0.22), inkA);
      vec2 dust = grain(0.9);
      ink *= 0.9 + 0.2 * dust.g;
      // Around an edge the wrap is stretched thin and smooth, so every panel ends in a line of light.
      inkEdge = crest(vNormal);
      ink = max(ink, vec3(0.03) * inkEdge);
      diffuseColor.rgb = ink * (1.0 - 0.85 * inkJoint);`)
    swap(shader, 'fragmentShader', 'roughnessmap_fragment', /* glsl */`
      float roughnessFactor = mix(roughness + (dust.g - 0.5) * 0.12 + (grain(0.06).r - 0.5) * 0.05, 0.24, inkEdge) + 0.4 * inkJoint;`)
    swap(shader, 'fragmentShader', 'aomap_fragment', /* glsl */`#include <aomap_fragment>
      reflectedLight.indirectDiffuse *= 1.0 - 0.8 * inkJoint; reflectedLight.indirectSpecular *= 1.0 - 0.9 * inkJoint; reflectedLight.directSpecular *= 1.0 - 0.8 * inkJoint;
      reflectedLight.directSpecular *= 1.0 + 1.6 * inkEdge; reflectedLight.indirectSpecular *= 1.0 + 1.6 * inkEdge;`)
  }

  /** `edged` gives satin black parts the same bright edges as the skin. */
  const dressed = (key: string, edged: boolean) => {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1, vertexColors: true })
    material.customProgramCacheKey = () => `car ${key}`
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms)
      swap(shader, 'vertexShader', 'common', '#include <common>\nattribute vec3 surface; varying vec3 vSurface; varying vec3 vLocal;')
      swap(shader, 'vertexShader', 'begin_vertex', '#include <begin_vertex>\nvSurface = surface; vLocal = position;')
      swap(shader, 'fragmentShader', 'common', `${local}\nvarying vec3 vSurface; float shine;${crest}`)
      swap(shader, 'fragmentShader', 'color_fragment', /* glsl */`#include <color_fragment>
        vec2 worn = grain(0.35);
        // Faint lines from the mill on bright metal.
        float milled = (texture2D(uGrain, vec2(vLocal.x + vLocal.z * 0.2, (vLocal.y + vLocal.z * 0.8) * 44.0) / 1.1).r - 0.62) * vSurface.y * min(1.0, vColor.r * 2.0);
        diffuseColor.rgb *= 0.84 + 0.32 * worn.g + 0.13 * milled;
        shine = ${edged ? 'crest(vNormal) * (1.0 - smoothstep(0.44, 0.58, vSurface.x)) * (1.0 - vSurface.y)' : '0.0'};
        diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.03) * shine);`)
      swap(shader, 'fragmentShader', 'roughnessmap_fragment', 'float roughnessFactor = roughness * mix(clamp(vSurface.x + (worn.g - 0.5) * 0.16 + (grain(0.03).r - 0.5) * 0.08 + milled * 0.09, 0.08, 1.0), 0.24, shine);')
      swap(shader, 'fragmentShader', 'metalnessmap_fragment', 'float metalnessFactor = metalness * vSurface.y;')
      // No machined face is perfectly flat. A faint swell lets reflections run across it.
      swap(shader, 'fragmentShader', 'normal_fragment_maps', /* glsl */`#include <normal_fragment_maps>
        normal = normalize(normal + (vec3(worn.g, grain(0.27).g, texture2D(uGrain, vLocal.yz / 0.31 + 0.4).g) - 0.48) * ${SWELL.toFixed(2)} * vSurface.y);`)
      swap(shader, 'fragmentShader', 'aomap_fragment', /* glsl */`#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= vSurface.z; reflectedLight.indirectSpecular *= vSurface.z * (1.0 + 1.6 * shine); reflectedLight.directSpecular *= 1.0 + 1.6 * shine;`)
    }
    return material
  }
  const trim = dressed('trim', true), works = dressed('works', false)

  const rubber = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 })
  rubber.customProgramCacheKey = () => 'car rubber'
  rubber.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    swap(shader, 'vertexShader', 'common', '#include <common>\nvarying vec2 vTread;')
    swap(shader, 'vertexShader', 'begin_vertex', '#include <begin_vertex>\nvTread = uv;')
    swap(shader, 'fragmentShader', 'common', `#include <common>
      varying vec2 vTread; uniform sampler2D uGrain; float scuff, streak, rubbed, pit;${relief}`)
    swap(shader, 'fragmentShader', 'color_fragment', /* glsl */`
      // The tread is worn dull and picks up crumbs. The sidewall keeps its moulded sheen.
      float across = abs(vTread.x);
      rubbed = 1.0 - smoothstep(0.074, 0.094, across);
      streak = texture2D(uGrain, vec2(vTread.y * 3.0, vTread.x * 14.0)).g;
      scuff = texture2D(uGrain, vec2(vTread.y * 11.0, vTread.x * 9.0)).r;
      vec3 tread = mix(vec3(0.011, 0.0108, 0.0105), vec3(0.036, 0.0345, 0.0325), smoothstep(0.25, 0.75, streak * 0.75 + scuff * 0.3));
      tread *= 1.0 - 0.5 * smoothstep(0.6, 0.8, scuff);
      vec3 wall = vec3(0.0105) * (0.85 + 0.35 * streak);
      // Two rows of small round holes show how much of the tread is left. Fourteen in one turn, the rows half a step apart.
      vec2 bore = vec2((fract(vTread.y * 14.0 + step(0.0, vTread.x) * 0.5) - 0.5) * 0.1026, across - 0.043);
      float rimmed = fwidth(length(bore)) * 0.7 + 0.0002;
      pit = 1.0 - smoothstep(0.0021 - rimmed, 0.0021 + rimmed, length(bore));
      diffuseColor.rgb = mix(wall, tread * (1.0 - 0.85 * pit), rubbed);
      // A thin plain ring on the outer side and nothing else.
      float fine = fwidth(vTread.x) * 0.7 + 0.0002;
      float ring = 1.0 - smoothstep(0.0012 - fine, 0.0012 + fine, abs(vTread.x - ${RING.toFixed(4)}));
      // The ring is broken in three places, so that a turning wheel shows it.
      ring *= smoothstep(0.035, 0.037, abs(fract(vTread.y * 3.0) - 0.5));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.46, 0.44) * (0.75 + 0.4 * streak), ring * 0.92);`)
    swap(shader, 'fragmentShader', 'roughnessmap_fragment', 'float roughnessFactor = mix(0.52 + 0.2 * scuff, 0.8 + 0.18 * scuff, rubbed);')
    swap(shader, 'fragmentShader', 'normal_fragment_maps', /* glsl */`#include <normal_fragment_maps>
      {
        // A band of fine moulded ridges below the shoulder, two steps further down, and torn grain across the tread. All fade before they shimmer.
        float fade = 1.0 - smoothstep(0.0004, 0.0016, max(length(dFdx(vTread * vec2(1.0, 1.4))), length(dFdy(vTread * vec2(1.0, 1.4)))));
        float wallShape = sin(across * 2400.0) * 0.0001 * smoothstep(0.1, 0.102, across) * (1.0 - smoothstep(0.119, 0.121, across))
          + 0.0006 * smoothstep(0.1535, 0.1555, across) - 0.0005 * smoothstep(0.1755, 0.177, across);
        normal = bumped(normal, mix(wallShape, scuff * 0.0009, rubbed) * fade);
      }`)
  }
  return { skin, trim, works, rubber, dispose() { for (const item of [skin, trim, works, rubber]) item.dispose(); leavePictures() } }
}
