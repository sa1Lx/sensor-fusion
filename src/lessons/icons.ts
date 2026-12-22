import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const cache = new Map<string, string>()

/** Inline a Lucide icon as decorative SVG markup. Runs at build time only. */
export function icon(name: string): string {
  let svg = cache.get(name)
  if (!svg) {
    svg = readFileSync(join(process.cwd(), 'node_modules/lucide-static/icons', `${name}.svg`), 'utf8')
      .replace(/<!--[\s\S]*?-->\s*/, '')
      .replace(/\s*\n\s*/g, ' ')
      .replace('<svg', '<svg aria-hidden="true"')
      .trim()
    cache.set(name, svg)
  }
  return svg
}
