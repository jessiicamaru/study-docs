// Earlier versions of the notes written in the app (.md / .html). The editor saves by itself a
// moment after you stop typing, so a paragraph deleted by mistake would be gone for good. Before
// a save replaces a file, its old text is kept here:
//   %APPDATA%\Study Docs\history\<id of the file>\<time>.txt   (+ path.txt: which file it was)
// Not on every save: at most one copy every 10 minutes, except that a save removing a lot of
// text always keeps the text before it. The newest 30 versions of each file are kept.

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

export const KEEP_VERSIONS = 30
/** Saves closer together than this share one kept version. */
export const VERSION_GAP_MS = 10 * 60 * 1000

export interface NoteVersion {
  /** The time it was kept (ms), also its file name. */
  id: number
  /** Bytes (UTF-8). */
  size: number
}

/**
 * Whether the text before a save should be kept: nothing kept in the last 10 minutes, or the
 * save removes a lot (a deleted paragraph, a select-all + type).
 */
export function shouldKeep(before: string, after: string, lastKept: number | null, now: number): boolean {
  if (!before.trim() || before === after) return false
  if (lastKept === null || now - lastKept >= VERSION_GAP_MS) return true
  const removed = before.length - after.length
  return removed >= 200 || (before.length >= 40 && after.length < before.length * 0.6)
}

export class NoteHistory {
  constructor(private readonly dir: string) {}

  /** One folder per file, named after its path (Windows paths: any case). */
  private folderOf(absPath: string): string {
    const key = createHash('sha1').update(path.resolve(absPath).toLowerCase()).digest('hex').slice(0, 20)
    return path.join(this.dir, key)
  }

  async list(absPath: string): Promise<NoteVersion[]> {
    const folder = this.folderOf(absPath)
    const names = await fs.readdir(folder).catch(() => [] as string[])
    const out: NoteVersion[] = []
    for (const name of names) {
      const m = /^(\d+)\.txt$/.exec(name)
      if (!m) continue
      const stat = await fs.stat(path.join(folder, name)).catch(() => null)
      if (stat) out.push({ id: Number(m[1]), size: stat.size })
    }
    return out.sort((a, b) => b.id - a.id)
  }

  async read(absPath: string, id: number): Promise<string> {
    if (!Number.isSafeInteger(id)) throw new Error('bad version')
    return fs.readFile(path.join(this.folderOf(absPath), `${id}.txt`), 'utf8')
  }

  /**
   * Called before `absPath` is overwritten: keeps `before` if it should (see shouldKeep), or
   * always with `force` (restoring an old version keeps the text it replaces).
   */
  async beforeSave(absPath: string, before: string, after: string, now = Date.now(), force = false): Promise<boolean> {
    const versions = await this.list(absPath)
    const last = versions[0]
    if (last && (await this.read(absPath, last.id).catch(() => null)) === before) return false
    if (force ? !before.trim() || before === after : !shouldKeep(before, after, last?.id ?? null, now)) return false
    const folder = this.folderOf(absPath)
    await fs.mkdir(folder, { recursive: true })
    const id = last && now <= last.id ? last.id + 1 : now
    await fs.writeFile(path.join(folder, `${id}.txt`), before, 'utf8')
    await fs.writeFile(path.join(folder, 'path.txt'), path.resolve(absPath), 'utf8')
    for (const old of [{ id }, ...versions].slice(KEEP_VERSIONS)) await fs.rm(path.join(folder, `${old.id}.txt`), { force: true })
    return true
  }
}
