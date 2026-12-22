import { fileURLToPath } from 'node:url'
import { join, sep } from 'node:path'
import type { Loader } from 'astro/loaders'
import { lessonIds, renderLesson } from './render.ts'

/** Content loader for content/day-NN folders. Rebuilds a lesson when its files change in dev. */
export function lessonLoader(): Loader {
  return {
    name: 'lesson-loader',
    async load({ store, parseData, generateDigest, watcher, config, logger }) {
      const root = fileURLToPath(config.root)
      const content = join(root, 'content') + sep

      async function sync() {
        const ids = lessonIds(root)
        for (const key of store.keys()) if (!ids.includes(key)) store.delete(key)
        for (const id of ids) {
          const { html, ...fields } = renderLesson(root, id)
          const data = await parseData({ id, data: fields })
          store.set({ id, data, rendered: { html }, digest: generateDigest(html + JSON.stringify(fields)) })
        }
        logger.info(`Loaded ${ids.length} lesson(s)`)
      }

      await sync()
      watcher?.add(content)
      watcher?.on('all', (_event, path) => {
        if (path.startsWith(content)) sync().catch(error => logger.error(String(error)))
      })
    }
  }
}
