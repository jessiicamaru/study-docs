// Small helpers of the spreadsheet view (numbers in cells, sorting rows). Unit tested.

/** A number as written in a cell ("1,234.5", "-3", "12%"), or null. */
export function cellNumber(text: string): number | null {
  const v = text.trim().replace(/\s/g, '')
  if (!v) return null
  const percent = v.endsWith('%')
  const core = percent ? v.slice(0, -1) : v
  if (!/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(core) || !/\d/.test(core)) return null
  const n = Number(core.replace(/,/g, ''))
  return Number.isFinite(n) ? (percent ? n / 100 : n) : null
}

/** Sorts rows by one column: numbers by value, text in Vietnamese order, empty cells last. */
export function sortRows<T extends { cells: string[] }>(rows: T[], col: number, dir: 1 | -1): T[] {
  const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' })
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = a.r.cells[col]?.trim() ?? ''
      const y = b.r.cells[col]?.trim() ?? ''
      if (!x || !y) return !x && !y ? a.i - b.i : !x ? 1 : -1
      const nx = cellNumber(x)
      const ny = cellNumber(y)
      const d = nx !== null && ny !== null ? nx - ny : nx !== null ? -1 : ny !== null ? 1 : collator.compare(x, y)
      return d * dir || a.i - b.i
    })
    .map((x) => x.r)
}

/** "B12" -> { r: 11, c: 1 } (zero-based); "$B$12" and lower case work too. Null when it isn't a cell name. */
export function parseCellRef(text: string): { r: number; c: number } | null {
  const m = /^\s*\$?([a-z]{1,3})\$?(\d{1,7})\s*$/i.exec(text)
  if (!m) return null
  let c = 0
  for (const ch of m[1].toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64)
  const r = Number(m[2])
  return r >= 1 ? { r: r - 1, c: c - 1 } : null
}

/** Rows as a Markdown table: the first row is the header. "|" and line breaks in cells are kept safe. */
export function markdownTable(rows: string[][]): string {
  if (!rows.length) return ''
  const width = Math.max(1, ...rows.map((r) => r.length))
  const cell = (v: string | undefined): string => (v ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim()
  const line = (r: string[]): string => `| ${Array.from({ length: width }, (_, i) => cell(r[i]) || ' ').join(' | ')} |`
  return [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n') + '\n'
}
