// Highlights and notes written out of the app: as a Markdown file (to keep or share), or as a
// CSV file that Anki imports as flash cards (the note on the front, the highlighted passage on
// the back). Kept apart from the page so it can be tested.

import type { HighlightColor } from '../../../shared/types'
import { t, getLanguage } from '../../../shared/i18n'
import { orderNotes, type NoteItem } from './all-notes'

const COLOR_LABELS: Record<HighlightColor, string> = { yellow: 'Vàng', green: 'Xanh lá', blue: 'Xanh dương', pink: 'Hồng' }

function day(ts: number): string {
  return new Date(ts).toLocaleDateString(getLanguage() === 'en' ? 'en-GB' : 'vi-VN', { day: 'numeric', month: 'numeric', year: 'numeric' })
}

/** Every line of the passage as a Markdown quote. */
const quoteLines = (text: string): string =>
  text
    .trim()
    .split(/\r?\n/)
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')

/**
 * The notes as Markdown: a heading per document (latest change first), each highlight as a
 * quote, its note under it, then the page, colour and date.
 */
export function notesToMarkdown(items: NoteItem[], heading: string, now = Date.now()): string {
  const out: string[] = [`# ${heading}`, '', `*${t('Xuất từ Study Docs ngày {0} · {1} ghi chú', { 0: day(now), 1: items.length })}*`, '']
  for (const group of orderNotes(items, 'doc')) {
    out.push(`## ${group.doc!.title || group.doc!.name}`, '')
    for (const { a } of group.items) {
      out.push(quoteLines(a.quote), '')
      if (a.note.trim()) out.push(a.note.trim(), '')
      const where = [a.page ? t('Trang {0}', { 0: a.page }) : '', t(COLOR_LABELS[a.color] ?? a.color), day(a.updated || a.created)].filter(Boolean)
      out.push(`*${where.join(' · ')}*`, '')
    }
  }
  return out.join('\n').replace(/\n+$/, '\n')
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const html = (s: string): string => escapeHtml(s.trim()).replace(/\r?\n/g, '<br>')
const csvField = (s: string): string => `"${s.replace(/"/g, '""')}"`
/** Anki tags can't hold spaces. */
const ankiTag = (tag: string): string => tag.trim().replace(/\s+/g, '_')

export interface AnkiExport {
  csv: string
  /** Cards written. */
  cards: number
  /** Highlights left out because they have no note (nothing to ask on the front). */
  skipped: number
}

/**
 * Anki cards, one per highlight that has a note: the note on the front, the highlighted passage
 * and where it is from on the back, the document's tags as Anki tags. The header lines tell Anki
 * (2.1.54 and later) how to read the file, so it imports with no settings to change.
 */
export function notesToAnkiCsv(items: NoteItem[], tagsOf: (path: string) => string[]): AnkiExport {
  const lines = ['#separator:Comma', '#html:true', '#columns:Front,Back,Tags', '#tags column:3']
  let cards = 0
  for (const group of orderNotes(items, 'doc')) {
    const doc = group.doc!
    const tags = ['study-docs', ...tagsOf(doc.path)].map(ankiTag).filter(Boolean)
    for (const { a } of group.items) {
      if (!a.note.trim()) continue
      const source = [doc.title || doc.name, a.page ? t('trang {0}', { 0: a.page }) : ''].filter(Boolean).join(', ')
      const back = `${html(a.quote)}<br><br><small>— ${escapeHtml(source)}</small>`
      lines.push([csvField(html(a.note)), csvField(back), csvField([...new Set(tags)].join(' '))].join(','))
      cards++
    }
  }
  return { csv: lines.join('\n') + '\n', cards, skipped: items.length - cards }
}

/** A file name from a title: no characters Windows refuses, not too long. */
export function exportFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Study Docs'
}
