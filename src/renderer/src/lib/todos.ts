// The "Việc cần làm" page: the task lines (- [ ] …) of every Markdown note, by document.
// Kept apart from the page so it can be tested.

import type { DocEntry } from '../../../shared/types'
import type { MdScan, MdTodo } from '../../../shared/md-scan'
import { foldAccents } from '../../../shared/text'

export interface TodoGroup {
  doc: DocEntry
  todos: MdTodo[]
  /** Tasks not done in this document (before the filters). */
  open: number
}

export interface TodoList {
  groups: TodoGroup[]
  /** Tasks not done / all, in every document. */
  open: number
  total: number
}

/**
 * Documents with tasks: the most open tasks first. `showDone` keeps ticked ones too; `query`
 * matches the task text or the document name (accents optional).
 */
export function todoList(docs: DocEntry[], scans: Record<string, MdScan>, showDone: boolean, query = ''): TodoList {
  const words = foldAccents(query.trim()).split(/\s+/).filter(Boolean)
  let open = 0
  let total = 0
  const groups: TodoGroup[] = []
  for (const doc of docs) {
    const all = scans[doc.path]?.todos ?? []
    if (!all.length) continue
    const docOpen = all.filter((x) => !x.done).length
    open += docOpen
    total += all.length
    const inName = words.length > 0 && words.every((w) => foldAccents(`${doc.title} ${doc.name}`).includes(w))
    const todos = all.filter((x) => (showDone || !x.done) && (!words.length || inName || words.every((w) => foldAccents(x.text).includes(w))))
    if (todos.length) groups.push({ doc, todos, open: docOpen })
  }
  groups.sort((a, b) => b.open - a.open || a.doc.title.localeCompare(b.doc.title))
  return { groups, open, total }
}
