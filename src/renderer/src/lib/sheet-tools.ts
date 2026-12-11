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
