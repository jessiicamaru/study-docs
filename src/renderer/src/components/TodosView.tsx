// "Việc cần làm": every "- [ ] …" line of every Markdown note on one page, by document. Ticking
// a box here writes [x] into that note (only if the line still says the same thing; the text
// before is kept in "Phiên bản trước…"). The name of a document opens it.

import { useEffect, useMemo, useState } from 'react'
import type { DocEntry } from '../../../shared/types'
import type { MdScan, MdTodo } from '../../../shared/md-scan'
import { t } from '../../../shared/i18n'
import { kindLabel, loadLocal, saveLocal } from '../lib/docs'
import { todoList } from '../lib/todos'
import { NoteText } from './Annotations'

interface Props {
  docs: DocEntry[]
  onOpen: (path: string) => void
  onError: (err: unknown) => void
}

export default function TodosView({ docs, onOpen, onError }: Props) {
  const [scans, setScans] = useState<Record<string, MdScan> | null>(null)
  const [showDone, setShowDoneState] = useState(() => loadLocal<boolean>('todos:show-done', false))
  const [query, setQuery] = useState('')
  // Ticked here but not yet seen in the new scan: shown ticked meanwhile.
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    window.api
      .scanNotes()
      .then((s) => {
        if (!alive) return
        setScans(s)
        setPending({})
      })
      .catch(onError)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, tick])
  const setShowDone = (v: boolean): void => {
    setShowDoneState(v)
    saveLocal('todos:show-done', v)
  }
  const list = useMemo(() => (scans ? todoList(docs, scans, showDone, query) : null), [docs, scans, showDone, query])

  const toggle = async (doc: DocEntry, todo: MdTodo): Promise<void> => {
    const key = `${doc.path}:${todo.line}`
    setPending((p) => ({ ...p, [key]: !todo.done }))
    try {
      await window.api.setTodo(doc.path, todo.line, todo.text, !todo.done)
    } catch (err) {
      onError(err)
    }
    setTick((n) => n + 1)
  }

  return (
    <div className="all-notes todos">
      <div className="all-notes-head">
        <h2>{t('Việc cần làm')}</h2>
        {list && <span className="all-notes-count">{t('{0} việc chưa xong, trong {1} bài', { 0: list.open, 1: list.groups.length })}</span>}
      </div>
      {!list ? (
        <div className="empty">{t('Đang tải…')}</div>
      ) : list.total === 0 ? (
        <div className="empty">{t('Chưa có việc nào. Trong một ghi chú Markdown, viết "- [ ] việc cần làm" (hoặc gõ / rồi chọn "Việc cần làm"); mọi việc như vậy sẽ hiện ở đây.')}</div>
      ) : (
        <>
          <div className="all-notes-filters">
            <div className="note-search all-notes-search">
              <input
                type="search"
                value={query}
                placeholder={t('Tìm việc hoặc tên bài…')}
                aria-label={t('Tìm việc')}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
              />
            </div>
            <label className="all-notes-check">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
              {t('Hiện cả việc đã xong')}
            </label>
          </div>
          {!list.groups.length && <div className="empty">{list.open === 0 && !query ? t('Xong hết rồi!') : t('Không có việc nào khớp.')}</div>}
          <div className="all-notes-list">
            {list.groups.map(({ doc, todos, open }) => (
              <section key={doc.path} className="all-notes-group">
                <h3 className="all-notes-doc">
                  <span className={`kind kind-${doc.kind}`}>{kindLabel(doc.kind, doc.path)}</span>
                  <button className="all-notes-doc-name link-like" onClick={() => onOpen(doc.path)} title={doc.rel}>
                    {doc.title}
                  </button>
                  <span className="all-notes-doc-count">{open}</span>
                </h3>
                {todos.map((todo) => {
                  const done = pending[`${doc.path}:${todo.line}`] ?? todo.done
                  return (
                    <label key={todo.line} className={`todo-item ${done ? 'done' : ''}`}>
                      <input type="checkbox" checked={done} onChange={() => void toggle(doc, todo)} />
                      <NoteText text={todo.text} className="todo-text" />
                    </label>
                  )
                })}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
