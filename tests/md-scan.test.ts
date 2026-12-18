import { describe, expect, it } from 'vitest'
import type { DocEntry, DocMeta } from '../src/shared/types'
import { parseWikiLink, resolveWiki, scanMarkdown, setTodoDone } from '../src/shared/md-scan'
import { todoList } from '../src/renderer/src/lib/todos'
import { folderProgress } from '../src/renderer/src/lib/docs'
import { linksOf } from '../src/renderer/src/components/LinksPanel'

const doc = (root: string, rel: string, title: string): DocEntry =>
  ({ path: `${root}/${rel}`, root, rel, name: rel.split('/').pop()!, title, kind: 'md' }) as unknown as DocEntry

const note = `---
title: x
---
# Ôn tập

Xem [[Chỉ mục SQL]] và [[react hooks|bài React]], cả [[Chỉ mục SQL#B-tree]].
Không phải link: \`[[trong code]]\`

- [ ] Đọc chương 3
  - [x] Làm bài 1
1. [ ] Ôn [[Docker]]
- [ ]
\`\`\`md
- [ ] không phải việc
[[cũng không]]
\`\`\`
* [X] Nộp bài
`

describe('scanning a note', () => {
  const scan = scanMarkdown(note)
  it('finds wiki links once each, not in code', () => {
    expect(scan.links).toEqual(['Chỉ mục SQL', 'react hooks', 'Docker'])
  })
  it('finds task lines with their line numbers, not in code blocks', () => {
    expect(scan.todos).toEqual([
      { line: 8, text: 'Đọc chương 3', done: false },
      { line: 9, text: 'Làm bài 1', done: true },
      { line: 10, text: 'Ôn [[Docker]]', done: false },
      { line: 16, text: 'Nộp bài', done: true }
    ])
  })
  it('ticks and clears a task line, keeping its indent and marker', () => {
    expect(setTodoDone('  - [ ] Đọc', true)).toBe('  - [x] Đọc')
    expect(setTodoDone('1. [X] Ôn', false)).toBe('1. [ ] Ôn')
    expect(setTodoDone('Đọc', true)).toBeNull()
  })
  it('reads label and part of a link', () => {
    expect(parseWikiLink('Bài 1#Phần 2', 'xem')).toEqual({ target: 'Bài 1', hash: 'Phần 2', label: 'xem' })
  })
})

describe('which document a link means', () => {
  const docs = [
    doc('a', 'sql/Chi muc.md', 'Chỉ mục SQL'),
    doc('a', 'React hooks.md', 'Hooks trong React'),
    doc('b', 'React hooks.md', 'Hooks (thư mục b)'),
    doc('a', 'docker/Docker.md', 'Docker cơ bản')
  ]
  it('by file name, then by title, accents and case optional', () => {
    expect(resolveWiki('react HOOKS', docs, { root: 'a' })?.path).toBe('a/React hooks.md')
    expect(resolveWiki('react hooks.md', docs, { root: 'b' })?.path).toBe('b/React hooks.md')
    expect(resolveWiki('chi muc sql', docs)?.path).toBe('a/sql/Chi muc.md')
    expect(resolveWiki('docker/Docker', docs)?.path).toBe('a/docker/Docker.md')
    expect(resolveWiki('Không có', docs)).toBeNull()
  })
  it('backlinks: the notes whose links mean this document', () => {
    const from = doc('a', 'On tap.md', 'Ôn tập')
    const all = [...docs, from]
    const links = linksOf(docs[0], all, { [from.path]: scanMarkdown(note) })
    expect(links.incoming.map((d) => d.path)).toEqual([from.path])
    const out = linksOf(from, all, { [from.path]: scanMarkdown(note) })
    expect(out.outgoing.map((l) => l.doc?.path ?? null)).toEqual(['a/sql/Chi muc.md', 'a/React hooks.md', 'a/docker/Docker.md'])
  })
})

describe('to-do page', () => {
  const a = doc('a', 'A.md', 'Bài A')
  const b = doc('a', 'B.md', 'Bài B')
  const scans = {
    [a.path]: { links: [], clozes: [], todos: [{ line: 1, text: 'Đọc', done: false }, { line: 2, text: 'Viết', done: true }] },
    [b.path]: { links: [], clozes: [], todos: [{ line: 0, text: 'Ôn thi', done: false }, { line: 3, text: 'Nộp bài', done: false }] }
  }
  it('documents with the most open tasks first; finished ones hidden unless asked', () => {
    const list = todoList([a, b], scans, false)
    expect(list.groups.map((g) => [g.doc.title, g.todos.length])).toEqual([['Bài B', 2], ['Bài A', 1]])
    expect([list.open, list.total]).toEqual([3, 4])
    expect(todoList([a, b], scans, true).groups[1].todos.length).toBe(2)
  })
  it('search by task or document name, accents optional', () => {
    expect(todoList([a, b], scans, false, 'on thi').groups.map((g) => g.todos.map((x) => x.text))).toEqual([['Ôn thi']])
    expect(todoList([a, b], scans, true, 'bai a').groups[0].todos.length).toBe(2)
  })
})

describe('folder progress', () => {
  it('counts each folder with everything below it, only where something was started', () => {
    const meta: Record<string, DocMeta> = { 'r/x/1.md': { tags: [], status: 'done' }, 'r/x/y/2.md': { tags: [], status: 'review' } }
    const p = folderProgress([{ path: 'r/x/1.md' }, { path: 'r/x/y/2.md' }, { path: 'r/x/y/3.md' }, { path: 'r/z/4.md' }], meta)
    expect(p.get('r/x')).toEqual({ total: 3, done: 1, review: 1, learning: 0 })
    expect(p.get('r/x/y')).toEqual({ total: 2, done: 0, review: 1, learning: 0 })
    expect(p.get('r')).toEqual({ total: 4, done: 1, review: 1, learning: 0 })
    expect(p.has('r/z')).toBe(false)
  })
})
