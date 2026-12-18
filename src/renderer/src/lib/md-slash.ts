// The "/" menu of the Markdown editor: type "/" at the start of a line (then a few letters to
// narrow it down, accents optional) and pick a heading, list, table, formula, diagram, picture…
// It only inserts ordinary Markdown text.

import { autocompletion, snippet, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { t } from '../../../shared/i18n'
import { normalize } from './docs'
import type { WikiDoc } from '../../../shared/md-scan'

interface Item {
  label: string
  detail: string
  /** A CodeMirror snippet: \${} marks where the cursor goes. */
  insert?: string
  run?: (view: EditorView) => void
}

function items(onImage: () => void): Item[] {
  return [
    { label: t('Tiêu đề lớn'), detail: '#', insert: '# ${}' },
    { label: t('Tiêu đề mục'), detail: '##', insert: '## ${}' },
    { label: t('Tiêu đề nhỏ'), detail: '###', insert: '### ${}' },
    { label: t('Danh sách'), detail: '-', insert: '- ${}' },
    { label: t('Danh sách đánh số'), detail: '1.', insert: '1. ${}' },
    { label: t('Việc cần làm'), detail: '- [ ]', insert: '- [ ] ${}' },
    { label: t('Trích dẫn'), detail: '>', insert: '> ${}' },
    { label: t('Bảng'), detail: '| |', insert: `| \${${t('Cột 1')}} | ${t('Cột 2')} |\n| --- | --- |\n|  |  |\n` },
    { label: t('Đoạn code'), detail: '```', insert: '```${lang}\n${}\n```\n' },
    { label: t('Công thức'), detail: '$$', insert: '$$\n${x^2 + y^2 = z^2}\n$$\n' },
    { label: t('Sơ đồ Mermaid'), detail: 'mermaid', insert: '```mermaid\nflowchart LR\n  ${A} --> B\n```\n' },
    { label: t('Đường kẻ ngang'), detail: '---', insert: '---\n${}' },
    { label: t('Ảnh'), detail: '![]()', run: () => onImage() }
  ]
}

/** Documents suggested after "[[": by name, accents optional, at most this many. */
const MAX_WIKI = 30

/**
 * "[[" then a few letters: the documents whose title or file name contain them. Picking one
 * writes "[[Its title]]" (its file name when another document has the same title).
 */
function wikiSource(docs: () => WikiDoc[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos)
    const before = context.state.sliceDoc(line.from, context.pos)
    const m = /\[\[([^[\]|#\n]{0,60})$/.exec(before)
    if (!m) return null
    const from = context.pos - m[1].length
    const closed = context.state.sliceDoc(context.pos, context.pos + 2) === ']]'
    const query = normalize(m[1].trim())
    const all = docs()
    const titles = new Map<string, number>()
    for (const d of all) titles.set(normalize(d.title), (titles.get(normalize(d.title)) ?? 0) + 1)
    const options: Completion[] = all
      .filter((d) => !query || normalize(d.title).includes(query) || normalize(d.name).includes(query))
      .sort((a, b) => Number(normalize(b.title).startsWith(query)) - Number(normalize(a.title).startsWith(query)) || a.title.localeCompare(b.title))
      .slice(0, MAX_WIKI)
      .map((d) => {
        const text = (titles.get(normalize(d.title)) ?? 0) > 1 ? d.name.replace(/\.(md|markdown|html?)$/i, '') : d.title
        return {
          label: d.title,
          detail: d.rel,
          apply: (view: EditorView, _c: Completion, applyFrom: number, applyTo: number) => {
            const insert = closed ? text : `${text}]]`
            view.dispatch({ changes: { from: applyFrom, to: applyTo, insert }, selection: { anchor: applyFrom + insert.length + (closed ? 2 : 0) } })
          }
        }
      })
    if (!options.length) return null
    return { from, options, filter: false }
  }
}

/** "/" menu; `onImage` opens the picture picker. With `docs`, "[[" suggests documents too. */
export function slashMenu(onImage: () => void, docs?: () => WikiDoc[]): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos)
    const before = context.state.sliceDoc(line.from, context.pos)
    // "/" at the start of a line (after spaces), followed by letters only.
    const m = /^(\s*)\/([\p{L}\p{N} ]{0,20})$/u.exec(before)
    if (!m) return null
    const from = line.from + m[1].length
    const query = normalize(m[2].trim())
    const options: Completion[] = items(onImage)
      .filter((it) => !query || normalize(it.label).includes(query))
      .map((it, i) => ({
        label: it.label,
        detail: it.detail,
        boost: -i,
        apply: (view, completion, applyFrom, applyTo) => {
          if (it.run) {
            view.dispatch({ changes: { from: applyFrom, to: applyTo, insert: '' } })
            it.run(view)
          } else snippet(it.insert!)(view, completion, applyFrom, applyTo)
        }
      }))
    if (!options.length) return null
    // Our own filtering (accents optional): CodeMirror must not filter again.
    return { from, options, filter: false }
  }
  return autocompletion({ override: docs ? [source, wikiSource(docs)] : [source], icons: false, activateOnTyping: true, closeOnBlur: true })
}
