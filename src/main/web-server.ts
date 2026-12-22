// "Mở trên điện thoại": the app also serves itself to a browser on the same network (or over
// Tailscale), so a phone can read, highlight and review what is on this PC. Nothing is copied
// anywhere: the phone calls the same functions as the app window, over HTTP.
//
//   http://<this PC>:<port>/s/<secret>/            the app (the built renderer)
//                          /s/<secret>/api/invoke  a call to window.api (JSON; binary as base64)
//                          /s/<secret>/api/events  events from the app (server-sent events)
//                          /d/<doc key>/<id>       a document, like doc://library/<id> (read only)
//
// Everything is under the secret (32 random bytes): without the link (the QR code in Settings)
// nothing is served. Documents have a key of their own, made from the secret one way: a script
// in an .html document can read its own address, and must not find the secret there.
// Off until turned on. Calls that would open a window or act on the PC
// itself (choosing files, Explorer, backups, updates, settings) are refused.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { t } from '../shared/i18n'

export type Handler = (event: unknown, ...args: unknown[]) => unknown

export interface WebServerOptions {
  handlers: Map<string, Handler>
  /** Serves doc://library/<id> (the same function as the app's protocol). */
  serveDoc: (request: Request) => Promise<Response>
  /** The built UI (out/renderer). */
  rendererDir: string
}

/**
 * The calls the phone may make. Anything not listed (a call added later included) is refused,
 * so a new call reaches the phone only once it is added here on purpose.
 */
export const ALLOWED = new Set([
  'app:info',
  'bookmarks:add',
  'bookmarks:list',
  'bookmarks:remove',
  'calendar:create',
  'calendar:delete',
  'calendar:detail',
  'calendar:forDoc',
  'calendar:link',
  'calendar:linkFolder',
  'calendar:preview',
  'calendar:range',
  'calendar:refreshSubscriptions',
  'calendar:subscriptions',
  'calendar:unlink',
  'calendar:update',
  'capture:save',
  'cloze:review',
  'doc:opened',
  'doc:read',
  'doc:readBinary',
  'doc:saveAsset',
  'doc:saveHtmlEdits',
  'doc:write',
  'exams:delete',
  'exams:list',
  'exams:save',
  'fs:move',
  'fs:newFolder',
  'fs:newNote',
  'fs:rename',
  'fs:trash',
  'history:list',
  'history:read',
  'history:restore',
  'library:get',
  'meta:update',
  'notes:delete',
  'notes:docNote',
  'notes:review',
  'notes:save',
  'notes:scan',
  'ocr:load',
  'ocr:save',
  'pronounce',
  'reading:list',
  'reading:set',
  'search',
  'settings:get',
  'sheet:load',
  'sheet:save',
  'study:addTime',
  'study:get',
  'tags:delete',
  'tags:rename',
  'templates:list',
  'todos:set',
  'translate'
])

/**
 * Calls kept to the PC: they open dialogs or windows there, or change the PC itself. Not used by
 * the server (ALLOWED decides); a test checks every call is in one list or the other.
 */
export const PC_ONLY = new Set([
  'workspace:add',
  'workspace:remove',
  'workspace:open',
  'workspace:saveAs',
  'workspace:new',
  'workspace:close',
  'workspace:forget',
  'workspace:rename',
  'files:open',
  'files:add',
  'files:remove',
  'doc:openPath',
  'doc:reveal',
  'doc:exportPdf',
  'data:export',
  'data:import',
  'file:saveText',
  'backup:getAuto',
  'backup:setAuto',
  'backup:chooseFolder',
  'backup:now',
  'backup:reveal',
  'recovery:restore',
  'recovery:discard',
  'recovery:reveal',
  'library:cleanOrphans',
  'templates:reveal',
  'update:install',
  'update:check',
  'settings:set',
  'dialog:answer',
  'calendar:export',
  'calendar:import',
  'calendar:linkFiles',
  'calendar:notesFolder',
  'calendar:classNotes',
  'calendar:addSubscription',
  'calendar:removeSubscription',
  'capture:status',
  'web:status',
  'web:set',
  'web:newSecret'
])

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.webmanifest': 'application/manifest+json'
}

