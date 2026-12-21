// Backing up by itself: every day or every week, the same file as "Sao lưu ra file…" (tags,
// status, highlights, notes, calendar) is written to a folder you pick, e.g. in OneDrive, so
// what lives only in %APPDATA% survives a broken disk or a new Windows. The newest 10 of these
// files are kept in that folder; files you saved there by hand are never touched.

import { replaceFile } from './json-store'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export type BackupEvery = 'off' | 'day' | 'week'

export interface AutoBackupSettings {
  every: BackupEvery
  /** Absolute folder path; '' until one is picked. */
  folder: string
}

export interface AutoBackupState {
  /** Last successful automatic backup (ms), or null. */
  last: number | null
  /** File written last time. */
  lastFile: string | null
  /** Why the last try failed, if it did. */
  error: string | null
}

export const KEEP_BACKUPS = 10
const PREFIX = 'Study Docs - auto '

export function sanitizeAutoBackup(input: Partial<AutoBackupSettings> | undefined): AutoBackupSettings {
  const every = input?.every === 'day' || input?.every === 'week' ? input.every : 'off'
  const folder = typeof input?.folder === 'string' && path.isAbsolute(input.folder) ? input.folder : ''
  return { every, folder }
}

/** Whether a backup is due: on, a folder picked, and a day (week) since the last one. */
export function isDue(s: AutoBackupSettings, last: number | null, now: number): boolean {
  if (s.every === 'off' || !s.folder) return false
  if (last === null) return true
  // A little early is fine: the app may be opened at a slightly different time each day.
  const gap = (s.every === 'day' ? 24 : 7 * 24) * 3600_000 - 2 * 3600_000
  return now - last >= gap
}

/** "Study Docs - auto 2026-12-17 0930.json" (local time; sorts by date). */
export function backupFileName(now: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${PREFIX}${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}${p(now.getMinutes())}.json`
}

/** The automatic backups among these file names, oldest first beyond the newest `keep`. */
export function backupsToRemove(names: string[], keep = KEEP_BACKUPS): string[] {
  const ours = names.filter((n) => n.startsWith(PREFIX) && n.endsWith('.json')).sort()
  return ours.slice(0, Math.max(0, ours.length - keep))
}

/** Writes one backup into the folder and removes the oldest automatic ones. Returns the file. */
export async function writeBackup(folder: string, data: unknown, now = new Date()): Promise<string> {
  const stat = await fs.stat(folder).catch(() => null)
  if (!stat?.isDirectory()) throw new Error('missing-folder')
  const file = path.join(folder, backupFileName(now))
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await replaceFile(tmp, file)
  for (const old of backupsToRemove(await fs.readdir(folder))) await fs.rm(path.join(folder, old), { force: true })
  return file
}
