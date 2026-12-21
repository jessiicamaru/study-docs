// "Đọc tiếp": the place reached in each document is also sent to the PC (reading.json), so the
// next device to open it continues there. Each device keeps its own exact position too
// (localStorage, see DocView / EpubView); the PC's copy wins only when it is newer and from
// another device.

import type { Place } from '../../../shared/reading'
import { loadLocal, saveLocal } from './docs'
import { isNarrowNow, isWeb } from './web-api'

/** This browser or app window. */
const device: string = (() => {
  let id = loadLocal<string>('device-id', '')
  if (!id) {
    id = Math.random().toString(36).slice(2, 12)
    saveLocal('device-id', id)
  }
  return id
})()

/** When this device last saved a place in a document ("placeat:<id>", cleaned with positions). */
const localAtKey = (id: string): string => `placeat:${id}`

let cache: Record<string, Place> = {}
let loading: Promise<Record<string, Place>> | null = null

/** Asks the PC for every place (again); the result is kept for placeElsewhere(). */
export function loadPlaces(): Promise<Record<string, Place>> {
  loading ??= window.api
    .readingPlaces()
    .then((all) => (cache = { ...all, ...pendingPlaces() }))
    .catch(() => cache)
    .finally(() => (loading = null))
  return loading
}

export const cachedPlaces = (): Record<string, Place> => cache

/**
 * The place another device reached in this document after this device last read it, if any.
 * Pages that scroll: the y only fits a page as wide as where it was taken (else the heading).
 */
export function placeElsewhere(id: string): Place | null {
  const p = cache[id]
  if (!p || p.device === device || p.at <= loadLocal<number>(localAtKey(id), 0)) return null
  return p
}

/** The page is wide here (a PC window rather than a phone). */
export const wideHere = (): boolean => !isNarrowNow()

// Sends at most one place per document every few seconds (the last one wins).
const pending = new Map<string, Place>()
let timer: ReturnType<typeof setTimeout> | undefined
const pendingPlaces = (): Record<string, Place> => Object.fromEntries(pending)

function flush(): void {
  clearTimeout(timer)
  timer = undefined
  for (const [id, p] of pending) void window.api.setReadingPlace(id, p).catch(() => {})
  pending.clear()
}

/** Remembers where you are in a document (sent to the PC shortly after). */
export function rememberPlace(id: string, part: Omit<Place, 'at' | 'device' | 'phone'>): void {
  const p: Place = { ...part, at: Date.now(), device, phone: isWeb && isNarrowNow() }
  cache[id] = p
  saveLocal(localAtKey(id), p.at)
  pending.set(id, p)
  timer ??= setTimeout(flush, 4000)
}

if (typeof window !== 'undefined') {
  // Leaving the page (or the phone switching to another app): send what is waiting now.
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
    else void loadPlaces()
  })
  window.addEventListener('focus', () => void loadPlaces())
}
