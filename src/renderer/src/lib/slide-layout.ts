// A PowerPoint file (.pptx) drawn slide by slide the way it was designed: backgrounds, theme
// colours and fonts, text where its box is, shapes, pictures, tables, charts and SmartArt.
// Animations, video and 3D effects are not drawn.
//
// Every length is in `cqw` (a share of the slide's width on screen), so a slide scales with the
// window without any script. Words are real HTML text: they can be found, highlighted and
// translated. Shapes are SVG under the text.

import JSZip from 'jszip'
import { slideFiles } from '../../../main/office-text'
import { t } from '../../../shared/i18n'
import { chartHtml } from './slide-chart'
import { arcTo, builtinGuides, guideArg, guideValue, presetPaths, type ShapePath } from './slide-shapes'
import { slideNotesHtml, slideTitleOf } from './slides'
import { at, colorIn, css, hex, kid, kids, num, svgOpen, type Rgba } from './slide-xml'

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const EMU = 9525 // per pixel (96 per inch)
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const relId = (el: Element | null | undefined, name = 'embed'): string | null => el?.getAttributeNS(R, name) || null

interface Rel {
  path: string
  type: string
  external: boolean
}
interface Part {
  root: Element
  rels: Map<string, Rel>
}
interface Theme {
  colors: Map<string, Rgba>
  major: string
  minor: string
  fills: Element[]
  lines: Element[]
  bgFills: Element[]
}
/** What the shapes of one slide need to know. `part` is the one being drawn (slide, layout, master). */
interface Ctx {
  part: Part
  layout: Part | null
  master: Part | null
  theme: Theme
  map: Map<string, string>
}
/** How a coordinate of the current group becomes a place in its box. */
interface Space {
  x: number
  y: number
  sx: number
  sy: number
}
interface Box {
  x: number
  y: number
  w: number
  h: number
  rot: number
  flipH: boolean
  flipV: boolean
}

export interface SlideLayout {
  html: string
  /** blob: URLs of the pictures, to revoke when the document is closed. */
  urls: string[]
}

export async function pptxLayout(bytes: Uint8Array): Promise<SlideLayout> {
  const zip = await JSZip.loadAsync(bytes)
  const files = await slideFiles(zip)
  if (!files.length) throw new Error(t('Không đọc được slide nào trong file PowerPoint này.'))
  const deck = new Deck(zip)
  try {
    await deck.open()
    let html = ''
    for (let i = 0; i < files.length; i++) html += await deck.slide(files[i], i + 1)
    return { html, urls: [...deck.urls.values()].filter(Boolean) }
  } catch (err) {
    for (const url of deck.urls.values()) if (url) URL.revokeObjectURL(url)
    throw err
  }
}

class Deck {
  urls = new Map<string, string>()
  private parts = new Map<string, Promise<Part | null>>()
  private themes = new Map<string, Theme>()
  private width = 9144000
  private height = 6858000
  private defaults: Element | null = null
  private tableStyles: Element | null = null
  private ids = 0

  constructor(private zip: JSZip) {}

  async open(): Promise<void> {
    const pres = await this.part('ppt/presentation.xml')
    const size = kid(pres?.root, 'sldSz')
    this.width = num(size?.getAttribute('cx'), this.width) || this.width
    this.height = num(size?.getAttribute('cy'), this.height) || this.height
    this.defaults = kid(pres?.root, 'defaultTextStyle')
    this.tableStyles = (await this.part('ppt/tableStyles.xml'))?.root ?? null
  }

  // ---------- parts, pictures, colours ----------

  private part(path: string): Promise<Part | null> {
    let p = this.parts.get(path)
    if (!p) this.parts.set(path, (p = this.readPart(path)))
    return p
  }
  private async readPart(path: string): Promise<Part | null> {
    const xml = await this.zip.file(path)?.async('string')
    if (!xml) return null
    const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
    const rels = new Map<string, Rel>()
    const relsXml = await this.zip.file(path.replace(/([^/]+)$/, '_rels/$1.rels'))?.async('string')
    if (relsXml) {
      for (const r of new DOMParser().parseFromString(relsXml, 'application/xml').documentElement.children) {
        const target = r.getAttribute('Target') ?? ''
        const external = r.getAttribute('TargetMode') === 'External'
        let full = target
        if (!external) {
          try {
            full = decodeURIComponent(new URL(target, `file:///${path}`).pathname.slice(1))
          } catch {
            continue
          }
        }
        rels.set(r.getAttribute('Id') ?? '', { path: full, type: (r.getAttribute('Type') ?? '').split('/').pop() ?? '', external })
      }
    }
    return { root, rels }
  }
  private async related(part: Part | null, type: string): Promise<Part | null> {
    for (const rel of part?.rels.values() ?? []) if (rel.type === type && !rel.external) return this.part(rel.path)
    return null
  }

  /** A blob: URL for a picture of the file; '' when the browser can't show its format (EMF, WMF). */
  private async picture(part: Part, id: string | null): Promise<string> {
    const rel = id ? part.rels.get(id) : null
    if (!rel || rel.external) return ''
    const known = this.urls.get(rel.path)
    if (known !== undefined) return known
    const type = MIME[rel.path.split('.').pop()?.toLowerCase() ?? '']
    const file = type ? this.zip.file(rel.path) : null
    const url = file ? URL.createObjectURL(new Blob([(await file.async('uint8array')) as Uint8Array<ArrayBuffer>], { type })) : ''
    this.urls.set(rel.path, url)
    return url
  }

