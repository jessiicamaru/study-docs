// The "Liên kết" tab beside a document: the notes it links to with [[...]], and the notes that
// link to it (backlinks). Every Markdown note is scanned by the main process (cached by mtime).

import { useEffect, useMemo, useState } from 'react'
import type { DocEntry } from '../../../shared/types'
import { resolveWiki, type MdScan } from '../../../shared/md-scan'
import { t } from '../../../shared/i18n'
import { kindLabel } from '../lib/docs'

interface Props {
  doc: DocEntry
  allDocs: DocEntry[]
  onOpenDoc: (path: string) => void
  onError: (err: unknown) => void
}

export interface DocLinks {
  /** [[...]] in this note: the document each one means, or null when there is none. */
  outgoing: { target: string; doc: DocEntry | null }[]
  /** Notes with a [[...]] that means this document. */
  incoming: DocEntry[]
}

export function linksOf(doc: DocEntry, allDocs: DocEntry[], scans: Record<string, MdScan>): DocLinks {
  const byId = new Map(allDocs.map((d) => [d.path, d]))
  const outgoing = (scans[doc.path]?.links ?? []).map((target) => ({ target, doc: resolveWiki(target, allDocs, doc) }))
  const incoming: DocEntry[] = []
  for (const [id, scan] of Object.entries(scans)) {
    const from = byId.get(id)
    if (!from || id === doc.path) continue
    if (scan.links.some((l) => resolveWiki(l, allDocs, from)?.path === doc.path)) incoming.push(from)
  }
  incoming.sort((a, b) => a.title.localeCompare(b.title))
  return { outgoing, incoming }
}

export default function LinksPanel({ doc, allDocs, onOpenDoc, onError }: Props) {
  const [scans, setScans] = useState<Record<string, MdScan> | null>(null)
  // Again when this document (or any other, through allDocs) changes on disk.
  useEffect(() => {
    let alive = true
    window.api
      .scanNotes()
      .then((s) => alive && setScans(s))
      .catch(onError)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.path, doc.mtime, allDocs])
  const links = useMemo(() => (scans ? linksOf(doc, allDocs, scans) : null), [scans, doc, allDocs])
  if (!links) return <div className="empty">{t('Đang tải…')}</div>

  const row = (d: DocEntry) => (
    <button key={d.path} className="row doc" onClick={() => onOpenDoc(d.path)} title={d.rel}>
      <span className={`kind kind-${d.kind}`}>{kindLabel(d.kind, d.path)}</span>
      <span className="row-title">{d.title}</span>
    </button>
  )
  return (
    <div className="links-panel">
      <section>
        <h4>{t('Bài nhắc tới bài này ({0})', { 0: links.incoming.length })}</h4>
        {links.incoming.length ? links.incoming.map(row) : <p className="hint">{t('Chưa có bài nào. Trong một ghi chú Markdown, gõ [[ rồi tên bài này để liên kết tới nó.')}</p>}
      </section>
      {doc.kind === 'md' && (
        <section>
          <h4>{t('Bài này nhắc tới ({0})', { 0: links.outgoing.length })}</h4>
          {links.outgoing.length ? (
            links.outgoing.map(({ target, doc: d }) =>
              d ? (
                row(d)
              ) : (
                <div key={target} className="row doc missing" title={t('Chưa có bài nào tên "{0}".', { 0: target })}>
                  <span className="row-title">{target}</span>
                </div>
              )
            )
          ) : (
            <p className="hint">{t('Viết [[Tên bài]] để liên kết tới bài khác.')}</p>
          )}
        </section>
      )}
    </div>
  )
}
