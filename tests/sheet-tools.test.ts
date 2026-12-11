import { describe, expect, it } from 'vitest'
import { cellNumber, sortRows } from '../src/renderer/src/lib/sheet-tools'

describe('numbers in cells', () => {
  it('reads numbers as they are written', () => {
    expect(cellNumber('42')).toBe(42)
    expect(cellNumber(' -3.5 ')).toBe(-3.5)
    expect(cellNumber('1,234.5')).toBe(1234.5)
    expect(cellNumber('12%')).toBe(0.12)
    expect(cellNumber('.5')).toBe(0.5)
  })
  it('text, dates and codes are not numbers', () => {
    for (const v of ['', 'abc', '2026-12-12', '1,23', '12a', '-', '1.2.3']) expect(cellNumber(v)).toBeNull()
  })
})

describe('sorting rows by a column', () => {
  const rows = (...vals: string[]) => vals.map((v) => ({ cells: ['x', v] }))
  const col = (list: { cells: string[] }[]) => list.map((r) => r.cells[1])
  it('numbers by value, text in Vietnamese order, empty cells last', () => {
    expect(col(sortRows(rows('10', '9', '', '100'), 1, 1))).toEqual(['9', '10', '100', ''])
    expect(col(sortRows(rows('10', '9', '', '100'), 1, -1))).toEqual(['100', '10', '9', ''])
    expect(col(sortRows(rows('Đức', 'an', 'Bình', 'ả'), 1, 1))).toEqual(['ả', 'an', 'Bình', 'Đức'])
  })
  it('numbers come before text; equal values keep their order', () => {
    const list = [{ cells: ['a', 'x'] }, { cells: ['b', '1'] }, { cells: ['c', 'x'] }]
    expect(sortRows(list, 1, 1).map((r) => r.cells[0])).toEqual(['b', 'a', 'c'])
  })
})

describe('cell names and Markdown tables', async () => {
  const { markdownTable, parseCellRef } = await import('../src/renderer/src/lib/sheet-tools')
  it('reads cell names', () => {
    expect(parseCellRef('B12')).toEqual({ r: 11, c: 1 })
    expect(parseCellRef(' $aa$3 ')).toEqual({ r: 2, c: 26 })
    for (const bad of ['', '12', 'B0', 'B-1', 'ABCD1', 'hello']) expect(parseCellRef(bad)).toBeNull()
  })
  it('writes a Markdown table, the first row as header, cells made safe', () => {
    expect(markdownTable([['Tên', 'Điểm'], ['An', '8'], ['A|B', 'x\ny']])).toBe('| Tên | Điểm |\n| --- | --- |\n| An | 8 |\n| A\\|B | x<br>y |\n')
    expect(markdownTable([['a', 'b'], ['c']])).toBe('| a | b |\n| --- | --- |\n| c |   |\n')
  })
})
