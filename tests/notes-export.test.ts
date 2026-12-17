import { describe, expect, it } from 'vitest'
import type { Annotation, DocEntry, DocMeta } from '../src/shared/types'
import { exportFileName, notesToAnkiCsv, notesToMarkdown } from '../src/renderer/src/lib/notes-export'
import { matchesTags, pinnedDocs } from '../src/renderer/src/lib/docs'

const T0 = new Date(2026, 11, 17, 9, 0).getTime()
const doc = (path: string, title: string): DocEntry => ({ path, title, name: `${title}.md`, rel: `${title}.md`, root: 'r', kind: 'md', mtime: 0, size: 0, hash: '' }) as unknown as DocEntry
const note = (id: string, quote: string, text: string, created: number, extra: Partial<Annotation> = {}): Annotation => ({
  id,
  quote,
  prefix: '',
  suffix: '',
  color: 'yellow',
  note: text,
  created,
  updated: created,
  ...extra
})

const react = doc('r/React.md', 'React hooks')
const sql = doc('r/SQL.md', 'Chỉ mục SQL')
const items = [
  { doc: react, a: note('1', 'useEffect chạy sau khi vẽ', 'Khi nào "useEffect" chạy?', T0) },
  { doc: react, a: note('2', 'Dòng một\nDòng hai', '', T0 + 1000, { color: 'green' }) },
  { doc: sql, a: note('3', 'B-tree <giữ thứ tự>', 'Vì sao index\nnhanh?', T0 + 5000, { page: 12 }) }
]

describe('notes to Markdown', () => {
  const md = notesToMarkdown(items, 'Tất cả ghi chú', T0)
  it('has a heading per document, latest change first, quotes and notes', () => {
    expect(md.startsWith('# Tất cả ghi chú\n')).toBe(true)
    expect(md.indexOf('## Chỉ mục SQL')).toBeLessThan(md.indexOf('## React hooks'))
    expect(md).toContain('> Dòng một\n> Dòng hai')
    expect(md).toContain('Vì sao index\nnhanh?')
    expect(md).toContain('*Trang 12 · Vàng · 17/12/2026*')
    expect(md).toContain('*Xanh lá · 17/12/2026*')
  })
})

describe('notes to Anki', () => {
  const { csv, cards, skipped } = notesToAnkiCsv(items, (p) => (p === react.path ? ['front end', 'react'] : []))
  const rows = csv.trim().split('\n')
  it('tells Anki how to read the file', () => {
    expect(rows.slice(0, 4)).toEqual(['#separator:Comma', '#html:true', '#columns:Front,Back,Tags', '#tags column:3'])
  })
  it('makes a card of each highlight with a note: note in front, passage and source behind', () => {
    expect(cards).toBe(2)
    expect(skipped).toBe(1)
    expect(rows[4]).toBe('"Vì sao index<br>nhanh?","B-tree &lt;giữ thứ tự&gt;<br><br><small>— Chỉ mục SQL, trang 12</small>","study-docs"')
    expect(rows[5]).toBe('"Khi nào ""useEffect"" chạy?","useEffect chạy sau khi vẽ<br><br><small>— React hooks</small>","study-docs front_end react"')
  })
})

describe('export file names', () => {
  it('drops characters Windows refuses', () => {
    expect(exportFileName('Ghi chú - C/C++: con trỏ?')).toBe('Ghi chú - C C++ con trỏ')
    expect(exportFileName('  ')).toBe('Study Docs')
  })
})

describe('sidebar: tags and pins', () => {
  it('several tags: all of them, or any one', () => {
    expect(matchesTags(['react', 'hooks'], [], 'all')).toBe(true)
    expect(matchesTags(['react', 'hooks'], ['react', 'hooks'], 'all')).toBe(true)
    expect(matchesTags(['react'], ['react', 'hooks'], 'all')).toBe(false)
    expect(matchesTags(['react'], ['react', 'hooks'], 'any')).toBe(true)
    expect(matchesTags(['sql'], ['react', 'hooks'], 'any')).toBe(false)
  })
  it('pinned documents, in the order they were pinned', () => {
    const meta: Record<string, DocMeta> = {
      a: { tags: [], status: 'new', pinned: 300 },
      b: { tags: [], status: 'new' },
      c: { tags: [], status: 'new', pinned: 100 },
      d: { tags: [], status: 'new', pinned: 0 }
    }
    expect(pinnedDocs([{ path: 'a' }, { path: 'b' }, { path: 'c' }, { path: 'd' }], meta).map((d) => d.path)).toEqual(['c', 'a'])
  })
})
