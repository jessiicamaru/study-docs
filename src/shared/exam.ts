// "Lịch ôn thi": an exam has a date and a scope (a folder, or a tag). Until that day, each day
// gets its share of the documents still to learn and of the cards to go over, so that everything
// is seen at least once before the exam. Cards whose next review would fall on or after the exam
// day are pulled in too.

import type { ReviewState } from './srs'

export interface Exam {
  id: string
  name: string
  /** The exam day, YYYY-MM-DD (local time). */
  date: string
  /** A folder (a document id prefix, e.g. "abc123/Mạng máy tính") or a tag. */
  scope: { kind: 'folder' | 'tag'; value: string }
  created: number
}

/** A card, as far as the plan is concerned. */
export interface PlanCard {
  key: string
  doc: string
  review?: ReviewState
}

export interface PlanDoc {
  path: string
  status: 'new' | 'learning' | 'review' | 'done'
  tags: string[]
  kind: string
}

export interface ExamPlan {
  /** Days left to study, today included and the exam day not (at least 1 until the exam is over). */
  daysLeft: number
  /** The exam day has passed. */
  over: boolean
  docsTotal: number
  /** Documents not yet "Đã thuộc", in the order to read them. */
  docsLeft: string[]
  /** Today's share of docsLeft. */
  docsToday: string[]
  cardsTotal: number
  /** Cards to go over today: those due, and today's share of the rest. */
  cardsToday: string[]
  /** Cards not seen yet, or whose next review falls on or after the exam day. */
  cardsBeforeExam: number
}

const DAY = 86_400_000
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Midnight (local) of the day that contains t. */
export const dayStartOf = (t: number): number => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** Midnight (local) at the start of a YYYY-MM-DD day. */
export function dateStart(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** Whole days from today to the exam day: 0 on the day, negative after it. */
export function daysUntil(date: string, now = Date.now()): number {
  return Math.round((dateStart(date) - dayStartOf(now)) / DAY)
}

export function cleanExam(v: unknown): Exam | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const scope = o.scope as Record<string, unknown> | undefined
  if (typeof o.id !== 'string' || !o.id || typeof o.date !== 'string' || !DATE.test(o.date)) return null
  if (!scope || (scope.kind !== 'folder' && scope.kind !== 'tag') || typeof scope.value !== 'string' || !scope.value) return null
  return {
    id: o.id.slice(0, 64),
    name: (typeof o.name === 'string' && o.name.trim() ? o.name.trim() : scope.value).slice(0, 120),
    date: o.date,
    scope: { kind: scope.kind, value: scope.value.slice(0, 1000) },
    created: typeof o.created === 'number' ? o.created : 0
  }
}

export function cleanExams(v: unknown): Exam[] {
  return Array.isArray(v) ? v.map(cleanExam).filter((e): e is Exam => !!e).slice(0, 100) : []
}

/** The documents an exam covers. Pictures are not something to read for it. */
export function inScope(exam: Pick<Exam, 'scope'>, doc: Pick<PlanDoc, 'path' | 'tags' | 'kind'>): boolean {
  if (doc.kind === 'image') return false
  const { kind, value } = exam.scope
  return kind === 'tag' ? doc.tags.includes(value) : doc.path === value || doc.path.startsWith(`${value}/`)
}

/** Documents being learned first, then to review, then not started. */
const ORDER = { learning: 0, review: 1, new: 2, done: 3 }

export function examPlan(exam: Exam, docs: PlanDoc[], cards: PlanCard[], now = Date.now()): ExamPlan {
  const until = daysUntil(exam.date, now)
  const over = until < 0
  const daysLeft = over ? 0 : Math.max(1, until)
  const mine = docs.filter((d) => inScope(exam, d))
  const paths = new Set(mine.map((d) => d.path))
  const docsLeft = mine
    .filter((d) => d.status !== 'done')
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.path.localeCompare(b.path))
    .map((d) => d.path)
  const docsToday = over ? [] : docsLeft.slice(0, Math.ceil(docsLeft.length / daysLeft))

  const today = dayStartOf(now)
  const tomorrow = today + DAY
  const examDay = dateStart(exam.date)
  const myCards = cards.filter((c) => paths.has(c.doc))
  // Due today (or overdue): always.
  const due = myCards.filter((c) => c.review && c.review.due < tomorrow)
  // Not seen yet, or next seen only on/after the exam (and not gone over today): spread out.
  const pool = myCards
    .filter((c) => !c.review || (c.review.due >= examDay && c.review.last < today))
    .sort((a, b) => (a.review?.last ?? 0) - (b.review?.last ?? 0))
  const doneToday = myCards.filter((c) => c.review && c.review.last >= today).length
  // Today's share stays the same through the day: cards done today count towards it.
  const share = over ? 0 : Math.max(0, Math.ceil((pool.length + doneToday) / daysLeft) - doneToday)
  const cardsToday = over ? [] : [...due, ...pool.slice(0, share)].map((c) => c.key)
  return {
    daysLeft,
    over,
    docsTotal: mine.length,
    docsLeft,
    docsToday,
    cardsTotal: myCards.length,
    cardsToday: [...new Set(cardsToday)],
    cardsBeforeExam: pool.length
  }
}
