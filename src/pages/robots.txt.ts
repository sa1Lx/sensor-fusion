// Crawlers only honour robots.txt at the root of a host. Under a GitHub Pages
// project path this file is inert; it takes effect once the site has its own domain.
import type { APIRoute } from 'astro'
import { absolute } from '../config/site.ts'

export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${absolute('sitemap.xml')}\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
