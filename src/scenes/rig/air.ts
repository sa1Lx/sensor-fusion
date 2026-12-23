// What shiny surfaces reflect: a dark hall with a blue panel on the left of the
// picture, a yellow one on the right and a narrow white strip overhead.

import * as THREE from 'three'
import { BLUE, WHITE, YELLOW } from './palette.ts'

export interface AirOptions {
  blue?: number; yellow?: number; top?: number
  /** A broad band behind the subject in the colour of the lamps that are on. It draws the edges of black bodywork. */
  rim?: number
}

/** What one renderer keeps for every room: the generator and the materials of the panels. Thrown away
    after each map, their shaders would be built again for the next one, and the page would wait for that. */
interface Workshop { generator: THREE.PMREMGenerator; paints: THREE.MeshBasicMaterial[] }
const workshops = new WeakMap<THREE.WebGLRenderer, Workshop>()

export function createAir(renderer: THREE.WebGLRenderer, options: AirOptions = {}) {
  const { blue = 1, yellow = 1, top = 1, rim = 0 } = options
  const workshop = workshops.get(renderer) ?? { generator: new THREE.PMREMGenerator(renderer), paints: [] }
  workshops.set(renderer, workshop)
  const { generator, paints } = workshop
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x020203)
  const panels: THREE.Mesh[] = []
  const panel = (w: number, h: number, at: [number, number, number], colour: THREE.Color, power: number) => {
    const paint = paints[panels.length] ??= new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    paint.color.copy(colour).multiplyScalar(power)
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paint)
    mesh.position.set(...at)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
    panels.push(mesh)
  }
  panel(3.4, 2.6, [-6, -4, 3], BLUE, 9 * blue)
  panel(3.4, 2.6, [6, -4, 3], YELLOW, 6 * yellow)
  panel(0.5, 9, [-1.6, 0, 7], WHITE, 3.2 * top)
  panel(0.5, 9, [1.6, 0, 7], WHITE, 3.2 * top)
  panel(12, 0.4, [0, 9, 1.4], WHITE, 0.7 * top)
  const both = BLUE.clone().multiplyScalar(blue).add(YELLOW.clone().multiplyScalar(yellow))
  if (rim) for (const [x, y] of [[-9, 4], [0, 9], [9, 4]]) panel(9.5, 2.4, [x, y, 3.6], both, rim)
  const target = generator.fromScene(scene, 0.02, 0.1, 40)
  for (const mesh of panels) mesh.geometry.dispose()
  return target
}

/**
 * Has the driver build the shaders for these maps in the background. Without it the page stands still for about a
 * third of a second at the first map. This is a rehearsal: the generator makes a map as usual, but whatever it hands
 * to the renderer is compiled and not drawn.
 */
export async function prepareAir(renderer: THREE.WebGLRenderer) {
  const own = renderer.render, seen = new Set<unknown>(), ready: Promise<unknown>[] = []
  renderer.render = (object, camera) => {
    const what = (object as THREE.Mesh).material ?? object
    if (seen.has(what)) return
    seen.add(what)
    ready.push(renderer.compileAsync(object, camera))
  }
  try { createAir(renderer).dispose() } finally { renderer.render = own }
  await Promise.all(ready)
}
