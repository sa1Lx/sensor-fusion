// The opening set: the car between two floodlights, with the title standing
// behind it. The lamps come on one after the other. Then the camera goes to the
// car and looks at it under blue light, under yellow light and under both.
// The pointer walks the lamps around the car.

import * as THREE from 'three'
import { buildCarModel } from '../car/model.ts'
import { createAir } from '../rig/air.ts'
import { createFloor, paintLayer } from '../rig/floor.ts'
import { createLamps, type Lamp } from '../rig/lamps.ts'
import { createWord, type Word } from '../rig/letters.ts'
import { clamp, CONCRETE, lerp, PAINT, ramp, seeded } from '../rig/palette.ts'
import type { SetContext, StageSet } from '../rig/stage.ts'

export interface ApronSet extends StageSet {
  /** A lamp switch in the page. */
  switchLamp(lamp: 'blue' | 'yellow', on: boolean): void
}

/** Cap height of the title, the space between its two words and how far it stands behind the car, in metres. */
const HEIGHT = 1.55, SPACE = 0.46, BACK = 7
/** Heading of the car in degrees. The nose points at the reader and a little to the right. */
const YAW = -54

/** One composition. The camera and the lamps are placed around the car, angles in degrees and lengths in metres. */
interface Shot {
  azimuth: number; radius: number; height: number; fov: number
  look: [x: number, y: number, z: number]
  /** Moves the picture inside its frame, as a fraction of the width and the height. Right and up are positive. */
  shift: [x: number, y: number]
  blue: [azimuth: number, elevation: number, distance: number, beam: number]
  yellow: [azimuth: number, elevation: number, distance: number, beam: number]
  /** Where the beams point: sideways from the car, blue to the left and yellow to the right, and behind it. */
  spread: number; ahead: number
}

/** The wide picture fits the title to the width of the window. An upright window gets the title in two rows. */
function title(aspect: number, upright: boolean, width: number): Shot {
  const fov = 30, slope = Math.tan(THREE.MathUtils.degToRad(fov / 2))
  const far = Math.max(upright ? 16 : 14, width / (0.905 * 2 * slope * aspect))
  const height = upright ? far * 0.2 : 2.35 + (far - 14) * 0.1
  // Tilt the camera until the middle of the title sits at the wanted height in the window.
  const middle = upright ? HEIGHT * 1.06 : HEIGHT / 2
  const pitch = Math.atan((height - middle) / far) + Math.atan((0.5 - (upright ? 0.255 : 0.225)) * 2 * slope)
  const radius = far - BACK
  return {
    azimuth: -90, radius, height, fov, look: [0, 0, height - Math.tan(pitch) * radius], shift: [0, 0],
    blue: [-146, 25, 12.5, 36], yellow: [-54, 25, 12.5, 36], spread: 2.2, ahead: 2.4
  }
}
/**
 * The three beats of the story keep one view of the same side of the car, so that only the light changes.
 * Both lamps reach that side: its shapes look blue, then red, and show their own magenta where the lamps add up.
 */
const pair: Pick<Shot, 'fov' | 'blue' | 'yellow' | 'spread' | 'ahead'> = { fov: 30, blue: [-178, 26, 11, 15], yellow: [-94, 26, 11, 15], spread: 0.2, ahead: 0 }
const wide: Shot[] = [
  { azimuth: -134, radius: 6.6, height: 1.35, look: [0.1, -0.12, 0.5], shift: [-0.18, 0.07], ...pair },
  { azimuth: -128, radius: 6.5, height: 1.5, look: [0.1, -0.12, 0.5], shift: [-0.185, 0.07], ...pair },
  { azimuth: -117, radius: 6.4, height: 4.4, look: [0.02, 0.12, 0.14], shift: [-0.18, 0.045], ...pair }
]
/** An upright window goes close to the front of the car and then steps back over the whole of it. */
const tall: Shot[] = [
  { azimuth: -130, radius: 8.6, height: 2.0, look: [0.36, -0.62, 0.42], shift: [0, 0.2], ...pair },
  { azimuth: -124, radius: 8.7, height: 2.2, look: [0.38, -0.62, 0.42], shift: [0, 0.2], ...pair },
  { azimuth: -112, radius: 11.4, height: 8, look: [0.12, -0.05, 0.1], shift: [0, 0.2], ...pair }
]

