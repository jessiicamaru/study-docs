// "Phiên bản trước…": the earlier versions of a note kept before saves replaced them
// (main/note-history.ts). Pick one to read it; "Khôi phục" puts it back, and the text it
// replaces is kept as a version too, so a restore can itself be undone.

import { useEffect, useRef, useState } from 'react'
import type { DocEntry, NoteVersion } from '../../../shared/types'
import { t, getLanguage } from '../../../shared/i18n'
import { timeAgo } from '../lib/ui'
import { errorMessage } from '../lib/docs'
import { confirmDialog } from '../lib/ask'

interface Props {
  doc: DocEntry
  onClose: () => void
  /** A version was put back (the document is reloaded from the file). */
  onRestored: () => void
}

function stamp(ts: number): string {
  return new Date(ts).toLocaleString(getLanguage() === 'en' ? 'en-GB' : 'vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function VersionsDialog({ doc, onClose, onRestored }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [versions, setVersions] = useState<NoteVersion[] | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    ref.current?.showModal()
    Promise.all([window.api.noteVersions(doc.path), window.api.readDoc(doc.path)])
      .then(([list, now]) => {
        setVersions(list)
        setCurrent(now)
        if (list[0]) setPicked(list[0].id)
      })
      .catch((err) => setError(errorMessage(err)))
  }, [doc.path])

  useEffect(() => {
    if (picked === null) return
    setText(null)
    window.api
      .readNoteVersion(doc.path, picked)
      .then(setText)
      .catch((err) => setError(errorMessage(err)))
  }, [doc.path, picked])

  const restore = async (): Promise<void> => {
    if (picked === null || busy) return
    const yes = await confirmDialog({
      message: t('Thay nội dung bài bằng bản lúc {0}? Nội dung hiện tại được giữ lại thành một phiên bản, nên vẫn lấy lại được.', { 0: stamp(picked) }),
      ok: t('Khôi phục'),
      cancel: t('Huỷ')
    })
    if (!yes) return
    setBusy(true)
    try {
      await window.api.restoreNoteVersion(doc.path, picked, -1)
      onRestored()
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  // How long it is next to the current text (sizes are in bytes, so as a share).
  const currentBytes = current === null ? null : new TextEncoder().encode(current).length
  const delta = (v: NoteVersion): string => {
    if (currentBytes === null) return ''
    if (!currentBytes) return t('bài hiện đang trống')
    const pct = Math.round(((v.size - currentBytes) / currentBytes) * 100)
    return pct === 0 ? t('dài như bây giờ') : pct > 0 ? t('dài hơn bây giờ {0}%', { 0: pct }) : t('ngắn hơn bây giờ {0}%', { 0: -pct })
  }

  return (
    <dialog
      ref={ref}
      className="settings versions-dialog"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => e.nativeEvent.stopPropagation()}
    >
      <header>
        <h2>{t('Phiên bản trước của "{0}"', { 0: doc.name })}</h2>
        <button className="icon-btn" aria-label={t('Đóng')} onClick={onClose}>
          ×
        </button>
      </header>
      {error && <p className="dialog-msg">{error}</p>}
      <div className="versions-main">
        {versions === null ? (
          <div className="empty">{t('Đang tải…')}</div>
        ) : versions.length === 0 ? (
          <div className="empty versions-empty">
            {t('Chưa có phiên bản nào. Khi bạn sửa bài trong app, bản trước đó được giữ lại (tối đa mỗi 10 phút một bản, và luôn giữ khi một lần lưu xoá nhiều chữ).')}
          </div>
        ) : (
          <>
            <ul className="versions-list" role="listbox" aria-label={t('Các phiên bản')}>
              {versions.map((v) => (
                <li key={v.id}>
                  <button className={v.id === picked ? 'active' : ''} role="option" aria-selected={v.id === picked} onClick={() => setPicked(v.id)}>
                    <span className="version-when">{timeAgo(v.id)}</span>
                    <span className="version-meta">
                      {stamp(v.id)} · {delta(v)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <pre className="versions-preview">{text ?? t('Đang tải…')}</pre>
          </>
        )}
      </div>
      <footer>
        <span className="hint">{t('Giữ 30 bản gần nhất của mỗi bài, trong thư mục dữ liệu của app.')}</span>
        <div className="footer-buttons">
          <button className="btn" onClick={onClose}>
            {t('Đóng')}
          </button>
          <button className="btn primary" disabled={picked === null || busy || text === null} onClick={() => void restore()}>
            {t('Khôi phục bản này')}
          </button>
        </div>
      </footer>
    </dialog>
  )
}
