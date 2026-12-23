// The drift act: a followspot that loses its actor. The car stands still on a
// long strip of concrete. The blue light marks where the IMU alone believes the
// car is, and slides away as the error grows. Every distance is true to scale.
// The runway at the top of this file is shared with the cloud set.

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { positionError } from '../../sim/drift.ts'
import { buildCarModel } from '../car/model.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps } from '../rig/lamps.ts'
import { glyphShapes, wordWidth } from '../rig/letters.ts'
import { BLUE, clamp, lerp, ramp, type Quality } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'

/** Half the distance between the two rows of edge lights, and the gap between lights in a row, in metres. */
export const EDGE = { half: 7.4, step: 15 } as const

/** Extra shading for the ground: GLSL functions, their uniforms and a name for the shader cache. */
export interface Extra { body: string; uniforms: Record<string, THREE.IUniform>; key: string }

export interface RunwayOptions {
  quality: Quality
  /** The strip runs from -reach to reach along x. */
  reach: number
  /** Half width of the ground that is drawn. */
  breadth: number
  /** 0 dry, 1 wet. */
  wet: number
  /** How bright the ground beyond the edge lights is, next to the concrete of the strip. */
  shoulder?: number
  /** Paints the box on the starting grid in which the car stands. */
  box?: boolean
  /** Defines `vec3 more(vec2 p)`: light on the ground, in the units of a lamp at level 1. It may call marks(p). */
  light?: Extra
  /** Defines `float marks(vec2 p)`: coverage of extra paint. */
  paint?: Extra
}

export interface Runway {
  group: THREE.Group
  /** Light of the night sky on the ground. Paint shows in it and concrete almost does not. */
  night: THREE.IUniform<number>
  /** Brightness of the edge lights. */
  edge: THREE.IUniform<number>
  /** The paint keeps a faint glow where the light has passed: from, to in metres along x. */
  swept: THREE.IUniform<THREE.Vector2>
  /** Call once per frame when the camera is in place, with the height of the picture in pixels. */
  follow(camera: THREE.PerspectiveCamera, pixels: number): void
  reflect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

/** A flat rectangle on the ground. */
function patch(x0: number, y0: number, x1: number, y1: number, cells = 1) {
  return new THREE.PlaneGeometry(x1 - x0, y1 - y0, cells, 1).translate((x0 + x1) / 2, (y0 + y1) / 2, 0)
}

/** A number painted on the ground and stretched like a road marking. It starts at x and is read looking along +x. */
function number(text: string, x: number, width: number, length: number) {
  const natural = wordWidth(text, 0.8), parts: THREE.BufferGeometry[] = []
  let pen = 0
  for (const char of text) {
    const geometry = new THREE.ShapeGeometry(glyphShapes(char), 12), at = geometry.getAttribute('position')
    for (let i = 0; i < at.count; i++) at.setXYZ(i, x + at.getY(i) / 800 * length, (0.5 - (at.getX(i) / 1000 + pen) / natural) * width, 0)
    parts.push(geometry)
    pen += wordWidth(char, 0.8)
  }
  const whole = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return whole
}

/** Builds the strip in short steps, with a `pause` between them. */
export async function createRunway(options: RunwayOptions, pause: SetContext['pause']): Promise<Runway> {
  const { quality, reach, breadth, wet, shoulder = 0.4, box = false, light, paint } = options
  const group = new THREE.Group()
  const uniforms = { uNight: { value: 0.012 }, uEdge: { value: 1 }, uLift: { value: 0.01 }, uLook: { value: 1 }, uSwept: { value: new THREE.Vector2() } }

  // Ground and paint are one mesh with one shader, so paint wears, gets wet and takes light like the concrete
  // under it. aPaint is 0 for concrete, 1 for paint, 2 and 3 for numbers that are read along +x and along -x.
  // Only the numbers that face the camera are shown.
  const parts: THREE.BufferGeometry[] = []
  const lay = (geometry: THREE.BufferGeometry, kind: number) => {
    geometry.setAttribute('aPaint', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(kind), 1))
    parts.push(geometry)
  }
  lay(patch(-reach, -breadth, reach, breadth, 48), 0)
  for (const s of [1, -1]) lay(patch(-reach, s * 6.35 - 0.12, reach, s * 6.35 + 0.12, 48), 1)
  if (box) for (const [x0, y0, x1, y1] of [[1.62, -1.02, 1.72, 1.02], [-1.3, 0.92, 1.62, 1.02], [-1.3, -1.02, 1.62, -0.92]]) lay(patch(x0, y0, x1, y1), 1)
  for (let m = 50; m <= reach; m += m < 500 ? 50 : 100) for (const at of [m, -m]) {
    if (m % 100 === 0) lay(patch(at - 0.45, -5.7, at + 0.45, 5.7), 1)
    else for (const s of [1, -1]) lay(patch(at - 0.45, s > 0 ? 3.7 : -5.7, at + 0.45, s > 0 ? 5.7 : -3.7), 1)
  }
  for (const m of [100, 200, 300, 400, 500, 1000, 1500, 2000]) {
    if (m > reach) continue
    await pause()
    for (const at of [m, -m]) {
      const text = String(at), width = Math.min(8.8, 2.75 * String(m).length) + (at < 0 ? 1.6 : 0)
      lay(number(text, at + 3, width, 33), 2)
      lay(number(text, 3 - at, width, 33).rotateZ(Math.PI), 3)
    }
  }
  await pause()
  const floor = createFloor({ size: 1, quality, joints: 5, wet })
  await pause()
  floor.mesh.geometry.dispose()
  floor.mesh.geometry = mergeGeometries(parts)
  floor.mesh.frustumCulled = false
  for (const part of parts) part.dispose()
  group.add(floor.mesh)