/** Black tyre marks: the car slid to a stop here. */
function marks(quality: 'high' | 'low') {
  return paintLayer([-15, -4, 3, 6], quality === 'high' ? 96 : 48, ctx => {
    const random = seeded(7)
    for (const side of [-0.6, 0.6]) for (let strip = 0; strip < 26; strip++) {
      const offset = side + (strip / 25 - 0.5) * 0.21
      const edge = Math.abs(strip / 25 - 0.5) * 2
      let heading = THREE.MathUtils.degToRad(YAW), x = -0.75 * Math.cos(heading), y = -0.75 * Math.sin(heading)
      ctx.lineWidth = 0.007 + random() * 0.006
      const start = random() * 0.25, strength = (0.35 + 0.5 * random()) * (1 - edge ** 6 * 0.6)
      for (let s = 0; s < 13; s += 0.16) {
        const turn = heading - 0.16 / 8.5
        const nx = x - Math.cos(heading) * 0.16, ny = y - Math.sin(heading) * 0.16
        const fade = ramp(s, start, start + 0.3) * (1 - ramp(s, 7 + random() * 0.6, 13)) * (0.7 + 0.3 * Math.sin(s * 2.1 + strip))
        ctx.strokeStyle = `rgba(6,6,7,${(strength * fade).toFixed(3)})`
        ctx.beginPath()
        ctx.moveTo(x - Math.sin(heading) * offset, y + Math.cos(heading) * offset)
        ctx.lineTo(nx - Math.sin(turn) * offset, ny + Math.cos(turn) * offset)
        ctx.stroke()
        heading = turn; x = nx; y = ny
      }
    }
  })
}

/** A lamp strikes, dips and comes up. It dies away more slowly. */
const strike = (t: number) => t < 0.05 ? 0.5 : t < 0.15 ? 0.14 : 0.14 + 0.86 * ramp(t, 0.15, 0.6)

