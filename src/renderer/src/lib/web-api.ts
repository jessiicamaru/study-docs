// In a phone's browser (opened from Settings → "Mở trên điện thoại"), there is no Electron:
// window.api is made here, calling the PC over HTTP (see src/main/web-server.ts). The page lives
// under /s/<secret>/, so every address below is relative to that.

import { useEffect, useState } from 'react'
import type { DocsApi, UiSettings } from '../../../shared/types'
import { DEFAULT_UI } from '../../../shared/types'
import { makeApi, type IpcLike } from '../../../preload/make-api'
import { t } from '../../../shared/i18n'

/** Running in a browser rather than the app window. */
export const isWeb = typeof window !== 'undefined' && !(window as { api?: unknown }).api

/** "/s/<secret>/" (with the trailing slash), or '' in the app window. */
export const webBase = isWeb ? (/^\/s\/[^/]+\//.exec(location.pathname)?.[0] ?? '/') : ''

/** "/d/<doc key>/", where the PC serves documents (put in the page by webIndex, web-server.ts). */
export const webDocBase = isWeb && typeof document !== 'undefined' ? (document.querySelector<HTMLMetaElement>('meta[name="doc-base"]')?.content ?? '') : ''

function encode(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v instanceof Uint8Array) {
      let s = ''
      for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode(...v.subarray(i, i + 0x8000))
      return { $bytes: btoa(s) }
    }
    return v
  })
}
function decode(text: string): unknown {
  return JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object' && typeof v.$bytes === 'string' && Object.keys(v).length === 1) {
      const s = atob(v.$bytes)
      const out = new Uint8Array(s.length)
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
      return out
    }
    return v
  })
}

// ---------- events from the PC (one connection for all listeners) ----------

const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
let source: EventSource | null = null
function connect(): void {
  if (source) return
  source = new EventSource(`${webBase}api/events`)
  source.onmessage = (e) => {
    const { channel, args } = decode(e.data) as { channel: string; args: unknown[] }
    for (const cb of listeners.get(channel) ?? []) cb(...args)
  }
}

const http: IpcLike = {
  async invoke(channel, ...args) {
    const res = await fetch(`${webBase}api/invoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: encode({ channel, args }) })
    if (res.headers.get('X-Bytes') === '1') return new Uint8Array(await res.arrayBuffer())
    if (res.status === 404) throw new Error(t('Liên kết này không còn dùng được. Mở lại bằng mã QR mới trong Cài đặt trên máy tính.'))
    const body = decode(await res.text()) as { value?: unknown; error?: string }
    if (body.error) throw new Error(body.error)
    return body.value
  },
  send() {
    // Nothing the phone sends without waiting matters to the PC (unsaved marks, window chores).
  },
  on(channel, cb) {
    connect()
    let set = listeners.get(channel)
    if (!set) listeners.set(channel, (set = new Set()))
    set.add(cb)
    return () => set!.delete(cb)
  }
}

const LOCAL_UI = 'web-ui'

/** Installs window.api for the browser (does nothing in the app window). */
export function installWebApi(): void {
  if (!isWeb) return
  const api: DocsApi = makeApi(http, () => '')
  // Look and language are the phone's own (the PC's settings are not changed from here).
  api.getUiSettings = async () => {
    const pc = await http.invoke('settings:get').catch(() => DEFAULT_UI)
    let mine: Partial<UiSettings> = {}
    try {
      mine = JSON.parse(localStorage.getItem(LOCAL_UI) ?? '{}')
    } catch {
      mine = {}
    }
    return { ...(pc as UiSettings), ...mine }
  }
  api.setUiSettings = async (ui) => {
    localStorage.setItem(LOCAL_UI, JSON.stringify(ui))
    return ui
  }
  api.setUnsaved = () => {}
  ;(window as unknown as { api: DocsApi }).api = api
  document.documentElement.classList.add('web')
  // A finger, not a mouse: bigger targets and swipes (see styles.css, EpubView).
  if (matchMedia('(pointer: coarse)').matches) document.documentElement.classList.add('touch')
}

const NARROW = '(max-width: 760px)'
/** Phone-sized screen right now (for a starting value; useNarrow follows changes). */
export const isNarrowNow = (): boolean => typeof matchMedia === 'function' && matchMedia(NARROW).matches
/** True on a phone-sized screen (the sidebar becomes a drawer). */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia(NARROW).matches)
  useEffect(() => {
    const mq = matchMedia(NARROW)
    const on = (): void => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}
