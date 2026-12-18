const root = document.querySelector('article')
const tasks = [...root.querySelectorAll('.resource input')]
function countCompleted() {
  const count = tasks.filter(box=>box.checked).length
  root.querySelector('#study-count').textContent=`${count} of ${tasks.length} completed`
  root.querySelector('#study-progress').value=count
}
tasks.forEach(box=>box.addEventListener('change',countCompleted))
window.addEventListener('pageshow',countCompleted)
countCompleted()

// Only the selected video gets a network connection and a player.
let playing
function closeVideo() {
  if (!playing) return
  playing.querySelector('iframe').remove()
  playing.querySelector('button').hidden=false
  playing.closest('.resource').classList.remove('playing')
  playing=null
}
function play(player,start) {
  closeVideo()
  const iframe=document.createElement('iframe')
  iframe.title=player.closest('.resource').querySelector('h4').textContent
  iframe.src=`https://www.youtube-nocookie.com/embed/${player.dataset.video}?autoplay=1&start=${start}&playsinline=1`
  iframe.allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
  iframe.referrerPolicy='strict-origin-when-cross-origin'
  player.querySelector('button').hidden=true
  player.closest('.resource').classList.add('playing')
  player.append(iframe)
  playing=player
  player.scrollIntoView({block:'center'})
}
for(const player of root.querySelectorAll('.player')) {
  const card=player.closest('.resource')
  player.querySelector('button').onclick=()=>play(player,0)
  const close=document.createElement('button')
  close.className='close-player'
  close.textContent='Close video'
  close.onclick=()=>{
    closeVideo()
    player.querySelector('button').focus()
  }
  player.after(close)
  for(const chapter of card.querySelectorAll('[data-start]')) {
    chapter.onclick=event=>{
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      play(player,Number(chapter.dataset.start))
    }
  }
}
