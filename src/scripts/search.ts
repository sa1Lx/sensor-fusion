// Finding and showing a passage of the notes. No page code, so that the rules can be tested on their own.

export interface Entry { day: string; label: string; body: string; href: string }

/** How much of a passage a result shows, in characters. */
const LENGTH = 130
/** How far into a sentence the first match may stand before its beginning is left out. */
const LEAD = 60

export const words = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean)

/** Entries that contain every word. Those with all of them in the title come first. */
export function match(entries: Entry[], terms: string[]) {
  if (!terms.length) return []
  const holds = (text: string) => { const low = text.toLowerCase(); return terms.every(term => low.includes(term)) }
  const found = entries.filter(entry => holds(`${entry.day} ${entry.label} ${entry.body}`))
  return [...found.filter(entry => holds(entry.label)), ...found.filter(entry => !holds(entry.label))]
}

/** The passage around the first word that was typed, or the start of the text when the words are only in the title. */
export function excerpt(body: string, terms: string[]) {
  const low = body.toLowerCase()
  const hits = terms.map(term => low.indexOf(term)).filter(at => at >= 0)
  const first = hits.length ? Math.min(...hits) : 0
  const stop = body.slice(0, first).search(/[.?!] (?!.*[.?!] )/)
  let from = stop < 0 ? 0 : stop + 2, start = ''
  if (first - from > LEAD) { from = body.indexOf(' ', first - LEAD) + 1; start = '… ' }
  if (body.length - from <= LENGTH) return start + body.slice(from)
  const end = body.lastIndexOf(' ', from + LENGTH)
  return `${start}${body.slice(from, end > from ? end : from + LENGTH).replace(/[,;:.]$/, '')} …`
}

/** The text in pieces. Every second piece is one of the words that were typed. */
export const pieces = (text: string, terms: string[]) =>
  terms.length ? text.split(new RegExp(`(${terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')) : [text]