const MAX_BODY = 80 * 1024 * 1024

/** JSON that can carry bytes (Uint8Array <-> { "$bytes": base64 }). */
export function encodeJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v instanceof Uint8Array ? { $bytes: Buffer.from(v).toString('base64') } : v))
}
export function decodeJson(text: string): unknown {
  return JSON.parse(text, (_k, v) => (v && typeof v === 'object' && typeof v.$bytes === 'string' && Object.keys(v).length === 1 ? new Uint8Array(Buffer.from(v.$bytes, 'base64')) : v))
}

/** IPv4 addresses of this PC a phone could reach (Wi-Fi, Ethernet, Tailscale 100.x). */
export function localAddresses(): string[] {
  const out: string[] = []
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address)
  }
  // Home networks first, Tailscale last.
  return out.sort((a, b) => Number(a.startsWith('100.')) - Number(b.startsWith('100.')))
}

export const newSecret = (): string => randomBytes(32).toString('base64url')

/** The key in the address of documents: it changes with the secret, and does not give it away. */
export const docKeyOf = (secret: string): string => createHmac('sha256', secret).update('study-docs documents').digest('base64url')

/** Whether the request path starts with /s/<secret>/ (or /d/<doc key>/); returns the rest, or null. */
export function underSecret(urlPath: string, secret: string, at: 's' | 'd' = 's'): string | null {
  const m = /^\/([sd])\/([^/]+)\/(.*)$/.exec(urlPath)
  if (!m || m[1] !== at || !secret) return null
  const a = Buffer.from(m[2])
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b) ? m[3] : null
}

/**
 * Whether a call comes from the app's own page. `json`: the body must be sent as JSON (a page on
 * another address, or a sandboxed document page, cannot do that without a preflight).
 */
