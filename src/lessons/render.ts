// Turns content/day-NN into the data and HTML for one lesson page.
// Equations are typeset by KaTeX at build time, so the published HTML carries
// both the visual layout and MathML that search engines and readers can parse.

import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import MarkdownIt from 'markdown-it'
import katex from 'katex'
import hljs from 'highlight.js'
import { icon } from './icons.ts'
import { plain, resourcePath, resourceGroups, essentialSeconds, type ResourceStage } from './resources.ts'
import { adSlot } from '../config/ads.ts'

export interface SearchEntry { label: string; anchor: string; body: string }
export interface Topic { label: string; anchor: string }
export interface LessonData {
  id: string
  number: string
  title: string
  summary: string
  summaryHtml: string
  topics: Topic[]
  entries: SearchEntry[]
  resourceCount: number
  /** Local storage keys of every checkbox on the page, for progress. */
  track: string[]
  duration: string
  figure: string
  staged: boolean
  css: boolean
  js: boolean
  media: string[]
}
export interface Lesson extends LessonData { html: string }

const md = new MarkdownIt({
  html: true,
  highlight: (code, language) => hljs.getLanguage(language) ? hljs.highlight(code, { language }).value : ''
})
const esc = md.utils.escapeHtml

// Anchors published before the slug rule existed. Keep them stable.
const anchors = new Map([
  ['Learning resources', 'resources'],
  ['Wheel speed sensor', 'wheel-speed'],
  ['Suspension potentiometers', 'suspension-travel']
])
export const slug = (title: string) => anchors.get(title) ??
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Give math its own tokens so code samples and escaped dollars survive.
md.inline.ruler.before('escape', 'equation', (state, silent) => {
  const pos = state.pos
  if (state.src[pos] !== '$') return false
  const delimiter = state.src.startsWith('$$', pos) ? '$$' : '$'
  const start = pos + delimiter.length
  const end = state.src.indexOf(delimiter, start)
  if (end <= start) return false
  if (!silent) state.push('html_inline', '', 0).content =
    katex.renderToString(state.src.slice(start, end), { displayMode: delimiter === '$$' })
  state.pos = end + delimiter.length
  return true
})

const weights = `<div class="weights panel">
  <label for="sigma">Standard deviation of reading B</label>
  <output id="sigmaValue" for="sigma">2.0 m/s</output>
  <input type="range" id="sigma" min="0.5" max="4" value="2" step="0.1">
  <div class="scale"><span>A: 20 m/s</span><b id="estimate" aria-live="polite">20.80 m/s</b><span>B: 24 m/s</span></div>
  <div id="shares">Weight of A 80%, weight of B 20%</div></div>`

/** The words of a line without its markup, for the search. A symbol gives the characters it shows. An equation
    on a line of its own is left out, because its fractions would run together. */
const spoken = (token: { children: { type: string; content: string }[] | null }) => (token.children ?? []).map(({ type, content }) => {
  if (type === 'text' || type === 'code_inline') return content
  if (type !== 'html_inline') return type.endsWith('break') ? ' ' : ''
  const math = content.startsWith('<span class="katex-display"') ? '' : /<math[\s\S]*?<\/math>/.exec(content)?.[0] ?? ''
  return md.utils.unescapeAll(math.replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/<[^>]+>/g, ''))
}).join('').replace(/^\[ \] |\{\{.*\}\}/g, '').replace(/\s+/g, ' ').trim()

/** Optional `key: value` lines between `---` fences at the top of index.md. */
function frontmatter(source: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)
  const fields: Record<string, string> = {}
  if (!match) return { fields, body: source }
  for (const line of match[1].split(/\r?\n/)) {
    const split = line.indexOf(':')
    if (split > 0) fields[line.slice(0, split).trim()] = line.slice(split + 1).trim()
  }
  return { fields, body: source.slice(match[0].length) }
}

