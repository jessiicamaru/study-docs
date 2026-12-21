// "All notes": every highlight and note of the workspace on one page, filtered by colour,
// document, date and words (no accents needed), grouped by document or newest first.
// Clicking a quote opens the document at that highlight. The filters are kept for next time.

import { useMemo, useState } from 'react'
import type { Annotation, DocEntry, DocMeta, HighlightColor } from '../../../shared/types'
import { t, getLanguage } from '../../../shared/i18n'
import { kindLabel, loadLocal, saveLocal } from '../lib/docs'
import { collectNotes, filterNotes, NO_FILTER, orderNotes, type DateRange, type NotesFilter, type NotesOrder, type SortDir } from '../lib/all-notes'
import { ColorFilter, HIGHLIGHT_COLORS, NoteText, SortDirButton, colorCss } from './Annotations'
import ExportNotesButton from './ExportNotesButton'

interface Props {
  docs: DocEntry[]
  notes: Record<string, Annotation[]>
  meta: Record<string, DocMeta>
  /** Opens the document and shows this highlight. */
  onOpen: (path: string, annotationId: string) => void
  onStartReview: () => void
  onError: (err: unknown) => void
  onInfo: (text: string) => void
}

const RANGES: { id: DateRange; label: string }[] = [
  { id: 'all', label: 'Mọi lúc' },
  { id: 'today', label: 'Hôm nay' },
  { id: 'week', label: '7 ngày qua' },
  { id: 'month', label: '30 ngày qua' }
]

