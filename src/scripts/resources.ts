// Resource cards: completion count and click-to-load video players.

const root = document.querySelector('article')!
const tasks = [...root.querySelectorAll<HTMLInputElement>('.resource input')]

function countCompleted() {
  const count = tasks.filter(box => box.checked).length
  const label = root.querySelector('#study-count')
  const meter = root.querySelector<HTMLProgressElement>('#study-progress')
  if (label) label.textContent = `${count} of ${tasks.length} completed`
  if (meter) meter.value = count
}
tasks.forEach(box => box.addEventListener('change', countCompleted))
addEventListener('pageshow', countCompleted)
countCompleted()

// Only the selected video gets a network connection and a player.
let playing: HTMLElement | null = null
function closeVideo() {
  if (!playing) return
  playing.querySelector('iframe')?.remove()
  playing.querySelector('button')!.hidden = false
  playing.closest('.resource')!.classList.remove('playing')
  playing = null
}
function play(player: HTMLElement, start: number) {
  closeVideo()
  const card = player.closest('.resource')!
  const iframe = document.createElement('iframe')
  iframe.title = card.querySelector('h4')!.textContent!.trim()
  iframe.src = `https://www.youtube-nocookie.com/embed/${player.dataset.video}?autoplay=1&start=${start}&playsinline=1`
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
  iframe.referrerPolicy = 'strict-origin-when-cross-origin'
  player.querySelector('button')!.hidden = true
  card.classList.add('playing')
  player.append(iframe)
  playing = player
  player.scrollIntoView({ block: 'center' })
}
for (const player of root.querySelectorAll<HTMLElement>('.player')) {
  const card = player.closest('.resource')!
  const open = player.querySelector('button')!
  open.addEventListener('click', () => play(player, 0))
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'close-player'
  close.textContent = 'Close video'
  close.addEventListener('click', () => {
    closeVideo()
    open.focus()
  })
  player.after(close)
  for (const chapter of card.querySelectorAll<HTMLAnchorElement>('[data-start]')) {
    chapter.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      play(player, Number(chapter.dataset.start))
    })
  }
}
