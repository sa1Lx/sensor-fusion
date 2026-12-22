// Staged learning resources. Each stage holds cards with a prompt, a completion
// checkbox and, for videos, a poster that loads the player on request.

export interface ResourceItem {
  title: string
  source: string
  url: string
  summary: string
  question?: string
  level?: string
  type?: string
  essential?: boolean
  primary?: boolean
  seconds?: number
  duration?: string
  chapters?: [number, string][]
  corrections?: string
}
export interface ResourceStage { title: string; items: ResourceItem[]; takeaway: string }

type Escape = (text: string) => string
type Icon = (name: string) => string

export const clock = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')

export const essentialSeconds = (stages: ResourceStage[]) =>
  stages.flatMap(stage => stage.items).reduce((sum, item) => sum + ((item.essential && item.seconds) || 0), 0)

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '')

export function resourcePath(id: string, stages: ResourceStage[], esc: Escape, icon: Icon, guide: string) {
  const items = stages.flatMap(stage => stage.items)
  const total = essentialSeconds(stages)
  const opener = `<div class="study-plan panel">
    <div class="study-head"><strong>${total ? clock(total) + ' essential viewing' : 'Lab references'}</strong><span id="study-count">0 of ${items.length} completed</span></div>
    <progress id="study-progress" value="0" max="${items.length}" aria-label="Resources completed"></progress>
    ${guide}
    <small>Tick items to save your progress in this browser.${total ? ' Reading time is separate.' : ''}</small>
  </div>`

  function card(item: ResourceItem) {
    const { title, source, url, seconds, level, essential, chapters, corrections, summary, question } = item
    const video = seconds && new URL(url).searchParams.get('v')
    const link = `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`
    const poster = video ? `<div class="player" data-video="${video}">
      <button type="button" aria-label="Play ${esc(title)}">
        <img loading="lazy" width="640" height="360" src="./media/${video}.jpg" alt="">
        <span>${icon('play')}</span><time>${clock(seconds!)}</time>
      </button></div>` : ''
    const jumps = chapters ? `<nav class="chapters" aria-label="Video chapters">${chapters.map(([start, label]) =>
      `<a href="${esc(url)}&amp;t=${start}s" target="_blank" rel="noopener noreferrer" data-start="${start}"><b>${clock(start)}</b> ${esc(label)}</a>`).join('')}</nav>
      <p class="corrections"><b>Creator’s corrections</b> ${esc(corrections ?? '')}</p>` : ''
    const meta = [essential ? 'Essential' : 'Supplementary', item.type || 'Video', level, item.primary ? 'Main lesson' : '']
      .filter(Boolean).map((text, i) => i ? `<span>${esc(text!)}</span>` : `<b>${esc(text!)}</b>`).join('')
    return `<section class="resource panel${chapters || item.primary ? ' featured' : ''}${essential ? '' : ' optional'}">
      <div class="card-content">${poster}
        <div>
          <div class="card-meta">${meta}</div>
          <h4><a ${link}>${esc(title)} ${icon('arrow-up-right')}</a></h4>
          <small>${esc(source)}</small>
          <p>${esc(summary)}</p>
        </div>
      </div>
      ${jumps}
      ${question ? `<p class="prompt">${esc(question)}</p>` : ''}
      <div class="card-actions">
        <label><input type="checkbox" data-question="${id}-resource-${esc(url)}" aria-label="Complete ${esc(title)}"> Done</label>
        <a ${link}><span class="host">${esc(host(url))}</span><span>${video ? 'Watch on YouTube' : 'Read article'}</span> ${icon('arrow-up-right')}</a>
      </div>
    </section>`
  }

  const sections = stages.map(({ title, items, takeaway }, i) => `
    <section class="stage" id="stage-${i + 1}">
      <h3><span>${String(i + 1).padStart(2, '0')}</span>${esc(title)}</h3>
      ${items.map(card).join('')}
      <p class="takeaway"><strong>Takeaway</strong> ${esc(takeaway)}</p>
    </section>`)
  return { opener, sections }
}

/** Unstaged resources grouped under plain headings. Kept for simple lessons. */
export function resourceGroups(groups: Record<string, ResourceItem[]>, esc: Escape, icon: Icon) {
  return Object.entries(groups).map(([group, items]) => `<h3>${esc(group)}</h3>` +
    items.map(item => `<a class="resource panel linked" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
      <span class="tile">${icon(item.duration ? 'circle-play' : 'file-text')}</span>
      <span><span class="card-meta">${[item.source, item.level, item.duration].filter(Boolean).map(text => `<span>${esc(text!)}</span>`).join('')}</span>
      <strong>${esc(item.title)}</strong>${esc(item.summary)}</span>${icon('arrow-up-right')}</a>`).join('')
  ).join('')
}
