// 3D view of the diffusion exhibit. Every point is the position estimate of one
// simulated stationary sensor. The positions and the one sigma radius come from
// src/sim/randomwalk.ts. This file only draws them.

import * as THREE from 'three'
import { biasShift, positionSpread, type Paths } from '../../sim/randomwalk.ts'
import { sampleRate } from '../../sim/signal.ts'

export interface CloudState { t: number; sigma: number; bias: number }
export interface CloudScene { set(state: CloudState): void; dispose(): void }

/** Scene units from the centre of the view to its edge. */
const VIEW = 10
const TRAILS = 180
const RINGS = 7
/** The view radius moves in steps, so the cloud is seen to grow before the view zooms out. */
const STEPS = [1, 1.5, 2, 3, 4, 5, 7.5, 10]
const snap = (value: number) => {
  const power = 10 ** Math.floor(Math.log10(value))
  return power * (STEPS.find(step => step * power >= value) ?? 10)
}
const metres = (value: number) => (value >= 10 ? value.toFixed(0) : value >= 1 ? String(Number(value.toFixed(1))) : String(Number(value.toPrecision(2)))) + ' m'

export function webglAvailable(): boolean {
  try {
    const probe = document.createElement('canvas')
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
  } catch {
    return false
  }
}

export function createCloud(stage: HTMLElement, data: Paths, options: { reducedMotion: boolean; onReady?: () => void }): CloudScene {
  const canvas = stage.querySelector<HTMLCanvasElement>('.cloud-canvas')
  const layer = stage.querySelector<HTMLElement>('.cloud-labels')
  if (!canvas || !layer) throw new Error('The diffusion stage is incomplete')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400)
  // The sensor scene sets a z up default for the whole page. This scene is y up.
  camera.up.set(0, 1, 0)
  const dt = 1 / sampleRate
  const count = data.count
  const disposables: { dispose(): void }[] = []

  // The cloud.
  let seed = 90210
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  for (let i = 0; i < count; i++) seeds[i] = random()
  const cloudGeometry = new THREE.BufferGeometry()
  const positionAttribute = new THREE.BufferAttribute(positions, 3)
  positionAttribute.setUsage(THREE.DynamicDrawUsage)
  cloudGeometry.setAttribute('position', positionAttribute)
  cloudGeometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  const cloudMaterial = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 8 }, uTime: { value: 0 } },
    vertexShader: `
      attribute float aSeed;
      uniform float uSize;
      uniform float uTime;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float twinkle = 0.86 + 0.14 * sin(uTime * 2.2 + aSeed * 40.0);
        gl_PointSize = uSize * (0.55 + 0.9 * aSeed) * twinkle * (30.0 / -mv.z);
      }`,
    fragmentShader: `
      varying float vSeed;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float halo = smoothstep(1.0, 0.0, d);
        float a = halo * halo * 0.4 + smoothstep(0.42, 0.0, d) * 0.6;
        vec3 amber = vec3(0.914, 0.635, 0.231);
        vec3 white = vec3(0.95, 0.945, 0.93);
        vec3 red = vec3(1.0, 0.25, 0.145);
        vec3 c = mix(amber, white, smoothstep(0.6, 1.0, vSeed));
        c = mix(c, red, step(vSeed, 0.035));
        gl_FragColor = vec4(c, a * 0.85);
      }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending
  })
  // The points move every frame, so the bounds are fixed here and never computed from them.
  const bounds = () => new THREE.Sphere(new THREE.Vector3(), VIEW * 4)
  cloudGeometry.boundingSphere = bounds()
  const cloud = new THREE.Points(cloudGeometry, cloudMaterial)
  cloud.frustumCulled = false
  scene.add(cloud)
  disposables.push(cloudGeometry, cloudMaterial)

  // Faint trails for some of the sensors. The vertex shader places them, so they follow every control.
  const segments = TRAILS * data.seconds
  const trailPositions = new Float32Array(segments * 6)
  const trailSeeds = new Float32Array(segments * 2)
  for (let p = 0, o = 0, q = 0; p < TRAILS; p++) {
    const i = Math.floor(p * count / TRAILS)
    for (let k = 0; k < data.seconds; k++) {
      for (const second of [k, k + 1]) {
        trailPositions[o++] = data.x[second * count + i]
        trailPositions[o++] = data.y[second * count + i]
        trailPositions[o++] = second
        trailSeeds[q++] = seeds[i]
      }
    }
  }
  const trailGeometry = new THREE.BufferGeometry()
  trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3))
  trailGeometry.setAttribute('aSeed', new THREE.BufferAttribute(trailSeeds, 1))
  const trailMaterial = new THREE.ShaderMaterial({
    uniforms: { uSigma: { value: 0 }, uBias: { value: 0 }, uCentre: { value: 0 }, uK: { value: 1 }, uNow: { value: 0 }, uLift: { value: 0 } },
    vertexShader: `
      attribute float aSeed;
      uniform float uSigma; uniform float uBias; uniform float uCentre; uniform float uK; uniform float uNow; uniform float uLift;
      varying float vAlpha;
      void main() {
        float tm = position.z;
        float x = position.x * uSigma + 0.5 * uBias * tm * tm - uCentre;
        float y = position.y * uSigma;
        vec3 p = vec3(x * uK, (aSeed - 0.5) * uLift, -y * uK);
        vAlpha = step(tm, uNow + 0.001) * smoothstep(uNow - 60.0, uNow, tm) * 0.2;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      varying float vAlpha;
      void main() { gl_FragColor = vec4(0.914, 0.635, 0.231, vAlpha); }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending
  })
  trailGeometry.boundingSphere = bounds()
  const trails = new THREE.LineSegments(trailGeometry, trailMaterial)
  trails.frustumCulled = false
  scene.add(trails)
  disposables.push(trailGeometry, trailMaterial)

  // Rings: distance from the true position, and one and two sigma about the centre of the cloud.
  const circle = new THREE.BufferGeometry().setFromPoints(
    Array.from({ length: 160 }, (_, i) => new THREE.Vector3(Math.cos(i / 160 * Math.PI * 2), 0, Math.sin(i / 160 * Math.PI * 2))))
  disposables.push(circle)
  const line = (color: number, opacity: number) => {
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false })
    disposables.push(material)
    return material
  }
  const rangeMaterial = line(0xb7bbc0, 0.16)
  const ranges = Array.from({ length: RINGS }, () => {
    const ring = new THREE.LineLoop(circle, rangeMaterial)
    scene.add(ring)
    return ring
  })
  const sigmaOne = new THREE.LineLoop(circle, line(0xff4025, 0.95))
  const sigmaTwo = new THREE.LineLoop(circle, line(0xff4025, 0.45))
  scene.add(sigmaOne, sigmaTwo)
  const origin = new THREE.Group()
  const originRing = new THREE.LineLoop(circle, line(0xf2f1ed, 0.9))
  originRing.scale.setScalar(0.22)
  const crossGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(0.5, 0, 0), new THREE.Vector3(0, 0, -0.5), new THREE.Vector3(0, 0, 0.5)])
  disposables.push(crossGeometry)
  origin.add(originRing, new THREE.LineSegments(crossGeometry, line(0xf2f1ed, 0.9)))
  scene.add(origin)
  const tetherGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()])
  disposables.push(tetherGeometry)
  tetherGeometry.boundingSphere = bounds()
  const tether = new THREE.Line(tetherGeometry, line(0x6aa7f5, 0.8))
  tether.frustumCulled = false
  scene.add(tether)

  // Labels drawn as HTML over the canvas.
  const label = (name: string) => {
    const element = document.createElement('span')
    element.className = name
    layer.append(element)
    return element
  }
  const labelTrue = label('is-true')
  labelTrue.textContent = 'True position'
  const labelOne = label('is-sigma')
  const labelTwo = label('is-sigma')
  labelTwo.textContent = '2σ'
  const labelScale = label('is-scale')
  const probe = new THREE.Vector3()
  let width = 1, height = 1
  const place = (element: HTMLElement, x: number, z: number, dx: number, dy: number) => {
    probe.set(x, 0, z).project(camera)
    const inside = probe.z < 1 && Math.abs(probe.x) < 1.02 && Math.abs(probe.y) < 1.02
    element.style.opacity = inside ? '1' : '0'
    element.style.transform = `translate(${((probe.x * 0.5 + 0.5) * width + dx).toFixed(1)}px, ${((-probe.y * 0.5 + 0.5) * height + dy).toFixed(1)}px)`
  }

  // State.
  let state: CloudState = { t: data.seconds, sigma: 0, bias: 0 }
  let logView = Math.log(1)
  let primed = false
  let azimuth = -0.55, elevation = 0.72
  let parallaxX = 0, parallaxY = 0, targetX = 0, targetY = 0
  let dragging = false, lastX = 0, lastY = 0
  let frame = 0, visible = true, disposed = false, ready = false, pending = true

  function resize() {
    width = Math.max(1, canvas!.clientWidth)
    height = Math.max(1, canvas!.clientHeight)
    const ratio = Math.min(devicePixelRatio || 1, width < 700 ? 1.5 : 2)
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    cloudMaterial.uniforms.uSize.value = (width < 700 ? 5 : 7) * ratio
    pending = true
    schedule()
  }

  function draw(stamp: number) {
    const { t, sigma, bias } = state
    const one = positionSpread(sigma, dt, Math.round(t * sampleRate))
    const shift = biasShift(bias, t)
    const centre = shift / 2
    const target = snap(Math.max(shift / 2 + 2.4 * one, 0.01))
    const goal = Math.log(target)
    if (!primed || options.reducedMotion || !Number.isFinite(logView)) { logView = goal; primed = true }
    else logView += (goal - logView) * 0.12
    const settled = Math.abs(goal - logView) < 0.002
    const k = VIEW / Math.exp(logView)

    // Points: interpolate between whole seconds.
    const whole = Math.min(data.seconds - 1, Math.floor(t))
    const part = Math.min(1, t - whole)
    const a = whole * count, b = (whole + 1) * count
    const lift = Math.min(1, one * k / 1.2) * 0.9
    for (let i = 0, o = 0; i < count; i++) {
      const x = (data.x[a + i] + (data.x[b + i] - data.x[a + i]) * part) * sigma + shift - centre
      const y = (data.y[a + i] + (data.y[b + i] - data.y[a + i]) * part) * sigma
      positions[o++] = x * k
      positions[o++] = (seeds[i] - 0.5) * lift
      positions[o++] = -y * k
    }
    positionAttribute.needsUpdate = true
    cloudMaterial.uniforms.uTime.value = options.reducedMotion ? 0 : stamp / 1000
    const uniforms = trailMaterial.uniforms
    uniforms.uSigma.value = sigma
    uniforms.uBias.value = bias
    uniforms.uCentre.value = centre
    uniforms.uK.value = k
    uniforms.uNow.value = t
    uniforms.uLift.value = lift

    // Rings and markers.
    const originX = -centre * k
    const cloudX = (shift - centre) * k
    const step = target / 5
    ranges.forEach((ring, j) => {
      ring.position.set(originX, 0, 0)
      ring.scale.setScalar(Math.max(1e-4, (j + 1) * step * k))
    })
    sigmaOne.position.set(cloudX, 0, 0)
    sigmaOne.scale.setScalar(Math.max(1e-4, one * k))
    sigmaTwo.position.set(cloudX, 0, 0)
    sigmaTwo.scale.setScalar(Math.max(1e-4, 2 * one * k))
    origin.position.set(originX, 0, 0)
    const ends = tetherGeometry.getAttribute('position') as THREE.BufferAttribute
    ends.setXYZ(0, originX, 0, 0)
    ends.setXYZ(1, cloudX, 0, 0)
    ends.needsUpdate = true
    tether.visible = shift > 0

    // Camera.
    parallaxX += (targetX - parallaxX) * 0.08
    parallaxY += (targetY - parallaxY) * 0.08
    const az = azimuth + parallaxX * 0.14
    const el = Math.min(1.35, Math.max(0.22, elevation + parallaxY * 0.07))
    const distance = 28 * Math.max(1, 1.3 / camera.aspect)
    camera.position.set(distance * Math.cos(el) * Math.sin(az), distance * Math.sin(el), distance * Math.cos(el) * Math.cos(az))
    camera.lookAt(0, -0.6, 0)
    camera.updateMatrixWorld()

    renderer.render(scene, camera)

    labelOne.textContent = `1σ ${metres(one)}`
    labelScale.textContent = `Grey rings every ${metres(step)}`
    labelScale.style.transform = 'translate(14px, 12px)'
    place(labelTrue, originX, 0, 10, 8)
    place(labelOne, cloudX + one * k * 0.7071, -one * k * 0.7071, 6, -22)
    place(labelTwo, cloudX + 2 * one * k * 0.7071, -2 * one * k * 0.7071, 6, -22)
    if (one * k < 0.5) { labelOne.style.opacity = '0'; labelTwo.style.opacity = '0' }

    if (!ready) { ready = true; options.onReady?.() }
    const moving = Math.abs(targetX - parallaxX) + Math.abs(targetY - parallaxY) > 0.002
    return !settled || moving || dragging
  }

  function loop(stamp: number) {
    frame = 0
    if (disposed) return
    const more = draw(stamp)
    pending = false
    if (more || !options.reducedMotion) schedule()
  }
  function schedule() {
    if (!frame && !disposed && visible && !document.hidden) frame = requestAnimationFrame(loop)
  }

  // Interaction.
  const down = (event: PointerEvent) => {
    dragging = true
    lastX = event.clientX
    lastY = event.clientY
    canvas.setPointerCapture(event.pointerId)
    schedule()
  }
  const move = (event: PointerEvent) => {
    if (dragging) {
      azimuth -= (event.clientX - lastX) * 0.006
      elevation = Math.min(1.3, Math.max(0.25, elevation + (event.clientY - lastY) * 0.004))
      lastX = event.clientX
      lastY = event.clientY
    } else if (!options.reducedMotion && event.pointerType === 'mouse') {
      const box = canvas.getBoundingClientRect()
      targetX = ((event.clientX - box.left) / box.width - 0.5) * -1
      targetY = (event.clientY - box.top) / box.height - 0.5
    }
    schedule()
  }
  const up = () => { dragging = false }
  const leave = () => { targetX = 0; targetY = 0; schedule() }
  const key = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') azimuth -= 0.12
    else if (event.key === 'ArrowRight') azimuth += 0.12
    else if (event.key === 'ArrowUp') elevation = Math.min(1.3, elevation + 0.08)
    else if (event.key === 'ArrowDown') elevation = Math.max(0.25, elevation - 0.08)
    else if (event.key === 'Home') { azimuth = -0.55; elevation = 0.72 }
    else return
    event.preventDefault()
    schedule()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('pointerleave', leave)
  canvas.addEventListener('keydown', key)
  const visibility = () => schedule()
  document.addEventListener('visibilitychange', visibility)
  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  const watcher = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting)
    schedule()
  })
  watcher.observe(canvas)
  resize()

  return {
    set(next) {
      state = {
        t: Math.min(data.seconds, Math.max(0, next.t || 0)),
        sigma: Math.max(0, next.sigma || 0),
        bias: Math.max(0, next.bias || 0)
      }
      pending = true
      schedule()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      sizes.disconnect()
      watcher.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('keydown', key)
      for (const item of disposables) item.dispose()
      layer.replaceChildren()
      renderer.dispose()
      void pending
    }
  }
}
