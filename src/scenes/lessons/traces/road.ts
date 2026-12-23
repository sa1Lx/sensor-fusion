// The apron under the wheel. It is the shared concrete floor with four things
// added: paint, rubber, joints that can blur, and the streaks of a surface that
// passes the camera while the shutter is open. Lamps and shadows travel with the
// car, so only the road itself is streaked and the shadows on it stay crisp.
//
// Also here: reflections that follow the lamps, for every material of the scene.

import * as THREE from 'three'
import { createAir } from '../../rig/air.ts'
import { createFloor } from '../../rig/floor.ts'
import { BLUE, CONCRETE, YELLOW, seeded, type Quality } from '../../rig/palette.ts'
import { rubberByRoad, TRAVEL, type Pause } from './run.ts'

type Shader = THREE.WebGLProgramParametersWithUniforms

/** Where the run starts on the apron. The road runs along x. */
export const START = -TRAVEL / 2

export interface Reflections {
  texture: THREE.Texture
  /** Brightness of the blue and the yellow lamp in everything shiny. */
  level(blue: number, yellow: number): void
  /** Makes a standard material use them. Call it from onBeforeCompile. `share` turns them down. */
  apply(shader: Shader, share?: number): void
  dispose(): void
}

/**
 * The hall of rig/air.ts, taken apart by lamp. When one lamp fails, its panel
 * has to disappear from the metal as well, and the white strips overhead take
 * the colour of whatever light is left.
 */
