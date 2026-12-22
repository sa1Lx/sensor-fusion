import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, rmSync, existsSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import katex from 'katex'
import hljs from 'highlight.js'
import { resourcePath } from './resource-path.mjs'

const read = path => readFileSync(path, 'utf8')
const icon = name => read(`node_modules/lucide-static/icons/${name}.svg`).replace('<svg', '<svg aria-hidden="true"')
const md = new MarkdownIt({
  html: true,
  highlight: (code, language) => hljs.getLanguage(language)
    ? hljs.highlight(code, { language }).value : ''
})
const esc = md.utils.escapeHtml
const anchors = new Map([
  ['Learning resources', 'resources'],
  ['Wheel speed sensor', 'wheel-speed'],
  ['Suspension potentiometers', 'suspension-travel']
])
const slug = title => anchors.get(title) ??
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

rmSync('dist', { recursive: true, force: true })
cpSync('assets', 'dist/assets', { recursive: true })
const copy = (file, name) => cpSync(`node_modules/${file}`, `dist/assets/${name}`, { recursive: true })
copy('katex/dist/katex.min.css', 'katex.css')
copy('katex/dist/fonts', 'fonts')
copy('highlight.js/styles/github-dark.min.css', 'code.css')
copy('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2')
copy('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', 'mono.woff2')
for (const pkg of ['katex', 'highlight.js', 'lucide-static', '@fontsource-variable/inter', '@fontsource/ibm-plex-mono']) {
  copy(`${pkg}/LICENSE`, `licenses/${pkg.split('/').pop()}.txt`)
}

function resources(groups) {
  return Object.entries(groups).map(([group, items]) => `<h3>${esc(group)}</h3>` +
    items.map(item => `<a class="resource panel" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
      <span class="tile">${icon(item.duration ? 'circle-play' : 'file-text')}</span>
      <span><span class="meta">${[item.source, item.level, item.duration].filter(Boolean).map(esc).join(' &nbsp;·&nbsp; ')}</span>
      <strong>${esc(item.title)}</strong>${esc(item.summary)}</span>${icon('arrow-up-right')}</a>`).join('')
  ).join('')
}

const weights = `<div class="weights panel">
  <label for="sigma">Standard deviation of reading B</label>
  <output id="sigmaValue" for="sigma">2.0 m/s</output>
  <input type="range" id="sigma" min="0.5" max="4" value="2" step="0.1">
  <div class="scale"><span>A · 20 m/s</span><b id="estimate" aria-live="polite">20.80 m/s</b><span>B · 24 m/s</span></div>
  <div id="shares">Weight of A 80% · Weight of B 20%</div></div>`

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

