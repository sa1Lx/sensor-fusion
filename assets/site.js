const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const get = key => { try { return localStorage.getItem('fusion:'+key) } catch {} }
const save = (key,value) => { try { localStorage.setItem('fusion:'+key,value) } catch {} }

document.documentElement.classList.toggle('light',get('theme')==='light')
$('#theme').onclick = () => save('theme',document.documentElement.classList.toggle('light')?'light':'dark')

function menu(open) {
  document.body.classList.toggle('open', open)
  $('#menu').setAttribute('aria-expanded',String(open))
}
$('#menu').onclick = () => menu(!document.body.classList.contains('open'))
$('#shade').onclick = () => menu(false)
$('#sidebar').onclick = e => { if(e.target.closest('a')) menu(false) }

const sections = all('article h2')
function track() {
  const section = sections.filter(h => h.getBoundingClientRect().top < 130).pop()
  all('.topics a').forEach(a => a.classList.toggle('current',
    a.pathname === location.pathname && a.hash === '#'+section?.id))
  title.classList.toggle('current', !section)
}
const title = $('.nav-title.current')
if (sections.length) {
  window.addEventListener('scroll', track, {passive:true})
  track()
}

const search = $('dialog')
const query = $('dialog input')
const entries = JSON.parse($('#index').textContent)
function results() {
  const terms = query.value.trim().toLowerCase().split(/\s+/)
  const list = $('#results')
  list.replaceChildren()
  for(const e of entries) {
    const haystack = `${e.day} ${e.label} ${e.body}`.toLowerCase()
    if (!terms.every(t => haystack.includes(t))) continue
    const a = document.createElement('a')
    const label = document.createElement('span')
    a.href = e.href
    label.textContent = e.day
    a.append(label,e.label)
    a.onclick = () => search.close()
    list.append(a)
  }
  if (!list.childElementCount) list.textContent='No matching notes'
}
query.oninput = results
$('form').onsubmit = event => { event.preventDefault(); $('#results a')?.click() }
$('form button').onclick = event => { event.preventDefault(); search.close() }
$('#search').onclick = () => {
  menu(false)
  query.value=''
  results()
  search.showModal()
  query.focus()
}
document.addEventListener('keydown', event => {
  if(event.key==='Escape') menu(false)
  if((event.ctrlKey||event.metaKey) && event.key.toLowerCase()==='k') {
    event.preventDefault()
    $('#search').click()
  }
})

for(const box of all('[data-question]')) {
  box.checked=get(box.dataset.question)==='true'
  box.onchange=()=>save(box.dataset.question,box.checked)
}
const done = $('#complete')
function progress() {
  const bar = $('progress')
  const finished = id => get(id)==='true'
  bar.value=all('.nav-title').filter(a=>finished(a.pathname.split('/').at(-2))).length
  $('#count').textContent=`${bar.value} / ${bar.max} ${bar.max===1?'day':'days'}`
  if(done) {
    const checked=finished(done.dataset.day)
    done.setAttribute('aria-pressed',String(checked))
    done.querySelector('span').textContent=checked?'Day complete':'Mark day complete'
  }
  for(const a of all('.lesson')) a.querySelector('.cta span').textContent=finished(a.dataset.day)?'Review day':'Start reading'
}
if(done) done.onclick=()=>{
  save(done.dataset.day,String(done.getAttribute('aria-pressed')!=='true'))
  progress()
}
progress()
window.addEventListener('pageshow',progress)
window.addEventListener('storage',progress)

const sigma=$('#sigma')
if(sigma) {
  sigma.oninput=()=>{
    const b=1/(1+Number(sigma.value)**2)
    $('#sigmaValue').value=Number(sigma.value).toFixed(1)+' m/s'
    $('#estimate').textContent=(20+4*b).toFixed(2)+' m/s'
    $('.scale').style.setProperty('--position',b*100+'%')
    $('#shares').textContent=`Weight of A ${100-Math.round(b*100)}% · Weight of B ${Math.round(b*100)}%`
  }
  sigma.oninput()
}