function viewing(seconds: number) {
  const minutes = Math.round(seconds / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min of video` : `${minutes} min of video`
}

export function renderLesson(root: string, id: string): Lesson {
  const folder = join(root, 'content', id)
  const read = (file: string) => readFileSync(join(folder, file), 'utf8')
  const { fields, body: source } = frontmatter(read('index.md'))
  const groups = JSON.parse(read('resources.json'))
  const stages: ResourceStage[] | undefined = groups.stages
  const items = stages ? stages.flatMap(stage => stage.items) : Object.values<any>(groups).flat()
  const path = stages && resourcePath(id, stages, esc, icon, md.render(groups.guide || ''))
  const inline = source.includes('{{stage:')
  const cards = path ? path.opener + (inline ? '' : path.sections.join('')) : resourceGroups(groups, esc, icon)

  const tokens = md.parse(source, {})
  if (tokens[0]?.tag !== 'h1' || tokens[3]?.type !== 'paragraph_open') {
    throw new Error(`${id}: index.md must start with one H1 followed by a short paragraph`)
  }
  const title = tokens[1].content
  const summary = tokens[4].content
  const summaryHtml = md.renderer.render(tokens.slice(3, 6), md.options, {})
  const topics: Topic[] = []
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open' && token.tag !== 'h1') {
      const label = tokens[i + 1].content
      token.attrSet('id', slug(label))
      if (token.tag === 'h2') topics.push({ label, anchor: slug(label) })
    }
  }

  const track: string[] = []
  const html = md.renderer.render(tokens.slice(6), md.options, {})
    .replace('<p>{{weights}}</p>', weights)
    .replace('<p>{{resources}}</p>', cards)
    .replace(/<p>\{\{stage:(\d+)\}\}<\/p>/g, (_, n) => {
      const section = path?.sections[n - 1]
      if (!section) throw new Error(`${id}: unknown resource stage ${n}`)
      return section
    })
    .replace(/<p>\{\{ad\}\}<\/p>/g, () => adSlot('in-article'))
    .replace(/<li>\[ \] (.*?)<\/li>/g, (_, text) => {
      track.push(`${id}-${track.length + 1}`)
      return `<li class="check"><label><input type="checkbox" data-question="${track.at(-1)}"><span>${text}</span></label></li>`
    })
  for (const item of items) if (stages) track.push(`${id}-resource-${item.url}`)

  const entries: SearchEntry[] = []
  let section: SearchEntry | undefined
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open') {
      const next: SearchEntry = { label: spoken(tokens[i + 1]), anchor: String(token.attrGet('id') || ''), body: '' }
      section = next
      entries.push(next)
    } else if (token.type === 'inline' && section && tokens[i - 1].type !== 'heading_open') section.body = `${section.body} ${spoken(token)}`.trim()
  }
  for (const item of items) {
    const stage = stages?.findIndex(s => s.items.includes(item)) ?? -1
    entries.push({ label: item.title, anchor: stages ? 'stage-' + (stage + 1) : 'resources', body: `${item.summary} ${plain(item.source)}` })
  }

  const mediaDir = join(folder, 'media')
  // Every file under media/, as a path relative to it with forward slashes.
  const media = existsSync(mediaDir)
    ? readdirSync(mediaDir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => relative(mediaDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .sort()
    : []
  const seconds = stages ? essentialSeconds(stages) : 0
  return {
    id, number: id.slice(4), title, summary, summaryHtml, topics, html, entries, track, media,
    resourceCount: items.length,
    duration: fields.duration || (seconds ? viewing(seconds) : ''),
    figure: fields.figure || '',
    staged: Boolean(stages),
    css: media.includes('lesson.css'),
    js: media.includes('lesson.js')
  }
}

/** Published lesson folders in numeric order. */
export function lessonIds(root: string): string[] {
  return readdirSync(join(root, 'content'))
    .filter(id => /^day-\d+$/.test(id))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
}
