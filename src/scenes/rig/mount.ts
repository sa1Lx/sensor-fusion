// Puts a single set into an element of the page. Lessons use it for their opening scene.

import { createStage, type CreateSet, type Frame, type Stage } from './stage.ts'

export interface MountOptions {
  still: boolean
  /** Describes the picture for people who cannot see it. */
  label: string
  /** Starting progress. */
  p?: number
  /** The canvas takes keyboard focus when the reader can turn or push something in it. */
  focusable?: boolean
  onShow?(): void
  onFrame?(frame: Frame): void
  onLost?(): void
}
export interface Mounted { stage: Stage; canvas: HTMLCanvasElement; cue(p: number): void; dispose(): void }

export function mountSet(host: HTMLElement, create: CreateSet, options: MountOptions): Mounted {
  const canvas = document.createElement('canvas')
  canvas.className = 'set-canvas'
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', options.label)
  if (options.focusable) canvas.tabIndex = 0
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y'
  host.prepend(canvas)
  const stage = createStage({
    canvas, still: options.still,
    onShow: () => options.onShow?.(),
    onFrame: (_, frame) => options.onFrame?.(frame),
    onLost: options.onLost
  })
  stage.add('set', async () => create)
  let seen = true
  const sync = () => stage.setActive(seen && !document.hidden)
  const observer = new IntersectionObserver(entries => { seen = entries.at(-1)!.isIntersecting; sync() })
  observer.observe(canvas)
  document.addEventListener('visibilitychange', sync)
  stage.cue('set', options.p ?? 0)
  sync()
  return {
    stage, canvas,
    cue: p => stage.cue('set', p),
    dispose() { observer.disconnect(); document.removeEventListener('visibilitychange', sync); stage.dispose(); canvas.remove() }
  }
}
