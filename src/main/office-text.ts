// Titles and searchable text of PowerPoint (.pptx) and Jupyter notebooks (.ipynb). The files
// are only read. No Electron imports here, so this file is unit tested directly.

import JSZip from 'jszip'

const decodeXml = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')

/** The paragraphs of a DrawingML part (a slide, its notes): the text of each <a:p>. */
export function drawingParagraphs(xml: string): string[] {
  const out: string[] = []
  for (const p of xml.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) ?? []) {
    const text = [...p.matchAll(/<a:t>([^<]*)<\/a:t>|<a:t [^>]*>([^<]*)<\/a:t>|<a:br\/>/g)]
      .map((m) => (m[0] === '<a:br/>' ? '\n' : decodeXml(m[1] ?? m[2] ?? '')))
      .join('')
      .trim()
    if (text) out.push(text)
  }
  return out
}

/**
 * The parts of a zip these helpers read. The app's pages pass a JSZip (the file is already in
 * memory); search passes openZip (zip.ts), which reads only these parts from the disk, so a
 * presentation with a 500 MB video in it is not loaded whole.
 */
export interface ZipParts {
  names(): string[]
  text(name: string): Promise<string | null>
}

const partsOf = (zip: JSZip | ZipParts): ZipParts =>
  zip instanceof JSZip ? { names: () => Object.keys(zip.files), text: async (n) => (await zip.file(n)?.async('string')) ?? null } : zip

/** The slide files of a presentation, in the order they are shown. */
export async function slideFiles(source: JSZip | ZipParts): Promise<string[]> {
  const zip = partsOf(source)
  const names = new Set(zip.names())
  const pres = await zip.text('ppt/presentation.xml')
  const rels = await zip.text('ppt/_rels/presentation.xml.rels')
  if (pres && rels) {
    const targets = new Map<string, string>()
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
      const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
      if (id && target) targets.set(id, target.replace(/^\/?ppt\//, '').replace(/^\//, ''))
    }
    const ordered = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
      .map((m) => targets.get(m[1]))
      .filter((x): x is string => !!x)
      .map((t) => `ppt/${t}`)
      .filter((f) => names.has(f))
    if (ordered.length) return ordered
  }
  // No usable order: slide1, slide2, ... by number.
  return [...names]
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
}

/** The notes page of a slide, if it has one. */
export async function notesOf(source: JSZip | ZipParts, slide: string): Promise<string | null> {
  const zip = partsOf(source)
  const relsFile = slide.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels')
  const rels = await zip.text(relsFile)
  const target = rels && /Target="\.\.\/notesSlides\/([^"]+)"/.exec(rels)?.[1]
  return target ? await zip.text(`ppt/notesSlides/${target}`) : null
}

const MAX_TEXT = 3 * 1024 * 1024

/** Text of every slide and its notes, for search (from the bytes, or from the parts of a zip on disk). */
export async function pptxText(source: Uint8Array | Buffer | ZipParts): Promise<string> {
  const zip = source instanceof Uint8Array ? partsOf(await JSZip.loadAsync(source)) : source
  const parts: string[] = []
  let size = 0
  for (const slide of await slideFiles(zip)) {
    const xml = (await zip.text(slide)) ?? ''
    const notes = await notesOf(zip, slide)
    const text = [...drawingParagraphs(xml), ...(notes ? drawingParagraphs(notes) : [])].join('\n')
    parts.push(text)
    size += text.length
    if (size > MAX_TEXT) break
  }
  return parts.join('\n\n').slice(0, MAX_TEXT)
}

interface NotebookCell {
  cell_type?: string
  source?: string | string[]
}
const joined = (s: string | string[] | undefined): string => (Array.isArray(s) ? s.join('') : (s ?? ''))

export function parseNotebook(text: string): { cells: NotebookCell[]; language: string } {
  const nb = JSON.parse(text.replace(/^﻿/, '')) as { cells?: NotebookCell[]; metadata?: { kernelspec?: { language?: string }; language_info?: { name?: string } } }
  if (!nb || !Array.isArray(nb.cells)) throw new Error('not a notebook')
  return { cells: nb.cells, language: nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? 'python' }
}

/** Markdown and code of every cell (not the outputs), for search. */
export function notebookText(text: string): string {
  return parseNotebook(text)
    .cells.map((c) => joined(c.source))
    .join('\n\n')
    .slice(0, MAX_TEXT)
}

/** The first heading of a Markdown cell. */
export function notebookTitle(text: string): string {
  for (const c of parseNotebook(text).cells) {
    if (c.cell_type !== 'markdown') continue
    const m = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/m.exec(joined(c.source))
    if (m) return m[1].replace(/[*_`]/g, '').slice(0, 200)
  }
  return ''
}
