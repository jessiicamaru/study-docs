import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { DocEntry, SheetData, SheetSave } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { foldAccents } from '../../../shared/text'
import { errorMessage, loadLocal, saveLocal } from '../lib/docs'
import type { FindResult } from './reader'
import { cellNumber, markdownTable, parseCellRef, sortRows } from '../lib/sheet-tools'

// A CSV or XLSX file as a grid. Cells are edited in place (Enter / F2 / typing; Enter goes
// down, Tab goes right, Esc cancels); a block copied from Excel can be pasted. CSV files can
// also get or lose rows and columns. Formula cells (XLSX) show the value Excel saved and are
// read-only: nothing is calculated here.
//
// Also: Ctrl+F finds text in every sheet; Shift+click / Shift+arrows select a block (count, sum
// and average of its numbers are shown; Ctrl+C copies it, Delete empties it); the first row can
// be pinned as a header; CSV rows can be sorted by a column; rows can be filtered by text;
// Ctrl+G goes to a cell ("B12"); columns are widened by dragging their header's edge; a block
// can be copied as a Markdown table, to paste into a note.

/** What Ctrl+F uses (the same as the other document views). */
export interface SheetFind {
  find(query: string): Promise<FindResult>
  findStep(dir: 1 | -1): Promise<FindResult>
  clearFind(): void
}

interface Props {
  doc: DocEntry
  onError: (err: unknown) => void
  onInfo?: (text: string) => void
  onDirty: (dirty: boolean) => void
  onReady?: () => void
  findRef?: React.Ref<SheetFind>
}

interface CsvRow {
  orig?: number
  cells: string[]
}

