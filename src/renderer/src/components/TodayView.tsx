// "Hôm nay": what to study today on one page. The classes of the day from the calendar (with the
// documents linked to them), documents being studied and to review, pinned ones, highlights and
// notes made since yesterday, and documents opened lately. Shown when no document is open.

import { useEffect, useMemo, useState } from 'react'
import type { Annotation, DocEntry, DocMeta, RootInfo, ScannedNote, StudyStatus } from '../../../shared/types'
import type { Exam } from '../../../shared/exam'
import type { Place } from '../../../shared/reading'
import ExamsSection from './ExamsSection'
import { loadPlaces } from '../lib/places'
import { colorHex, formatShortDate, formatTimeRange, ymd, ymdhm, type CalOccurrence } from '../../../shared/calendar'
import { getLanguage, t } from '../../../shared/i18n'
import { kindLabel } from '../lib/docs'
import { timeAgo } from '../lib/ui'
import { orderClasses, todayData, type DocWhen } from '../lib/today'
import { allCards, dueCards } from '../lib/review'
import { dayKey, durationLabel, emptyStats, reviewStreak, secondsOn, type StudyStats } from '../../../shared/study-stats'
import { NoteText, colorCss } from './Annotations'

interface Props {
  docs: DocEntry[]
  meta: Record<string, DocMeta>
  recent: Record<string, number>
  notes: Record<string, Annotation[]>
  roots: RootInfo[]
  onOpen: (path: string) => void
  onOpenAnnotation: (path: string, id: string) => void
  onOpenCalendar: (focus: { date: string; uid?: string; rid?: string }) => void
  onSetStatus: (path: string, status: StudyStatus) => void
  /** With an exam: only that exam's cards for today. */
  onStartReview: (exam?: Exam) => void
  onError: (err: unknown) => void
}

interface ClassDocs {
  id: string
  title: string
  kind: string
}

interface DayClasses {
  /** Today's classes, each with the documents linked to it. */
  today: { item: CalOccurrence; docs: ClassDocs[] }[]
  /** No class today: the next one in the coming week. */
  next: CalOccurrence | null
}

const MAX_CLASS_DOCS = 6

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

/** The classes of the day, and the documents linked to each (to a folder: the documents in it). */
async function loadClasses(now: Date): Promise<DayClasses> {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const list = await window.api.calendarRange(ymd(day), ymd(addDays(day, 1)))
  const today = await Promise.all(
    list.map(async (item) => {
      if (!item.links) return { item, docs: [] }
      const detail = await window.api.calendarDetail(item.uid, item.rid).catch(() => null)
      const docs: ClassDocs[] = []
      for (const link of detail?.links ?? []) {
        if (link.kind === 'file' && link.id) docs.push({ id: link.id, title: link.title, kind: '' })
        for (const d of link.docs ?? []) docs.push({ id: d.id, title: d.title, kind: d.kind })
      }
      return { item, docs: docs.filter((d, i) => docs.findIndex((x) => x.id === d.id) === i) }
    })
  )
  if (today.length) return { today, next: null }
  const week = await window.api.calendarRange(ymd(addDays(day, 1)), ymd(addDays(day, 8)))
  const next = week.slice().sort((a, b) => a.start.localeCompare(b.start))[0] ?? null
  return { today, next }
}

