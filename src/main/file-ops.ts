// Names and starting content of notes created in the app (see the 'fs:*' handlers in index.ts).
// No Electron imports here, so this file is unit tested directly.

import { t } from '../shared/i18n'
import { noteStyleBlock } from './page-style'

export type NoteKind = 'md' | 'html'

const BAD_CHARS = /[\\/:*?"<>|\u0000-\u001f]/
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** A file or folder name as typed, checked for Windows. Throws a message for the user. */
export function checkName(input: string): string {
  const name = String(input ?? '').trim()
  if (!name) throw new Error(t('Hãy nhập tên.'))
  if (BAD_CHARS.test(name)) throw new Error(t('Tên không được có các ký tự \\ / : * ? " < > |'))
  if (name === '.' || name === '..' || RESERVED.test(name)) throw new Error(t('Windows không cho dùng tên "{0}".', { 0: name }))
  if (name.startsWith('.')) throw new Error(t('Tên bắt đầu bằng dấu chấm sẽ bị ẩn; hãy đặt tên khác.'))
  if (/[. ]$/.test(name)) throw new Error(t('Tên không được kết thúc bằng dấu chấm hoặc dấu cách.'))
  if (name.length > 200) throw new Error(t('Tên quá dài.'))
  return name
}

/** "Bài 1" + md -> "Bài 1.md"; a name that already ends with the right extension is kept. */
export function noteFileName(input: string, kind: NoteKind): string {
  const name = checkName(input)
  const has = kind === 'md' ? /\.(md|markdown)$/i : /\.html?$/i
  return has.test(name) ? name : `${name}.${kind}`
}

/** A rename keeps the extension when you leave it out ("Bài 2" for "Bài 1.md" -> "Bài 2.md"). */
export function renamedFileName(input: string, current: string): string {
  const name = checkName(input)
  const ext = /\.[^.]+$/.exec(current)?.[0] ?? ''
  return ext && !name.toLowerCase().endsWith(ext.toLowerCase()) ? `${name}${ext}` : name
}

const escapeHtml = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** What a new note starts with: its title, and for HTML a page with the app's note style (page-style.ts). */
export function noteTemplate(fileName: string, kind: NoteKind): string {
  const title = fileName.replace(/\.(md|markdown|html?)$/i, '')
  if (kind === 'md') return `# ${title}\n\n`
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${noteStyleBlock()}
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(t('Viết ở đây…'))}</p>
</body>
</html>
`
}

// ---------- note templates ----------

/** A template file: its name (without extension) and kind. */
export interface NoteTemplate {
  name: string
  kind: NoteKind
}

const pad = (n: number): string => String(n).padStart(2, '0')

/**
 * Fills a template: {{title}}, {{date}} (17/12/2026), {{time}} (09:30), {{weekday}} (Thứ Năm),
 * {{folder}} (the folder the note is created in). Unknown {{...}} are left as they are.
 */
export function fillTemplate(text: string, values: { title: string; folder: string; now: Date; lang?: string }): string {
  const { now } = values
  const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`
  const weekday = now.toLocaleDateString(values.lang ?? 'vi-VN', { weekday: 'long' })
  const fields: Record<string, string> = { title: values.title, date, time, weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1), folder: values.folder }
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => fields[key.toLowerCase()] ?? all)
}

/** Templates put in the folder the first time it is made (the user can change or delete them). */
export function defaultTemplates(): { file: string; text: string }[] {
  return [
    {
      file: t('Ghi chép buổi học') + '.md',
      text: t('# {{title}}\n\n*{{weekday}}, {{date}}*\n\n## Nội dung chính\n\n- \n\n## Ví dụ\n\n\n## Câu hỏi còn chưa rõ\n\n- [ ] \n\n## Tóm tắt (3 câu)\n\n')
    },
    {
      file: t('Ôn thi') + '.md',
      text: t('# {{title}}\n\n## Phạm vi thi\n\n- [ ] \n\n## Định nghĩa, công thức cần nhớ\n\n| Khái niệm | Ý chính |\n| --- | --- |\n|  |  |\n\n## Dạng bài hay gặp\n\n1. \n\n## Lỗi hay mắc\n\n- \n')
    },
    {
      file: t('Đọc sách') + '.md',
      text: t('# {{title}}\n\n- Tác giả: \n- Bắt đầu đọc: {{date}}\n\n## Ý chính từng chương\n\n\n## Trích dẫn hay\n\n> \n\n## Mình rút ra được gì\n\n')
    }
  ]
}
