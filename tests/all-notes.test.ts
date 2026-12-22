import { describe, expect, it } from 'vitest'
import type { Annotation, DocEntry } from '../src/shared/types'
import { byCreated, collectNotes, filterNotes, NO_FILTER, orderNotes, rangeStart } from '../src/renderer/src/lib/all-notes'

const doc = (path: string, name: string): DocEntry => ({ path, name, kind: 'markdown' }) as unknown as DocEntry
const DAY = 86_400_000
const NOW = new Date(2026, 11, 17, 15, 0).getTime()
let seq = 0
const ann = (color: Annotation['color'], quote: string, note = '', ageDays = 0): Annotation =>
  ({ id: `a${++seq}`, color, quote, note, created: NOW - ageDays * DAY, updated: NOW - ageDays * DAY }) as Annotation

const react = doc('lib/react.md', 'React useEffect')
const net = doc('lib/mang.pdf', 'Mạng máy tính')
const gone = doc('lib/gone.md', 'Đã xoá')
const notes = {
  [react.path]: [ann('yellow', 'Mảng phụ thuộc', 'Nhớ: dọn dẹp', 0), ann('green', 'cleanup function', '', 3)],
  [net.path]: [ann('yellow', 'Tầng liên kết', 'quan trọng', 10), ann('pink', 'Định tuyến', '', 40)],
  [gone.path]: [ann('blue', 'không còn', '', 0)]
}
const all = collectNotes([react, net], notes)

describe('all notes', () => {
  it('collects the notes of documents still in the library', () => {
    expect(all.length).toBe(4)
    expect(all.some((i) => i.doc.path === gone.path)).toBe(false)
  })

  it('filters by colour (several at once) and counts colours over the other filters', () => {
    const r = filterNotes(all, { ...NO_FILTER, colors: ['yellow', 'pink'] }, NOW)
    expect(r.items.map((i) => i.a.quote)).toEqual(['Mảng phụ thuộc', 'Tầng liên kết', 'Định tuyến'])
    expect(r.colorCounts).toEqual({ yellow: 2, green: 1, pink: 1 })
    const inDoc = filterNotes(all, { ...NO_FILTER, doc: net.path }, NOW)
    expect(inDoc.colorCounts).toEqual({ yellow: 1, pink: 1 })
  })

  it('finds words without accents in the quote, the note or the document name', () => {
    expect(filterNotes(all, { ...NO_FILTER, query: 'don dep' }, NOW).items.map((i) => i.a.quote)).toEqual(['Mảng phụ thuộc'])
    expect(filterNotes(all, { ...NO_FILTER, query: 'mang may' }, NOW).items.length).toBe(2)
  })

  it('filters by date and by having a note', () => {
    expect(filterNotes(all, { ...NO_FILTER, range: 'today' }, NOW).items.length).toBe(1)
    expect(filterNotes(all, { ...NO_FILTER, range: 'week' }, NOW).items.length).toBe(2)
    expect(filterNotes(all, { ...NO_FILTER, range: 'month' }, NOW).items.length).toBe(3)
    expect(filterNotes(all, { ...NO_FILTER, withNote: true }, NOW).items.length).toBe(2)
    expect(rangeStart('today', NOW)).toBe(new Date(2026, 11, 17).getTime())
  })

  it('groups by document (latest change first) or lists newest first', () => {
    const groups = orderNotes(all, 'doc')
    expect(groups.map((g) => g.doc?.name)).toEqual(['React useEffect', 'Mạng máy tính'])
    expect(groups[1].items.map((i) => i.a.quote)).toEqual(['Định tuyến', 'Tầng liên kết'])
    const flat = orderNotes(all, 'newest')
    expect(flat.length).toBe(1)
    expect(flat[0].doc).toBeNull()
    expect(flat[0].items.map((i) => i.a.quote)).toEqual(['Mảng phụ thuộc', 'cleanup function', 'Tầng liên kết', 'Định tuyến'])
  })

  it('sorts newest first (DESC) or oldest first (ASC), by document or across them', () => {
    const asc = orderNotes(all, 'newest', 'asc')[0].items.map((i) => i.a.quote)
    expect(asc).toEqual(['Định tuyến', 'Tầng liên kết', 'cleanup function', 'Mảng phụ thuộc'])
    expect(orderNotes(all, 'newest', 'desc')[0].items.map((i) => i.a.quote)).toEqual(asc.slice().reverse())
    const byDocAsc = orderNotes(all, 'doc', 'asc')
    expect(byDocAsc.map((g) => g.doc?.name)).toEqual(['Mạng máy tính', 'React useEffect'])
    expect(byDocAsc[0].items.map((i) => i.a.quote)).toEqual(['Định tuyến', 'Tầng liên kết'])
    const byDocDesc = orderNotes(all, 'doc', 'desc')
    expect(byDocDesc.map((g) => g.doc?.name)).toEqual(['React useEffect', 'Mạng máy tính'])
    expect(byDocDesc[1].items.map((i) => i.a.quote)).toEqual(['Tầng liên kết', 'Định tuyến'])
  })

  it('keeps the notes of a document in the order they were made, edited or not', () => {
    const list = [{ id: 'b', created: 2, updated: 2 }, { id: 'a', created: 1, updated: 99 }]
    expect(byCreated(list, 'asc').map((n) => n.id)).toEqual(['a', 'b'])
    expect(byCreated(list, 'desc').map((n) => n.id)).toEqual(['b', 'a'])
  })
})
