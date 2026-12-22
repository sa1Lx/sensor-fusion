// Deployment settings shared by the Astro build, the preview server and the tests.
// Override with environment variables. See docs/deployment.md.
//
//   SITE_URL   Origin of the published site, without a path.
//   BASE_PATH  Path the site is served from. Use "/" for a custom domain.

const segments = (process.env.BASE_PATH || '/sensor-fusion/').split('/').filter(Boolean).join('/')

export const siteUrl = (process.env.SITE_URL || 'https://sa1lx.github.io').replace(/\/+$/, '')
export const basePath = segments ? `/${segments}/` : '/'
