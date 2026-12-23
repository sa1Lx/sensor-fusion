// The last set: the car in the dark, with a narrow spot on each planned sensor.
// Choosing a sensor leaves only its own spot on and takes the camera to a place
// from which nothing on the car hides it. At the end of the page both lamps come
// round to the front and the whole car stands in white light. The lamps and the
// reflections turn with the camera, so blue stays on the left of the picture and
// yellow on the right from every side of the car.

import * as THREE from 'three'
import { buildCarModel, type SensorKey } from '../car/model.ts'
import { createAir } from '../rig/air.ts'
import { createFloor } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { BLUE, CONCRETE, WHITE, YELLOW, clamp, lerp, ramp } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'

export type { SensorKey } from '../car/model.ts'

export interface MapSet extends StageSet {
  /** Travels to a sensor, or back to the whole car. */
  choose(key: SensorKey | null): void
  /** Makes the bodywork translucent. */
  xray(on: boolean): void
  /** The pointer takes hold of the car, or lets go with a speed in radians per second. */
  grab(on: boolean, speed?: number): void
  /** Turns the view by hand. Angles in radians. */
  turn(azimuth: number, elevation: number): void
  reset(): void
  /** The strip of the window that stays free when the page has run out, as fractions from the top. The last picture fits into it. */
  room(top: number, bottom: number): void
  /** Position of a sensor in the set. */
  point(key: SensorKey): THREE.Vector3
  /** Brightness of the spot on a sensor in the wide view, 0 to 1. The marks in the page follow it. */
  shown(key: SensorKey): number
}

const rad = THREE.MathUtils.degToRad
/** Near over far of a shadow camera. The soft shadows of the rig rely on this ratio. */
const RATIO = 0.05
/** Angle of view in degrees. */
const LENS = 26
/** Where the car stands on the apron: the middle of a row of slabs, in a puddle that is larger than the light of both lamps. */
const SPOT = new THREE.Vector3(23.5, 15.75, 0)
/** Distance of the pin spots from their sensors in metres. */
const HEIGHT = 5

/** Degrees around the car, 0 ahead of the nose and 90 on its left, and degrees above the ground. */
type Direction = [around: number, up: number]
const towards = ([around, up]: Direction) => new THREE.Vector3(Math.cos(rad(around)) * Math.cos(rad(up)), Math.sin(rad(around)) * Math.cos(rad(up)), Math.sin(rad(up)))

/** The side the camera looks from, its distance in metres and its lens. A longer lens keeps the camera out of the bodywork. */
interface View { from: Direction; distance: number; lens?: number }
/** The whole car. Here the distance is a multiple of the length of the car. */
const HOME: View = { from: [47, 13], distance: 2.25 }
/** Degrees to either side while nobody touches the car. The nose stays on the side of the words. */
const SWAY = { wide: 23, close: 4 }
/** On its way to another view the camera rises by up to this much, so it flies over the car and not through it. */
const CLIMB = 1
/** Up close parts of the car stand all around the camera, so by hand it only leans this far, in degrees. */
interface Lean { around: [number, number]; up: [number, number] }
const LEAN: Lean = { around: [-14, 14], up: [-7, 9] }

/** The dark part. Both lamps stand low behind the car and draw its outline: degrees above the ground, half angle of
    the beam, and for each lamp the degrees to its side of the camera and the level. The yellow one swings with the
    view, because the car is close to a box: its light has to run along a side and not land on it. `hall` tips the
    reflections until their two coloured panels stand behind the car, the yellow one `panel` degrees from the camera,
    and `shine` is their strength. */
const RIM = { elevation: 13, beam: 8, blue: { azimuth: 157, level: 3 }, yellow: { azimuth: 130, level: 1.8, swing: 25 }, hall: -118, panel: 127, shine: 1.4 }
/** Level of both lamps close to a sensor. The white spot is the subject there and the lamps only trace the parts around it. */
const NEAR = 0.18
/** The first picture of the ending, in degrees. The camera stands at the side of the car and the lamps close to the camera,
    so that both of them reach the paint. */
