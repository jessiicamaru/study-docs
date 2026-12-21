// Highlight UI shared by every document type:
//  - HighlightToolbar: appears above selected text (colours + "Ghi chú" + "Dịch")
//  - TranslatePopover: the translation of the selected text (Google Translate), to copy or keep as a note
//  - NotePopover: edit a highlight's note / colour, or delete it
//  - NotesPanel: list of a document's highlights in the side panel

import { useEffect, useRef, useState } from 'react'
import type { Annotation, Bookmark, HighlightColor, Pronunciation, TranslateResult } from '../../../shared/types'
import type { ScreenRect } from './reader'
import { renderNote } from '../lib/note-md'
import { t } from '../../../shared/i18n'
import { confirmDialog } from '../lib/ask'
import { foldAccents } from '../../../shared/text'
import { loadLocal, saveLocal } from '../lib/docs'

/** A note shown as Markdown. */
export function NoteText({ text, className }: { text: string; className: string }) {
  return <div className={`${className} note-md`} dangerouslySetInnerHTML={{ __html: renderNote(text) }} />
}

export const HIGHLIGHT_COLORS: { id: HighlightColor; label: string; css: string }[] = [
  { id: 'yellow', label: 'Vàng', css: '#facc15' },
  { id: 'green', label: 'Xanh lá', css: '#4ade80' },
  { id: 'blue', label: 'Xanh dương', css: '#60a5fa' },
  { id: 'pink', label: 'Hồng', css: '#f472b6' }
]
export const colorCss = (c: HighlightColor): string => HIGHLIGHT_COLORS.find((x) => x.id === c)?.css ?? '#facc15'

/** Keeps a floating box inside the window, above (or below) `rect`. */
function placeNear(rect: ScreenRect, width: number, height: number): { left: number; top: number } {
  const left = Math.min(Math.max(8, (rect.left + rect.right) / 2 - width / 2), window.innerWidth - width - 8)
  const above = rect.top - height - 8
  const top = above > 8 ? above : rect.bottom + 8
  // Never outside the window, even if the text is partly scrolled out of view.
  return { left, top: Math.min(Math.max(8, top), window.innerHeight - height - 8) }
}

export function HighlightToolbar({
  rect,
  onPick,
  onNote,
  onTranslate,
  onSpeak
}: {
  rect: ScreenRect
  onPick: (color: HighlightColor) => void
  onNote: () => void
  onTranslate?: () => void
  /** Read the selection out loud and show its IPA. */
  onSpeak?: () => void
}) {
  const pos = placeNear(rect, 230 + (onTranslate ? 60 : 0) + (onSpeak ? 62 : 0), 40)
  return (
    <div className="hl-toolbar" style={pos} role="toolbar" aria-label="Highlight" onMouseDown={(e) => e.preventDefault()}>
      {HIGHLIGHT_COLORS.map((c) => (
        <button key={c.id} className="hl-swatch" style={{ background: c.css }} title={t('Highlight {0}', { 0: t(c.label).toLowerCase() })} onClick={() => onPick(c.id)} />
      ))}
      <span className="hl-sep" />
      <button className="hl-note-btn" onClick={onNote}>{t('✎ Ghi chú')}</button>
      {onTranslate && (
        <button className="hl-note-btn hl-translate-btn" onClick={onTranslate} title={t('Dịch đoạn này (Google Dịch)')}>
          {t('文A Dịch')}
        </button>
      )}
      {onSpeak && (
        <button className="hl-note-btn hl-speak-btn" onClick={onSpeak} title={t('Đọc to và xem phiên âm (tiếng Anh)')}>
          {t('🔊 Đọc')}
        </button>
      )}
    </div>
  )
}

/** Closes a floating box on a click outside it, or Esc. */
function useDismiss(ref: React.RefObject<HTMLDivElement | null>, onClose: () => void): void {
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [ref, onClose])
}

