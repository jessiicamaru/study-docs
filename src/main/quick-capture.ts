// Quick capture: a global shortcut (Ctrl+Shift+Space) opens a small window from anywhere in
// Windows; what is typed there is added, with the date and time, to "Hộp thư.md" at the top of
// the first workspace folder. Pure parts here (tested); the window is made in index.ts.

import { t } from '../shared/i18n'

export const CAPTURE_SHORTCUT = 'CommandOrControl+Shift+Space'
export const INBOX_FILE = 'Hộp thư.md'

const pad = (n: number): string => String(n).padStart(2, '0')

/** The start of a new inbox. */
export function inboxHeader(): string {
  return t('# Hộp thư\n\nGhi nhanh bằng Ctrl+Shift+Space từ bất cứ đâu. Chuyển từng ý sang bài phù hợp rồi xoá ở đây.\n\n')
}

/**
 * One captured thought as a list item: "- 18/12/2026 09:30 — text". Further lines are indented
 * so they stay in the same item. Empty when there is nothing to keep.
 */
export function captureEntry(text: string, now: Date): string {
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
  while (lines.length && !lines[0].trim()) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  if (!lines.length) return ''
  const stamp = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`
  return `- ${stamp} — ${lines[0]}\n${lines
    .slice(1)
    .map((l) => (l ? `  ${l}\n` : '\n'))
    .join('')}`
}

/** What to write after the current end of the file (a line break first if it lacks one). */
export function appendText(current: string, entry: string): string {
  return current && !current.endsWith('\n') ? `\n${entry}` : entry
}