const SIDE = { azimuth: 70, elevation: 14, lamps: 42 }
/** The ending. Each lamp draws a circle on the floor, blue on the left and yellow on the right, and the car
    stands where they overlap. Radius of a circle, half the space between the two middles, and the height of the
    lamps in degrees, their distance and the half angle of their beams. */
const POOL = { radius: 3, half: 1.2, elevation: 34, distance: 12.5, beam: 15 }
/** Length of the empty beat at the end of the act in windows, as set in map.css. */
const LAST = 1.5
/** The IMU lies on the floor of the car, where a front wheel can hide it. From afar its flag stands in the opening of the cockpit, this many metres above it. */
const OPENING = 0.42
/** Radians per second of the wheel whose sensor is on show. Slow enough to see each tooth pass the pickup. */
const ROLL = 0.42

interface Sensor {
  /** The camera up close. From here no part of the car hides the sensor. `lean` is for a view with less room around it. */
  view: View
  lean?: Lean
  /** The side the spot shines from: over the whole car, and up close, where it falls across the sensor from one side. Nothing stands in its way either. */
  above: Direction
  aslant: Direction
  /** Radius of the light on the sensor in metres, in the wide view and up close. */
  wide: number
  close: number
  /** Level of the light in the wide view, where it lands on black paint, and up close, where it lands on bright metal. */
  dim: number
  full: number
  /** Strength of the reflections up close, and how far they are tipped if not as in the wide view. */
  shine: number
  hall?: number
}
const SENSORS: Record<SensorKey, Sensor> = {
  'wheel-speed': { view: { from: [-35, 38], distance: 0.7, lens: 24 }, lean: { around: [-2, 18], up: [-2, 8] }, above: [-68, 72], aslant: [-75, 58], wide: 0.4, close: 0.32, dim: 1, full: 1.9, shine: 0.7, hall: -60 },
  'load-cell': { view: { from: [-54, 17], distance: 0.95 }, above: [27, 77], aslant: [-112, 42], wide: 0.34, close: 0.42, dim: 2.5, full: 1.5, shine: 0.7 },
  imu: { view: { from: [134, 63], distance: 1.35, lens: 13 }, above: [90, 84], aslant: [90, 62], wide: 0.3, close: 0.25, dim: 2.5, full: 0.85, shine: 0.4 },
  'suspension-travel': { view: { from: [166, 30], distance: 0.86 }, above: [-174, 47], aslant: [-150, 52], wide: 0.2, close: 0.28, dim: 2.5, full: 1.3, shine: 0.6, hall: 0 }
}
const KEYS = Object.keys(SENSORS) as SensorKey[]

/** A value that follows its goal like a well damped spring: it starts and stops softly and can change its mind on the way. */
class Follow {
  speed = 0
  constructor(public value: number) {}
  step(goal: number, time: number, dt: number) {
    if (dt <= 0) return
    const w = 2 / time, x = w * dt, fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
    const gap = this.value - goal, push = (this.speed + w * gap) * dt
    this.speed = (this.speed - w * push) * fade
    this.value = goal + (gap + push) * fade
  }
  set(value: number) { this.value = value; this.speed = 0 }
}

/** The angle equal to `angle` that lies closest to `near`. */
const closest = (angle: number, near: number) => near + Math.atan2(Math.sin(angle - near), Math.cos(angle - near))

/** Framing shutters in front of the two lamps. Closed, they leave a slit as high as the car, so the light
    draws its edges and passes over the floor. Open, they give a beam that lands on the floor as a true circle,
    although it arrives at an angle. */