/** The IPA of English words, with the words not in the dictionary named. */
function IpaLine({ pron }: { pron: Pronunciation }) {
  if (!pron.ipa) return <div className="ipa-none">{t('Không có phiên âm (không phải từ tiếng Anh, hoặc là tên riêng).')}</div>
  return (
    <div className="ipa-line">
      <span className="ipa" title={t('Phiên âm IPA (Anh – Mỹ)')}>/{pron.ipa}/</span>
      {pron.unknown.length > 0 && <span className="ipa-unknown">{t('Không có trong từ điển: {0}', { 0: pron.unknown.join(', ') })}</span>}
      {pron.cut && <span className="ipa-unknown">{t('Chỉ phiên âm vài từ đầu.')}</span>}
    </div>
  )
}

/** Reading the selection: its IPA, and buttons to hear it again (also slowly) or translate it. */
export function PronouncePopover({
  rect,
  quote,
  pron,
  onSpeak,
  onTranslate,
  onClose
}: {
  rect: ScreenRect
  quote: string
  pron: Pronunciation | null
  onSpeak: (slow: boolean) => void
  onTranslate: () => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const pos = placeNear(rect, 340, 150)
  useDismiss(ref, onClose)
  return (
    <div className="pronounce-popover" style={pos} ref={ref} role="dialog" aria-label={t('Phát âm')}>
      <div className="translate-quote" title={quote}>{quote}</div>
      {pron ? <IpaLine pron={pron} /> : <div className="ipa-line"><span className="translate-dots"><i /><i /><i /></span></div>}
      <div className="translate-actions">
        <button className="btn small" onClick={() => onSpeak(false)}>
          {t('🔊 Đọc lại')}
        </button>
        <button className="btn small" onClick={() => onSpeak(true)} title={t('Đọc chậm')}>
          {t('🐢 Chậm')}
        </button>
        <span className="spacer" />
        <button className="btn small" onClick={onTranslate}>
          {t('文A Dịch')}
        </button>
      </div>
    </div>
  )
}

const LANG_NAMES: Record<string, string> = { vi: 'Tiếng Việt', en: 'Tiếng Anh', fr: 'Tiếng Pháp', de: 'Tiếng Đức', ja: 'Tiếng Nhật', ko: 'Tiếng Hàn', 'zh-CN': 'Tiếng Trung', zh: 'Tiếng Trung', es: 'Tiếng Tây Ban Nha', ru: 'Tiếng Nga' }
const langName = (code: string): string => (LANG_NAMES[code] ? t(LANG_NAMES[code]) : code.toUpperCase())

/**
 * The translation of selected text. Copy it, translate the other way, or keep it: the text is
 * highlighted and the translation becomes the highlight's note.
 */
export function TranslatePopover({
  rect,
  quote,
  loading,
  result,
  error,
  onOtherWay,
  onRetry,
  onKeep,
  onClose,
  pron,
  onSpeak
}: {
  rect: ScreenRect
  quote: string
  loading: boolean
  result: TranslateResult | null
  error: string | null
  onOtherWay: () => void
  onRetry: () => void
  onKeep: () => void
  onClose: () => void
  /** IPA of the selection, when it is English. */
  pron?: Pronunciation | null
  onSpeak?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const pos = placeNear(rect, 380, 260)
  useDismiss(ref, onClose)
  const english = result?.from === 'en'
  return (
    <div className="translate-popover" style={pos} ref={ref} role="dialog" aria-label={t('Bản dịch')}>
      <div className="translate-head">
        <span className={error ? 'translate-failed' : ''}>{result ? `${langName(result.from)} → ${langName(result.to)}` : error ? t('Không dịch được') : t('Đang dịch…')}</span>
        <span className="translate-by">Google Dịch</span>
      </div>
      <div className="translate-quote-row">
        <div className="translate-quote" title={quote}>{quote}</div>
        {english && onSpeak && (
          <button className="icon-btn small speak-btn" onClick={onSpeak} title={t('Đọc to')} aria-label={t('Đọc to')}>
            🔊
          </button>
        )}
      </div>
      {english && pron?.ipa && <IpaLine pron={pron} />}
      <div className={`translate-text ${loading ? 'loading' : ''}`}>
        {loading ? <span className="translate-dots"><i /><i /><i /></span> : error ? <span className="translate-error">{error}</span> : result?.text}
      </div>
      {result?.cut && <div className="translate-note">{t('Đoạn chọn quá dài: chỉ phần đầu được dịch.')}</div>}
      <div className="translate-actions">
        <button
          className="btn small"
          disabled={!result}
          onClick={() => {
            if (!result) return
            void navigator.clipboard.writeText(result.text).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }}
        >
          {copied ? t('Đã chép ✓') : t('Chép')}
        </button>
        {error && !loading && (
          <button className="btn small" onClick={onRetry}>
            {t('Thử lại')}
          </button>
        )}
        <button className="btn small" disabled={loading || !result} onClick={onOtherWay} title={t('Dịch sang ngôn ngữ kia')}>
          {result?.to === 'en' ? t('→ Tiếng Việt') : t('→ Tiếng Anh')}
        </button>
        <span className="spacer" />
        <button className="btn primary small" disabled={!result} onClick={onKeep} title={t('Highlight đoạn này, bản dịch thành ghi chú của nó')}>
          {t('Highlight + ghi chú')}
        </button>
      </div>
    </div>
  )
}

/** The bookmarks of a book, in reading order: a click goes there, × removes it. */
export function BookmarkList({ bookmarks, onGoto, onRemove }: { bookmarks: Bookmark[]; onGoto: (b: Bookmark) => void; onRemove: (b: Bookmark) => void }) {
  return (
    <section className="bookmark-list" aria-label={t('Dấu trang')}>
      <div className="bookmark-head">
        <span>{t('Dấu trang')}</span>
        <span className="bookmark-hint">{t('Ctrl+D ở trang đang đọc')}</span>
      </div>
      {bookmarks.length === 0 ? (
        <div className="bookmark-empty">{t('Chưa có dấu trang. Bấm biểu tượng dấu trang ở thanh dưới sách (hoặc Ctrl+D) để đánh dấu trang đang đọc.')}</div>
      ) : (
        bookmarks.map((b) => (
          <div key={b.id} className="bookmark-item">
            <button className="bookmark-go" onClick={() => onGoto(b)} title={b.quote}>
              <span className="bookmark-where">
                <span>{b.chapter || t('Không rõ chương')}</span>
                {b.percent !== null && <b>{b.percent}%</b>}
              </span>
              {b.quote && <span className="bookmark-quote">{b.quote}</span>}
            </button>
            <button className="bookmark-remove" aria-label={t('Xoá dấu trang')} title={t('Xoá dấu trang')} onClick={() => onRemove(b)}>
              ×
            </button>
          </div>
        ))
      )}
    </section>
  )
}

export function NotePopover({
  annotation,
  rect,
  missing,
  onSave,
  onDelete,
  onClose
}: {
  annotation: Annotation
  rect: ScreenRect
  missing: boolean
  onSave: (patch: Pick<Annotation, 'note' | 'color'>) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [note, setNote] = useState(annotation.note)
  const [color, setColor] = useState(annotation.color)
  const ref = useRef<HTMLDivElement>(null)
  const pos = placeNear(rect, 340, 260)

  // Close on outside click or Escape; unsaved typing is kept by saving on close.
  const latest = useRef({ note, color })
  latest.current = { note, color }
  useEffect(() => {
    const finish = (): void => {
      const { note: n, color: c } = latest.current
      if (n !== annotation.note || c !== annotation.color) onSave({ note: n, color: c })
      onClose()
    }
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) finish()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') finish()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [annotation, onSave, onClose])

  return (
    <div ref={ref} className="note-popover" style={pos} role="dialog" aria-label={t('Ghi chú')}>
      <div className="note-quote" style={{ borderColor: colorCss(color) }}>
        {annotation.quote}
      </div>
      {missing && <div className="note-missing">{t('Đoạn này không còn trong bài (có thể đã bị sửa).')}</div>}
      <textarea
        autoFocus
        value={note}
        placeholder={t('Viết ghi chú… Hỗ trợ Markdown: **đậm**, - danh sách, `code`. (Ctrl+Enter để lưu)')}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            onSave({ note, color })
            onClose()
          }
        }}
      />
      <div className="note-actions">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c.id}
            className={`hl-swatch small ${color === c.id ? 'active' : ''}`}
            style={{ background: c.css }}
            title={t(c.label)}
            onClick={() => setColor(c.id)}
          />
        ))}
        <div className="spacer" />
        <button
          className="btn small danger"
          onClick={async () => {
            if (!annotation.note.trim() || (await confirmDialog({ message: t('Xoá highlight và ghi chú này?'), ok: t('Xoá'), cancel: t('Huỷ'), danger: true }))) onDelete()
          }}
        >{t('Xoá')}</button>
        <button
          className="btn primary small"
          onClick={() => {
            onSave({ note, color })
            onClose()
          }}
        >{t('Lưu')}</button>
      </div>
    </div>
  )
}

