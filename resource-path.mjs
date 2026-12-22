const clock = seconds => [Math.floor(seconds/60), seconds%60].map(n=>String(n).padStart(2,'0')).join(':')

export function resourcePath(id, stages, esc, icon, guide) {
  const items = stages.flatMap(stage=>stage.items)
  const total = items.reduce((s,item)=>s+(item.essential && item.seconds || 0),0)
  const opener = `<div class="study-plan panel">
    <div><strong>${total ? clock(total)+' essential viewing' : 'Lab references'}</strong><span id="study-count">0 of ${items.length} completed</span></div>
    <progress id="study-progress" value="0" max="${items.length}" aria-label="Resources completed"></progress>
    ${guide}
    <small>Tick items to save your progress in this browser.${total ? ' Reading time is separate.' : ''}</small>
  </div>`

  function card(item) {
    const {title,source,url,seconds,level,essential,chapters,corrections,summary,question} = item
    const video = seconds && new URL(url).searchParams.get('v')
    const link = `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`
    const poster = video ? `<div class="player" data-video="${video}">
      <button type="button" aria-label="Play ${esc(title)}">
        <img loading="lazy" width="640" height="360" src="./media/${video}.jpg" alt="">
        <span>${icon('play')}</span><time>${clock(seconds)}</time>
      </button></div>` : ''
    const jumps = chapters ? `<nav class="chapters" aria-label="Video chapters">${chapters.map(([start,label])=>
      `<a href="${esc(url)}&amp;t=${start}s" target="_blank" rel="noopener noreferrer" data-start="${start}"><b>${clock(start)}</b> ${esc(label)}</a>`).join('')}</nav>
      <p class="corrections"><b>Creator’s corrections</b> ${esc(corrections)}</p>` : ''
    return `<section class="resource panel${chapters || item.primary?' featured':''}">
      <div class="card-content">${poster}
        <div>
          <div class="card-meta"><b>${essential?'Essential':'Supplementary'}</b> · ${esc(item.type || 'Video')} · ${esc(level)}${item.primary?' · Main lesson':''}</div>
          <h4><a ${link}>${esc(title)} ${icon('arrow-up-right')}</a></h4>
          <small>${esc(source)}</small>
          <p>${esc(summary)}</p>
        </div>
      </div>
      ${jumps}
      <p class="prompt">${esc(question)}</p>
      <div class="card-actions">
        <label><input type="checkbox" data-question="${id}-resource-${esc(url)}" aria-label="Complete ${esc(title)}"> Done</label>
        <a ${link}>${video?'Watch on YouTube':'Read article'} ${icon('arrow-up-right')}</a>
      </div>
    </section>`
  }
  const sections = stages.map(({title,items,takeaway},i)=>`
    <section class="stage" id="stage-${i+1}">
      <h3><span>${String(i+1).padStart(2,'0')}</span>${esc(title)}</h3>
      ${items.map(card).join('')}
      <p class="takeaway"><strong>Takeaway</strong> ${esc(takeaway)}</p>
    </section>`)
  return {opener, sections}
}
