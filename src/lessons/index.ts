import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { getCollection, type CollectionEntry } from 'astro:content'

export type LessonEntry = CollectionEntry<'lessons'>

/** Every published lesson in order. */
export async function getLessons(): Promise<LessonEntry[]> {
  const lessons = await getCollection('lessons')
  return lessons.sort((a, b) => Number(a.data.number) - Number(b.data.number))
}

/**
 * File name, without extension, of the social image for a page. Falls back to the
 * homepage image until `npm run assets og` has made one for a new lesson.
 */
export const socialCard = (name: string) =>
  existsSync(join(process.cwd(), 'public/og', `${name}.png`)) ? name : 'home'

/** What the browser needs to show progress for one lesson. */
export const progressInfo = (lessons: LessonEntry[]) =>
  lessons.map(({ data }) => ({ id: data.id, number: data.number, title: data.title, track: data.track }))
