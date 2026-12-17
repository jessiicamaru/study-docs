import { describe, expect, it } from 'vitest'
import type { Annotation, DocEntry, DocMeta } from '../src/shared/types'
import type { CalOccurrence } from '../src/shared/calendar'
import { orderClasses, sinceYesterday, todayData } from '../src/renderer/src/lib/today'

const NOW = new Date(2026, 11, 17, 15, 0).getTime()
const H = 3600_000
const doc = (path: string): DocEntry => ({ path, title: path, name: path, rel: path, root: 'r', kind: 'md' }) as unknown as DocEntry
const docs = ['a', 'b', 'c', 'd', 'e', 'f'].map(doc)
const meta: Record<string, DocMeta> = {
  a: { tags: [], status: 'learning' },
  b: { tags: [], status: 'learning' },
  c: { tags: [], status: 'review' },
  d: { tags: [], status: 'review' },
  e: { tags: [], status: 'done', pinned: 5 },
  f: { tags: [], status: 'new' }
}
const recent = { a: NOW - 5 * H, b: NOW - H, c: NOW - 2 * H, e: NOW - 3 * H, f: NOW - 4 * H }
const ann = (id: string, updated: number): Annotation => ({ id, quote: id, prefix: '', suffix: '', color: 'yellow', note: '', created: updated, updated })
const notes = { a: [ann('old', NOW - 3 * 24 * H), ann('yesterday', sinceYesterday(NOW) + H)], f: [ann('now', NOW - 60_000)] }

describe('today page', () => {
  const data = todayData(docs, meta, recent, notes, NOW)
  it('documents being learned: the latest opened first', () => {
    expect(data.learning.map((x) => x.doc.path)).toEqual(['b', 'a'])
  })
  it('documents to review: never opened, then the longest unopened first', () => {
    expect(data.review.map((x) => x.doc.path)).toEqual(['d', 'c'])
    expect(data.review[0].opened).toBe(0)
  })
  it('pinned documents, and opened lately without repeating the lists above', () => {
    expect(data.pinned.map((d) => d.path)).toEqual(['e'])
    expect(data.recent.map((x) => x.doc.path)).toEqual(['f'])
  })
  it('notes since yesterday morning, newest first', () => {
    expect(data.notes.map((x) => x.a.id)).toEqual(['now', 'yesterday'])
  })
  it('classes: all-day first, then by time; the ones over are marked', () => {
    const occ = (uid: string, start: string, end: string, allDay = false) => ({ uid, rid: start, start, end, allDay }) as CalOccurrence
    const list = orderClasses([occ('late', '2026-12-17T18:00', '2026-12-17T20:00'), occ('early', '2026-12-17T08:00', '2026-12-17T10:00'), occ('day', '2026-12-17', '2026-12-18', true)], '2026-12-17T15:00')
    expect(list.map((x) => [x.item.uid, x.over])).toEqual([['day', false], ['early', true], ['late', false]])
  })
})
