// One canvas, one renderer, any number of sets. A set is a small theatre scene:
// it builds its own objects and moves them for a given progress. The stage picks
// the set, keeps time, reads the pointer, draws and sleeps when nothing changes.

import * as THREE from 'three'
import { prepareAir } from './air.ts'
import { createFinish, defaultLook, type Look } from './finish.ts'
import { createHaze, type HazeOptions } from './haze.ts'
import { shadowType } from './lamps.ts'
import { approach, type Quality } from './palette.ts'
import { lean } from '../../sim/phone.ts'

export interface Frame {
  /** Seconds the stage has been running and seconds since the last frame. Both stand still when `still` is true. */
  time: number
  dt: number
  /** Progress in beats. At i + 0.5 the text of beat i fills the screen: hold the picture there and change it around whole numbers. */
  p: number
  /** Eased pointer position, -1 to 1 from the middle, y up. On a phone it is how far the phone leans, where the browser tells. Zero with reduced motion. */
  pointer: { x: number; y: number }
  /** Size of the picture in CSS pixels. `compact` is true for upright phones. */
  width: number
  height: number
  aspect: number
  compact: boolean
  /** Reduced motion: compose a still for `p` with no motion of its own. */
  still: boolean
}
export interface SetContext {
  renderer: THREE.WebGLRenderer
  quality: Quality
  still: boolean
  /** Ask for another frame after changing something outside `update`. */
  wake(): void
  /** Lets the page answer the reader before the next heavy step. A set that takes longer than about 50 ms to build should await it between its parts. */
  pause(): Promise<void>
}
export interface StageSet {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  look?: Partial<Look>
  /** Makes the beams of the lamps visible. Ignored on low quality. */
  haze?: HazeOptions
  /** Pose everything for this frame. The stage sets camera.aspect before the call. */
  update(frame: Frame): void
  /** Extra passes before the main one, such as floor.reflect. */
  before?(renderer: THREE.WebGLRenderer): void
  /** True while the set moves by itself. Without it the stage sleeps until something changes. */
  busy?(): boolean
  dispose(): void
}
export type CreateSet = (context: SetContext) => StageSet | Promise<StageSet>
export interface ScreenPoint { x: number; y: number; visible: boolean }

export interface StageOptions {
  canvas: HTMLCanvasElement
  /** From `openContext`. Without it the stage opens one itself and throws where that fails. */
  context?: WebGL2RenderingContext
  still: boolean
  quality?: Quality
  /** Called with the name of the set once its first frame is on screen. */
  onShow?(name: string): void
  /** Called each time a set has been built. */
  onBuilt?(name: string, set: StageSet): void
  /** Called after each frame, for labels that follow the picture. */
  onFrame?(name: string, frame: Frame): void
  onLost?(): void
}
export interface Stage {
  /** Registers a set. It is loaded and built the first time it is needed. */
  add(name: string, load: () => Promise<CreateSet>): void
  /** Builds a set ahead of time. */
  prepare(name: string): Promise<StageSet | undefined>
  /** Puts a set on stage at progress p. `level` dims the whole picture, 0 is black. */
  cue(name: string, p: number, level?: number): void
  get(name: string): StageSet | undefined
  wake(): void
  setActive(on: boolean): void
  /** Where a point of the current set appears, in CSS pixels from the top left of the canvas. */
  project(point: THREE.Vector3): ScreenPoint
  readonly renderer: THREE.WebGLRenderer
  dispose(): void
}

/** The drawing context of a canvas, or null where the browser has none to give. The first one on a page takes a moment, so ask only once. */
export const openContext = (canvas: HTMLCanvasElement) =>
  canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
const pause = () => {
  const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } }
  return scheduler?.yield?.() ?? new Promise<void>(resolve => { setTimeout(resolve) })
}
export const pickQuality = (): Quality =>
  matchMedia('(max-width: 760px), (pointer: coarse)').matches || (navigator.hardwareConcurrency || 4) <= 4 ? 'low' : 'high'

/** What draws the picture: a graphics card, graphics that share memory with the processor, or the processor alone. */
function drawnBy(renderer: THREE.WebGLRenderer): 'card' | 'shared' | 'processor' {
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(name)) return 'processor'
  return /intel|iris|radeon(\(tm\))? (vega )?(\d+m? )?graphics/i.test(name) && !/arc/i.test(name) ? 'shared' : 'card'
}
/** A phone that leans this far from the way it is usually held counts as a pointer at the edge, in degrees. */
const LEAN = 24
/** Pixels drawn per frame at most. Larger screens get a slightly softer picture instead of a slower one. */
const BUDGET = { card: 3.1e6, shared: 1.5e6, processor: 0.3e6 }

