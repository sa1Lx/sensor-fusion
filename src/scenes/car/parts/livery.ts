// The painted shapes of the car: magenta and purple shards on satin black.
// Every painted panel is laid flat on one sheet. The sheet stores how far each
// spot is from the edge of a shape instead of the colour itself, so the shader
// can draw a sharp edge at any distance.

import type { Pair } from './kit.ts'

/** Width of the sheet in texels, metres per texel, and how far from an edge the distance is known, in metres. */
export const SHEET = 1024
const TEXEL = 0.002
export const SPREAD = 0.012

interface Chart { /** First texel on the sheet and size in texels. */ at: Pair; size: Pair; /** Car coordinates of the first texel in metres. */ from: Pair }
const charts = {
  /** Side of the body, x and z. */
  side: { at: [0, 0], size: [980, 310], from: [-0.2, 0.04] },
  /** Rear wing endplate, x and z. */
  tail: { at: [0, 316], size: [330, 352], from: [-1.21, 0.495] },
  /** Top of the main plane, x and distance from the middle. */
  plane: { at: [336, 316], size: [210, 356], from: [1.3, 0] },
  /** Top of the flaps, x and distance from the middle. */
  flap: { at: [552, 316], size: [200, 220], from: [1.06, 0.29] },
  /** Top of the nose, x and distance from the middle. */
  nose: { at: [552, 542], size: [300, 110], from: [1.13, 0] },
  /** Top of the floor, x and distance from the middle. */
  floor: { at: [0, 676], size: [500, 190], from: [-0.45, 0.28] },
  /** Outer edge of the floor, x and z. */
  skirt: { at: [506, 676], size: [500, 130], from: [-0.45, 0.04] },
  /** Front wing endplate, x and z. */
  fence: { at: [506, 812], size: [370, 150], from: [1, 0.04] }
} satisfies Record<string, Chart>
type ChartName = keyof typeof charts

/** Texture position of a spot on a panel. */
export const spot = (name: ChartName, a: number, b: number): Pair => {
  const { at, size, from } = charts[name]
  const u = Math.min(size[0], Math.max(0, (a - from[0]) / TEXEL)), v = Math.min(size[1], Math.max(0, (b - from[1]) / TEXEL))
  return [(at[0] + u) / SHEET, (at[1] + v) / SHEET]
}

type Ink = 'magenta' | 'purple' | 'groove'
interface Mark {
  chart: ChartName
  ink: Ink
  shape: readonly Pair[]
  /** `add` fills the shape, `cut` clears it again, `line` clears a line along its outline. `draw` paints a line along an open path. */
  how?: 'add' | 'cut' | 'line' | 'draw'
  width?: number
}

const magenta = (chart: ChartName, ...shapes: Pair[][]): Mark[] => shapes.map(shape => ({ chart, ink: 'magenta' as const, shape }))
const purple = (chart: ChartName, ...shapes: Pair[][]): Mark[] => shapes.map(shape => ({ chart, ink: 'purple' as const, shape }))
const cut = (chart: ChartName, ink: Ink, ...shapes: Pair[][]): Mark[] => shapes.map(shape => ({ chart, ink, shape, how: 'cut' as const }))
const line = (chart: ChartName, ink: Ink, width: number, ...shapes: Pair[][]): Mark[] => shapes.map(shape => ({ chart, ink, shape, how: 'line' as const, width }))
const groove = (chart: ChartName, width: number, ...shapes: Pair[][]): Mark[] => shapes.map(shape => ({ chart, ink: 'groove' as const, shape, how: 'draw' as const, width }))

