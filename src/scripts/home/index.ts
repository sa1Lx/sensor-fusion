// Homepage entry point. The page is complete without any of this: the copy,
// the lessons and the final drift figures are in the HTML. Each part below
// enhances one section, and the 3D engine is fetched only when it can be used.

import { initPath } from './path.ts'
import { initDrift } from './drift.ts'
import { initCar } from './car.ts'

initPath()
initDrift()
initCar()

// GSAP and the story controller load after the first paint. Three.js loads later still, inside the story.
const story = () => import('./story.ts').then(({ initStory }) => initStory(() => import('../../scenes/imu/scene.ts')))
if (document.readyState === 'complete') story()
else addEventListener('load', story, { once: true })

// The diffusion exhibit is optional and loads after the page.
const diffusion = () => import('./diffusion.ts').then(({ initDiffusion }) => initDiffusion()).catch(() => {})
if (document.readyState === 'complete') void diffusion()
else addEventListener('load', () => void diffusion(), { once: true })
