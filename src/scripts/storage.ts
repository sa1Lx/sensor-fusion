// Progress lives in this browser only. The key names predate the redesign
// and must stay stable so returning readers keep their place.
//
//   fusion:theme                     "light" or "dark"
//   fusion:day-NN                    "true" when the day is marked complete
//   fusion:day-NN-N                  checklist item
//   fusion:day-NN-resource-URL       resource card
//   fusion:last                      id of the lesson opened most recently
//   fusion:nav                       "closed" when the desktop sidebar is collapsed
//   fusion:sound                     "on" when the reader has switched sound on

export interface LessonProgress { id: string; number: string; title: string; track: string[] }

export const get = (key: string): string | null => {
  try { return localStorage.getItem('fusion:' + key) } catch { return null }
}
export const save = (key: string, value: string) => {
  try { localStorage.setItem('fusion:' + key, value) } catch { /* private mode */ }
}

export const lessons: LessonProgress[] = JSON.parse(document.getElementById('lessons')?.textContent || '[]')

export const finished = (id: string) => get(id) === 'true'
export const ticked = (lesson: LessonProgress) => lesson.track.filter(key => get(key) === 'true').length

/** The lesson to offer next: the one last opened if unfinished, otherwise the first unfinished one. */
export function resume(): { lesson: LessonProgress; state: 'start' | 'continue' | 'review' } | undefined {
  if (!lessons.length) return undefined
  const started = lessons.some(lesson => finished(lesson.id) || ticked(lesson) > 0) || Boolean(get('last'))
  const last = lessons.find(lesson => lesson.id === get('last'))
  const pending = lessons.find(lesson => !finished(lesson.id))
  if (!pending) return { lesson: lessons[0], state: 'review' }
  if (!started) return { lesson: lessons[0], state: 'start' }
  return { lesson: last && !finished(last.id) ? last : pending, state: 'continue' }
}
