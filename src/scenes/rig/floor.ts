// Concrete apron. Grain, stains, slab joints and paint are worked out per pixel
// from one small noise tile, so the surface holds up from a metre and from a crane.

import * as THREE from 'three'
import { CONCRETE, seeded, type Quality } from './palette.ts'

let tile: THREE.DataTexture | undefined
/** Tileable noise: broad stains, fine grain, pits and streaks in four channels. */
function noiseTile() {
  if (tile) return tile
  const size = 256, random = seeded(41)
  const near = new Uint16Array(size), next = new Uint16Array(size), share = new Float64Array(size)
  const layer = (cells: number, octaves: number, gain = 0.5) => {
    const out = new Float32Array(size * size)
    let amplitude = 1, total = 0
    for (let o = 0; o < octaves; o++, cells *= 2, amplitude *= gain) {
      const grid = new Float32Array(cells * cells)
      for (let i = 0; i < grid.length; i++) grid[i] = random()
      total += amplitude
      // Rows and columns fall between the same cells, so the weights are worked out once and not for each pixel.
      for (let i = 0; i < size; i++) {
        const place = i / size * cells, f = place - Math.floor(place)
        near[i] = place; next[i] = (near[i] + 1) % cells; share[i] = f * f * (3 - 2 * f)
      }
      for (let y = 0, i = 0; y < size; y++) {
        const a = near[y] * cells, b = next[y] * cells, fv = share[y]
        for (let x = 0; x < size; x++, i++) {
          const l = near[x], r = next[x], fu = share[x]
          out[i] += amplitude * ((grid[a + l] * (1 - fu) + grid[a + r] * fu) * (1 - fv) + (grid[b + l] * (1 - fu) + grid[b + r] * fu) * fv)
        }
      }
    }
    return out.map(value => value / total)
  }
  const broad = layer(4, 5), fine = layer(64, 3, 0.7), pits = layer(48, 2), streak = layer(8, 4, 0.6)
  const pixels = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    pixels[i * 4] = broad[i] * 255
    pixels[i * 4 + 1] = fine[i] * 255
    pixels[i * 4 + 2] = Math.max(0, pits[i] - 0.66) * 3 * 255
    pixels[i * 4 + 3] = streak[i] * 255
  }
  tile = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.anisotropy = 8
  tile.needsUpdate = true
  return tile
}

