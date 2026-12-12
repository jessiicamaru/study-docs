// The outlines of PowerPoint shapes as SVG paths. Preset shapes ("roundRect", "rightArrow"...)
// are named in the file, not described, so the usual ones are written out here; one that isn't
// known is drawn as a rectangle. Free-form shapes carry their own path and formulas.
// Pure functions (no DOM), unit tested.

export interface ShapePath {
  d: string
  /** false: only the outline is drawn (brackets, lines). */
  fill?: boolean
  /** Drawn over the shape a little darker / lighter (the side of a cube, the lid of a can). */
  tone?: 'darken' | 'lighten'
}

const n = (x: number): string => String(Math.round(x * 100) / 100)
type Pt = [number, number]
const poly = (pts: Pt[]): string => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`
const line = (pts: Pt[]): string => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`
const ellipse = (cx: number, cy: number, rx: number, ry: number): string =>
  `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx - rx)} ${n(cy)}Z`

/** A rectangle whose corners (top left, top right, bottom right, bottom left) have these radii. */
function rounded(w: number, h: number, [a, b, c, d]: number[]): string {
  const arc = (r: number, x: number, y: number): string => (r ? `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}` : '')
  return `M${n(a)} 0L${n(w - b)} 0${arc(b, w, b)}L${n(w)} ${n(h - c)}${arc(c, w - c, h)}L${n(d)} ${n(h)}${arc(d, 0, h - d)}L0 ${n(a)}${arc(a, a, 0)}Z`
}

/** An arc given the DrawingML way: from the current point, radii, start angle and sweep (degrees). */
export function arcTo(x: number, y: number, rx: number, ry: number, start: number, sweep: number): { d: string; x: number; y: number } {
  const rad = Math.PI / 180
  const cx = x - rx * Math.cos(start * rad)
  const cy = y - ry * Math.sin(start * rad)
  // SVG can't draw a full turn in one arc.
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 170))
  let d = ''
  let px = x
  let py = y
  for (let i = 1; i <= steps; i++) {
    const a = (start + (sweep * i) / steps) * rad
    px = cx + rx * Math.cos(a)
    py = cy + ry * Math.sin(a)
    d += `A${n(rx)} ${n(ry)} 0 0 ${sweep > 0 ? 1 : 0} ${n(px)} ${n(py)}`
  }
  return { d, x: px, y: py }
}

/** A piece of an ellipse in the box, from one angle to another (degrees, clockwise). */
function pie(w: number, h: number, from: number, to: number, close: boolean): string {
  const rad = Math.PI / 180
  const x = w / 2 + (w / 2) * Math.cos(from * rad)
  const y = h / 2 + (h / 2) * Math.sin(from * rad)
  const sweep = (to - from + 360) % 360 || 360
  return `M${n(x)} ${n(y)}${arcTo(x, y, w / 2, h / 2, from, sweep).d}${close ? `L${n(w / 2)} ${n(h / 2)}Z` : ''}`
}

function star(w: number, h: number, points: number, inner: number): string {
  const pts: Pt[] = []
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points
    const k = i % 2 ? inner : 1
    pts.push([w / 2 + (w / 2) * k * Math.cos(a), h / 2 + (h / 2) * k * Math.sin(a)])
  }
  return poly(pts)
}

/** Bumps around an ellipse. */
function cloud(w: number, h: number): string {
  const bumps = 11
  let d = ''
  for (let i = 0; i <= bumps; i++) {
    const a = (i * 2 * Math.PI) / bumps
    const x = w / 2 + w * 0.42 * Math.cos(a)
    const y = h / 2 + h * 0.4 * Math.sin(a)
    d += i ? `A${n(w * 0.14)} ${n(h * 0.16)} 0 0 1 ${n(x)} ${n(y)}` : `M${n(x)} ${n(y)}`
  }
  return d + 'Z'
}

