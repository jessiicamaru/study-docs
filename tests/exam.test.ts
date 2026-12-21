import { describe, expect, it } from 'vitest'
import { cleanExams, daysUntil, examPlan, inScope, type Exam, type PlanCard, type PlanDoc } from '../src/shared/exam'
import { cleanPlaces, movePlaces, MAX_PLACES } from '../src/shared/reading'
import { replaceFile } from '../src/main/json-store'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Noon on 10 March 2027 (local time), so day boundaries are clear.
const NOW = new Date(2027, 2, 10, 12).getTime()
const day = (offset: number): number => new Date(2027, 2, 10 + offset).getTime()
const ymdAt = (offset: number): string => {
  const d = new Date(2027, 2, 10 + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const exam = (offset: number, scope: Exam['scope'] = { kind: 'folder', value: 'r/Mạng' }): Exam => ({ id: 'e1', name: 'Mạng', date: ymdAt(offset), scope, created: 0 })
const doc = (p: string, status: PlanDoc['status'] = 'new', tags: string[] = [], kind = 'md'): PlanDoc => ({ path: p, status, tags, kind })
const seen = (due: number, last: number) => ({ due, last, interval: 1, ease: 2.5, reps: 1, lapses: 0 })

describe('exam dates', () => {
  it('counts whole days to the exam', () => {
    expect(daysUntil(ymdAt(0), NOW)).toBe(0)
    expect(daysUntil(ymdAt(5), NOW)).toBe(5)
    expect(daysUntil(ymdAt(-1), NOW)).toBe(-1)
  })

  it('keeps valid exams only', () => {
    expect(cleanExams([exam(3), { id: 'x', date: 'tomorrow', scope: { kind: 'tag', value: 'a' } }, { id: 'y', date: '2027-01-01', scope: { kind: 'other', value: 'a' } }, null])).toHaveLength(1)
    expect(cleanExams([{ id: 'z', date: '2027-04-01', scope: { kind: 'tag', value: 'thi' } }])[0].name).toBe('thi')
    expect(cleanExams('nope')).toEqual([])
  })

  it('covers a folder (and what is below it) or a tag, never pictures', () => {
    const e = exam(3)
    expect(inScope(e, doc('r/Mạng/a.md'))).toBe(true)
    expect(inScope(e, doc('r/Mạng/sub/b.pdf'))).toBe(true)
    expect(inScope(e, doc('r/Mạng máy tính/c.md'))).toBe(false)
    expect(inScope(e, doc('r/Mạng/hình.png', 'new', [], 'image'))).toBe(false)
    expect(inScope(exam(3, { kind: 'tag', value: 'thi' }), doc('r/x.md', 'new', ['thi']))).toBe(true)
  })
})

describe('exam plan', () => {
  const docs = [doc('r/Mạng/1.md', 'done'), doc('r/Mạng/2.md', 'new'), doc('r/Mạng/3.md', 'learning'), doc('r/Mạng/4.md', 'review'), doc('r/Khác/5.md', 'new')]

  it('spreads the documents not learned over the days left, learning ones first', () => {
    const plan = examPlan(exam(2), docs, [], NOW)
    expect(plan.daysLeft).toBe(2)
    expect(plan.docsTotal).toBe(4)
    expect(plan.docsLeft).toEqual(['r/Mạng/3.md', 'r/Mạng/4.md', 'r/Mạng/2.md'])
    expect(plan.docsToday).toEqual(['r/Mạng/3.md', 'r/Mạng/4.md'])
  })

  it('on the exam day everything left is for today; after it nothing', () => {
    expect(examPlan(exam(0), docs, [], NOW).docsToday).toHaveLength(3)
    const over = examPlan(exam(-1), docs, [], NOW)
    expect(over.over).toBe(true)
    expect(over.docsToday).toEqual([])
  })

  it('cards: the ones due, plus a share of those not seen before the exam', () => {
    const cards: PlanCard[] = [
      { key: 'due', doc: 'r/Mạng/2.md', review: seen(day(-1), day(-3)) },
      { key: 'later-ok', doc: 'r/Mạng/2.md', review: seen(day(1), day(-1)) }, // due before the exam: not in the pool
      { key: 'after-exam', doc: 'r/Mạng/3.md', review: seen(day(9), day(-5)) },
      { key: 'new1', doc: 'r/Mạng/3.md' },
      { key: 'new2', doc: 'r/Mạng/4.md' },
      { key: 'new3', doc: 'r/Mạng/4.md' },
      { key: 'other', doc: 'r/Khác/5.md' }
    ]
    const plan = examPlan(exam(2), docs, cards, NOW)
    expect(plan.cardsTotal).toBe(6)
    expect(plan.cardsBeforeExam).toBe(4)
    // 4 in the pool over 2 days: 2 today, plus the one due. The longest unseen first.
    expect(plan.cardsToday).toEqual(['due', 'new1', 'new2'])
  })

  it("today's share does not grow back after doing it", () => {
    const base: PlanCard[] = [{ key: 'a', doc: 'r/Mạng/2.md' }, { key: 'b', doc: 'r/Mạng/2.md' }, { key: 'c', doc: 'r/Mạng/2.md' }, { key: 'd', doc: 'r/Mạng/2.md' }]
    expect(examPlan(exam(2), docs, base, NOW).cardsToday).toHaveLength(2)
    // Two done today (now due tomorrow): nothing more today.
    const after = base.map((c, i) => (i < 2 ? { ...c, review: seen(day(1), NOW - 1000) } : c))
    expect(examPlan(exam(2), docs, after, NOW).cardsToday).toEqual([])
  })
})

describe('reading places', () => {
  it('keeps valid places, newest first, at most MAX_PLACES', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_PLACES + 5 }, (_, i) => [`r/${i}.md`, { at: i + 1, device: 'd', phone: false, y: 10 }]))
    const kept = cleanPlaces({ ...many, bad: { at: 'x' }, 'r/b.epub': { at: 5, device: 'p', phone: true, cfi: 'epubcfi(/6/4!/4/2)', percent: 140 } })
    expect(Object.keys(kept)).toHaveLength(MAX_PLACES)
    expect(kept[`r/${MAX_PLACES + 4}.md`]).toBeTruthy()
    expect(kept.bad).toBeUndefined()
    expect(cleanPlaces({ 'r/b.epub': { at: 5, device: 'p', phone: true, cfi: 'javascript:x', percent: 140 } })['r/b.epub']).toEqual({ at: 5, device: 'p', phone: true, percent: 100 })
  })

  it('follows renamed documents, the newest place winning', () => {
    const moved = movePlaces({ 'r/a.md': { at: 5, device: 'd', phone: false }, 'r/b.md': { at: 9, device: 'd', phone: false } }, [['r/a.md', 'r/b.md']])
    expect(moved).toEqual({ 'r/b.md': { at: 9, device: 'd', phone: false } })
  })
})

describe('replaceFile', () => {
  it('replaces the file', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rep-'))
    const target = path.join(dir, 'a.json')
    writeFileSync(target, 'old')
    writeFileSync(`${target}.tmp`, 'new')
    await replaceFile(`${target}.tmp`, target)
    expect(readFileSync(target, 'utf8')).toBe('new')
  })
})

