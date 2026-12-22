// Serves each lesson's media folder at /day-NN/media/, in dev and in the build,
// so Markdown can keep using ./media/name without knowing about the site.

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
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf'
}

export async function getStaticPaths() {
  const lessons = await getLessons()
  return lessons.flatMap(lesson => lesson.data.media.map(file => ({ params: { day: lesson.id, file } })))
}

export const GET: APIRoute = ({ params }) => {
  const file = join(process.cwd(), 'content', params.day!, 'media', params.file!)
  return new Response(readFileSync(file), {
    headers: { 'Content-Type': types[extname(file).toLowerCase()] ?? 'application/octet-stream' }
  })
}
