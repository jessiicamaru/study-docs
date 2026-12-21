// Which cards to review now. Two kinds of card:
// - a highlight that has a note (the note is the question, the passage the answer);
// - a {{c1::…}} blank written in a Markdown note (the line with the blank, then the word).
// Due today or earlier, or never reviewed. Kept apart from the page so it can be tested.

import { examPlan, type Exam, type ExamPlan } from '../../../shared/exam'
import { metaOf } from './docs'
import type { Annotation, DocEntry, DocMeta, ScannedNote } from '../../../shared/types'
import type { MdCloze } from '../../../shared/md-scan'
import { dayStart, isDue, type ReviewState } from '../../../shared/srs'
import { collectNotes } from './all-notes'

/** At most this many cards in one go (the rest stay due for the next round). */
export const SESSION_SIZE = 30

export type Card =
  | { kind: 'note'; key: string; doc: DocEntry; a: Annotation; review?: ReviewState; created: number }
  | { kind: 'cloze'; key: string; doc: DocEntry; c: MdCloze; review?: ReviewState; created: number }

export interface DueCards {
  /** In the order to review: cards seen before (most overdue first), then new ones. */
  cards: Card[]
  /** Due now: seen before / never reviewed. */
  review: number
  fresh: number
  /** Every card. */
  total: number
  /** Due tomorrow (for "see you tomorrow"). */
  tomorrow: number
  /** Due on each of the next 7 days (index 0 = tomorrow). */
  week: number[]
}

export const isCard = (a: Annotation): boolean => a.note.trim() !== ''

/** Every card: highlights with a note, then the blanks of the notes (by document, line). */
export function allCards(docs: DocEntry[], notes: Record<string, Annotation[]>, scans: Record<string, ScannedNote> = {}): Card[] {
  const out: Card[] = collectNotes(docs, notes)
    .filter((i) => isCard(i.a))
    .map((i) => ({ kind: 'note', key: `n:${i.doc.path}:${i.a.id}`, doc: i.doc, a: i.a, review: i.a.review, created: i.a.created }))
  const byPath = new Map(docs.map((d) => [d.path, d]))
  for (const [path, scan] of Object.entries(scans)) {
    const doc = byPath.get(path)
    if (!doc || !scan.clozes?.length) continue
    for (const c of scan.clozes) out.push({ kind: 'cloze', key: `c:${path}:${c.key}`, doc, c, review: scan.clozeReviews?.[c.key], created: Number.MAX_SAFE_INTEGER })
  }
  return out
}

export function dueCards(docs: DocEntry[], notes: Record<string, Annotation[]>, scans: Record<string, ScannedNote> = {}, now = Date.now()): DueCards {
  const all = allCards(docs, notes, scans)
  const seen = all.filter((c) => c.review && isDue(c.review, now)).sort((x, y) => x.review!.due - y.review!.due)
  // New ones: highlights oldest first, then the blanks in reading order (stable sort).
  const fresh = all.filter((c) => !c.review).sort((x, y) => x.created - y.created)
  const week = Array.from({ length: 7 }, (_, i) => {
    const from = dayStart(now, i + 1)
    const to = dayStart(now, i + 2)
    return all.filter((c) => c.review && c.review.due >= from && c.review.due < to).length
  })
  return { cards: [...seen, ...fresh], review: seen.length, fresh: fresh.length, total: all.length, tomorrow: week[0], week }
}

/** "hôm nay", "3 ngày", "2 tháng", "1,5 năm": how long a gap of `days` is. */
export function gapLabel(days: number, t: (s: string, v?: Record<string, string | number>) => string): string {
  if (days <= 0) return t('hôm nay')
  if (days < 30) return t('{0} ngày', { 0: days })
  if (days < 365) return t('{0} tháng', { 0: Math.round(days / 30) })
  return t('{0} năm', { 0: Math.round((days / 365) * 10) / 10 })
}

/** What is left before an exam, and today's share (see shared/exam.ts). */
export function planFor(exam: Exam, docs: DocEntry[], meta: Record<string, DocMeta>, cards: Card[], now = Date.now()): ExamPlan {
  return examPlan(
    exam,
    docs.map((d) => {
      const m = metaOf(meta, d.path)
      return { path: d.path, kind: d.kind, status: m.status, tags: m.tags }
    }),
    cards.map((c) => ({ key: c.key, doc: c.doc.path, review: c.review })),
    now
  )
}
