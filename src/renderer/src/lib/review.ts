// Which cards to review now: the highlights that have a note, due today or earlier (never
// reviewed ones too). Kept apart from the page so it can be tested.

import type { Annotation, DocEntry } from '../../../shared/types'
import { dayStart, isDue } from '../../../shared/srs'
import { collectNotes, type NoteItem } from './all-notes'

/** At most this many cards in one go (the rest stay due for the next round). */
export const SESSION_SIZE = 30

export interface DueCards {
  /** In the order to review: cards seen before (most overdue first), then new ones (oldest first). */
  cards: NoteItem[]
  /** Due now: seen before / never reviewed. */
  review: number
  fresh: number
  /** Every highlight with a note. */
  total: number
  /** Due tomorrow (for "see you tomorrow"). */
  tomorrow: number
}

export const isCard = (a: Annotation): boolean => a.note.trim() !== ''

export function dueCards(docs: DocEntry[], notes: Record<string, Annotation[]>, now = Date.now()): DueCards {
  const all = collectNotes(docs, notes).filter((i) => isCard(i.a))
  const seen = all.filter((i) => i.a.review && isDue(i.a.review, now)).sort((x, y) => x.a.review!.due - y.a.review!.due)
  const fresh = all.filter((i) => !i.a.review).sort((x, y) => x.a.created - y.a.created)
  const tomorrowEnd = dayStart(now, 2)
  const tomorrow = all.filter((i) => i.a.review && i.a.review.due >= dayStart(now, 1) && i.a.review.due < tomorrowEnd).length
  return { cards: [...seen, ...fresh], review: seen.length, fresh: fresh.length, total: all.length, tomorrow }
}

/** "hôm nay", "3 ngày", "2 tháng", "1,5 năm": how long a gap of `days` is. */
export function gapLabel(days: number, t: (s: string, v?: Record<string, string | number>) => string): string {
  if (days <= 0) return t('hôm nay')
  if (days < 30) return t('{0} ngày', { 0: days })
  if (days < 365) return t('{0} tháng', { 0: Math.round(days / 30) })
  return t('{0} năm', { 0: Math.round((days / 365) * 10) / 10 })
}
