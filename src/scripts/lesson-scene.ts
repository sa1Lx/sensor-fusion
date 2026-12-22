// Upgrades a lesson's opening figure to a 3D scene when src/scenes/lessons has
// one for its figure name. The 2D figure is in the HTML and stays as the
// fallback: without WebGL, or if the scene fails to load, the page is unchanged.

interface LessonScene { dispose(): void }
interface SceneModule { mount(host: HTMLElement, options: { reducedMotion: boolean }): LessonScene }

const scenes = import.meta.glob<SceneModule>('../scenes/lessons/*.ts')

function webgl(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'))
  } catch {
    return false
  }
}

const figure = document.querySelector<HTMLElement>('.lesson-figure[data-scene]')
const host = figure?.querySelector<HTMLElement>('.lesson-scene')
const load = figure ? scenes[`../scenes/lessons/${figure.dataset.scene}.ts`] : undefined

if (figure && host && load && webgl()) {
  const start = async () => {
    try {
      const { mount } = await load()
      host.hidden = false
      const scene = mount(host, { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
      figure.classList.add('has-scene')
      addEventListener('pagehide', () => scene.dispose(), { once: true })
    } catch (error) {
      // The plain figure is still there, so a failed scene costs the reader nothing.
      if (import.meta.env.DEV) console.error('Lesson scene failed to start:', error)
      host.hidden = true
      host.replaceChildren()
      figure.classList.remove('has-scene')
    }
  }
  // The scene is fetched after the page has loaded, so the text is never kept waiting.
  if (document.readyState === 'complete') void start()
  else addEventListener('load', () => void start(), { once: true })
}