export function createStage(options: StageOptions): Stage {
  const { canvas, still } = options
  const context = options.context ?? openContext(canvas)
  if (!context) throw Error('This browser has no WebGL.')
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: false, alpha: false })
  // Asking a shader for its messages waits for the compiler and blocks the page, so only the dev server does it.
  renderer.debug.checkShaderErrors = import.meta.env.DEV
  const means = drawnBy(renderer)
  const quality = options.quality ?? (means === 'processor' ? 'low' : pickQuality())
  const budget = Math.min(BUDGET[means], quality === 'low' ? 1.25e6 : Infinity)
  renderer.setClearColor(0x000000, 1)
  renderer.toneMapping = THREE.NoToneMapping
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = shadowType(quality)
  renderer.info.autoReset = false
  const finish = createFinish(renderer, quality === 'high' ? 4 : 2, quality === 'high')
  const haze = quality === 'high' ? createHaze(renderer) : null
  const reflections = prepareAir(renderer).catch(() => undefined)

  interface Entry { load: () => Promise<CreateSet>; set?: StageSet; building?: Promise<StageSet | undefined>; shown: boolean }
  const entries = new Map<string, Entry>()
  let current = '', drawn = '', progress = 0, level = 1
  let active = false, disposed = false, frameId = 0, awake = 0, previous = 0, time = 0
  let width = 1, height = 1, scale = 1, slow = 0
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  const frame: Frame = { time: 0, dt: 0, p: 0, pointer, width, height, aspect: 1, compact: false, still }

  const wake = () => {
    awake = Math.max(awake, 2)
    if (active && !frameId && !disposed) { previous = 0; frameId = requestAnimationFrame(tick) }
  }
  const setting: SetContext = { renderer, quality, still, wake, pause }

  function resize() {
    width = Math.max(1, canvas.clientWidth); height = Math.max(1, canvas.clientHeight)
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(budget / (width * height))) * scale
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    finish.resize(Math.round(width * ratio), Math.round(height * ratio))
    haze?.resize(Math.round(width * ratio), Math.round(height * ratio))
    Object.assign(frame, { width, height, aspect: width / height, compact: width < 760 && height > width })
    wake()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)

  const onPointer = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || still) return
    const box = canvas.getBoundingClientRect()
    pointer.tx = THREE.MathUtils.clamp(((event.clientX - box.left) / box.width) * 2 - 1, -1, 1)
    pointer.ty = THREE.MathUtils.clamp(1 - ((event.clientY - box.top) / box.height) * 2, -1, 1)
    wake()
  }
  addEventListener('pointermove', onPointer, { passive: true })

  /** A phone has no pointer, but it knows how it is held. The middle follows the hand slowly, so that any grip becomes the straight one. */
  let grip: { right: number; away: number; at: number } | undefined
  const onLean = ({ beta, gamma, timeStamp }: DeviceOrientationEvent) => {
    if (beta === null || gamma === null) return
    const { right, away } = lean(beta, gamma, screen.orientation?.angle)
    // The far edge can swing over the top, from 180 degrees to -180.
    const round = (angle: number) => angle - 360 * Math.round(angle / 360)
    grip ??= { right, away, at: timeStamp }
    const follow = 1 - Math.exp(-Math.min(0.1, (timeStamp - grip.at) / 1000) / 5)
    grip = { right: grip.right + (right - grip.right) * follow, away: grip.away + round(away - grip.away) * follow, at: timeStamp }
    const x = THREE.MathUtils.clamp((right - grip.right) / LEAN, -1, 1), y = THREE.MathUtils.clamp(round(away - grip.away) / LEAN, -1, 1)
    // A hand is never quite still. Its trembling does not keep the picture awake.
    if (Math.abs(x - pointer.tx) + Math.abs(y - pointer.ty) < 0.04) return
    pointer.tx = x; pointer.ty = y
    wake()
  }
  if (!still && matchMedia('(pointer: coarse)').matches) addEventListener('deviceorientation', onLean)

  async function build(name: string): Promise<StageSet | undefined> {
    const entry = entries.get(name)
    if (!entry || entry.set) return entry?.set
    entry.building ??= (async () => {
      const [create] = await Promise.all([entry.load(), reflections])
      await pause()
      if (disposed) return undefined
      const set = await create(setting)
      if (disposed) { set.dispose(); return undefined }
      await Promise.race([renderer.compileAsync(set.scene, set.camera), new Promise(resolve => setTimeout(resolve, 5000))]).catch(() => undefined)
      entry.set = set
      options.onBuilt?.(name, set)
      wake()
      return set
    })()
    return entry.building
  }

  /** Shadow maps are large. A set gives them back when it leaves the stage and gets new ones on its return. */
  function release(name: string) {
    entries.get(name)?.set?.scene.traverse(object => {
      const shadow = (object as THREE.SpotLight).shadow
      if (!shadow?.map) return
      shadow.map.depthTexture?.dispose()
      shadow.map.dispose()
      shadow.map = null
    })
  }

  function tick(now: number) {
    frameId = 0
    if (!active || disposed) return
    const dt = previous ? Math.min(0.05, (now - previous) / 1000) : 1 / 60
    previous = now
    pointer.x = approach(pointer.x, pointer.tx, 5, dt)
    pointer.y = approach(pointer.y, pointer.ty, 5, dt)
    const settling = Math.abs(pointer.tx - pointer.x) + Math.abs(pointer.ty - pointer.y) > 0.002
    const entry = entries.get(current), set = entry?.set
    let moving = settling
    if (set && level > 0.003) {
      if (drawn !== current) { if (drawn) release(drawn); drawn = current }
      if (!still) time += dt
      Object.assign(frame, { time, dt: still ? 0 : dt, p: progress })
      set.camera.aspect = frame.aspect
      set.update(frame)
      set.camera.updateProjectionMatrix()
      renderer.info.reset()
      renderer.shadowMap.autoUpdate = true
      set.before?.(renderer)
      renderer.setRenderTarget(finish.picture)
      renderer.render(set.scene, set.camera)
      const misty = haze && set.haze && set.haze.density > 0
      if (misty) haze.draw(set.haze!, set.camera, finish.picture.depthTexture!, time)
      finish.develop({ ...defaultLook, ...set.look }, level, still ? 0 : time, misty ? haze.texture : null)
      if (!entry!.shown) { entry!.shown = true; options.onShow?.(current) }
      options.onFrame?.(current, frame)
      moving ||= !still && Boolean(set.busy?.())
    } else {
      renderer.setRenderTarget(null)
      renderer.clear()
    }
    // Trade sharpness for smoothness when frames stay slow.
    if (moving && dt > 0.03) { if (++slow > 40 && scale > 0.6) { scale -= 0.15; slow = 0; resize() } } else slow = Math.max(0, slow - 1)
    awake = moving ? 2 : awake - 1
    if (awake > 0) frameId = requestAnimationFrame(tick)
  }

  const lost = (event: Event) => { event.preventDefault(); active = false; cancelAnimationFrame(frameId); frameId = 0; options.onLost?.() }
  canvas.addEventListener('webglcontextlost', lost)
  resize()

  const projected = new THREE.Vector3()
  return {
    renderer, wake, prepare: build,
    add(name, load) { entries.set(name, { load, shown: false }) },
    get: name => entries.get(name)?.set,
    cue(name, p, next = 1) {
      if (name === current && p === progress && next === level) return
      current = name; progress = p; level = next
      void build(name)
      wake()
    },
    setActive(on) {
      if (on === active) return
      active = on
      if (on) wake()
      else { cancelAnimationFrame(frameId); frameId = 0 }
    },
    project(point) {
      const camera = entries.get(current)?.set?.camera
      if (!camera) return { x: 0, y: 0, visible: false }
      projected.copy(point).project(camera)
      return { x: (projected.x * 0.5 + 0.5) * width, y: (0.5 - projected.y * 0.5) * height, visible: projected.z > -1 && projected.z < 1 }
    },
    dispose() {
      disposed = true; active = false
      cancelAnimationFrame(frameId)
      observer.disconnect()
      removeEventListener('pointermove', onPointer)
      removeEventListener('deviceorientation', onLean)
      canvas.removeEventListener('webglcontextlost', lost)
      for (const entry of entries.values()) entry.set?.dispose()
      finish.dispose()
      haze?.dispose()
      renderer.dispose()
    }
  }
}
