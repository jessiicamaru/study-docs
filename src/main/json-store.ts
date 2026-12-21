// A small JSON file in the app's data folder, kept in memory. Writes go one after another,
// through a temporary file (a crash never leaves half a file).

import { promises as fs } from 'node:fs'
import path from 'node:path'

/**
 * Renames a just-written temporary file over the real one. On Windows an antivirus or the search
 * indexer may hold the file for a moment (EPERM / EBUSY / EACCES): try again a few times.
 */
export async function replaceFile(tmp: string, target: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, target)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (attempt >= 6 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw err
      await new Promise((r) => setTimeout(r, 40 * (attempt + 1)))
    }
  }
}

export class JsonStore<T> {
  private value: T
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly file: string,
    initial: T
  ) {
    this.value = initial
  }

  /** Opens <dir>/<name>; a missing or unreadable file starts from empty(). */
  static async open<T>(dir: string, name: string, clean: (raw: unknown) => T, empty: () => T): Promise<JsonStore<T>> {
    const file = path.join(dir, name)
    let initial = empty()
    try {
      initial = clean(JSON.parse(await fs.readFile(file, 'utf8')))
    } catch {
      // No file yet: start empty.
    }
    return new JsonStore(file, initial)
  }

  get(): T {
    return this.value
  }

  /** Applies a change and writes the file; resolves with the new value. */
  change(apply: (current: T) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const next = apply(structuredClone(this.value))
      const tmp = `${this.file}.tmp`
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      await fs.writeFile(tmp, JSON.stringify(next), 'utf8')
      await replaceFile(tmp, this.file)
      this.value = next
      return next
    })
    this.queue = run.catch(() => {})
    return run
  }
}
