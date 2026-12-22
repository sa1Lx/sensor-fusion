// Search index, fetched the first time the search dialog opens.

import type { APIRoute } from 'astro'
import { getLessons } from '../lessons/index.ts'

export const GET: APIRoute = async () => {
  const lessons = await getLessons()
  const entries = lessons.flatMap(({ data }) => data.entries.map(entry => ({
    day: `Day ${data.number}`,
    label: entry.label,
    body: entry.body,
    href: `${data.id}/${entry.anchor ? '#' + entry.anchor : ''}`
  })))
  return new Response(JSON.stringify(entries), { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}
