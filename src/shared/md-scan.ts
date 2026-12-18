// What a Markdown note says about others and about work to do: its wiki links ([[Tên bài]],
// [[Tên bài|chữ hiện ra]], [[Tên bài#mục]]) and its task lines (- [ ] việc, - [x] việc xong).
// Code blocks and inline code are skipped. Used by the main process (scanning every note) and by
// the renderer (finding which document a link means). No Electron or DOM here, so it is tested.

import { foldAccents } from './text'

export interface MdTodo {
  /** Line number in the file (0-based). */
  line: number
  /** The text after the checkbox. */
  text: string
  done: boolean
}

export interface MdScan {
  /** Targets of the wiki links, as written (without the "|label" and "#part"). */
  links: string[]
  todos: MdTodo[]
}

export interface WikiLink {
  target: string
  /** "#part" after the target, without the #. */
  hash: string
  label: string
}

const WIKI = /\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]+?))?\]\]/g
export const TODO_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](\s+)(.*)$/

/** One [[...]] written in a note. */
export function parseWikiLink(inside: string, label?: string): WikiLink {
  const [target, ...rest] = inside.split('#')
  return { target: target.trim(), hash: rest.join('#').trim(), label: (label ?? inside).trim() }
}

/** The lines of a note outside fenced code blocks (``` or ~~~), with their numbers. */
function proseLines(text: string): [number, string][] {
  const out: [number, string][] = []
  let fence: string | null = null
  text.split(/\r?\n/).forEach((line, i) => {
    const m = /^\s*(`{3,}|~{3,})/.exec(line)
    if (m) {
      if (!fence) fence = m[1][0].repeat(m[1].length)
      else if (m[1][0] === fence[0] && m[1].length >= fence.length) fence = null
      return
    }
    if (!fence) out.push([i, line])
  })
  return out
}

export function scanMarkdown(text: string): MdScan {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, (fm) => '\n'.repeat(fm.split('\n').length - 1))
  const links: string[] = []
  const todos: MdTodo[] = []
  for (const [i, line] of proseLines(body)) {
    const plain = line.replace(/`[^`]*`/g, '')
    for (const m of plain.matchAll(WIKI)) {
      const target = parseWikiLink(m[1]).target
      if (target && !links.includes(target)) links.push(target)
    }
    const todo = TODO_LINE.exec(line)
    if (todo && todo[4].trim()) todos.push({ line: i, text: todo[4].trim(), done: todo[2] !== ' ' })
  }
  return { links, todos }
}

/** The same line with its checkbox ticked or cleared; null when it is no longer a task line. */
export function setTodoDone(line: string, done: boolean): string | null {
  const m = TODO_LINE.exec(line)
  return m ? `${m[1]}[${done ? 'x' : ' '}]${m[3]}${m[4]}` : null
}

/** Name of a link target or a document, for matching: no accents, no case, no extension. */
export function wikiKey(s: string): string {
  return foldAccents(s.trim().replace(/\\/g, '/').replace(/\.(md|markdown|html?)$/i, ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

export interface WikiDoc {
  path: string
  title: string
  name: string
  rel: string
  root: string
}

/**
 * The document a [[target]] means: a path ("thư mục/Bài"), else the file name, else the title.
 * Among several, one in the same workspace folder as the note wins, then the first.
 */
export function resolveWiki<T extends WikiDoc>(target: string, docs: T[], from?: { root: string }): T | null {
  const key = wikiKey(target)
  if (!key) return null
  const fileName = (d: T): string => wikiKey(d.name)
  const tries: ((d: T) => boolean)[] = key.includes('/')
    ? [(d) => wikiKey(d.rel) === key || wikiKey(d.rel).endsWith('/' + key)]
    : [(d) => fileName(d) === key, (d) => wikiKey(d.title) === key]
  for (const match of tries) {
    const found = docs.filter(match)
    if (found.length) return found.find((d) => d.root === from?.root) ?? found[0]
  }
  return null
}
