import { describe, expect, it } from 'vitest'
import { cleanStats, dayKey, durationLabel, lastDays, retention, reviewStreak, secondsOn, type StudyStats } from '../src/shared/study-stats'
import { clozeSide, lineClozes, scanMarkdown } from '../src/shared/md-scan'
import { appendText, captureEntry } from '../src/main/quick-capture'
import { dueCards } from '../src/renderer/src/lib/review'
import { dayStart } from '../src/shared/srs'
import type { DocEntry } from '../src/shared/types'

const NOW = new Date(2026, 11, 18, 10, 0).getTime()
const t = (s: string, v?: Record<string, string | number>) => s.replace(/\{(\d)\}/g, (_a, k) => String(v?.[k] ?? ''))

describe('study stats', () => {
  const stats: StudyStats = {
    time: { [dayKey(NOW)]: { 'r/a.md': 1500, 'r/b.pdf': 600 } },
    reviews: {
      [dayKey(NOW, -1)]: { good: 3, again: 1 },
      [dayKey(NOW, -2)]: { easy: 2 },
      [dayKey(NOW, -4)]: { good: 5 }
    }
  }
  it('streak counts up to yesterday when there is no review yet today', () => {
    expect(reviewStreak(stats, NOW)).toBe(2)
    const today = { ...stats, reviews: { ...stats.reviews, [dayKey(NOW)]: { hard: 1 } } }
    expect(reviewStreak(today, NOW)).toBe(3)
    expect(reviewStreak({ time: {}, reviews: {} }, NOW)).toBe(0)
  })
  it('retention: answers that were not "Quên"', () => {
    expect(retention(stats, NOW)).toBeCloseTo(10 / 11)
    expect(retention({ time: {}, reviews: {} }, NOW)).toBeNull()
  })
  it('time per day and the last days', () => {
    expect(secondsOn(stats, dayKey(NOW))).toBe(2100)
    const days = lastDays(stats, NOW, 3)
    expect(days.map((d) => d.reviews)).toEqual([2, 4, 0])
    expect(days[2].seconds).toBe(2100)
  })
  it('durations', () => {
    expect([30, 300, 3600, 4800].map((s) => durationLabel(s, t))).toEqual(['< 1 phút', '5 phút', '1 giờ', '1 giờ 20 phút'])
  })
  it('the file is checked', () => {
    expect(cleanStats({ time: { '2026-12-18': { a: 60, b: -1, c: 'x' }, bad: { a: 1 } }, reviews: { '2026-12-18': { good: 2, nope: 3 } } })).toEqual({
      time: { '2026-12-18': { a: 60 } },
      reviews: { '2026-12-18': { good: 2 } }
    })
  })
})

describe('cloze cards', () => {
  it('one card per cN of a line; hints; code is skipped', () => {
    const scan = scanMarkdown('# Mạng\n\n- {{c1::TCP}} tin cậy, {{c2::UDP::giao thức}} thì không, {{c1::3 bước}} bắt tay\n\n`{{c1::bỏ qua}}`\n\n```\n{{c1::cũng bỏ}}\n```\n')
    expect(scan.clozes.map((c) => [c.key, c.line])).toEqual([
      ['c1:TCP|3 bước', 2],
      ['c2:UDP', 2]
    ])
  })
  it('question hides its own blanks only; the answer shows them', () => {
    const line = '- {{c1::TCP}} tin cậy, {{c2::UDP::giao thức}} thì không'
    expect(clozeSide(line, 2, 'question')).toBe('TCP tin cậy, **[giao thức]** thì không')
    expect(clozeSide(line, 1, 'question')).toBe('**[…]** tin cậy, UDP thì không')
    expect(clozeSide(line, 1, 'answer')).toBe('**TCP** tin cậy, UDP thì không')
    expect(lineClozes('{{c1::}} trống', 0)).toEqual([])
  })
  it('cloze cards are due with the highlights', () => {
    const doc = { path: 'r/a.md', title: 'A', kind: 'md' } as unknown as DocEntry
    const scan = scanMarkdown('{{c1::x}} và {{c2::y}}')
    const due = dueCards([doc], {}, { [doc.path]: { ...scan, clozeReviews: { 'c2:y': { due: dayStart(NOW, 3), interval: 3, ease: 2.5, reps: 2, lapses: 0, last: NOW } } } }, NOW)
    expect(due.cards.map((c) => c.key)).toEqual(['c:r/a.md:c1:x'])
    expect([due.total, due.week[2]]).toEqual([2, 1])
  })
})

describe('quick capture', () => {
  const now = new Date(2026, 11, 18, 9, 5)
  it('a list item with the date and time; more lines stay in it', () => {
    expect(captureEntry('  \nHỏi thầy về NAT\nvà PAT\n\n', now)).toBe('- 18/12/2026 09:05 — Hỏi thầy về NAT\n  và PAT\n')
    expect(captureEntry('   \n ', now)).toBe('')
  })
  it('starts on a new line', () => {
    expect(appendText('# Hộp thư\n- a', '- b\n')).toBe('\n- b\n')
    expect(appendText('# Hộp thư\n', '- b\n')).toBe('- b\n')
  })
})

describe('study stats in backups', async () => {
  const { StudyStatsStore } = await import('../src/main/study-stats-store')
  const { mkdtempSync, rmSync } = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  it('restoring keeps the larger count per day (twice adds nothing)', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'sd-stats-'))
    try {
      const store = await StudyStatsStore.open(dir)
      await store.addTime('r/a.md', 300, NOW)
      await store.addReview('good', NOW)
      const backup: StudyStats = { time: { [dayKey(NOW)]: { 'r/a.md': 120, 'r/b.md': 600 }, '2026-01-02': { 'r/a.md': 60 } }, reviews: { [dayKey(NOW)]: { good: 3 } } }
      await store.merge(backup)
      await store.merge(backup)
      const again = await StudyStatsStore.open(dir)
      expect(again.get().time[dayKey(NOW)]).toEqual({ 'r/a.md': 300, 'r/b.md': 600 })
      expect(again.get().time['2026-01-02']).toEqual({ 'r/a.md': 60 })
      expect(again.get().reviews[dayKey(NOW)]).toEqual({ good: 3 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('quick capture setting', async () => {
  const { DEFAULT_UI } = await import('../src/shared/types')
  const { sanitizeUi } = await import('../src/main/storage')
  it('is off unless turned on; the v0.31.0 key (on by default then) is ignored', () => {
    expect(DEFAULT_UI.captureShortcut).toBe(false)
    expect(sanitizeUi({ quickCapture: true } as never).captureShortcut).toBe(false)
    expect(sanitizeUi({ captureShortcut: true } as never).captureShortcut).toBe(true)
  })
})
