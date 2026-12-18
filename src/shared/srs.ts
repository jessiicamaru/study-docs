// Reviewing highlights that have a note, spaced out in time (like Anki, simplified SM-2).
// The note is the question, the highlighted passage the answer. After each card you say how it
// went (Quên / Khó / Nhớ / Dễ) and the card comes back after a longer or shorter gap.
// Pure functions: the main process stores the result on the highlight, tests check the gaps.

export type Grade = 'again' | 'hard' | 'good' | 'easy'

export interface ReviewState {
  /** When it is due (ms, the start of that day). */
  due: number
  /** Days until the next review, as last set. */
  interval: number
  /** How fast the gaps grow (2.5 to start, at least 1.3). */
  ease: number
  /** Reviews in a row it was remembered. */
  reps: number
  /** Times it was forgotten after being learned. */
  lapses: number
  /** Last review (ms). */
  last: number
}

export const GRADES: Grade[] = ['again', 'hard', 'good', 'easy']
const START_EASE = 2.5
const MIN_EASE = 1.3
const MAX_INTERVAL = 3650

/** Midnight at the start of the day of `ts`, `days` later. */
export function dayStart(ts: number, days = 0): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

/** The new state of a card after a review. "Quên" brings it back today, the others in days. */
export function schedule(prev: ReviewState | undefined, grade: Grade, now: number): ReviewState {
  const ease = prev?.ease ?? START_EASE
  const reps = prev?.reps ?? 0
  const interval = prev?.interval ?? 0
  const lapses = prev?.lapses ?? 0
  if (grade === 'again') {
    return { due: now, interval: 0, ease: Math.max(MIN_EASE, ease - 0.2), reps: 0, lapses: lapses + (reps > 0 ? 1 : 0), last: now }
  }
  let next: number
  let nextEase = ease
  if (grade === 'hard') {
    next = reps === 0 ? 1 : Math.max(interval + 1, Math.round(interval * 1.2))
    nextEase = Math.max(MIN_EASE, ease - 0.15)
  } else if (grade === 'good') {
    next = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(interval + 1, Math.round(interval * ease))
  } else {
    next = reps === 0 ? 4 : Math.max(interval + 2, Math.round(interval * ease * 1.3))
    nextEase = ease + 0.15
  }
  next = Math.min(MAX_INTERVAL, next)
  return { due: dayStart(now, next), interval: next, ease: Math.round(nextEase * 100) / 100, reps: reps + 1, lapses, last: now }
}

/** Due today (or earlier): never reviewed, or its day has come. */
export function isDue(state: ReviewState | undefined, now: number): boolean {
  return !state || state.due < dayStart(now, 1)
}

/** The gap a grade would give, for its button ("10 phút", "3 ngày", "2 tháng"). In days; 0 = today. */
export function nextGap(prev: ReviewState | undefined, grade: Grade, now: number): number {
  return schedule(prev, grade, now).interval
}

/** Keeps a stored state only if it looks right (it comes from a file the user could edit). */
export function cleanReview(input: unknown): ReviewState | undefined {
  if (!input || typeof input !== 'object') return undefined
  const r = input as Record<string, unknown>
  const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null)
  const due = num(r.due, 0, 1e14)
  const interval = num(r.interval, 0, MAX_INTERVAL)
  const ease = num(r.ease, MIN_EASE, 10)
  const reps = num(r.reps, 0, 1e6)
  const lapses = num(r.lapses, 0, 1e6)
  const last = num(r.last, 0, 1e14)
  if (due === null || interval === null || ease === null || reps === null || lapses === null || last === null) return undefined
  return { due, interval, ease, reps: Math.floor(reps), lapses: Math.floor(lapses), last }
}
