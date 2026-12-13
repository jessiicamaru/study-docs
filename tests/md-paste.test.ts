// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { EditorState, EditorSelection } from '@codemirror/state'
import { htmlToMarkdown, tsvToMarkdown, worthConverting } from '../src/renderer/src/lib/html-to-md'
import { listIndent, pastedMarkdown } from '../src/renderer/src/lib/md-lists'

describe('htmlToMarkdown', () => {
  it('keeps sub-lists under the item they belong to', () => {
    const html = `<p><strong>⑤ Tìm tin</strong> (<code>_handle_retrieval</code>). Đây là phần lõi:</p>
      <ol>
        <li>Nếu câu chỉ nêu tên chuyên mục, bot liệt kê bài.</li>
        <li>Chọn chỉ mục:
          <ul><li>câu có dấu: chỉ mục chính;</li><li>câu không dấu: chỉ mục âm tiết.</li></ul>
        </li>
        <li><p>Nếu không bài nào đạt ngưỡng:</p>
          <ul><li><strong>Gõ sai:</strong> n-gram</li><li><strong>Theo nghĩa:</strong> chạy khi bật <code>--semantic</code>.</li></ul>
        </li>
      </ol>`
    expect(htmlToMarkdown(html)).toBe(
      [
        '**⑤ Tìm tin** (`_handle_retrieval`). Đây là phần lõi:',
        '',
        '1. Nếu câu chỉ nêu tên chuyên mục, bot liệt kê bài.',
        '2. Chọn chỉ mục:',
        '   - câu có dấu: chỉ mục chính;',
        '   - câu không dấu: chỉ mục âm tiết.',
        '3. Nếu không bài nào đạt ngưỡng:',
        '   - **Gõ sai:** n-gram',
        '   - **Theo nghĩa:** chạy khi bật `--semantic`.'
      ].join('\n')
    )
  })

  it('nests three levels deep and handles a list placed directly in a list', () => {
    const html = '<ul><li>a<ul><li>b<ol><li>c</li><li>d</li></ol></li></ul></li><ol><li>e</li></ol></ul>'
    expect(htmlToMarkdown(html)).toBe('- a\n  - b\n    1. c\n    2. d\n  1. e')
  })

  it('turns tables into Markdown tables', () => {
    const html = '<table><thead><tr><th>Tên</th><th>Điểm</th></tr></thead><tbody><tr><td>A | B</td><td><b>9</b></td></tr><tr><td colspan="2">x</td></tr></tbody></table>'
    expect(htmlToMarkdown(html)).toBe('| Tên | Điểm |\n| --- | --- |\n| A \\| B | **9** |\n| x |  |')
  })

  it('keeps headings, links, code blocks and quotes', () => {
    const html =
      '<h2>Bước 1</h2><p>Xem <a href="https://example.com/a">trang này</a>.</p><pre><code class="language-py">print(1)\n</code></pre><blockquote><p>chú ý</p></blockquote>'
    expect(htmlToMarkdown(html)).toBe('## Bước 1\n\nXem [trang này](https://example.com/a).\n\n```py\nprint(1)\n```\n\n> chú ý')
  })

  it('ignores the bold wrapper Google Docs puts around everything', () => {
    const html = '<b style="font-weight:normal" id="docs-internal-guid-1"><span style="font-weight:700">Đậm</span><span> thường</span></b>'
    expect(htmlToMarkdown(html)).toBe('**Đậm** thường')
  })

  it('leaves coloured code from an editor (no structure) to the plain-text paste', () => {
    expect(worthConverting('<div style="color:#000"><span style="color:red">const</span> x = 1</div>')).toBe(false)
    expect(worthConverting('<ul><li>x</li></ul>')).toBe(true)
    expect(worthConverting('')).toBe(false)
  })
})

describe('tsvToMarkdown', () => {
  it('turns cells copied from a spreadsheet into a table', () => {
    expect(tsvToMarkdown('Tên\tĐiểm\r\nAn\t9\r\nBình\t8\r\n')).toBe('| Tên | Điểm |\n| --- | --- |\n| An | 9 |\n| Bình | 8 |')
  })
  it('leaves ordinary text alone', () => {
    expect(tsvToMarkdown('một dòng\thai')).toBeNull()
    expect(tsvToMarkdown('a\tb\nc')).toBeNull()
    expect(tsvToMarkdown('hello\nworld')).toBeNull()
  })
})

describe('pastedMarkdown', () => {
  const list = '<ul><li>a<ul><li>b</li></ul></li></ul>'
  it('indents every pasted line when pasted under a list item', () => {
    expect(pastedMarkdown(list, 'a\nb', '   ')).toEqual({ text: '- a\n     - b', replaceBefore: false })
  })
  it('takes the place of an empty bullet', () => {
    expect(pastedMarkdown(list, 'a\nb', '  - ')).toEqual({ text: '  - a\n    - b', replaceBefore: true })
  })
  it('starts a block on its own lines when pasted after text', () => {
    expect(pastedMarkdown(list, 'a\nb', 'Xem:')!.text).toBe('\n\n- a\n  - b')
  })
  it('returns null for plain text', () => {
    expect(pastedMarkdown('', 'just text', '')).toBeNull()
  })
})

describe('listIndent', () => {
  // Runs Tab (1) or Shift+Tab (-1) with the cursor on the given line (1-based).
  function press(doc: string, line: number, dir: 1 | -1): string {
    let state = EditorState.create({ doc })
    const l = state.doc.line(line)
    state = state.update({ selection: EditorSelection.cursor(l.to) }).state
    let out = doc
    const handled = listIndent(dir)({ state, dispatch: (tr) => (out = tr.state.doc.toString()) })
    return handled ? out : 'not handled'
  }

  it('moves an item under a numbered item far enough to be a sub-list, numbered from 1', () => {
    expect(press('1. a\n2. b\n3. c\n4. d', 3, 1)).toBe('1. a\n2. b\n   1. c\n3. d')
  })
  it('moves a bullet under a bullet by 2 spaces, with its sub-items', () => {
    expect(press('- a\n- b\n  - c\n- d', 2, 1)).toBe('- a\n  - b\n    - c\n- d')
  })
  it('does nothing for the first item of a list (it has nothing to go under)', () => {
    expect(press('- a\n- b', 1, 1)).toBe('- a\n- b')
  })
  it('Shift+Tab moves an item back out and renumbers', () => {
    expect(press('1. a\n   1. b\n   2. c\n2. d', 2, -1)).toBe('1. a\n2. b\n   1. c\n3. d')
  })
  it('leaves lines that are not list items to the normal Tab', () => {
    expect(press('text', 1, 1)).toBe('not handled')
  })
})
