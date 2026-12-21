// Types shared by the main process, the preload bridge and the React UI.

import type { Place } from './reading'
import type { Exam } from './exam'
import type { CalDocRef, CalEventData, CalEventDetail, CalOccurrence, CalSubscription, EditScope } from './calendar'
import type { MdScan } from './md-scan'
import type { Grade, ReviewState } from './srs'
import type { StudyStats } from './study-stats'

export interface WebStatus {
  on: boolean
  running: boolean
  urls: string[]
  error: string | null
}

/** What a Markdown note says (links, tasks, cards), and how its cards were reviewed. */
export type ScannedNote = MdScan & { clozeReviews?: Record<string, ReviewState> }

/**
 * md and html can be read, edited, annotated and exported; pdf is shown with the built-in
 * PDF viewer; epub books are read (and annotated) with epub.js.
 */
/** mobi = Kindle books (.mobi, .azw3, .azw), read like EPUB. */
export type DocKind = 'md' | 'html' | 'pdf' | 'epub' | 'mobi' | 'docx' | 'txt' | 'image' | 'sheet' | 'slides' | 'notebook' | 'code'

/** How far along you are with a document. */
export type StudyStatus = 'new' | 'learning' | 'review' | 'done'

/** One folder in the workspace (a workspace can hold folders on different drives). */
export interface RootInfo {
  /** Short stable id; the first part of every document id in this folder. */
  key: string
  /** Absolute path on disk. */
  path: string
  /** Display name: the folder name, with its location added when two names clash. */
  name: string
  /** False when the folder can't be opened (deleted, renamed, USB unplugged...). */
  available: boolean
  /** True for the folder of files opened on their own ("File lẻ"), not a workspace folder. */
  loose: boolean
  /** Sub-folders without any document below them ("a/b"), so the tree can show them. */
  emptyFolders?: string[]
}

/** One file found in the workspace. */
export interface DocEntry {
  /** Workspace-wide id: "<root key>/<path inside that folder>", forward slashes. */
  path: string
  /** Key of the folder (RootInfo.key) this document belongs to. */
  root: string
  /** Path inside that folder. */
  rel: string
  name: string
  kind: DocKind
  title: string
  size: number
  mtime: number
  /** SHA-1 of the file content; used to keep tags when a file is renamed. Missing for very large files. */
  hash?: string
}

/** Your own notes about a document (tags, status), stored in the app's data folder. */
export interface DocMeta {
  tags: string[]
  status: StudyStatus
  /** Last known content hash and file name, so tags survive a rename or move. */
  hash?: string
  name?: string
  /** When it was pinned to the top of the list (ms); absent or 0: not pinned. */
  pinned?: number
}

/** One search result. Searching runs in a background worker in the main process. */
export interface SearchResult {
  /** Document id. */
  path: string
  /** Text around the first match; empty when only the title/name matched. */
  snippet: { before: string; match: string; after: string } | null
}

/** Background indexing of book text for search (shown in the sidebar footer). */
export interface SearchStatus {
  /** Documents whose text is indexed / all documents with text. */
  done: number
  total: number
}

export interface LibrarySnapshot {
  /** True while folders are still being scanned (the list may be incomplete). */
  scanning: boolean
  /** Folders in the workspace, in the order you added them. */
  roots: RootInfo[]
  docs: DocEntry[]
  /** Keyed by document id. Stored in %APPDATA%\Study Docs\data\<folder key>\meta.json. */
  meta: Record<string, DocMeta>
  /** Document id -> when you last opened it. Kept in the app's own data folder, not the library. */
  recent: Record<string, number>
  /** Document id -> its highlights/notes (documents without any are left out). */
  notes: Record<string, Annotation[]>
  /** Document id -> its note about the whole document (issue #21). */
  docNotes: Record<string, string>
  /** Files opened on their own ("File lẻ"); id is null while the file can't be found. */
  looseFiles: { path: string; id: string | null }[]
  /** Problems the user should know about (corrupt meta file, folder missing...). */
  warnings: string[]
  /** Backups of broken meta.json / notes.json data files that can be merged back (issue #25). */
  recovery: RecoveryItem[]
  /** Tags/notes saved for files that no longer exist (0 while scanning). */
  orphans: number
  /** The workspace open now: a workspace file (.studyws), or (file null) the one kept in the app. */
  workspace: WorkspaceInfo
}