  private async themeOf(master: Part | null): Promise<Theme> {
    const part = await this.related(master, 'theme')
    const key = [...(master?.rels.values() ?? [])].find((r) => r.type === 'theme')?.path ?? ''
    const known = this.themes.get(key)
    if (known) return known
    const el = kid(part?.root, 'themeElements')
    const colors = new Map<string, Rgba>()
    for (const c of at(el, 'clrScheme')?.children ?? []) {
      const rgb = colorIn(c, () => null)
      if (rgb) colors.set(c.localName, rgb)
    }
    for (const [name, value] of Object.entries({ dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' })) {
      if (!colors.has(name)) colors.set(name, hex(value)!)
    }
    const font = (which: string): string => at(el, 'fontScheme', which, 'latin')?.getAttribute('typeface') || 'Calibri'
    const list = (name: string): Element[] => [...(at(el, 'fmtScheme', name)?.children ?? [])]
    const theme = { colors, major: font('majorFont'), minor: font('minorFont'), fills: list('fillStyleLst'), lines: list('lnStyleLst'), bgFills: list('bgFillStyleLst') }
    this.themes.set(key, theme)
    return theme
  }

  /** `ph` stands for "the colour of the shape" in the styles of a theme. */
  private color(el: Element | null | undefined, ctx: Ctx, ph: Rgba | null = null): Rgba | null {
    return colorIn(el, (name) => (name === 'phClr' ? ph : (ctx.theme.colors.get(ctx.map.get(name) ?? name) ?? null)))
  }

  private len(emu: number): string {
    return `${Math.round((emu / this.width) * 1e6) / 1e4}cqw`
  }

  // ---------- slides ----------

  async slide(path: string, index: number): Promise<string> {
    const part = await this.part(path)
    const title = part ? slideTitleOf(part.root) : ''
    // The number and the title are drawn by CSS / read by the outline: no text twice on the page.
    let html = `<section class="slide"><h2 data-slide="${index}" data-title="${esc(title || t('Slide {0}', { 0: index }))}"></h2>`
    if (part) {
      const layout = await this.related(part, 'slideLayout')
      const master = await this.related(layout ?? part, 'slideMaster')
      const map = new Map<string, string>()
      for (const a of kid(master?.root, 'clrMap')?.attributes ?? []) map.set(a.name, a.value)
      if (!map.size) for (const [a, b] of [['bg1', 'lt1'], ['tx1', 'dk1'], ['bg2', 'lt2'], ['tx2', 'dk2']]) map.set(a, b)
      const override = at(part.root, 'clrMapOvr', 'overrideClrMapping') ?? at(layout?.root, 'clrMapOvr', 'overrideClrMapping')
      for (const a of override?.attributes ?? []) map.set(a.name, a.value)
      const ctx: Ctx = { part, layout, master, theme: await this.themeOf(master), map }

      let body = await this.background(ctx)
      const own = part.root.getAttribute('showMasterSp') !== '0'
      const space: Space = { x: 0, y: 0, sx: 1, sy: 1 }
      let under = ''
      if (own && master && layout?.root.getAttribute('showMasterSp') !== '0') under += await this.tree(at(master.root, 'cSld', 'spTree'), { ...ctx, part: master }, space, true)
      if (own && layout) under += await this.tree(at(layout.root, 'cSld', 'spTree'), { ...ctx, part: layout }, space, true)
      if (under) body += `<div class="s-under">${under}</div>`
      body += await this.tree(at(part.root, 'cSld', 'spTree'), ctx, space, false)
      const text = ctx.theme.colors.get(map.get('tx1') ?? 'dk1')!
      html += `<div class="slide-stage" style="aspect-ratio:${this.width}/${this.height};color:${css(text)}"><div class="s-page">${body}</div></div>`
    }
    const notes = await slideNotesHtml(this.zip, path)
    return html + notes + '</section>'
  }

  private async background(ctx: Ctx): Promise<string> {
    for (const part of [ctx.part, ctx.layout, ctx.master]) {
      const bg = at(part?.root, 'cSld', 'bg')
      if (!part || !bg) continue
      const own = { ...ctx, part }
      const ref = kid(bg, 'bgRef')
      const fill = ref ? this.styleFill(ref, ctx) : kid(bg, 'bgPr')
      const [w, h] = [this.width / EMU, this.height / EMU]
      // A picture of the theme belongs to the theme's own files.
      const from = ref ? { ...own, part: (await this.related(ctx.master, 'theme')) ?? part } : own
      const paint = await this.paint(fill, from, w, h, ref ? this.color(ref, ctx) : null)
      if (paint.fill === 'none' && !paint.over) return ''
      return `<div class="s-bg">${svgOpen(w, h)}${paint.defs}<rect width="${w}" height="${h}" fill="${paint.fill}"/>${paint.over}</svg></div>`
    }
    return ''
  }

  /** The fill a style reference points to, wrapped so that its children can be looked up by name. */
  private styleFill(ref: Element, ctx: Ctx): Element | null {
    const idx = num(ref.getAttribute('idx'))
    const el = idx > 1000 ? ctx.theme.bgFills[idx - 1001] : idx > 0 ? ctx.theme.fills[idx - 1] : null
    if (!el) return null
    const box = el.ownerDocument.createElementNS(null, 'fill')
    box.append(el.cloneNode(true))
    return box
  }

  /** The fill of an element, as an SVG paint (`fill`), what it needs (`defs`), and a picture to lay over. */
  private async paint(el: Element | null, ctx: Ctx, w: number, h: number, ph: Rgba | null, clip = ''): Promise<{ fill: string; defs: string; over: string; found: boolean }> {
    const none = { fill: 'none', defs: '', over: '', found: false }
    for (const f of el?.children ?? []) {
      switch (f.localName) {
        case 'noFill':
          return { ...none, found: true }
        case 'solidFill': {
          const c = this.color(f, ctx, ph)
          return { ...none, fill: c ? css(c) : 'none', found: true }
        }
        case 'pattFill': {
          const [fg, bg] = [this.color(kid(f, 'fgClr'), ctx, ph), this.color(kid(f, 'bgClr'), ctx, ph)]
          if (!fg || !bg) return { ...none, fill: css(fg ?? bg ?? hex('FFFFFF')!), found: true }
          const id = `s${++this.ids}`
          return { ...none, found: true, fill: `url(#${id})`, defs: `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${css(bg)}"/><rect width="2" height="6" fill="${css(fg)}"/></pattern></defs>` }
        }
        case 'gradFill': {
          const stops = kids(kid(f, 'gsLst'), 'gs')
            .map((g) => ({ pos: num(g.getAttribute('pos')) / 1000, c: this.color(g, ctx, ph) }))
            .filter((s): s is { pos: number; c: Rgba } => !!s.c)
            .sort((a, b) => a.pos - b.pos)
          if (!stops.length) return { ...none, found: true }
          const id = `s${++this.ids}`
          const body = stops.map((s) => `<stop offset="${s.pos}%" stop-color="${css({ ...s.c, a: 1 })}" stop-opacity="${s.c.a}"/>`).join('')
          const path = kid(f, 'path')
          let defs: string
          if (path) {
            const r = kid(path, 'fillToRect')
            const mid = (a: string, b: string): number => (num(r?.getAttribute(a)) + 100000 - num(r?.getAttribute(b))) / 200000
            const [cx, cy] = r ? [mid('l', 'r'), mid('t', 'b')] : [0.5, 0.5]
            const far = Math.hypot(Math.max(cx, 1 - cx), Math.max(cy, 1 - cy))
            defs = `<defs><radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${far.toFixed(3)}">${body}</radialGradient></defs>`
          } else {
            const a = (num(kid(f, 'lin')?.getAttribute('ang')) / 60000) * (Math.PI / 180)
            const [x, y] = [Math.cos(a), Math.sin(a)]
            const k = (Math.abs(x) + Math.abs(y)) / 2
            const p = (v: number): string => v.toFixed(4)
            defs = `<defs><linearGradient id="${id}" x1="${p(0.5 - x * k)}" y1="${p(0.5 - y * k)}" x2="${p(0.5 + x * k)}" y2="${p(0.5 + y * k)}">${body}</linearGradient></defs>`
          }
          return { ...none, found: true, fill: `url(#${id})`, defs }
        }
        case 'blipFill':
          return { ...none, found: true, over: await this.imageIn(f, ctx, w, h, clip, ph) }
      }
    }
    return none
  }

  /** A picture filling a w x h box, cropped and stretched as the file says. */
  private async imageIn(blipFill: Element, ctx: Ctx, w: number, h: number, clip: string, ph: Rgba | null = null): Promise<string> {
    const blip = kid(blipFill, 'blip')
    const svg = blip && [...blip.getElementsByTagName('*')].find((e) => e.localName === 'svgBlip')
    const url = (svg && (await this.picture(ctx.part, relId(svg)))) || (await this.picture(ctx.part, relId(blip)))
    if (!url) {
      if (!blip) return ''
      // EMF and WMF drawings: say there is something here.
      return `<rect width="${w}" height="${h}" fill="rgba(128,128,128,.08)" stroke="rgba(128,128,128,.6)" stroke-dasharray="6 4"><title>${esc(t('Ảnh ở định dạng app chưa vẽ được (EMF/WMF)'))}</title></rect>`
    }
    const side = (el: Element | null, k: string): number => num(el?.getAttribute(k)) / 100000
    const dest = at(blipFill, 'stretch', 'fillRect')
    const [dx, dy] = [side(dest, 'l') * w, side(dest, 't') * h]
    const [dw, dh] = [w * (1 - side(dest, 'l') - side(dest, 'r')), h * (1 - side(dest, 't') - side(dest, 'b'))]
    const src = kid(blipFill, 'srcRect')
    const kw = Math.max(0.01, 1 - side(src, 'l') - side(src, 'r'))
    const kh = Math.max(0.01, 1 - side(src, 't') - side(src, 'b'))
    const [iw, ih] = [dw / kw, dh / kh]
    const alpha = num(kid(blip, 'alphaModFix')?.getAttribute('amt'), 100000) / 100000
    const fit = kid(blipFill, 'tile') ? 'xMidYMid slice' : 'none'
    const id = `s${++this.ids}`
    // Two colours (often the background of a theme): dark parts take the first, light parts the second.
    const duo = [...(kid(blip, 'duotone')?.children ?? [])].map((c) => {
      const one = c.ownerDocument.createElementNS(null, 'c')
      one.append(c.cloneNode(true))
      return this.color(one, ctx, ph)
    })
    let tint = ''
    if (duo[0] && duo[1]) {
      const [a, b] = [duo[0], duo[1]]
      const row = (k: 'r' | 'g' | 'b'): string => [0.2126, 0.7152, 0.0722].map((l) => ((l * (b[k] - a[k])) / 255).toFixed(4)).join(' ') + ` 0 ${(a[k] / 255).toFixed(4)}`
      tint = `<filter id="${id}d" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${row('r')} ${row('g')} ${row('b')} 0 0 0 1 0"/></filter>`
    }
    return (
      `<defs>${tint}<clipPath id="${id}">${clip || `<rect width="${w}" height="${h}"/>`}</clipPath></defs><g clip-path="url(#${id})">` +
      `<image href="${url}" x="${(dx - side(src, 'l') * iw).toFixed(2)}" y="${(dy - side(src, 't') * ih).toFixed(2)}" width="${iw.toFixed(2)}" height="${ih.toFixed(2)}" preserveAspectRatio="${fit}"${alpha < 1 ? ` opacity="${alpha}"` : ''}${tint ? ` filter="url(#${id}d)"` : ''}/></g>`
    )
  }

  // ---------- shapes ----------

  private async tree(tree: Element | null, ctx: Ctx, space: Space, noPlaceholders: boolean): Promise<string> {
    let out = ''
    for (const el of tree?.children ?? []) out += await this.node(el, ctx, space, noPlaceholders)
    return out
  }

  private async node(el: Element, ctx: Ctx, space: Space, noPh: boolean): Promise<string> {
    if (el.localName === 'AlternateContent') {
      const fallback = kid(el, 'Fallback')
      return this.tree(fallback?.children.length ? fallback : kid(el, 'Choice'), ctx, space, noPh)
    }
    const nv = [...el.children].find((c) => /^nv/.test(c.localName))
    if (!nv || kid(nv, 'cNvPr')?.getAttribute('hidden') === '1') return ''
    const ph = at(nv, 'nvPr', 'ph')
    if (ph && noPh) return ''
    switch (el.localName) {
      case 'sp':
      case 'cxnSp':
      case 'pic':
        return this.shape(el, ph, ctx, space)
      case 'grpSp': {
        const xfrm = at(el, 'grpSpPr', 'xfrm')
        const box = this.box(xfrm, space)
        if (!box) return this.tree(el, ctx, space, noPh)
        const [off, ext] = [kid(xfrm, 'chOff'), kid(xfrm, 'chExt')]
        const inner: Space = {
          x: num(off?.getAttribute('x')),
          y: num(off?.getAttribute('y')),
          sx: box.w / (num(ext?.getAttribute('cx')) || box.w || 1),
          sy: box.h / (num(ext?.getAttribute('cy')) || box.h || 1)
        }
        return `<div class="s-box" style="${this.place(box, true)}">${await this.tree(el, ctx, inner, noPh)}</div>`
      }
      case 'graphicFrame':
        return this.frame(el, ph, ctx, space)
      default:
        return ''
    }
  }

  private box(xfrm: Element | null, s: Space): Box | null {
    const [off, ext] = [kid(xfrm, 'off'), kid(xfrm, 'ext')]
    if (!xfrm || !off || !ext) return null
    const flag = (k: string): boolean => /^(1|true)$/.test(xfrm.getAttribute(k) ?? '')
    return {
      x: (num(off.getAttribute('x')) - s.x) * s.sx,
      y: (num(off.getAttribute('y')) - s.y) * s.sy,
      w: num(ext.getAttribute('cx')) * s.sx,
      h: num(ext.getAttribute('cy')) * s.sy,
      rot: num(xfrm.getAttribute('rot')) / 60000,
      flipH: flag('flipH'),
      flipV: flag('flipV')
    }
  }
  private place(b: Box, flip: boolean): string {
    const turn = (b.rot ? `rotate(${b.rot}deg) ` : '') + (flip && (b.flipH || b.flipV) ? `scale(${b.flipH ? -1 : 1},${b.flipV ? -1 : 1})` : '')
    return `left:${this.len(b.x)};top:${this.len(b.y)};width:${this.len(b.w)};height:${this.len(b.h)};${turn ? `transform:${turn.trim()};` : ''}`
  }

  /** The placeholders of the layout and of the master a shape takes its place and styles from. */
  private inherited(ph: Element | null, ctx: Ctx): Element[] {
    if (!ph) return []
    const list = (part: Part | null): Element[] =>
      [...(at(part?.root, 'cSld', 'spTree')?.children ?? [])].filter((e) => [...e.children].some((c) => at(c, 'nvPr', 'ph')))
    const phOf = (e: Element): Element => [...e.children].map((c) => at(c, 'nvPr', 'ph')).find(Boolean)!
    const kind = (p: Element): string => {
      const type = p.getAttribute('type') ?? 'obj'
      return /^(ctrTitle|title)$/.test(type) ? 'title' : /^(dt|ftr|sldNum|hdr)$/.test(type) ? type : 'body'
    }
    const idx = ph.getAttribute('idx')
    const layouts = list(ctx.layout)
    const fromLayout =
      (idx && layouts.find((e) => phOf(e).getAttribute('idx') === idx)) ||
      layouts.find((e) => (phOf(e).getAttribute('type') ?? 'obj') === (ph.getAttribute('type') ?? 'obj')) ||
      layouts.find((e) => kind(ph) !== 'body' && kind(phOf(e)) === kind(ph))
    const fromMaster = list(ctx.master).find((e) => kind(phOf(e)) === kind(fromLayout ? phOf(fromLayout) : ph))
    return [fromLayout, fromMaster].filter((e): e is Element => !!e)
  }

  private async shape(el: Element, ph: Element | null, ctx: Ctx, space: Space): Promise<string> {
    const parents = this.inherited(ph, ctx)
    const spPr = kid(el, 'spPr')
    const box = this.box(kid(spPr, 'xfrm'), space) ?? parents.map((p) => this.box(at(p, 'spPr', 'xfrm'), { x: 0, y: 0, sx: 1, sy: 1 })).find(Boolean)
    // A file without sizes (some generators): text still has to be readable.
    const b: Box = box ?? { x: this.width * 0.05, y: this.height * (/itle$/.test(ph?.getAttribute('type') ?? '') ? 0.06 : 0.28), w: this.width * 0.9, h: this.height * 0.2, rot: 0, flipH: false, flipV: false }
    const [w, h] = [Math.max(b.w / EMU, 1), Math.max(b.h / EMU, 1)]
    const style = kid(el, 'style')

    const props = [spPr, ...parents.map((p) => kid(p, 'spPr'))]
    const paths = this.geometry(props.find((p) => kid(p, 'prstGeom') || kid(p, 'custGeom')) ?? null, w, h)
    const clip = paths.map((p) => `<path d="${p.d}"/>`).join('')

    let paint = el.localName === 'pic' ? { fill: 'none', defs: '', over: await this.imageIn(kid(el, 'blipFill') ?? el, ctx, w, h, clip), found: true } : null
    for (const p of paint ? [] : props) {
      const f = await this.paint(p, ctx, w, h, null, clip)
      if (f.found && (paint = f)) break
    }
    const fillRef = kid(style, 'fillRef')
    if (!paint && fillRef) paint = await this.paint(this.styleFill(fillRef, ctx), ctx, w, h, this.color(fillRef, ctx), clip)
    const stroke = this.stroke(props.map((p) => kid(p, 'ln')).find(Boolean) ?? null, kid(style, 'lnRef'), ctx)

    let svg = ''
    const fill = paint?.fill ?? 'none'
    if (fill !== 'none' || paint?.over || stroke.attrs) {
      svg = `${paint?.defs ?? ''}${stroke.defs}`
      if (fill !== 'none') for (const p of paths) if (p.fill !== false) svg += `<path d="${p.d}" fill="${fill}" fill-rule="evenodd"/>${p.tone ? `<path d="${p.d}" fill="${p.tone === 'darken' ? '#000' : '#fff'}" fill-opacity=".2"/>` : ''}`
      svg += paint?.over ?? ''
      if (stroke.attrs) svg += paths.map((p) => `<path d="${p.d}" fill="none" ${stroke.attrs}${p.fill === false ? stroke.ends : ''}/>`).join('')
      const flip = b.flipH || b.flipV ? `transform:scale(${b.flipH ? -1 : 1},${b.flipV ? -1 : 1});` : ''
      const shadow = this.shadow(props.map((p) => kid(p, 'effectLst')).find(Boolean) ?? null, ctx)
      svg = svgOpen(w, h, `width:${this.len(w * EMU)};height:${this.len(h * EMU)};${flip}${shadow}`) + svg + '</svg>'
    }
    const txBody = kid(el, 'txBody')
    let text = txBody ? await this.textBox(txBody, ph, parents, style, ctx) : ''
    if (!svg && !text) return ''
    // Round and pointed shapes keep their text in a smaller box inside them.
    const area = TEXT_AREA[kid(props.find((p) => kid(p, 'prstGeom')) ?? null, 'prstGeom')?.getAttribute('prst') ?? '']
    if (text && area) text = `<div class="s-area" style="inset:${area.map((v) => `${v}%`).join(' ')}">${text}</div>`
    return `<div class="s-box" style="${this.place(b, false)}">${svg}${text}</div>`
  }

  private geometry(spPr: Element | null, w: number, h: number): ShapePath[] {
    const guides = (list: Element | null, vars: Record<string, number>): Record<string, number> => {
      for (const gd of kids(list, 'gd')) vars[gd.getAttribute('name') ?? ''] = guideValue(gd.getAttribute('fmla') ?? '', vars)
      return vars
    }
    const prst = kid(spPr, 'prstGeom')
    if (prst) return presetPaths(prst.getAttribute('prst') ?? 'rect', w, h, guides(kid(prst, 'avLst'), {}))
    const cust = kid(spPr, 'custGeom')
    if (!cust) return presetPaths('rect', w, h)
    const out: ShapePath[] = []
    for (const path of kids(kid(cust, 'pathLst'), 'path')) {
      const [pw, ph] = [num(path.getAttribute('w')), num(path.getAttribute('h'))]
      const vars = guides(kid(cust, 'gdLst'), guides(kid(cust, 'avLst'), builtinGuides(w * EMU, h * EMU)))
      const [kx, ky] = [w / (pw || w * EMU), h / (ph || h * EMU)]
      const val = (e: Element, k: string): number => guideArg(e.getAttribute(k) ?? '0', vars)
      let d = ''
      let [x, y] = [0, 0]
      for (const cmd of path.children) {
        const pts = kids(cmd, 'pt').map((p): [number, number] => [val(p, 'x') * kx, val(p, 'y') * ky])
        const text = pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' ')
        if (cmd.localName === 'close') d += 'Z'
        else if (cmd.localName === 'arcTo') {
          const a = arcTo(x, y, val(cmd, 'wR') * kx, val(cmd, 'hR') * ky, val(cmd, 'stAng') / 60000, val(cmd, 'swAng') / 60000)
          d += a.d
          ;[x, y] = [a.x, a.y]
        } else if (pts.length) {
          d += ({ moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q' }[cmd.localName] ?? 'L') + text
          ;[x, y] = pts[pts.length - 1]
        }
      }
      if (d) out.push({ d, fill: path.getAttribute('fill') !== 'none' })
    }
    return out
  }

  private stroke(ln: Element | null, ref: Element | null, ctx: Ctx): { attrs: string; defs: string; ends: string } {
    const none = { attrs: '', defs: '', ends: '' }
    const idx = num(ref?.getAttribute('idx'))
    const base = idx ? (ctx.theme.lines[idx - 1] ?? null) : null
    if (kid(ln, 'noFill')) return none
    const firstStop = (el: Element | null): Element | null => kid(el, 'solidFill') ?? at(el, 'gradFill', 'gsLst', 'gs')
    const c = this.color(firstStop(ln), ctx) ?? (ref ? (this.color(firstStop(base), ctx, this.color(ref, ctx)) ?? (idx ? this.color(ref, ctx) : null)) : null)
    if (!c) return none
    const width = num(ln?.getAttribute('w') ?? base?.getAttribute('w'), 9525) / EMU
    const color = css(c)
    const dash = kid(ln, 'prstDash')?.getAttribute('val') ?? 'solid'
    const pattern: Record<string, number[]> = { dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] }
    const cap = { rnd: 'round', sq: 'square' }[ln?.getAttribute('cap') ?? '']
    const attrs =
      `stroke="${color}" stroke-width="${Math.max(width, 0.5).toFixed(2)}"` +
      (pattern[dash] ? ` stroke-dasharray="${pattern[dash].map((x) => (x * width).toFixed(2)).join(' ')}"` : '') +
      (cap ? ` stroke-linecap="${cap}"` : '') +
      (kid(ln, 'round') ? ' stroke-linejoin="round"' : '')
    let defs = ''
    let ends = ''
    for (const [name, attr] of [['headEnd', 'marker-start'], ['tailEnd', 'marker-end']]) {
      const end = kid(ln, name)
      const type = end?.getAttribute('type') ?? 'none'
      if (type === 'none') continue
      const id = `s${++this.ids}`
      const scale = ({ sm: 2, med: 3, lg: 5 }[end?.getAttribute('w') ?? 'med'] ?? 3) * (width < 2 ? 2 / Math.max(width, 0.5) : 1)
      const shape = type === 'oval' ? '<circle cx="5" cy="5" r="5"/>' : type === 'diamond' ? '<path d="M5 0L10 5L5 10L0 5Z"/>' : type === 'arrow' ? `<path d="M1 1L9 5L1 9" fill="none" stroke="${color}" stroke-width="2"/>` : '<path d="M0 0L10 5L0 10Z"/>'
      defs += `<defs><marker id="${id}" viewBox="0 0 10 10" refX="${type === 'oval' || type === 'diamond' ? 5 : 9}" refY="5" markerWidth="${scale}" markerHeight="${scale}" orient="auto-start-reverse" fill="${color}">${shape}</marker></defs>`
      ends += ` ${attr}="url(#${id})"`
    }
    return { attrs, defs, ends }
  }

  private shadow(effects: Element | null, ctx: Ctx): string {
    const s = kid(effects, 'outerShdw')
    const c = s && this.color(s, ctx)
    if (!s || !c) return ''
    const dir = (num(s.getAttribute('dir')) / 60000) * (Math.PI / 180)
    const dist = num(s.getAttribute('dist'))
    return `filter:drop-shadow(${this.len(dist * Math.cos(dir))} ${this.len(dist * Math.sin(dir))} ${this.len(num(s.getAttribute('blurRad')) / 2)} ${css(c)});`
  }

  // ---------- text ----------

  private async textBox(txBody: Element, ph: Element | null, parents: Element[], style: Element | null, ctx: Ctx): Promise<string> {
    const bodies = [txBody, ...parents.map((p) => kid(p, 'txBody'))]
    const bodyPrs = bodies.map((b) => kid(b, 'bodyPr'))
    const attr = (k: string): string | null => bodyPrs.map((b) => b?.getAttribute(k)).find((v) => v != null) ?? null
    const type = ph?.getAttribute('type') ?? (ph ? 'obj' : '')
    const styles = kid(ctx.master?.root, 'txStyles')
    const named = kid(styles, /itle$/.test(type) && type !== 'subTitle' ? 'titleStyle' : ph && !/^(dt|ftr|sldNum)$/.test(type) ? 'bodyStyle' : 'otherStyle')
    const lists = [...bodies.map((b) => kid(b, 'lstStyle')), kid(style, 'fontRef'), named, this.defaults]

    const fit = bodyPrs.map((b) => kid(b, 'normAutofit') ?? kid(b, 'spAutoFit') ?? kid(b, 'noAutofit')).find(Boolean)
    const pct = (k: string, dflt: number): number => num(fit?.getAttribute(k)?.replace('%', ''), dflt) / (fit?.getAttribute(k)?.includes('%') ? 100 : 100000)
    const html = this.paragraphs(txBody, lists, ctx, pct('fontScale', 100000), pct('lnSpcReduction', 0))
    if (!html) return ''

    const inset = (k: string, dflt: number): string => this.len(num(attr(k), dflt))
    const anchor = { ctr: 'center', b: 'flex-end' }[attr('anchor') ?? ''] ?? 'flex-start'
    const vert = attr('vert') ?? 'horz'
    const side = /^(vert|eaVert|wordArtVert|mongolianVert)$/.test(vert) ? 'writing-mode:vertical-rl;' : vert === 'vert270' ? 'writing-mode:sideways-lr;' : ''
    const turn = num(attr('rot')) / 60000
    const cols = num(attr('numCol'), 1)
    const inner = (attr('wrap') === 'none' ? 'white-space:pre;width:max-content;' : '') + (cols > 1 ? `columns:${cols};column-gap:${inset('spcCol', 0)};` : '')
    // A box that doesn't wrap grows from where its text is aligned.
    const algn = kid(txBody.getElementsByTagNameNS(txBody.firstElementChild?.namespaceURI ?? '', 'p')[0], 'pPr')?.getAttribute('algn')
    const grow = attr('wrap') === 'none' ? `align-items:${{ ctr: 'center', r: 'flex-end' }[algn ?? ''] ?? (attr('anchorCtr') === '1' ? 'center' : 'flex-start')};` : ''
    return `<div class="s-text" style="justify-content:${anchor};padding:${inset('tIns', 45720)} ${inset('rIns', 91440)} ${inset('bIns', 45720)} ${inset('lIns', 91440)};${side}${grow}${turn ? `transform:rotate(${turn}deg);` : ''}"><div${inner ? ` style="${inner}"` : ''}>${html}</div></div>`
  }

  /**
   * The paragraphs of a text. `lists` are the places to look a property up in, nearest first:
   * list styles (<a:lstStyle>, the master's text styles...) with one entry per level, or a
   * <a:fontRef> / <a:tcTxStyle>, which only says a colour and font.
   */
  private paragraphs(txBody: Element, lists: (Element | null)[], ctx: Ctx, scale = 1, tighter = 0): string {
    const out: string[] = []
    const counters: number[] = []
    const all = kids(txBody, 'p')
    if (!all.some((p) => kids(p, 'r').length || kids(p, 'fld').length)) return ''
    all.forEach((p, index) => {
      const pPr = kid(p, 'pPr')
      const lvl = num(pPr?.getAttribute('lvl'))
      const levels = lists.map((l) => (l && /^(fontRef|tcTxStyle)$/.test(l.localName) ? l : kid(l, `lvl${lvl + 1}pPr`))).filter((l): l is Element => !!l)
      const pProps = [pPr, ...levels].filter((l): l is Element => !!l)
      const pAttr = (k: string): string | null => pProps.map((l) => l.getAttribute(k)).find((v) => v != null) ?? null
      const pKid = (re: RegExp): Element | null => pProps.map((l) => [...l.children].find((c) => re.test(c.localName))).find(Boolean) ?? null
      const defaults = levels.map((l) => (/^(fontRef|tcTxStyle)$/.test(l.localName) ? l : kid(l, 'defRPr'))).filter((l): l is Element => !!l)

      const runs: string[] = []
      const sizes: number[] = []
      let first: ReturnType<Deck['run']> | null = null
      const spacing = at(pKid(/^lnSpc$/), 'spcPct')
      const exact = at(pKid(/^lnSpc$/), 'spcPts')
      const ratio = spacing ? num(spacing.getAttribute('val')?.replace('%', ''), 100000) / (spacing.getAttribute('val')?.includes('%') ? 100 : 100000) : 1
      const lineOf = (font: string): string => (exact ? this.len(num(exact.getAttribute('val')) * 127 * scale) : ((ratio - tighter) * naturalLine(font)).toFixed(3))
      for (const r of p.children) {
        if (r.localName === 'br') {
          runs.push('<br>')
          continue
        }
        if (r.localName !== 'r' && r.localName !== 'fld') continue
        const text = kid(r, 't')?.textContent ?? ''
        if (!text) continue
        const look = this.run([kid(r, 'rPr'), ...defaults].filter((l): l is Element => !!l), ctx, scale)
        first ??= look
        sizes.push(look.size)
        const link = ctx.part.rels.get(relId(at(r, 'rPr', 'hlinkClick'), 'id') ?? '')
        const span = `<span style="${look.style}line-height:${lineOf(look.font)};">${esc(look.upper ? text.toLocaleUpperCase() : text)}</span>`
        runs.push(link?.external && /^https?:/i.test(link.path) ? `<a href="${esc(link.path)}">${span}</a>` : span)
      }
      // An empty line is as tall as the text that would be typed there.
      const look = first ?? this.run([kid(p, 'endParaRPr'), ...defaults].filter((l): l is Element => !!l), ctx, scale)
      const size = sizes.length ? Math.min(...sizes) : look.size
      const pt = (v: number): string => this.len(v * 12700)

      let bullet = ''
      const mark = pKid(/^bu(None|Char|AutoNum|Blip)$/)
      if (runs.length && mark && mark.localName !== 'buNone') {
        counters.length = lvl + 1
        if (mark.localName === 'buAutoNum') {
          counters[lvl] = (counters[lvl] ?? num(mark.getAttribute('startAt'), 1) - 1) + 1
          bullet = autoNumber(mark.getAttribute('type') ?? '', counters[lvl])
        } else bullet = mark.localName === 'buBlip' ? '•' : bulletChar(mark.getAttribute('char') ?? '•', pKid(/^bu(Font|FontTx)$/)?.getAttribute('typeface') ?? '')
      } else if (runs.length) counters.length = Math.min(counters.length, lvl)

      const space = (name: RegExp): string => {
        const el = pKid(name)
        const pts = at(el, 'spcPts')
        if (pts) return pt((num(pts.getAttribute('val')) / 100) * scale)
        const share = num(at(el, 'spcPct')?.getAttribute('val')?.replace('%', ''))
        return share ? pt((share / 100000) * look.size * 1.2) : '0'
      }
      const indent = num(pAttr('indent'))
      let css_ = `margin:${index ? space(/^spcBef$/) : 0} 0 ${index < all.length - 1 ? space(/^spcAft$/) : 0};padding-left:${this.len(num(pAttr('marL')))};text-indent:${this.len(indent)};font-size:${pt(size)};line-height:${lineOf(look.font)};`
      const align = { ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[pAttr('algn') ?? '']
      if (align) css_ += `text-align:${align};`
      if (/^(1|true)$/.test(pAttr('rtl') ?? '')) css_ += 'direction:rtl;'
      if (bullet) {
        const own = this.color(pKid(/^buClr$/), ctx)
        const share = num(pKid(/^buSzPct$/)?.getAttribute('val')?.replace('%', ''), 100000)
        css_ += `--bu-color:${own ? css(own) : look.color};--bu-size:${pt((look.size * (share > 1000 ? share / 1000 : share)) / 100)};--bu-width:${this.len(Math.max(0, -indent))};`
      }
      out.push(`<p style="${css_}"${bullet ? ` data-bullet="${esc(bullet)}"` : ''}>${runs.join('') || '<br>'}</p>`)
    })
    return out.join('')
  }

  /** How a run of text looks, from its own properties and the ones it inherits (nearest first). */
  private run(chain: Element[], ctx: Ctx, scale: number): { style: string; size: number; font: string; color: string; upper: boolean } {
    const attr = (k: string): string | null => chain.map((r) => r.getAttribute(k)).find((v) => v != null) ?? null
    const on = (k: string): boolean => /^(1|true|on)$/.test(attr(k) ?? '')
    const base = num(attr('baseline')) / 100000
    const size = (num(attr('sz'), 1800) / 100) * scale
    const color =
      chain
        .map((r) => {
          if (/^(fontRef|tcTxStyle)$/.test(r.localName)) return this.color(r, ctx)
          return this.color(kid(r, 'solidFill') ?? at(r, 'gradFill', 'gsLst', 'gs'), ctx)
        })
        .find(Boolean) ?? ctx.theme.colors.get(ctx.map.get('tx1') ?? 'dk1')!
    const link = chain[0] && kid(chain[0], 'hlinkClick') && !kid(chain[0], 'solidFill') ? ctx.theme.colors.get('hlink') : null
    const ink = css(link ?? color)
    const face = chain.map((r) => (r.localName === 'fontRef' ? { major: '+mj-lt', minor: '+mn-lt' }[r.getAttribute('idx') ?? ''] : kid(r, 'latin')?.getAttribute('typeface'))).find(Boolean) ?? '+mn-lt'
    const font = (face.startsWith('+mj') ? ctx.theme.major : face.startsWith('+mn') ? ctx.theme.minor : face).replace(/["'\\<>;{}]/g, '')
    let style = `font-family:${fontStack(font)};font-size:${this.len(size * (base ? 0.66 : 1) * 12700)};color:${ink};`
    if (on('b')) style += 'font-weight:700;'
    if (on('i')) style += 'font-style:italic;'
    const lines = [(attr('u') ?? 'none') !== 'none' || link ? 'underline' : '', (attr('strike') ?? 'noStrike') !== 'noStrike' ? 'line-through' : ''].filter(Boolean)
    if (lines.length) style += `text-decoration:${lines.join(' ')};`
    if (base) style += `position:relative;top:${(-base).toFixed(2)}em;`
    if (attr('cap') === 'small') style += 'font-variant-caps:small-caps;'
    const gap = num(attr('spc'))
    if (gap) style += `letter-spacing:${this.len(gap * 127)};`
    const mark = this.color(chain.map((r) => kid(r, 'highlight')).find(Boolean), ctx)
    if (mark) style += `background:${css(mark)};`
    return { style, size, font, color: ink, upper: attr('cap') === 'all' }
  }

  // ---------- tables, charts, SmartArt ----------

  private async frame(el: Element, ph: Element | null, ctx: Ctx, space: Space): Promise<string> {
    const box = this.box(kid(el, 'xfrm'), space) ?? this.inherited(ph, ctx).map((p) => this.box(at(p, 'spPr', 'xfrm'), { x: 0, y: 0, sx: 1, sy: 1 })).find(Boolean)
    if (!box) return ''
    const data = at(el, 'graphic', 'graphicData')
    const wrap = (html: string): string => (html ? `<div class="s-box" style="${this.place(box, false)}">${html}</div>` : '')
    const tbl = kid(data, 'tbl')
    if (tbl) return wrap(await this.table(tbl, ctx))
    const chart = kid(data, 'chart')
    if (chart) {
      const part = await this.part(ctx.part.rels.get(relId(chart, 'id') ?? '')?.path ?? '')
      if (!part) return ''
      const ink = (spPr: Element | null, kind: 'fill' | 'line'): string | null => {
        const src = kind === 'line' ? kid(spPr, 'ln') : spPr
        const c = this.color(kid(src, 'solidFill') ?? at(src, 'gradFill', 'gsLst', 'gs'), ctx)
        return c && css(c)
      }
      const accents = [1, 2, 3, 4, 5, 6].map((i) => css(ctx.theme.colors.get(`accent${i}`)!))
      const text = css({ ...ctx.theme.colors.get(ctx.map.get('tx1') ?? 'dk1')!, a: 0.75 })
      return wrap(chartHtml(part.root.ownerDocument, box.w / EMU, box.h / EMU, { color: ink, accents, text, font: fontStack(ctx.theme.minor.replace(/["'\\<>;{}]/g, '')), len: (px) => this.len(px * EMU), esc }))
    }
    const ids = kid(data, 'relIds')
    if (ids) {
      // SmartArt: PowerPoint also saves it as plain shapes, in a part the data part names.
      const info = await this.part(ctx.part.rels.get(relId(ids, 'dm') ?? '')?.path ?? '')
      const ext = info && [...info.root.getElementsByTagName('*')].find((e) => e.localName === 'dataModelExt')
      const rel = ctx.part.rels.get(ext?.getAttribute('relId') ?? '') ?? [...ctx.part.rels.values()].find((r) => r.type === 'diagramDrawing')
      const drawing = rel && (await this.part(rel.path))
      if (!drawing) return ''
      return wrap(await this.tree(kid(drawing.root, 'spTree'), { ...ctx, part: drawing }, { x: 0, y: 0, sx: 1, sy: 1 }, false))
    }
    // An embedded object (an Excel sheet, an equation): the picture of it saved in the file.
    const pic = data && [...data.getElementsByTagName('*')].find((e) => e.localName === 'pic')
    return pic ? this.shape(pic, null, ctx, space) : ''
  }

  private async table(tbl: Element, ctx: Ctx): Promise<string> {
    const widths = kids(kid(tbl, 'tblGrid'), 'gridCol').map((c) => num(c.getAttribute('w')))
    const tblPr = kid(tbl, 'tblPr')
    const on = (k: string): boolean => /^(1|true)$/.test(tblPr?.getAttribute(k) ?? '')
    const id = kid(tblPr, 'tableStyleId')?.textContent?.trim() ?? ''
    const style = kids(this.tableStyles, 'tblStyle').find((s) => s.getAttribute('styleId') === id) ?? defaultTableStyle(id)
    const rows = kids(tbl, 'tr')
    let html = ''
    for (let r = 0; r < rows.length; r++) {
      const cells = kids(rows[r], 'tc')
      html += `<tr style="height:${this.len(num(rows[r].getAttribute('h')))}">`
      for (let c = 0; c < cells.length; c++) {
        const tc = cells[c]
        if (/^(1|true)$/.test(tc.getAttribute('hMerge') ?? '') || /^(1|true)$/.test(tc.getAttribute('vMerge') ?? '')) continue
        const bandRow = on('bandRow') && !(on('firstRow') && r === 0) && (r - (on('firstRow') ? 1 : 0)) % 2 === 0
        const bandCol = on('bandCol') && (c - (on('firstCol') ? 1 : 0)) % 2 === 0
        const looks = [
          on('firstRow') && r === 0 && 'firstRow',
          on('lastRow') && r === rows.length - 1 && 'lastRow',
          on('firstCol') && c === 0 && 'firstCol',
          on('lastCol') && c === cells.length - 1 && 'lastCol',
          bandRow ? 'band1H' : on('bandRow') && 'band2H',
          bandCol && 'band1V',
          'wholeTbl'
        ]
          .map((n) => (n ? kid(style, n) : null))
          .filter((e): e is Element => !!e)
        const tcPr = kid(tc, 'tcPr')
        let background: Rgba | null = null
        for (const place of [tcPr, ...looks.map((l) => at(l, 'tcStyle', 'fill'))]) {
          if (kid(place, 'noFill')) break
          background = this.color(kid(place, 'solidFill') ?? at(place, 'gradFill', 'gsLst', 'gs'), ctx)
          if (background) break
        }
        const [rowSpan, colSpan] = [num(tc.getAttribute('rowSpan'), 1), num(tc.getAttribute('gridSpan'), 1)]
        const edge = (own: string, outer: string, inner: string, outside: boolean): string => {
          const ln = kid(tcPr, own) ?? looks.map((l) => at(l, 'tcStyle', 'tcBdr', outside ? outer : inner, 'ln')).find(Boolean) ?? null
          const line = kid(ln, 'solidFill') && !kid(ln, 'noFill') ? this.color(kid(ln, 'solidFill'), ctx) : null
          return line ? `${this.len(Math.max(num(ln?.getAttribute('w'), 12700), 6350))} solid ${css(line)}` : 'none'
        }
        const borders = `border-left:${edge('lnL', 'left', 'insideV', c === 0)};border-right:${edge('lnR', 'right', 'insideV', c + colSpan >= widths.length)};border-top:${edge('lnT', 'top', 'insideH', r === 0)};border-bottom:${edge('lnB', 'bottom', 'insideH', r + rowSpan >= rows.length)};`
        const pad = (k: string, dflt: number): string => this.len(num(tcPr?.getAttribute(k), dflt))
        const body = kid(tc, 'txBody')
        const bold = looks.map((l) => kid(l, 'tcTxStyle')).filter((e): e is Element => !!e)
        const text = body ? this.paragraphs(body, [kid(body, 'lstStyle'), ...bold, this.defaults], ctx) : ''
        html +=
          `<td${colSpan > 1 ? ` colspan="${colSpan}"` : ''}${rowSpan > 1 ? ` rowspan="${rowSpan}"` : ''} style="${borders}${background ? `background:${css(background)};` : ''}` +
          `padding:${pad('marT', 45720)} ${pad('marR', 91440)} ${pad('marB', 45720)} ${pad('marL', 91440)};vertical-align:${{ ctr: 'middle', b: 'bottom' }[tcPr?.getAttribute('anchor') ?? ''] ?? 'top'}">${text}</td>`
      }
      html += '</tr>'
    }
    const total = widths.reduce((a, b) => a + b, 0)
    return `<table style="width:${this.len(total)}"><colgroup>${widths.map((w) => `<col style="width:${this.len(w)}">`).join('')}</colgroup><tbody>${html}</tbody></table>`
  }
}

/** Where the text of a shape goes: what is left out at the top, right, bottom and left, in %. */
const TEXT_AREA: Record<string, number[]> = {
  ellipse: [14.6, 14.6, 14.6, 14.6],
  flowChartConnector: [14.6, 14.6, 14.6, 14.6],
  donut: [14.6, 14.6, 14.6, 14.6],
  diamond: [25, 25, 25, 25],
  flowChartDecision: [25, 25, 25, 25],
  triangle: [50, 25, 0, 25],
  rtTriangle: [58, 42, 8, 8],
  star5: [38, 31, 24, 31],
  cloud: [15, 15, 15, 15],
  cloudCallout: [15, 15, 15, 15],
  heart: [25, 17, 33, 17],
  can: [25, 0, 0, 0],
  cube: [25, 25, 0, 0],
  sun: [25, 25, 25, 25],
  chevron: [0, 25, 0, 25],
  wedgeEllipseCallout: [14.6, 14.6, 14.6, 14.6],
  flowChartDocument: [0, 0, 17, 0]
}

/** "Medium Style 2", the one PowerPoint gives a new table: some files use it without describing it. */
function defaultTableStyle(id: string): Element | null {
  const accent = { '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1', '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': 'accent2', '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3', '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4', '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5', '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6' }[id]
  const grid = id === '{5940675A-B579-460E-94D1-54222C63F5DA}'
  if (!accent && !grid) return null
  const lines = (color: string): string => `<tcBdr>${['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map((s) => `<${s}><ln w="12700"><solidFill><schemeClr val="${color}"/></solidFill></ln></${s}>`).join('')}</tcBdr>`
  const fill = (tint: string): string => `<fill><solidFill><schemeClr val="${accent}">${tint}</schemeClr></solidFill></fill>`
  const xml = grid
    ? `<s><wholeTbl><tcTxStyle><schemeClr val="tx1"/></tcTxStyle><tcStyle>${lines('tx1')}</tcStyle></wholeTbl></s>`
    : `<s><wholeTbl><tcTxStyle><schemeClr val="dk1"/></tcTxStyle><tcStyle>${lines('lt1')}${fill('<tint val="20000"/>')}</tcStyle></wholeTbl><band1H><tcStyle>${fill('<tint val="40000"/>')}</tcStyle></band1H>` +
      ['firstRow', 'lastRow', 'firstCol', 'lastCol'].map((n) => `<${n}><tcTxStyle b="on"><schemeClr val="lt1"/></tcTxStyle><tcStyle>${fill('')}</tcStyle></${n}>`).join('') +
      '</s>'
  return new DOMParser().parseFromString(xml, 'application/xml').documentElement
}

const fontStack = (font: string): string => `'${font}',${/mono|courier|consol|code/i.test(font) ? "'Consolas',monospace" : /times|georgia|garamond|cambria|serif|roman/i.test(font) && !/sans/i.test(font) ? "'Times New Roman',serif" : "'Segoe UI',Arial,sans-serif"}`

/** The height of a line at 100% for a font (PowerPoint uses the font's own, about 1.2). */
const lineHeights = new Map<string, number>()
let ruler: CanvasRenderingContext2D | null = null
function naturalLine(font: string): number {
  let v = lineHeights.get(font)
  if (v === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d')
    v = 1.2
    // A font this PC doesn't have: the stand-in's own height would push the lines apart.
    const width = (family: string): number => {
      ruler!.font = `100px ${family}`
      return ruler!.measureText('mmmwwwiiiAg').width
    }
    if (ruler && ['monospace', 'serif'].some((base) => width(`'${font}',${base}`) !== width(base))) {
      ruler.font = `100px ${fontStack(font)}`
      const m = ruler.measureText('Ag')
      const sum = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100
      if (sum > 0.8 && sum < 2) v = sum
    }
    lineHeights.set(font, v)
  }
  return v
}

/** Bullets are often letters of a symbol font; show the character they look like. */
function bulletChar(char: string, font: string): string {
  const code = char.charCodeAt(0)
  const key = code >= 0xf000 && code <= 0xf0ff ? String.fromCharCode(code - 0xf000) : char
  if (/wingdings 3/i.test(font)) return /[}u\u0084]/.test(key) ? '▶' : '▸'
  if (/wingdings/i.test(font)) return { l: '●', n: '■', '§': '▪', u: '◆', v: '❖', q: '❑', o: '□', Ø: '➢', ü: '✓', à: '→', è: '➔', û: '✗', þ: '☑', '¨': '◻', '¡': '○', '·': '•' }[key] ?? '•'
  if (/symbol/i.test(font)) return '•'
  return char
}

/** The number of a numbered paragraph: "1.", "a)", "IV."... */
export function autoNumber(type: string, n: number): string {
  const roman = (x: number): string => {
    let out = ''
    for (const [v, s] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (x >= v) [out, x] = [out + s, x - v]
    return out
  }
  const letters = (x: number): string => (x > 26 ? letters(Math.floor((x - 1) / 26)) : '') + String.fromCharCode(97 + ((x - 1) % 26))
  let s = /^roman/.test(type) ? roman(n) : /^alpha/.test(type) ? letters(n) : String(n)
  if (/^(roman|alpha)Uc/.test(type)) s = s.toUpperCase()
  return /ParenBoth$/.test(type) ? `(${s})` : /ParenR$/.test(type) ? `${s})` : /Plain$/.test(type) ? s : `${s}.`
}
