// A PowerPoint file (.pptx) as a reading page ("Chỉ chữ"): one section per slide with its title,
// its text (bullets keep their levels), tables and pictures, then the speaker's notes. The slides
// as they were designed are drawn by slide-layout.ts.

import JSZip from 'jszip'
import { notesOf, slideFiles } from '../../../main/office-text'
import { t } from '../../../shared/i18n'

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }

/** The text of a paragraph, with bold / italic / underline and line breaks. */
function runsHtml(p: Element): string {
  let out = ''
  for (const node of Array.from(p.childNodes)) {
    if (!(node instanceof Element)) continue
    if (node.localName === 'br') out += '<br>'
    if (node.localName !== 'r' && node.localName !== 'fld') continue
    const text = node.getElementsByTagNameNS(A, 't')[0]?.textContent ?? ''
    if (!text) continue
    const rPr = node.getElementsByTagNameNS(A, 'rPr')[0]
    let h = esc(text)
    if (rPr?.getAttribute('b') === '1') h = `<b>${h}</b>`
    if (rPr?.getAttribute('i') === '1') h = `<i>${h}</i>`
    if (rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none') h = `<u>${h}</u>`
    out += h
  }
  return out.trim()
}

/** Paragraphs of a text body: a list (with levels) when it is a bulleted body, else paragraphs. */
function bodyHtml(txBody: Element, bulleted: boolean): string {
  const paras = Array.from(txBody.getElementsByTagNameNS(A, 'p'))
    .map((p) => {
      const pPr = p.getElementsByTagNameNS(A, 'pPr')[0]
      const noBullet = !!pPr?.getElementsByTagNameNS(A, 'buNone')[0]
      const hasBullet = !!pPr && (!!pPr.getElementsByTagNameNS(A, 'buChar')[0] || !!pPr.getElementsByTagNameNS(A, 'buAutoNum')[0])
      return { html: runsHtml(p), level: Number(pPr?.getAttribute('lvl') ?? 0), bullet: (bulleted && !noBullet) || hasBullet }
    })
    .filter((p) => p.html)
  let out = ''
  let inList = false
  for (const p of paras) {
    if (p.bullet) {
      if (!inList) out += '<ul>'
      inList = true
      out += `<li class="lvl-${Math.min(p.level, 4)}">${p.html}</li>`
    } else {
      if (inList) out += '</ul>'
      inList = false
      out += `<p>${p.html}</p>`
    }
  }
  return out + (inList ? '</ul>' : '')
}

function tableHtml(tbl: Element): string {
  const rows = Array.from(tbl.getElementsByTagNameNS(A, 'tr')).map(
    (tr) =>
      '<tr>' +
      Array.from(tr.getElementsByTagNameNS(A, 'tc'))
        .map((tc) => `<td>${Array.from(tc.getElementsByTagNameNS(A, 'p')).map(runsHtml).filter(Boolean).join('<br>')}</td>`)
        .join('') +
      '</tr>'
  )
  return rows.length ? `<table>${rows.join('')}</table>` : ''
}

/** The text box that works as the title: the title placeholder, else the one with the biggest text (Canva, Google Slides). */
function titleShape(root: Element): Element | null {
  const shapes = Array.from(root.getElementsByTagNameNS(P, 'sp'))
  const textOf = (sp: Element): string => Array.from(sp.getElementsByTagNameNS(A, 't')).map((x) => x.textContent).join('').trim()
  const own = shapes.find((sp) => /^(title|ctrTitle)$/.test(sp.getElementsByTagNameNS(P, 'ph')[0]?.getAttribute('type') ?? '') && textOf(sp))
  if (own) return own
  let best: Element | null = null
  let size = 0
  for (const sp of shapes) {
    const text = textOf(sp)
    // A big number or letter is decoration, not a title.
    if (text.length < 3 || text.length > 120 || !/\p{L}{2}/u.test(text)) continue
    const sz = Math.max(0, ...Array.from(sp.getElementsByTagNameNS(A, 'rPr')).map((r) => Number(r.getAttribute('sz') ?? 0)))
    if (sz > size) [best, size] = [sp, sz]
  }
  return best
}

export function slideTitleOf(root: Element): string {
  const sp = titleShape(root)
  if (!sp) return ''
  return Array.from(sp.getElementsByTagNameNS(A, 'p'))
    .map((p) => Array.from(p.getElementsByTagNameNS(A, 't')).map((x) => x.textContent).join(''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The speaker's notes of a slide, as the box shown under it ('' when there are none). */
export async function slideNotesHtml(zip: JSZip, file: string): Promise<string> {
  const notesXml = await notesOf(zip, file)
  if (!notesXml) return ''
  let notes = ''
  const nd = new DOMParser().parseFromString(notesXml, 'application/xml')
  for (const sp of Array.from(nd.getElementsByTagNameNS(P, 'sp'))) {
    if (sp.getElementsByTagNameNS(P, 'ph')[0]?.getAttribute('type') !== 'body') continue
    const txBody = sp.getElementsByTagNameNS(P, 'txBody')[0]
    if (txBody) notes += bodyHtml(txBody, false)
  }
  return notes && `<aside class="slide-notes"><div class="slide-notes-head">${esc(t('Ghi chú của người trình bày'))}</div>${notes}</aside>`
}

interface Slide {
  title: string
  body: string
  notes: string
}

async function readSlide(zip: JSZip, file: string): Promise<Slide> {
  const xml = (await zip.file(file)?.async('string')) ?? ''
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  // Pictures: the slide's relationships point to ppt/media/...
  const relsXml = (await zip.file(file.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels'))?.async('string')) ?? ''
  const rels = new Map<string, string>()
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && target && !/TargetMode="External"/.test(m[0])) rels.set(id, target)
  }
  const picture = async (id: string | null): Promise<string> => {
    const target = id ? rels.get(id) : null
    if (!target) return ''
    const path = new URL(target, 'file:///ppt/slides/').pathname.slice(1)
    const ext = path.split('.').pop()?.toLowerCase() ?? ''
    const entry = MIME[ext] ? zip.file(path) : null
    if (!entry) return ''
    return `<figure><img alt="" src="data:${MIME[ext]};base64,${await entry.async('base64')}"></figure>`
  }

  const titled = titleShape(doc.documentElement)
  let title = ''
  const parts: string[] = []
  const walk = async (tree: Element): Promise<void> => {
    for (const el of Array.from(tree.children)) {
      if (el.localName === 'sp') {
        const ph = el.getElementsByTagNameNS(P, 'ph')[0]
        const type = ph?.getAttribute('type') ?? ''
        const txBody = el.getElementsByTagNameNS(P, 'txBody')[0]
        if (!txBody) continue
        if (el === titled || type === 'title' || type === 'ctrTitle') {
          title ||= Array.from(txBody.getElementsByTagNameNS(A, 'p')).map(runsHtml).filter(Boolean).join(' ')
          continue
        }
        if (type === 'sldNum' || type === 'dt' || type === 'ftr') continue
        // A content placeholder is bulleted by default; a text box is not.
        parts.push(bodyHtml(txBody, !!ph && type !== 'subTitle'))
      } else if (el.localName === 'pic') {
        const blip = el.getElementsByTagNameNS(A, 'blip')[0]
        parts.push(await picture(blip?.getAttributeNS(R, 'embed') ?? null))
      } else if (el.localName === 'graphicFrame') {
        const tbl = el.getElementsByTagNameNS(A, 'tbl')[0]
        if (tbl) parts.push(tableHtml(tbl))
      } else if (el.localName === 'grpSp') {
        await walk(el)
      }
    }
  }
  const tree = doc.getElementsByTagNameNS(P, 'spTree')[0]
  if (tree) await walk(tree)

  return { title, body: parts.filter(Boolean).join(''), notes: await slideNotesHtml(zip, file) }
}

/** The whole presentation as HTML (to be sanitized by the caller). */
export async function pptxToHtml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes)
  const files = await slideFiles(zip)
  if (!files.length) throw new Error(t('Không đọc được slide nào trong file PowerPoint này.'))
  const sections: string[] = []
  for (let i = 0; i < files.length; i++) {
    const s = await readSlide(zip, files[i])
    sections.push(
      // The number is drawn by CSS (data-slide), so the outline shows only the title.
      `<section class="slide"><h2 data-slide="${i + 1}">${s.title || esc(t('Slide {0}', { 0: i + 1 }))}</h2>` +
        (s.body || `<p class="slide-empty">${esc(t('(Slide này không có chữ)'))}</p>`) +
        s.notes +
        '</section>'
    )
  }
  return sections.join('')
}