/** A rectangle (or ellipse) and the tip of a speech bubble, which points to (tx, ty). */
function callout(w: number, h: number, r: number, tx: number, ty: number): string {
  const [dx, dy] = [(tx - w / 2) / w, (ty - h / 2) / h]
  const base = Math.abs(dx) > Math.abs(dy)
  const near = (size: number, t: number): [number, number] => (t < size / 2 ? [size * 0.17, size * 0.42] : [size * 0.58, size * 0.83])
  const tip: Record<string, string> = { top: '', right: '', bottom: '', left: '' }
  if (!(tx >= 0 && tx <= w && ty >= 0 && ty <= h)) {
    const p = `L${n(tx)} ${n(ty)}`
    if (base) {
      const [a, b] = near(h, ty)
      if (dx > 0) tip.right = `L${n(w)} ${n(a)}${p}L${n(w)} ${n(b)}`
      else tip.left = `L0 ${n(b)}${p}L0 ${n(a)}`
    } else {
      const [a, b] = near(w, tx)
      if (dy > 0) tip.bottom = `L${n(b)} ${n(h)}${p}L${n(a)} ${n(h)}`
      else tip.top = `L${n(a)} 0${p}L${n(b)} 0`
    }
  }
  const arc = (x: number, y: number): string => (r ? `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}` : '')
  return `M${n(r)} 0${tip.top}L${n(w - r)} 0${arc(w, r)}${tip.right}L${n(w)} ${n(h - r)}${arc(w - r, h)}${tip.bottom}L${n(r)} ${n(h)}${arc(0, h - r)}${tip.left}L0 ${n(r)}${arc(r, 0)}Z`
}

/**
 * The paths of a preset shape in a w x h box. `adj` holds the shape's own adjustments
 * (the yellow handles in PowerPoint), in 1/100000.
 */
