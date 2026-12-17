// The "Hôm nay" (Today) page: what to study today, from data the app already has (study status,
// when each document was last opened, pins, highlights). Kept apart from the page so it can be
// tested. The classes of the day come from the calendar (the page asks for them).

import type { Annotation, DocEntry, DocMeta } from '../../../shared/types'
import type { CalOccurrence } from '../../../shared/calendar'
import { metaOf, pinnedDocs } from './docs'
import { collectNotes, type NoteItem } from './all-notes'

export interface DocWhen {
  doc: DocEntry
  /** Last opened (ms), or 0 if never. */
  opened: number
}

export interface TodayData {
  /** Status "Đang học": the latest opened first. */
  learning: DocWhen[]
  /** Status "Cần ôn": the longest unopened first (never opened ones on top). */
  review: DocWhen[]
  pinned: DocEntry[]
  /** Highlights and notes made or changed since yesterday morning, newest first. */
  notes: NoteItem[]
  /** Opened lately and not already in the lists above. */
  recent: DocWhen[]
}

export const TODAY_LIMIT = 8

/** Midnight at the start of yesterday. */
export function sinceYesterday(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - 1)
  return d.getTime()
}

export function todayData(
  docs: DocEntry[],
  meta: Record<string, DocMeta>,
  recent: Record<string, number>,
  notes: Record<string, Annotation[]>,
  now = Date.now(),
  limit = TODAY_LIMIT
): TodayData {
  const when = (doc: DocEntry): DocWhen => ({ doc, opened: recent[doc.path] ?? 0 })
  const withStatus = (s: DocMeta['status']): DocWhen[] => docs.filter((d) => metaOf(meta, d.path).status === s).map(when)
  const learning = withStatus('learning')
    .sort((a, b) => b.opened - a.opened)
    .slice(0, limit)
  const review = withStatus('review')
    .sort((a, b) => a.opened - b.opened)
    .slice(0, limit)
  const pinned = pinnedDocs(docs, meta)
  const from = sinceYesterday(now)
  const fresh = collectNotes(docs, notes)
    .filter((i) => (i.a.updated || i.a.created) >= from)
    .sort((x, y) => (y.a.updated || y.a.created) - (x.a.updated || x.a.created))
    .slice(0, limit)
  const shown = new Set([...learning, ...review].map((x) => x.doc.path).concat(pinned.map((d) => d.path)))
  const lately = docs
    .filter((d) => recent[d.path] && !shown.has(d.path))
    .map(when)
    .sort((a, b) => b.opened - a.opened)
    .slice(0, 6)
  return { learning, review, pinned, notes: fresh, recent: lately }
}

/** Classes of the day in the order they happen (all-day ones first); those already over are marked. */
export function orderClasses(list: CalOccurrence[], now: string): { item: CalOccurrence; over: boolean }[] {
  return list
    .slice()
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start))
    .map((item) => ({ item, over: !item.allDay && item.end <= now }))
}