export interface WorkspaceInfo {
  /** '' = not named: the app shows the folder name or "Workspace". */
  name: string
  file: string | null
  /** Workspace files opened lately (not the open one), newest first. */
  recent: { path: string; name: string }[]
}

/** A question from the main process, shown in the app's own dialog. */
export interface AskRequest {
  message: string
  detail?: string
  buttons: string[]
  cancelId: number
  dangerId?: number
}

/** A backup of a broken data file, offered in the recovery dialog. */
export interface RecoveryItem {
  root: string
  rootName: string
  store: 'meta' | 'notes'
  /** Backup file name, e.g. "meta.corrupt-2026-01-01T10-00-00-000Z.json". */
  file: string
}

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'

/** Where a highlight is: the selected text with a little context, so it can be found again after edits. */
export interface TextQuote {
  quote: string
  /** Up to 32 characters before the quote. */
  prefix: string
  /** Up to 32 characters after the quote. */
  suffix: string
}

/** A highlight, optionally with a note. Stored in the app's data folder, never in the document. */
export interface Annotation extends TextQuote {
  id: string
  color: HighlightColor
  /** Plain text; empty for a highlight without a note. */
  note: string
  /** EPUB only: exact position in the book (an EPUB CFI range). */
  cfi?: string
  /** PDF only: the page (1-based) the quote is on. */
  page?: number
  created: number
  updated: number
  /** Spaced review of a highlight with a note (see shared/srs.ts); absent until first reviewed. */
  review?: ReviewState
}

/** An earlier version of a note, kept before a save replaced it. */
export interface NoteVersion {
  /** When it was kept (ms). */
  id: number
  /** Bytes (UTF-8). */
  size: number
}

export interface AutoBackupStatus {
  settings: { every: 'off' | 'day' | 'week'; folder: string }
  state: { last: number | null; lastFile: string | null; error: string | null }
}

/** Appearance settings, stored in %APPDATA%\Study Docs\settings.json. */
export interface UiSettings {
  theme: 'system' | 'light' | 'dark'
  /** Accent colour as #rrggbb. */
  accent: string
  /** Markdown reading text size in px. */
  readingSize: number
  readingFont: 'sans' | 'serif'
  readingWidth: 'narrow' | 'normal' | 'wide'
  /** Sidebar order inside each folder (issue #23). */
  sidebarSort: 'name' | 'modified'
  /** Books (EPUB, Kindle): always one page, or two side by side when the window is wide. */
  epubSpread: 'single' | 'auto'
  /** List image files (.png, .jpg...) in the sidebar. Off for folders full of pictures used by notes. */
  showImages: boolean
  /** Interface language (see shared/i18n.ts). */
  language: 'vi' | 'en'
  /** Type of a new note (the last one chosen). */
  newNoteKind: 'md' | 'html'
  /** Pasted images: embedded in the file (base64) or saved in an assets/ folder next to it. */
  pasteImages: 'embed' | 'assets'
  /** Red line under misspelled words while writing (English and Vietnamese). */
  spellcheck: boolean
  /** List code and data files (.py, .json, .sql...) in the sidebar. Off for folders with projects in them. */
  showCode: boolean
  /** Ctrl+Shift+Space anywhere in Windows opens a small box to note a thought (into "Hộp thư.md"). */
  captureShortcut: boolean
}

export const DEFAULT_UI: UiSettings = {
  theme: 'system',
  accent: '#b4531f',
  readingSize: 16,
  readingFont: 'sans',
  readingWidth: 'normal',
  sidebarSort: 'name',
  epubSpread: 'auto',
  showImages: true,
  language: 'vi',
  newNoteKind: 'md',
  pasteImages: 'embed',
  spellcheck: true,
  showCode: false,
  // Off until turned on: the shortcut is taken for all of Windows (other apps use it too).
  captureShortcut: false
}

/** One edited block of an HTML document: which element (by position) and its new inner HTML. */
/** A place kept in a book (EPUB/Kindle): where it is in the text, not a page number. */
export interface Bookmark {
  id: string
  /** Position in the book (epub.js CFI): stays right whatever the window or text size. */
  cfi: string
  /** The first words there, to recognise it. */
  quote: string
  /** The chapter it is in. */
  chapter: string
  /** How far into the book (0-100), when known. */
  percent: number | null
  created: number
}

/** A translation of selected text. */
export interface TranslateResult {
  text: string
  /** Language found in the selected text ("en", "vi", ...). */
  from: string
  /** Language it was translated into. */
  to: 'vi' | 'en'
  /** The selection was longer than what is translated at once; only its start was. */
  cut: boolean
}

