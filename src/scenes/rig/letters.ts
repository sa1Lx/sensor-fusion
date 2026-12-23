// Standing letters cut from the display typeface. Outlines are in glyphs.json,
// generated from Big Shoulders Black (SIL Open Font License).

import * as THREE from 'three'
import data from './glyphs.json'

const glyphs = data.glyphs as unknown as Record<string, [advance: number, outline: string]>
const shapes = new Map<string, THREE.Shape[]>()

/** Flat outlines of one character, in thousandths of an em. */
export function glyphShapes(char: string): THREE.Shape[] {
  const known = shapes.get(char)
  if (known) return known
  const path = new THREE.ShapePath()
  const t = (glyphs[char]?.[1] ?? '').split(' ')
  for (let i = 0; i < t.length;) {
    const op = t[i++], n = (k: number) => Number(t[i + k])
    if (op === 'M') { path.moveTo(n(0), n(1)); i += 2 }
    else if (op === 'L') { path.lineTo(n(0), n(1)); i += 2 }
    else if (op === 'Q') { path.quadraticCurveTo(n(0), n(1), n(2), n(3)); i += 4 }
    else if (op === 'C') { path.bezierCurveTo(n(0), n(1), n(2), n(3), n(4), n(5)); i += 6 }
    else if (op === 'Z') path.currentPath?.closePath()
  }
  const made = path.toShapes()
  shapes.set(char, made)
  return made
}

export interface WordOptions {
  /** Cap height in metres. */
  height: number
  depth: number
  bevel?: number
  /** Extra space between letters in metres. */
  tracking?: number
  curve?: number
}
export interface Word {
  /** Letters stand on z = 0, read along +x and face -y. The origin is the middle of the word. */
  group: THREE.Group
  letters: THREE.Mesh[]
  width: number
  dispose(): void
}

export const wordWidth = (text: string, height: number, tracking = 0) =>
  [...text].reduce((sum, char) => sum + (glyphs[char]?.[0] ?? 260), 0) * height / data.capHeight + tracking * Math.max(0, text.length - 1)

export function createWord(text: string, material: THREE.Material | THREE.Material[], options: WordOptions): Word {
  const { height, depth, bevel = height * 0.012, tracking = 0, curve = 10 } = options
  const scale = height / data.capHeight
  const width = wordWidth(text, height, tracking)
  const group = new THREE.Group()
  const letters: THREE.Mesh[] = []
  let x = -width / 2
  for (const char of text) {
    const list = glyphShapes(char)
    if (list.length) {
      const geometry = new THREE.ExtrudeGeometry(list, {
        depth: (depth - 2 * bevel) / scale, bevelEnabled: bevel > 0, bevelSize: bevel / scale, bevelThickness: bevel / scale,
        bevelOffset: -bevel / scale, bevelSegments: 2, curveSegments: curve
      })
      geometry.scale(scale, scale, scale)
      geometry.rotateX(Math.PI / 2)
      geometry.translate(0, depth / 2 - bevel, 0)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.x = x
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
      letters.push(mesh)
    }
    x += (glyphs[char]?.[0] ?? 260) * scale + tracking
  }
  return { group, letters, width, dispose() { for (const letter of letters) letter.geometry.dispose() } }
}
