// The shell: an angular front body with a flat upper deck, a low nose that
// droops to a rounded tip, and an open tub for the driver behind them.

import { filleted, Loft, outline, Part, plate, pose, screw, skin, spread, table, through, trim, tube, v, works, type Pair, type Triple } from './kit.ts'
import { spot } from './livery.ts'
import { finishes } from './materials.ts'

/** Half width of the body at its widest edge. */
const half = (x: number) => table([[-0.17, 0.305], [0.555, 0.238], [0.87, 0.212], [1.175, 0.186], [1.435, 0.15]], x)
/** Rim of the cockpit, its two ends, and the joint between body and nose. */
const RIM = 0.44, BACK = -0.163, DASH = 0.555, JOINT = 1.435
/** Underside of the tub. Its back rises behind the seat. */
export const belly = (x: number) => table([[-0.165, 0.43], [-0.13, 0.32], [-0.1, 0.24], [-0.065, 0.19], [-0.025, 0.165], [0.05, 0.14], [0.13, 0.11], [0.25, 0.078], [0.6, 0.075], [0.87, 0.095], [1.175, 0.128], [1.435, 0.172]], x)
/** Height of the deck on the centre line, with the edge of the front slope rounded off. */
const deckLine = [[0.55, 0.648], [1.176, 0.65], [1.435, 0.495]] as const
export const deck = (x: number) => (table(deckLine, x - 0.008) + 2 * table(deckLine, x) + table(deckLine, x + 0.008)) / 4

/** Height of the widest edge of the front body, and how far its side leans in on the way down. */
const shoulder = (x: number) => table([[0.55, 0.553], [1.175, 0.547], [1.435, 0.472]], x), lean = (x: number) => table([[0.55, 0.012], [1.435, 0.015]], x)
/** Half of the front body, from the middle of the deck around the side to the middle of the belly. `e` shrinks it. */
function section(x: number, e: number): Triple[] {
  const top = deck(x), wide = half(x), edge = shoulder(x)
  const flat = table([[0.55, 0.115], [1.175, 0.085], [1.435, 0.08]], x), low = belly(x), foot = wide - lean(x)
  return [[0, top - e, 0], [flat - e * 0.4, top - e, 0.007], [wide - e, edge - e * 0.4, 0.009], [foot - e, low + e, 0.022], [0, low + e, 0]]
}
/** Bows a straight wall outwards by a few millimetres, so that light runs along it as it does on a real panel. */
const bow = ([y, z]: Pair, top: number, low: number, amount: number): Pair => {
  const t = Math.min(1, Math.max(0, (z - low) / (top - low)))
  return [y + amount * 4 * t * (1 - t), z]
}

/** Half width of the front body at a height below its widest edge. */
export const flank = (x: number, z: number) => bow([half(x) - lean(x) * (shoulder(x) - z) / (shoulder(x) - belly(x)), z], 0.55, belly(x), 0.006)[0]

/** Nose rows: x, then half width and height of the lower edge, the shoulder and the top edge. */
const nose = [
  [1.435, 0.135, 0.172, 0.15, 0.472, 0.08, 0.495, 0.007], [1.47, 0.132, 0.186, 0.148, 0.45, 0.082, 0.478, 0.012], [1.52, 0.126, 0.207, 0.143, 0.418, 0.084, 0.452, 0.02],
  [1.57, 0.117, 0.229, 0.134, 0.388, 0.084, 0.425, 0.028], [1.62, 0.103, 0.252, 0.12, 0.36, 0.08, 0.398, 0.036], [1.66, 0.084, 0.272, 0.1, 0.34, 0.07, 0.375, 0.042],
  [1.69, 0.06, 0.291, 0.076, 0.33, 0.054, 0.357, 0.045], [1.708, 0.034, 0.307, 0.046, 0.325, 0.032, 0.343, 0.04], [1.718, 0.0005, 0.3255, 0.0005, 0.328, 0.0005, 0.3305, 0.001]
] as const