/** IPA of selected English words (offline, US English). */
export interface Pronunciation {
  /** e.g. "ˈrid / ˈrɛd"; null when none of the words is in the dictionary. */
  ipa: string | null
  /** Words not found (shown as written). */
  unknown: string[]
  /** The selection had more words than are looked up. */
  cut: boolean
}

/** A cell of a spreadsheet as shown: its text, and what it holds. */
export interface SheetCell {
  text: string
  kind: 'text' | 'number' | 'date' | 'bool' | 'formula' | 'error' | 'empty'
}

/** One sheet of a workbook (a CSV file has one). Rows may be shorter than `cols`. */
export interface SheetTab {
  name: string
  rows: SheetCell[][]
  cols: number
  /** Only the first rows/columns are loaded. */
  truncated: boolean
  /** Why this sheet can only be read, if so. */
  readOnly?: string
  /** Cells that are column names of an Excel table ("row:col"): read-only, Excel keeps those names in the table too. */
  tableHeaders?: string[]
}

/** A CSV or XLSX file loaded for the grid. */
export interface SheetData {
  format: 'csv' | 'xlsx'
  sheets: SheetTab[]
  /** Modified time of the file when it was read (saving checks it). */
  mtime: number
  /** CSV: the delimiter found in the file. */
  delimiter?: string
}

/** What the grid sends to save: CSV rows (with the file row each came from), or XLSX cell edits. */
export type SheetSave =
  | { format: 'csv'; rows: { orig?: number; cells: string[] }[] }
  | { format: 'xlsx'; edits: { sheet: number; row: number; col: number; text: string }[] }

export interface HtmlBlockEdit {
  /** Element child indexes from <html> down to the block, e.g. [1, 0, 3] = body > 1st child > 4th child. */
  path: number[]
  /** Lower-case tag name, checked before writing so a wrong match is never saved. */
  tag: string
  /** New inner HTML of a text block; left out when only blocks are added after it or reordered in it. */
  html?: string
  /** New paragraphs or list items typed after this element (Enter), in order. */
  after?: { tag: NewBlockTag; html: string }[]
  /** New blocks typed before this element (when nothing of the file comes before them). */
  before?: { tag: NewBlockTag; html: string }[]
  /** Another kind of block (p, h1–h6, blockquote): only its tag names change in the file. */
  retag?: string
  /** Deleted while editing (a table row or column). */
  remove?: boolean
  /** Its children in a new order (dragged): their indexes in the file, and blocks typed while editing. */
  order?: ({ i: number } | { tag: NewBlockTag; html: string })[]
}

export type NewBlockTag = 'p' | 'li' | 'h2' | 'h3' | 'h4' | 'ul' | 'ol' | 'table' | 'tr' | 'td' | 'th' | 'blockquote' | 'hr'

/** Auto-update progress (see src/main/updater.ts). */
export interface UpdateStatus {
  state: 'idle' | 'downloading' | 'ready'
  version?: string
  percent?: number
}

/** Result of pressing "Kiểm tra cập nhật". */
export interface UpdateCheck {
  /** latest = nothing newer; downloading = a newer version is being downloaded; ready = downloaded, restart to install. */
  result: 'latest' | 'downloading' | 'ready'
  version: string
}

export interface AppInfo {
  version: string
  update: UpdateStatus
}