function createShutters() {
  const size = 128
  const { radius, elevation, distance, beam } = POOL
  const sin = Math.sin(rad(elevation)), cos = Math.cos(rad(elevation)), slope = Math.tan(rad(beam))
  /** Distance from the middle of the circle to the place where the light through this part of the lens meets the floor. */
  const landing = (x: number, y: number) => {
    const fall = sin - slope * y * cos
    if (fall < 0.01) return Infinity
    const s = distance * sin / fall
    return Math.hypot(s * (cos + slope * y * sin) - distance * cos, s * slope * x)
  }
  const pixels = new Uint8Array(size * size * 4).fill(255)
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  let drawn = -1
  const edge = (x: number, a: number, b: number) => ramp(x, a, b)
  return {
    texture,
    open(amount: number) {
      if (Math.abs(amount - drawn) < 0.004) return
      drawn = amount
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const x = (i + 0.5) / size * 2 - 1, y = (j + 0.5) / size * 2 - 1
        const slit = edge(x, -0.96, -0.7) * (1 - edge(x, 0.7, 0.96)) * edge(y, -0.24, -0.1) * (1 - edge(y, 0.3, 0.44))
        const full = 1 - edge(landing(x, y), radius - 0.09, radius + 0.09)
        const value = Math.round(255 * lerp(slit, full, amount)), k = (j * size + i) * 4
        pixels[k] = pixels[k + 1] = pixels[k + 2] = value
      }
      texture.needsUpdate = true
    }
  }
}

