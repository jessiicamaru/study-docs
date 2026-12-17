import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { drawingParagraphs, notebookText, notebookTitle, pptxText } from '../src/main/office-text'
import { openZip } from '../src/main/zip'

/** A small presentation: two slides (listed in reverse order of their file names), notes on one. */
export async function samplePptx(): Promise<Buffer> {
  const zip = new JSZip()
  const sp = (type: string | null, paras: string[]) =>
    `<p:sp><p:nvSpPr><p:nvPr>${type ? `<p:ph type="${type}"/>` : '<p:ph idx="1"/>'}</p:nvPr></p:nvSpPr><p:txBody>${paras.map((t) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
  const slide = (shapes: string) =>
    `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sld>`
  zip.file('ppt/presentation.xml', '<p:presentation xmlns:p="x" xmlns:r="y"><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>')
  zip.file('ppt/_rels/presentation.xml.rels', '<Relationships><Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="slide" Target="slides/slide2.xml"/></Relationships>')
  zip.file('ppt/slides/slide2.xml', slide(sp('ctrTitle', ['Cơ sở dữ liệu']) + sp(null, ['Bảng &amp; khoá', 'Chỉ mục'])))
  zip.file('ppt/slides/slide1.xml', slide(sp('title', ['Sharding']) + sp(null, ['Chia dữ liệu theo khoá'])))
  zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationships><Relationship Id="rId1" Type="notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>')
  zip.file('ppt/notesSlides/notesSlide1.xml', slide(sp('body', ['Nhớ giải thích hot key'])))
  return zip.generateAsync({ type: 'nodebuffer' })
}

describe('PowerPoint', () => {
  it('reads the text of each slide in the order shown, with the notes', async () => {
    const text = await pptxText(await samplePptx())
    expect(text.indexOf('Cơ sở dữ liệu')).toBeLessThan(text.indexOf('Sharding'))
    expect(text).toContain('Bảng & khoá')
    expect(text).toContain('Nhớ giải thích hot key')
  })
  it('search reads only the slide parts from the file on disk (not a big video next to them)', async () => {
    const zip = await JSZip.loadAsync(await samplePptx())
    zip.file('ppt/media/media1.mp4', Buffer.alloc(5 * 1024 * 1024, 7), { compression: 'DEFLATE' })
    const dir = mkdtempSync(path.join(tmpdir(), 'sd-pptx-'))
    try {
      const file = path.join(dir, 'video.pptx')
      writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
      const reader = await openZip(file)
      const read: string[] = []
      try {
        const text = await pptxText({
          names: () => reader.names(),
          text: async (n) => {
            read.push(n)
            return (await reader.read(n))?.toString('utf8') ?? null
          }
        })
        expect(text).toContain('Nhớ giải thích hot key')
        expect(read.some((n) => n.includes('media'))).toBe(false)
      } finally {
        await reader.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('paragraphs keep line breaks and entities', () => {
    expect(drawingParagraphs('<a:p><a:r><a:t>A &lt;b&gt;</a:t></a:r><a:br/><a:r><a:t>C</a:t></a:r></a:p><a:p></a:p>')).toEqual(['A <b>\nC'])
  })
})

describe('Jupyter notebooks', () => {
  const nb = JSON.stringify({
    metadata: { kernelspec: { language: 'python' } },
    cells: [
      { cell_type: 'code', source: ['import pandas'] },
      { cell_type: 'markdown', source: ['Intro\n', '## Phân tích *dữ liệu*\n'] },
      { cell_type: 'code', source: 'df.head()', outputs: [{ output_type: 'stream', text: 'ok' }] }
    ]
  })
  it('text of the cells (not the outputs), and the first heading as title', () => {
    expect(notebookText(nb)).toBe('import pandas\n\nIntro\n## Phân tích *dữ liệu*\n\n\ndf.head()')
    expect(notebookTitle(nb)).toBe('Phân tích dữ liệu')
  })
  it('refuses what is not a notebook', () => {
    expect(() => notebookText('{"a":1}')).toThrow()
    expect(() => notebookText('not json')).toThrow()
  })
})