  const material = floor.mesh.material, compile = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => [key, 'runway', shoulder, light?.key, paint?.key].join(' ')
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    Object.assign(shader.uniforms, uniforms, light?.uniforms, paint?.uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aPaint;\nuniform float uLift, uLook;\nvarying float vPaint;\nvoid main() {')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaint = aPaint < 1.5 ? aPaint : aPaint < 2.5 ? uLook : 1.0 - uLook;
        transformed.z += step(0.5, aPaint) * uLift;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', /* glsl */`
        varying float vPaint;
        uniform float uNight, uEdge; uniform vec2 uSwept;
        // The nearest lamp of each row lights a small pool. Far away the pools merge into an even band.
        vec3 rows(vec2 p) {
          float x = (fract(p.x / ${EDGE.step.toFixed(1)} + 0.5) - 0.5) * ${EDGE.step.toFixed(1)}, far = smoothstep(1.0, 7.0, fwidth(p.x));
          float a = p.y - ${EDGE.half.toFixed(2)}, b = p.y + ${EDGE.half.toFixed(2)};
          float l = mix(pow(1.0 / (1.0 + (x * x + a * a) * 1.7), 1.5), 0.06 / (1.0 + a * a), far);
          float r = mix(pow(1.0 / (1.0 + (x * x + b * b) * 1.7), 1.5), 0.06 / (1.0 + b * b), far);
          return (vec3(0.05, 0.24, 1.0) * l + vec3(1.0, 0.72, 0.06) * r) * step(${(EDGE.step / 2).toFixed(1)}, abs(p.x));
        }
        ${paint?.body ?? 'float marks(vec2 p) { return 0.0; }'}
        ${light?.body ?? 'vec3 more(vec2 p) { return vec3(0.0); }'}
        void main() {`)
      // From a crane the joints of the slabs would draw a fine grid. They fade with distance.
      .replace('1.0 - 0.72 * seam', '1.0 - 0.72 * seam * (1.0 - smoothstep(0.1, 0.32, w))')
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        // Old asphalt lies beyond the edge lights.
        diffuseColor.rgb *= mix(1.0, ${shoulder.toFixed(2)}, smoothstep(8.2, 8.5, abs(fp.y) + (g - 0.5) * 0.3));
        float coat = max(vPaint, marks(fp)) * smoothstep(0.33, 0.52, g * 0.5 + stain * 0.5) * 0.95;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.8, 0.77) * (0.82 + 0.3 * (g - 0.3)), coat);
        #include <roughnessmap_fragment>`)
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        float after = coat * smoothstep(uSwept.x - 1.0, uSwept.x + 1.0, vFloor.x) * (1.0 - smoothstep(uSwept.y - 1.0, uSwept.y + 1.0, vFloor.x));
        reflectedLight.directDiffuse += diffuseColor.rgb * (rows(vFloor.xy) * uEdge + vec3(uNight) + vec3(0.03, 0.036, 0.05) * after + more(vFloor.xy));`)
  }

  // Edge lights, blue on the left and yellow on the right for a car that drives along +x. There is none beside the car.
  // Every lamp is a dot, and the ones near the camera have a real fitting.
  const count = Math.floor(reach / EDGE.step), positions: number[] = [], colours: number[] = []
  for (let i = -count; i <= count; i++) for (const s of [1, -1]) {
    if (!i) continue
    positions.push(i * EDGE.step, s * EDGE.half, 0.2)
    colours.push(...(s > 0 ? [0.1, 0.34, 1] : [1, 0.66, 0.05]))
  }
  const scale = { value: 1 }
  const dots = createDots(positions, colours, scale, uniforms.uEdge)
  group.add(dots)

  const housing = mergeGeometries([
    new THREE.CylinderGeometry(0.13, 0.15, 0.04, 16).rotateX(Math.PI / 2).translate(0, 0, 0.02),
    new THREE.CylinderGeometry(0.035, 0.045, 0.1, 10).rotateX(Math.PI / 2).translate(0, 0, 0.09),
    new THREE.CylinderGeometry(0.085, 0.085, 0.03, 16).rotateX(Math.PI / 2).translate(0, 0, 0.14)
  ])
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.6 })
  const near = 24, fittings = new THREE.InstancedMesh(housing, steel, near * 2), place = new THREE.Matrix4()
  fittings.frustumCulled = false
  group.add(fittings)

  const ahead = new THREE.Vector3()
  let block = NaN
  return {
    group, night: uniforms.uNight, edge: uniforms.uEdge, swept: uniforms.uSwept,
    follow(camera, pixels) {
      scale.value = pixels / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
      uniforms.uLift.value = Math.max(0.004, camera.position.z * 0.0015)
      uniforms.uLook.value = ramp(camera.getWorldDirection(ahead).x, -0.15, 0.15)
      const middle = Math.round(camera.position.x / EDGE.step)
      if (middle === block) return
      block = middle
      for (let i = 0; i < near * 2; i++) {
        const k = middle + (i >> 1) - near / 2
        fittings.setMatrixAt(i, place.makeScale(k ? 1 : 0, k ? 1 : 0, k ? 1 : 0).setPosition(k * EDGE.step, i % 2 ? -EDGE.half : EDGE.half, 0))
      }
      fittings.instanceMatrix.needsUpdate = true
    },
    reflect(renderer, scene, camera) {
      floor.reflect(renderer, scene, camera)
    },
    dispose() {
      floor.dispose(); dots.geometry.dispose(); dots.material.dispose()
      housing.dispose(); steel.dispose(); fittings.dispose()
    }
  }
}

/** Small lamps seen from any distance. They never shrink below a few pixels, so a row runs to the vanishing point. */
export function createDots(positions: number[], colours: number[], scale: THREE.IUniform<number>, level: THREE.IUniform<number>) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  const material = new THREE.ShaderMaterial({
    uniforms: { uScale: scale, uLevel: level },
    vertexShader: /* glsl */`
      attribute vec3 color; uniform float uScale; varying vec3 vColour;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        float size = 0.9 * uScale / -view.z;
        gl_PointSize = clamp(size, 2.6, 90.0);
        vColour = color * min(1.0, 0.25 + size / 9.0) * exp(view.z / 900.0);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */`
      uniform float uLevel; varying vec3 vColour;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0, halo = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vColour * uLevel * (halo * halo * halo * 0.9 + smoothstep(0.3, 0.16, d) * 3.0), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  })
  const dots = new THREE.Points(geometry, material)
  dots.frustumCulled = false
  return dots
}

/** The beam of a followspot in damp air. It is followed through the cone, so it works from any side and in the wet floor. */
function createShaft() {
  const uniforms = {
    uLamp: { value: new THREE.Vector3() }, uAxis: { value: new THREE.Vector3() }, uReach: { value: 1 }, uSlope: { value: 0.1 },
    uColour: { value: new THREE.Color() }, uTime: { value: 0 }
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() { vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`,
    fragmentShader: /* glsl */`
      varying vec3 vWorld;
      uniform vec3 uLamp, uAxis, uColour; uniform float uReach, uSlope, uTime;
      float wisp(vec3 p) { return 0.5 + 0.5 * sin(p.x * 1.7 + sin(p.z * 1.1 + uTime * 0.13) * 1.6 + uTime * 0.11) * sin(p.y * 1.3 + p.z * 0.7 - uTime * 0.17); }
      float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        vec3 eye = cameraPosition, ray = normalize(vWorld - cameraPosition), from = eye - uLamp;
        // Where the line of sight enters and leaves the cone, in front of the eye and above the ground.
        float k = 1.0 + uSlope * uSlope, dv = dot(ray, uAxis), ov = dot(from, uAxis);
        float a = 1.0 - k * dv * dv, b = dot(from, ray) - k * dv * ov, c = dot(from, from) - k * ov * ov, root = b * b - a * c;
        if (root <= 0.0 || abs(a) < 1e-5) discard;
        root = sqrt(root);
        float t0 = max(0.0, min((-b - root) / a, (-b + root) / a)), t1 = max((-b - root) / a, (-b + root) / a), ground = -eye.z / ray.z;
        if (ground > 0.0) { if (eye.z > 0.0) t1 = min(t1, ground); else t0 = max(t0, ground); }
        if (t1 <= t0) discard;
        float sum = 0.0, jitter = hash(gl_FragCoord.xy), size = uReach * uSlope;
        for (int i = 0; i < 8; i++) {
          vec3 p = eye + ray * mix(t0, t1, (float(i) + jitter) / 8.0), q = p - uLamp;
          float along = dot(q, uAxis), wide = max(1e-3, along * uSlope), r = length(q - uAxis * along) / wide;
          // It fades out towards the lamp and is thickest in the mist just above the ground.
          sum += (1.0 - smoothstep(0.8, 1.0, r)) * smoothstep(0.02, 0.62, along / uReach) * (0.72 + 0.28 * wisp(p * 1.5 / size)) * (1.0 + 3.0 * exp(-p.z / (size * 0.16))) / wide;
        }
        gl_FragColor = vec4(uColour * sum / 8.0 * (t1 - t0), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  })
  const geometry = new THREE.CylinderGeometry(0.02, 1.16, 1.16, 40, 1, true).translate(0, -0.58, 0)
  const mesh = new THREE.Mesh(geometry, material), down = new THREE.Vector3(0, -1, 0)
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  return {
    mesh, uniforms,
    aim(lamp: THREE.Vector3, pool: THREE.Vector3, radius: number) {
      const axis = uniforms.uAxis.value.copy(pool).sub(lamp), length = axis.length()
      axis.divideScalar(length)
      uniforms.uLamp.value.copy(lamp)
      uniforms.uReach.value = length
      uniforms.uSlope.value = radius / length
      mesh.position.copy(lamp)
      mesh.quaternion.setFromUnitVectors(down, axis)
      mesh.scale.set(radius, length, radius)
    },
    dispose() { geometry.dispose(); material.dispose() }
  }
}

/** Radius of the lit disc inside the lamp's picture. */
const IRIS = 0.9
/** Cross-section of a followspot: a flat disc of light with a firm edge, a little brighter towards the rim. */
function iris() {
  const size = 512, canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1) / IRIS, i = (y * size + x) * 4
    const value = (1 - ramp(r, 0.93, 1.03)) * (0.8 + 0.2 * ramp(r, 0.35, 0.95)) + 0.05 * (1 - ramp(r, 0.95, 1.11))
    image.data.fill(Math.min(255, value * 255), i, i + 3)
    image.data[i + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  return texture
}

/**
 * What the black bodywork mirrors: white strip lights in a dark hall, as in car
 * photography, and the pool of blue light on the ground beside it. Both exist only as
 * reflections in the car's own materials, so nothing else in the dark is lit.
 */
function createSheen(root: THREE.Object3D, renderer: THREE.WebGLRenderer) {
  const hall = new THREE.Scene(), geometry = new THREE.PlaneGeometry(1, 1), paints: THREE.Material[] = []
  hall.background = new THREE.Color(0)
  // Two along the car draw its upper edges. One upright at each corner draws the outline of the wheels and the wings.
  for (const [w, h, x, y, z, power] of [
    [7, 0.3, 0, 2.6, 7, 14], [7, 0.3, 0, -2.6, 7, 14], [0.7, 3.4, 8, 5, 1.8, 14], [0.7, 3.4, 8, -5, 1.8, 14], [0.7, 3.4, -8, 5, 1.8, 4], [0.7, 3.4, -8, -5, 1.8, 4]
  ]) {
    const paint = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(power), side: THREE.DoubleSide })
    const panel = new THREE.Mesh(geometry, paint)
    paints.push(paint)
    panel.position.set(x, y, z)
    panel.lookAt(0, 0, 0)
    panel.scale.set(w, h, 1)
    hall.add(panel)
  }
  const generator = new THREE.PMREMGenerator(renderer), target = generator.fromScene(hall, 0, 0.1, 40)
  for (const item of [generator, geometry, ...paints]) item.dispose()

  // uPool holds the place of the pool along x, its radius and how bright the lit concrete is.
  const uniforms = { uPool: { value: new THREE.Vector3(0, 1, 0) }, uPoolLight: { value: BLUE } }
  const materials = new Set<THREE.MeshStandardMaterial>()
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    for (const material of [object.material].flat()) if (material instanceof THREE.MeshStandardMaterial) materials.add(material)
  })
  for (const material of materials) {
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey()
    material.envMap = target.texture
    // Shadows are drawn from the upper faces, or light would leak in where a tyre touches the ground.
    material.shadowSide = THREE.FrontSide
    material.customProgramCacheKey = () => `${key} pool`
    material.onBeforeCompile = (shader, context) => {
      compile.call(material, shader, context)
      Object.assign(shader.uniforms, uniforms)
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform vec3 uPool, uPoolLight;\nvoid main() {')
        .replace('#include <lights_fragment_maps>', /* glsl */`#include <lights_fragment_maps>
        {
          vec3 at = (vec4(geometryPosition, 0.0) * viewMatrix).xyz + cameraPosition;
          vec3 side = (vec4(geometryNormal, 0.0) * viewMatrix).xyz, ray = (vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz;
          // Where the mirrored line of sight meets the ground. A satin surface blurs the pool more with every metre.
          float far = max(at.z, 0.0) / max(-ray.z, 0.03), soft = 0.05 + material.roughness * far * 0.7;
          float seen = (1.0 - smoothstep(uPool.y - soft, uPool.y + soft, length(at.xy + ray.xy * far - vec2(uPool.x, 0.0)))) * smoothstep(0.0, 0.08, -ray.z);
          radiance += uPoolLight * uPool.z * seen;
          // The rest of its light arrives from everywhere on the pool and brings out the painted shapes.
          vec3 way = vec3(uPool.x, 0.0, 0.0) - at;
          float share = uPool.y * uPool.y / (uPool.y * uPool.y + dot(way, way)), facing = 0.5 + 0.5 * dot(side, normalize(way));
          irradiance += uPoolLight * uPool.z * PI * share * facing * facing;
        }`)
    }
  }
  return {
    /** Brightness of the strip lights. */
    set rim(level: number) { for (const material of materials) material.envMapIntensity = level },
    /** The pool of light: its place along x, its radius in metres and the brightness of the lit concrete. */
    pool(x: number, radius: number, level: number) { uniforms.uPool.value.set(x, radius, level) },
    dispose() { target.dispose() }
  }
}

export interface StripSet extends StageSet {
  /** Moves the light to where a sensor at rest believes it is after `seconds` with a constant acceleration bias. */
  show(seconds: number, bias: number): void
  /**
   * CSS pixels that controls and text take from the bottom of the window, in the first and in the
   * second beat, and that text takes from its left side. The picture is composed in the free part that is left.
   */
  cover: [number, number]
  aside: number
  /** Places for labels: beside the car, both edges of the beam up in the dark, and the near edge of the lit circle. */
  readonly anchors: { car: THREE.Vector3; left: THREE.Vector3; right: THREE.Vector3; foot: THREE.Vector3 }
}

/**
 * One composition. Places are given in the free part of the window, from -1 to 1: the vanishing
 * point of the strip (vx, vy) and the subject (sx, sy). At the subject the free part is `size`
 * metres wide from its middle to its edge. The lens is in degrees.
 */
export interface View { vx: number; vy: number; sx: number; sy: number; fov: number; size: number }

/** Seconds between two tape marks on the strip. */
const TAPE = 10
/** Where the lamp stands, in degrees around the car: behind it on the left. The shadow then falls beside the car, where it can be seen. */
const LAMP = 115

export const create = async ({ renderer, quality, still, pause }: SetContext): Promise<StripSet> => {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(34, 1, 0.3, 4000)
  const runway = await createRunway({ quality, reach: 2700, breadth: 150, wet: 0.8, box: true }, pause)
  scene.add(runway.group)
  await pause()

  const lamps = createLamps(quality, { azimuth: LAMP, elevation: 60, distance: 17, level: 3 }, { level: 0 }, { radius: 0.14, normalBias: 0.012 })
  await pause()
  const cookie = iris(), blue = lamps.blue
  blue.light.map = cookie
  blue.light.penumbra = 0.04
  // The mirror pass draws the shadow and the main pass uses it again.
  blue.light.shadow.autoUpdate = false
  scene.add(lamps.group)
  const shaft = createShaft()
  scene.add(shaft.mesh)
  await pause()

  // The car stays small in this picture, so the light version of the model is enough.
  const car = await buildCarModel(true, pause)
  // The estimate is the place of its middle.
  car.root.position.x = -0.27
  scene.add(car.root)
  await pause()
  const sheen = createSheen(car.root, renderer)
  await pause()
  // From far away the rim is thinner than a pixel. A white dot keeps the car in sight.
  const speck = { value: 0 }, scale = { value: 1 }
  const far = createDots([0, 0, 0.9], [1, 1, 1], scale, speck)
  scene.add(far)

  // Blue tape on the floor, one mark for every ten seconds.
  const tapeGeometry = new THREE.PlaneGeometry(1, 1), tapeMaterial = new THREE.MeshBasicMaterial({ color: BLUE.clone().multiplyScalar(0.3), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const tape = new THREE.InstancedMesh(tapeGeometry, tapeMaterial, 60)
  tape.frustumCulled = false
  scene.add(tape)

  let seconds = 300, bias = 0.01, taped = NaN
  let first = true, turn = 0, slack = 0, before = 0
  const up = new THREE.Vector3(0, 0, 1), pool = new THREE.Vector3(), way = new THREE.Vector3(), ahead = new THREE.Vector3(), right = new THREE.Vector3(), centre = new THREE.Vector3(), focus = new THREE.Vector3()
  const anchors = { car: new THREE.Vector3(), left: new THREE.Vector3(), right: new THREE.Vector3(), foot: new THREE.Vector3() }
  const matrix = new THREE.Matrix4()

  /** Stay with the car: close and low behind it, higher and further back as the error grows. */
  const stay = (upright: boolean, rise: number): View => upright
    ? { vx: lerp(0.56, 0.5, rise), vy: lerp(0.34, 0.42, rise), sx: lerp(-0.08, -0.2, rise), sy: lerp(-0.3, -0.4, rise), fov: lerp(44, 40, rise), size: lerp(2.75, 3.3, rise) }
    : { vx: lerp(0.6, 0.46, rise), vy: lerp(0.28, 0.38, rise), sx: lerp(-0.18, -0.3, rise), sy: lerp(-0.34, -0.42, rise), fov: lerp(44, 40, rise), size: lerp(2.75, 3.4, rise) }
  /** Ride with the light: from beyond it, looking back over the empty circle to the car. */
  const ride = (upright: boolean, radius: number): View => upright
    ? { vx: 0, vy: 0.36, sx: 0, sy: -0.56, fov: 26, size: radius * 1.8 }
    : { vx: -0.06, vy: 0.3, sx: -0.06, sy: -0.6, fov: 15, size: radius * 1.3 }

  const set: StripSet = {
    scene, camera, anchors, cover: [0, 0], aside: 0,
    look: { exposure: 1, glow: 0.5, threshold: 1.2, vignette: 0.25 },
    busy: () => !still,
    show(t, b) { seconds = t; bias = b },
    update({ time, dt, p, pointer, width, height, aspect }) {
      const x = positionError(bias, seconds), error = Math.abs(x)

      // The light is exact. Only the camera has weight: when the light jumps, the camera catches up.
      const now = Math.asinh(x)
      if (first || still) slack = 0
      else if (Math.abs(now - before) > 0.12) slack += before - now
      slack *= Math.exp(-5 * dt)
      before = now
      const seen = Math.sinh(now + slack), facing = seen < -0.05 ? Math.PI : 0
      turn = first || still ? facing : facing + (turn - facing) * Math.exp(-3.2 * dt)
      first = false

      // Followspot.
      const radius = 2.05 + 5.5 * (1 - Math.exp(-error / 200))
      pool.set(x, 0, 0)
      blue.target.copy(pool)
      blue.pose.distance = 14 + 0.3 * error
      // For a negative bias the light runs the other way, and lamp and camera change sides together.
      blue.pose.azimuth = LAMP + THREE.MathUtils.radToDeg(turn)
      blue.light.angle = Math.atan(radius / (IRIS * blue.pose.distance))
      blue.aim()
      blue.light.shadow.needsUpdate = true

      // Under the blue lamp the white rim is faint. It is all that is left once the light has gone.
      sheen.rim = lerp(0.1, 2.2, ramp(error, 1.5, 7))
      sheen.pool(x, radius, 1.6)

      // Tape marks where the light was at every tenth second.
      if (taped !== bias) {
        taped = bias
        for (let i = 0; i < 30; i++) {
          const at = positionError(bias, (i + 1) * TAPE)
          tape.setMatrixAt(i, matrix.makeScale(0.22 + Math.abs(at) * 0.004, 1.15, 1).setPosition(at, 5.35, 0.012))
        }
        tape.instanceMatrix.needsUpdate = true
      }
      tape.count = Math.floor(seconds / TAPE + 1e-6)
      runway.swept.value.set(Math.min(x, 0), Math.max(x, 0))

      // Between the two beats the camera flies down the strip after the light and turns around it.
      const q = clamp((p - 0.7) / 0.6, 0, 1), fly = ramp(q, 0, 0.72), orbit = ramp(q, 0.44, 1), lens = ramp(q, 0.5, 1)
      const cruise = ramp(q, 0, 0.3) * (1 - ramp(q, 0.55, 1)) * ramp(error, 15, 120)
      const rise = Math.min(1.2, Math.log1p(Math.abs(seen) / 12) / Math.log1p(450 / 12))
      const upright = aspect <= 1, a = stay(upright, rise), b = ride(upright, radius)
      const mix = (key: 'vx' | 'vy' | 'sx' | 'sy' | 'fov') => lerp(a[key], b[key], lens)

      // The free part of the window: above the controls and beside the words, or above both on an upright window.
      // On a phone the words of the second beat are too long to keep clear of, and pass over the picture.
      const most = lerp(0.62, 0.7, lens * ramp(aspect, 0.5, 0.75)), cover = clamp(lerp(set.cover[0], set.cover[1], lens) / height, 0, most)
      // In a very low window the navigation bar counts as well.
      const lid = height < 520 ? 56 / height : 0, free = 1 - cover - lid
      const side = upright ? 0 : clamp(set.aside / width, 0, 0.6), room = 1 - side
      const wideAt = (fov: number) => Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect / free
      const half = Math.tan(THREE.MathUtils.degToRad(mix('fov') / 2)), wide = wideAt(mix('fov'))
      const vx = side + room * mix('vx'), vy = mix('vy') + 0.14 * cruise, sx = side + room * mix('sx'), sy = mix('sy') - 0.1 * cruise
      const near = Math.max(5.2, a.size / (wideAt(a.fov) * room)), away = b.size / (wideAt(b.fov) * room)
      const distance = Math.exp(lerp(Math.log(near), Math.log(away), lens)) + 6 * cruise

      // The camera is level, so the beam and the car stay upright: it turns sideways, and looks up and down by lens shift only.
      const heading = turn + Math.PI * orbit
      way.set(Math.cos(heading), Math.sin(heading), 0)
      const aside = heading + Math.atan(vx * wide)
      ahead.set(Math.cos(aside), Math.sin(aside), 0)
      right.set(ahead.y, -ahead.x, 0)
      centre.set(seen * fly, 0, 0)
      camera.position.copy(centre).addScaledVector(ahead, -distance).addScaledVector(right, pointer.x * distance * 0.04 - sx * wide * distance)
      camera.position.z = lerp(0.45, 0, lens) + (vy - sy) * half * distance + pointer.y * distance * 0.02
      camera.up.copy(up)
      camera.lookAt(focus.copy(camera.position).addScaledVector(ahead, 100))
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half / free))
      camera.near = clamp(camera.position.z * 0.12, 0.2, 5)
      camera.setViewOffset(width, height, 0, (cover - lid + vy * free) * height / 2, width, height)

      shaft.aim(blue.light.position, pool, radius)
      shaft.uniforms.uTime.value = time
      shaft.uniforms.uColour.value.copy(BLUE).multiplyScalar(lerp(lerp(0.018, 0.11, ramp(error, 0, 120)), 0.03, lens))
      runway.follow(camera, height)
      scale.value = height * free / (2 * half)
      const gone = camera.position.length()
      speck.value = 1.4 * ramp(gone, 90, 260)
      car.root.visible = scale.value / gone > 7
      const flank = p < 1 ? 0.9 : -0.9
      anchors.car.set(way.x * 1.5 + way.y * flank, way.y * 1.5 - way.x * flank, 0.35)
      anchors.foot.copy(pool).addScaledVector(way, -radius)
      // The label of the light hangs in the dark, a quarter of the way down the free part of the window.
      const lamp = blue.light.position, slope = (0.5 - vy) * half
      const depth = focus.copy(pool).sub(camera.position).dot(ahead), beyond = focus.copy(lamp).sub(pool).dot(ahead)
      const above = clamp((camera.position.z + slope * depth) / (lamp.z - slope * beyond), 0, 0.9)
      for (const [side, sign] of [['left', -1], ['right', 1]] as const) anchors[side].lerpVectors(pool, lamp, above).addScaledVector(right, sign * radius * (1 - above))
    },
    before: () => runway.reflect(renderer, scene, camera),
    dispose() {
      runway.dispose(); lamps.dispose(); cookie.dispose(); shaft.dispose(); car.dispose(); sheen.dispose()
      far.geometry.dispose(); far.material.dispose(); tapeGeometry.dispose(); tapeMaterial.dispose(); tape.dispose()
    }
  }
  return set
}
