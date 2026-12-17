import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { KEEP_VERSIONS, NoteHistory, VERSION_GAP_MS, shouldKeep } from '../src/main/note-history'
import { backupFileName, backupsToRemove, isDue, sanitizeAutoBackup, writeBackup } from '../src/main/auto-backup'

const T0 = new Date(2026, 11, 17, 9, 30).getTime()
const MIN = 60_000
const long = (n: number): string => 'x'.repeat(n)

describe('note history: when the text before a save is kept', () => {
  it('keeps the first save, then at most one copy every 10 minutes', () => {
    expect(shouldKeep('old text', 'new text', null, T0)).toBe(true)
    expect(shouldKeep('old text', 'old text!', T0, T0 + 3 * MIN)).toBe(false)
    expect(shouldKeep('old text', 'old text!', T0, T0 + VERSION_GAP_MS)).toBe(true)
  })
  it('always keeps it when a save removes a lot of text', () => {
    expect(shouldKeep(long(1000), long(700), T0, T0 + MIN)).toBe(true) // 300 characters gone
    expect(shouldKeep(long(100), long(50), T0, T0 + MIN)).toBe(true) // half gone
    expect(shouldKeep(long(100), long(95), T0, T0 + MIN)).toBe(false)
  })
  it('never keeps empty text or an unchanged file', () => {
    expect(shouldKeep('  \n', 'a', null, T0)).toBe(false)
    expect(shouldKeep('same', 'same', null, T0)).toBe(false)
  })
})

describe('note history: on disk', () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), 'sd-history-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('keeps versions per file, newest first, and reads them back', async () => {
    const h = new NoteHistory(dir)
    const note = 'D:\\Notes\\Bài 1.md'
    expect(await h.beforeSave(note, 'v1', 'v2', T0)).toBe(true)
    expect(await h.beforeSave(note, 'v2', 'v3', T0 + MIN)).toBe(false) // too soon
    expect(await h.beforeSave(note, 'v2 ' + long(300), 'v3', T0 + 2 * MIN)).toBe(true) // big deletion
    const list = await h.list(note)
    expect(list.map((v) => v.id)).toEqual([T0 + 2 * MIN, T0])
    expect(await h.read(note, T0)).toBe('v1')
    // Another case of the same Windows path is the same file; another file has its own list.
    expect((await h.list('d:\\notes\\BÀI 1.md'.replace('BÀI', 'Bài'))).length).toBe(2)
    expect(await h.list('D:\\Notes\\Bài 2.md')).toEqual([])
  })

  it('does not keep the same text twice, keeps it when forced (restore)', async () => {
    const h = new NoteHistory(dir)
    const note = path.join(dir, 'n.md')
    await h.beforeSave(note, 'same', 'b', T0)
    expect(await h.beforeSave(note, 'same', 'c', T0 + VERSION_GAP_MS)).toBe(false)
    expect(await h.beforeSave(note, 'now', 'restored', T0 + MIN, true)).toBe(true)
  })

  it(`keeps only the newest ${KEEP_VERSIONS}`, async () => {
    const h = new NoteHistory(dir)
    const note = path.join(dir, 'n.md')
    for (let i = 0; i < KEEP_VERSIONS + 5; i++) await h.beforeSave(note, `v${i}`, `v${i + 1}`, T0 + i * VERSION_GAP_MS)
    const list = await h.list(note)
    expect(list.length).toBe(KEEP_VERSIONS)
    expect(await h.read(note, list[list.length - 1].id)).toBe('v5')
  }, 20_000)
})

describe('automatic backup', () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), 'sd-backup-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is due once a day / week, only when on and a folder is picked', () => {
    const day = { every: 'day' as const, folder: 'D:\\OneDrive\\Backup' }
    expect(isDue(day, null, T0)).toBe(true)
    expect(isDue(day, T0, T0 + 12 * 3600_000)).toBe(false)
    expect(isDue(day, T0, T0 + 23 * 3600_000)).toBe(true) // the next morning, a bit earlier
    expect(isDue({ ...day, every: 'week' }, T0, T0 + 3 * 86_400_000)).toBe(false)
    expect(isDue({ ...day, every: 'week' }, T0, T0 + 7 * 86_400_000)).toBe(true)
    expect(isDue({ ...day, every: 'off' }, null, T0)).toBe(false)
    expect(isDue({ ...day, folder: '' }, null, T0)).toBe(false)
  })

  it('cleans its settings', () => {
    expect(sanitizeAutoBackup({ every: 'hourly' as never, folder: 'relative/path' })).toEqual({ every: 'off', folder: '' })
    expect(sanitizeAutoBackup(undefined)).toEqual({ every: 'off', folder: '' })
  })

  it('writes a dated file and keeps the newest 10 of its own files', async () => {
    writeFileSync(path.join(dir, 'Study Docs - sao lưu 2026-01-01.json'), '{}') // saved by hand
    for (let i = 1; i <= 10; i++) writeFileSync(path.join(dir, backupFileName(new Date(2026, 0, i, 8, 0))), '{}')
    const file = await writeBackup(dir, { app: 'study-docs' }, new Date(2026, 11, 17, 9, 30))
    expect(path.basename(file)).toBe('Study Docs - auto 2026-12-17 0930.json')
    const names = readdirSync(dir)
    expect(names.filter((n) => n.startsWith('Study Docs - auto')).length).toBe(10)
    expect(names).toContain('Study Docs - sao lưu 2026-01-01.json')
    expect(names).not.toContain(backupFileName(new Date(2026, 0, 1, 8, 0)))
    expect(backupsToRemove(['a.json', 'Study Docs - auto 2026-01-01 0800.json'], 0)).toEqual(['Study Docs - auto 2026-01-01 0800.json'])
  })

  it('fails clearly when the folder is gone', async () => {
    await expect(writeBackup(path.join(dir, 'missing'), {})).rejects.toThrow('missing-folder')
    mkdirSync(path.join(dir, 'ok'))
    await expect(writeBackup(path.join(dir, 'ok'), {})).resolves.toContain('Study Docs - auto')
  })
})
