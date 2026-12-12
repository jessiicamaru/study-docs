// Charts of a PowerPoint slide, drawn from the numbers saved in the file: columns, bars, lines,
// areas, pies, doughnuts and scatter plots. The lines are SVG; the words are HTML over them, so
// they can be found and highlighted like the rest of the slide.

import { kid, kids, num, svgOpen } from './slide-xml'

export interface ChartStyle {
  /** The fill or line colour of an element, as CSS. */
  color: (spPr: Element | null, kind: 'fill' | 'line') => string | null
  /** Colours of the theme, used by series that have none of their own. */
  accents: string[]
  text: string
  font: string
  /** Pixels (96 per inch) as a CSS length that follows the slide's width. */
  len: (px: number) => string
  esc: (s: string) => string
}

interface Series {
  name: string
  cats: string[]
  xs: number[]
  values: (number | null)[]
  color: string
  points: Map<number, string>
}

const LINE = 'rgba(128,128,128,.35)'

/** The cached values of a <c:cat>, <c:val>... */
function cached(el: Element | null): string[] {
  const cache = el && [...el.getElementsByTagName('*')].find((e) => /^(str|num)(Cache|Lit)$/.test(e.localName))
  const out: string[] = []
  if (cache) for (const pt of kids(cache, 'pt')) out[num(pt.getAttribute('idx'))] = kid(pt, 'v')?.textContent ?? ''
  return out
}
const textIn = (el: Element | null): string => (el ? [...el.getElementsByTagName('*')].filter((e) => e.localName === 't' || e.localName === 'v').map((e) => e.textContent).join('') : '')

/** Round steps for an axis (1, 2, 5, 10...). */
export function axisTicks(min: number, max: number): number[] {
  if (!(max > min)) max = min + 1
  const raw = (max - min) / 5
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw * 0.999)!
  const ticks: number[] = []
  for (let v = Math.floor(min / step) * step; ; v += step) {
    ticks.push(Number(v.toPrecision(12)))
    if (v >= max - step * 1e-6) return ticks
  }
}

