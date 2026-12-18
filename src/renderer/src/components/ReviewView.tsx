// "Ôn tập": the highlights that have a note, as flash cards. The note is shown first; think of
// the answer, show the highlighted passage, then say how it went. Each card comes back later
// (sooner when forgotten). Keys: Space shows the answer, 1–4 grade it, Esc leaves.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Annotation, DocEntry } from '../../../shared/types'
import { GRADES, nextGap, type Grade } from '../../../shared/srs'
import { t } from '../../../shared/i18n'
import { kindLabel } from '../lib/docs'
import { dueCards, gapLabel, SESSION_SIZE } from '../lib/review'
import type { NoteItem } from '../lib/all-notes'
import { NoteText, colorCss } from './Annotations'

interface Props {
  docs: DocEntry[]
  notes: Record<string, Annotation[]>
  onReviewed: (path: string, items: Annotation[]) => void
  onOpenAnnotation: (path: string, id: string) => void
  onClose: () => void
  onError: (err: unknown) => void
}

const GRADE_LABELS: Record<Grade, string> = { again: 'Quên', hard: 'Khó', good: 'Nhớ', easy: 'Dễ' }

export default function ReviewView({ docs, notes, onReviewed, onOpenAnnotation, onClose, onError }: Props) {
  // The cards of this round are fixed when it starts; forgotten ones are added again at the end.
  const [queue, setQueue] = useState<{ path: string; id: string }[]>(() =>
    dueCards(docs, notes)
      .cards.slice(0, SESSION_SIZE)
      .map((i) => ({ path: i.doc.path, id: i.a.id }))
  )
  const [pos, setPos] = useState(0)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)
  const [busy, setBusy] = useState(false)
  const byPath = useMemo(() => new Map(docs.map((d) => [d.path, d])), [docs])
  const current: NoteItem | null = useMemo(() => {
    const q = queue[pos]
    const doc = q && byPath.get(q.path)
    const a = doc && notes[q.path]?.find((x) => x.id === q.id)
    return doc && a ? { doc, a } : null
  }, [queue, pos, byPath, notes])
  const finished = pos >= queue.length
  const left = dueCards(docs, notes)

  // A card deleted meanwhile is skipped.
  useEffect(() => {
    if (!finished && !current) setPos((p) => p + 1)
  }, [finished, current])

  const grade = async (g: Grade): Promise<void> => {
    if (!current || busy) return
    setBusy(true)
    try {
      onReviewed(current.doc.path, await window.api.reviewAnnotation(current.doc.path, current.a.id, g))
      if (g === 'again') setQueue((q) => [...q, q[pos]])
      setDone((n) => n + 1)
      setShown(false)
      setPos((p) => p + 1)
    } catch (err) {
      onError(err)
    } finally {
      setBusy(false)
    }
  }
  const gradeRef = useRef(grade)
  gradeRef.current = grade
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]')) return
      if (e.key === 'Escape') return onClose()
      if (finished) return
      if (!shown && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault()
        setShown(true)
      } else if (shown && /^[1-4]$/.test(e.key)) {
        e.preventDefault()
        void gradeRef.current(GRADES[Number(e.key) - 1])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown, finished, onClose])

  const now = Date.now()
  return (
    <div className="review">
      <div className="review-head">
        <h2>{t('Ôn tập')}</h2>
        {!finished && <span className="review-count">{t('Thẻ {0}/{1}', { 0: pos + 1, 1: queue.length })}</span>}
        <button className="btn small review-close" onClick={onClose}>
          {t('Thoát (Esc)')}
        </button>
      </div>
      {!finished && <div className="review-progress"><span style={{ width: `${(pos / Math.max(1, queue.length)) * 100}%` }} /></div>}

      {finished ? (
        <div className="review-end">
          {queue.length === 0 ? (
            <>
              <h3>{left.total ? t('Không có thẻ nào đến hạn hôm nay.') : t('Chưa có thẻ nào.')}</h3>
              <p>{left.total ? t('Ngày mai có {0} thẻ.', { 0: left.tomorrow }) : t('Mỗi highlight có ghi chú là một thẻ: ghi chú là câu hỏi, đoạn highlight là đáp án. Bôi đen một đoạn trong bài, viết ghi chú, rồi quay lại đây.')}</p>
            </>
          ) : (
            <>
              <h3>{t('Xong lượt ôn: {0} lần trả lời.', { 0: done })}</h3>
              <p>
                {left.cards.length
                  ? t('Còn {0} thẻ đến hạn.', { 0: left.cards.length })
                  : t('Hết thẻ cho hôm nay. Ngày mai có {0} thẻ.', { 0: left.tomorrow })}
              </p>
              {left.cards.length > 0 && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setQueue(left.cards.slice(0, SESSION_SIZE).map((i) => ({ path: i.doc.path, id: i.a.id })))
                    setPos(0)
                    setDone(0)
                  }}
                >
                  {t('Ôn tiếp')}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        current && (
          <div className="review-card" style={{ borderTopColor: colorCss(current.a.color) }}>
            <div className="review-label">{t('Câu hỏi (ghi chú của bạn)')}</div>
            <NoteText text={current.a.note} className="review-question" />
            {shown ? (
              <>
                <div className="review-label">{t('Đáp án (đoạn highlight)')}</div>
                <blockquote className="review-answer">{current.a.quote}</blockquote>
                <button className="review-source" onClick={() => onOpenAnnotation(current.doc.path, current.a.id)} title={t('Mở bài ở đoạn này')}>
                  <span className={`kind kind-${current.doc.kind}`}>{kindLabel(current.doc.kind, current.doc.path)}</span>
                  {current.doc.title}
                  {current.a.page ? ` · ${t('trang {0}', { 0: current.a.page })}` : ''}
                </button>
                <div className="review-grades">
                  {GRADES.map((g, i) => (
                    <button key={g} className={`btn review-grade grade-${g}`} disabled={busy} onClick={() => void grade(g)}>
                      <span className="grade-name">
                        {t(GRADE_LABELS[g])} <kbd>{i + 1}</kbd>
                      </span>
                      <span className="grade-gap">{gapLabel(nextGap(current.a.review, g, now), t)}</span>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button className="btn primary review-show" onClick={() => setShown(true)}>
                {t('Hiện đáp án')} <kbd>Space</kbd>
              </button>
            )}
          </div>
        )
      )}
    </div>
  )
}