export const create = async ({ renderer, quality, still, pause }: SetContext): Promise<ApronSet> => {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 90)
  // Reflections for each state of the lamps, so that one lamp alone carries no trace of the other and none of white.
  const airs = { both: createAir(renderer, { rim: 0.5 }), blue: createAir(renderer, { yellow: 0, top: 0, rim: 1.4 }), yellow: createAir(renderer, { blue: 0, top: 0, rim: 0.9 }), none: createAir(renderer, { blue: 0, yellow: 0, top: 0.2 }) }
  scene.environment = airs.both.texture
  scene.fog = new THREE.Fog(0x000000, 16, 34)
  await pause()

  const paint = marks(quality)
  await pause()
  const floor = createFloor({ size: 70, quality, joints: 0, wet: 0.6, paint, colour: CONCRETE.clone().multiplyScalar(1.35) })
  scene.add(floor.mesh)
  await pause()
  const lamps = createLamps(quality, {}, {}, { radius: 0.24, shadow: quality === 'high' ? 3072 : 1024, reach: 2.4, normalBias: 0.045 })
  scene.add(lamps.group)

  const board = new THREE.MeshStandardMaterial({ color: PAINT.clone(), roughness: 0.55 })
  const words: Word[] = []
  for (const text of ['SENSOR', 'FUSION']) {
    await pause()
    words.push(createWord(text, board, { height: HEIGHT, depth: 0.34, bevel: 0.016, curve: quality === 'high' ? 10 : 5 }))
  }
  for (const word of words) { word.group.position.y = BACK; scene.add(word.group) }
  const across = words[0].width + SPACE + words[1].width

  await pause()

  const car = await buildCarModel(quality === 'low', pause)
  car.root.rotation.z = THREE.MathUtils.degToRad(YAW)
  scene.add(car.root)

  /** Switches in the page, then the story. A lamp remembers when it last changed so that it can strike and die away. */
  const wanted = { blue: true, yellow: true }
  const state = { blue: { on: false, since: -9, from: 0 }, yellow: { on: false, since: -9, from: 0 } }
  let born = -1, opening = !still
  const level = (name: 'blue' | 'yellow', time: number) => {
    const lamp = state[name]
    if (still) return lamp.on ? 1 : 0
    const t = time - lamp.since
    return lamp.on ? strike(t) : lamp.from * Math.exp(-t * 6)
  }
  const set = (name: 'blue' | 'yellow', on: boolean, time: number) => {
    if (state[name].on === on) return
    state[name] = { on, from: level(name, time), since: time }
  }

  const eye = new THREE.Vector3(), look = new THREE.Vector3()
  const mix = (a: number, b: number, k: number) => lerp(a, b, k)
  return {
    scene, camera,
    look: { exposure: 1.05, glow: 0.5, vignette: 0.42 },
    busy: () => true,
    update({ time, p, pointer, aspect }) {
      const upright = aspect < 0.95
      if (upright) {
        words[0].group.position.set(0, BACK, HEIGHT * 1.12)
        words[1].group.position.set(0, BACK, 0)
      } else {
        words[0].group.position.set((words[0].width - across) / 2, BACK, 0)
        words[1].group.position.set((across - words[1].width) / 2, BACK, 0)
      }

      // Hold each composition while its text is up and travel in between.
      const at = clamp(p - 0.5, 0, 3), i = Math.min(2, Math.floor(at)), k = ramp(at - i, 0.2, 0.8)
      const shots = [title(aspect, upright, upright ? words[0].width : across), ...(upright ? tall : wide)]
      const a = shots[i], b = shots[i + 1]
      // Step back when the window is narrower than the one the shots were composed for.
      const back = upright ? Math.max(1, 0.46 / aspect) : Math.max(1, 1.6 / aspect), stand = (shot: Shot) => shot === shots[0] ? shot.radius : shot.radius * back
      const sway = still ? 0 : Math.sin(time * 0.34) * 3.5
      const reach = lerp(17, 8, ramp(p, 0.7, 1.3))

      const azimuth = THREE.MathUtils.degToRad(mix(a.azimuth, b.azimuth, k) + pointer.x * 2.2)
      const radius = mix(stand(a), stand(b), k)
      eye.set(Math.cos(azimuth) * radius, Math.sin(azimuth) * radius, mix(a.height, b.height, k) + pointer.y * 0.12)
      look.set(mix(a.look[0], b.look[0], k), mix(a.look[1], b.look[1], k), mix(a.look[2], b.look[2], k))
      camera.fov = mix(a.fov, b.fov, k)
      camera.position.copy(eye)
      camera.lookAt(look)
      camera.setViewOffset(aspect, 1, -mix(a.shift[0], b.shift[0], k) * aspect, mix(a.shift[1], b.shift[1], k), aspect, 1)

      if (!still && born < 0) { born = time; opening = p < 0.95 }
      const age = time - born, story = p >= 1
      if (story) opening = false
      set('blue', story ? p < 2 || p >= 3 : wanted.blue && (!opening || age > 0.45), time)
      set('yellow', story ? p >= 2 : wanted.yellow && (!opening || age > 1.5), time)
      if (age > 2.4) opening = false

      const place = (lamp: Lamp, from: Shot['blue'], to: Shot['blue'], side: number, name: 'blue' | 'yellow') => {
        lamp.pose.azimuth = mix(from[0], to[0], k) + pointer.x * reach + sway * -side
        lamp.pose.elevation = mix(from[1], to[1], k) + pointer.y * 7
        lamp.pose.distance = mix(from[2], to[2], k)
        lamp.light.angle = THREE.MathUtils.degToRad(mix(from[3], to[3], k))
        lamp.target.set(side * mix(a.spread, b.spread, k), mix(a.ahead, b.ahead, k), 0.4)
        // Blue light alone is dim. The picture opens up for it, as an eye would.
        lamp.pose.level = level(name, time) * (name === 'blue' ? 1.9 + 1.2 * (1 - level('yellow', time)) : 1.9)
        lamp.aim()
      }
      place(lamps.blue, a.blue, b.blue, -1, 'blue')
      place(lamps.yellow, a.yellow, b.yellow, 1, 'yellow')
      scene.environment = airs[state.blue.on ? state.yellow.on ? 'both' : 'blue' : state.yellow.on ? 'yellow' : 'none'].texture
      scene.environmentIntensity = 0.4 * Math.max(0.2, level('blue', time), level('yellow', time))
    },
    switchLamp(lamp, on) { wanted[lamp] = on },
    before: r => floor.reflect(r, scene, camera),
    dispose() {
      floor.dispose(); paint.map.dispose(); lamps.dispose(); board.dispose(); car.dispose()
      for (const air of Object.values(airs)) air.dispose()
      for (const word of words) word.dispose()
    }
  }
}
