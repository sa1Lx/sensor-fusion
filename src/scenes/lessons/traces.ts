// The opening scene of Day 01: one front wheel on concrete at night, between the
// two lamps. It plays the twelve seconds of traces/run.ts. The wheel turns as
// fast as its sensor says and the road passes at the true speed, so when the
// brakes lock the wheel it stands still while the ground runs on beneath it. Each
// lamp is as bright as its sensor is right, so the yellow one goes out.
//
// The wheel, the lamps and the camera travel along the road together. As the
// wheel locks, the camera moves in and looks down on the mark and the smoke.

import * as THREE from 'three'
import './traces.css'
import { createLamps } from '../rig/lamps.ts'
import { mountSet } from '../rig/mount.ts'
import { approach, clamp, lerp, ramp } from '../rig/palette.ts'
import type { CreateSet } from '../rig/stage.ts'
import { createFilm } from './traces/film.ts'
import { createReflections, createRoad, START } from './traces/road.ts'
import { DURATION, HUB, LOCKED, momentAt, slips, SLOWER, SOURCES, traces, type Moment, type Source } from './traces/run.ts'
import { createCones, createCorner } from './traces/wheel.ts'

/** Seconds for which the shutter is open. Road and spokes smear for the same time. */
const SHUTTER = 1 / 30
/** Where the camera stands: degrees around the hub, metres from it, metres above it. First beside the turning wheel, then close to the locked one. */
const BESIDE = { angle: -66, far: 2.1, lift: 0.2 }, CLOSE = { angle: -58, far: 1.45, lift: 0.42 }
/** Blue comes from behind the car, so that smoke lights up in it. Yellow comes from ahead and catches the rim. */
const BLUE_LAMP = { azimuth: -124, elevation: 27, distance: 6 }, YELLOW_LAMP = { azimuth: -30, elevation: 30, distance: 6 }
/** Between two laps the lights go down and come up again. Seconds. */
const UP = 0.9, HOLD = 0.9, DOWN = 0.8, LAP = UP + DURATION + HOLD + DOWN

/** Playback. `clock` counts the seconds of a lap, `lights` is the level of the whole desk. */
interface Player { clock: number; playing: boolean; lights: number }
const second = (player: Player) => clamp(player.clock - UP, 0, DURATION)

/** A rectangle in pixels from the upper left corner of the picture. */
interface Box { left: number; top: number; right: number; bottom: number }
/** What lies over the picture: the lines of the title, the four readings, and the upper edge of the traces below them. On phones the title stands above the picture. */
interface Cover { words: Box[]; read: Box; strip: number }

/**
 * Finds the place for the wheel and its height on screen, all in pixels. The wheel
 * stands above the traces, or above the readings where they need the whole width.
 * It is as large as it can be without touching a word, and leaves room to its right
 * for the links. Seen from the camera the tyre is nearly a circle around the hub.
 */
function room(width: number, { words, read, strip }: Cover) {
  const stand = (floor: number, clear: Box[]) => {
    for (let size = floor - 22; size > 150; size -= 4) {
      const y = floor - size * 0.515, reach = size * 0.505 + 18
      let x = words.length ? width - size * 0.675 : width / 2
      for (const { right, top, bottom } of clear) {
        const off = Math.max(top - y, 0, y - bottom)
        if (off < reach) x = Math.max(x, right + Math.sqrt(reach * reach - off * off))
      }
      // The dark side of the tyre may leave the picture a little.
      if (x + size * (words.length ? 0.46 : 0.53) <= width) return { size, x, y }
    }
    return { size: 150, x: width / 2, y: floor - 78 }
  }
  const above = stand(read.top - 8, words), beside = words.length ? stand(strip - 6, [...words, read]) : above
  return beside.size > above.size ? beside : above
}