/** The API the preload script exposes as `window.api`. */
export interface DocsApi {
  getLibrary(): Promise<LibrarySnapshot>
  /** Opens a folder picker (several folders allowed) and adds them to the workspace. */
  addFolders(): Promise<{ snapshot: LibrarySnapshot; refused: string[] }>
  /** Removes a folder from the workspace. Nothing on disk is deleted. */
  removeFolder(key: string): Promise<LibrarySnapshot>
  readDoc(path: string): Promise<string>
  updateMeta(path: string, patch: Partial<Pick<DocMeta, 'tags' | 'status' | 'pinned'>>): Promise<Record<string, DocMeta>>
  markOpened(path: string): Promise<Record<string, number>>
  /** Opens any file inside the library with its default Windows app. */
  openPath(path: string): Promise<void>
  revealInFolder(path: string): Promise<void>
  /** Called whenever files in the library change on disk. Returns an unsubscribe function. */
  onLibraryChanged(cb: (snapshot: LibrarySnapshot) => void): () => void
  /** Called when a link inside an HTML document points to another library document. */
  onNavigate(cb: (path: string, hash: string) => void): () => void
  /** Mouse back/forward buttons. */
  onHistory(cb: (direction: 'back' | 'forward') => void): () => void
  /** Ctrl+W (close the tab), Ctrl+Tab / Ctrl+Shift+Tab (next / previous tab), from anywhere in the window. */
  onTabKey(cb: (key: 'close' | 'next' | 'prev' | 'sidebar') => void): () => void
  /**
   * Asks where to save, then prints the document (md or html) to PDF, optionally with its
   * highlights and notes. Resolves with the file path, or null if cancelled.
   */
  exportPdf(path: string, withNotes: boolean): Promise<string | null>
  /** Adds or updates a highlight/note. Resolves with all annotations of that document. */
  saveAnnotation(path: string, annotation: Annotation): Promise<Annotation[]>
  deleteAnnotation(path: string, id: string): Promise<Annotation[]>
  /** Records a review of a highlight's card; resolves with the document's highlights. */
  reviewAnnotation(path: string, id: string, grade: Grade): Promise<Annotation[]>
  /** Time studied per document per day, review answers per day. */
  studyStats(): Promise<StudyStats>
  /** Quick capture window: adds the text to the inbox; resolves with the file's name. */
  captureSave(text: string): Promise<string>
  captureHide(): void
  /** Whether quick capture is on, and whether its shortcut could be had (another app may hold it). */
  quickCaptureStatus(): Promise<{ on: boolean; registered: boolean }>
  /** Where each document was last read, on any device ("Đọc tiếp"). */
  readingPlaces(): Promise<Record<string, Place>>
  setReadingPlace(path: string, place: Place): Promise<boolean>
  exams(): Promise<Exam[]>
  saveExam(exam: Exam): Promise<Exam[]>
  deleteExam(id: string): Promise<Exam[]>
  /** "Open on a phone": whether it is on and running, and the links (with the secret) to open. */
  webStatus(): Promise<WebStatus>
  setWebAccess(on: boolean): Promise<WebStatus>
  /** A new secret: links given out before stop working. */
  newWebSecret(): Promise<WebStatus>
  /** The quick capture window was shown again; returns a function that stops listening. */
  onCaptureShow(cb: () => void): () => void
  /** Adds time studied on a document (today). */
  addStudyTime(path: string, seconds: number): Promise<StudyStats>
  /** Bookmarks of a book, in reading order. */
  bookmarks(path: string): Promise<Bookmark[]>
  /** Adds a bookmark; resolves with the book's bookmarks. */
  addBookmark(path: string, bookmark: Bookmark): Promise<Bookmark[]>
  /** Removes a bookmark; resolves with the book's bookmarks. */
  removeBookmark(path: string, id: string): Promise<Bookmark[]>
  /** Sets the note about the whole document (empty text removes it). Resolves with the saved text. */
  saveDocNote(path: string, text: string): Promise<string>
  /** Renames a tag on every document in the workspace. Resolves with how many documents changed. */
  renameTag(from: string, to: string): Promise<number>
  /** Removes a tag from every document in the workspace. */
  deleteTag(tag: string): Promise<number>
  /** Removes tags/notes of files that no longer exist. Resolves with how many entries were removed. */
  cleanOrphans(): Promise<number>
  /** Merges a backup of a broken data file into the current data. Resolves with how many documents it had. */
  restoreBackup(root: string, file: string): Promise<number>
  /** Moves a backup to the Recycle Bin. */
  discardBackup(root: string, file: string): Promise<void>
  /** Shows a backup file in Explorer (to fix it by hand). */
  revealBackup(root: string, file: string): Promise<void>
  /** The main process asks a question; the app shows it in its own dialog and answers with answerAsk. */
  onAsk(cb: (id: number, request: AskRequest) => void): () => void
  answerAsk(id: number, index: number): Promise<void>
  /** Tells the main process whether an edit is unsaved (closing the window then asks first). */
  setUnsaved(dirty: boolean): void
  /** Shows a file picker and opens the chosen documents ("File lẻ" if outside the workspace). Resolves with their ids. */
  openFiles(): Promise<string[]>
  /** Opens documents by path (drag and drop). Resolves with their ids. */
  addFiles(paths: string[]): Promise<string[]>
  /** Removes a file from "File lẻ" (the file and its notes stay). */
  removeLooseFile(path: string): Promise<void>
  /** Opens a workspace file (none given: asks which). False when nothing was opened. */
  openWorkspace(file?: string): Promise<boolean>
  /** Saves the open workspace as a file (path given: no dialog). */
  saveWorkspaceAs(file?: string): Promise<boolean>
  newWorkspace(): Promise<boolean>
  /** Back to the workspace kept in the app. */
  closeWorkspaceFile(): Promise<boolean>
  renameWorkspace(name: string): Promise<void>
  forgetWorkspace(file: string): Promise<void>
  /** Path of a file dropped on the window. */
  pathForFile(file: File): string
  /** Saves all tags and notes to a file of your choice. Resolves with its path, or null if cancelled. */
  exportData(): Promise<string | null>
  /** Asks where to save a text file the renderer made (exported notes). Null when cancelled. */
  saveTextFile(file: { title: string; name: string; ext: 'md' | 'csv'; content: string }): Promise<string | null>
  /** Wiki links and task lines of every Markdown note, by document id (see shared/md-scan.ts). */
  scanNotes(): Promise<Record<string, ScannedNote>>
  /** Records a review of a {{c1::…}} card of a note; resolves with the note's card reviews. */
  reviewCloze(path: string, key: string, grade: Grade): Promise<Record<string, ReviewState>>
  /** Ticks or clears a task line; refused when the line changed. Resolves with the file's new mtime. */
  setTodo(id: string, line: number, text: string, done: boolean): Promise<number>
  /** Merges a backup file into the current data. Resolves with how many documents it had, or null if cancelled. */
  importData(): Promise<number | null>
  /** Backing up by itself: its settings and how the last one went. */
  getAutoBackup(): Promise<AutoBackupStatus>
  setAutoBackup(settings: { every: 'off' | 'day' | 'week'; folder: string }): Promise<AutoBackupStatus>
  /** Picks the folder for automatic backups; null if cancelled. */
  chooseBackupFolder(): Promise<string | null>
  /** Backs up into that folder right away. */
  backupNow(): Promise<AutoBackupStatus>
  /** Shows the last automatic backup in Explorer. */
  revealAutoBackup(): Promise<void>
  /** Earlier versions of a note (.md / .html), newest first. */
  noteVersions(path: string): Promise<NoteVersion[]>
  readNoteVersion(path: string, id: number): Promise<string>
  /** Puts an earlier version back (the current text is kept as a version first). Resolves with the new mtime. */
  restoreNoteVersion(path: string, id: number, expectedMtime: number): Promise<number>
  /** Raw bytes of a document (used for EPUB books). */
  readBinary(path: string): Promise<Uint8Array>
  /** Full-text search over all documents (accent-insensitive). */
  search(query: string): Promise<SearchResult[]>
  onSearchStatus(cb: (status: SearchStatus) => void): () => void
  getAppInfo(): Promise<AppInfo>
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void
  /** Restarts the app into the downloaded update. */
  installUpdate(): Promise<void>
  checkForUpdates(): Promise<UpdateCheck>

