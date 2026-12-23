// The last step of every picture: a little glow around the brightest parts, a
// film curve, grain and falloff towards the corners.

import * as THREE from 'three'

export interface Look {
  exposure: number
  /** Glow strength, and the brightness where it starts. */
  glow: number
  threshold: number
  grain: number
  /** Darkening of the corners, 0 to 1. */
  vignette: number
}
export const defaultLook: Look = { exposure: 1, glow: 0.5, threshold: 1.1, grain: 0.035, vignette: 0.35 }

const vertex = /* glsl */`
in vec3 position; out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const head = 'precision highp float; in vec2 vUv; out vec4 result;\n'

const LEVELS = 5

/** With `depth` the picture keeps its depth in a texture, for the haze. */
export function createFinish(renderer: THREE.WebGLRenderer, samples: number, depth = false) {
  const options: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }
  const picture = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: true, samples })
  if (depth) picture.depthTexture = new THREE.DepthTexture(1, 1)
  const nothing = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
  nothing.needsUpdate = true
  const chain = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, options))
  const triangle = new THREE.BufferGeometry()
  triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const camera = new THREE.Camera()
  const scene = new THREE.Scene()
  const quad = new THREE.Mesh(triangle)
  quad.frustumCulled = false
  scene.add(quad)
  const pass = (fragment: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) => new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: vertex, fragmentShader: head + fragment, uniforms, depthTest: false, depthWrite: false, blending, transparent: blending !== THREE.NoBlending
  })
  const down = pass(/* glsl */`
    uniform sampler2D map; uniform vec2 texel; uniform float threshold; uniform bool first;
    vec3 at(vec2 o) { vec3 c = min(texture(map, vUv + o * texel).rgb, vec3(24.0)); if (!first) return c;
      float l = max(c.r, max(c.g, c.b)); return c * smoothstep(threshold * 0.7, threshold * 1.6, l) / (1.0 + l * 0.08); }
    void main() {
      vec3 c = at(vec2(0.0)) * 4.0 + at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0));
      result = vec4(c / 8.0, 1.0);
    }`, { map: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1 }, first: { value: true } })
  const up = pass(/* glsl */`
    uniform sampler2D map; uniform vec2 texel; uniform float gain;
    void main() {
      vec3 c = vec3(0.0);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(map, vUv + vec2(x, y) * texel * 1.2).rgb * float((2 - abs(x)) * (2 - abs(y)));
      result = vec4(c / 16.0 * gain, 1.0);
    }`, { map: { value: null }, texel: { value: new THREE.Vector2() }, gain: { value: 1 } }, THREE.AdditiveBlending)
  const last = pass(/* glsl */`
    uniform sampler2D map, glowMap, hazeMap; uniform float exposure, glow, grain, vignette, level, time, aspect;
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec3 c = texture(map, vUv).rgb + texture(glowMap, vUv).rgb * glow + texture(hazeMap, vUv).rgb;
      vec2 d = (vUv - 0.5) * vec2(min(aspect, 1.6), 1.0) * 1.25;
      c *= exposure * level * (1.0 - vignette * smoothstep(0.35, 1.25, dot(d, d) * 1.6));
      // Dim yellow turns olive on a screen. Print film lets it fall to amber instead.
      float warm = clamp((min(c.r, c.g) - c.b) / max(c.r, 1e-4), 0.0, 1.0);
      c.g *= 1.0 - 0.3 * warm * warm * (1.0 - smoothstep(0.02, 0.75, c.r));
      // A film curve per channel. Dark tones fall to true black and full light rolls off to white.
      c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
      c = clamp(c, 0.0, 1.0);
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      float n = hash(gl_FragCoord.xy + fract(time) * 517.0) + hash(gl_FragCoord.yx + 71.7 + fract(time * 1.3) * 311.0) - 1.0;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += n * grain * (0.25 + sqrt(max(l, 0.0))) * step(0.004, l) + n / 512.0 * step(0.0005, l);
      result = vec4(c, 1.0);
    }`, { map: { value: picture.texture }, glowMap: { value: chain[0].texture }, hazeMap: { value: nothing as THREE.Texture }, exposure: { value: 1 }, glow: { value: 0 }, grain: { value: 0 }, vignette: { value: 0 }, level: { value: 1 }, time: { value: 0 }, aspect: { value: 1 } })
  const draw = (material: THREE.Material, target: THREE.WebGLRenderTarget | null, clear: boolean) => {
    quad.material = material
    renderer.setRenderTarget(target)
    renderer.autoClear = clear
    renderer.render(scene, camera)
  }
  // Hand the shaders to the compiler now, so that they are ready when the first picture is.
  for (const material of [down, up, last]) { quad.material = material; renderer.compile(scene, camera) }
  return {
    picture,
    resize(width: number, height: number) {
      picture.setSize(width, height)
      let w = width, h = height
      for (const target of chain) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); target.setSize(w, h) }
      last.uniforms.aspect.value = width / height
    },
    /** Turns the rendered picture into the final image on the canvas. */
    develop(look: Look, level: number, time: number, haze: THREE.Texture | null = null) {
      const shadows = renderer.shadowMap.autoUpdate
      renderer.shadowMap.autoUpdate = false
      if (look.glow > 0.001) {
        let source: THREE.WebGLRenderTarget = picture
        chain.forEach((target, i) => {
          down.uniforms.map.value = source.texture
          down.uniforms.texel.value.set(1 / source.width, 1 / source.height)
          down.uniforms.threshold.value = look.threshold
          down.uniforms.first.value = i === 0
          draw(down, target, true)
          source = target
        })
        for (let i = LEVELS - 2; i >= 0; i--) {
          up.uniforms.map.value = chain[i + 1].texture
          up.uniforms.texel.value.set(1 / chain[i + 1].width, 1 / chain[i + 1].height)
          up.uniforms.gain.value = 0.85
          draw(up, chain[i], false)
        }
      }
      Object.assign(last.uniforms.exposure, { value: look.exposure })
      last.uniforms.glow.value = look.glow * 0.32
      last.uniforms.hazeMap.value = haze ?? nothing
      last.uniforms.grain.value = look.grain
      last.uniforms.vignette.value = look.vignette
      last.uniforms.level.value = level
      last.uniforms.time.value = time
      draw(last, null, true)
      renderer.autoClear = true
      renderer.shadowMap.autoUpdate = shadows
    },
    dispose() {
      picture.depthTexture?.dispose(); picture.dispose(); triangle.dispose(); nothing.dispose()
      for (const target of chain) target.dispose()
      for (const material of [down, up, last]) material.dispose()
    }
  }
}
