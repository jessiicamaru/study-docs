// "Xuất…": the highlights and notes shown (after the filters) written to a Markdown file, or to
// a CSV file of Anki cards. Used on the "All notes" page and in a document's notes panel.

import { useEffect, useRef, useState } from 'react'
import { t } from '../../../shared/i18n'
import type { NoteItem } from '../lib/all-notes'
import { exportFileName, notesToAnkiCsv, notesToMarkdown } from '../lib/notes-export'

interface Props {
  items: NoteItem[]
  /** Heading of the Markdown file and the suggested file name. */
  title: string
  tagsOf: (path: string) => string[]
  onError: (err: unknown) => void
  onInfo: (text: string) => void
}

export default function ExportNotesButton({ items, title, tagsOf, onError, onInfo }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const withNote = items.filter((i) => i.a.note.trim()).length
  const save = async (kind: 'md' | 'csv'): Promise<void> => {
    setOpen(false)
    try {
      if (kind === 'md') {
        const file = await window.api.saveTextFile({ title: t('Xuất ghi chú ra Markdown'), name: exportFileName(title), ext: 'md', content: notesToMarkdown(items, title) })
        if (file) onInfo(t('Đã xuất {0} ghi chú vào {1}', { 0: items.length, 1: file }))
      } else {
        const { csv, cards, skipped } = notesToAnkiCsv(items, tagsOf)
        const file = await window.api.saveTextFile({ title: t('Xuất thẻ Anki'), name: exportFileName(`${title} - Anki`), ext: 'csv', content: csv })
        if (!file) return
        onInfo(
          skipped
            ? t('Đã xuất {0} thẻ vào {1}. {2} highlight chưa có ghi chú nên không thành thẻ.', { 0: cards, 1: file, 2: skipped })
            : t('Đã xuất {0} thẻ vào {1}', { 0: cards, 1: file })
        )
      }
    } catch (err) {
      onError(err)
    }
  }

  return (
    <div className="more export-notes" ref={ref}>
      <button className="btn small" disabled={!items.length} aria-expanded={open} onClick={() => setOpen(!open)} title={t('Xuất các ghi chú đang hiện ra file')}>
        {t('Xuất…')}
      </button>
      {open && (
        <div className="popover menu">
          <button onClick={() => void save('md')}>{t('Markdown (.md) · {0} highlight', { 0: items.length })}</button>
          <button disabled={!withNote} onClick={() => void save('csv')} title={t('Mặt trước là ghi chú, mặt sau là đoạn highlight. Highlight chưa có ghi chú được bỏ qua.')}>
            {t('Thẻ Anki (.csv) · {0} thẻ', { 0: withNote })}
          </button>
        </div>
      )}
    </div>
  )
}