export interface FloorOptions {
  /** Side of the square in metres. */
  size: number
  quality: Quality
  colour?: THREE.Color
  /** Width of the rows of slabs in metres. 0 leaves the joints out. */
  joints?: number
  /** Painted marks: a texture whose alpha is the paint, over the rectangle [x0, y0, x1, y1] in metres. */
  paint?: { map: THREE.Texture; area: [number, number, number, number] }
  /** 0 dry, 1 wet. Wet concrete is darker and reflects. Needs a mirror pass on high quality. */
  wet?: number
  /** Trowelled smooth, so that each lamp leaves a sheen on it, and with half the puddles. */
  smooth?: boolean
}
export interface Floor {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  /**
   * Draws the reflection. Call it from the set's `before` hook. Does nothing when dry or on low quality.
   * It draws the shadow maps as well, and the picture then uses them again. A set that hides something with a
   * shadow from the mirror has to set `renderer.shadowMap.autoUpdate = true` afterwards.
   */
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

export function createFloor(options: FloorOptions): Floor {
  const { size, quality, colour = CONCRETE, joints = 5, paint, wet = 0, smooth = false } = options
  const mirrored = wet > 0 && quality === 'high'
  const material = new THREE.MeshStandardMaterial({ color: colour.clone(), roughness: 0.86, metalness: 0 })
  const target = mirrored ? new THREE.WebGLRenderTarget(960, 600, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 0 }) : null
  const matrix = new THREE.Matrix4()
  const uniforms: Record<string, THREE.IUniform> = {
    uTile: { value: noiseTile() }, uJoints: { value: joints }, uWet: { value: wet },
    uPaint: { value: paint?.map ?? null }, uArea: { value: new THREE.Vector4(...(paint?.area ?? [0, 0, 1, 1])) },
    uMirror: { value: target?.texture ?? null }, uMirrorMatrix: { value: matrix }
  }
  material.defines = { ...(paint ? { FLOOR_PAINT: 1 } : {}), ...(mirrored ? { FLOOR_MIRROR: 1 } : {}) }
  material.customProgramCacheKey = () => `floor${paint ? 'p' : ''}${mirrored ? 'm' : ''}${smooth ? 's' : ''}`
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloor;\nuniform mat4 uMirrorMatrix;\nvarying vec4 vMirror;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = (modelMatrix * vec4(position, 1.0)).xyz;\nvMirror = uMirrorMatrix * vec4(vFloor, 1.0);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vFloor; varying vec4 vMirror;
        uniform sampler2D uTile, uPaint, uMirror; uniform float uJoints, uWet; uniform vec4 uArea;
        float floorHeight, floorPuddle, floorPaint;
        // Sand, trowel marks and slow waves. The sand fades by itself with distance.
        float grain(vec2 p) { return texture2D(uTile, p * 2.7).g * 0.5 + texture2D(uTile, p * 0.71 + 0.37).g * 0.28 + texture2D(uTile, vec2(p.x * 0.11, p.y * 0.23)).a * 0.22; }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec2 fp = vFloor.xy;
        vec4 broad = texture2D(uTile, fp * 0.021), mid = texture2D(uTile, fp * 0.083 + 0.31);
        float g = grain(fp);
        float stain = broad.r * 0.65 + mid.r * 0.35;
        diffuseColor.rgb *= 0.62 + 0.62 * stain + (g - 0.5) * 0.34;
        diffuseColor.rgb *= 1.0 - 0.42 * mid.b - 0.25 * smoothstep(0.58, 0.8, broad.a);
        floorHeight = g - mid.b * 1.5;
        if (uJoints > 0.0) {
          // Rows of long slabs, each row shifted by its own amount, as they are poured.
          float row = floor(fp.y / uJoints), slab = uJoints * 1.7;
          float along = fp.x / slab + fract(sin(row * 12.9898) * 43758.5453);
          vec2 cell = vec2(0.5 - abs(fract(along) - 0.5), 0.5 - abs(fract(fp.y / uJoints) - 0.5)) * vec2(slab, uJoints);
          diffuseColor.rgb *= 0.93 + 0.14 * fract(sin(dot(vec2(row, floor(along)), vec2(41.3, 289.1))) * 15731.743);
          float line = min(cell.x, cell.y) + (g - 0.5) * 0.02;
          float w = max(fwidth(min(cell.x, cell.y)), 0.004);
          float seam = 1.0 - smoothstep(0.012, 0.012 + w * 1.4, line);
          diffuseColor.rgb *= 1.0 - 0.72 * seam;
          diffuseColor.rgb *= 0.93 + 0.07 * smoothstep(0.0, 0.35, line);
          floorHeight -= seam * 0.8;
        }
        #ifdef FLOOR_PAINT
          vec2 pu = (fp - uArea.xy) / (uArea.zw - uArea.xy);
          vec4 coat = texture2D(uPaint, pu);
          float inside = step(0.0, pu.x) * step(pu.x, 1.0) * step(0.0, pu.y) * step(pu.y, 1.0);
          floorPaint = coat.a * inside * smoothstep(0.16, 0.44, g * 0.55 + stain * 0.5 + 0.02);
          diffuseColor.rgb = mix(diffuseColor.rgb, coat.rgb * (0.82 + 0.3 * (g - 0.3)), floorPaint * 0.94);
        #endif
        floorPuddle = ${smooth ? '0.5 * ' : ''}uWet * smoothstep(0.46, 0.62, broad.r * 0.7 + mid.a * 0.3 + (g - 0.5) * 0.05);
        diffuseColor.rgb *= 1.0 - 0.5 * floorPuddle - 0.14 * uWet;`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
        roughnessFactor = clamp(${smooth ? '0.52' : '0.8'} + (g - 0.5) * 0.4 - 0.2 * floorPaint, ${smooth ? '0.2' : '0.4'}, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.16, floorPuddle);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          float fade = 1.0 - smoothstep(6.0, 34.0, length(vViewPosition));
          vec2 e = vec2(0.004, 0.0);
          vec2 slope = vec2(grain(fp + e.xy) - g, grain(fp + e.yx) - g) * 1.5 * fade * (1.0 - floorPuddle * 0.94);
          normal = normalize(normal - (viewMatrix * vec4(slope, 0.0, 0.0)).xyz);
        }`)
      .replace('#include <opaque_fragment>', /* glsl */`
        #ifdef FLOOR_MIRROR
          vec2 muv = vMirror.xy / vMirror.w;
          vec3 toEye = normalize(vViewPosition);
          float facing = clamp(dot(toEye, normal), 0.0, 1.0);
          float fresnel = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
          muv += (vec2(grain(fp * 0.6), grain(fp * 0.6 + 4.7)) - 0.5) * 0.012 * (1.0 - floorPuddle);
          vec3 seen = textureLod(uMirror, muv, mix(4.6, 0.6, floorPuddle)).rgb;
          outgoingLight += seen * mix(fresnel * 0.35 * uWet, min(1.0, fresnel * 2.6 + 0.05), floorPuddle);
        #endif
        #include <opaque_fragment>`)
  }
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(new THREE.PlaneGeometry(size, size), material)
  mesh.receiveShadow = true

  // Planar mirror about z = 0, drawn at a fixed small size and blurred by its mip levels.
  const mirror = new THREE.PerspectiveCamera()
  const flip = new THREE.Matrix4().makeScale(1, 1, -1)
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4()
  const up = new THREE.Vector3(0, 0, 1), origin = new THREE.Vector3()
  return {
    mesh,
    reflect(renderer, scene, camera) {
      if (!target || camera.position.z <= 0.01) return
      camera.updateMatrixWorld()
      mirror.projectionMatrix.copy(camera.projectionMatrix)
      mirror.matrixAutoUpdate = false
      // Reflect the camera, then turn its picture upside down so that triangle winding stays the same.
      // A view that is shifted upwards has to be shifted downwards for it, to show the same ground.
      mirror.projectionMatrix.elements[9] *= -1
      mirror.matrixWorld.copy(flip).multiply(camera.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1))
      mirror.matrix.copy(mirror.matrixWorld)
      mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert()
      // Clip everything below the ground with an oblique near plane.
      plane.setFromNormalAndCoplanarPoint(up, origin).applyMatrix4(mirror.matrixWorldInverse)
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
      const p = mirror.projectionMatrix.elements
      q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
      clip.multiplyScalar(2 / clip.dot(q))
      p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w
      matrix.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse)
      const wasTarget = renderer.getRenderTarget()
      mesh.visible = false
      renderer.setRenderTarget(target)
      renderer.clear()
      mirror.matrixWorldAutoUpdate = false
      renderer.render(scene, mirror)
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(wasTarget)
      mesh.visible = true
    },
    dispose() { mesh.geometry.dispose(); material.dispose(); target?.dispose() }
  }
}

/** Paint for a floor, drawn on a canvas. `draw` works in metres with y up. */
export function paintLayer(area: [number, number, number, number], pixelsPerMetre: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round((area[2] - area[0]) * pixelsPerMetre)
  canvas.height = Math.round((area[3] - area[1]) * pixelsPerMetre)
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(pixelsPerMetre, 0, 0, -pixelsPerMetre, -area[0] * pixelsPerMetre, area[3] * pixelsPerMetre)
  ctx.fillStyle = ctx.strokeStyle = '#ecece6'
  draw(ctx)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return { map, area }
}
