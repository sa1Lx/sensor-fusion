// Upgrades a lesson's opening figure to a 3D scene when src/scenes/lessons has
// one for its figure name. The 2D figure is in the HTML and stays as the
// fallback: without WebGL, or if the scene fails to load, the page is unchanged.

interface LessonScene { dispose(): void }
interface SceneModule { mount(host: HTMLElement, options: { reducedMotion: boolean }): LessonScene }

const scenes = import.meta.glob<SceneModule>('../scenes/lessons/*.ts')

/** Opens a drawing context to see whether there is one, and gives it back. */
function webgl(): boolean {
  const context = document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return Boolean(context)
}

const figure = document.querySelector<HTMLElement>('.lesson-figure[data-scene]')
const host = figure?.querySelector<HTMLElement>('.lesson-scene')
const load = figure ? scenes[`../scenes/lessons/${figure.dataset.scene}.ts`] : undefined

if (figure && host && load) {
  const start = async () => {
    // The plain figure waits a moment for the scene. Without one it comes up at once.
    if (!webgl()) return figure.classList.remove('staged')
    try {
      const { mount } = await load()
      host.hidden = false
      const scene = mount(host, { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches })
      figure.classList.add('has-scene')
      // A page that the browser keeps for the Back button comes back as it was, so its scene has to stay.
      addEventListener('pagehide', event => { if (!event.persisted) scene.dispose() })
    } catch (error) {
      // The plain figure is still there, so a failed scene costs the reader nothing.
      if (import.meta.env.DEV) console.error('Lesson scene failed to start:', error)
      host.hidden = true
      host.replaceChildren()
      figure.classList.remove('has-scene', 'staged')
    }
  }
  // The scene is fetched after the page has loaded, so the text is never kept waiting.
  if (document.readyState === 'complete') void start()
  else addEventListener('load', () => void start(), { once: true })
}
