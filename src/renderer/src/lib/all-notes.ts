// The "All notes" page: every highlight and note of every document in the workspace, filtered
// by colour, document, date and words (no accents needed). The filtering lives here, apart
// from the page, so it can be tested.

import type { Annotation, DocEntry, HighlightColor } from '../../../shared/types'
import { foldAccents } from '../../../shared/text'

export type DateRange = 'all' | 'today' | 'week' | 'month'
export type NotesOrder = 'doc' | 'newest'
/** By time: newest first (desc) or oldest first (asc). */
export type SortDir = 'asc' | 'desc'

export interface NotesFilter {
  query: string
  colors: HighlightColor[]
  /** A document path, or '' for every document. */
  doc: string
  range: DateRange
  /** Only highlights that have a note written. */
  withNote: boolean
}

export const NO_FILTER: NotesFilter = { query: '', colors: [], doc: '', range: 'all', withNote: false }

export interface NoteItem {
  doc: DocEntry
  a: Annotation
}

/** Every annotation of the documents still in the library (notes of removed files are left out). */
export function collectNotes(docs: DocEntry[], notes: Record<string, Annotation[]>): NoteItem[] {
  const out: NoteItem[] = []
  for (const doc of docs) for (const a of notes[doc.path] ?? []) out.push({ doc, a })
  return out
}

/** When a date range starts: midnight today, 7 or 30 days before it. */
export function rangeStart(range: DateRange, now: number): number {
  if (range === 'all') return 0
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  const back = range === 'today' ? 0 : range === 'week' ? 6 : 29
  day.setDate(day.getDate() - back)
  return day.getTime()
}

function words(query: string): string[] {
  return foldAccents(query.trim()).split(/\s+/).filter(Boolean)
}

/** The items that pass every filter except the colours (for the counts on the colour buttons). */
function matchesBesidesColor(item: NoteItem, f: NotesFilter, from: number, w: string[]): boolean {
  if (f.doc && item.doc.path !== f.doc) return false
  if (f.withNote && !item.a.note.trim()) return false
  if (from && (item.a.updated || item.a.created) < from) return false
  if (!w.length) return true
  const hay = foldAccents(`${item.a.quote} ${item.a.note} ${item.doc.name}`)
  return w.every((x) => hay.includes(x))
}

export interface FilterResult {
  items: NoteItem[]
  /** How many of each colour pass the other filters. */
  colorCounts: Partial<Record<HighlightColor, number>>
}

export function filterNotes(all: NoteItem[], f: NotesFilter, now = Date.now()): FilterResult {
  const from = rangeStart(f.range, now)
  const w = words(f.query)
  const colorCounts: Partial<Record<HighlightColor, number>> = {}
  const items: NoteItem[] = []
  for (const item of all) {
    if (!matchesBesidesColor(item, f, from, w)) continue
    colorCounts[item.a.color] = (colorCounts[item.a.color] ?? 0) + 1
    if (!f.colors.length || f.colors.includes(item.a.color)) items.push(item)
  }
  return { items, colorCounts }
}

/**
 * The notes of one document by when they were made, so a note keeps its place when it is
 * edited or recoloured.
 */
export function byCreated<T extends { created: number }>(list: T[], dir: SortDir): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return list.slice().sort((x, y) => sign * (x.created - y.created))
}

export interface NoteGroup {
  /** null: one list across documents (newest first). */
  doc: DocEntry | null
  items: NoteItem[]
}

/**
 * Grouped by document (the document with the latest change first; inside it, in the order
 * they were made), or one list with the newest first. With `dir`, both the documents and the
 * notes in them go by the time of the last change: newest first (desc) or oldest first (asc).
 */
export function orderNotes(items: NoteItem[], order: NotesOrder, dir?: SortDir): NoteGroup[] {
  const latest = (i: NoteItem): number => i.a.updated || i.a.created
  const sign = dir === 'asc' ? 1 : -1
  if (order === 'newest') {
    return [{ doc: null, items: items.slice().sort((x, y) => sign * (latest(x) - latest(y))) }]
  }
  const groups = new Map<string, NoteGroup>()
  for (const item of items) {
    const g: NoteGroup = groups.get(item.doc.path) ?? { doc: item.doc, items: [] }
    g.items.push(item)
    groups.set(item.doc.path, g)
  }
  const top = (g: NoteGroup): number => Math.max(...g.items.map(latest))
  if (dir) {
    return [...groups.values()]
      .map((g) => ({ ...g, items: g.items.slice().sort((x, y) => sign * (latest(x) - latest(y))) }))
      .sort((x, y) => sign * (top(x) - top(y)))
  }
  return [...groups.values()]
    .map((g) => ({ ...g, items: g.items.slice().sort((x, y) => x.a.created - y.a.created) }))
    .sort((x, y) => top(y) - top(x))
}
