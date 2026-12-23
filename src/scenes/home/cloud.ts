// The diffusion act: the strip of the drift act, seen from a crane. Each of the
// sensors at rest throws one small spot of blue light on the ground where its
// own integral puts it. The spots start on one point and wander apart. Circles
// painted on the ground mark one and two sigma from the equation.

import * as THREE from 'three'
import { biasShift, positionSpread, type Paths } from '../../sim/randomwalk.ts'
import { sampleRate } from '../../sim/signal.ts'
import { BLUE, clamp, lerp, ramp } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'
import { createRunway } from './strip.ts'

export interface CloudSet extends StageSet {
  /** Hands over the simulated position histories. The ground stays dark without them. */
  load(run: Paths): void
  /** Time in s, accelerometer noise in m/s² and bias in m/s². */
  show(seconds: number, sigma: number, bias: number): void
  /** Turns the crane by a drag: fractions of the window, right and up. */
  turn(right: number, up: number): void
  reset(): void
  /** CSS pixels that controls and text take from the bottom of the window, in the first and in the second beat, and that text takes from its left side. */
  cover: [number, number]
  aside: number
  /** Places for labels: the true position, a free place outside the cloud for its name, and the edges of the two circles. */
  readonly anchors: { truth: THREE.Vector3; name: THREE.Vector3; one: THREE.Vector3; two: THREE.Vector3 }
}