const createWheelSet = (player: Player, cover: Cover): CreateSet => async ({ renderer, quality, still, pause }) => {
  const world = new THREE.Scene(), camera = new THREE.PerspectiveCamera(25, 1, 0.12, 40)
  const reflections = await createReflections(renderer, pause)
  world.environment = reflections.texture
  await pause()
  const road = await createRoad({ quality, pause, reflections, bars: [15.5, 19.4] })
  await pause()
  const corner = await createCorner(quality, pause)
  await pause()
  // Blue cones mark the left border of the track, beyond the car.
  const cones = createCones(Array.from({ length: 15 }, (_, i) => ({ x: START - 7 + i * 2.4, y: 2.15 + 0.08 * Math.sin(i * 7), turn: i * 1.7 })), quality)
  const lamps = createLamps(quality, BLUE_LAMP, YELLOW_LAMP, { beam: 17, radius: 0.06, normalBias: 0.002, bias: -0.0004 })
  const film = await createFilm(renderer, quality, lamps, pause)
  world.add(road.mesh, corner.root, cones.mesh, lamps.group)

  const dress = (material: THREE.MeshStandardMaterial, turns: boolean) => {
    const own = material.onBeforeCompile
    material.onBeforeCompile = (shader, r) => {
      own.call(material, shader, r)
      reflections.apply(shader, (material.userData.share as number | undefined) ?? 1)
      // The film finds the parts that turn by their empty alpha channel.
      if (turns) shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.0;')
    }
    material.customProgramCacheKey = () => `traces ${material.name} ${turns}`
  }
  for (const material of corner.turning) dress(material, true)
  for (const material of [...corner.fixed, cones.material]) dress(material, false)

  const look = { exposure: 1, glow: 0.45, threshold: 1.1, grain: 0.03, vignette: 0.25 }
  const hub = new THREE.Vector3(0, 0, HUB), dim = new THREE.Color(), { degToRad, radToDeg } = THREE.MathUtils
  let arc = 0, t = 0, seed = 0, page = { width: 1, height: 1 }
  await Promise.race([Promise.all([renderer.compileAsync(world, camera), film.ready()]), new Promise(resolve => setTimeout(resolve, 5000))]).catch(() => undefined)
  return {
    scene: film.scene, camera, look,
    haze: { lamps, density: 0.0012, reach: 9 },
    update({ dt, pointer, width, height }) {
      if (player.playing) { player.clock = (player.clock + dt) % LAP; seed++ }
      const level = Math.min(ramp(player.clock, 0, UP), 1 - ramp(player.clock, LAP - DOWN, LAP))
      player.lights = still ? 1 : player.playing ? level : approach(player.lights, 1, 6, dt)
      t = second(player)
      const now = momentAt(t), blue = now.blue * player.lights, yellow = now.yellow * player.lights
      hub.x = START + now.road
      arc = now.spin * SHUTTER

      corner.root.position.copy(hub)
      corner.spin.rotation.y = now.angle
      corner.roll(now.angle, arc)
      corner.warm(now.heat * player.lights)
      // Braking pushes the nose of the car down, so the links slope towards it.
      corner.dive(-0.0016 * now.braking)
      // The light on the pickup answers each tooth. When they pass too fast to follow it glows evenly.
      const tooth = now.angle / (Math.PI * 2) * corner.teeth, rate = now.spin / (Math.PI * 2) * corner.teeth
      const blink = 0.5 - 0.5 * Math.tanh(6 * Math.cos(tooth * Math.PI * 2))
      corner.light.color.copy(dim.set(0xffc91f)).multiplyScalar((0.1 + 2.4 * (blink + (0.5 - blink) * ramp(rate, 2, 4))) * player.lights)
      road.pass(hub.x, now.speed * SHUTTER)

      lamps.blue.target.set(hub.x - 0.55, 0.25, HUB * 0.8)
      lamps.yellow.target.set(hub.x, 0.1, HUB * 0.8)
      // Together the two make white on the road. Blue needs more light for that.
      lamps.blue.pose.level = blue * 1.4
      lamps.yellow.pose.level = yellow * 0.85
      lamps.aim()
      reflections.level(blue, yellow)
      // With one lamp out the lens opens further, so that the wheel stays readable in the light that is left.
      look.exposure = 1 + 0.7 * (1 - now.yellow)

      // Until the brakes bite, the camera drifts a few degrees around the wheel.
      const near = ramp(t, LOCKED - 1.3, LOCKED), drift = 4 * (t / LOCKED - 1) * (1 - near)
      const around = degToRad(lerp(BESIDE.angle, CLOSE.angle, near) + drift + pointer.x * 3.5), far = lerp(BESIDE.far, CLOSE.far, near)
      camera.position.set(hub.x + Math.cos(around) * far, Math.sin(around) * far, HUB + lerp(BESIDE.lift, CLOSE.lift, near) + pointer.y * 0.06)
      camera.lookAt(hub)
      page = { width, height }
      const { size, x, y } = room(width, cover)
      camera.fov = 2 * radToDeg(Math.atan(height * 0.525 / (2 * far * size)))
      camera.setViewOffset(width, height, width / 2 - x, height / 2 - y, width, height)
    },
    before() {
      // One set of shadow maps serves the mirror in the road and the picture.
      renderer.shadowMap.autoUpdate = false
      renderer.shadowMap.needsUpdate = true
      // A cone and its reflection together look like neither, so the cones are left out of the mirror.
      cones.mesh.visible = false
      road.reflect(renderer, world, camera)
      cones.mesh.visible = true
      const { words, read, strip } = cover, above = words.length > 0
      film.expose(world, camera, {
        hub, arc, t, seed,
        words: {
          ...page, strip, rise: above ? 0 : 56,
          title: { right: Math.max(-500, ...words.map(word => word.right)), bottom: Math.max(-500, ...words.map(word => word.bottom)) },
          // On phones the tyre meets the road just above the readings, so the light holds out longer there.
          read: { right: read.right, from: read.top - (above ? 110 : 52), to: read.top + (above ? 0 : 10) }
        }
      })
      renderer.shadowMap.autoUpdate = true
    },
    busy: () => player.playing || Math.abs(player.lights - 1) > 0.004,
    dispose() { for (const part of [road, corner, cones, lamps, film, reflections]) part.dispose() }
  }
}

