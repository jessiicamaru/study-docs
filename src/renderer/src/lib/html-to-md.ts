// Pasting into a Markdown note: what was copied from a web page, Claude, Word, Google Docs or
// Excel arrives as HTML, and is turned into Markdown here so lists keep their nesting (sub-items
// indented under the item they belong to), tables stay tables, and bold/links/code are kept.
// A block of cells copied as tab-separated text (Excel without HTML, a TSV file) also becomes a
// table. Ctrl+Shift+V still pastes the plain text.

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'META', 'TITLE', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'SVG', 'svg', 'CANVAS', 'IFRAME', 'OBJECT'])
const BLOCK = new Set([
  'P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'DETAILS', 'SUMMARY',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'TABLE', 'HR', 'DL', 'DT', 'DD', 'ADDRESS', 'CENTER', 'BODY', 'HTML'
])
// Tags that mean the copy had real structure. HTML without any of them (VS Code copies code as
// coloured <div>/<span>s) is pasted as its plain text.
const STRUCTURE = 'ul,ol,table,h1,h2,h3,h4,h5,h6,pre,blockquote,strong,b,em,i,a[href],code,img,hr,del,s'

/** Whether pasted HTML has structure worth keeping (lists, tables, headings, bold, links…). */
export function worthConverting(html: string): boolean {
  if (!html || !/<[a-z]/i.test(html)) return false
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return doc.body.querySelector(STRUCTURE) !== null
}

/** Pasted HTML -> Markdown. */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return tidy(blocks(doc.body).join('\n\n'))
}

/** Tab-separated rows (2 or more, all with the same number of cells) -> a Markdown table. */
export function tsvToMarkdown(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  if (lines.length < 2 || !lines[0].includes('\t')) return null
  const rows = lines.map((l) => l.split('\t'))
  if (rows.some((r) => r.length !== rows[0].length)) return null
  return table(rows.map((r) => r.map((c) => cell(c.replace(/^"([\s\S]*)"$/, '$1')))))
}

function tidy(md: string): string {
  return md
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
}

function isElement(n: Node): n is HTMLElement {
  return n.nodeType === 1
}

function isBlock(n: Node): boolean {
  return isElement(n) && BLOCK.has(n.tagName.toUpperCase())
}

/** The Markdown blocks inside an element (paragraphs, lists, tables…), in order. */
function blocks(el: Node): string[] {
  const out: string[] = []
  let run: Node[] = []
  const flush = (): void => {
    const text = inlines(run).trim()
    if (text) out.push(text)
    run = []
  }
  for (const n of Array.from(el.childNodes)) {
    if (isElement(n) && SKIP.has(n.tagName.toUpperCase())) continue
    if (isBlock(n)) {
      flush()
      const b = block(n as HTMLElement)
      if (b) out.push(b)
    } else run.push(n)
  }
  flush()
  return out
}

function block(el: HTMLElement): string {
  const tag = el.tagName.toUpperCase()
  const h = /^H([1-6])$/.exec(tag)
  if (h) {
    const text = inlines(Array.from(el.childNodes)).replace(/\s*\n\s*/g, ' ').trim()
    return text ? `${'#'.repeat(Number(h[1]))} ${text}` : ''
  }
  switch (tag) {
    case 'UL':
    case 'OL':
      return list(el)
    case 'PRE':
      return fence(el)
    case 'BLOCKQUOTE':
      return blocks(el)
        .join('\n\n')
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    case 'TABLE':
      return htmlTable(el)
    case 'HR':
      return '---'
    case 'LI':
      // An <li> outside a list (copied on its own): a bullet.
      return item(el, '- ')
    default:
      return blocks(el).join('\n\n')
  }
}

function list(el: HTMLElement): string {
  const ordered = el.tagName.toUpperCase() === 'OL'
  let n = ordered ? Number(el.getAttribute('start') ?? 1) || 1 : 0
  const items: string[] = []
  for (const child of Array.from(el.children)) {
    const tag = child.tagName.toUpperCase()
    if (tag === 'LI') {
      items.push(item(child as HTMLElement, ordered ? `${n++}. ` : '- '))
    } else if ((tag === 'UL' || tag === 'OL') && items.length) {
      // A list placed directly in a list (not inside an <li>) belongs to the item before it.
      const width = /^(\d+\. |- )/.exec(items[items.length - 1])![0].length
      items[items.length - 1] += '\n' + indent(list(child as HTMLElement), width)
    }
  }
  return items.join('\n')
}

