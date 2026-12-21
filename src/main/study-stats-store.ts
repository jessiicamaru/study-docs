// study-stats.json in the app's data folder: time per document per day, review answers per day.
// Writes go one after another, through a temporary file (a crash never leaves half a file).

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { cleanStats, dayKey, emptyStats, type StudyStats } from '../shared/study-stats'
import type { Grade } from '../shared/srs'
import { replaceFile } from './json-store'

/** At most this much time is added in one go (a stuck timer must not add a day). */
const MAX_ADD = 4 * 3600

export class StudyStatsStore {
  private stats: StudyStats = emptyStats()
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private readonly file: string) {}

  static async open(dir: string): Promise<StudyStatsStore> {
    const store = new StudyStatsStore(path.join(dir, 'study-stats.json'))
    try {
      store.stats = cleanStats(JSON.parse(await fs.readFile(store.file, 'utf8')))
    } catch {
      // No file yet (or unreadable): start empty.
    }
    return store
  }

  get(): StudyStats {
    return this.stats
  }

  private change(apply: (s: StudyStats) => void): Promise<StudyStats> {
    const run = this.queue.then(async () => {
      const next = structuredClone(this.stats)
      apply(next)
      const tmp = `${this.file}.tmp`
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      await fs.writeFile(tmp, JSON.stringify(next), 'utf8')
      await replaceFile(tmp, this.file)
      this.stats = next
      return next
    })
    this.queue = run.catch(() => {})
    return run
  }

  addTime(docId: string, seconds: number, now = Date.now()): Promise<StudyStats> {
    const s = Math.min(MAX_ADD, Math.round(seconds))
    if (!docId || !(s > 0)) return Promise.resolve(this.stats)
    return this.change((st) => {
      const day = (st.time[dayKey(now)] ??= {})
      day[docId] = (day[docId] ?? 0) + s
    })
  }

  addReview(grade: Grade, now = Date.now()): Promise<StudyStats> {
    return this.change((st) => {
      const day = (st.reviews[dayKey(now)] ??= {})
      day[grade] = (day[grade] ?? 0) + 1
    })
  }

  /**
   * Adds a backup's numbers. For each day (and document, and grade) the larger count is kept, so
   * restoring the same backup twice, or one taken from this data, adds nothing.
   */
  merge(other: StudyStats): Promise<StudyStats> {
    return this.change((st) => {
      for (const [day, docs] of Object.entries(other.time)) {
        const mine = (st.time[day] ??= {})
        for (const [id, sec] of Object.entries(docs)) mine[id] = Math.max(mine[id] ?? 0, sec)
      }
      for (const [day, grades] of Object.entries(other.reviews)) {
        const mine = (st.reviews[day] ??= {})
        for (const [g, n] of Object.entries(grades) as [keyof typeof grades, number][]) mine[g] = Math.max(mine[g] ?? 0, n)
      }
    })
  }

  /** A document was renamed or moved: its time goes with it. */
  moveDocs(moves: [string, string][]): Promise<StudyStats> {
    if (!moves.length) return Promise.resolve(this.stats)
    const map = new Map(moves)
    if (!Object.values(this.stats.time).some((docs) => Object.keys(docs).some((id) => map.has(id)))) return Promise.resolve(this.stats)
    return this.change((st) => {
      for (const docs of Object.values(st.time)) {
        for (const [from, to] of map) {
          if (docs[from] === undefined) continue
          docs[to] = (docs[to] ?? 0) + docs[from]
          delete docs[from]
        }
      }
    })
  }
}
