// Time spent studying each document and how reviews went, day by day. Kept by the main process
// in the app's data folder (study-stats.json); these pure helpers are shared with the pages.

import type { Grade } from './srs'

export interface StudyStats {
  /** Day ("2026-12-18") -> document id -> seconds studied. */
  time: Record<string, Record<string, number>>
  /** Day -> answers given that day, by grade. */
  reviews: Record<string, Partial<Record<Grade, number>>>
}

export const emptyStats = (): StudyStats => ({ time: {}, reviews: {} })

const pad = (n: number): string => String(n).padStart(2, '0')

/** "2026-12-18" for a time (local day). */
export function dayKey(ts: number, offsetDays = 0): string {
  const d = new Date(ts)
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const sum = (o: Partial<Record<string, number>> | undefined): number => Object.values(o ?? {}).reduce<number>((a, b) => a + (b ?? 0), 0)

/** Seconds studied on a day (all documents). */
export const secondsOn = (stats: StudyStats, day: string): number => sum(stats.time[day])

/** Answers given on a day. */
export const reviewsOn = (stats: StudyStats, day: string): number => sum(stats.reviews[day])

/**
 * Days in a row with at least one review, up to today. A streak is not broken before the end of
 * today: with no review yet today it counts up to yesterday.
 */
export function reviewStreak(stats: StudyStats, now: number): number {
  let n = 0
  let i = reviewsOn(stats, dayKey(now)) > 0 ? 0 : -1
  while (reviewsOn(stats, dayKey(now, i)) > 0) {
    n++
    i--
  }
  return n
}

/** Share of answers that were not "Quên" over the last `days` days (null without answers). */
export function retention(stats: StudyStats, now: number, days = 30): number | null {
  let total = 0
  let again = 0
  for (let i = 0; i > -days; i--) {
    const r = stats.reviews[dayKey(now, i)]
    total += sum(r)
    again += r?.again ?? 0
  }
  return total ? (total - again) / total : null
}

/** The last `days` days, oldest first: day, answers, seconds studied. */
export function lastDays(stats: StudyStats, now: number, days: number): { day: string; reviews: number; seconds: number }[] {
  const out = []
  for (let i = days - 1; i >= 0; i--) {
    const day = dayKey(now, -i)
    out.push({ day, reviews: reviewsOn(stats, day), seconds: secondsOn(stats, day) })
  }
  return out
}

/** "1 giờ 20 phút", "35 phút", "< 1 phút". */
export function durationLabel(seconds: number, t: (s: string, v?: Record<string, string | number>) => string): string {
  const m = Math.floor(seconds / 60)
  if (m < 1) return t('< 1 phút')
  const h = Math.floor(m / 60)
  if (!h) return t('{0} phút', { 0: m })
  return m % 60 ? t('{0} giờ {1} phút', { 0: h, 1: m % 60 }) : t('{0} giờ', { 0: h })
}

/** Keeps only sane numbers from the file (the user could edit it). */
export function cleanStats(input: unknown): StudyStats {
  const out = emptyStats()
  if (!input || typeof input !== 'object') return out
  const raw = input as Record<string, unknown>
  const isDay = (k: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(k)
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e7 ? v : null)
  for (const [day, docs] of Object.entries((raw.time as Record<string, unknown>) ?? {})) {
    if (!isDay(day) || !docs || typeof docs !== 'object') continue
    for (const [id, s] of Object.entries(docs as Record<string, unknown>)) {
      const v = num(s)
      if (v !== null) (out.time[day] ??= {})[id] = v
    }
  }
  for (const [day, grades] of Object.entries((raw.reviews as Record<string, unknown>) ?? {})) {
    if (!isDay(day) || !grades || typeof grades !== 'object') continue
    for (const g of ['again', 'hard', 'good', 'easy'] as Grade[]) {
      const v = num((grades as Record<string, unknown>)[g])
      if (v !== null) (out.reviews[day] ??= {})[g] = Math.floor(v)
    }
  }
  return out
}