export function createBody(low: boolean) {
  const n = (high: number, less: number) => low ? less : high
  const arcs = n(5, 2), spans = n(3, 2)
  const body = new Part('body'), front = new Part('nose')

  // Front body: deck, slope and sides in one skin. The first and last rows roll in at the joints.
  const xs = [
    [DASH - 0.001, 0.0035], [DASH, 0.001], [DASH + 0.003, 0], ...[...spread(0.6, 1.14, n(10, 4)), ...low ? [1.168, 1.184] : [1.164, 1.17, 1.176, 1.182, 1.188, 1.21], ...spread(1.25, 1.41, n(5, 2))].map(x => [x, 0]),
    [JOINT - 0.0045, 0], [JOINT - 0.0022, 0.001], [JOINT - 0.0015, 0.0035]
  ]
  const rows = xs.map(([x, e]) => filleted(section(x, e), arcs, spans).map(p => { const [y, z] = bow(p, 0.55, belly(x), 0.006); return v(x, p[0] ? y : 0, z) }))
  const shell = new Loft(rows, { symmetric: true })
  // The deck and its rounded edge take the chart of the nose, everything below the edge the chart of the side.
  const edge = spans + Math.ceil(arcs / 2), last = rows[0].length - 1
  body.add(skin, [
    shell.piece({ c1: edge, uv: p => spot('nose', p.x, Math.abs(p.y)) }),
    shell.piece({ c0: edge, c1: last - spans, uv: p => spot('side', p.x, p.z) }),
    shell.piece({ c0: last - spans, uv: () => spot('side', 1.7, 0.05) })
  ], null, { twice: true })

  // Rear face of the front body around the footwell, and the dark tunnel behind it.
  const ring = (x: number, e: number) => filleted(section(x, e), arcs, spans).map(([y, z]) => v(x, y, z))
  const mouth = new Loft([ring(DASH - 0.001, 0.003), ring(DASH - 0.002, 0.006), ring(DASH - 0.002, 0.018), ring(DASH + 0.002, 0.021)], { symmetric: true, flip: true })
  body.add(trim, mouth.piece(), finishes.satin, { twice: true })
  const tunnel = new Loft([ring(DASH + 0.002, 0.021), ring(0.68, 0.022), ring(0.8, 0.024), ring(1.05, 0.03)], { symmetric: true, flip: true })
  body.add(trim, [tunnel.piece({ r1: 1 })], finishes.inside, { twice: true })
  body.add(trim, [tunnel.piece({ r0: 1 })], finishes.void, { twice: true })
  // Bulkhead at the end of the tunnel, and a sleeve that keeps light out of the joint to the nose.
  const wall = ring(1.05, 0.03), middle = wall.map(p => v(p.x, 0, p.z))
  body.add(trim, new Loft([wall, middle], { flip: true }).piece(), finishes.void, { twice: true })
  body.add(trim, new Loft([ring(1.41, 0.005), ring(JOINT, 0.005), ring(JOINT + 0.012, 0.012)], { symmetric: true }).piece(), finishes.void, { twice: true })

  // The tub: outer skin, inner skin and a rolled rim.
  const tub = (x: number, e: number) => {
    const wall = half(x) - e, foot = belly(x) + e, r = Math.min(0.05, (RIM - foot) * 0.4)
    return filleted([[wall, RIM, 0], [wall - 0.006, foot, r], [0, foot, 0]], arcs, n(6, 3)).map(p => { const [y, z] = bow(p, RIM, foot, Math.max(0, RIM - foot) * 0.02); return v(x, p[0] ? y : 0, z) })
  }
  const along = [BACK, -0.15, -0.135, -0.12, -0.105, -0.09, -0.07, -0.05, -0.02, 0.015, 0.05, 0.09, 0.13, 0.19, 0.25, 0.33, 0.44, DASH - 0.0035]
  const outer = new Loft((low ? along.filter((_, i) => i % 2 === 1 || i === 0) : along).map(x => tub(x, 0)), { symmetric: true })
  const columns = outer.rows[0].length - 1, turn = columns - n(6, 3)
  body.add(skin, [
    outer.piece({ c1: turn, uv: p => spot('side', p.x, p.z) }),
    outer.piece({ c0: turn, uv: () => spot('side', 1.7, 0.05) })
  ], null, { twice: true })
  const inner = new Loft((low ? along.filter((_, i) => i % 2 === 1 || i === 0) : along).map(x => tub(x, 0.014)), { symmetric: true, flip: true })
  body.add(trim, inner.piece(), finishes.inside, { twice: true })
  const rim = [v(BACK - 0.002, half(BACK) - 0.007, RIM), v(0.05, half(0.05) - 0.007, RIM), v(0.3, half(0.3) - 0.007, RIM), v(DASH - 0.002, half(DASH) - 0.007, RIM)]
  body.add(trim, tube(rim, 0.0095, n(12, 6), { squash: 0.75 }), finishes.black, { twice: true })
  // Rolled rear edge of the tub, from the rim down and under.
  const back = along.slice(0, 13).map(x => v(x - 0.001, half(x) - 0.007, belly(x) + 0.006))
  body.add(trim, tube(back, 0.0075, n(8, 5)), finishes.black, { twice: true })

  // Dash: a plate below the deck with a blank screen and two switches.
  const board = outline([[-0.19, 0.545, 0.02], [0.19, 0.545, 0.02], [0.105, 0.63, 0.012], [-0.105, 0.63, 0.012]])
  body.add(trim, plate(board, 0.004, { edge: 0.0008, curve: n(5, 2) }), finishes.carbon, { at: pose(DASH + 0.004, 0, 0, Math.PI / 2, Math.PI / 2, 0) })

  // Quick fasteners along the joint and on the deck.
  if (!low) {
    const flush = screw(0.0052, 10)
    for (const [x, y, z, rx, rz] of [
      [1.418, 0.1496, 0.42, 0, 0], [1.418, 0.147, 0.33, 0, 0], [1.418, 0.1435, 0.23, 0, 0], [0.572, 0.2395, 0.48, 0, 0], [0.572, 0.2385, 0.3, 0, 0], [0.572, 0.235, 0.15, 0, 0]
    ] as const) body.add(works, flush.clone(), finishes.anodised, { at: pose(x, y, z, rx, 0, rz), twice: true })
    flush.dispose()
  }

  // Nose. The corners grow rounder towards the tip.
  const steps = n(26, 11)
  const tip = Array.from({ length: steps + 3 }, (_, i) => {
    const e = i === 0 ? 0.0035 : i === 1 ? 0.001 : 0
    const t = Math.max(0, i - 2) / steps, u = (1 - (1 - t) ** 1.5) * (nose.length - 1)
    const [x, yb, zb, yc, zc, yd, zd, r] = Array.from({ length: 8 }, (_, k) => through(nose, u, k))
    const at = x + (i === 0 ? 0.0015 : i === 1 ? 0.0022 : 0.0045 * (1 - t) ** 4)
    const points: Triple[] = [[0, zd - e, 0], [Math.max(0.0004, yd - e * 0.4), zd - e, r], [Math.max(0.0005, yc - e), zc - e * 0.4, r], [Math.max(0.0004, yb - e), zb + e, r], [0, zb + e, 0]]
    return filleted(points, n(7, 3), n(4, 2)).map(([y, z]) => v(at, y, z))
  })
  const cone = new Loft(tip, { symmetric: true }), over = n(4, 2) + Math.ceil(n(7, 3) / 2), full = tip[0].length - 1
  front.add(skin, [
    cone.piece({ c1: over, uv: p => spot('nose', p.x, Math.abs(p.y)) }),
    cone.piece({ c0: over, c1: full - n(4, 2), uv: p => spot('side', p.x, p.z) }),
    cone.piece({ c0: full - n(4, 2), uv: () => spot('side', 1.7, 0.05) })
  ], null, { twice: true })

  return { body, nose: front }
}