export function sameOrigin(req: IncomingMessage, json = true): boolean {
  if (json && !/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return false
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin') return false
  const origin = req.headers.origin
  if (origin !== undefined && origin !== `http://${req.headers.host}`) return false
  return true
}

export class WebServer {
  private server: Server | null = null
  private events = new Set<ServerResponse>()
  private secret = ''
  private docKey = ''
  port = 0

  constructor(private readonly opts: WebServerOptions) {}

  get running(): boolean {
    return !!this.server
  }

  /** host: every network by default; '127.0.0.1' keeps it to this PC (tests). */
  async start(port: number, secret: string, host = '0.0.0.0'): Promise<void> {
    await this.stop()
    this.secret = secret
    this.docKey = docKeyOf(secret)
    const server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => resolve())
    })
    this.server = server
    // With port 0 the system picks a free one.
    const at = server.address()
    this.port = typeof at === 'object' && at ? at.port : port
  }

  async stop(): Promise<void> {
    for (const res of this.events) res.end()
    this.events.clear()
    const s = this.server
    this.server = null
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()))
    s?.closeAllConnections?.()
  }

  /** Sends an event (library changed, calendar changed…) to every open phone page. */
  broadcast(channel: string, ...args: unknown[]): void {
    if (!this.events.size) return
    const data = `data: ${encodeJson({ channel, args })}\n\n`
    for (const res of this.events) res.write(data)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const url = new URL(req.url ?? '/', 'http://x')
      const docId = underSecret(url.pathname, this.docKey, 'd')
      if (docId !== null) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return this.plain(res, 405, 'Read only')
        return await this.doc(`doc://library/${docId}${url.search}`, res)
      }
      const rest = underSecret(url.pathname, this.secret)
      if (rest === null) return this.plain(res, 404, 'Not found')
      if (rest === 'api/invoke' && req.method === 'POST') return await this.invoke(req, res)
      if (rest === 'api/events') return this.subscribe(req, res)
      return await this.file(rest || 'index.html', res)
    } catch (err) {
      if (!res.headersSent) this.plain(res, 500, String(err instanceof Error ? err.message : err))
      else res.end()
    }
  }

  private plain(res: ServerResponse, status: number, text: string): void {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(text)
  }

  private async invoke(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Only the app's own page may call. A document page (an .html from the web) is on
    // the same address and could POST to a relative address without knowing the secret:
    // - JSON only: a page elsewhere must ask first (a preflight), which this server never allows;
    // - a browser that says where the call comes from must say it is this page's own address.
    if (!sameOrigin(req)) return this.plain(res, 403, 'Forbidden')
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > MAX_BODY) return this.plain(res, 413, 'Too large')
      chunks.push(chunk as Buffer)
    }
    const { channel, args } = decodeJson(Buffer.concat(chunks).toString('utf8')) as { channel: string; args: unknown[] }
    const reply = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(encodeJson(body))
    }
    const handler = typeof channel === 'string' && ALLOWED.has(channel) ? this.opts.handlers.get(channel) : undefined
    // A normal answer with an error (not 403), so the browser does not log it as a failed load.
    if (!handler) return reply(200, { error: t('Chỉ làm được trên máy tính.') })
    try {
      const value = await handler({ sender: null, senderFrame: null, fromPhone: true }, ...(Array.isArray(args) ? args : []))
      // Big binary results (a PDF, a book) go as they are, not as base64 in JSON.
      if (value instanceof Uint8Array) {
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-Bytes': '1', 'Cache-Control': 'no-store' })
        res.end(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
        return
      }
      reply(200, { value: value === undefined ? null : value })
    } catch (err) {
      reply(200, { error: err instanceof Error ? err.message : String(err) })
    }
  }

  private subscribe(req: IncomingMessage, res: ServerResponse): void {
    if (!sameOrigin(req, false)) return this.plain(res, 403, 'Forbidden')
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
    res.write(': hi\n\n')
    this.events.add(res)
    // Keeps the connection open through phones' and routers' idle timeouts.
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
    req.on('close', () => {
      clearInterval(ping)
      this.events.delete(res)
    })
  }

  private async doc(url: string, res: ServerResponse): Promise<void> {
    const response = await this.opts.serveDoc(new Request(url))
    const headers: Record<string, string> = {}
    response.headers.forEach((v, k) => (headers[k] = v))
    headers['cache-control'] = 'no-store'
    // Documents share the app's address here, so a page opened on its own must not run as the
    // app (and call its functions): it gets an origin of its own, like in the app's iframes.
    const sandbox = 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads'
    headers['content-security-policy'] = headers['content-security-policy'] ? `${headers['content-security-policy']}; ${sandbox}` : sandbox
    res.writeHead(response.status, headers)
    res.end(Buffer.from(await response.arrayBuffer()))
  }

  private async file(rel: string, res: ServerResponse): Promise<void> {
    const root = path.resolve(this.opts.rendererDir)
    const abs = path.resolve(root, decodeURIComponent(rel))
    if (!abs.startsWith(root + path.sep) && abs !== root) return this.plain(res, 404, 'Not found')
    let body: Buffer
    try {
      body = await fs.readFile(abs)
    } catch {
      return this.plain(res, 404, 'Not found')
    }
    if (path.basename(abs) === 'index.html') body = Buffer.from(webIndex(body.toString('utf8'), this.docKey))
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': rel.startsWith('assets/') ? 'max-age=31536000, immutable' : 'no-cache' })
    res.end(body)
  }
}

/**
 * The app page for a browser: documents come from this server ('self') rather than doc://, and
 * the page can be added to the home screen like an app. It is told where documents are (docKey).
 */
export function webIndex(html: string, docKey: string): string {
  return html
    .replace(/frame-src ([^;"]*)/, "frame-src 'self' $1")
    .replace(/img-src ([^;"]*)/, "img-src 'self' $1")
.replace(
      '</head>',
      `    <meta name="doc-base" content="/d/${docKey}/" />\n` +
        '    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />\n    <meta name="mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />\n    <meta name="apple-mobile-web-app-title" content="Study Docs" />\n    <link rel="apple-touch-icon" href="icon.png" />\n  </head>'
    )
}
