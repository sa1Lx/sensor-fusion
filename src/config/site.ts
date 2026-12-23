// Site-wide copy and metadata. Deployment URLs live in site.config.mjs.

export const site = {
  name: 'Sensor Fusion',
  tagline: 'How imperfect measurements become reliable estimates of motion.',
  description: 'A hands-on learning path through sensor fusion, state estimation, instrumentation and vehicle dynamics for Formula Student, with interactive simulations of IMU drift and Kalman filtering.',
  author: 'Sailesh',
  language: 'en',
  locale: 'en_GB',
  /** What a phone paints around the page: black over the homepage picture, otherwise the tone of the header. */
  themeColor: { home: '#000000', dark: '#191c1f', light: '#d5d8d7' },
  repository: 'https://github.com/sa1Lx/sensor-fusion',
  /** Site-relative path of a privacy page, for example 'privacy/'. The footer links to it once it is set. */
  privacy: ''
}

/** Join a site-relative path to the configured base path. */
export const href = (path = '') => import.meta.env.BASE_URL.replace(/\/?$/, '/') + path.replace(/^\//, '')

/** Absolute URL for canonical links, the sitemap and social cards. */
export const absolute = (path = '') => new URL(href(path), import.meta.env.SITE).href