const marks: Mark[] = [
  // Side of the body: the long arrow, the cells above it and the shards beside the seat.
  ...magenta('side',
    [[0.592, 0.432], [0.714, 0.454], [0.869, 0.477], [1.006, 0.376], [0.858, 0.439], [0.714, 0.436]],
    [[0.605, 0.405], [0.826, 0.374], [0.919, 0.274], [0.814, 0.352], [0.671, 0.385]],
    [[0.914, 0.516], [1.177, 0.435], [1.428, 0.364], [1.428, 0.343], [1.261, 0.366], [1, 0.258], [1.222, 0.383], [1.044, 0.452]],
    [[1.442, 0.361], [1.571, 0.32], [1.442, 0.344]],
    [[-0.164, 0.418], [-0.04, 0.356], [-0.02, 0.325], [-0.137, 0.379]],
    [[-0.132, 0.363], [-0.03, 0.319], [-0.063, 0.297], [-0.117, 0.299]],
    [[-0.055, 0.292], [-0.015, 0.313], [0.029, 0.263]],
    [[-0.045, 0.405], [0.046, 0.401], [0.045, 0.299]],
    [[0.407, 0.392], [0.473, 0.419], [0.491, 0.415], [0.443, 0.396]]
  ),
  ...line('side', 'magenta', 0.004, [[-0.035, 0.388], [0.06, 0.386]]),
  ...purple('side',
    [[0.597, 0.421], [0.847, 0.433], [0.83, 0.38], [0.687, 0.402]],
    [[0.854, 0.425], [1.004, 0.362], [0.949, 0.299], [0.915, 0.294], [0.837, 0.378]],
    [[0.885, 0.508], [0.898, 0.507], [1.049, 0.39], [1.044, 0.381]],
    [[0.905, 0.506], [1.058, 0.429], [1.05, 0.397]],
    [[1.069, 0.422], [1.175, 0.378], [1.123, 0.353], [1.058, 0.378]],
    [[1.055, 0.367], [1.11, 0.344], [1.047, 0.31], [1.016, 0.329]],
    [[1.011, 0.322], [1.042, 0.307], [0.982, 0.271], [0.964, 0.258]],
    [[1.127, 0.485], [1.386, 0.458], [1.405, 0.407]],
    [[0.694, 0.53], [0.78, 0.533], [0.737, 0.496]],
    [[-0.056, 0.392], [-0.037, 0.382], [0.04, 0.285], [0.029, 0.277]],
    // Upper edge of the body, where the side turns into the slope.
    [[1.176, 0.61], [1.237, 0.579], [1.179, 0.565]],
    [[1.196, 0.555], [1.238, 0.574], [1.376, 0.503]]
  ),
  ...line('side', 'purple', 0.004, [[0.868, 0.406], [0.98, 0.359], [0.94, 0.314], [0.92, 0.312], [0.856, 0.376]], [[1.221, 0.55], [1.242, 0.56], [1.302, 0.53]]),
  ...cut('side', 'purple', [[1.076, 0.41], [1.15, 0.378], [1.122, 0.364], [1.072, 0.385]]),

  // Top of the nose: two strips that meet towards the tip, with a wedge between them.
  ...magenta('nose',
    [[1.442, 0.03], [1.442, 0.066], [1.56, 0.019], [1.665, 0.0085], [1.665, 0.0045], [1.552, 0.009]],
    [[1.405, 0.05], [1.434, 0.034], [1.434, 0.069], [1.362, 0.078]]
  ),
  ...purple('nose', [[1.442, 0], [1.442, 0.022], [1.532, 0.0045], [1.532, 0]]),

  // Front wing: endplates, flaps and main plane.
  ...magenta('fence',
    [[1.144, 0.247], [1.157, 0.244], [1.184, 0.158], [1.118, 0.165]],
    [[1.162, 0.248], [1.223, 0.246], [1.227, 0.203], [1.177, 0.204]],
    [[1.179, 0.198], [1.231, 0.197], [1.257, 0.165], [1.308, 0.15], [1.192, 0.155]]
  ),
  ...purple('fence',
    [[1.398, 0.241], [1.514, 0.231], [1.587, 0.217], [1.46, 0.196]],
    [[1.507, 0.182], [1.619, 0.205], [1.642, 0.156]]
  ),
  ...purple('flap',
    [[1.15, 0.292], [1.236, 0.292], [1.232, 0.34], [1.112, 0.714], [1.07, 0.714]],
    [[1.378, 0.71], [1.272, 0.71], [1.264, 0.652]]
  ),
  ...magenta('flap',
    [[1.352, 0.296], [1.384, 0.296], [1.412, 0.51], [1.39, 0.44]],
    [[1.438, 0.71], [1.392, 0.71], [1.28, 0.636], [1.404, 0.678]]
  ),
  ...magenta('plane',
    [[1.467, 0.316], [1.476, 0.254], [1.599, 0.14], [1.516, 0.26], [1.482, 0.343]],
    [[1.414, 0.463], [1.481, 0.184], [1.576, 0.164], [1.498, 0.214]]
  ),
  ...purple('plane', [[1.493, 0.217], [1.547, 0.087], [1.584, 0.076], [1.578, 0.149]]),

  // Rear wing endplates.
  ...magenta('tail',
    [[-0.982, 1.138], [-0.921, 1.137], [-0.833, 1.021], [-0.928, 1.022]],
    [[-0.898, 1.139], [-0.854, 1.138], [-0.716, 1.018], [-0.811, 1.02]],
    [[-1.116, 0.846], [-1.004, 0.859], [-1.031, 0.77]],
    [[-0.99, 0.853], [-0.786, 0.707], [-1.014, 0.758]]
  ),
  ...purple('tail',
    [[-0.906, 1], [-0.817, 1.005], [-0.821, 0.935]],
    [[-0.795, 1.006], [-0.704, 1.001], [-0.681, 0.835], [-0.8, 0.921]],
    [[-1.126, 1.007], [-1.089, 0.989], [-0.936, 0.883], [-1.127, 0.866]],
    [[-0.989, 0.864], [-0.931, 0.877], [-0.738, 0.759], [-0.778, 0.718]],
    [[-0.997, 0.739], [-0.795, 0.699], [-0.861, 0.623]],
    [[-1.004, 0.719], [-0.884, 0.612], [-0.904, 0.561], [-0.938, 0.562]]
  ),

  // Floor: the turned-up outer edge.
  ...magenta('skirt', [[-0.358, 0.198], [-0.313, 0.13], [-0.362, 0.091]], [[-0.308, 0.125], [-0.201, 0.08], [-0.352, 0.085]]),
  ...cut('skirt', 'magenta', [[-0.353, 0.155], [-0.332, 0.127], [-0.355, 0.107]]),
  ...magenta('floor',
    [[-0.392, 0.605], [-0.391, 0.528], [-0.298, 0.568], [-0.304, 0.604]],
    [[-0.292, 0.609], [-0.289, 0.573], [-0.194, 0.609], [-0.204, 0.614]],
    [[0.096, 0.608], [0.118, 0.598], [0.221, 0.6], [0.172, 0.612]]
  ),
  ...line('floor', 'magenta', 0.004, [[-0.378, 0.592], [-0.379, 0.55], [-0.311, 0.579], [-0.312, 0.593]]),
  ...purple('floor',
    [[-0.17, 0.611], [-0.173, 0.59], [-0.101, 0.595], [-0.079, 0.612]],
    [[-0.088, 0.601], [-0.065, 0.589], [0.063, 0.608], [0.036, 0.62]]
  ),

  // Joints between panels.
  ...groove('side', 0.0022, [[0.553, 0.05], [0.553, 0.56]]),
  ...groove('nose', 0.0022, [[1.182, 0], [1.182, 0.2]])
]

