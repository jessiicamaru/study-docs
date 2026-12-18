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

/**
 * A fill-in-the-blank card written in a note: {{c1::TCP}} (or {{c1::TCP::gợi ý}}). Every cN of a
 * line is one card: those parts are hidden, the other cloze parts of the line are shown.
 */
export interface MdCloze {
  /** Stays the same while the hidden words stay the same ("c1:TCP"). */
  key: string
  n: number
  line: number
  /** The whole line, as written. */
  text: string
  answers: string[]
}

export interface MdScan {
  /** Targets of the wiki links, as written (without the "|label" and "#part"). */
  links: string[]
  todos: MdTodo[]
  clozes: MdCloze[]
}

/** {{c1::answer}} or {{c1::answer::hint}}. */
export const CLOZE = /\{\{c(\d{1,2})::(.+?)(?:::(.*?))?\}\}/g

/** The cloze cards of one line. */
export function lineClozes(line: string, lineNo: number): MdCloze[] {
  const byN = new Map<number, string[]>()
  for (const m of line.matchAll(CLOZE)) {
    const n = Number(m[1])
    const answer = m[2].trim()
    if (!answer) continue
    byN.set(n, [...(byN.get(n) ?? []), answer])
  }
  return [...byN].map(([n, answers]) => ({ key: `c${n}:${answers.join('|').slice(0, 120)}`, n, line: lineNo, text: line, answers }))
}

/** Leading list marker, checkbox, heading or quote sign of a line (not part of a card). */
const LEAD = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s*)/

/**
 * A cloze line as Markdown, with card `n` hidden ("[…]" or "[hint]") or shown (in bold); the other
 * cloze parts are plain text.
 */
export function clozeSide(line: string, n: number, side: 'question' | 'answer'): string {
  return line.replace(LEAD, '').replace(CLOZE, (_all, num: string, answer: string, hint?: string) => {
    if (Number(num) !== n) return answer
    if (side === 'answer') return `**${answer}**`
    return `**[${hint?.trim() || '…'}]**`
  })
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
  const clozes: MdCloze[] = []
  for (const [i, line] of proseLines(body)) {
    const plain = line.replace(/`[^`]*`/g, '')
    for (const m of plain.matchAll(WIKI)) {
      const target = parseWikiLink(m[1]).target
      if (target && !links.includes(target)) links.push(target)
    }
    const todo = TODO_LINE.exec(line)
    if (todo && todo[4].trim()) todos.push({ line: i, text: todo[4].trim(), done: todo[2] !== ' ' })
    if (plain.includes('{{c')) for (const c of lineClozes(plain, i)) if (!clozes.some((x) => x.key === c.key)) clozes.push(c)
  }
  return { links, todos, clozes }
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
