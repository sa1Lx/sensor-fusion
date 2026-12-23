// Homepage entry point. The page is complete without any of this: the copy, the
// lessons and the final figures are in the HTML. Each part below adds to one act,
// and the 3D engine is fetched after the page has loaded.

import { direct } from './director.ts'
import { init as apron } from './apron.ts'
import { init as sensor } from './sensor.ts'
import { init as silicon } from './silicon.ts'
import { init as signal } from './signal.ts'
import { init as ramp } from './ramp.ts'
import { init as drift } from './drift.ts'
import { init as diffusion } from './diffusion.ts'
import { init as path } from './path.ts'
import { init as map } from './map.ts'

direct({
  apron: async () => (await import('../../scenes/home/apron.ts')).create,
  sensor: async () => (await import('../../scenes/home/sensor.ts')).create,
  silicon: async () => (await import('../../scenes/home/silicon.ts')).create,
  signal: async () => (await import('../../scenes/home/signal.ts')).create,
  ramp: async () => (await import('../../scenes/home/ramp.ts')).create,
  strip: async () => (await import('../../scenes/home/strip.ts')).create,
  cloud: async () => (await import('../../scenes/home/cloud.ts')).create,
  paddock: async () => (await import('../../scenes/home/paddock.ts')).create,
  map: async () => (await import('../../scenes/home/map.ts')).create
}, [apron, sensor, silicon, signal, ramp, drift, diffusion, path, map])
