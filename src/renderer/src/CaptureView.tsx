// The quick capture window (#capture): type a thought, Enter keeps it in "Hộp thư.md",
// Shift+Enter starts a new line, Esc closes. Opened from anywhere with Ctrl+Shift+Space.

import { useEffect, useRef, useState } from 'react'
import { setLanguage, t } from '../../shared/i18n'
import { applyUiSettings } from './lib/ui'
import { errorMessage } from './lib/docs'

export default function CaptureView() {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [, setReady] = useState(0)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    window.api
      .getUiSettings()
      .then((ui) => {
        setLanguage(ui.language)
        applyUiSettings(ui)
        setReady((n) => n + 1)
      })
      .catch(() => {})
    // Shown again: start fresh, cursor in the box.
    return window.api.onCaptureShow(() => {
      setStatus(null)
      setText('')
      setTimeout(() => ref.current?.focus(), 0)
    })
  }, [])

  const save = async (): Promise<void> => {
    if (busy || !text.trim()) return
    setBusy(true)
    try {
      const where = await window.api.captureSave(text)
      setText('')
      setStatus({ kind: 'ok', text: t('Đã lưu vào {0}', { 0: where }) })
      setTimeout(() => window.api.captureHide(), 600)
    } catch (err) {
      setStatus({ kind: 'error', text: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="capture">
      <textarea
        ref={ref}
        autoFocus
        value={text}
        placeholder={t('Ghi nhanh một ý…')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') window.api.captureHide()
          else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void save()
          }
        }}
      />
      <div className={`capture-foot ${status?.kind ?? ''}`}>
        {status ? status.text : t('Enter: lưu vào Hộp thư · Shift+Enter: xuống dòng · Esc: đóng')}
      </div>
    </div>
  )
}