const NAMES: Record<Source, string> = { truth: 'True', wheel: 'Wheel', imu: 'IMU', v: 'Fused' }
const slipName = (locked: boolean) => locked ? 'Lockup' : 'Wheelspin'
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="play" d="M6 3l15 9-15 9z"/><path class="pause" d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>'

/** The four traces, once dim over the whole run and once bright up to the marker. */
function strip() {
  const W = 1200, H = 100, x = (at: number) => at / DURATION * W, y = (speed: number) => H - 5 - (speed + 2) / 36 * (H - 10)
  const lines = (['imu', 'wheel', 'v', 'truth'] as Source[])
    .map(key => `<path class="${key}" d="M${traces(key).map(({ t, v }) => `${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}"/>`).join('')
  const spans = slips.map(({ from, to, locked }) => `<span class="tr-slip" style="left:${from / DURATION * 100}%;width:${(to - from) / DURATION * 100}%">${slipName(locked)}</span>`).join('')
  const svg = (name: string) => `<svg class="${name}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`
  return `<div class="tr-lines">${svg('ahead')}${svg('passed')}${spans}</div>`
}

export function mount(host: HTMLElement, options: { reducedMotion: boolean }): { dispose(): void } {
  const still = options.reducedMotion
  const player: Player = { clock: still ? UP + LOCKED : 0, playing: !still, lights: still ? 1 : 0 }

  const root = document.createElement('div')
  root.className = 'tr'
  root.innerHTML = `
    <div class="tr-desk">
      <dl class="tr-read">${SOURCES.map(key => `<div class="${key}"><dt>${NAMES[key]}</dt><dd class="data"><span></span><abbr title="metres per second">m/s</abbr></dd></div>`).join('')}</dl>
      <div class="tr-run">
        ${still ? '' : `<button class="tr-play" type="button">${PLAY}</button>`}
        <div class="tr-strip">${strip()}<input type="range" min="0" max="${DURATION}" step="0.02" aria-label="Time in the run, in seconds"></div>
        <span class="tr-time data" aria-hidden="true"></span>
      </div>
      <p class="tr-note"><span class="unit">Speeds in m/s. </span>Motion slowed ${SLOWER} times<span class="why"> to stay visible</span>.</p>
    </div>`
  host.append(root)
  const find = <E extends Element>(selector: string) => root.querySelector<E>(selector)!
  const fader = find<HTMLInputElement>('input'), clock = find<HTMLElement>('.tr-time'), button = root.querySelector<HTMLButtonElement>('.tr-play')
  const values = SOURCES.map(key => find<HTMLElement>(`.${key} dd span`)), marks = root.querySelectorAll<HTMLElement>('.tr-slip')
  const speed = (value: number) => `${value <= -0.05 ? '\u2212' : ''}${Math.abs(value).toFixed(1)}`
  const during = (now: Moment, { from, to }: { from: number; to: number }) => now.t >= from && now.t <= to

  let written = -1
  const write = (now: Moment, always = false) => {
    root.style.setProperty('--at', String(now.t / DURATION))
    fader.value = String(now.t)
    // Ten readings a second can be read while the run plays. More would only flicker.
    const tick = Math.round(now.t * 10)
    if (!always && tick === written) return
    written = tick
    SOURCES.forEach((key, i) => { values[i].textContent = speed(now[key]) })
    clock.textContent = `${now.t.toFixed(1)} s`
    slips.forEach((slip, i) => marks[i].classList.toggle('on', during(now, slip)))
  }
  const tell = (now: Moment) => {
    const slip = slips.find(slip => during(now, slip))
    fader.setAttribute('aria-valuetext', `${now.t.toFixed(1)} seconds${slip ? `, ${slipName(slip.locked).toLowerCase()}` : ''}. ${SOURCES.map(key => `${NAMES[key]} ${speed(now[key])}`).join(', ')} metres per second.`)
  }

  const cover: Cover = { words: [], read: { left: 0, top: 300, right: 0, bottom: 350 }, strip: 360 }
  const mounted = mountSet(root, createWheelSet(player, cover), {
    still,
    label: 'Conceptual model of the front wheel of a racing car on concrete at night, between a blue lamp for the IMU and a yellow lamp for wheel speed. When the wheel locks, the yellow lamp goes out while the ground keeps moving.',
    onFrame: () => write(momentAt(second(player)), !player.playing),
    // If the browser takes the graphics away, the plain figure of the lesson comes back in place of a black stage.
    onLost: () => { host.hidden = true; host.closest('.lesson-figure')?.classList.remove('has-scene') }
  })

  const run = (on: boolean) => {
    // Started at the end, the run begins again. Stopped between two laps, it goes back to the picture before the lights went down.
    if (on && player.clock >= UP + DURATION) player.clock = 0
    if (!on) player.clock = clamp(player.clock, UP, UP + DURATION)
    player.playing = on
    button?.classList.toggle('playing', on)
    button?.setAttribute('aria-label', on ? 'Pause' : 'Play')
    tell(momentAt(second(player)))
    mounted.stage.wake()
  }
  const seek = (to: number) => { player.clock = UP + clamp(to, 0, DURATION); run(false); write(momentAt(second(player)), true) }
  button?.addEventListener('click', () => run(!player.playing))
  fader.addEventListener('input', () => seek(Number(fader.value)))
  fader.addEventListener('keydown', event => {
    const by = { ArrowLeft: -0.2, ArrowDown: -0.2, ArrowRight: 0.2, ArrowUp: 0.2, PageDown: -1, PageUp: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    seek(second(player) + by)
  })

  /** Looks up what covers the picture. The title belongs to the page and may break into more or fewer lines. */
  const measure = () => {
    const own = root.getBoundingClientRect(), title = host.closest('.lesson-head')?.querySelector('.lesson-title')
    const box = ({ left, top, right, bottom }: DOMRect): Box => ({ left: left - own.left, top: top - own.top, right: right - own.left, bottom: bottom - own.top })
    cover.read = box(find('.tr-read').getBoundingClientRect())
    cover.strip = box(find('.tr-strip').getBoundingClientRect()).top
    cover.words = []
    const range = document.createRange(), walk = title && document.createTreeWalker(title, NodeFilter.SHOW_TEXT)
    while (walk?.nextNode()) {
      range.selectNodeContents(walk.currentNode)
      cover.words.push(...Array.from(range.getClientRects(), box).filter(({ bottom }) => bottom > 0))
    }
    mounted.stage.wake()
  }
  const watcher = new ResizeObserver(measure)
  watcher.observe(root)
  void document.fonts.ready.then(measure)

  write(momentAt(second(player)), true)
  run(player.playing)
  return { dispose() { watcher.disconnect(); mounted.dispose(); root.remove() } }
}
