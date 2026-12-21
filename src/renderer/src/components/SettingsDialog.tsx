import { useEffect, useRef, useState } from 'react'
import { DEFAULT_UI, type AppInfo, type AutoBackupStatus, type LibrarySnapshot, type RecoveryItem, type RootInfo, type UiSettings } from '../../../shared/types'
import { errorMessage } from '../lib/docs'
import { getLanguage, t } from '../../../shared/i18n'
import { confirmDialog } from '../lib/ask'
import { isWeb } from '../lib/web-api'
import QRCode from 'qrcode'
import type { WebStatus } from '../../../shared/types'

const ACCENTS = [
  { name: 'Cam đất', value: '#b4531f' },
  { name: 'Xanh dương', value: '#2f5d8a' },
  { name: 'Xanh lá', value: '#3b6b45' },
  { name: 'Tím', value: '#5b4a86' },
  { name: 'Hồng', value: '#b03a6f' },
  { name: 'Xanh ngọc', value: '#0f766e' },
  { name: 'Xám', value: '#4b5563' }
]

interface Props {
  ui: UiSettings
  onChange: (ui: UiSettings) => void
  onClose: () => void
  roots: RootInfo[]
  onAddFolders: () => void
  onRemoveFolder: (key: string) => void
  appInfo: AppInfo | null
  lib: LibrarySnapshot | null
  /** Open on this tab instead of the last one. */
  startTab?: Tab
}

export type SettingsTab = 'appearance' | 'reading' | 'library' | 'data' | 'phone' | 'about'
type Tab = SettingsTab
/** The tab shown last, for as long as the app runs. */
let lastTab: Tab = 'appearance'
const TABS: [Tab, string][] = [
  ['appearance', 'Giao diện'],
  ['reading', 'Đọc'],
  ['library', 'Thư viện'],
  ['data', 'Dữ liệu'],
  ['phone', 'Điện thoại'],
  ['about', 'Cập nhật']
]
/** On a phone, only the look and reading settings (kept on the phone) are offered. */
const tabsHere = (): [Tab, string][] => (isWeb ? TABS.filter(([k]) => k === 'appearance' || k === 'reading') : TABS)

