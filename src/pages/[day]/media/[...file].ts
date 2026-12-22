// Serves each lesson's media folder at /day-NN/media/, in dev and in the build,
// so Markdown can keep using ./media/name without knowing about the site.
// Subfolders work too: media/data/run.csv is served at /day-NN/media/data/run.csv.

import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { APIRoute } from 'astro'
import { getLessons } from '../../../lessons/index.ts'

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf'
}

// Only files found in a lesson's media folder get an address, so nothing else can be requested.
export async function getStaticPaths() {
  const lessons = await getLessons()
  return lessons.flatMap(lesson => lesson.data.media.map(file => ({
    params: { day: lesson.id, file },
    props: { source: join(process.cwd(), 'content', lesson.id, 'media', ...file.split('/')) }
  })))
}

export const GET: APIRoute = ({ props }) =>
  new Response(readFileSync(props.source), {
    headers: { 'Content-Type': types[extname(props.source).toLowerCase()] ?? 'application/octet-stream' }
  })