export default function TodayView({ docs, meta, recent, notes, roots, onOpen, onOpenAnnotation, onOpenCalendar, onSetStatus, onStartReview, onError }: Props) {
  const [classes, setClasses] = useState<DayClasses | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    loadClasses(new Date())
      .then((c) => alive && setClasses(c))
      .catch((err) => {
        if (alive) setClasses({ today: [], next: null })
        onError(err)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])
  // Subscribed calendars downloaded again, and a new day after midnight: ask again.
  useEffect(() => window.api.onCalendarChanged(() => setTick((n) => n + 1)), [])
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 10 * 60_000)
    return () => window.clearInterval(id)
  }, [])

  const data = useMemo(() => todayData(docs, meta, recent, notes), [docs, meta, recent, notes])
  const [scans, setScans] = useState<Record<string, ScannedNote>>({})
  const [stats, setStats] = useState<StudyStats>(emptyStats)
  useEffect(() => {
    let alive = true
    window.api
      .scanNotes()
      .then((s) => alive && setScans(s))
      .catch(() => {})
    window.api
      .studyStats()
      .then((s) => alive && setStats(s))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const cards = useMemo(() => dueCards(docs, notes, scans), [docs, notes, scans])
  const everyCard = useMemo(() => allCards(docs, notes, scans), [docs, notes, scans])
  const [exams, setExams] = useState<Exam[]>([])
  const [places, setPlaces] = useState<Record<string, Place>>({})
  useEffect(() => {
    let alive = true
    window.api
      .exams()
      .then((x) => alive && setExams(x))
      .catch(() => {})
    void loadPlaces().then((p) => alive && setPlaces(p))
    return () => {
      alive = false
    }
  }, [])
  // "Đọc tiếp": documents read lately (on any device) and not learned yet, newest first.
  const continueReading = useMemo(() => {
    const byPath = new Map(docs.map((d) => [d.path, d]))
    const since = Date.now() - 30 * 86_400_000
    return Object.entries(places)
      .filter(([path, p]) => p.at > since && byPath.has(path) && (meta[path]?.status ?? 'new') !== 'done')
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 4)
      .map(([path, p]) => ({ doc: byPath.get(path)!, p }))
  }, [places, docs, meta])
  const today = dayKey(Date.now())
  const studied = useMemo(() => {
    const byPath = new Map(docs.map((d) => [d.path, d]))
    return Object.entries(stats.time[today] ?? {})
      .map(([path, sec]) => ({ doc: byPath.get(path), sec }))
      .filter((x): x is { doc: DocEntry; sec: number } => !!x.doc && x.sec >= 60)
      .sort((a, b) => b.sec - a.sec)
  }, [stats, today, docs])
  const streak = reviewStreak(stats, Date.now())
  const byId = useMemo(() => new Map(docs.map((d) => [d.path, d])), [docs])
  const now = new Date()
  const lang = getLanguage() === 'en' ? 'en-GB' : 'vi-VN'
  const dateText = now.toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const nothing =
    classes !== null && !classes.today.length && !data.learning.length && !data.review.length && !data.pinned.length && !data.notes.length && !data.recent.length

  const docRow = ({ doc, opened }: DocWhen, extra?: React.ReactNode) => (
    <div key={doc.path} className="today-row">
      <button className="row doc" onClick={() => onOpen(doc.path)} title={doc.rel}>
        <span className={`kind kind-${doc.kind}`}>{kindLabel(doc.kind, doc.path)}</span>
        <span className="row-title">{doc.title}</span>
        <span className="row-time">{opened ? timeAgo(opened) : t('chưa mở')}</span>
      </button>
      {extra}
    </div>
  )

  return (
    <div className="today">
      <div className="today-head">
        <h2>{t('Hôm nay')}</h2>
        <span className="today-date">{dateText}</span>
      </div>

      <section className="today-section today-classes">
        <h3>{t('Lịch học')}</h3>
        {classes === null ? (
          <div className="today-empty">{t('Đang tải…')}</div>
        ) : classes.today.length ? (
          orderClasses(
            classes.today.map((c) => c.item),
            ymdhm(now)
          ).map(({ item, over }) => {
            const linked = classes.today.find((c) => c.item === item)!.docs
            return (
              <div key={`${item.uid}:${item.rid}`} className={`today-class ${over ? 'over' : ''}`} style={{ borderLeftColor: colorHex(item.color) ?? 'var(--accent)' }}>
                <button className="today-class-head" onClick={() => onOpenCalendar({ date: item.start, uid: item.uid, rid: item.rid })} title={t('Mở trong lịch')}>
                  <span className="today-class-time">{formatTimeRange(item.start, item.end, item.allDay)}</span>
                  <span className="today-class-name">{item.summary || t('(không tên)')}</span>
                  {item.location && <span className="today-class-place">{item.location}</span>}
                </button>
                {linked.length > 0 && (
                  <div className="today-class-docs">
                    {linked.slice(0, MAX_CLASS_DOCS).map((d) => {
                      const doc = byId.get(d.id)
                      return (
                        <button key={d.id} className="today-chip" onClick={() => onOpen(d.id)} title={doc?.rel ?? d.title}>
                          {doc && <span className={`kind kind-${doc.kind}`}>{kindLabel(doc.kind, doc.path)}</span>}
                          {doc?.title ?? d.title}
                        </button>
                      )
                    })}
                    {linked.length > MAX_CLASS_DOCS && <span className="today-more">{t('+{0} tài liệu', { 0: linked.length - MAX_CLASS_DOCS })}</span>}
                  </div>
                )}
              </div>
            )
          })
        ) : (
          <div className="today-empty">
            {t('Hôm nay không có buổi học nào.')}{' '}
            {classes.next && (
              <button className="link-btn" onClick={() => onOpenCalendar({ date: classes.next!.start, uid: classes.next!.uid, rid: classes.next!.rid })}>
                {t('Buổi tới: {0}, {1} · {2}', {
                  0: classes.next.summary || t('(không tên)'),
                  1: formatShortDate(classes.next.start),
                  2: classes.next.allDay ? t('Cả ngày') : classes.next.start.slice(11)
                })}
              </button>
            )}
          </div>
        )}
      </section>

      {(cards.total > 0 || studied.length > 0) && (
        <div className="today-study">
          {cards.total > 0 && (
            <section className="today-section today-review">
              <h3>{t('Ôn tập')}</h3>
              <div className="today-review-box">
                <span>
                  {cards.cards.length
                    ? t('{0} thẻ đến hạn ({1} ôn lại, {2} mới)', { 0: cards.cards.length, 1: cards.review, 2: cards.fresh })
                    : t('Không có thẻ nào đến hạn hôm nay. Ngày mai có {0} thẻ.', { 0: cards.tomorrow })}
                  {streak > 0 && <span className="today-streak" title={t('Số ngày ôn liên tục')}>🔥 {t('{0} ngày liên tục', { 0: streak })}</span>}
                </span>
                {cards.cards.length > 0 && (
                  <button className="btn primary small" onClick={() => onStartReview()}>
                    {t('Bắt đầu ôn')}
                  </button>
                )}
              </div>
            </section>
          )}
          {studied.length > 0 && (
            <section className="today-section today-time">
              <h3>
                {t('Đã học hôm nay')} <span className="today-time-total">{durationLabel(secondsOn(stats, today), t)}</span>
              </h3>
              <ul className="today-time-list">
                {studied.slice(0, 5).map(({ doc, sec }) => (
                  <li key={doc.path}>
                    <button className="link-btn" onClick={() => onOpen(doc.path)}>
                      {doc.title}
                    </button>
                    <span>{durationLabel(sec, t)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {continueReading.length > 0 && (
        <section className="today-section today-continue">
          <h3>{t('Đọc tiếp')}</h3>
          {continueReading.map(({ doc, p }) => (
            <button key={doc.path} className="continue-row" onClick={() => onOpen(doc.path)} title={doc.rel}>
              <span className={`kind kind-${doc.kind}`}>{kindLabel(doc.kind, doc.path)}</span>
              <span className="continue-main">
                <span className="row-title">{doc.title}</span>
                <span className="continue-where">
                  {[p.chapter, typeof p.percent === 'number' ? `${p.percent}%` : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="continue-when">
                {p.phone ? t('trên điện thoại') : t('trên máy tính')}
                <br />
                {timeAgo(p.at)}
              </span>
            </button>
          ))}
        </section>
      )}

      <ExamsSection
        exams={exams}
        docs={docs}
        meta={meta}
        roots={roots}
        cards={everyCard}
        recent={recent}
        onChange={setExams}
        onOpen={onOpen}
        onReview={(exam) => onStartReview(exam)}
        onError={onError}
      />

      <div className="today-grid">
        {data.learning.length > 0 && (
          <section className="today-section">
            <h3>{t('Đang học')}</h3>
            {data.learning.map((x) => docRow(x))}
          </section>
        )}
        {data.review.length > 0 && (
          <section className="today-section">
            <h3>{t('Cần ôn')}</h3>
            {data.review.map((x) =>
              docRow(
                x,
                <button className="btn small today-done" title={t('Đánh dấu "Đã thuộc"')} onClick={() => onSetStatus(x.doc.path, 'done')}>
                  {t('Đã ôn xong')}
                </button>
              )
            )}
          </section>
        )}
        {data.pinned.length > 0 && (
          <section className="today-section">
            <h3>{t('Đã ghim')}</h3>
            {data.pinned.map((doc) => docRow({ doc, opened: recent[doc.path] ?? 0 }))}
          </section>
        )}
        {data.recent.length > 0 && (
          <section className="today-section">
            <h3>{t('Mở gần đây')}</h3>
            {data.recent.map((x) => docRow(x))}
          </section>
        )}
      </div>

      {data.notes.length > 0 && (
        <section className="today-section today-notes">
          <h3>{t('Ghi chú mới (từ hôm qua)')}</h3>
          {data.notes.map(({ doc, a }) => (
            <div key={`${doc.path}:${a.id}`} className="note-card all-note" style={{ borderLeftColor: colorCss(a.color) }}>
              <button className="note-card-quote" onClick={() => onOpenAnnotation(doc.path, a.id)} title={t('Mở bài ở đoạn này')}>
                {a.quote}
              </button>
              {a.note && <NoteText text={a.note} className="note-card-text" />}
              <div className="all-note-meta">
                <span className="all-note-doc">{doc.name}</span>
                <span>{timeAgo(a.updated || a.created)}</span>
              </div>
            </div>
          ))}
        </section>
      )}

      {nothing && (
        <p className="today-hint">
          {t('Chưa có gì cho hôm nay. Đặt trạng thái "Đang học" hoặc "Cần ôn" cho bài, ghim bài hay dùng, hoặc thêm buổi học vào lịch — chúng sẽ hiện ở đây.')}
        </p>
      )}
    </div>
  )
}