export async function createReflections(renderer: THREE.WebGLRenderer, pause: Pause): Promise<Reflections> {
  const blue = createAir(renderer, { blue: 1, yellow: 0, top: 0 })
  await pause()
  const yellow = createAir(renderer, { blue: 0, yellow: 1, top: 0 })
  await pause()
  const top = createAir(renderer, { blue: 0, yellow: 0, top: 1 })
  const levels = { value: new THREE.Vector2(1, 1) }
  const vec = (c: THREE.Color) => `vec3(${[c.r, c.g, c.b].map(n => n.toFixed(4)).join(', ')})`
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(/textureLod\(\s*envMap\s*,/g, 'hall(')
  return {
    texture: blue.texture,
    level(b, y) { levels.value.set(b, y) },
    apply(shader, share = 1) {
      Object.assign(shader.uniforms, { uHallYellow: { value: yellow.texture }, uHallTop: { value: top.texture }, uHall: levels })
      shader.fragmentShader = shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>', /* glsl */`
        #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_PMREM)
          uniform samplerCube uHallYellow, uHallTop;
          uniform vec2 uHall;
          vec4 hall(vec3 way, float lod) {
            vec3 strip = ${vec(BLUE)} * uHall.x + ${vec(YELLOW)} * uHall.y;
            return vec4((textureLod(envMap, way, lod).rgb * uHall.x + textureLod(uHallYellow, way, lod).rgb * uHall.y + textureLod(uHallTop, way, lod).rgb * strip) * ${share.toFixed(3)}, 1.0);
          }
        #endif
        ${chunk}`)
    },
    dispose() { blue.dispose(); yellow.dispose(); top.dispose() }
  }
}

/** Fine and coarse noise for wear, in two channels. Repeats every tile. */
async function wearTile(pause: Pause) {
  const size = 256, random = seeded(23), pixels = new Uint8Array(size * size * 4)
  const layer = (cells: number, octaves: number) => {
    const out = new Float32Array(size * size)
    let amplitude = 1, total = 0
    for (let o = 0; o < octaves; o++, cells *= 2, amplitude *= 0.6) {
      const grid = Float32Array.from({ length: cells * cells }, random)
      total += amplitude
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = x / size * cells, w = y / size * cells, iu = Math.floor(u), iw = Math.floor(w)
        let fu = u - iu, fw = w - iw
        fu = fu * fu * (3 - 2 * fu); fw = fw * fw * (3 - 2 * fw)
        const at = (a: number, b: number) => grid[((iw + b) % cells) * cells + (iu + a) % cells]
        out[y * size + x] += amplitude * ((at(0, 0) * (1 - fu) + at(1, 0) * fu) * (1 - fw) + (at(0, 1) * (1 - fu) + at(1, 1) * fu) * fw)
      }
    }
    return out.map(value => value / total)
  }
  const fine = layer(48, 3)
  await pause()
  const coarse = layer(6, 4)
  await pause()
  for (let i = 0; i < size * size; i++) { pixels[i * 4] = fine[i] * 255; pixels[i * 4 + 1] = coarse[i] * 255; pixels[i * 4 + 3] = 255 }
  const map = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

export interface RoadOptions {
  quality: Quality
  pause: Pause
  reflections: Reflections
  /** Stretch of road, as distances from the start of the run, that carries painted bars. */
  bars: [from: number, to: number]
}
export interface Road {
  mesh: THREE.Mesh
  /** Position of the contact patch and how far the road moves while the shutter is open, in metres. */
  pass(contact: number, shutter: number): void
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

export async function createRoad({ quality, pause, reflections, bars }: RoadOptions): Promise<Road> {
  // Older, paler concrete than elsewhere on the site, so that rubber stands out black on it.
  const floor = createFloor({ size: 64, quality, joints: 0, wet: 1, colour: CONCRETE.clone().multiplyScalar(2.3) })
  const material = floor.mesh.material
  await pause()
  const wear = await wearTile(pause)

  const CELLS = 1024
  const strengths = rubberByRoad(CELLS), pixels = new Uint8Array(CELLS * 4)
  for (let i = 0; i < CELLS; i++) { pixels[i * 4] = strengths[i] * 255; pixels[i * 4 + 3] = 255 }
  const rubber = new THREE.DataTexture(pixels, CELLS, 1, THREE.RGBAFormat)
  rubber.magFilter = rubber.minFilter = THREE.LinearFilter
  rubber.needsUpdate = true

  const uniforms = {
    uWear: { value: wear }, uRubber: { value: rubber },
    /** Contact patch, movement during the exposure, start and length of the run. */
    uPass: { value: new THREE.Vector4(START, 0, START, TRAVEL) },
    uBars: { value: new THREE.Vector2(START + bars[0], START + bars[1]) }
  }
  const base = material.onBeforeCompile, key = material.customProgramCacheKey
  material.customProgramCacheKey = () => `${key.call(material)}-road`
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    // The road has a mirror of its own. With the full hall in it, it would shine out to the horizon.
    reflections.apply(shader, 0.12)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = (modelMatrix * vec4(position, 1.0)).xy;')
    shader.fragmentShader = shader.fragmentShader
      // Every look at the concrete becomes a short streak along the road.
      .replace(/texture2D\(\s*uTile\s*,/g, 'streak(uTile,')
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec2 vRoad;
        uniform sampler2D uWear, uRubber;
        uniform vec4 uPass;
        uniform vec2 uBars;
        vec2 roadSlide;
        float roadCoat, roadRubber;
        vec4 streak(sampler2D map, vec2 uv) {
          // Two looks, each stretched along the road, leave the smearing to the texture filter.
          vec2 across = dFdx(uv), up = dFdy(uv), slide = (across * roadSlide.x + up * roadSlide.y) * 0.5;
          across += dot(across, slide) < 0.0 ? -slide : slide;
          return 0.5 * (textureGrad(map, uv - slide * 0.5, across, up) + textureGrad(map, uv + slide * 0.5, across, up));
        }
        // Share of the exposure for which a bar that repeats along the road lies under this point.
        float under(float x, float gap, float width, float reach) {
          vec2 at = (x + vec2(-0.5, 0.5) * reach) / gap;
          vec2 done = floor(at) * width + min(fract(at) * gap, vec2(width));
          return (done.y - done.x) / reach;
        }
        float within(float x, float from, float to, float reach) {
          return clamp((min(x + reach * 0.5, to) - max(x - reach * 0.5, from)) / reach, 0.0, 1.0);
        }
        float strip(float y, float middle, float width, float soft) { return 1.0 - smoothstep(width * 0.5 - soft, width * 0.5 + soft, abs(y - middle)); }`)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        {
          // Movement of the road during the exposure, in pixels.
          vec2 ax = dFdx(vRoad), ay = dFdy(vRoad);
          float area = ax.x * ay.y - ay.x * ax.y;
          roadSlide = abs(area) < 1e-12 ? vec2(0.0) : vec2(ay.y, -ax.y) * uPass.y / area;
        }`)
      .replace('#include <alphamap_fragment>', /* glsl */`#include <alphamap_fragment>
        {
          float x = vRoad.x, y = vRoad.y;
          vec2 size = fwidth(vRoad);
          float fine = streak(uWear, vRoad * 2.3).r, rough = streak(uWear, vRoad * 0.31 + 0.4).g;
          float reach = max(uPass.y, size.x * 1.2), soft = max(size.y * 0.7, 0.0012);
          float ragged = (fine - 0.5) * 0.012;

          // Rows of long slabs, each shifted against the next.
          float row = floor((y + 0.95) / 2.6), slab = 4.4;
          float shift = fract(sin(row * 12.9898) * 43758.5453) * slab;
          float seam = max(under(x + shift + ragged, slab, 0.014, reach), strip(fract((y + 0.95) / 2.6 + 0.5) * 2.6, 1.3, 0.016, soft));
          diffuseColor.rgb *= 1.0 - 0.75 * seam;

          // Paint: broken line in front of the wheel, a long line behind it, bars where the car brakes.
          float line = strip(y, -0.47, 0.085, soft) * under(x, 1.05, 0.55, reach);
          line = max(line, strip(y + ragged, 0.4, 0.1, soft));
          float bar = under(x - uBars.x + ragged, 0.5, 0.14, reach) * within(x, uBars.x, uBars.y, reach) * strip(y, 0.0, 0.62, soft);
          roadCoat = max(line, bar) * smoothstep(0.2, 0.46, fine * 0.55 + rough * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.66, 0.63) * (0.8 + 0.32 * fine), roadCoat * 0.95);

          // Rubber: heavier under the shoulders of the tyre, in fine lines, and caught by the grain.
          float laid = texture2D(uRubber, vec2((x - uPass.z) / uPass.w, 0.5)).r * clamp((uPass.x - x) / max(reach, 0.02) + 0.5, 0.0, 1.0);
          float half_ = 0.083, edge = abs(y + (rough - 0.5) * 0.006);
          float across = (1.0 - smoothstep(half_ - 0.004, half_ + 0.003, edge)) * (0.84 + 0.3 * smoothstep(0.04, 0.074, edge));
          float lines = 0.72 + 0.5 * texture2D(uWear, vec2(0.13, y * 3.1)).r - 0.3 * texture2D(uWear, vec2(0.61, y * 11.0)).r;
          roadRubber = clamp(laid * across * lines * (1.25 - 0.5 * smoothstep(0.42, 0.72, fine)), 0.0, 0.97);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0085, 0.0085, 0.009), roadRubber);

          // The narrow gap around the contact patch. Next to no light gets into it.
          vec2 gap = max(abs(vec2(x - uPass.x, y)) - vec2(0.05, 0.072), 0.0) / vec2(0.1, 0.05);
          diffuseColor.rgb *= 1.0 - 0.94 * pow(1.0 - min(length(gap), 1.0), 1.4);
        }`)
      .replace('#include <metalnessmap_fragment>', /* glsl */`#include <metalnessmap_fragment>
        roughnessFactor = mix(mix(roughnessFactor, 0.62, roadCoat * 0.7), 0.5, roadRubber * 0.8);`)
  }

  return {
    mesh: floor.mesh,
    pass(contact, shutter) { uniforms.uPass.value.x = contact; uniforms.uPass.value.y = shutter },
    reflect: floor.reflect,
    dispose() { floor.dispose(); wear.dispose(); rubber.dispose() }
  }
}