  getUiSettings(): Promise<UiSettings>
  setUiSettings(ui: UiSettings): Promise<UiSettings>

  /**
   * Overwrites a document. `expectedMtime` is the modified time the editor started from;
   * if the file changed on disk since then, nothing is written and the promise rejects.
   * Resolves with the new modified time.
   */
  writeDoc(path: string, content: string, expectedMtime: number): Promise<number>
  /** Applies inline text edits to an HTML document without touching the rest of the file. */
  saveHtmlEdits(path: string, edits: HtmlBlockEdit[], expectedMtime: number): Promise<number>
  /** Translates selected text with Google Translate (only that text is sent). */
  translate(text: string, to: 'vi' | 'en'): Promise<TranslateResult>
  /** IPA of the selected English words, offline. */
  pronounce(text: string): Promise<Pronunciation>
  /** A CSV or XLSX file as a grid. */
  loadSheet(path: string): Promise<SheetData>
  /** Saves grid edits; resolves with the new modified time. */
  saveSheet(path: string, payload: SheetSave, expectedMtime: number): Promise<number>

  // ---------- files (only inside workspace folders) ----------
  /** Creates a note (.md or .html) in a folder (its id in the sidebar tree). Resolves with the note's id. */
  /** A new note; `template` names one of templates() (its kind wins). */
  newNote(folderId: string, name: string, kind: 'md' | 'html', template?: string): Promise<string>
  /** Note templates (.md / .html files in the app's templates folder). */
  templates(): Promise<{ name: string; kind: 'md' | 'html' }[]>
  /** Opens the templates folder in Explorer. */
  revealTemplates(): Promise<void>
  /** Creates a folder, with a first note in it when noteName isn't empty. Resolves with the note's id, or null. */
  newFolder(folderId: string, folderName: string, noteName: string, kind: 'md' | 'html'): Promise<string | null>
  /** Renames a document or folder; tags, notes and calendar links follow. Resolves with the new id. */
  renameItem(id: string, isFolder: boolean, name: string): Promise<string>
  /** Moves a document or folder into another folder of the same workspace folder. Resolves with the new id. */
  moveItem(id: string, isFolder: boolean, targetFolderId: string): Promise<string>
  /** Moves a document or folder to the Recycle Bin. */
  trashItem(id: string, isFolder: boolean): Promise<void>
  /** The text read by OCR from a scanned PDF, or null. */
  ocrLoad(docId: string): Promise<OcrData | null>
  /** Keeps the text read by OCR (the PDF is not changed); search picks it up. */
  ocrSave(docId: string, data: OcrData): Promise<void>
  /** Saves a pasted image in an assets/ folder next to a note. Resolves with the path to write in it ("assets/…"). */
  saveAsset(docId: string, bytes: Uint8Array, ext: string): Promise<string>

