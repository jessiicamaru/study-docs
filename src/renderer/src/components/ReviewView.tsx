// "Ôn tập": flash cards. A highlight with a note (the note first, then the highlighted passage),
// or a {{c1::…}} blank in a Markdown note (the line with the blank, then the word). Say how it
// went and the card comes back later (sooner when forgotten). Keys: Space shows the answer,
// 1–4 grade it, Esc leaves. Below: streak, answers per day, how much is remembered, what is due.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Annotation, DocEntry, ScannedNote } from '../../../shared/types'
import { GRADES, nextGap, type Grade } from '../../../shared/srs'
import { clozeSide } from '../../../shared/md-scan'
import { emptyStats, lastDays, retention, reviewsOn, reviewStreak, dayKey, durationLabel, type StudyStats } from '../../../shared/study-stats'
import { t } from '../../../shared/i18n'
import { kindLabel } from '../lib/docs'
import { allCards, dueCards, gapLabel, SESSION_SIZE, type Card, type DueCards } from '../lib/review'
import { NoteText, colorCss } from './Annotations'

interface Props {
  docs: DocEntry[]
  notes: Record<string, Annotation[]>
  onReviewed: (path: string, items: Annotation[]) => void
  onOpenAnnotation: (path: string, id: string) => void
  onOpenDoc: (path: string) => void
  onClose: () => void
  onError: (err: unknown) => void
}

const GRADE_LABELS: Record<Grade, string> = { again: 'Quên', hard: 'Khó', good: 'Nhớ', easy: 'Dễ' }

