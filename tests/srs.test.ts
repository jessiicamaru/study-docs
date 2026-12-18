import { describe, expect, it } from 'vitest'
import type { Annotation, DocEntry } from '../src/shared/types'
import { cleanReview, dayStart, isDue, schedule } from '../src/shared/srs'
import { dueCards, gapLabel } from '../src/renderer/src/lib/review'

const NOW = new Date(2026, 11, 18, 10, 0).getTime()
const DAY = 86_400_000

describe('spaced review', () => {
  it('a new card: Quên today, Khó/Nhớ tomorrow, Dễ in 4 days', () => {
    expect(schedule(undefined, 'again', NOW)).toMatchObject({ due: NOW, interval: 0, reps: 0 })
    expect(schedule(undefined, 'hard', NOW)).toMatchObject({ interval: 1, due: dayStart(NOW, 1) })
    expect(schedule(undefined, 'good', NOW)).toMatchObject({ interval: 1, reps: 1, ease: 2.5 })
    expect(schedule(undefined, 'easy', NOW)).toMatchObject({ interval: 4, ease: 2.65 })
  })
  it('gaps grow while it is remembered: 1, 3, then times the ease', () => {
    let s = schedule(undefined, 'good', NOW)
    s = schedule(s, 'good', NOW + DAY)
    expect(s.interval).toBe(3)
    s = schedule(s, 'good', NOW + 4 * DAY)
    expect(s.interval).toBe(8) // 3 × 2.5, rounded
    expect(s.due).toBe(dayStart(NOW + 4 * DAY, 8))
  })
  it('forgetting a learned card starts it again and makes it harder', () => {
    const learned = { due: NOW, interval: 20, ease: 2.5, reps: 4, lapses: 0, last: NOW - 20 * DAY }
    expect(schedule(learned, 'again', NOW)).toMatchObject({ interval: 0, reps: 0, lapses: 1, ease: 2.3 })
    expect(schedule(learned, 'hard', NOW)).toMatchObject({ interval: 24, ease: 2.35 })
  })
  it('due today or earlier, or never reviewed', () => {
    expect(isDue(undefined, NOW)).toBe(true)
    expect(isDue({ due: dayStart(NOW), interval: 1, ease: 2.5, reps: 1, lapses: 0, last: 0 }, NOW)).toBe(true)
    expect(isDue({ due: dayStart(NOW, 1), interval: 1, ease: 2.5, reps: 1, lapses: 0, last: 0 }, NOW)).toBe(false)
  })
  it('stored states are checked', () => {
    expect(cleanReview({ due: 1, interval: 3, ease: 2.5, reps: 2, lapses: 0, last: 1 })).toEqual({ due: 1, interval: 3, ease: 2.5, reps: 2, lapses: 0, last: 1 })
    expect(cleanReview({ due: 'x' })).toBeUndefined()
    expect(cleanReview({ due: 1, interval: 3, ease: 0.5, reps: 2, lapses: 0, last: 1 })).toBeUndefined()
  })
})

describe('cards due', () => {
  const doc = { path: 'r/a.md', title: 'A', name: 'a.md', rel: 'a.md', root: 'r', kind: 'md' } as unknown as DocEntry
  const ann = (id: string, note: string, created: number, review?: Annotation['review']): Annotation => ({
    id,
    quote: 'q',
    prefix: '',
    suffix: '',
    color: 'yellow',
    note,
    created,
    updated: created,
    ...(review ? { review } : {})
  })
  const rev = (due: number) => ({ due, interval: 1, ease: 2.5, reps: 1, lapses: 0, last: 0 })
  const notes = {
    [doc.path]: [
      ann('no-note', '', 1),
      ann('new-2', 'b', 20),
      ann('new-1', 'a', 10),
      ann('late', 'c', 5, rev(dayStart(NOW, -3))),
      ann('today', 'd', 6, rev(dayStart(NOW))),
      ann('tomorrow', 'e', 7, rev(dayStart(NOW, 1))),
      ann('later', 'f', 8, rev(dayStart(NOW, 5)))
    ]
  }
  it('cards seen before (most overdue first), then new ones (oldest first); highlights without a note are not cards', () => {
    const due = dueCards([doc], notes, {}, NOW)
    expect(due.cards.map((c) => (c.kind === 'note' ? c.a.id : c.key))).toEqual(['late', 'today', 'new-1', 'new-2'])
    expect([due.review, due.fresh, due.total, due.tomorrow]).toEqual([2, 2, 6, 1])
  })
  it('gap labels', () => {
    const t = (s: string, v?: Record<string, string | number>) => s.replace('{0}', String(v?.[0] ?? ''))
    expect([0, 3, 45, 800].map((d) => gapLabel(d, t))).toEqual(['hôm nay', '3 ngày', '2 tháng', '2.2 năm'])
  })
})

describe('note templates', async () => {
  const { fillTemplate, defaultTemplates } = await import('../src/main/file-ops')
  it('fills title, date, time, weekday and folder; leaves unknown fields', () => {
    const out = fillTemplate('# {{title}}\n{{ date }} {{time}} {{weekday}} — {{folder}} {{nope}}', {
      title: 'Bài 3',
      folder: 'Mạng',
      now: new Date(2026, 11, 17, 9, 5),
      lang: 'en-GB'
    })
    expect(out).toBe('# Bài 3\n17/12/2026 09:05 Thursday — Mạng {{nope}}')
  })
  it('ships a few templates with a title field', () => {
    const list = defaultTemplates()
    expect(list.length).toBeGreaterThanOrEqual(3)
    for (const x of list) expect(x.text.startsWith('# {{title}}')).toBe(true)
  })
})
