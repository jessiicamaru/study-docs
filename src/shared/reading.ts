// Where you were in each document, kept on the PC (reading.json), so a document opened on the
// phone continues where the PC left off and the other way round ("Đọc tiếp" on Today).
// Each device also keeps its own exact position (localStorage); this one is the newest of all.

/** A place in a document. Books: a CFI. Pages that scroll: px from the top, and the heading there. */
export interface Place {
  /** When it was read there (ms). */
  at: number
  /** Which browser or app window (random id kept by that device). */
  device: string
  /** Read on a phone (a browser opened from "Mở trên điện thoại"). */
  phone: boolean
  y?: number
  /** Index of the outline entry being read (-1: none). */
  heading?: number
  /** The page was wide (a PC window) when y was taken: y only fits a page of the same width. */
  wide?: boolean
  cfi?: string
  percent?: number | null
  /** Chapter or heading being read, to show. */
  chapter?: string
}

/** Places kept (the most recently read). */
export const MAX_PLACES = 300

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

export function cleanPlace(v: unknown): Place | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const at = num(o.at)
  if (!at || typeof o.device !== 'string' || !o.device) return null
  const p: Place = { at, device: o.device.slice(0, 64), phone: o.phone === true }
  const y = num(o.y)
  if (y !== undefined && y >= 0) p.y = Math.round(y)
  const heading = num(o.heading)
  if (heading !== undefined) p.heading = Math.trunc(heading)
  if (typeof o.wide === 'boolean') p.wide = o.wide
  if (typeof o.cfi === 'string' && o.cfi.startsWith('epubcfi(') && o.cfi.length < 2000) p.cfi = o.cfi
  const percent = num(o.percent)
  if (percent !== undefined) p.percent = Math.min(100, Math.max(0, Math.round(percent)))
  if (typeof o.chapter === 'string' && o.chapter.trim()) p.chapter = o.chapter.trim().slice(0, 200)
  return p
}

/** Keeps valid places only, the newest MAX_PLACES. */
export function cleanPlaces(v: unknown): Record<string, Place> {
  if (!v || typeof v !== 'object') return {}
  const out: [string, Place][] = []
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    const p = cleanPlace(raw)
    if (p && id) out.push([id, p])
  }
  return Object.fromEntries(out.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_PLACES))
}

/** Renamed or moved documents: their places go with them. */
export function movePlaces(places: Record<string, Place>, moves: [string, string][]): Record<string, Place> {
  const map = new Map(moves)
  const out: Record<string, Place> = {}
  for (const [id, p] of Object.entries(places)) {
    const to = map.get(id) ?? id
    if (!out[to] || out[to].at < p.at) out[to] = p
  }
  return out
}