export function chartHtml(doc: Document, w: number, h: number, st: ChartStyle): string {
  const chart = kid(doc.documentElement, 'chart')
  const plot = chart && kid(chart, 'plotArea')
  if (!plot) return ''
  const groups = [...plot.children].filter((e) => /Chart$/.test(e.localName))
  if (!groups.length) return ''

  let svg = ''
  let words = ''
  const size = 13
  const label = (x: number, y: number, text: string, align: 'left' | 'center' | 'right', opt: { size?: number; color?: string; bold?: boolean; middle?: boolean } = {}): void => {
    const shift = { left: '0', center: '-50%', right: '-100%' }[align]
    words += `<span class="s-label" style="left:${st.len(x)};top:${st.len(y)};transform:translate(${shift},${opt.middle ? '-50%' : '0'});font-size:${st.len(opt.size ?? size)};${opt.color ? `color:${opt.color};` : ''}${opt.bold ? 'font-weight:700;' : ''}">${st.esc(text)}</span>`
  }

  const pieLike = /^(pie|pie3D|doughnut|ofPie)Chart$/.test(groups[0].localName)
  let index = 0
  const read = (g: Element): Series[] =>
    kids(g, 'ser').map((s) => {
      const spPr = kid(s, 'spPr')
      const own = /^(line|scatter|radar)/.test(g.localName) ? st.color(spPr, 'line') : st.color(spPr, 'fill')
      const points = new Map<number, string>()
      for (const dPt of kids(s, 'dPt')) {
        const c = st.color(kid(dPt, 'spPr'), 'fill')
        if (c) points.set(num(kid(dPt, 'idx')?.getAttribute('val')), c)
      }
      const toNum = (x: string | undefined): number | null => (x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x))
      const vals = cached(kid(s, 'val') ?? kid(s, 'yVal'))
      const x = cached(kid(s, 'cat') ?? kid(s, 'xVal'))
      return {
        name: textIn(kid(s, 'tx')),
        cats: x,
        xs: Array.from(x, (v, i) => toNum(v) ?? i + 1),
        values: Array.from(vals, toNum),
        color: own ?? st.accents[index++ % st.accents.length],
        points
      }
    })
  const all = groups.map((g) => ({ g, series: read(g) }))

  // Title on top, legend below.
  let top = 8
  let bottom = h - 8
  const titleEl = kid(chart, 'title')
  const title = titleEl ? textIn(kid(titleEl, 'tx')) || (all.length === 1 && all[0].series.length === 1 ? all[0].series[0].name : '') : ''
  if (title) {
    label(w / 2, top, title, 'center', { size: 17 })
    top += 34
  }
  const entries: [string, string][] = pieLike
    ? (all[0].series[0]?.cats ?? []).map((c, i) => [c, all[0].series[0].points.get(i) ?? st.accents[i % st.accents.length]])
    : all.flatMap((a) => a.series.map((s): [string, string] => [s.name, s.color]))
  if (kid(chart, 'legend') && entries.length) {
    bottom -= 24
    const widths = entries.map(([name]) => 30 + name.length * size * 0.56)
    let x = Math.max(6, (w - widths.reduce((a, b) => a + b, 0)) / 2)
    entries.forEach(([name, color], i) => {
      svg += `<rect x="${x}" y="${bottom + 7}" width="11" height="11" rx="2" fill="${color}"/>`
      label(x + 16, bottom + 12.5, name, 'left', { middle: true })
      x += widths[i]
    })
    bottom -= 6
  }

  if (pieLike) {
    const s = all[0].series[0]
    if (!s) return ''
    const total = s.values.reduce<number>((a, v) => a + Math.max(0, v ?? 0), 0) || 1
    const r = Math.max(10, Math.min(w - 20, bottom - top) / 2)
    const [cx, cy] = [w / 2, (top + bottom) / 2]
    const hole = groups[0].localName === 'doughnutChart' ? (r * num(kid(groups[0], 'holeSize')?.getAttribute('val'), 50)) / 100 : 0
    let at = -Math.PI / 2
    s.values.forEach((v, i) => {
      const part = Math.max(0, v ?? 0) / total
      if (!part) return
      // A whole circle can't be one arc.
      const end = at + Math.min(part, 0.9999) * 2 * Math.PI
      const p = (a: number, k: number): string => `${(cx + k * Math.cos(a)).toFixed(2)} ${(cy + k * Math.sin(a)).toFixed(2)}`
      const big = part > 0.5 ? 1 : 0
      const d = hole ? `M${p(at, r)}A${r} ${r} 0 ${big} 1 ${p(end, r)}L${p(end, hole)}A${hole} ${hole} 0 ${big} 0 ${p(at, hole)}Z` : `M${cx} ${cy}L${p(at, r)}A${r} ${r} 0 ${big} 1 ${p(end, r)}Z`
      svg += `<path d="${d}" fill="${s.points.get(i) ?? st.accents[i % st.accents.length]}" stroke="#fff" stroke-width="1.5"/>`
      const mid = (at + end) / 2
      const k = hole ? (r + hole) / 2 : r * 0.66
      if (part > 0.04) label(cx + k * Math.cos(mid), cy + k * Math.sin(mid), `${Math.round(part * 100)}%`, 'center', { middle: true, color: '#fff', bold: true })
      at = end
    })
    return wrap()
  }

  // Charts with axes.
  const bars = all.filter((a) => /^bar(3D)?Chart$/.test(a.g.localName))
  const sideways = bars.length > 0 && kid(bars[0].g, 'barDir')?.getAttribute('val') === 'bar'
  const scatter = all.every((a) => /^(scatter|bubble)Chart$/.test(a.g.localName))
  const cats = all.flatMap((a) => a.series).reduce<string[]>((best, s) => (s.cats.length > best.length ? s.cats : best), [])
  const count = Math.max(cats.length, ...all.flatMap((a) => a.series.map((s) => s.values.length)), 1)
  const grouping = (g: Element): string => kid(g, 'grouping')?.getAttribute('val') ?? 'clustered'
  const stacked = (g: Element): boolean => /stacked/i.test(grouping(g))
  /** The values to draw: from where to where, stacked on those before when asked. */
  const spans = all.map(({ g, series }) => {
    const up = Array(count).fill(0)
    const down = Array(count).fill(0)
    const totals = Array.from({ length: count }, (_, i) => series.reduce((a, s) => a + Math.abs(s.values[i] ?? 0), 0) || 1)
    return series.map((s) =>
      Array.from({ length: count }, (_, i): [number, number] | null => {
        let v = s.values[i] ?? null
        if (v === null) return null
        if (!stacked(g)) return [0, v]
        if (grouping(g) === 'percentStacked') v = (v / totals[i]) * 100
        const acc = v < 0 ? down : up
        const from = acc[i]
        acc[i] += v
        return [from, acc[i]]
      })
    )
  })
  const valAx = kids(plot, 'valAx')
  const axis = scatter ? valAx[1] : valAx[0]
  const limit = (ax: Element | undefined, which: 'min' | 'max'): number | null => {
    const v = ax && kid(kid(ax, 'scaling') ?? ax, which)?.getAttribute('val')
    return v == null ? null : Number(v)
  }
  const flat = spans.flat(2).filter((v): v is [number, number] => !!v)
  const highest = Math.max(...flat.map((v) => v[1]), scatter ? -Infinity : 0)
  const lowest = Math.min(...flat.map((v) => v[1]), scatter ? Infinity : 0)
  const ticks = axisTicks(limit(axis, 'min') ?? lowest, limit(axis, 'max') ?? highest)
  const [lo, hi] = [limit(axis, 'min') ?? ticks[0], limit(axis, 'max') ?? ticks[ticks.length - 1]]
  const hidden = (ax: Element | undefined): boolean => !!ax && kid(ax, 'delete')?.getAttribute('val') === '1'
  const catAx = [...plot.children].find((e) => e.localName === 'catAx' || e.localName === 'dateAx')
  const fmt = (v: number): string => v.toLocaleString('en-US', { maximumFractionDigits: 3 }) + (all.some((a) => grouping(a.g) === 'percentStacked') ? '%' : '')

  const longest = Math.max(...(sideways ? cats.map((c) => c.length) : ticks.map((v) => fmt(v).length)), 1)
  const left = hidden(sideways ? catAx : axis) ? 12 : Math.min(w * 0.35, 14 + longest * size * 0.56)
  const right = w - 14
  bottom -= 22
  const X = (v: number): number => left + ((v - lo) / (hi - lo)) * (right - left)
  const Y = (v: number): number => bottom - ((v - lo) / (hi - lo)) * (bottom - top)

  for (const v of ticks) {
    if (v < lo || v > hi || hidden(axis)) continue
    const grid = axis && kid(axis, 'majorGridlines')
    if (sideways) {
      if (grid) svg += `<path d="M${X(v)} ${top}V${bottom}" stroke="${LINE}" fill="none"/>`
      label(X(v), bottom + 4, fmt(v), 'center')
    } else {
      if (grid) svg += `<path d="M${left} ${Y(v)}H${right}" stroke="${LINE}" fill="none"/>`
      label(left - 6, Y(v), fmt(v), 'right', { middle: true })
    }
  }
  const slot = (sideways ? bottom - top : right - left) / count
  /** The middle of a category (bars on their side start at the bottom). */
  const mid = (i: number): number => (sideways ? bottom - slot * (i + 0.5) : left + slot * (i + 0.5))

  let xScale = (v: number): number => v
  if (scatter) {
    const xs = all.flatMap((a) => a.series.flatMap((s) => s.xs))
    const xt = axisTicks(limit(valAx[0], 'min') ?? Math.min(0, ...xs), limit(valAx[0], 'max') ?? Math.max(...xs))
    xScale = (v) => left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0])) * (right - left)
    for (const v of xt) label(xScale(v), bottom + 4, fmt(v), 'center')
  } else if (!hidden(catAx)) {
    // Not every name fits under a long row of columns.
    const every = sideways ? Math.ceil((size * 1.3) / slot) : Math.ceil((Math.max(...cats.map((c) => c.length), 1) * size * 0.5) / Math.max(slot, 1) / 2)
    cats.forEach((c, i) => {
      if (i % Math.max(1, every)) return
      if (sideways) label(left - 6, mid(i), c, 'right', { middle: true })
      else label(mid(i), bottom + 4, c, 'center')
    })
  }

  all.forEach(({ g, series }, gi) => {
    if (/^bar/.test(g.localName)) {
      const gap = num(kid(g, 'gapWidth')?.getAttribute('val'), 150) / 100
      const lanes = stacked(g) ? 1 : Math.max(series.length, 1)
      const thick = slot / (lanes + gap)
      series.forEach((s, si) =>
        spans[gi][si].forEach((v, i) => {
          if (!v) return
          const lane = stacked(g) ? 0 : si
          const start = mid(i) + (sideways ? -1 : 1) * (lane - lanes / 2) * thick - (sideways ? thick : 0)
          const [a, b] = v.map((x) => (sideways ? X : Y)(Math.max(lo, Math.min(hi, x))))
          const fill = s.points.get(i) ?? s.color
          const box = sideways ? [Math.min(a, b), start, Math.abs(a - b), thick] : [start, Math.min(a, b), thick, Math.abs(a - b)]
          svg += `<rect x="${box[0].toFixed(2)}" y="${box[1].toFixed(2)}" width="${box[2].toFixed(2)}" height="${box[3].toFixed(2)}" fill="${fill}"/>`
        })
      )
      return
    }
    series.forEach((s, si) => {
      const pts = spans[gi][si].map((v, i) => (v ? [scatter ? xScale(s.xs[i] ?? i + 1) : mid(i), Y(v[1]), Y(v[0])] : null)).filter((p): p is number[] => !!p)
      if (!pts.length) return
      const path = `M${pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}`
      if (/^area/.test(g.localName)) {
        svg += `<path d="${path}L${[...pts].reverse().map((p) => `${p[0].toFixed(2)} ${p[2].toFixed(2)}`).join('L')}Z" fill="${s.color}" fill-opacity=".75"/>`
        return
      }
      const dotsOnly = scatter && /^(lineMarker|marker)$/.test(kid(g, 'scatterStyle')?.getAttribute('val') ?? '')
      if (!dotsOnly) svg += `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`
      const marks = kids(g, 'ser')[si]
      const none = kid(kid(marks, 'marker') ?? marks, 'symbol')?.getAttribute('val') === 'none'
      if (!none) for (const p of pts) svg += `<circle cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="3.5" fill="${s.color}"/>`
    })
  })
  svg += sideways ? `<path d="M${left} ${top}V${bottom}" stroke="#888" fill="none"/>` : `<path d="M${left} ${bottom}H${right}" stroke="#888" fill="none"/>`
  return wrap()

  function wrap(): string {
    return `${svgOpen(w, h)}${svg}</svg><div class="s-labels" style="color:${st.text};font-family:${st.font}">${words}</div>`
  }
}