export function presetPaths(name: string, w: number, h: number, adj: Record<string, number> = {}): ShapePath[] {
  const ss = Math.min(w, h)
  const a = (key: string, dflt: number): number => (adj[key] ?? dflt) / 100000
  const one = (d: string): ShapePath[] => [{ d }]
  const rect = poly([[0, 0], [w, 0], [w, h], [0, h]])
  /** An arrow pointing right in a (len x thick) box, turned by `map`. */
  const arrow = (len: number, thick: number, map: (p: Pt) => Pt, both = false): ShapePath[] => {
    const shaft = a('adj1', 50000) * thick
    const head = Math.min(a('adj2', 50000) * Math.min(len, thick), both ? len / 2 : len)
    const [t, b] = [(thick - shaft) / 2, (thick + shaft) / 2]
    const pts: Pt[] = both
      ? [[0, thick / 2], [head, 0], [head, t], [len - head, t], [len - head, 0], [len, thick / 2], [len - head, thick], [len - head, b], [head, b], [head, thick]]
      : [[0, t], [len - head, t], [len - head, 0], [len, thick / 2], [len - head, thick], [len - head, b], [0, b]]
    return one(poly(pts.map(map)))
  }
  switch (name) {
    case 'ellipse':
    case 'flowChartConnector':
      return one(ellipse(w / 2, h / 2, w / 2, h / 2))
    case 'roundRect':
    case 'flowChartAlternateProcess': {
      const r = Math.min(a('adj', 16667), 0.5) * ss
      return one(rounded(w, h, [r, r, r, r]))
    }
    case 'round1Rect':
      return one(rounded(w, h, [0, Math.min(a('adj', 16667), 0.5) * ss, 0, 0]))
    case 'round2SameRect': {
      const [t, b] = [Math.min(a('adj1', 16667), 0.5) * ss, Math.min(a('adj2', 0), 0.5) * ss]
      return one(rounded(w, h, [t, t, b, b]))
    }
    case 'round2DiagRect': {
      const [t, b] = [Math.min(a('adj1', 16667), 0.5) * ss, Math.min(a('adj2', 0), 0.5) * ss]
      return one(rounded(w, h, [t, b, t, b]))
    }
    case 'snip1Rect': {
      const c = Math.min(a('adj', 16667), 0.5) * ss
      return one(poly([[0, 0], [w - c, 0], [w, c], [w, h], [0, h]]))
    }
    case 'snip2SameRect': {
      const c = Math.min(a('adj1', 16667), 0.5) * ss
      return one(poly([[c, 0], [w - c, 0], [w, c], [w, h], [0, h], [0, c]]))
    }
    case 'triangle':
    case 'flowChartExtract':
      return one(poly([[a('adj', 50000) * w, 0], [w, h], [0, h]]))
    case 'flowChartMerge':
      return one(poly([[0, 0], [w, 0], [w / 2, h]]))
    case 'rtTriangle':
      return one(poly([[0, 0], [w, h], [0, h]]))
    case 'diamond':
    case 'flowChartDecision':
      return one(poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]))
    case 'parallelogram':
    case 'flowChartInputOutput': {
      const o = name === 'parallelogram' ? Math.min(a('adj', 25000) * ss, w) : w / 5
      return one(poly([[o, 0], [w, 0], [w - o, h], [0, h]]))
    }
    case 'trapezoid': {
      const o = Math.min(a('adj', 25000) * ss, w / 2)
      return one(poly([[o, 0], [w - o, 0], [w, h], [0, h]]))
    }
    case 'flowChartManualOperation':
      return one(poly([[0, 0], [w, 0], [w * 0.8, h], [w * 0.2, h]]))
    case 'flowChartManualInput':
      return one(poly([[0, h / 5], [w, 0], [w, h], [0, h]]))
    case 'pentagon':
      return one(poly([[w / 2, 0], [w, h * 0.382], [w * 0.809, h], [w * 0.191, h], [0, h * 0.382]]))
    case 'hexagon':
    case 'flowChartPreparation': {
      const o = name === 'hexagon' ? Math.min(a('adj', 25000) * ss, w / 2) : w / 5
      return one(poly([[o, 0], [w - o, 0], [w, h / 2], [w - o, h], [o, h], [0, h / 2]]))
    }
    case 'octagon': {
      const o = Math.min(a('adj', 29289), 0.5) * ss
      return one(poly([[o, 0], [w - o, 0], [w, o], [w, h - o], [w - o, h], [o, h], [0, h - o], [0, o]]))
    }
    case 'plus':
    case 'mathPlus': {
      const o = name === 'plus' ? Math.min(a('adj', 25000), 0.5) * ss : 0.38 * ss
      return one(poly([[o, 0], [w - o, 0], [w - o, o], [w, o], [w, h - o], [w - o, h - o], [w - o, h], [o, h], [o, h - o], [0, h - o], [0, o], [o, o]]))
    }
    case 'mathMinus':
      return one(poly([[w * 0.13, h * 0.38], [w * 0.87, h * 0.38], [w * 0.87, h * 0.62], [w * 0.13, h * 0.62]]))
    case 'homePlate':
    case 'flowChartOffpageConnector': {
      if (name !== 'homePlate') return one(poly([[0, 0], [w, 0], [w, h * 0.8], [w / 2, h], [0, h * 0.8]]))
      const o = Math.min(a('adj', 50000) * ss, w)
      return one(poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h]]))
    }
    case 'chevron': {
      const o = Math.min(a('adj', 50000) * ss, w)
      return one(poly([[0, 0], [w - o, 0], [w, h / 2], [w - o, h], [0, h], [o, h / 2]]))
    }
    case 'rightArrow':
      return arrow(w, h, (p) => p)
    case 'leftArrow':
      return arrow(w, h, ([x, y]) => [w - x, y])
    case 'downArrow':
      return arrow(h, w, ([x, y]) => [y, x])
    case 'upArrow':
      return arrow(h, w, ([x, y]) => [y, h - x])
    case 'leftRightArrow':
      return arrow(w, h, (p) => p, true)
    case 'upDownArrow':
      return arrow(h, w, ([x, y]) => [y, x], true)
    case 'star4':
      return one(star(w, h, 4, a('adj', 12500) * 2))
    case 'star5':
      // Five points reach the sides of the box, not its ellipse.
      return one(poly([[w / 2, 0], [w * 0.618, h * 0.382], [w, h * 0.382], [w * 0.691, h * 0.618], [w * 0.809, h], [w / 2, h * 0.764], [w * 0.191, h], [w * 0.309, h * 0.618], [0, h * 0.382], [w * 0.382, h * 0.382]]))
    case 'star6':
    case 'star8':
    case 'star10':
    case 'star12':
    case 'star16':
    case 'star24':
    case 'star32':
      return one(star(w, h, Number(name.slice(4)), a('adj', name === 'star6' ? 28868 : name === 'star10' ? 42533 : 37500) * 2))
    case 'sun':
      return [{ d: star(w, h, 8, 0.66) }, { d: ellipse(w / 2, h / 2, w * 0.25, h * 0.25) }]
    case 'donut': {
      const t = a('adj', 25000) * ss
      return one(ellipse(w / 2, h / 2, w / 2, h / 2) + ellipse(w / 2, h / 2, Math.max(0, w / 2 - t), Math.max(0, h / 2 - t)))
    }
    case 'frame': {
      const t = a('adj1', 12500) * ss
      return one(rect + poly([[t, t], [t, h - t], [w - t, h - t], [w - t, t]]))
    }
    case 'bevel': {
      const t = a('adj', 12500) * ss
      return [
        { d: rect },
        { d: poly([[0, 0], [w, 0], [w - t, t], [t, t], [t, h - t], [0, h]]), tone: 'lighten' },
        { d: poly([[w, h], [0, h], [t, h - t], [w - t, h - t], [w - t, t], [w, 0]]), tone: 'darken' }
      ]
    }
    case 'cube': {
      const t = a('adj', 25000) * ss
      return [
        { d: poly([[0, t], [w - t, t], [w - t, h], [0, h]]) },
        { d: poly([[0, t], [t, 0], [w, 0], [w - t, t]]), tone: 'lighten' },
        { d: poly([[w - t, t], [w, 0], [w, h - t], [w - t, h]]), tone: 'darken' }
      ]
    }
    case 'can':
    case 'flowChartMagneticDisk': {
      const ry = name === 'can' ? (a('adj', 25000) * ss) / 2 : h / 6
      return [
        { d: `M0 ${n(ry)}L0 ${n(h - ry)}A${n(w / 2)} ${n(ry)} 0 0 0 ${n(w)} ${n(h - ry)}L${n(w)} ${n(ry)}Z` },
        { d: ellipse(w / 2, ry, w / 2, ry), tone: 'lighten' }
      ]
    }
    case 'heart':
      return one(`M${n(w / 2)} ${n(h / 4)}C${n(w * 0.71)} ${n(-h * 0.33)} ${n(w * 1.51)} ${n(h / 4)} ${n(w / 2)} ${n(h)}C${n(-w * 0.51)} ${n(h / 4)} ${n(w * 0.29)} ${n(-h * 0.33)} ${n(w / 2)} ${n(h / 4)}Z`)
    case 'teardrop':
      return one(`M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w / 2)} 0L${n(w)} 0L${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w / 2)} ${n(h)}A${n(w / 2)} ${n(h / 2)} 0 0 1 0 ${n(h / 2)}Z`)
    case 'cloud':
      return one(cloud(w, h))
    case 'cloudCallout': {
      const [tx, ty] = [w / 2 + a('adj1', -20833) * w, h / 2 + a('adj2', 62500) * h]
      return [{ d: cloud(w, h) }, { d: ellipse(tx, ty, ss * 0.03, ss * 0.03) }, { d: ellipse(tx + (w / 2 - tx) * 0.12, ty - (ty - h / 2) * 0.12, ss * 0.05, ss * 0.05) }]
    }
    case 'wedgeRectCallout':
      return one(callout(w, h, 0, w / 2 + a('adj1', -20833) * w, h / 2 + a('adj2', 62500) * h))
    case 'wedgeRoundRectCallout':
      return one(callout(w, h, a('adj3', 16667) * ss, w / 2 + a('adj1', -20833) * w, h / 2 + a('adj2', 62500) * h))
    case 'wedgeEllipseCallout': {
      const [tx, ty] = [w / 2 + a('adj1', -20833) * w, h / 2 + a('adj2', 62500) * h]
      const at = (Math.atan2((ty - h / 2) / h, (tx - w / 2) / w) * 180) / Math.PI
      return one(pie(w, h, at + 11, at - 11, false) + `L${n(tx)} ${n(ty)}Z`)
    }
    case 'flowChartTerminator':
      return one(rounded(w, h, Array(4).fill(ss / 2)))
    case 'flowChartDocument':
      return one(`M0 0L${n(w)} 0L${n(w)} ${n(h * 0.8)}C${n(w / 2)} ${n(h * 0.8)} ${n(w / 2)} ${n(h * 1.1)} 0 ${n(h * 0.93)}Z`)
    case 'flowChartPredefinedProcess':
      return [{ d: rect }, { d: line([[w / 8, 0], [w / 8, h]]) + line([[w * 0.875, 0], [w * 0.875, h]]), fill: false }]
    case 'flowChartDelay':
      return one(`M0 0L${n(w / 2)} 0A${n(w / 2)} ${n(h / 2)} 0 0 1 ${n(w / 2)} ${n(h)}L0 ${n(h)}Z`)
    case 'flowChartOr':
    case 'flowChartSummingJunction':
      return [{ d: ellipse(w / 2, h / 2, w / 2, h / 2) }, { d: name === 'flowChartOr' ? line([[w / 2, 0], [w / 2, h]]) + line([[0, h / 2], [w, h / 2]]) : line([[w * 0.146, h * 0.146], [w * 0.854, h * 0.854]]) + line([[w * 0.854, h * 0.146], [w * 0.146, h * 0.854]]), fill: false }]
    case 'arc': {
      const [from, to] = [(adj.adj1 ?? 16200000) / 60000, (adj.adj2 ?? 0) / 60000]
      return [{ d: pie(w, h, from, to, false), fill: false }]
    }
    case 'pie':
      return one(pie(w, h, (adj.adj1 ?? 0) / 60000, (adj.adj2 ?? 16200000) / 60000, true))
    case 'chord':
      return one(pie(w, h, (adj.adj1 ?? 2700000) / 60000, (adj.adj2 ?? 16200000) / 60000, false) + 'Z')
    case 'blockArc': {
      const [from, to] = [(adj.adj1 ?? 10800000) / 60000, (adj.adj2 ?? 0) / 60000]
      const sweep = (to - from + 360) % 360 || 360
      const t = a('adj3', 25000) * ss
      const rad = Math.PI / 180
      const at = (deg: number, rx: number, ry: number): Pt => [w / 2 + rx * Math.cos(deg * rad), h / 2 + ry * Math.sin(deg * rad)]
      const [ix, iy] = [Math.max(0, w / 2 - t), Math.max(0, h / 2 - t)]
      const [p, q] = [at(from, w / 2, h / 2), at(to, ix, iy)]
      return one(`M${n(p[0])} ${n(p[1])}${arcTo(p[0], p[1], w / 2, h / 2, from, sweep).d}L${n(q[0])} ${n(q[1])}${arcTo(q[0], q[1], ix, iy, to, -sweep).d}Z`)
    }
    case 'leftBracket':
    case 'rightBracket':
    case 'bracketPair': {
      const r = Math.min(a('adj', name === 'bracketPair' ? 16667 : 8333) * ss, h / 2)
      const rx = name === 'bracketPair' ? r : w
      const left = `M${n(rx)} 0A${n(rx)} ${n(r)} 0 0 0 0 ${n(r)}L0 ${n(h - r)}A${n(rx)} ${n(r)} 0 0 0 ${n(rx)} ${n(h)}`
      const right = `M${n(w - rx)} 0A${n(rx)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}L${n(w)} ${n(h - r)}A${n(rx)} ${n(r)} 0 0 1 ${n(w - rx)} ${n(h)}`
      return [{ d: name === 'leftBracket' ? left : name === 'rightBracket' ? right : left + right, fill: false }]
    }
    case 'leftBrace':
    case 'rightBrace':
    case 'bracePair': {
      const r = Math.min(a(name === 'bracePair' ? 'adj' : 'adj1', 8333) * ss, h / 4)
      const m = name === 'bracePair' ? h / 2 : a('adj2', 50000) * h
      const c = name === 'bracePair' ? r : w / 2
      const side = (x0: number, dir: number): string => {
        const s = dir > 0 ? 0 : 1
        const e = dir > 0 ? 1 : 0
        const mid = x0 + dir * c
        return (
          `M${n(x0 + dir * c * 2)} 0A${n(c)} ${n(r)} 0 0 ${s} ${n(mid)} ${n(r)}L${n(mid)} ${n(m - r)}A${n(c)} ${n(r)} 0 0 ${e} ${n(x0)} ${n(m)}` +
          `A${n(c)} ${n(r)} 0 0 ${e} ${n(mid)} ${n(m + r)}L${n(mid)} ${n(h - r)}A${n(c)} ${n(r)} 0 0 ${s} ${n(x0 + dir * c * 2)} ${n(h)}`
        )
      }
      return [{ d: name === 'leftBrace' ? side(0, 1) : name === 'rightBrace' ? side(w, -1) : side(0, 1) + side(w, -1), fill: false }]
    }
    case 'line':
    case 'straightConnector1':
      return [{ d: line([[0, 0], [w, h]]), fill: false }]
    case 'bentConnector2':
      return [{ d: line([[0, 0], [w, 0], [w, h]]), fill: false }]
    case 'bentConnector3': {
      const x = a('adj1', 50000) * w
      return [{ d: line([[0, 0], [x, 0], [x, h], [w, h]]), fill: false }]
    }
    case 'bentConnector4': {
      const [x, y] = [a('adj1', 50000) * w, a('adj2', 50000) * h]
      return [{ d: line([[0, 0], [x, 0], [x, y], [w, y], [w, h]]), fill: false }]
    }
    case 'bentConnector5': {
      const [x, y, x2] = [a('adj1', 50000) * w, a('adj2', 50000) * h, a('adj3', 50000) * w]
      return [{ d: line([[0, 0], [x, 0], [x, y], [x2, y], [x2, h], [w, h]]), fill: false }]
    }
    case 'curvedConnector2':
      return [{ d: `M0 0C${n(w / 2)} 0 ${n(w)} ${n(h / 2)} ${n(w)} ${n(h)}`, fill: false }]
    case 'curvedConnector3':
    case 'curvedConnector4':
    case 'curvedConnector5': {
      const x = a('adj1', 50000) * w
      return [{ d: `M0 0C${n(x)} 0 ${n(x)} ${n(h)} ${n(w)} ${n(h)}`, fill: false }]
    }
    default:
      return one(rect)
  }
}

