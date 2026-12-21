// "Kỳ thi" on Today: each exam with its date and scope (a folder or a tag), how much is left,
// and today's share: the documents to read and the cards to go over (see shared/exam.ts).

import { useMemo, useState } from 'react'
import type { DocEntry, DocMeta, RootInfo } from '../../../shared/types'
import { daysUntil, type Exam } from '../../../shared/exam'
import { t } from '../../../shared/i18n'
import { kindLabel, metaOf } from '../lib/docs'
import { planFor, type Card } from '../lib/review'
import { confirmDialog } from '../lib/ask'
import { newAnnotationId } from './reader'

interface Props {
  exams: Exam[]
  docs: DocEntry[]
  meta: Record<string, DocMeta>
  roots: RootInfo[]
  cards: Card[]
  recent: Record<string, number>
  onChange: (exams: Exam[]) => void
  onOpen: (path: string) => void
  onReview: (exam: Exam) => void
  onError: (err: unknown) => void
}

/** Folders (every level) and tags an exam can cover, with names to show. */
function scopeOptions(docs: DocEntry[], meta: Record<string, DocMeta>, roots: RootInfo[]) {
  const rootName = new Map(roots.map((r) => [r.key, r.name]))
  const folders = new Set<string>()
  const tags = new Set<string>()
  for (const d of docs) {
    const parts = d.path.split('/')
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'))
    for (const tag of metaOf(meta, d.path).tags) tags.add(tag)
  }
  const folderLabel = (id: string): string => {
    const [key, ...rest] = id.split('/')
    return [rootName.get(key) ?? key, ...rest].join(' / ')
  }
  return {
    folders: [...folders].map((id) => ({ id, label: folderLabel(id) })).sort((a, b) => a.label.localeCompare(b.label)),
    tags: [...tags].sort((a, b) => a.localeCompare(b)),
    folderLabel
  }
}

const shortDate = (date: string): string => {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}