/** Light that passes the white part of a slide. The figure on it is brighter and has the colour of a lamp. */
const PLAIN = 0.4
/** A slide in front of a spot. `figure` says how much of the colour is at a point, from -1 to 1 across the light. */
function createSlide(colour: THREE.Color, figure: (x: number, y: number) => number) {
  const size = 512, pixels = new Uint8Array(size * size * 4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const amount = clamp(figure((i + 0.5) / size * 2 - 1, (j + 0.5) / size * 2 - 1), 0, 1)
    pixels.set([colour.r, colour.g, colour.b, 1].map(part => Math.round(255 * lerp(PLAIN, part, amount))), (j * size + i) * 4)
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** A sheet just above the floor that only the two lamps can see. It keeps their light off the concrete while the car
    stands in the dark, and opens from the middle. The spots shine through it. */
function createIris() {
  const turns = 96, height = 0.06, far = 60
  const places = new Float32Array((turns + 1) * 6), index: number[] = []
  for (let i = 0; i < turns; i++) index.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2)
  const geometry = new THREE.BufferGeometry(), position = new THREE.BufferAttribute(places, 3)
  geometry.setAttribute('position', position)
  geometry.setIndex(index)
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.castShadow = true
  mesh.frustumCulled = false
  mesh.layers.set(2)
  let drawn = -1
  return {
    mesh,
    open(radius: number) {
      if (Math.abs(radius - drawn) < 0.004) return
      drawn = radius
      for (let i = 0; i <= turns; i++) {
        const x = Math.cos(i / turns * Math.PI * 2), y = Math.sin(i / turns * Math.PI * 2)
        places.set([x * radius, y * radius, height, x * far, y * far, height], i * 6)
      }
      position.needsUpdate = true
    },
    dispose() { geometry.dispose(); material.dispose() }
  }
}

/** The beam of a pin spot in damp air: a thin sheet that always turns its face to the camera. */
function createShaft(from: THREE.Vector3, to: THREE.Vector3) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  const material = new THREE.ShaderMaterial({
    uniforms: { uFrom: { value: from }, uTo: { value: to }, uWidth: { value: 0.3 }, uLevel: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      uniform vec3 uFrom, uTo; uniform float uWidth;
      varying vec2 vAt; varying vec3 vWorld;
      void main() {
        vec3 centre = mix(uFrom, uTo, position.y);
        vec3 side = normalize(cross(normalize(uTo - uFrom), normalize(cameraPosition - centre)));
        vWorld = centre + side * position.x * uWidth * (0.12 + 0.88 * position.y);
        vAt = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uLevel, uTime, uWidth;
      varying vec2 vAt; varying vec3 vWorld;
      void main() {
        float across = max(0.0, 1.0 - vAt.x * vAt.x);
        float haze = 0.85 + 0.15 * sin(vWorld.z * 3.1 + vWorld.x * 2.0 - uTime * 0.35) * sin(vWorld.z * 1.3 - vWorld.y * 1.7 + uTime * 0.21);
        float along = smoothstep(1.0, 0.86, vAt.y) / (0.35 + vAt.y);
        gl_FragColor = vec4(vec3(across * across * across * haze * along * uLevel), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return { mesh, uniforms: material.uniforms, dispose() { geometry.dispose(); material.dispose() } }
}

export const create = async ({ renderer, quality, still, wake, pause }: SetContext): Promise<MapSet> => {
  const fine = quality === 'high'
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(LENS, 1, 0.08, 90)
  const air = createAir(renderer, { top: 0.5, rim: 0.5 })
  scene.environment = air.texture
  await pause()

  const floor = createFloor({ size: 90, quality, joints: 4.5, wet: 0.9 })
  floor.mesh.position.copy(SPOT)
  // The floor shows light from the lamps and the spots and a mirror image of the car. The hall around it stays black.
  floor.mesh.material.envMap = air.texture
  floor.mesh.material.envMapIntensity = 0
  scene.add(floor.mesh)
  const lamps = createLamps(quality, { distance: 15 }, { distance: 15 }, { beam: 24, radius: 0.2, shadow: fine ? 2048 : 1024 })
  const shutters = createShutters()
  for (const { light } of [lamps.blue, lamps.yellow]) {
    light.map = shutters.texture
    light.shadow.camera.layers.enable(2)
  }
  const iris = createIris()
  iris.mesh.position.copy(SPOT)
  scene.add(iris.mesh)
  scene.add(lamps.group)
  await pause()

  const car = await buildCarModel(!fine, pause)
  car.root.position.copy(SPOT)
  scene.add(car.root)
  car.root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(car.root), size = box.getSize(new THREE.Vector3())
  /** Length of the car, and the point the camera looks at: over the middle of the car, a little below half its height. */
  const span = Math.hypot(size.x, size.y)
  const centre = box.getCenter(new THREE.Vector3()).setZ(size.z * 0.32)
  const points = Object.fromEntries(KEYS.map(key => [key, car.anchors[key].getWorldPosition(new THREE.Vector3())])) as Record<SensorKey, THREE.Vector3>
  const wheel = car.wheels.fl.spin
  await pause()

  // Everything that is not bodywork also lives on layer 1. In the x-ray view the spots draw
  // their shadows from that layer, so their light reaches the parts inside the car.
  const skin = new Set(car.shell.map(part => part.material))
  // Brackets and bolts of the front wing. Once the wing is glass they would float in front of the car, so they go with it.
  const loose: THREE.Object3D[] = []
  car.root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    const list: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material]
    if (list.some(material => skin.has(material))) return
    object.layers.enable(1)
    if (object.parent?.name === 'front wing') loose.push(object)
  })
  for (const { material } of car.shell) material.forceSinglePass = true

  // The light on the wheel carries a yellow dot where the pickup looks, so each tooth lights up as it passes. The light on
  // the IMU throws a blue cross along the two level axes of the car. It comes exactly from the side to lie straight.
  const slides: Partial<Record<SensorKey, THREE.Texture>> = {
    'wheel-speed': createSlide(YELLOW, (x, y) => 1 - ramp(Math.hypot(x, y), 0.03, 0.045)),
    imu: createSlide(BLUE, (x, y) => (1 - ramp(Math.min(Math.abs(x), Math.abs(y)), 0.004, 0.009)) * (1 - ramp(Math.hypot(x, y), 0.55, 0.95)))
  }
  const pins = KEYS.map(key => {
    const { above, aslant, wide, close, dim, full } = SENSORS[key], slide = slides[key]
    const light = new THREE.SpotLight(WHITE.clone(), 0, 0, Math.atan(Math.max(wide, close) / HEIGHT), 0.35, 2)
    const from = towards(above), to = towards(aslant)
    light.position.copy(from).multiplyScalar(HEIGHT).add(points[key])
    light.target.position.copy(points[key])
    light.castShadow = true
    if (slide) light.map = slide
    const { shadow } = light
    shadow.mapSize.setScalar(fine ? 1024 : 512)
    shadow.camera.far = HEIGHT * 1.5
    shadow.camera.near = shadow.camera.far * RATIO
    shadow.normalBias = 0.004
    shadow.bias = -0.0006
    // The car stands still, so a shadow is drawn once and again only while something in its light moves.
    shadow.autoUpdate = false
    shadow.needsUpdate = true
    const end = new THREE.Vector3(), shaft = createShaft(light.position, end)
    scene.add(light, light.target, shaft.mesh)
    return { key, light, shaft, end, from, to, wide, close, dim, full, gain: slide ? 1 / PLAIN : 1, level: new Follow(0), lean: new Follow(0), at: -1 }
  })

  // Where the view is, and where the reader wants it. Angles in radians.
  const now = {
    azimuth: new Follow(rad(HOME.from[0])), elevation: new Follow(rad(HOME.from[1])), distance: new Follow(Math.log(HOME.distance)),
    x: new Follow(centre.x), y: new Follow(centre.y), z: new Follow(centre.z), aside: new Follow(0), below: new Follow(0), rise: new Follow(0), lens: new Follow(LENS)
  }
  // `base` is where the view came to rest, and `turned` the angle the idle sway swings around.
  const goal = { azimuth: 0, elevation: rad(HOME.from[1]), base: rad(HOME.from[0]), turned: rad(HOME.from[0]), swing: 0 }
  let chosen: SensorKey | null = null, asked = false
  let held = false, travels = false, spin = 0, rest = 0, placed = false
  const glass = new Follow(0), beside = new Follow(0), shine = new Follow(RIM.shine), tip = new Follow(RIM.hall), roll = new Follow(0)
  let open = false, resting = false, turn = 0, mirrored = true, glare = 1
  const target = new THREE.Vector3(), raised = new THREE.Vector3(), strip = { top: 0.07, bottom: 0.4 }
  const cues = KEYS.map(() => 0)
  const look = { exposure: 1, glow: 0.4, vignette: 0.3 }
  const haze = { lamps, density: 0 }
  const dry = CONCRETE.clone().multiplyScalar(1.5)

  /** Turns the bodywork into glass. Close to a sensor the glass is thinner still, so its painted shapes do not lie over the picture. */
  function fade(amount: number, near = 0) {
    const through = amount > 0.002
    for (const { material, opacity } of car.shell) {
      if (material.transparent !== through) { material.transparent = through; material.depthWrite = !through; material.needsUpdate = true }
      material.opacity = lerp(1, opacity * lerp(1, 0.5, near), amount)
    }
    // Half way through the change the spots start to shine through the skin.
    const inside = amount > 0.5
    if (inside !== open) {
      open = inside
      for (const part of loose) part.visible = !open
      for (const { light: { shadow } } of pins) { shadow.camera.layers.set(open ? 1 : 0); shadow.needsUpdate = true }
    }
    for (const { light } of pins) light.shadow.intensity = clamp(Math.abs(amount - 0.5) * 4, 0, 1)
  }

  // Glass and paint are different programs. Preparing the glass now saves a pause at the first x-ray.
  fade(1)
  renderer.compile(scene, camera)
  fade(0)
  await pause()

  /** Heads for a view by the shorter way round. */
  function face({ from }: View) {
    spin = 0; rest = 0; goal.swing = 0; travels = true
    goal.base = goal.turned = closest(rad(from[0]), now.azimuth.value)
    goal.elevation = rad(from[1])
  }
  /** Turns the goal by hand or by a push. */
  function lead(azimuth: number, elevation: number) {
    goal.turned += azimuth; goal.elevation += elevation
    if (chosen) {
      const { view, lean = LEAN } = SENSORS[chosen]
      goal.turned = clamp(goal.turned, goal.base + rad(lean.around[0]), goal.base + rad(lean.around[1]))
      goal.elevation = clamp(goal.elevation, rad(view.from[1] + lean.up[0]), rad(view.from[1] + lean.up[1]))
    } else goal.elevation = clamp(goal.elevation, rad(4), rad(58))
  }

  return {
    scene, camera, look, haze,
    busy: () => !resting,
    update({ time, dt, p, pointer, width, aspect }) {
      // In a narrow or upright window the car stands above the list, otherwise beside it. map.css splits at the same point.
      const upright = width <= 760 || aspect < 1
      const end = ramp(p, 0.72, 1.04)
      // Then a crane lifts the camera until the two circles of light and the car make one figure.
      const crane = ramp(p, 1.06, 1.5)
      resting = end === 1
      const wanted = end < 0.5 ? chosen : null

      // What is left of a push, and a slow sway once nothing has happened for a while.
      rest = held ? 0 : rest + dt
      if (!held && Math.abs(spin) > 0.001) { lead(spin * dt, 0); spin *= Math.exp(-3 * dt) }
      if (!still) goal.swing += dt * ramp(rest, 1.2, 4) * (wanted ? 0.32 : 0.075) * (1 - end)
      goal.azimuth = goal.turned + rad(wanted ? SWAY.close : SWAY.wide) * Math.sin(goal.swing)

      // The part of the width that the list leaves free. The car fills it and stands in its middle.
      const free = clamp(0.956 - 488 / width, 0.36, 0.72)
      const wide = span * (upright ? Math.max(3.1, 2.2 / aspect) : Math.max(HOME.distance, 2.2 / (free * aspect)))
      const distance = wanted ? SENSORS[wanted].view.distance * (upright ? 1.5 : 1) : wide, lens = (wanted && SENSORS[wanted].view.lens) || LENS
      const at = wanted ? points[wanted] : centre, gloss = wanted ? SENSORS[wanted].shine : RIM.shine, hall = (wanted && SENSORS[wanted].hall) ?? RIM.hall
      const side = upright ? 0 : 0.47 - free / 2, drop = upright ? -0.2 : wanted ? 0 : 0.12
      const goals = { glass: asked ? 1 : 0, beside: wanted ? 1 : 0, roll: wanted === 'wheel-speed' ? ROLL : 0 }
      if (still || !placed) {
        placed = true
        now.azimuth.set(goal.azimuth); now.elevation.set(goal.elevation); now.distance.set(Math.log(distance))
        now.x.set(at.x); now.y.set(at.y); now.z.set(at.z)
        now.aside.set(side); now.below.set(drop); now.rise.set(0); now.lens.set(lens)
        travels = false
        glass.set(goals.glass); beside.set(goals.beside); shine.set(gloss); tip.set(hall)
      } else {
        const hand = held ? 0.09 : 0.62
        now.azimuth.step(goal.azimuth, hand, dt); now.elevation.step(goal.elevation, hand, dt)
        // Far from the next view the camera backs off and rises, so its path is an arc over the car and not a line through it.
        const left = Math.abs(goal.azimuth - now.azimuth.value) / 1.6 + Math.hypot(at.x - now.x.value, at.y - now.y.value) / 1.2
        if (held || left < 0.03) travels = false
        const away = wanted ? Math.min(1, left) : 0
        now.distance.step(Math.log(distance * (1 + 1.6 * away * away)), 0.62, dt); now.lens.step(lens, 0.62, dt)
        now.rise.step(travels ? CLIMB * ramp(left, 0, 1.2) : 0, 0.3, dt)
        now.x.step(at.x, 0.62, dt); now.y.step(at.y, 0.62, dt); now.z.step(at.z, 0.62, dt)
        now.aside.step(side, 0.62, dt); now.below.step(drop, 0.62, dt)
        glass.step(goals.glass, 0.4, dt); beside.step(goals.beside, 0.5, dt); shine.step(gloss, 0.5, dt); tip.step(hall, 0.6, dt)
        roll.step(goals.roll, 0.7, dt)
        wheel.rotation.y += roll.value * dt
      }

      // The ending shows the car from the side, and the crane turns its nose to the reader.
      const azimuth = lerp(now.azimuth.value, closest(rad(SIDE.azimuth), now.azimuth.value) - rad(SIDE.azimuth) * crane, end)
      // Then the end of the page rises over the picture. The camera backs off until the whole figure fits into the strip above it.
      const leave = clamp(1 - (2 - p) * LAST * 2, 0, 1)
      const elevation = lerp(now.elevation.value, rad(lerp(lerp(SIDE.elevation, 47, crane), 43, leave)), end)
      const show = upright ? lerp(span * 2.3, POOL.radius * 3.4, crane) / aspect : lerp(span * 2.6, POOL.radius * 4.5, crane) * Math.max(1, 1.55 / aspect)
      const frame = 2 * Math.tan(rad(LENS / 2))
      const far = Math.max(2 * POOL.radius * 0.73 / (0.84 * (strip.bottom - strip.top)), 2 * (POOL.radius + POOL.half) * 1.06 / aspect) / frame
      const reach = Math.exp(lerp(now.distance.value, lerp(Math.log(show), Math.log(far), leave), end))
      target.set(lerp(now.x.value, centre.x, end), lerp(now.y.value, centre.y, end), lerp(now.z.value, centre.z, end))
      camera.position.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation)).multiplyScalar(reach).add(target)
      camera.position.z += now.rise.value * (1 - end)
      camera.fov = lerp(now.lens.value, LENS, end)
      camera.lookAt(target)
      const aside = lerp(now.aside.value, 0, end), below = lerp(now.below.value, lerp(lerp(upright ? 0.17 : 0.05, 0.01, crane), (strip.top + strip.bottom) / 2 - 0.5, leave), end)
      camera.setViewOffset(1000 * aspect, 1000, -aside * 1000 * aspect, -below * 1000, 1000 * aspect, 1000)

      // Each shadow and the mirror image take about as long to draw as the picture. They take turns, and more often while the view moves fast.
      const near = clamp(beside.value, 0, 1), rolling = roll.value > 0.004
      const fast = end > 0 || Math.abs(now.azimuth.speed) > 0.25
      turn++
      const due = (every: number, phase: number) => still || turn % every === phase
      mirrored = fast || due(rolling ? 4 : 2, rolling ? 3 : 1)

      // Light from behind while the car is dark. At the end the lamps come round to the front.
      const facing = THREE.MathUtils.radToDeg(azimuth), dawn = ramp(p, 0, 0.16) * lerp(1, NEAR, near)
      const place = (lamp: Lamp, side: number, behind: number, level: number) => {
        lamp.pose.level = lerp(level, 4.4, end) * dawn
        // A lamp moves only when its shadow is drawn again, so that the two always belong together.
        const { light } = lamp, late = side > 0 ? 1 : 0
        const moves = !light.shadow.map || (fast ? due(2, late) : rolling ? due(8, 1 + late * 4) : due(4, late * 2))
        if (moves) {
          lamp.pose.azimuth = facing + side * lerp(behind, lerp(SIDE.lamps, 58, crane), end) + pointer.x * lerp(6, 12, end)
          lamp.pose.elevation = lerp(RIM.elevation, POOL.elevation, end)
          lamp.pose.distance = lerp(15, POOL.distance, end)
          light.angle = rad(lerp(RIM.beam, POOL.beam, end))
          const lean = side * POOL.half * end
          lamp.target.set(-Math.sin(azimuth) * lean, Math.cos(azimuth) * lean, lerp(0.5, 0, end)).add(SPOT)
          // The sheet over the floor is close to it, so it needs a finer comparison than the car in full light.
          light.shadow.bias = lerp(-0.00012, -0.0006, end)
          light.shadow.normalBias = lerp(0.006, 0.02, end)
        }
        lamp.aim()
        light.shadow.autoUpdate = false
        light.shadow.needsUpdate = moves
      }
      place(lamps.blue, -1, RIM.blue.azimuth, RIM.blue.level)
      // From some angles the long flat side of the car throws the yellow lamp or its panel straight at the camera. They go down there.
      const flash = (behind: number) => Math.exp(-((Math.asin(Math.abs(Math.sin(2 * azimuth + rad(behind)))) / rad(22)) ** 2))
      const swung = RIM.yellow.azimuth - RIM.yellow.swing * Math.sin(4 * azimuth - Math.PI)
      place(lamps.yellow, 1, swung, RIM.yellow.level * (1 - 0.72 * flash(swung)))
      glare = lerp(0.5, 0.3, end)
      shutters.open(end)
      iris.open(8 * ramp(end, 0, 0.7))
      floor.mesh.material.color.lerpColors(CONCRETE, dry, end)
      haze.density = 0.0012 * end * (1 - crane)
      look.exposure = lerp(1, 1.05, end); look.glow = lerp(0.4, 0.5, end); look.vignette = lerp(0.3, 0.42, end)
      // With the lamps the two panels of the hall swing from behind the car over the top to the front.
      scene.environmentRotation.set(rad(tip.value) * (1 - end), 0, azimuth + Math.PI / 2, 'ZYX')
      scene.environmentIntensity = lerp(shine.value * ramp(p, 0, 0.16) * (1 - 0.6 * flash(RIM.panel) * (1 - near)), 0.4, end)

      fade(glass.value * (1 - end), near)
      pins.forEach((pin, i) => {
        const cue = cues[i] = ramp(p, 0.12 + i * 0.055, 0.17 + i * 0.055) * (1 - ramp(p, 0.76, 0.96))
        const own = wanted === pin.key, level = own ? pin.full : wanted ? 0 : pin.dim
        if (still) { pin.level.set(level); pin.lean.set(own ? 1 : 0) }
        else { pin.level.step(level, own ? 0.5 : 0.22, dt); pin.lean.step(own ? 1 : 0, 0.6, dt) }
        const { light, shaft } = pin, { shadow } = light
        if (Math.abs(pin.lean.value - pin.at) > 0.002) {
          pin.at = pin.lean.value
          const radius = lerp(pin.wide, pin.close, pin.at)
          light.position.lerpVectors(pin.from, pin.to, pin.at).setLength(HEIGHT).add(points[pin.key])
          light.angle = Math.atan(radius / HEIGHT)
          pin.end.copy(light.position).lerp(points[pin.key], 1.06)
          shaft.uniforms.uWidth.value = radius
          // A small source. A larger one breaks the shadow of a thin cable into dots.
          shadow.radius = fine ? 0.01 / (2 * shadow.camera.near * radius / HEIGHT) : 2
          shadow.needsUpdate = true
        }
        // The stage takes the shadow maps back when another set comes on.
        if (!shadow.map || (own && rolling && due(2, 0))) shadow.needsUpdate = true
        const power = Math.max(0, pin.level.value) * cue
        light.intensity = power * pin.gain * 9 * HEIGHT * HEIGHT
        shaft.uniforms.uLevel.value = power * 0.02
        shaft.uniforms.uTime.value = still ? 0 : time
      })
    },
    before(r) {
      if (!mirrored) return
      // Seen from below, the sides of the car throw the lamps and their panels straight into the mirror. Both are
      // dimmed for it, so that the image in the puddle stays darker than the car.
      const lights = [lamps.blue.light, lamps.yellow.light], levels = lights.map(light => light.intensity), shone = scene.environmentIntensity
      for (const light of lights) light.intensity *= glare
      scene.environmentIntensity *= glare
      floor.reflect(r, scene, camera)
      lights.forEach((light, i) => { light.intensity = levels[i] })
      scene.environmentIntensity = shone
    },
    choose(key) {
      if (key === chosen) return
      chosen = key
      face(key ? SENSORS[key].view : HOME)
      wake()
    },
    xray(on) { asked = on; wake() },
    grab(on, speed = 0) { held = on; rest = 0; spin = clamp(speed, -4, 4); wake() },
    turn(azimuth, elevation) { rest = 0; spin = 0; lead(azimuth, elevation); wake() },
    reset() {
      chosen = null; asked = false
      face(HOME)
      wake()
    },
    room(top, bottom) { strip.top = top; strip.bottom = Math.max(top + 0.2, bottom); wake() },
    // Up close and through the glass the sensor itself is in view, and the flag stands on it.
    point: key => key === 'imu' ? raised.copy(points.imu).setZ(points.imu.z + OPENING * (1 - Math.min(1, Math.max(beside.value, glass.value)))) : points[key],
    shown: key => cues[KEYS.indexOf(key)],
    dispose() {
      floor.dispose(); lamps.dispose(); shutters.texture.dispose(); iris.dispose(); car.dispose(); air.dispose()
      for (const slide of Object.values(slides)) slide?.dispose()
      for (const { light, shaft } of pins) { light.dispose(); shaft.dispose() }
    }
  }
}