export default function SettingsDialog({ ui, onChange, onClose, roots, onAddFolders, onRemoveFolder, appInfo, lib, startTab }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [updateMsg, setUpdateMsg] = useState<string | null>(null)
  // The app's toasts are hidden behind this modal dialog, so its own messages show here.
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const reportError = (err: unknown): void => {
    setMessage({ text: errorMessage(err), error: true })
  }
  const reportInfo = (text: string): void => {
    setMessage({ text, error: false })
  }
  const set = <K extends keyof UiSettings>(key: K, value: UiSettings[K]): void => onChange({ ...ui, [key]: value })
  // "Khôi phục…" opens the Dữ liệu tab; otherwise the tab used last (also after the window
  // is drawn again for a new language).
  const [tab, setTabState] = useState<Tab>(() => startTab ?? lastTab)
  const setTab = (next: Tab): void => {
    lastTab = next
    setTabState(next)
  }

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const checkUpdates = async (): Promise<void> => {
    setUpdateMsg(t('Đang kiểm tra…'))
    try {
      const { result, version } = await window.api.checkForUpdates()
      setUpdateMsg(
        result === 'latest'
          ? t('Bạn đang dùng bản mới nhất ({0}).', { 0: version })
          : result === 'downloading'
            ? t('Có bản mới {0}. App đang tải ngầm; tải xong sẽ hiện nút "Khởi động lại để cập nhật".', { 0: version })
            : t('Bản {0} đã tải xong. Bấm "Khởi động lại để cập nhật" ở thanh trên cùng, hoặc tắt app để cài.', { 0: version })
      )
    } catch (err) {
      setUpdateMsg(errorMessage(err))
    }
  }

  return (
    <dialog ref={dialogRef} className="settings" onClose={onClose} onCancel={onClose}>
      <header>
        <h2>{t('Cài đặt')}</h2>
        <button className="icon-btn" aria-label={t('Đóng')} onClick={() => dialogRef.current?.close()}>
          ×
        </button>
      </header>
      <div className="settings-main">
      <nav className="settings-tabs" role="tablist" aria-label={t('Nhóm cài đặt')}>
        {tabsHere().map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {t(label)}
            {id === 'data' && (lib?.recovery.length ?? 0) > 0 && <span className="tab-dot" aria-label={t('cần xử lý')} />}
          </button>
        ))}
      </nav>
      {/* Only this part scrolls; the title, the tabs and the buttons stay in place. */}
      <div className="settings-body" role="tabpanel">
      {message && (
        <div className={`dialog-msg ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>
          {message.text}
        </div>
      )}

      {tab === 'appearance' && (
        <>
        <section>
          <h3>{t('Giao diện')}</h3>
          {/* Written in both languages, so it can be found whatever the current one is. */}
          <Row label="Ngôn ngữ / Language">
            <Segmented
              value={ui.language}
              options={[
                ['vi', 'Tiếng Việt'],
                ['en', 'English']
              ]}
              onChange={(v) => set('language', v)}
            />
          </Row>
          <p className="hint">{t('Ô chọn ngày trong lịch đổi theo ngôn ngữ mới sau khi khởi động lại app.')}</p>
          <Row label={t('Chế độ màu')}>
            <Segmented
              value={ui.theme}
              options={[
                ['system', t('Theo Windows')],
                ['light', t('Sáng')],
                ['dark', t('Tối')]
              ]}
              onChange={(v) => set('theme', v)}
            />
          </Row>
          <Row label={t('Màu nhấn')}>
            <div className="swatches">
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  className={`swatch ${ui.accent.toLowerCase() === a.value ? 'active' : ''}`}
                  style={{ background: a.value }}
                  title={t(a.name)}
                  aria-label={t(a.name)}
                  onClick={() => set('accent', a.value)}
                />
              ))}
              <label className="swatch custom" title={t('Chọn màu khác')}>
                <input type="color" value={ui.accent} onChange={(e) => set('accent', e.target.value)} />
              </label>
            </div>
          </Row>
        </section>
        </>
      )}
      {tab === 'reading' && (
        <>
        <section>
          <h3>{t('Đọc Markdown')}</h3>
          <Row label={t('Cỡ chữ: {0}px', { 0: ui.readingSize })}>
            <input
              type="range"
              min={13}
              max={24}
              value={ui.readingSize}
              onChange={(e) => set('readingSize', Number(e.target.value))}
            />
          </Row>
          <Row label={t('Kiểu chữ')}>
            <Segmented
              value={ui.readingFont}
              options={[
                ['sans', t('Không chân')],
                ['serif', t('Có chân')]
              ]}
              onChange={(v) => set('readingFont', v)}
            />
          </Row>
          <Row label={t('Độ rộng trang')}>
            <Segmented
              value={ui.readingWidth}
              options={[
                ['narrow', t('Hẹp')],
                ['normal', t('Vừa')],
                ['wide', t('Rộng')]
              ]}
              onChange={(v) => set('readingWidth', v)}
            />
          </Row>
          <p className="hint">{t('Bài HTML giữ nguyên giao diện riêng của nó; chỉ đổi theo chế độ Sáng/Tối nếu bài có hỗ trợ.')}</p>
        </section>

        <section>
          <h3>{t('Đọc sách (EPUB, Kindle)')}</h3>
          <Row label={t('Số trang trên màn hình')}>
            <Segmented
              value={ui.epubSpread}
              options={[
                ['single', t('Một trang')],
                ['auto', t('Hai trang khi cửa sổ rộng')]
              ]}
              onChange={(v) => set('epubSpread', v)}
            />
          </Row>
          <p className="hint">{t('Màu, kiểu chữ và cỡ chữ của sách theo phần "Đọc Markdown" ở trên.')}</p>
        </section>
        </>
      )}
      {tab === 'library' && (
        <>
        <section>
          <h3>{t('Thư mục trong workspace')}</h3>
          {roots.length === 0 && <p className="hint">{t('Chưa có thư mục nào.')}</p>}
          {roots.map((r) => (
            <Row
              key={r.key}
              label={
                <span>
                  <b>{r.name}</b>
                  {!r.available && <span className="root-missing">{t('không tìm thấy')}</span>}
                  <br />
                  <span className="path">{r.path}</span>
                </span>
              }
            >
              <button
                className="btn small"
                onClick={async () => {
                  const yes = await confirmDialog({ message: t('Bỏ thư mục "{0}" khỏi workspace? File trên ổ đĩa không bị xoá.', { 0: r.name }), ok: t('Bỏ khỏi workspace'), cancel: t('Huỷ') })
                  if (yes) onRemoveFolder(r.key)
                }}
              >{t('Bỏ')}</button>
            </Row>
          ))}
          <button className="btn" onClick={onAddFolders}>{t('+ Thêm thư mục…')}</button>
          <p className="hint">{t('Có thể thêm thư mục ở nhiều ổ đĩa khác nhau (C:, D:, USB...). Tag, trạng thái và ghi chú được lưu trong dữ liệu của app (%APPDATA%\\Study Docs\\data), không ghi gì vào thư mục tài liệu.')}</p>
        </section>

        <section>
          <h3>{t('Thanh bên')}</h3>
          <Row label={t('Sắp xếp bài trong thư mục')}>
            <Segmented
              value={ui.sidebarSort}
              options={[
                ['name', t('Theo tên')],
                ['modified', t('Mới sửa trước')]
              ]}
              onChange={(v) => set('sidebarSort', v)}
            />
          </Row>
          <Row label={t('File ảnh (.png, .jpg, .svg...)')}>
            <Segmented
              value={ui.showImages ? 'show' : 'hide'}
              options={[
                ['show', t('Hiện')],
                ['hide', t('Ẩn')]
              ]}
              onChange={(v) => set('showImages', v === 'show')}
            />
          </Row>
          <Row label={t('File code (.py, .json, .sql...)')}>
            <Segmented
              value={ui.showCode ? 'show' : 'hide'}
              options={[
                ['show', t('Hiện')],
                ['hide', t('Ẩn')]
              ]}
              onChange={(v) => set('showCode', v === 'show')}
            />
          </Row>
          <p className="hint">{t('Bấm vào danh sách bài rồi dùng ↑/↓ để chọn, Enter để mở, ←/→ để thu/mở thư mục. Ẩn ảnh nếu thư mục ghi chú có nhiều ảnh minh hoạ.')}</p>
        </section>

        <section>
          <h3>{t('Viết bài')}</h3>
          <Row label={t('Loại bài mới')}>
            <Segmented
              value={ui.newNoteKind}
              options={[
                ['md', 'Markdown (.md)'],
                ['html', 'HTML (.html)']
              ]}
              onChange={(v) => set('newNoteKind', v)}
            />
          </Row>
          <Row label={t('Ảnh dán vào bài')}>
            <Segmented
              value={ui.pasteImages}
              options={[
                ['embed', t('Nhúng vào file')],
                ['assets', t('Lưu vào assets/')]
              ]}
              onChange={(v) => set('pasteImages', v)}
            />
          </Row>
          <Row label={t('Kiểm tra chính tả')}>
            <Segmented
              value={ui.spellcheck ? 'on' : 'off'}
              options={[
                ['on', t('Bật')],
                ['off', t('Tắt')]
              ]}
              onChange={(v) => set('spellcheck', v === 'on')}
            />
          </Row>
          <Row label={t('Ghi nhanh (Ctrl+Shift+Space)')}>
            <Segmented
              value={ui.captureShortcut ? 'on' : 'off'}
              options={[
                ['on', t('Bật')],
                ['off', t('Tắt')]
              ]}
              onChange={(v) => set('captureShortcut', v === 'on')}
            />
          </Row>
          <CaptureShortcutWarning on={ui.captureShortcut} />
          <p className="hint">{t('Ctrl+N tạo bài mới; chuột phải vào thư mục hoặc bài để tạo, đổi tên (F2), xoá; kéo bài hoặc thư mục thả vào thư mục khác để chuyển. Ảnh nhúng vào file được thu nhỏ và nén, nên một bài luôn đi kèm đủ ảnh của nó.')}</p>
          <p className="hint">{t('Ghi nhanh (tắt sẵn): khi bật, app giữ Ctrl+Shift+Space cho toàn Windows, kể cả khi đang thu nhỏ. Bấm ở bất cứ đâu để ghi một ý; ý đó được thêm vào "Hộp thư.md" trong thư mục tài liệu đầu tiên, kèm ngày giờ. Phím này khi đó không dùng được trong app khác (VS Code dùng nó để gợi ý tham số).')}</p>
          <p className="hint">{t('Kiểm tra chính tả tiếng Anh (bộ kiểm tra của Windows, offline): từ viết sai có gạch đỏ khi viết bài và ghi chú; chuột phải vào từ đó để xem gợi ý sửa hoặc thêm vào từ điển. Chữ tiếng Việt cũng bị gạch: tắt ở đây nếu bạn viết tiếng Việt nhiều. Chỉ là chính tả, không kiểm tra ngữ pháp.')}</p>
        </section>
        </>
      )}
      {tab === 'data' && (
        <>
          {lib && lib.recovery.length > 0 && <RecoverySection items={lib.recovery} onError={reportError} onInfo={reportInfo} />}
        <section>
          <h3>{t('Sao lưu dữ liệu')}</h3>
          <Row label={t('Tag, trạng thái, highlight và ghi chú của mọi thư mục và file lẻ')}>
            <div className="recovery-actions">
              <button
                className="btn small"
                onClick={async () => {
                  try {
                    const file = await window.api.exportData()
                    if (file) reportInfo(t('Đã sao lưu vào {0}', { 0: file }))
                  } catch (err) {
                    reportError(err)
                  }
                }}
              >{t('Sao lưu ra file…')}</button>
              <button
                className="btn small"
                onClick={async () => {
                  try {
                    const n = await window.api.importData()
                    if (n !== null) reportInfo(t('Đã khôi phục dữ liệu của {0} bài (gộp với dữ liệu hiện có)', { 0: n }))
                  } catch (err) {
                    reportError(err)
                  }
                }}
              >{t('Khôi phục từ file…')}</button>
            </div>
          </Row>
          <p className="hint">{t('Dùng khi chuyển sang máy khác hoặc cài lại Windows. Khôi phục không xoá gì: dữ liệu trong file được gộp vào dữ liệu đang có.')}</p>
        </section>
        <AutoBackupSection onError={reportError} onInfo={reportInfo} />

          {lib && <TagsSection lib={lib} onError={reportError} onInfo={reportInfo} />}
        </>
      )}
      {tab === 'phone' && <PhoneSection />}
      {tab === 'about' && (
        <>
        <section>
          <h3>{t('Cập nhật')}</h3>
          <Row label={t('Phiên bản {0}', { 0: appInfo?.version ?? '' })}>
            <button className="btn" onClick={checkUpdates}>{t('Kiểm tra cập nhật')}</button>
          </Row>
          {updateMsg && <p className="hint">{updateMsg}</p>}
        </section>
        </>
      )}
      </div>
      </div>

      <footer>
        <button className="btn" onClick={() => onChange({ ...DEFAULT_UI, language: ui.language })}>{t('Khôi phục mặc định')}</button>
        <button className="btn primary small" onClick={() => dialogRef.current?.close()}>
          {t('Xong')}
        </button>
      </footer>
    </dialog>
  )
}

/** Backing up by itself into a folder you pick (e.g. in OneDrive), every day or week. */
function AutoBackupSection({ onError, onInfo }: { onError: (err: unknown) => void; onInfo: (text: string) => void }) {
  const [status, setStatus] = useState<AutoBackupStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    window.api.getAutoBackup().then(setStatus).catch(onError)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (!status) return null
  const { settings, state } = status
  const run = async (job: () => Promise<AutoBackupStatus>): Promise<AutoBackupStatus | null> => {
    setBusy(true)
    try {
      const next = await job()
      setStatus(next)
      return next
    } catch (err) {
      onError(err)
      return null
    } finally {
      setBusy(false)
    }
  }
  const pickFolder = async (): Promise<string | null> => {
    const folder = await window.api.chooseBackupFolder()
    if (folder) await run(() => window.api.setAutoBackup({ every: settings.every === 'off' ? 'day' : settings.every, folder }))
    return folder
  }
  return (
    <section>
      <h3>{t('Tự sao lưu')}</h3>
      <Row label={t('Sao lưu tự động')}>
        <Segmented
          value={settings.every}
          options={[
            ['off', t('Tắt')],
            ['day', t('Hằng ngày')],
            ['week', t('Hằng tuần')]
          ]}
          onChange={(every) => {
            // Turning it on without a folder: pick one first.
            if (every !== 'off' && !settings.folder) void pickFolder()
            else void run(() => window.api.setAutoBackup({ ...settings, every }))
          }}
        />
      </Row>
      <Row label={t('Thư mục')}>
        <div className="recovery-actions">
          <span className="backup-folder" title={settings.folder}>{settings.folder || t('Chưa chọn')}</span>
          <button className="btn small" disabled={busy} onClick={() => void pickFolder().catch(onError)}>
            {settings.folder ? t('Đổi…') : t('Chọn thư mục…')}
          </button>
        </div>
      </Row>
      {settings.folder && (
        <Row label={t('Lần gần nhất')}>
          <div className="recovery-actions">
            <span className={state.error ? 'backup-error' : ''}>
              {state.error ?? (state.last ? new Date(state.last).toLocaleString(getLanguage() === 'en' ? 'en-GB' : 'vi-VN') : t('Chưa có'))}
            </span>
            <button
              className="btn small"
              disabled={busy}
              onClick={async () => {
                const next = await run(() => window.api.backupNow())
                if (next && !next.state.error && next.state.lastFile) onInfo(t('Đã sao lưu vào {0}', { 0: next.state.lastFile }))
              }}
            >
              {t('Sao lưu ngay')}
            </button>
            {state.lastFile && (
              <button className="btn small" onClick={() => window.api.revealAutoBackup().catch(onError)}>
                {t('Mở thư mục')}
              </button>
            )}
          </div>
        </Row>
      )}
      <p className="hint">{t('Ghi cùng loại file với "Sao lưu ra file…" (tag, trạng thái, highlight, ghi chú, lịch) vào thư mục bạn chọn, ví dụ một thư mục trong OneDrive. Giữ 10 bản tự động gần nhất; file bạn tự lưu ở đó không bị đụng tới. Chỉ chạy khi app đang mở.')}</p>
    </section>
  )
}

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-label">{label}</div>
      <div>{children}</div>
    </div>
  )
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented plain">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? 'active' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** Rename or delete a tag on every document, and clean up data of deleted files (issue #22). */
function TagsSection({ lib, onError, onInfo }: { lib: LibrarySnapshot; onError: (err: unknown) => void; onInfo: (text: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const existing = new Set(lib.docs.map((d) => d.path))
  const counts = new Map<string, number>()
  for (const [id, m] of Object.entries(lib.meta)) {
    if (!existing.has(id)) continue
    for (const t of m.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  const tags = [...counts].sort((a, b) => a[0].localeCompare(b[0], 'vi'))

  const run = async (job: () => Promise<string>): Promise<void> => {
    setBusy(true)
    try {
      onInfo(await job())
    } catch (err) {
      onError(err)
    } finally {
      setBusy(false)
    }
  }
  const rename = (from: string): void => {
    const to = name.trim()
    setEditing(null)
    if (!to || to === from) return
    void run(async () => t('Đã đổi tag ở {0} bài', { 0: await window.api.renameTag(from, to) }))
  }

  return (
    <section className="tags-section">
      <h3>{t('Tag')}</h3>
      {tags.length === 0 && <p className="hint">{t('Chưa có tag nào. Thêm tag ở đầu mỗi bài.')}</p>}
      <div className="tag-list">
        {tags.map(([tag, n]) => (
          <div key={tag} className="tag-row">
            {editing === tag ? (
              <input
                autoFocus
                value={name}
                aria-label={t('Tên mới cho tag {0}', { 0: tag })}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => rename(tag)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') rename(tag)
                  if (e.key === 'Escape') {
                    // Cancel the rename, not the whole dialog.
                    e.preventDefault()
                    e.stopPropagation()
                    setEditing(null)
                  }
                }}
              />
            ) : (
              <span className="tag-name">#{tag}</span>
            )}
            <span className="tag-count">{n}{' '}{t('bài')}</span>
            <button
              className="btn small"
              disabled={busy}
              onClick={() => {
                setName(tag)
                setEditing(tag)
              }}
            >{t('Đổi tên')}</button>
            <button
              className="btn small danger"
              disabled={busy}
              onClick={async () => {
                const yes = await confirmDialog({ message: t('Bỏ tag "{0}" khỏi {1} bài? Bài không bị xoá.', { 0: tag, 1: n }), ok: t('Bỏ tag'), cancel: t('Huỷ'), danger: true })
                if (yes) void run(async () => t('Đã bỏ tag ở {0} bài', { 0: await window.api.deleteTag(tag) }))
              }}
            >{t('Xoá')}</button>
          </div>
        ))}
      </div>
      <Row label={<span>{t('Dữ liệu của file đã xoá')}{lib.scanning ? t(' (đang quét…)') : t(': {0} mục', { 0: lib.orphans })}</span>}>
        <button
          className="btn small"
          disabled={busy || lib.scanning || !lib.orphans}
          onClick={async () => {
            const yes = await confirmDialog({
              message: t('Xoá tag, trạng thái và ghi chú của {0} mục thuộc file không còn trong thư mục? Không hoàn tác được.', { 0: lib.orphans }),
              ok: t('Dọn dẹp'),
              cancel: t('Huỷ'),
              danger: true
            })
            if (yes) void run(async () => t('Đã dọn {0} mục', { 0: await window.api.cleanOrphans() }))
          }}
        >{t('Dọn dẹp')}</button>
      </Row>
      <p className="hint">{t('File đổi tên hoặc chuyển chỗ (cùng nội dung) được app tự nhận ra; chỉ dữ liệu của file đã mất hẳn mới bị dọn.')}</p>
    </section>
  )
}

/** Backups of broken meta.json / notes.json data files that can be merged back (issue #25). */
function RecoverySection({ items, onError, onInfo }: { items: RecoveryItem[]; onError: (err: unknown) => void; onInfo: (text: string) => void }) {
  const [busy, setBusy] = useState(false)
  const act = async (job: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try {
      await job()
    } catch (err) {
      onError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="recovery">
      <h3>{t('Khôi phục dữ liệu')}</h3>
      <p className="hint">{t('Đây là bản sao lưu của dữ liệu bị hỏng (thường do xung đột khi đồng bộ). "Gộp lại" đưa tag, trạng thái và ghi chú trong đó trở lại mà không mất dữ liệu hiện tại. Nếu app không đọc được bản đó, mở thư mục, sửa file bằng tay rồi bấm lại.')}</p>
      {items.map((it) => (
        <div key={it.root + it.file} className="setting-row">
          <div className="setting-label">
            <b>{it.store === 'meta' ? t('Tag và trạng thái') : t('Highlight và ghi chú')}</b> · {it.rootName}
            <br />
            <span className="path">{it.file}</span>
          </div>
          <div className="recovery-actions">
            <button
              className="btn small primary"
              disabled={busy}
              onClick={() => void act(async () => onInfo(t('Đã gộp lại dữ liệu của {0} bài', { 0: await window.api.restoreBackup(it.root, it.file) })))}
            >{t('Gộp lại')}</button>
            <button className="btn small" disabled={busy} onClick={() => void act(() => window.api.revealBackup(it.root, it.file))}>{t('Mở thư mục')}</button>
            <button
              className="btn small danger"
              disabled={busy}
              onClick={async () => {
                const yes = await confirmDialog({ message: t('Bỏ bản sao lưu này vào Thùng rác?'), ok: t('Bỏ vào Thùng rác'), cancel: t('Huỷ'), danger: true })
                if (yes) void act(() => window.api.discardBackup(it.root, it.file))
              }}
            >{t('Bỏ')}</button>
          </div>
        </div>
      ))}
    </section>
  )
}

/**
 * Quick capture is on but another program holds Ctrl+Shift+Space: say so (the setting alone would
 * still read "Bật"). Asked again a moment after the setting changes (it is saved after a pause).
 */
function CaptureShortcutWarning({ on }: { on: boolean }) {
  const [taken, setTaken] = useState(false)
  useEffect(() => {
    if (!on) {
      setTaken(false)
      return
    }
    let alive = true
    const ask = (): void => {
      window.api
        .quickCaptureStatus()
        .then((s) => alive && setTaken(s.on && !s.registered))
        .catch(() => {})
    }
    const id = setTimeout(ask, 500)
    return () => {
      alive = false
      clearTimeout(id)
    }
  }, [on])
  if (!taken) return null
  return (
    <p className="name-error" role="alert">
      {t('Ctrl+Shift+Space đang được một chương trình khác dùng (ví dụ VS Code hoặc bộ gõ), nên ghi nhanh chưa chạy. Tắt phím đó ở chương trình kia rồi tắt / bật lại ở đây.')}
    </p>
  )
}

/**
 * "Mở trên điện thoại": the app serves itself to a browser on the same Wi-Fi (or Tailscale).
 * The link carries a secret; the QR code is the easy way to get it onto the phone.
 */
function PhoneSection() {
  const [status, setStatus] = useState<WebStatus | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  useEffect(() => {
    window.api.webStatus().then(setStatus).catch((err) => setError(errorMessage(err)))
  }, [])
  const url = status?.urls[0] ?? ''
  useEffect(() => {
    if (!url) return setQr(null)
    QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(null))
  }, [url])
  const run = async (fn: () => Promise<WebStatus>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setStatus(await fn())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="phone-access">
      <h3>{t('Mở trên điện thoại')}</h3>
      <p className="hint">
        {t('Đọc tài liệu, highlight, ôn thẻ và ghi nhanh từ trình duyệt trên điện thoại (Safari, Chrome), ngay trên dữ liệu của máy này: không cần đồng bộ, không gửi lên mạng. Máy tính phải đang bật và mở Study Docs; điện thoại dùng chung Wi-Fi (hoặc cài Tailscale trên cả hai máy để dùng ở ngoài). Lần đầu bật, Windows có thể hỏi có cho Study Docs dùng mạng không: chọn Cho phép.')}
      </p>
      <p className="hint phone-warn" role="note">
        {t('⚠ Kết nối không được mã hoá: người dùng chung mạng có thể đọc được liên kết bí mật và nội dung tài liệu. Chỉ bật trên mạng tin cậy (Wi-Fi nhà), không bật ở Wi-Fi ký túc xá hay quán cà phê. Ở ngoài, hãy dùng Tailscale (kết nối được mã hoá). Nếu nghi liên kết bị lộ, bấm "Đổi mã".')}
      </p>
      <Row label={t('Cho điện thoại mở app này')}>
        <Segmented
          value={status?.on ? 'on' : 'off'}
          options={[
            ['on', t('Bật')],
            ['off', t('Tắt')]
          ]}
          onChange={(v) => !busy && void run(() => window.api.setWebAccess(v === 'on'))}
        />
      </Row>
      {status?.error && (
        <p className="name-error" role="alert">
          {status.error}
        </p>
      )}
      {error && (
        <p className="name-error" role="alert">
          {error}
        </p>
      )}
      {status?.on && status.running && (
        <>
          {status.urls.length === 0 ? (
            <p className="hint">{t('Máy này chưa kết nối mạng nào (Wi-Fi, dây mạng).')}</p>
          ) : (
            <div className="phone-qr">
              {qr && <img src={qr} alt={t('Mã QR để mở trên điện thoại')} width={220} height={220} />}
              <div>
                <p>{t('Quét mã này bằng camera của điện thoại, rồi mở liên kết. Trên iPhone: nút Chia sẻ → "Thêm vào Màn hình chính" để có biểu tượng như một app.')}</p>
                {status.urls.map((u) => (
                  <div key={u} className="phone-url">
                    <code title={u}>{u.replace(/\/s\/[^/]+\/$/, '/s/••••/')}</code>
                    <button
                      className="btn small"
                      onClick={() => {
                        void navigator.clipboard.writeText(u)
                        setCopied(u)
                      }}
                    >
                      {copied === u ? t('Đã chép') : t('Chép liên kết')}
                    </button>
                  </div>
                ))}
                {status.urls.length > 1 && <p className="hint">{t('Mỗi dòng là một mạng của máy này; địa chỉ 100.x.x.x là Tailscale.')}</p>}
              </div>
            </div>
          )}
          <Row label={t('Ai có liên kết này đều mở được thư viện của bạn')}>
            <button className="btn small" disabled={busy} onClick={() => void run(() => window.api.newWebSecret())}>
              {t('Đổi mã (liên kết cũ hết dùng được)')}
            </button>
          </Row>
          <p className="hint">{t('Đừng gửi liên kết này cho người khác, và tắt mục này khi dùng Wi-Fi công cộng. Trên điện thoại không chọn thư mục, sao lưu, xuất PDF hay đổi cài đặt của máy tính được.')}</p>
        </>
      )}
    </section>
  )
}
