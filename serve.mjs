// Serves the built site from dist/ at the configured base path, the way
// GitHub Pages serves it under /sensor-fusion/. Used by `npm run preview`
// and by the browser tests.

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { basePath } from './site.config.mjs'

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.pdf': 'application/pdf', '.csv': 'text/csv; charset=utf-8'
}

export function preview(port = 4173, base = basePath) {
  return createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (base !== '/' && (path === '/' || path === base.slice(0, -1))) return res.writeHead(302, { Location: base }).end()
      if (!path.startsWith(base)) throw Error()
      if (path.endsWith('/')) path += 'index.html'
      const file = resolve('dist', path.slice(base.length))
      if (!file.startsWith(resolve('dist') + sep)) throw Error()
      const data = await readFile(file)
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(data)
    } catch {
      // Like the static hosts, answer a missing address with the site's own 404 page.
      const page = await readFile(resolve('dist', '404.html')).catch(() => null)
      if (page) res.writeHead(404, { 'Content-Type': types['.html'] }).end(page)
      else res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Page unavailable')
    }
  }).listen(port, '127.0.0.1')
}

if (import.meta.main) {
  preview()
  console.log(`Preview at http://127.0.0.1:4173${basePath}`)
}