/**
 * The value of a guide formula of a free-form shape ("*\/ w 1 2", "+- x1 0 x2"...).
 * Angles are in 1/60000 of a degree.
 */
export function guideValue(fmla: string, vars: Record<string, number>): number {
  const [op, ...args] = fmla.trim().split(/\s+/)
  const v = (i: number): number => guideArg(args[i] ?? '0', vars)
  const rad = Math.PI / 180 / 60000
  switch (op) {
    case 'val':
      return v(0)
    case '*/':
      return (v(0) * v(1)) / (v(2) || 1)
    case '+-':
      return v(0) + v(1) - v(2)
    case '+/':
      return (v(0) + v(1)) / (v(2) || 1)
    case '?:':
      return v(0) > 0 ? v(1) : v(2)
    case 'abs':
      return Math.abs(v(0))
    case 'sqrt':
      return Math.sqrt(Math.max(0, v(0)))
    case 'min':
      return Math.min(v(0), v(1))
    case 'max':
      return Math.max(v(0), v(1))
    case 'pin':
      return Math.min(Math.max(v(0), v(1)), v(2))
    case 'mod':
      return Math.hypot(v(0), v(1), v(2))
    case 'sin':
      return v(0) * Math.sin(v(1) * rad)
    case 'cos':
      return v(0) * Math.cos(v(1) * rad)
    case 'tan':
      return v(0) * Math.tan(v(1) * rad)
    case 'at2':
      return Math.atan2(v(1), v(0)) / rad
    case 'cat2':
      return v(0) * Math.cos(Math.atan2(v(2), v(1)))
    case 'sat2':
      return v(0) * Math.sin(Math.atan2(v(2), v(1)))
    default:
      return 0
  }
}

/** A number, or the name of a guide. */
export function guideArg(arg: string, vars: Record<string, number>): number {
  const num = Number(arg)
  return Number.isFinite(num) && arg !== '' ? num : (vars[arg] ?? 0)
}

/** The names every free-form shape can use in its formulas. */
export function builtinGuides(w: number, h: number): Record<string, number> {
  const ss = Math.min(w, h)
  const vars: Record<string, number> = { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss, ls: Math.max(w, h), cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000 }
  for (const d of [2, 3, 4, 5, 6, 8, 10, 16, 32]) {
    vars[`wd${d}`] = w / d
    vars[`hd${d}`] = h / d
    vars[`ssd${d}`] = ss / d
  }
  return vars
}
