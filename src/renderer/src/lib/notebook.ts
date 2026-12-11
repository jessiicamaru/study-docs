// A Jupyter notebook (.ipynb) as a reading page: Markdown cells as Markdown (formulas too), code
// cells with their colours and their saved outputs (text, tables, pictures, errors). Nothing is
// run: what is shown is what the notebook saved.

import hljs from 'highlight.js/lib/common'
import { parseNotebook } from '../../../main/office-text'
import { renderMarkdown } from '../components/MarkdownView'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const joined = (s: unknown): string => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '')
/** Terminal colours in error tracebacks. */
const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')

export function highlightCode(code: string, language: string): string {
  const lang = hljs.getLanguage(language) ? language : null
  if (!lang || code.length > 300_000) return esc(code)
  try {
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
  } catch {
    return esc(code)
  }
}

interface Output {
  output_type?: string
  text?: unknown
  name?: string
  data?: Record<string, unknown>
  ename?: string
  evalue?: string
  traceback?: string[]
}

function outputHtml(o: Output): string {
  if (o.output_type === 'stream') return `<pre class="nb-out${o.name === 'stderr' ? ' nb-err' : ''}">${esc(stripAnsi(joined(o.text)))}</pre>`
  if (o.output_type === 'error') {
    const trace = (o.traceback ?? []).map(stripAnsi).join('\n') || `${o.ename ?? ''}: ${o.evalue ?? ''}`
    return `<pre class="nb-out nb-err">${esc(trace)}</pre>`
  }
  const data = o.data ?? {}
  for (const type of ['image/png', 'image/jpeg', 'image/gif']) {
    const b64 = joined(data[type]).replace(/\s/g, '')
    if (b64) return `<figure class="nb-out-img"><img alt="" src="data:${type};base64,${b64}"></figure>`
  }
  const svg = joined(data['image/svg+xml'])
  if (svg) return `<figure class="nb-out-img"><img alt="" src="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}"></figure>`
  const html = joined(data['text/html'])
  if (html) return `<div class="nb-out nb-html">${html}</div>` // sanitized with the whole page
  const md = joined(data['text/markdown'])
  if (md) return `<div class="nb-out">${renderMarkdown(md)}</div>`
  const plain = joined(data['text/plain'])
  return plain ? `<pre class="nb-out">${esc(stripAnsi(plain))}</pre>` : ''
}

/** The notebook as HTML (to be sanitized by the caller). */
export function notebookToHtml(text: string): string {
  const { cells, language } = parseNotebook(text)
  const lang = language === 'python3' ? 'python' : language
  return cells
    .map((cell) => {
      const c = cell as { cell_type?: string; source?: unknown; execution_count?: number | null; outputs?: Output[] }
      const source = joined(c.source)
      if (c.cell_type === 'markdown') return `<div class="nb-md">${renderMarkdown(source)}</div>`
      if (c.cell_type === 'code') {
        const n = c.execution_count ?? ' '
        const outputs = (c.outputs ?? []).map(outputHtml).join('')
        return (
          `<div class="nb-code"><div class="nb-prompt">In [${n}]:</div><pre><code class="hljs language-${esc(lang)}">${highlightCode(source, lang)}</code></pre></div>` +
          (outputs ? `<div class="nb-outputs">${outputs}</div>` : '')
        )
      }
      return source.trim() ? `<pre class="nb-raw">${esc(source)}</pre>` : ''
    })
    .join('')
}
