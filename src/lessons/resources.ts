// Staged learning resources. Each stage holds rows with a question, a completion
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
/** The content files separate a publisher from a series with a middle dot. On the page it is a comma. */
export const plain = (text: string) => text.replaceAll(' · ', ', ')

export function resourcePath(id: string, stages: ResourceStage[], esc: Escape, _icon: Icon, guide: string) {
  const items = stages.flatMap(stage => stage.items)
  const total = essentialSeconds(stages)
  const [figure, label] = total ? [clock(total), 'essential viewing'] : [String(items.length), 'lab references']
  const opener = `<div class="study-plan panel" style="--items:${items.length}">
    <div class="study-head"><strong>${figure}</strong> <span>${label}</span></div>
    <div class="study-guide">${guide}</div>
    <div class="study-progress">
      <progress id="study-progress" value="0" max="${items.length}" aria-label="Resources completed"></progress>
      <span id="study-count">0 of ${items.length} completed</span>
      <small>Tick items to save your progress in this browser.${total ? ' Reading time is separate.' : ''}</small>
    </div>
  </div>`

  function row(item: ResourceItem) {
    const { title, url, seconds, level, essential, chapters, corrections, summary, question } = item
    const video = seconds && new URL(url).searchParams.get('v')
    const link = `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`
    // An article has no picture, so the address it leads to stands there in letters.
    const parts = host(url).split('.').map((part, i, all) => i < all.length - 1 ? part + '.' : part)
    const poster = video ? `<div class="player" data-video="${video}">
      <button type="button" aria-label="Play, ${clock(seconds!)}: ${esc(title)}">
        <img loading="lazy" width="640" height="360" src="./media/${video}.jpg" alt="">
        <span></span><time>${clock(seconds!)}</time>
      </button></div>` : `<a class="sign" ${link} tabindex="-1" aria-hidden="true" style="--letters:${Math.max(...parts.map(part => part.length))}"><span>${parts.map(esc).join('<wbr>')}</span></a>`
    // Each chapter takes its share of the running time, so the list doubles as a map of the video.
    const share = (i: number) => (chapters![i + 1]?.[0] ?? seconds!) - chapters![i][0]
    const jumps = chapters ? `<nav class="chapters" aria-label="Video chapters">${chapters.map(([start, name], i) =>
      `<a href="${esc(url)}&amp;t=${start}s" target="_blank" rel="noopener noreferrer" data-start="${start}" style="--share:${share(i)}"><b>${clock(start)}</b> ${esc(name)}</a>`).join('')}</nav>` : ''
    const about = [item.type || 'Video', level && `${level.toLowerCase()} level`, item.primary && 'main lesson'].filter(Boolean).join(', ')
    return `<section class="resource panel${chapters || item.primary ? ' featured' : ''}${essential ? '' : ' optional'}">
      <div class="card-content">${poster}${jumps}
        <div class="card-title">
          <h4><a ${link}>${esc(title)}</a></h4>
          <div class="card-meta"><b>${essential ? 'Essential' : 'Supplementary'}.</b> ${esc(about)}.</div>
          <small>${esc(plain(item.source))}</small>
        </div>
        <div class="card-text">
          <p>${esc(summary)}</p>
          ${chapters ? `<p class="corrections"><b>Creator’s corrections</b> ${esc(corrections ?? '')}</p>` : ''}
          ${question ? `<p class="prompt">${esc(question)}</p>` : ''}
          <div class="card-actions">
            <label><input type="checkbox" data-question="${id}-resource-${esc(url)}" aria-label="Complete ${esc(title)}"> Done</label>
            <a ${link}>${video ? 'Watch on YouTube' : `Read article <span class="host">on ${esc(host(url))}</span>`}</a>
          </div>
        </div>
      </div>
    </section>`
  }

  const sections = stages.map(({ title, items, takeaway }, i) => `
    <section class="stage" id="stage-${i + 1}">
      <h3><span>${i + 1}</span> ${esc(title)}</h3>
      ${items.map(row).join('')}
      <p class="takeaway"><strong>Takeaway</strong> ${esc(takeaway)}</p>
    </section>`)
  return { opener, sections }
}

/** Unstaged resources grouped under plain headings. Kept for simple lessons. */
export function resourceGroups(groups: Record<string, ResourceItem[]>, esc: Escape, _icon: Icon) {
  return Object.entries(groups).map(([group, items]) => `<h3>${esc(group)}</h3>` +
    items.map(item => `<a class="resource linked" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
      <strong>${esc(item.title)}</strong>
      <span class="card-meta">${esc([plain(item.source), item.level && `${item.level.toLowerCase()} level`, item.duration].filter(Boolean).join(', '))}.</span>
      <span>${esc(item.summary)}</span></a>`).join('')
  ).join('')
}
