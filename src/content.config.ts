import { defineCollection } from 'astro:content'
import { z } from 'astro/zod'
import { lessonLoader } from './lessons/loader.ts'

const lessons = defineCollection({
  loader: lessonLoader(),
  schema: z.object({
    id: z.string(),
    number: z.string(),
    title: z.string(),
    summary: z.string(),
    summaryHtml: z.string(),
    topics: z.array(z.object({ label: z.string(), anchor: z.string() })),
    entries: z.array(z.object({ label: z.string(), anchor: z.string(), body: z.string() })),
    resourceCount: z.number(),
    track: z.array(z.string()),
    duration: z.string(),
    figure: z.string(),
    staged: z.boolean(),
    css: z.boolean(),
    js: z.boolean(),
    media: z.array(z.string())
  })
})

export const collections = { lessons }