function lesson(id) {
  const folder = `content/${id}`
  const source = read(`${folder}/index.md`)
  const groups = JSON.parse(read(`${folder}/resources.json`))
  const stages = groups.stages
  const items = stages ? stages.flatMap(stage=>stage.items) : Object.values(groups).flat()
  const path = stages && resourcePath(id, stages, esc, icon, md.render(groups.guide || ''))
  const inline = source.includes('{{stage:')
  const cards = path ? path.opener + (inline ? '' : path.sections.join('')) : resources(groups)
  const topics = []
  const tokens = md.parse(source, {})
  const title = tokens[1].content
  const summary = tokens[4].content
  let question = 0
  for (const [i, t] of tokens.entries()) {
    if (t.type === 'heading_open' && t.tag !== 'h1') {
      const label = tokens[i+1].content
      t.attrSet('id', slug(label))
      if (t.tag === 'h2') topics.push(label)
    }
  }
  const html = md.renderer.render(tokens, md.options, {})
    .replace('<p>{{weights}}</p>', weights)
    .replace('<p>{{resources}}</p>', cards)
    .replace(/<p>\{\{stage:(\d+)\}\}<\/p>/g, (_, n) => {
      const section = path?.sections[n-1]
      if (!section) throw new Error(`${id}: unknown resource stage ${n}`)
      return section
    })
    .replace(/<li>\[ \] (.*?)<\/li>/g, (_, text) =>
      `<li class="check"><label><input type="checkbox" data-question="${id}-${++question}">${text}</label></li>`)
  const entries = []
  let section
  for (const [i,t] of tokens.entries()) {
    if (t.type === 'heading_open') {
      section = { label: tokens[i+1].content, anchor: t.attrGet('id') || '', body: '' }
      entries.push(section)
    } else if (t.type === 'inline') section.body += ' ' + t.content
  }
  for (const item of items) {
    const stage = stages?.findIndex(s=>s.items.includes(item))
    entries.push({ label:item.title, anchor:stages ? 'stage-'+(stage+1) : 'resources', body:item.summary+' '+item.source })
  }
  mkdirSync(`dist/${id}`, { recursive:true })
  if (existsSync(`${folder}/media`)) cpSync(`${folder}/media`, `dist/${id}/media`, { recursive:true })
  return { id, number:id.slice(4), title, summary, topics, html, entries, count:items.length,
    staged: Boolean(stages), css: existsSync(`${folder}/media/lesson.css`), js: existsSync(`${folder}/media/lesson.js`) }
}
const days = readdirSync('content').filter(id => /^day-\d+$/.test(id))
  .sort((a,b) => Number(a.slice(4))-Number(b.slice(4))).map(lesson)

function diagram() {
  const labels = [
    ['Wheel speed sensor', 30, 54, 325, 74, 295],
    ['Load cell', 30, 250, 346, 204, 290],
    ['IMU', 930, 54, 502, 163, 601],
    ['Suspension potentiometers', 930, 250, 625, 192, 693]
  ]
  return `<figure class="diagram panel">
    <div class="drawing">
      <img src="assets/vehicle.svg" alt="Illustrative top view of a Formula Student car with its nose to the left">
      <svg viewBox="0 0 960 300" aria-label="Explore the sensors">
        ${labels.map(([label,x,y,cx,cy,bend]) => {
          const left = x < 480
          const lines = label.length > 18 ? label.split(' ') : [label]
          return `<a href="day-01/#${slug(label)}">
            <path d="M${x} ${y+10}H${bend}L${cx} ${cy}"/>
            <circle cx="${cx}" cy="${cy}" r="10"/><circle cx="${cx}" cy="${cy}" r="4"/>
            <text text-anchor="${left?'start':'end'}">${lines.map((line,i) =>
              `<tspan x="${x}" y="${y-19*(lines.length-i-1)}">${line}</tspan>`).join(' ')}</text></a>`
        }).join('')}
      </svg>
    </div>
    <div class="sensors">${labels.map(([label]) => `<a href="day-01/#${slug(label)}">${label}</a>`).join('')}</div>
    <figcaption><span>FIG. 01</span> Planned sensors · Illustrative positions <small>${icon('mouse-pointer-2')} Select a sensor to explore</small></figcaption>
  </figure>`
}

function overview() {
  return `<h1>Sensor Fusion</h1>
    <p class="intro">How can we estimate the motion of a Formula Student car from wheel speed, inertial measurements, suspension travel and force?</p>
    ${diagram()}
    <div class="path-title"><h2>Learning path</h2><span>${days.length} ${days.length===1?'day':'days'}</span></div>
    ${days.map(d => `<a data-day="${d.id}" class="panel lesson" href="${d.id}/">
      <span class="day-tile">DAY<b>${d.number}</b></span>
      <span><strong>${esc(d.title)}</strong>
      <span class="meta">${icon('book-open')} ${d.topics.length} sections <i></i> ${icon('library')} ${d.count} resources</span></span>
      <span class="cta"><span>Start reading</span>${icon('arrow-right')}</span></a>`).join('')}`
}

