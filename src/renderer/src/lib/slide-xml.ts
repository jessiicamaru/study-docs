// Small helpers to read the XML of a PowerPoint file, and its colours.

/** The first child with this (local) name. */
export function kid(el: Element | null | undefined, name: string): Element | null {
  if (el) for (const c of el.children) if (c.localName === name) return c
  return null
}
export const kids = (el: Element | null | undefined, name: string): Element[] => (el ? [...el.children].filter((c) => c.localName === name) : [])
/** Follow children by name: at(sp, 'spPr', 'xfrm'). */
export const at = (el: Element | null | undefined, ...names: string[]): Element | null => names.reduce<Element | null>((e, n) => kid(e, n), el ?? null)
export const num = (s: string | null | undefined, dflt = 0): number => {
  const n = s == null || s === '' ? NaN : Number(s)
  return Number.isFinite(n) ? n : dflt
}

/** An SVG drawing area of w x h pixels that fills its box. */
export const svgOpen = (w: number, h: number, style = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}" preserveAspectRatio="none" aria-hidden="true"${style ? ` style="${style}"` : ''}>`

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}
export const css = (c: Rgba): string => {
  const [r, g, b] = [c.r, c.g, c.b].map((v) => Math.round(Math.min(255, Math.max(0, v))))
  return c.a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${Math.round(c.a * 1000) / 1000})`
}
export const hex = (s: string): Rgba | null => {
  if (!/^[0-9a-f]{6}$/i.test(s)) return null
  const n = parseInt(s, 16)
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }
}

function toHsl({ r, g, b }: Rgba): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255]
  const max = Math.max(x, y, z)
  const min = Math.min(x, y, z)
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const s = d / (l > 0.5 ? 2 - max - min : max + min)
  const h = max === x ? (y - z) / d + (y < z ? 6 : 0) : max === y ? (z - x) / d + 2 : (x - y) / d + 4
  return [h / 6, s, l]
}
function fromHsl(h: number, s: number, l: number, a: number): Rgba {
  const clamp = (v: number): number => Math.min(1, Math.max(0, v))
  ;[s, l] = [clamp(s), clamp(l)]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const part = (t: number): number => {
    t = ((t % 1) + 1) % 1
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
    return v * 255
  }
  return { r: part(h + 1 / 3), g: part(h), b: part(h - 1 / 3), a }
}
const toLinear = (v: number): number => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const fromLinear = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Apply one colour change of DrawingML (<a:lumMod val="75000"/>...). */
export function modify(c: Rgba, op: string, val: number): Rgba {
  const v = val / 100000
  const linear = (f: (x: number) => number): Rgba => ({ r: fromLinear(f(toLinear(c.r))), g: fromLinear(f(toLinear(c.g))), b: fromLinear(f(toLinear(c.b))), a: c.a })
  const hsl = (f: (h: number, s: number, l: number) => [number, number, number]): Rgba => fromHsl(...f(...toHsl(c)), c.a)
  switch (op) {
    case 'alpha':
      return { ...c, a: v }
    case 'alphaMod':
      return { ...c, a: c.a * v }
    case 'alphaOff':
      return { ...c, a: c.a + v }
    case 'lumMod':
      return hsl((h, s, l) => [h, s, l * v])
    case 'lumOff':
      return hsl((h, s, l) => [h, s, l + v])
    case 'lum':
      return hsl((h, s) => [h, s, v])
    case 'satMod':
      return hsl((h, s, l) => [h, s * v, l])
    case 'satOff':
      return hsl((h, s, l) => [h, s + v, l])
    case 'hueMod':
      return hsl((h, s, l) => [h * v, s, l])
    case 'hueOff':
      return hsl((h, s, l) => [h + val / 21600000, s, l])
    case 'shade':
      return linear((x) => x * v)
    case 'tint':
      return linear((x) => x * v + (1 - v))
    case 'inv':
      return linear((x) => 1 - x)
    case 'gray': {
      const g = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
      return { r: g, g, b: g, a: c.a }
    }
    default:
      return c
  }
}

// prstClr names that are written out in full in DrawingML or that decks really use.
const NAMED: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', orange: 'FFA500', gray: '808080', grey: '808080', ltGray: 'D3D3D3', dkGray: 'A9A9A9', silver: 'C0C0C0', navy: '000080', purple: '800080', teal: '008080', maroon: '800000', lime: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', pink: 'FFC0CB', brown: 'A52A2A', gold: 'FFD700', dkBlue: '00008B', dkRed: '8B0000', dkGreen: '006400', ltBlue: 'ADD8E6', ltGreen: '90EE90' }

const COLORS = /^(srgb|scheme|sys|prst|scrgb|hsl)Clr$/

/** The colour inside an element (<a:solidFill>, <a:fontRef>...), with its changes applied. */
export function colorIn(el: Element | null | undefined, scheme: (name: string) => Rgba | null): Rgba | null {
  const c = el && [...el.children].find((x) => COLORS.test(x.localName))
  if (!c) return null
  const val = c.getAttribute('val') ?? ''
  let out: Rgba | null = null
  if (c.localName === 'srgbClr') out = hex(val)
  else if (c.localName === 'schemeClr') out = scheme(val)
  else if (c.localName === 'sysClr') out = hex(c.getAttribute('lastClr') ?? (val === 'window' ? 'FFFFFF' : '000000'))
  else if (c.localName === 'prstClr') out = hex(NAMED[val] ?? '000000')
  else if (c.localName === 'scrgbClr') {
    const part = (k: string): number => fromLinear(num(c.getAttribute(k)) / 100000)
    out = { r: part('r'), g: part('g'), b: part('b'), a: 1 }
  } else out = fromHsl(num(c.getAttribute('hue')) / 21600000, num(c.getAttribute('sat')) / 100000, num(c.getAttribute('lum')) / 100000, 1)
  if (!out) return null
  for (const m of c.children) out = modify(out, m.localName, num(m.getAttribute('val')))
  return out
}