function when(ts: number): string {
  return new Date(ts).toLocaleDateString(getLanguage() === 'en' ? 'en-GB' : 'vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })
}

export default function AllNotesView({ docs, notes, meta, onOpen, onStartReview, onError, onInfo }: Props) {
  const [filter, setFilterState] = useState<NotesFilter>(() => ({ ...NO_FILTER, ...loadLocal<Partial<NotesFilter>>('all-notes:filter', {}) }))
  const [order, setOrderState] = useState<NotesOrder>(() => loadLocal<NotesOrder>('all-notes:order', 'doc'))
  const setFilter = (patch: Partial<NotesFilter>): void =>
    setFilterState((f) => {
      const next = { ...f, ...patch }
      saveLocal('all-notes:filter', next)
      return next
    })
  const setOrder = (o: NotesOrder): void => {
    setOrderState(o)
    saveLocal('all-notes:order', o)
  }
  // Newest first (DESC) or oldest first (ASC), for both ways of listing.
  const [dir, setDirState] = useState<SortDir>(() => loadLocal<SortDir>('all-notes:dir', 'desc'))
  const flipDir = (): void => {
    const next: SortDir = dir === 'desc' ? 'asc' : 'desc'
    setDirState(next)
    saveLocal('all-notes:dir', next)
  }

  const all = useMemo(() => collectNotes(docs, notes), [docs, notes])
  // A document picked earlier that has no notes any more (or is gone) no longer filters.
  const docsWithNotes = useMemo(() => {
    const counts = new Map<string, { doc: DocEntry; count: number }>()
    for (const { doc } of all) counts.set(doc.path, { doc, count: (counts.get(doc.path)?.count ?? 0) + 1 })
    return [...counts.values()].sort((x, y) => x.doc.name.localeCompare(y.doc.name, getLanguage()))
  }, [all])
  const active: NotesFilter = docsWithNotes.some((d) => d.doc.path === filter.doc) ? filter : { ...filter, doc: '' }
  const { items, colorCounts } = useMemo(() => filterNotes(all, active), [all, active])
  const groups = useMemo(() => orderNotes(items, order, dir), [items, order, dir])
  const used = HIGHLIGHT_COLORS.map((c) => ({ ...c, count: colorCounts[c.id] ?? 0 })).filter((c) => c.count > 0 || active.colors.includes(c.id))
  const filtering = active.query.trim() !== '' || active.colors.length > 0 || active.doc !== '' || active.range !== 'all' || active.withNote
  const toggleColor = (c: HighlightColor): void =>
    setFilter({ colors: active.colors.includes(c) ? active.colors.filter((x) => x !== c) : [...active.colors, c] })
  const docCount = new Set(items.map((i) => i.doc.path)).size

  return (
    <div className="all-notes">
      <div className="all-notes-head">
        <h2>{t('Tất cả ghi chú')}</h2>
        <span className="all-notes-count">
          {filtering
            ? t('{0}/{1} ghi chú, trong {2} tài liệu', { 0: items.length, 1: all.length, 2: docCount })
            : t('{0} ghi chú, trong {1} tài liệu', { 0: all.length, 1: docCount })}
        </span>
        {all.some((i) => i.a.note.trim()) && (
          <button className="btn small review-start" onClick={onStartReview} title={t('Ôn các highlight có ghi chú như thẻ học: ghi chú là câu hỏi, đoạn highlight là đáp án')}>
            {t('Ôn tập')}
          </button>
        )}
        {all.length > 0 && (
          <ExportNotesButton
            items={items}
            title={active.doc ? t('Ghi chú - {0}', { 0: items[0]?.doc.title || docsWithNotes.find((d) => d.doc.path === active.doc)?.doc.name || '' }) : t('Tất cả ghi chú')}
            tagsOf={(p) => meta[p]?.tags ?? []}
            onError={onError}
            onInfo={onInfo}
          />
        )}
      </div>

      {all.length === 0 ? (
        <div className="empty">{t('Chưa có highlight hay ghi chú nào. Bôi đen một đoạn trong bài để highlight hoặc ghi chú.')}</div>
      ) : (
        <>
          <div className="all-notes-filters">
            <div className="note-search all-notes-search">
              <input
                type="search"
                value={filter.query}
                placeholder={t('Tìm trong đoạn trích, ghi chú, tên bài…')}
                aria-label={t('Tìm trong ghi chú')}
                onChange={(e) => setFilter({ query: e.target.value })}
                onKeyDown={(e) => e.key === 'Escape' && filter.query && (e.stopPropagation(), setFilter({ query: '' }))}
              />
            </div>
            <select aria-label={t('Tài liệu')} value={active.doc} onChange={(e) => setFilter({ doc: e.target.value })}>
              <option value="">{t('Mọi tài liệu')}</option>
              {docsWithNotes.map(({ doc, count }) => (
                <option key={doc.path} value={doc.path}>
                  {doc.name} ({count})
                </option>
              ))}
            </select>
            <select aria-label={t('Thời gian')} value={active.range} onChange={(e) => setFilter({ range: e.target.value as DateRange })}>
              {RANGES.map((r) => (
                <option key={r.id} value={r.id}>
                  {t(r.label)}
                </option>
              ))}
            </select>
            <label className="all-notes-check">
              <input type="checkbox" checked={active.withNote} onChange={(e) => setFilter({ withNote: e.target.checked })} />
              {t('Chỉ đoạn có ghi chú')}
            </label>
            <div className="segmented" role="group" aria-label={t('Sắp xếp')}>
              <button className={order === 'doc' ? 'active' : ''} aria-pressed={order === 'doc'} onClick={() => setOrder('doc')}>
                {t('Theo tài liệu')}
              </button>
              <button className={order === 'newest' ? 'active' : ''} aria-pressed={order === 'newest'} onClick={() => setOrder('newest')}>
                {t('Theo thời gian')}
              </button>
            </div>
            <SortDirButton dir={dir} onFlip={flipDir} />
            {filtering && (
              <button className="btn small" onClick={() => setFilter({ ...NO_FILTER })}>
                {t('Bỏ lọc')}
              </button>
            )}
          </div>
          {used.length > 0 && (
            <ColorFilter used={used} picked={active.colors} onToggle={toggleColor} onClear={() => setFilter({ colors: [] })} />
          )}

          {!items.length && <div className="empty">{t('Không có ghi chú nào khớp.')}</div>}
          <div className="all-notes-list">
            {groups.map((g) => (
              <section key={g.doc?.path ?? 'all'} className="all-notes-group">
                {g.doc && (
                  <h3 className="all-notes-doc">
                    <span className={`kind kind-${g.doc.kind}`}>{kindLabel(g.doc.kind, g.doc.path)}</span>
                    <span className="all-notes-doc-name">{g.doc.name}</span>
                    <span className="all-notes-doc-count">{g.items.length}</span>
                  </h3>
                )}
                {g.items.map(({ doc, a }) => (
                  <div key={`${doc.path}:${a.id}`} className="note-card all-note" style={{ borderLeftColor: colorCss(a.color) }}>
                    <button className="note-card-quote" onClick={() => onOpen(doc.path, a.id)} title={t('Mở bài ở đoạn này')}>
                      {a.quote}
                    </button>
                    {a.note && <NoteText text={a.note} className="note-card-text" />}
                    <div className="all-note-meta">
                      {!g.doc && <span className="all-note-doc">{doc.name}</span>}
                      {a.page ? <span>{t('Trang {0}', { 0: a.page })}</span> : null}
                      <span>{when(a.updated || a.created)}</span>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