/** Zero-based column -> "A", "B", ... "AA". */
const colName = (col: number): string => {
  let s = ''
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
const PAGE = 300

export default function SheetView({ doc, onError, onInfo, onDirty, onReady, findRef }: Props) {
  const [data, setData] = useState<SheetData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState(0)
  // XLSX: edited cells ("sheet:row:col" -> text). CSV: the rows as they are now.
  const [edits, setEdits] = useState<Map<string, string>>(new Map())
  const [rows, setRows] = useState<CsvRow[]>([])
  const [sel, setSel] = useState<{ r: number; c: number }>({ r: 0, c: 0 })
  // The other corner of a selected block (Shift+click / Shift+arrows); null: one cell.
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null)
  // Ctrl+F: the cells found (every sheet), and the one shown.
  const [found, setFound] = useState<{ tab: number; r: number; c: number }[]>([])
  const [foundAt, setFoundAt] = useState(0)
  // The first row is a header: it stays in view while scrolling, and sorting leaves it in place.
  const [pinned, setPinned] = useState<boolean>(() => loadLocal<boolean>(`sheet-pin:${doc.path}`, false))
  // Only the rows that contain this text are shown (the header row too, when pinned).
  const [filter, setFilter] = useState('')
  // Ctrl+G: the box where a cell's name is typed ("B12").
  const [gotoText, setGotoText] = useState<string | null>(null)
  // Column widths dragged by hand (px), per sheet; remembered for the file.
  const [widths, setWidths] = useState<Record<number, number>>({})
  const [editing, setEditing] = useState<{ r: number; c: number; draft: string } | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [saving, setSaving] = useState(false)
  // Ctrl+S: saved after the next render, so a cell just typed in is part of it.
  const [saveTick, setSaveTick] = useState(0)
  const gridRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const d = await window.api.loadSheet(doc.path)
      setData(d)
      setLoadError(null)
      setEdits(new Map())
      setRows(d.format === 'csv' ? d.sheets[0].rows.map((r, i) => ({ orig: i, cells: r.map((c) => c.text) })) : [])
      setEditing(null)
    } catch (err) {
      setLoadError(errorMessage(err))
    }
  }, [doc.path])
  useEffect(() => {
    void load().then(() => onReady?.())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  const sheet = data?.sheets[tab]
  const isCsv = data?.format === 'csv'
  const readOnly = sheet?.readOnly
  const original = useMemo(() => (isCsv && data ? data.sheets[0].rows.map((r) => r.map((c) => c.text)) : []), [data, isCsv])

  const rowCount = isCsv ? rows.length : (sheet?.rows.length ?? 0)
  const colCount = isCsv ? Math.max(1, ...rows.map((r) => r.cells.length)) : (sheet?.cols ?? 1)
  // A few empty rows and columns past the data, to type into (XLSX).
  const shownRows = Math.min(shown, rowCount + (isCsv ? 0 : 20))
  const shownCols = colCount + (isCsv ? 0 : 3)

  const baseCell = (r: number, c: number) => sheet?.rows[r]?.[c]
  const valueAt = (r: number, c: number): string =>
    isCsv ? (rows[r]?.cells[c] ?? '') : (edits.get(`${tab}:${r}:${c}`) ?? baseCell(r, c)?.text ?? '')
  const isFormula = (r: number, c: number): boolean => !isCsv && baseCell(r, c)?.kind === 'formula'
  // Column names of an Excel table: Excel keeps them in the table too, so they are changed there.
  const headerCells = useMemo(() => new Set(sheet?.tableHeaders ?? []), [sheet])
  const isTableHeader = (r: number, c: number): boolean => !isCsv && headerCells.has(`${r}:${c}`)
  const isChanged = (r: number, c: number): boolean =>
    isCsv ? rows[r]?.orig === undefined || (rows[r]?.cells[c] ?? '') !== (original[rows[r].orig!]?.[c] ?? '') : edits.has(`${tab}:${r}:${c}`)

  const csvDirty = useMemo(() => {
    if (!isCsv) return false
    if (rows.length !== original.length) return true
    return rows.some((r, i) => r.orig !== i || r.cells.length !== original[i].length || r.cells.some((v, j) => v !== original[i][j]))
  }, [rows, original, isCsv])
  const dirty = isCsv ? csvDirty : edits.size > 0
  const changeCount = isCsv ? rows.filter((r, i) => r.orig !== i || r.cells.join('\u0000') !== (original[i] ?? []).join('\u0000')).length + Math.max(0, original.length - rows.length) : edits.size
  useEffect(() => onDirty(dirty), [dirty, onDirty])

  /** Sets a cell; an XLSX cell set back to what the file has is no longer an edit. */
  const setCell = (r: number, c: number, text: string): void => {
    if (readOnly || isFormula(r, c) || isTableHeader(r, c)) return
    if (isCsv) {
      setRows((prev) => {
        const next = prev.slice()
        while (next.length <= r) next.push({ cells: [] })
        const cells = next[r].cells.slice()
        while (cells.length <= c) cells.push('')
        cells[c] = text
        next[r] = { ...next[r], cells }
        return next
      })
    } else {
      setEdits((prev) => {
        const next = new Map(prev)
        const key = `${tab}:${r}:${c}`
        if (text === (baseCell(r, c)?.text ?? '')) next.delete(key)
        else next.set(key, text)
        return next
      })
    }
  }

  const focusGrid = (): void => gridRef.current?.focus()
  /** The rows shown while filtering; null: all of them. */
  const visibleRows = useMemo(() => {
    const q = foldAccents(filter.trim())
    if (!q) return null
    const list: number[] = []
    for (let r = 0; r < rowCount; r++) {
      let hit = pinned && r === 0
      for (let c = 0; c < colCount && !hit; c++) hit = foldAccents(valueAt(r, c)).includes(q)
      if (hit) list.push(r)
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, rows, edits, tab, data, pinned, rowCount, colCount])
  const move = (dr: number, dc: number, extend = false): void => {
    if (extend) setAnchor((a) => a ?? sel)
    else setAnchor(null)
    setSel((s) => {
      let r = Math.max(0, Math.min(Math.max(shownRows - 1, 0), s.r + dr))
      if (visibleRows && dr && visibleRows.length) {
        const i = visibleRows.indexOf(s.r)
        r = visibleRows[Math.max(0, Math.min(visibleRows.length - 1, (i < 0 ? 0 : i) + dr))]
      }
      return { r, c: Math.max(0, Math.min(shownCols - 1, s.c + dc)) }
    })
  }
  // The selected block (one cell when there is no anchor).
  const block = anchor
    ? { r1: Math.min(anchor.r, sel.r), r2: Math.max(anchor.r, sel.r), c1: Math.min(anchor.c, sel.c), c2: Math.max(anchor.c, sel.c) }
    : { r1: sel.r, r2: sel.r, c1: sel.c, c2: sel.c }
  const inBlock = (r: number, c: number): boolean => r >= block.r1 && r <= block.r2 && c >= block.c1 && c <= block.c2
  const blockCells = (block.r2 - block.r1 + 1) * (block.c2 - block.c1 + 1)
  /** Count, sum and average of a block of several cells, like Excel's status bar. */
  const stats = useMemo(() => {
    if (blockCells < 2) return null
    let filled = 0
    let numbers = 0
    let sum = 0
    for (let r = block.r1; r <= block.r2; r++) {
      for (let c = block.c1; c <= block.c2; c++) {
        const v = valueAt(r, c)
        if (!v.trim()) continue
        filled++
        const n = cellNumber(v)
        if (n !== null) {
          numbers++
          sum += n
        }
      }
    }
    return { filled, numbers, sum, avg: numbers ? sum / numbers : 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.r1, block.r2, block.c1, block.c2, rows, edits, tab, data])
  const blockText = (): string => {
    const lines: string[] = []
    for (let r = block.r1; r <= block.r2; r++) {
      const cells: string[] = []
      for (let c = block.c1; c <= block.c2; c++) cells.push(valueAt(r, c))
      lines.push(cells.join('\t'))
    }
    return lines.join('\n')
  }

  // ---------- Ctrl+F ----------
  const foundKeys = useMemo(() => new Set(found.map((f) => `${f.tab}:${f.r}:${f.c}`)), [found])
  const current = found[foundAt]
  /** Text of any cell of any sheet, with the edits not saved yet. */
  const textAt = (s: number, r: number, c: number): string =>
    isCsv ? (rows[r]?.cells[c] ?? '') : (edits.get(`${s}:${r}:${c}`) ?? data?.sheets[s]?.rows[r]?.[c]?.text ?? '')
  const show = (f: { tab: number; r: number; c: number } | undefined): void => {
    if (!f) return
    if (f.tab !== tab) setTab(f.tab)
    setShown((n) => Math.max(n, f.r + PAGE))
    setAnchor(null)
    setSel({ r: f.r, c: f.c })
  }
  const findRefLatest = useRef({ found, foundAt, show, textAt })
  findRefLatest.current = { found, foundAt, show, textAt }
  useImperativeHandle(
    findRef,
    () => ({
      find: async (query) => {
        const q = foldAccents(query.trim())
        const list: { tab: number; r: number; c: number }[] = []
        if (q && data) {
          const { textAt: text } = findRefLatest.current
          data.sheets.forEach((sh, s) => {
            const height = isCsv ? rows.length : sh.rows.length
            const width = isCsv ? Math.max(0, ...rows.map((r) => r.cells.length)) : sh.cols
            for (let r = 0; r < height; r++) for (let c = 0; c < width; c++) if (foldAccents(text(s, r, c)).includes(q)) list.push({ tab: s, r, c })
            // Cells typed past the data (XLSX).
            if (!isCsv) {
              for (const key of edits.keys()) {
                const [ks, kr, kc] = key.split(':').map(Number)
                if (ks === s && (kr >= height || kc >= width) && foldAccents(edits.get(key)!).includes(q)) list.push({ tab: s, r: kr, c: kc })
              }
            }
          })
        }
        // The first match from the selected cell on (in this sheet), else the first one.
        const here = list.findIndex((f) => f.tab > tab || (f.tab === tab && (f.r > sel.r || (f.r === sel.r && f.c >= sel.c))))
        const at = here < 0 ? 0 : here
        setFound(list)
        setFoundAt(at)
        findRefLatest.current.show(list[at])
        return { index: at, total: list.length }
      },
      findStep: async (dir) => {
        const { found: list, foundAt: at, show: go } = findRefLatest.current
        if (!list.length) return { index: 0, total: 0 }
        const next = (at + dir + list.length) % list.length
        setFoundAt(next)
        go(list[next])
        return { index: next, total: list.length }
      },
      clearFind: () => {
        setFound([])
        setFoundAt(0)
      }
    }),
    [data, rows, edits, isCsv, tab, sel]
  )

  // ---------- column widths, Ctrl+G, Markdown ----------
  const widthKey = `sheet-widths:${doc.path}:${tab}`
  useEffect(() => setWidths(loadLocal<Record<number, number>>(widthKey, {})), [widthKey])
  const startResize = (c: number, e: React.PointerEvent<HTMLSpanElement>): void => {
    e.preventDefault()
    e.stopPropagation()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startW = handle.parentElement!.getBoundingClientRect().width
    let w = startW
    const onMove = (ev: PointerEvent): void => {
      w = Math.round(Math.max(40, Math.min(900, startW + ev.clientX - startX)))
      setWidths((prev) => ({ ...prev, [c]: w }))
    }
    const onUp = (): void => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      setWidths((prev) => {
        saveLocal(widthKey, prev)
        return prev
      })
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
  }
  const autoWidth = (c: number): void =>
    setWidths((prev) => {
      const next = { ...prev }
      delete next[c]
      saveLocal(widthKey, next)
      return next
    })
  const widthStyle = (c: number): React.CSSProperties | undefined => (widths[c] ? { width: widths[c], minWidth: widths[c], maxWidth: widths[c] } : undefined)

  const goTo = (text: string): void => {
    const ref = parseCellRef(text)
    setGotoText(null)
    if (!ref) {
      onInfo?.(t('"{0}" không phải tên ô (ví dụ: B12).', { 0: text }))
      focusGrid()
      return
    }
    setFilter('')
    setShown((n) => Math.max(n, ref.r + PAGE))
    setAnchor(null)
    setSel(ref)
    focusGrid()
  }

  /** The selected block (or the whole sheet when one cell is selected) as a Markdown table. */
  const copyMarkdown = (): void => {
    const whole = blockCells < 2
    const r1 = whole ? 0 : block.r1
    const r2 = whole ? Math.min(rowCount, 1000) - 1 : block.r2
    const c1 = whole ? 0 : block.c1
    const c2 = whole ? colCount - 1 : block.c2
    const grid: string[][] = []
    for (let r = r1; r <= r2; r++) {
      if (visibleRows && !visibleRows.includes(r)) continue
      const line: string[] = []
      for (let c = c1; c <= c2; c++) line.push(valueAt(r, c))
      grid.push(line)
    }
    void navigator.clipboard.writeText(markdownTable(grid)).then(
      () => onInfo?.(t('Đã chép {0} hàng dạng bảng Markdown: dán vào ghi chú hoặc bài .md.', { 0: Math.max(0, grid.length - 1) })),
      onError
    )
  }

  // ---------- pinned header row, sorting (CSV) ----------
  const togglePin = (): void => {
    setPinned((p) => {
      saveLocal(`sheet-pin:${doc.path}`, !p)
      return !p
    })
  }
  const sortBy = (dir: 1 | -1): void => {
    if (!isCsv || readOnly) return
    const col = sel.c
    setRows((prev) => (pinned ? [prev[0], ...sortRows(prev.slice(1), col, dir)] : sortRows(prev, col, dir)))
    setAnchor(null)
    setSel({ r: pinned ? 1 : 0, c: col })
    onInfo?.(dir === 1 ? t('Đã sắp xếp theo cột {0} (A→Z, nhỏ→lớn). Lưu để giữ thứ tự mới.', { 0: colName(col) }) : t('Đã sắp xếp theo cột {0} (Z→A, lớn→nhỏ). Lưu để giữ thứ tự mới.', { 0: colName(col) }))
  }
  const startEdit = (r: number, c: number, draft?: string): void => {
    if (readOnly) return onInfo?.(readOnly)
    if (isFormula(r, c)) return onInfo?.(t('Ô này có công thức: app chỉ hiện kết quả Excel đã lưu. Hãy sửa công thức trong Excel.'))
    if (isTableHeader(r, c)) return onInfo?.(t('Ô này là tên cột của một bảng Excel (Table): đổi tên cột trong Excel để bảng và công thức vẫn khớp.'))
    setEditing({ r, c, draft: draft ?? valueAt(r, c) })
  }
  // While a cell closes, the grid takes the focus back right away (not a frame later, or a key
  // typed fast after Enter/Tab would land in the closing cell); the cell's blur is then ignored.
  const closing = useRef(false)
  const closeCell = (keep: boolean, dr: number, dc: number): void => {
    if (!editing || closing.current) return
    closing.current = true
    if (keep) setCell(editing.r, editing.c, editing.draft)
    setEditing(null)
    move(dr, dc)
    focusGrid()
    closing.current = false
  }
  const commit = (dr: number, dc: number): void => closeCell(true, dr, dc)

  // Keep the selected cell in view.
  useEffect(() => {
    if (sel.r >= shown - 5) setShown((n) => n + PAGE)
    gridRef.current?.querySelector(`[data-cell="${sel.r}:${sel.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [sel, shown])

  const save = async (): Promise<void> => {
    if (!data || !dirty || saving) return
    setSaving(true)
    try {
      const payload: SheetSave = isCsv
        ? { format: 'csv', rows }
        : {
            format: 'xlsx',
            edits: [...edits].map(([key, text]) => {
              const [s, r, c] = key.split(':').map(Number)
              return { sheet: s, row: r, col: c, text }
            })
          }
      await window.api.saveSheet(doc.path, payload, data.mtime)
      await load()
      onInfo?.(t('Đã lưu.'))
    } catch (err) {
      onError(err)
      // Changed outside the app meanwhile: show the file as it is now (the message says so).
      const now = await window.api.loadSheet(doc.path).catch(() => null)
      if (now && Math.abs(now.mtime - data.mtime) > 1) await load()
    } finally {
      setSaving(false)
    }
  }
  useEffect(() => {
    if (saveTick) void save()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveTick])
  const discard = (): void => {
    if (data) {
      setEdits(new Map())
      setRows(isCsv ? data.sheets[0].rows.map((r, i) => ({ orig: i, cells: r.map((c) => c.text) })) : [])
      setEditing(null)
    }
  }

  // ---------- CSV rows and columns ----------
  const addRow = (): void => {
    setRows((prev) => {
      const next = prev.slice()
      next.splice(Math.min(sel.r + 1, next.length), 0, { cells: Array(colCount).fill('') })
      return next
    })
    setSel((s) => ({ r: s.r + 1, c: 0 }))
  }
  const deleteRow = (): void => {
    if (rows.length <= 1) return
    setRows((prev) => prev.filter((_, i) => i !== sel.r))
    setSel((s) => ({ ...s, r: Math.min(s.r, rows.length - 2) }))
  }
  const addCol = (): void => {
    setRows((prev) => prev.map((r) => {
      const cells = r.cells.slice()
      while (cells.length < colCount) cells.push('')
      cells.splice(sel.c + 1, 0, '')
      return { ...r, cells }
    }))
    setSel((s) => ({ ...s, c: s.c + 1 }))
  }
  const deleteCol = (): void => {
    if (colCount <= 1) return
    setRows((prev) => prev.map((r) => (r.cells.length > sel.c ? { ...r, cells: r.cells.filter((_, j) => j !== sel.c) } : r)))
    setSel((s) => ({ ...s, c: Math.min(s.c, colCount - 2) }))
  }

  /** Buttons of the bar leave the keyboard in the grid: typing goes on in the cells. */
  const keepFocus = (e: React.MouseEvent): void => e.preventDefault()
  const tool = (action: () => void): void => {
    if (editing) commit(0, 0)
    action()
    focusGrid()
  }
  // Ctrl+S anywhere in the sheet (the grid, a cell being typed in, a button of the bar).
  const onSaveKey = (e: React.KeyboardEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      e.stopPropagation()
      if (editing) {
        setCell(editing.r, editing.c, editing.draft)
        setEditing(null)
      }
      setSaveTick((n) => n + 1)
    }
  }
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (editing) return
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && e.key.toLowerCase() === 'c') {
      e.preventDefault()
      // A block: tab-separated lines, as Excel copies it.
      void navigator.clipboard.writeText(blockText()).catch(() => {})
      if (blockCells > 1) onInfo?.(t('Đã chép {0} ô.', { 0: blockCells }))
      return
    }
    if (ctrl && e.key.toLowerCase() === 'g') {
      e.preventDefault()
      setGotoText('')
      return
    }
    if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setAnchor({ r: 0, c: 0 })
      setSel({ r: Math.max(0, rowCount - 1), c: Math.max(0, colCount - 1) })
      return
    }
    if (ctrl) return
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (moves[e.key]) {
      e.preventDefault()
      move(...moves[e.key], e.shiftKey)
    } else if (e.key === 'Escape' && anchor) {
      e.preventDefault()
      e.stopPropagation()
      setAnchor(null)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      move(0, e.shiftKey ? -1 : 1)
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      startEdit(sel.r, sel.c)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      for (let r = block.r1; r <= block.r2; r++) for (let c = block.c1; c <= block.c2; c++) if (valueAt(r, c)) setCell(r, c, '')
    } else if (e.key.length === 1 && !e.altKey) {
      e.preventDefault()
      startEdit(sel.r, sel.c, e.key)
    }
  }

  // A block copied from Excel (tab-separated lines) fills the cells from the selected one.
  const onPaste = (e: React.ClipboardEvent): void => {
    if (editing || readOnly) return
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    e.preventDefault()
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
    lines.forEach((line, i) => line.split('\t').forEach((v, j) => setCell(sel.r + i, sel.c + j, v)))
  }

  if (loadError) return <div className="sheet-error">{loadError}</div>
  if (!data || !sheet) return <div className="sheet-loading">{t('Đang mở…')}</div>

  const cellRef = blockCells > 1 ? `${colName(block.c1)}${block.r1 + 1}:${colName(block.c2)}${block.r2 + 1}` : `${colName(sel.c)}${sel.r + 1}`
  return (
    <div className="sheet-view" onKeyDownCapture={onSaveKey}>
      <div className="sheet-bar">
        {gotoText !== null ? (
          <input
            className="sheet-ref sheet-goto"
            autoFocus
            value={gotoText}
            placeholder="B12"
            aria-label={t('Đi tới ô')}
            onChange={(e) => setGotoText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') goTo(gotoText)
              if (e.key === 'Escape') {
                e.stopPropagation()
                setGotoText(null)
                focusGrid()
              }
            }}
            onBlur={() => setGotoText(null)}
          />
        ) : (
          <button className="sheet-ref" title={t('Đi tới ô (Ctrl+G)')} onClick={() => setGotoText('')}>
            {cellRef}
          </button>
        )}
        <span className={`sheet-value ${isFormula(sel.r, sel.c) ? 'formula' : ''}`} title={valueAt(sel.r, sel.c)}>
          {isFormula(sel.r, sel.c) && <span className="fx">ƒ</span>}
          {valueAt(sel.r, sel.c)}
        </span>
        <input
          className={`sheet-filter ${filter.trim() ? 'on' : ''}`}
          type="search"
          value={filter}
          placeholder={t('Lọc hàng…')}
          aria-label={t('Chỉ hiện các hàng có chữ này')}
          title={t('Chỉ hiện các hàng có chữ này (không phân biệt dấu)')}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && filter) {
              e.stopPropagation()
              setFilter('')
            }
            if (e.key === 'Enter') focusGrid()
          }}
        />
        {visibleRows && <span className="sheet-filter-count">{t('{0} hàng', { 0: visibleRows.length - (pinned && visibleRows[0] === 0 ? 1 : 0) })}</span>}
        <span className="sheet-tools">
          <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(copyMarkdown)} title={t('Chép vùng đang chọn (hoặc cả sheet) dạng bảng Markdown')}>
            {t('⧉ Markdown')}
          </button>
          <button className={`btn small ${pinned ? 'on' : ''}`} onMouseDown={keepFocus} onClick={() => tool(togglePin)} aria-pressed={pinned} title={t('Hàng 1 là tiêu đề: luôn hiện khi cuộn, đứng yên khi sắp xếp')}>
            {t('📌 Hàng tiêu đề')}
          </button>
          {isCsv && !readOnly && (
            <>
              <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(() => sortBy(1))} title={t('Sắp xếp các hàng theo cột đang chọn, tăng dần')}>{t('A→Z')}</button>
              <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(() => sortBy(-1))} title={t('Sắp xếp các hàng theo cột đang chọn, giảm dần')}>{t('Z→A')}</button>
            </>
          )}
        </span>
        {isCsv && !readOnly && (
          <span className="sheet-tools">
            <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(addRow)} title={t('Thêm hàng bên dưới ô đang chọn')}>{t('+ Hàng')}</button>
            <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(addCol)} title={t('Thêm cột bên phải ô đang chọn')}>{t('+ Cột')}</button>
            <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(deleteRow)} disabled={rows.length <= 1} title={t('Xoá hàng đang chọn')}>{t('− Hàng')}</button>
            <button className="btn small" onMouseDown={keepFocus} onClick={() => tool(deleteCol)} disabled={colCount <= 1} title={t('Xoá cột đang chọn')}>{t('− Cột')}</button>
          </span>
        )}
        <span className="spacer" />
        {stats && (
          <span className="sheet-stats" title={t('Ô đang chọn: {0} ô', { 0: blockCells })}>
            {t('Đếm: {0}', { 0: stats.filled })}
            {stats.numbers > 0 && (
              <>
                {' · '}
                {t('Tổng: {0}', { 0: stats.sum.toLocaleString(undefined, { maximumFractionDigits: 6 }) })}
                {' · '}
                {t('TB: {0}', { 0: stats.avg.toLocaleString(undefined, { maximumFractionDigits: 4 }) })}
              </>
            )}
          </span>
        )}
        {dirty && <span className="sheet-dirty">{t('{0} thay đổi chưa lưu', { 0: changeCount })}</span>}
        {dirty && (
          <button className="btn small" onClick={discard} disabled={saving}>
            {t('Huỷ thay đổi')}
          </button>
        )}
        <button className="btn primary small" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? t('Đang lưu…') : t('Lưu (Ctrl+S)')}
        </button>
      </div>
      {(readOnly || sheet.truncated) && (
        <div className="sheet-note">{readOnly ?? t('File lớn: chỉ hiện {0} hàng và {1} cột đầu.', { 0: 5000, 1: 200 })}</div>
      )}
      <div
        className="sheet-grid"
        ref={gridRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 400 && shown < rowCount + 20) setShown((n) => n + PAGE)
        }}
      >
        <table>
          <thead>
            <tr>
              <th className="corner" />
              {Array.from({ length: shownCols }, (_, c) => (
                <th key={c} className={c >= block.c1 && c <= block.c2 ? 'on' : ''} style={widthStyle(c)}>
                  {colName(c)}
                  <span
                    className="col-resize"
                    title={t('Kéo để đổi độ rộng cột (bấm đúp: tự động)')}
                    onPointerDown={(e) => startResize(c, e)}
                    onDoubleClick={() => autoWidth(c)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(visibleRows ? visibleRows.slice(0, shown) : Array.from({ length: Math.max(shownRows, 1) }, (_, r) => r)).map((r) => (
              <tr key={r} className={pinned && r === 0 ? 'pinned' : undefined}>
                <th className={r >= block.r1 && r <= block.r2 ? 'on' : ''}>{r + 1}</th>
                {Array.from({ length: shownCols }, (_, c) => {
                  const kind = isCsv ? (/^-?[\d.,]+%?$/.test(valueAt(r, c)) ? 'number' : 'text') : (baseCell(r, c)?.kind ?? 'empty')
                  const selected = sel.r === r && sel.c === c
                  const isEditing = editing && editing.r === r && editing.c === c
                  return (
                    <td
                      key={c}
                      data-cell={`${r}:${c}`}
                      style={widthStyle(c)}
                      className={[
                        `k-${kind}`,
                        selected ? 'sel' : '',
                        blockCells > 1 && inBlock(r, c) ? 'in-block' : '',
                        foundKeys.has(`${tab}:${r}:${c}`) ? (current && current.tab === tab && current.r === r && current.c === c ? 'found now' : 'found') : '',
                        isChanged(r, c) ? 'changed' : '',
                        isTableHeader(r, c) ? 'table-header' : ''
                      ].join(' ')}
                      title={kind === 'formula' ? t('Công thức (chỉ xem): {0}', { 0: valueAt(r, c) }) : valueAt(r, c).length > 30 ? valueAt(r, c) : undefined}
                      onMouseDown={(e) => {
                        if (editing && !isEditing) commit(0, 0)
                        if (e.shiftKey) {
                          e.preventDefault()
                          setAnchor((a) => a ?? sel)
                        } else setAnchor(null)
                        setSel({ r, c })
                      }}
                      onDoubleClick={() => startEdit(r, c)}
                    >
                      {isEditing ? (
                        <input
                          autoFocus
                          className="sheet-input"
                          value={editing.draft}
                          onChange={(e) => setEditing({ ...editing, draft: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commit(e.shiftKey ? -1 : 1, 0)
                            } else if (e.key === 'Tab') {
                              e.preventDefault()
                              commit(0, e.shiftKey ? -1 : 1)
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              e.stopPropagation()
                              closeCell(false, 0, 0)
                            }
                          }}
                          onBlur={() => commit(0, 0)}
                        />
                      ) : (
                        valueAt(r, c)
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.format === 'xlsx' && data.sheets.length > 1 && (
        <div className="sheet-tabs" role="tablist">
          {data.sheets.map((s, i) => (
            <button
              key={i}
              role="tab"
              aria-selected={i === tab}
              className={i === tab ? 'active' : ''}
              onClick={() => {
                if (editing) commit(0, 0)
                setTab(i)
                setAnchor(null)
                setSel({ r: 0, c: 0 })
                setShown(PAGE)
              }}
            >
              {s.name}
              {[...edits.keys()].some((k) => k.startsWith(`${i}:`)) && <span className="dot" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