function page(day, index) {
  const root = day ? '../' : './'
  const next = days[index+1]
  const prev = days[index-1]
  const title = day ? day.title : 'Overview'
  const search = days.flatMap(d => d.entries.map(e => ({
    ...e, day:`Day ${d.number}`, href:`${root}${d.id}/${e.anchor?'#'+e.anchor:''}`
  })))
  const nav = days.map(d => `<details ${d===(day||days[0])?'open':''}>
    <summary><span>Day ${d.number}</span>${icon('chevron-down')}</summary>
    <a class="nav-title ${day===d?'current':''}" href="${root}${d.id}/">${esc(d.title)}</a>
    <div class="topics">${d.topics.map(t => `<a href="${root}${d.id}/#${slug(t)}">${esc(t)}</a>`).join('')}</div>
  </details>`).join('')
  const article = day && `<article><div class="eyebrow">Day ${day.number}</div>${day.html}
    <button id="complete" data-day="${day.id}" aria-pressed="false">${icon('check')}<span>Mark day complete</span></button>
    <footer class="byline">Authored by Sailesh</footer>
    <nav class="pages"><a href="${prev?'../'+prev.id+'/':'../'}">${icon('arrow-left')} ${prev?'Day '+prev.number:'Overview'}</a>
    ${next?`<a href="../${next.id}/">Day ${next.number} ${icon('arrow-right')}</a>`:''}</nav>
    </article>`
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Sensor Fusion</title>
<meta name="description" content="${esc(day?.summary || 'Learn vehicle state estimation and sensor fusion for Formula Student.')}">
<link rel="icon" href="${root}assets/mark.svg">
${day?['katex','code'].map(s=>`<link rel="stylesheet" href="../assets/${s}.css">`).join(''):''}
<link rel="stylesheet" href="${root}assets/style.css">
<script src="${root}assets/site.js" defer></script>
${day?.staged ? '<link rel="stylesheet" href="../assets/resources.css"><script type="module" src="../assets/resources.js"></script>' : ''}
${day?.css ? '<link rel="stylesheet" href="./media/lesson.css">' : ''}
${day?.js ? '<script type="module" src="./media/lesson.js"></script>' : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header>
  <button class="square" id="menu" aria-label="Toggle navigation" aria-expanded="false" aria-controls="sidebar">${icon('menu')}</button>
  <a class="brand" href="${root}"><img width="35" height="28" src="${root}assets/mark.svg" alt="">Sensor Fusion</a>
  <div class="crumb">${day?`<a href="${root}">Overview</a>${icon('chevron-right')}Day ${day.number}`:'Overview'}</div>
  <button id="search" aria-label="Search notes">${icon('search')}<span>Search notes</span><kbd>Ctrl K</kbd></button>
  <button class="square" id="theme" aria-label="Switch theme">${icon('sun')}${icon('moon')}</button>
</header>
<div id="shade"></div>
<aside id="sidebar">
  <nav aria-label="Guide">
    <a class="home ${day?'':'active'}" href="${root}">${icon('house')} Overview</a>
    <div class="label">Learning path</div>
    ${nav}
  </nav>
  <div class="progress"><div>Your progress <span id="count"></span></div><progress max="${days.length}" value="0" aria-label="Days completed"></progress></div>
</aside>
<main id="main"><div class="wrap">${article||overview()}</div></main>
<dialog aria-label="Search notes">
  <form method="dialog">${icon('search')}<input type="search" placeholder="Search notes and resources" aria-label="Query" autofocus>
  <button type="button" class="square" aria-label="Close search">${icon('x')}</button></form>
  <div id="results"></div>
</dialog>
<script type="application/json" id="index">${JSON.stringify(search).replace(/</g,'\\u003c')}</script>
</body></html>`
}
writeFileSync('dist/index.html', page(null,-1))
days.forEach((day,i) => writeFileSync(`dist/${day.id}/index.html`,page(day,i)))
console.log(`Built overview and ${days.length} lesson(s).`)
