// Lists and pasting in a Markdown note:
//  - Tab / Shift+Tab move a list item (with its sub-items) one level in or out, to the column
//    Markdown needs: under "1. text" a sub-item starts 3 spaces in, under "- text" 2 spaces. Plain
//    spaces from the Tab key (2) are not enough under a numbered item and the sub-list breaks out.
//    Numbers are fixed up afterwards (a new sub-list starts at 1, the list it left closes the gap).
//  - Pasting HTML (from a web page, Claude, Word, Google Docs, Excel) inserts Markdown, so nested
//    lists, tables, headings, bold and links come out right (see html-to-md.ts). Ctrl+Shift+V
//    pastes the plain text; pasting inside a code block is always plain.

import { EditorView, keymap } from '@codemirror/view'
import { ChangeSet, EditorState, Prec, type ChangeSpec, type Extension, type StateCommand } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { htmlToMarkdown, tsvToMarkdown, worthConverting } from './html-to-md'

const ITEM = /^(\s*)([-*+]|(\d+)[.)])( +|\t|$)/

interface Item {
  indent: number
  content: number // column where the item's text starts
  num?: number // for "3." items
  numFrom: number // offset of the number in the line
  numTo: number
}

function itemOf(text: string): Item | null {
  const m = ITEM.exec(text)
  if (!m) return null
  const indent = m[1].length
  return {
    indent,
    content: indent + m[2].length + Math.max(1, m[4].length),
    num: m[3] !== undefined ? Number(m[3]) : undefined,
    numFrom: indent,
    numTo: indent + (m[3]?.length ?? 0)
  }
}

const leading = (text: string): number => /^\s*/.exec(text)![0].length
const blank = (text: string): boolean => !text.trim()

/** Tab (dir 1) / Shift+Tab (dir -1) on a list item. Not on a list item: does nothing (false). */
export function listIndent(dir: 1 | -1): StateCommand {
  return ({ state, dispatch }) => {
    const doc = state.doc
    const sel = state.selection.main
    const first = doc.lineAt(sel.from)
    const item = itemOf(first.text)
    if (!item) return false

    // Where the item goes: in, under the item above it (its text column); out, to its parent's column.
    let target: number | null = null
    for (let n = first.number - 1; n >= 1; n--) {
      const text = doc.line(n).text
      if (blank(text)) continue
      const above = itemOf(text)
      if (dir > 0) {
        if (above && above.indent === item.indent) target = above.content
        if (above ? above.indent <= item.indent : leading(text) < item.indent) break
      } else {
        if (above && above.indent < item.indent) {
          target = above.indent
          break
        }
        if (!above && leading(text) < item.indent) break
      }
    }
    if (dir < 0 && target === null) target = item.indent > 0 ? 0 : null
    // The first item of a list can't go further in, and a top-level item can't go out:
    // the key is used anyway, so it doesn't insert spaces that would break the list.
    if (target === null || target === item.indent) return true
    const delta = target - item.indent

    // The selected lines, and the sub-items/continuation lines of the last one.
    let last = doc.lineAt(sel.to).number
    for (let n = last + 1; n <= doc.lines; n++) {
      const text = doc.line(n).text
      if (blank(text)) continue
      if (leading(text) <= item.indent) break
      last = n
    }

    const changes: ChangeSpec[] = []
    for (let n = first.number; n <= last; n++) {
      const line = doc.line(n)
      if (blank(line.text)) continue
      if (delta > 0) changes.push({ from: line.from, insert: ' '.repeat(delta) })
      else changes.push({ from: line.from, to: line.from + Math.min(-delta, leading(line.text)) })
    }
    const moved = ChangeSet.of(changes, doc.length)
    const after = moved.apply(doc)
    const next = EditorState.create({ doc: after })
    const lines = [first.number - 1, first.number, last + 1].filter((n) => n >= 1 && n <= after.lines)
    const fixes = renumber(next, lines)
    if (dispatch) {
      const all = moved.compose(ChangeSet.of(fixes, after.length))
      dispatch(state.update({ changes: all, scrollIntoView: true, userEvent: dir > 0 ? 'indent.more' : 'indent.less' }))
    }
    return true
  }
}

