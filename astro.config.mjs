import { defineConfig } from 'astro/config'
import { siteUrl, basePath } from './site.config.mjs'

// Astro reports anonymous usage data during dev and build unless it is told not to.
// It is off for this project, so a build makes no outside requests. Delete this line to take part.
process.env.ASTRO_TELEMETRY_DISABLED ??= '1'

export default defineConfig({
  site: siteUrl,
  base: basePath,
  output: 'static',
  outDir: 'dist',
  trailingSlash: 'always',
  build: { format: 'directory', assets: '_astro' },
  devToolbar: { enabled: false },
  server: { host: '127.0.0.1' },
  vite: {
    build: { chunkSizeWarningLimit: 900 }
  }
})