/** The note about the whole document, at the top of the notes panel (issue #21). */
function DocNoteCard({ text, onSave }: { text: string; onSave: (text: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(text)
  const [saving, setSaving] = useState(false)
  const save = async (): Promise<void> => {
    if (draft === text) return setEditing(false)
    setSaving(true)
    try {
      await onSave(draft)
      setEditing(false)
    } catch {
      // onSave already showed the error; keep the text so nothing is lost.
    } finally {
      setSaving(false)
    }
  }
  if (editing) {
    return (
      <div className="doc-note editing">
        <textarea
          autoFocus
          value={draft}
          placeholder={t('Ghi chú chung cho cả bài: tóm tắt, câu hỏi, việc cần ôn… Hỗ trợ Markdown.')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
            if (e.key === 'Escape') {
              setDraft(text)
              setEditing(false)
            }
          }}
        />
        <div className="note-actions">
          <span className="hint">{t('Ctrl+Enter để lưu')}</span>
          <div className="spacer" />
          <button
            className="btn small"
            onClick={() => {
              setDraft(text)
              setEditing(false)
            }}
          >{t('Huỷ')}</button>
          <button className="btn primary small" disabled={saving} onClick={() => void save()}>{t('Lưu')}</button>
        </div>
      </div>
    )
  }
  return (
    <div className="doc-note">
      <div className="doc-note-head">
        <span>{t('Ghi chú chung')}</span>
        <button
          className="note-card-edit"
          onClick={() => {
            setDraft(text)
            setEditing(true)
          }}
        >
          {text ? t('Sửa') : t('+ Viết')}
        </button>
      </div>
      {text && <NoteText text={text} className="doc-note-text" />}
    </div>
  )
}

/** Flips the order between newest first (DESC) and oldest first (ASC). */
export function SortDirButton({ dir, onFlip }: { dir: 'asc' | 'desc'; onFlip: () => void }) {
  return (
    <button
      className="btn small sort-dir"
      onClick={onFlip}
      title={dir === 'desc' ? t('Đang xếp mới nhất trước (DESC). Bấm để xếp cũ nhất trước.') : t('Đang xếp cũ nhất trước (ASC). Bấm để xếp mới nhất trước.')}
      aria-label={t('Đổi chiều sắp xếp')}
    >
      {dir === 'desc' ? t('↓ Mới → cũ') : t('↑ Cũ → mới')}
    </button>
  )
}

export function NotesPanel({
  annotations,
  missing,
  onGoto,
  onEdit,
  docNote,
  onSaveDocNote,
  exportButton
}: {
  annotations: Annotation[]
  missing: string[]
  onGoto: (a: Annotation) => void
  onEdit: (a: Annotation, rect: ScreenRect) => void
  docNote: string
  onSaveDocNote: (text: string) => Promise<void>
  /** "Xuất…" for the highlights shown (after the search and colour filters). */
  exportButton?: (shown: Annotation[]) => React.ReactNode
}) {
  // Search the highlights: the quoted text and the note, ignoring case and Vietnamese accents.
  const [query, setQuery] = useState('')
  // Colours picked in the filter (none picked: every colour). Several can be picked at once.
  const [colors, setColors] = useState<HighlightColor[]>([])
  const words = foldAccents(query.trim()).split(/\s+/).filter(Boolean)
  const used = HIGHLIGHT_COLORS.map((c) => ({ ...c, count: annotations.filter((a) => a.color === c.id).length })).filter((c) => c.count > 0)
  const picked = colors.filter((c) => used.some((u) => u.id === c))
  const filtering = words.length > 0 || picked.length > 0
  const shown = annotations.filter((a) => {
    if (picked.length && !picked.includes(a.color)) return false
    if (!words.length) return true
    const hay = foldAccents(a.quote + ' ' + a.note)
    return words.every((w) => hay.includes(w))
  })
  const toggle = (c: HighlightColor): void => setColors((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))
  // Oldest first (ASC, the order they were made) or newest first (DESC); kept for every document.
  const [dir, setDir] = useState<'asc' | 'desc'>(() => loadLocal<'asc' | 'desc'>('notes-panel:dir', 'asc'))
  const flipDir = (): void => {
    const next = dir === 'asc' ? 'desc' : 'asc'
    setDir(next)
    saveLocal('notes-panel:dir', next)
  }
  const latest = (a: Annotation): number => a.updated || a.created
  const sorted = shown.slice().sort((x, y) => (dir === 'asc' ? latest(x) - latest(y) : latest(y) - latest(x)))
  return (
    <>
      <DocNoteCard key={docNote} text={docNote} onSave={onSaveDocNote} />
      {!annotations.length && <div className="empty">{t('Bôi đen một đoạn trong bài để highlight hoặc ghi chú.')}</div>}
      {annotations.length > 0 && (
        <div className="note-search">
          <div className="note-search-box">
            <input
              type="search"
              value={query}
              placeholder={t('Tìm trong ghi chú…')}
              aria-label={t('Tìm trong ghi chú')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
            />
            {filtering && <span className="note-search-count">{shown.length}/{annotations.length}</span>}
          </div>
          {annotations.length > 1 && <SortDirButton dir={dir} onFlip={flipDir} />}
          {exportButton?.(shown)}
        </div>
      )}
      {used.length > 1 && <ColorFilter used={used} picked={picked} onToggle={toggle} onClear={() => setColors([])} />}
      {filtering && !shown.length && <div className="empty">{t('Không có ghi chú nào khớp.')}</div>}
      {sorted.map((a) => (
        <div key={a.id} className={`note-card ${missing.includes(a.id) ? 'missing' : ''}`} style={{ borderLeftColor: colorCss(a.color) }}>
          <button className="note-card-quote" onClick={() => onGoto(a)} title={t('Đi tới đoạn này')}>
            {a.quote}
          </button>
          {a.note && <NoteText text={a.note} className="note-card-text" />}
          {missing.includes(a.id) && <div className="note-missing">{t('Không còn tìm thấy đoạn này trong bài.')}</div>}
          <button
            className="note-card-edit"
            onClick={(e) => onEdit(a, (e.currentTarget as HTMLElement).closest('.note-card')!.getBoundingClientRect())}
          >
            {a.note ? t('Sửa') : t('+ Ghi chú')}
          </button>
        </div>
      ))}
    </>
  )
}

/** One button per colour in use (with how many), to show only those colours. Several can be picked. */
export function ColorFilter({
  used,
  picked,
  onToggle,
  onClear
}: {
  used: { id: HighlightColor; label: string; css: string; count: number }[]
  picked: HighlightColor[]
  onToggle: (c: HighlightColor) => void
  onClear: () => void
}) {
  return (
    <div className="note-colors" role="group" aria-label={t('Lọc theo màu')}>
      {used.map((c) => (
        <button
          key={c.id}
          className={`note-color ${picked.includes(c.id) ? 'active' : ''}`}
          aria-pressed={picked.includes(c.id)}
          title={t('Chỉ hiện màu {0}', { 0: t(c.label).toLowerCase() })}
          onClick={() => onToggle(c.id)}
        >
          <span className="note-color-dot" style={{ background: c.css }} />
          {c.count}
        </button>
      ))}
      {picked.length > 0 && (
        <button className="note-color note-color-all" onClick={onClear}>
          {t('Tất cả màu')}
        </button>
      )}
    </div>
  )
}