function item(li: HTMLElement, marker: string): string {
  let prefix = ''
  const box = li.querySelector(':scope > input[type=checkbox], :scope > p > input[type=checkbox]') as HTMLInputElement | null
  if (box) prefix = box.checked || box.hasAttribute('checked') ? '[x] ' : '[ ] '
  const parts = blocks(li)
  // A paragraph followed by a sub-list stays tight ("text\n   - sub"); two paragraphs need a gap.
  let body = ''
  parts.forEach((p, i) => {
    if (i === 0) body = p
    else body += (/^(\s*)([-*+]|\d+\.) /.test(p) ? '\n' : '\n\n') + p
  })
  return marker + indent(prefix + body, marker.length).replace(/^ +/, '')
}

function indent(text: string, width: number): string {
  const pad = ' '.repeat(width)
  return text
    .split('\n')
    .map((l) => (l ? pad + l : l))
    .join('\n')
}

function fence(pre: HTMLElement): string {
  const code = pre.querySelector('code')
  const lang = /(?:^|\s)(?:language|lang)-([\w+#.-]+)/.exec(code?.className ?? pre.className)?.[1] ?? ''
  const text = (pre.textContent ?? '').replace(/\n$/, '')
  const longest = Math.max(2, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}${lang}\n${text}\n${ticks}`
}

function htmlTable(el: HTMLElement): string {
  const rows: string[][] = []
  for (const tr of Array.from(el.querySelectorAll('tr'))) {
    if (tr.closest('table') !== el) continue // rows of a table inside a cell
    const cells = Array.from(tr.children).filter((c) => /^(TD|TH)$/i.test(c.tagName))
    const row: string[] = []
    for (const c of cells) {
      row.push(cell(blocks(c).join(' ')))
      const span = Number(c.getAttribute('colspan') ?? 1)
      for (let i = 1; i < span && i < 50; i++) row.push('')
    }
    if (row.length) rows.push(row)
  }
  return rows.length ? table(rows) : ''
}

function cell(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()
}

function table(rows: string[][]): string {
  const width = Math.max(...rows.map((r) => r.length))
  const full = rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')])
  const line = (r: string[]): string => `| ${r.join(' | ')} |`
  return [line(full[0]), line(full[0].map(() => '---')), ...full.slice(1).map(line)].join('\n')
}

/** Inline Markdown for a run of nodes (text, bold, links, code…). */
function inlines(nodes: Node[]): string {
  return nodes.map(inline).join('').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n')
}

function inline(n: Node): string {
  if (n.nodeType === 3) return (n.textContent ?? '').replace(/[\s\u00a0]+/g, ' ')
  if (!isElement(n)) return ''
  const tag = n.tagName.toUpperCase()
  if (SKIP.has(tag)) return ''
  if (tag === 'BR') return '\\\n'
  if (tag === 'INPUT') return ''
  if (isBlock(n)) return blocks(n).join(' ')
  const inner = (): string => inlines(Array.from(n.childNodes))
  const style = (n.getAttribute('style') ?? '').toLowerCase()
  const weight = /font-weight:\s*(\w+)/.exec(style)?.[1]
  const notBold = weight === 'normal' || (weight !== undefined && Number(weight) < 600)
  switch (tag) {
    case 'STRONG':
    case 'B':
      return notBold ? inner() : wrap(inner(), '**')
    case 'EM':
    case 'I':
      return wrap(inner(), '*')
    case 'DEL':
    case 'S':
    case 'STRIKE':
      return wrap(inner(), '~~')
    case 'CODE':
    case 'KBD':
    case 'SAMP': {
      const text = (n.textContent ?? '').replace(/\s+/g, ' ')
      if (!text.trim()) return text
      const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length))
      const ticks = '`'.repeat(longest + 1)
      const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
      return `${ticks}${pad}${text}${pad}${ticks}`
    }
    case 'A': {
      const href = n.getAttribute('href') ?? ''
      const text = inner()
      if (!/^(https?:|mailto:)/i.test(href) || !text.trim()) return text
      return text.trim() === href ? `<${href}>` : `[${text.trim()}](${href.replace(/[()\s]/g, encodeURIComponent)})`
    }
    case 'IMG': {
      const src = n.getAttribute('src') ?? ''
      if (!/^(https?:|data:image\/)/i.test(src)) return ''
      return `![${(n.getAttribute('alt') ?? '').replace(/[[\]]/g, '')}](${src})`
    }
    case 'SPAN': {
      let text = inner()
      if (weight && !notBold) text = wrap(text, '**')
      if (/font-style:\s*italic/.test(style)) text = wrap(text, '*')
      return text
    }
    default:
      return inner()
  }
}

/** "**" around text, with the spaces at its ends left outside (or it isn't bold). */
function wrap(text: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!
  if (!m[2]) return text
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`
}