/** The light of all spots, drawn from straight above into a map of the ground. Its value is the number of spots that overlap. */
function createSpots(count: number, size: number) {
  const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RedFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false })
  target.texture.anisotropy = 8
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const place = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2)
  place.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('place', place)
  geometry.instanceCount = count
  const uniforms = { uCentre: { value: new THREE.Vector2() }, uHalf: { value: 1 }, uRadius: { value: 1 } }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec2 place; uniform vec2 uCentre; uniform float uHalf, uRadius; varying vec2 vDisc;
      void main() { vDisc = position.xy; gl_Position = vec4((place + position.xy * uRadius - uCentre) / uHalf, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vDisc;
      void main() { gl_FragColor = vec4(1.0 - smoothstep(0.45, 1.0, length(vDisc)), 0.0, 0.0, 1.0); }`,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false
  })
  const mesh = new THREE.Mesh(geometry, material), scene = new THREE.Scene(), camera = new THREE.Camera()
  mesh.frustumCulled = false
  scene.add(mesh)
  return {
    target, place, uniforms,
    draw(renderer: THREE.WebGLRenderer) {
      const was = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, camera)
      renderer.setRenderTarget(was)
    },
    dispose() { target.dispose(); geometry.dispose(); material.dispose() }
  }
}

export const create = async ({ quality, still, wake, pause }: SetContext): Promise<CloudSet> => {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 6000)
  const uniforms = {
    uSpots: { value: null as THREE.Texture | null }, uField: { value: new THREE.Vector3(0, 0, 1) },
    uShift: { value: 0 }, uSigma: { value: 0 }, uLine: { value: 0.05 }, uMark: { value: 0.6 }, uSpotLight: { value: BLUE.clone().multiplyScalar(0.95) }, uTruth: { value: 1 }
  }
  const runway = await createRunway({
    quality, reach: 3600, breadth: 2600, wet: 0, shoulder: 0.8,
    paint: {
      key: 'rings', uniforms, body: /* glsl */`
        uniform float uShift, uSigma, uLine, uMark;
        float stroke(float d, float w) { float a = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w - a * 0.5, w + a * 0.5, abs(d)); }
        float marks(vec2 p) {
          vec2 q = p - vec2(uShift, 0.0);
          float d = length(q), shown = smoothstep(uMark * 1.2, uMark * 2.6, max(uSigma, uShift)) * smoothstep(uLine * 2.0, uLine * 5.0, uSigma);
          float dash = abs(fract(atan(q.y, q.x) / 6.28318530718 * 60.0) - 0.5);
          float rings = max(stroke(d - uSigma, uLine), stroke(d - 2.0 * uSigma, uLine) * smoothstep(0.17, 0.2, dash));
          // The true position: a cross in a circle.
          float o = length(p), cross = max(stroke(p.x, uLine) * step(abs(p.y), uMark), stroke(p.y, uLine) * step(abs(p.x), uMark));
          return max(rings * shown, max(stroke(o - uMark, uLine * 1.2), cross));
        }`
    },
    light: {
      key: 'spots', uniforms, body: /* glsl */`
        uniform sampler2D uSpots; uniform vec3 uField, uSpotLight; uniform float uTruth;
        vec3 more(vec2 p) {
          vec2 uv = (p - uField.xy) / uField.z * 0.5 + 0.5, inside = 1.0 - smoothstep(0.38, 0.5, abs(uv - 0.5));
          // Every spot has a crisp disc and a wide faint skirt. The skirts add up to a glow that shows the concrete between the discs.
          float n = texture2D(uSpots, uv).r, skirt = (textureLod(uSpots, uv, 5.0).r + textureLod(uSpots, uv, 6.0).r) * 0.5;
          // Light adds up where spots overlap, and levels off, so that all of them on one point still read as light on concrete.
          vec3 light = uSpotLight * (n / (1.0 + 0.05 * n) + 0.3 * log2(1.0 + skirt)) * inside.x * inside.y;
          light += vec3(0.32) * marks(p);
          return light + vec3(0.3 * uTruth) * (1.0 - smoothstep(uMark * 1.25, uMark * 1.5, length(p)));
        }`
    }
  }, pause)
  scene.add(runway.group)
  await pause()

  let run: Paths | undefined, spots: ReturnType<typeof createSpots> | undefined
  let seconds = 300, sigma = 0.06, bias = 0, dirty = true
  let first = true, yaw = 0, pitch = 0, yawTo = 0, pitchTo = 0
  const view = { x: 0, reach: 1 }
  const target = new THREE.Vector3(), way = new THREE.Vector3()
  const anchors = { truth: new THREE.Vector3(), name: new THREE.Vector3(), one: new THREE.Vector3(), two: new THREE.Vector3() }

  const set: CloudSet = {
    scene, camera, anchors, cover: [0, 0], aside: 0,
    look: { exposure: 1, glow: 0.45, threshold: 1.2, vignette: 0.25 },
    busy: () => !still,
    load(paths) {
      run = paths
      spots?.dispose()
      spots = createSpots(paths.count, quality === 'high' ? 2048 : 1024)
      uniforms.uSpots.value = spots.target.texture
      dirty = true
      wake()
    },
    show(t, noise, b) {
      if (t === seconds && noise === sigma && b === bias) return
      seconds = t; sigma = noise; bias = b; dirty = true
    },
    turn(right, up) { yawTo = clamp(yawTo - right * 1.6, -0.6, 0.6); pitchTo = clamp(pitchTo - up * 0.8, -0.22, 0.3); wake() },
    reset() { yawTo = pitchTo = 0; wake() },
    update({ dt, p, pointer, width, height, aspect }) {
      const spread = positionSpread(sigma, 1 / sampleRate, seconds * sampleRate), shift = biasShift(bias, seconds)

      // The crane starts close to the ground, rises with the cloud, and keeps the true position in the picture.
      const upright = aspect <= 1, radius = (upright ? 2.3 : 2.6) * Math.hypot(spread, 0.5)
      const near = Math.min(-0.08 * shift, shift - radius), far = shift + radius, rise = ramp(p, 0.72, 1.28)
      // The free part of the window lies between the navigation bar and the desk, and beside the words.
      const cover = lerp(clamp(set.cover[0] / height, 0, 0.62), clamp(set.cover[1] / height, 0, 0.72), rise), lid = Math.min(0.1, 56 / height), free = 1 - cover - lid
      const side = upright ? 0 : clamp(set.aside / width, 0, 0.6), sx = side * 0.87
      const half = Math.tan(THREE.MathUtils.degToRad(15)), wide = half * aspect / free
      const elevation = lerp(lerp(0.62, 0.42, ramp(shift, radius, radius * 5)), 1.3, rise) + pitch, sin = Math.sin(elevation), cos = Math.cos(elevation)
      // Both ends of the scene touch the edges of the free part of the window. The near end looks larger, so the aim is beyond the middle.
      const tall = half * 0.84, down = tall / (sin + cos * tall), upward = tall / Math.max(0.05, sin - cos * tall)
      let reach = (far - near) / (down + upward), middle = near + reach * down
      const depth = reach + (shift - middle) * cos, fit = radius / (wide * (1 - side) * 0.98) / depth
      if (fit > 1) { reach *= fit; middle = lerp(middle, shift, 1 - 1 / fit) }

      // The crane has weight: it follows a change and does not jump. A still has no time to move in.
      const follow = first || still ? 1 : 1 - Math.exp(-8 * dt), hand = still ? 1 : 1 - Math.exp(-8 * dt)
      view.x = lerp(view.x, middle, follow)
      view.reach = Math.exp(lerp(Math.log(view.reach), Math.log(reach), follow))
      yaw = lerp(yaw, yawTo, hand)
      pitch = lerp(pitch, pitchTo, hand)
      first = false

      const heading = yaw + lerp(0.16, 0, rise) + pointer.x * 0.03
      way.set(Math.cos(heading) * cos, Math.sin(heading) * cos, -sin)
      target.set(view.x, 0, 0)
      camera.position.copy(target).addScaledVector(way, -view.reach)
      camera.up.set(Math.cos(heading), Math.sin(heading), 0.2)
      camera.lookAt(target)
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half / free))
      camera.near = view.reach * 0.05
      camera.far = view.reach * 12
      camera.setViewOffset(width, height, -sx * width / 2, (cover - lid) * height / 2, width, height)

      // One spot for each sensor, between the whole seconds of the simulation.
      if (spots && run) {
        const size = view.reach * (upright ? 0.0155 : 0.0108)
        if (dirty || spots.uniforms.uRadius.value !== size) {
          dirty = true
          const at = Math.min(run.seconds - 1, Math.floor(seconds)), part = seconds - at, a = at * run.count, b = a + run.count
          const place = spots.place.array as Float32Array
          for (let i = 0; i < run.count; i++) {
            place[i * 2] = sigma * lerp(run.x[a + i], run.x[b + i], part)
            place[i * 2 + 1] = sigma * lerp(run.y[a + i], run.y[b + i], part)
          }
          spots.place.needsUpdate = true
        }
        const field = Math.max(4.3 * spread + size * 1.5, size * 4)
        spots.uniforms.uHalf.value = field
        spots.uniforms.uRadius.value = size
        uniforms.uField.value.set(shift, 0, field)
      }
      uniforms.uShift.value = shift
      uniforms.uSigma.value = spread
      // Painted lines keep their width on screen, so that the circles read from any height.
      const pixel = 2 * half * view.reach / (height * free)
      uniforms.uLine.value = pixel * 1.3
      uniforms.uMark.value = view.reach * (upright ? 0.016 : 0.009)
      uniforms.uTruth.value = ramp(spread + shift, uniforms.uMark.value, uniforms.uMark.value * 5)
      runway.edge.value = 1 + view.reach / 260
      // Close to the ground there is nothing but concrete to see, so it gets a little more light.
      runway.night.value = lerp(0.17, 0.05, ramp(view.reach, 4, 30))
      runway.follow(camera, height)

      // The names of the circles stand on their right. The name of the true position stands where a line from the
      // mark leaves the light: in front on the right, or on an upright window on the left, clear of the words.
      const right = heading - 0.9, light = 2.15 * spread + uniforms.uMark.value
      anchors.one.set(shift + Math.cos(right) * spread, Math.sin(right) * spread, 0)
      anchors.two.set(shift + Math.cos(right) * 2 * spread, Math.sin(right) * 2 * spread, 0)
      const line = heading + (upright ? lerp(0.8, 1.7, ramp(shift, 0, light)) : Math.PI + 0.9), x = Math.cos(line), y = Math.sin(line)
      const leave = shift * x + Math.sqrt(Math.max(0, light * light - shift * shift * y * y))
      anchors.truth.set(x, y, 0).multiplyScalar(uniforms.uMark.value * 1.3)
      anchors.name.set(x, y, 0).multiplyScalar(Math.max(uniforms.uMark.value * 1.3 + pixel * 34, leave))
    },
    before(renderer) {
      if (dirty && spots) { spots.draw(renderer); dirty = false }
      runway.reflect(renderer, scene, camera)
    },
    dispose() { runway.dispose(); spots?.dispose() }
  }
  return set
}
