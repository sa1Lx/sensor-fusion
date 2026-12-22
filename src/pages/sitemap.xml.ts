// Sitemap generated from the lesson collection, so a new day appears without further edits.
import type { APIRoute } from 'astro'
import { site, absolute } from '../config/site.ts'
import { getLessons } from '../lessons/index.ts'

export const GET: APIRoute = async () => {
  const lessons = await getLessons()
  const urls = [absolute(), ...lessons.map(lesson => absolute(`${lesson.data.id}/`))]
  // A privacy page joins the list once src/config/site.ts names one.
  if (site.privacy) urls.push(absolute(site.privacy))
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url><loc>${url}</loc></url>`).join('\n')}
</urlset>
`
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
}