export default function ReviewView({ docs, notes, onReviewed, onOpenAnnotation, onOpenDoc, onClose, onError }: Props) {
  const [scans, setScans] = useState<Record<string, ScannedNote> | null>(null)
  const [stats, setStats] = useState<StudyStats>(emptyStats)
  useEffect(() => {
    let alive = true
    window.api
      .scanNotes()
      .then((s) => alive && setScans(s))
      .catch((err) => {
        if (alive) setScans({})
        onError(err)
      })
    window.api
      .studyStats()
      .then((s) => alive && setStats(s))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [onError])

  // The cards of this round are fixed when it starts; forgotten ones are added again at the end.
  const [queue, setQueue] = useState<string[] | null>(null)
  useEffect(() => {
    if (scans && !queue) setQueue(dueCards(docs, notes, scans).cards.slice(0, SESSION_SIZE).map((c) => c.key))
  }, [scans, queue, docs, notes])
  const [pos, setPos] = useState(0)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)
  const [busy, setBusy] = useState(false)
  const byKey = useMemo(() => new Map(allCards(docs, notes, scans ?? {}).map((c) => [c.key, c])), [docs, notes, scans])
  const current: Card | null = (queue && byKey.get(queue[pos])) || null
  const finished = !!queue && pos >= queue.length
  const left: DueCards = useMemo(() => dueCards(docs, notes, scans ?? {}), [docs, notes, scans])

  // A card deleted meanwhile is skipped.
  useEffect(() => {
    if (queue && !finished && !current) setPos((p) => p + 1)
  }, [queue, finished, current])

  const grade = async (g: Grade): Promise<void> => {
    if (!current || busy || !queue) return
    setBusy(true)
    try {
      if (current.kind === 'note') {
        onReviewed(current.doc.path, await window.api.reviewAnnotation(current.doc.path, current.a.id, g))
      } else {
        const map = await window.api.reviewCloze(current.doc.path, current.c.key, g)
        const path = current.doc.path
        setScans((s) => s && { ...s, [path]: { ...s[path], clozeReviews: map } })
      }
      if (g === 'again') setQueue((q) => q && [...q, q[pos]])
      setDone((n) => n + 1)
      setShown(false)
      setPos((p) => p + 1)
      window.api.studyStats().then(setStats).catch(() => {})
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
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'Escape') return onClose()
      if (finished || !current) return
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
  }, [shown, finished, current, onClose])

  const now = Date.now()
  const restart = (): void => {
    setQueue(left.cards.slice(0, SESSION_SIZE).map((c) => c.key))
    setPos(0)
    setDone(0)
  }
  return (
    <div className="review">
      <div className="review-head">
        <h2>{t('Ôn tập')}</h2>
        {queue && !finished && <span className="review-count">{t('Thẻ {0}/{1}', { 0: pos + 1, 1: queue.length })}</span>}
        <button className="btn small review-close" onClick={onClose}>
          {t('Thoát (Esc)')}
        </button>
      </div>
      {queue && !finished && (
        <div className="review-progress">
          <span style={{ width: `${(pos / Math.max(1, queue.length)) * 100}%` }} />
        </div>
      )}

      {!queue ? (
        <p className="review-loading">{t('Đang tìm thẻ…')}</p>
      ) : finished ? (
        <>
          <div className="review-end">
            {queue.length === 0 ? (
              <>
                <h3>{left.total ? t('Không có thẻ nào đến hạn hôm nay.') : t('Chưa có thẻ nào.')}</h3>
                <p>
                  {left.total
                    ? t('Ngày mai có {0} thẻ.', { 0: left.tomorrow })
                    : t('Mỗi highlight có ghi chú là một thẻ: ghi chú là câu hỏi, đoạn highlight là đáp án. Bôi đen một đoạn trong bài, viết ghi chú, rồi quay lại đây.')}
                </p>
                {!left.total && <p className="hint">{t('Trong bài Markdown, viết {{c1::TCP}} để có thẻ điền vào chỗ trống.')}</p>}
              </>
            ) : (
              <>
                <h3>{t('Xong lượt ôn: {0} lần trả lời.', { 0: done })}</h3>
                <p>{left.cards.length ? t('Còn {0} thẻ đến hạn.', { 0: left.cards.length }) : t('Hết thẻ cho hôm nay. Ngày mai có {0} thẻ.', { 0: left.tomorrow })}</p>
                {left.cards.length > 0 && (
                  <button className="btn primary" onClick={restart}>
                    {t('Ôn tiếp')}
                  </button>
                )}
              </>
            )}
          </div>
          {left.total > 0 && <ReviewStats stats={stats} due={left} now={now} />}
        </>
      ) : (
        current && (
          <div className="review-card" style={{ borderTopColor: current.kind === 'note' ? colorCss(current.a.color) : undefined }}>
            {current.kind === 'note' ? (
              <>
                <div className="review-label">{t('Câu hỏi (ghi chú của bạn)')}</div>
                <NoteText text={current.a.note} className="review-question" />
              </>
            ) : (
              <>
                <div className="review-label">{t('Điền vào chỗ trống')}</div>
                <NoteText text={clozeSide(current.c.text, current.c.n, shown ? 'answer' : 'question')} className="review-question cloze-card" />
              </>
            )}
            {shown ? (
              <>
                {current.kind === 'note' && (
                  <>
                    <div className="review-label">{t('Đáp án (đoạn highlight)')}</div>
                    <blockquote className="review-answer">{current.a.quote}</blockquote>
                  </>
                )}
                <button
                  className="review-source"
                  onClick={() => (current.kind === 'note' ? onOpenAnnotation(current.doc.path, current.a.id) : onOpenDoc(current.doc.path))}
                  title={t('Mở bài ở đoạn này')}
                >
                  <span className={`kind kind-${current.doc.kind}`}>{kindLabel(current.doc.kind, current.doc.path)}</span>
                  {current.doc.title}
                  {current.kind === 'note' && current.a.page ? ` · ${t('trang {0}', { 0: current.a.page })}` : ''}
                  {current.kind === 'cloze' ? ` · ${t('dòng {0}', { 0: current.c.line + 1 })}` : ''}
                </button>
                <div className="review-grades">
                  {GRADES.map((g, i) => (
                    <button key={g} className={`btn review-grade grade-${g}`} disabled={busy} onClick={() => void grade(g)}>
                      <span className="grade-name">
                        {t(GRADE_LABELS[g])} <kbd>{i + 1}</kbd>
                      </span>
                      <span className="grade-gap">{gapLabel(nextGap(current.review, g, now), t)}</span>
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

/** Streak, answers per day (last 14 days), share remembered, cards due in the coming week. */
export function ReviewStats({ stats, due, now }: { stats: StudyStats; due: DueCards; now: number }) {
  const days = lastDays(stats, now, 14)
  const maxReviews = Math.max(1, ...days.map((d) => d.reviews))
  const maxDue = Math.max(1, ...due.week)
  const kept = retention(stats, now)
  const streak = reviewStreak(stats, now)
  const weekday = (offset: number): string => new Date(now + offset * 86_400_000).toLocaleDateString(undefined, { weekday: 'short' })
  return (
    <section className="review-stats">
      <div className="stat-tiles">
        <div className="stat-tile">
          <b>{streak}</b>
          <span>{t('ngày ôn liên tục')}</span>
        </div>
        <div className="stat-tile">
          <b>{reviewsOn(stats, dayKey(now))}</b>
          <span>{t('lần trả lời hôm nay')}</span>
        </div>
        <div className="stat-tile">
          <b>{kept === null ? '—' : `${Math.round(kept * 100)}%`}</b>
          <span>{t('nhớ được (30 ngày)')}</span>
        </div>
        <div className="stat-tile">
          <b>{due.total}</b>
          <span>{t('thẻ tất cả')}</span>
        </div>
      </div>
      <div className="stat-charts">
        <figure>
          <figcaption>{t('Số lần trả lời, 14 ngày qua')}</figcaption>
          <div className="mini-bars">
            {days.map((d) => (
              <span
                key={d.day}
                className={d.reviews ? '' : 'zero'}
                style={{ height: `${(d.reviews / maxReviews) * 100}%` }}
                title={`${d.day}: ${t('{0} lần trả lời', { 0: d.reviews })} · ${durationLabel(d.seconds, t)}`}
              />
            ))}
          </div>
        </figure>
        <figure>
          <figcaption>{t('Thẻ đến hạn, 7 ngày tới')}</figcaption>
          <div className="mini-bars due">
            {due.week.map((n, i) => (
              <span key={i} className={n ? '' : 'zero'} style={{ height: `${(n / maxDue) * 100}%` }} title={`${weekday(i + 1)}: ${t('{0} thẻ', { 0: n })}`} />
            ))}
          </div>
          <div className="mini-axis">
            {due.week.map((_, i) => (
              <span key={i}>{weekday(i + 1)}</span>
            ))}
          </div>
        </figure>
      </div>
    </section>
  )
}