/**
 * Renumbers the numbered lists these lines are in: a sub-list counts from 1, a top-level list
 * from its first number.
 */
export function renumber(state: EditorState, lineNumbers: number[]): ChangeSpec[] {
  const doc = state.doc
  const out = new Map<number, ChangeSpec>()
  for (const ln of lineNumbers) {
    const line = doc.line(ln)
    const item = itemOf(line.text)
    if (!item || item.num === undefined) continue
    const sibling = (n: number): Item | null | 'skip' => {
      const text = doc.line(n).text
      if (blank(text) || leading(text) > item.indent) return 'skip'
      const it = itemOf(text)
      return it && it.indent === item.indent && it.num !== undefined ? it : null
    }
    let start = ln
    for (let n = ln - 1; n >= 1; n--) {
      const s = sibling(n)
      if (s === null) break
      if (s !== 'skip') start = n
    }
    // A list under another item (something less indented right above it) is a sub-list.
    let nested = false
    for (let n = start - 1; n >= 1; n--) {
      const text = doc.line(n).text
      if (blank(text)) continue
      nested = item.indent > 0 && leading(text) < item.indent && itemOf(text) !== null
      break
    }
    let count = nested ? 1 : itemOf(doc.line(start).text)!.num!
    for (let n = start; n <= doc.lines; n++) {
      const s = sibling(n)
      if (s === null) break
      if (s === 'skip') continue
      const l = doc.line(n)
      if (s.num !== count) out.set(l.from + s.numFrom, { from: l.from + s.numFrom, to: l.from + s.numTo, insert: String(count) })
      count++
    }
  }
  return [...out.values()]
}

/** Keys for lists: Tab / Shift+Tab move an item in / out. */
export const listKeymap: Extension = Prec.high(
  keymap.of([
    { key: 'Tab', run: listIndent(1) },
    { key: 'Shift-Tab', run: listIndent(-1) }
  ])
)

function inCode(state: EditorState, pos: number): boolean {
  for (let node: ReturnType<typeof syntaxTree>['topNode'] | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (/^(FencedCode|CodeBlock|InlineCode|CodeText)$/.test(node.name)) return true
  }
  return false
}

/**
 * What a paste becomes in a Markdown note, or null to paste the plain text as usual.
 * `before` is the text on the line before the cursor. `replaceBefore`: the text replaces that
 * too (an empty "- " the pasted list takes the place of).
 */
export function pastedMarkdown(html: string, text: string, before: string): { text: string; replaceBefore: boolean } | null {
  let md: string | null = null
  if (worthConverting(html)) md = htmlToMarkdown(html)
  if (!md) md = tsvToMarkdown(text)
  if (!md) return null
  const isBlock = /^(\||#|`{3}|[-*+] |\d+\. |>)/.test(md)
  const item = itemOf(before)
  if (item && blank(before.slice(item.content)) && isBlock) {
    // On an empty "- " / "1. ": the pasted blocks go there, as far in as that item.
    const pad = ' '.repeat(item.indent)
    return { text: pad + md.replace(/\n(?=.)/g, '\n' + pad), replaceBefore: true }
  }
  if (blank(before)) {
    // Pasted in an indented spot (under a list item): every line goes in as far.
    return { text: md.replace(/\n(?=.)/g, '\n' + before), replaceBefore: false }
  }
  // A table, list or heading can't start in the middle of a line.
  return { text: isBlock ? '\n\n' + md : md, replaceBefore: false }
}

/** Pasting HTML / cells as Markdown (see the top of this file). */
export const markdownPaste: Extension = EditorView.domEventHandlers({
  paste(e, view) {
    const data = e.clipboardData
    if (!data) return false
    const { from, to } = view.state.selection.main
    if (inCode(view.state, from)) return false
    const line = view.state.doc.lineAt(from)
    const got = pastedMarkdown(data.getData('text/html'), data.getData('text/plain'), line.text.slice(0, from - line.from))
    if (got === null) return false
    e.preventDefault()
    const start = got.replaceBefore ? line.from : from
    view.dispatch({
      changes: { from: start, to, insert: got.text },
      selection: { anchor: start + got.text.length },
      scrollIntoView: true,
      userEvent: 'input.paste'
    })
    return true
  }
})