let sheet: Uint8Array<ArrayBuffer> | undefined
/** Distances for magenta, purple and joints in red, green and blue. 128 is the edge. */
export function paintSheet() {
  if (sheet) return sheet
  const pixels = new Uint8Array(new ArrayBuffer(SHEET * SHEET * 4))
  const reach = SPREAD / TEXEL
  for (const { chart, ink, shape, how = 'add', width = 0 } of marks) {
    const { at, size, from } = charts[chart], channel = ink === 'magenta' ? 0 : ink === 'purple' ? 1 : 2
    const points = shape.map(([a, b]): Pair => [at[0] + (a - from[0]) / TEXEL, at[1] + (b - from[1]) / TEXEL])
    const us = points.map(p => p[0]), vs = points.map(p => p[1]), n = points.length
    const u0 = Math.max(at[0], Math.floor(Math.min(...us) - reach)), u1 = Math.min(at[0] + size[0] - 1, Math.ceil(Math.max(...us) + reach))
    const v0 = Math.max(at[1], Math.floor(Math.min(...vs) - reach)), v1 = Math.min(at[1] + size[1] - 1, Math.ceil(Math.max(...vs) + reach))
    const open = how === 'draw', half = width / 2 / TEXEL
    const edges = points.flatMap(([bx, by], i): number[] => {
      if (open && !i) return []
      const [ax, ay] = points[(i - 1 + n) % n], dx = bx - ax, dy = by - ay
      return [ax, ay, dx, dy, 1 / (dx * dx + dy * dy)]
    })
    for (let y = v0; y <= v1; y++) for (let x = u0; x <= u1; x++) {
      let square = Infinity, inside = false
      for (let i = 0; i < edges.length; i += 5) {
        const px = x + 0.5 - edges[i], py = y + 0.5 - edges[i + 1], dx = edges[i + 2], dy = edges[i + 3]
        const t = Math.min(1, Math.max(0, (px * dx + py * dy) * edges[i + 4])), qx = px - t * dx, qy = py - t * dy
        square = Math.min(square, qx * qx + qy * qy)
        if ((py < 0) !== (py < dy) && px < py / dy * dx) inside = !inside
      }
      const near = Math.sqrt(square)
      const filled = how === 'add' || how === 'cut'
      const distance = filled ? (inside ? near : -near) : half - near
      const value = Math.min(255, Math.max(0, 128 + distance / reach * 127)), i = (y * SHEET + x) * 4 + channel
      pixels[i] = how === 'add' || how === 'draw' ? Math.max(pixels[i], value) : Math.min(pixels[i], 256 - value)
    }
  }
  return sheet = pixels
}
