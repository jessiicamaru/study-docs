// A study timer (Pomodoro) at the foot of the sidebar: 25 minutes of focus, then a 5 minute
// break. While it runs, the time goes to the document being read (the pane in use), so the
// Today page can say how long each one was studied. Kept across restarts.

import { useEffect, useRef, useState } from 'react'
import { t } from '../../../shared/i18n'
import { loadLocal, saveLocal } from '../lib/docs'

type Phase = 'idle' | 'focus' | 'break'

interface TimerState {
  phase: Phase
  /** When the phase ends (ms), while running. */
  endsAt: number
  /** Time left (ms) while paused; null when running. */
  pausedLeft: number | null
  /** Minutes of focus / break. */
  preset: [number, number]
}

export const PRESETS: [number, number][] = [
  [25, 5],
  [50, 10]
]
const IDLE: TimerState = { phase: 'idle', endsAt: 0, pausedLeft: null, preset: PRESETS[0] }
/** Time is saved at least this often (seconds). */
const FLUSH_EVERY = 30

const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function notify(title: string, body: string): void {
  try {
    new Notification(title, { body, silent: false })
  } catch {
    // Notifications turned off: the sidebar still shows it.
  }
}

export default function StudyTimer({ docPath, onError }: { docPath: string | null; onError: (err: unknown) => void }) {
  const [st, setSt] = useState<TimerState>(() => {
    const saved = loadLocal<TimerState>('study-timer', IDLE)
    return saved && ['idle', 'focus', 'break'].includes(saved.phase) ? { ...IDLE, ...saved } : IDLE
  })
  useEffect(() => saveLocal('study-timer', st), [st])
  const [now, setNow] = useState(Date.now())

  // Time not saved yet: for which document, how many seconds.
  const pending = useRef<{ path: string; sec: number } | null>(null)
  const flush = (): void => {
    const p = pending.current
    pending.current = null
    if (p && p.sec >= 1) window.api.addStudyTime(p.path, p.sec).catch(onError)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  const docRef = useRef(docPath)
  docRef.current = docPath
  const lastTick = useRef(Date.now())

  const running = st.phase !== 'idle' && st.pausedLeft === null
  useEffect(() => {
    if (!running) return
    lastTick.current = Date.now()
    const id = setInterval(() => {
      const at = Date.now()
      // Timers slow down while the window is hidden: count the real time since the last tick
      // (at most two minutes, e.g. after the computer slept).
      const step = Math.min(120, (at - lastTick.current) / 1000)
      lastTick.current = at
      setNow(at)
      if (st.phase === 'focus' && docRef.current) {
        if (pending.current && pending.current.path !== docRef.current) flushRef.current()
        pending.current ??= { path: docRef.current, sec: 0 }
        pending.current.sec += step
        if (pending.current.sec >= FLUSH_EVERY) flushRef.current()
      }
      if (at >= st.endsAt) {
        flushRef.current()
        if (st.phase === 'focus') {
          notify(t('Hết {0} phút học', { 0: st.preset[0] }), t('Nghỉ {0} phút nhé. Đứng dậy, uống nước, nhìn ra xa.', { 0: st.preset[1] }))
          setSt((s) => ({ ...s, phase: 'break', endsAt: at + s.preset[1] * 60_000, pausedLeft: null }))
        } else {
          notify(t('Hết giờ nghỉ'), t('Bắt đầu lượt mới ở thanh bên khi bạn sẵn sàng.'))
          setSt((s) => ({ ...IDLE, preset: s.preset }))
        }
      }
    }, 1000)
    return () => clearInterval(id)
  }, [running, st.phase, st.endsAt, st.preset])
  // Leaving the app (or the page reloading): keep what was counted.
  useEffect(() => {
    const save = (): void => flushRef.current()
    window.addEventListener('beforeunload', save)
    return () => {
      window.removeEventListener('beforeunload', save)
      save()
    }
  }, [])

  const start = (): void => {
    lastTick.current = Date.now()
    setNow(Date.now())
    setSt((s) => ({ ...s, phase: 'focus', endsAt: Date.now() + s.preset[0] * 60_000, pausedLeft: null }))
  }
  const pause = (): void => {
    flush()
    setSt((s) => ({ ...s, pausedLeft: Math.max(0, s.endsAt - Date.now()) }))
  }
  const resume = (): void => {
    lastTick.current = Date.now()
    setNow(Date.now())
    setSt((s) => ({ ...s, endsAt: Date.now() + (s.pausedLeft ?? 0), pausedLeft: null }))
  }
  const stop = (): void => {
    flush()
    setSt((s) => ({ ...IDLE, preset: s.preset }))
  }

  if (st.phase === 'idle') {
    return (
      <div className="study-timer idle">
        <button className="btn small timer-start" onClick={start} title={t('Đếm giờ học; thời gian được tính cho bài đang xem')}>
          ⏱ {t('Học {0} phút', { 0: st.preset[0] })}
        </button>
        <select
          className="timer-preset"
          aria-label={t('Thời lượng')}
          value={st.preset.join('/')}
          onChange={(e) => setSt((s) => ({ ...s, preset: (PRESETS.find((p) => p.join('/') === e.target.value) ?? PRESETS[0]) as [number, number] }))}
        >
          {PRESETS.map((p) => (
            <option key={p.join('/')} value={p.join('/')}>
              {t('{0} + nghỉ {1}', { 0: p[0], 1: p[1] })}
            </option>
          ))}
        </select>
      </div>
    )
  }
  const total = (st.phase === 'focus' ? st.preset[0] : st.preset[1]) * 60_000
  // `now` ticks once a second, so right after a start it can be a moment before the start.
  const left = Math.min(total, st.pausedLeft ?? st.endsAt - now)
  return (
    <div className={`study-timer ${st.phase}`} style={{ '--timer-done': `${Math.min(100, Math.max(0, (1 - left / total) * 100))}%` } as React.CSSProperties}>
      <span className="timer-label">{st.phase === 'focus' ? (docPath ? t('Đang học') : t('Đang học (chưa mở bài)')) : t('Nghỉ')}</span>
      <span className="timer-clock">{clock(left)}</span>
      {st.pausedLeft === null ? (
        <button className="icon-btn" title={t('Tạm dừng')} aria-label={t('Tạm dừng')} onClick={pause}>
          ⏸
        </button>
      ) : (
        <button className="icon-btn" title={t('Tiếp tục')} aria-label={t('Tiếp tục')} onClick={resume}>
          ▶
        </button>
      )}
      <button className="icon-btn" title={st.phase === 'focus' ? t('Dừng') : t('Bỏ nghỉ')} aria-label={t('Dừng')} onClick={stop}>
        ■
      </button>
    </div>
  )
}