const todayYmd = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function ExamsSection({ exams, docs, meta, roots, cards, recent, onChange, onOpen, onReview, onError }: Props) {
  const [form, setForm] = useState<{ id?: string; name: string; date: string; scope: string } | null>(null)
  const options = useMemo(() => scopeOptions(docs, meta, roots), [docs, meta, roots])
  const byPath = useMemo(() => new Map(docs.map((d) => [d.path, d])), [docs])
  const startOfToday = new Date(new Date().setHours(0, 0, 0, 0)).getTime()

  const save = async (): Promise<void> => {
    if (!form) return
    const [kind, ...rest] = form.scope.split(':')
    const value = rest.join(':')
    if (!form.date || !value) return onError(new Error(t('Kỳ thi cần có ngày thi và phạm vi (thư mục hoặc tag).')))
    const label = kind === 'tag' ? `#${value}` : options.folderLabel(value)
    const exam: Exam = {
      id: form.id ?? newAnnotationId(),
      name: form.name.trim() || label,
      date: form.date,
      scope: { kind: kind === 'tag' ? 'tag' : 'folder', value },
      created: exams.find((e) => e.id === form.id)?.created ?? Date.now()
    }
    try {
      onChange(await window.api.saveExam(exam))
      setForm(null)
    } catch (err) {
      onError(err)
    }
  }
  const remove = async (exam: Exam): Promise<void> => {
    const ok = await confirmDialog({ message: t('Xoá kỳ thi "{0}"?', { 0: exam.name }), detail: t('Bài và thẻ ôn không bị xoá.'), ok: t('Xoá'), cancel: t('Huỷ'), danger: true })
    if (!ok) return
    try {
      onChange(await window.api.deleteExam(exam.id))
    } catch (err) {
      onError(err)
    }
  }

  return (
    <section className="today-section today-exams">
      <h3>
        {t('Kỳ thi')}
        {!form && (
          <button className="link-btn exam-add" onClick={() => setForm({ name: '', date: '', scope: options.folders[0] ? `folder:${options.folders[0].id}` : '' })}>
            {t('+ Thêm kỳ thi')}
          </button>
        )}
      </h3>
      {form && (
        <form
          className="exam-form"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label>
            <span>{t('Tên')}</span>
            <input value={form.name} placeholder={t('Ví dụ: Cuối kỳ Mạng máy tính')} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </label>
          <label>
            <span>{t('Ngày thi')}</span>
            <input type="date" required min={todayYmd()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label>
            <span>{t('Ôn những gì')}</span>
            <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
              <optgroup label={t('Thư mục')}>
                {options.folders.map((f) => (
                  <option key={f.id} value={`folder:${f.id}`}>
                    {f.label}
                  </option>
                ))}
              </optgroup>
              {options.tags.length > 0 && (
                <optgroup label={t('Tag')}>
                  {options.tags.map((tag) => (
                    <option key={tag} value={`tag:${tag}`}>
                      #{tag}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <div className="exam-form-actions">
            <button type="submit" className="btn primary small">
              {t('Lưu')}
            </button>
            <button type="button" className="btn small" onClick={() => setForm(null)}>
              {t('Huỷ')}
            </button>
          </div>
        </form>
      )}
      {!exams.length && !form && <div className="today-empty">{t('Thêm ngày thi của một môn (một thư mục hoặc một tag): mỗi ngày sẽ có phần bài cần đọc và thẻ cần ôn để kịp trước ngày thi.')}</div>}
      {exams.map((exam) => {
        const plan = planFor(exam, docs, meta, cards)
        const days = daysUntil(exam.date)
        const learned = plan.docsTotal - plan.docsLeft.length
        return (
          <div key={exam.id} className={`exam-card ${plan.over ? 'over' : ''}`}>
            <div className="exam-head">
              <b className="exam-name">{exam.name}</b>
              <span className={`exam-days ${days <= 3 && !plan.over ? 'soon' : ''}`}>
                {plan.over ? t('Đã thi') : days === 0 ? t('Thi hôm nay') : t('Còn {0} ngày', { 0: days })}
              </span>
              <button className="icon-btn" title={t('Sửa')} aria-label={t('Sửa')} onClick={() => setForm({ id: exam.id, name: exam.name, date: exam.date, scope: `${exam.scope.kind}:${exam.scope.value}` })}>
                ✎
              </button>
              <button className="icon-btn" title={t('Xoá kỳ thi')} aria-label={t('Xoá kỳ thi')} onClick={() => void remove(exam)}>
                ×
              </button>
            </div>
            <div className="exam-scope">
              {exam.scope.kind === 'tag' ? `#${exam.scope.value}` : options.folderLabel(exam.scope.value)} · {t('thi ngày {0}', { 0: shortDate(exam.date) })}
            </div>
            <div className="exam-bar" title={t('Đã thuộc {0}/{1} bài', { 0: learned, 1: plan.docsTotal })}>
              <span style={{ width: `${plan.docsTotal ? (learned / plan.docsTotal) * 100 : 0}%` }} />
            </div>
            <div className="exam-numbers">
              {t('Đã thuộc {0}/{1} bài', { 0: learned, 1: plan.docsTotal })}
              {plan.cardsTotal > 0 && ` · ${t('{0} thẻ cần xem trước ngày thi', { 0: plan.cardsBeforeExam })}`}
            </div>
            {!plan.over && (
              <div className="exam-today">
                {plan.docsToday.length > 0 && (
                  <div className="exam-docs">
                    <span className="exam-label">{t('Đọc hôm nay')}</span>
                    {plan.docsToday.map((path) => {
                      const doc = byPath.get(path)
                      if (!doc) return null
                      const opened = (recent[path] ?? 0) >= startOfToday
                      return (
                        <button key={path} className={`today-chip ${opened ? 'opened' : ''}`} onClick={() => onOpen(path)} title={opened ? t('Đã mở hôm nay') : doc.rel}>
                          <span className={`kind kind-${doc.kind}`}>{kindLabel(doc.kind, doc.path)}</span>
                          {doc.title}
                          {opened && ' ✓'}
                        </button>
                      )
                    })}
                  </div>
                )}
                {plan.cardsToday.length > 0 ? (
                  <button className="btn primary small" onClick={() => onReview(exam)}>
                    {t('Ôn {0} thẻ', { 0: plan.cardsToday.length })}
                  </button>
                ) : (
                  plan.docsToday.length === 0 && <span className="exam-label">{t('Hôm nay đã xong phần của kỳ thi này.')}</span>
                )}
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}