  // ---------- calendar (see shared/calendar.ts) ----------
  /** Occurrences that overlap [from, to), local dates "YYYY-MM-DD". */
  calendarRange(from: string, to: string): Promise<CalOccurrence[]>
  calendarDetail(uid: string, rid: string): Promise<CalEventDetail>
  /** Resolves with the new event's UID. */
  calendarCreate(data: CalEventData): Promise<string>
  /** Changes one class, it and the following ones, or all (see CalendarStore.update). Resolves with its UID now. */
  calendarUpdate(uid: string, rid: string, scope: EditScope, shownStart: string, data: CalEventData): Promise<string>
  calendarDelete(uid: string, rid: string, scope: EditScope): Promise<void>
  /** The first starts of an event as the dialog has it. */
  calendarPreview(data: CalEventData): Promise<string[]>
  /** Links a document to the course (rid null) or to one class. */
  calendarLink(uid: string, rid: string | null, docId: string): Promise<void>
  /** Links a folder of the workspace (its id in the sidebar tree): every document in it, also ones added later. */
  calendarLinkFolder(uid: string, rid: string | null, folderId: string): Promise<void>
  /** Picks files anywhere on the PC, opens them (outside the workspace: "File lẻ") and links them. Resolves with how many. */
  calendarLinkFiles(uid: string, rid: string | null): Promise<number>
  /** Removes a linked document or folder (by its stored path). */
  calendarUnlink(uid: string, rid: string | null, filePath: string): Promise<void>
  /** The classes and courses a document is linked to. */
  calendarForDoc(docId: string): Promise<CalDocRef[]>
  /** Creates (or finds) the notes file of a class and links it. Resolves with its id, or null if cancelled. */
  calendarClassNotes(uid: string, rid: string): Promise<string | null>
  /** Picks the folder for a course's class notes. */
  calendarChooseNotesFolder(uid: string): Promise<string | null>
  /** Saves the calendar as an .ics file. Resolves with its path, or null if cancelled. */
  calendarExport(): Promise<string | null>
  /** Adds the events of an .ics file. Resolves with how many it had, or null if cancelled. */
  calendarImport(): Promise<number | null>
  /** Calendars followed by link (read-only, downloaded again every 30 minutes). */
  calendarSubscriptions(): Promise<CalSubscription[]>
  calendarAddSubscription(name: string, url: string, color: string): Promise<CalSubscription[]>
  calendarRemoveSubscription(id: string): Promise<CalSubscription[]>
  calendarRefreshSubscriptions(): Promise<CalSubscription[]>
  /** Subscribed calendars were downloaded again: occurrences may have changed. */
  onCalendarChanged(cb: () => void): () => void
  /** A reminder was clicked: show that class. */
  onCalendarFocus(cb: (target: { date: string; uid: string; rid: string }) => void): () => void
}

export const DEFAULT_META: DocMeta = { tags: [], status: 'new' }

/** A word found by OCR, its box in PDF units (page at 100%, origin top-left). */
export interface OcrWord {
  t: string
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface OcrPage {
  /** 1-based page number. */
  n: number
  words: OcrWord[]
}

/** The text read from a scanned PDF (kept in the app's data, see 'ocr:*' in src/main/index.ts). */
export interface OcrData {
  version: 1
  /** When it was read (ms). */
  at: number
  pages: OcrPage[]
}
