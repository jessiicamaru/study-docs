import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { ALLOWED, PC_ONLY, decodeJson, docKeyOf, encodeJson, newSecret, underSecret, webIndex, WebServer, type Handler } from '../src/main/web-server'

describe('web server helpers', () => {
  it('only lets through paths under the exact secret', () => {
    const s = newSecret()
    expect(s.length).toBeGreaterThanOrEqual(40)
    expect(underSecret(`/s/${s}/`, s)).toBe('')
    expect(underSecret(`/s/${s}/api/invoke`, s)).toBe('api/invoke')
    expect(underSecret(`/s/${s.slice(1)}/`, s)).toBeNull()
    expect(underSecret(`/s/${s}x/`, s)).toBeNull()
    expect(underSecret('/', s)).toBeNull()
    expect(underSecret('/s//', '')).toBeNull()
  })

  it('carries bytes through JSON', () => {
    const value = { a: new Uint8Array([0, 1, 255]), b: 'x' }
    const back = decodeJson(encodeJson(value)) as typeof value
    expect(back.b).toBe('x')
    expect(Array.from(back.a)).toEqual([0, 1, 255])
  })

  it('makes the page usable from a phone home screen', () => {
    const html = webIndex(`<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' doc: data:; frame-src doc: blob:" /></head>`, 'KEY')
    expect(html).toContain('<meta name="doc-base" content="/d/KEY/" />')
    expect(html).toContain("frame-src 'self' doc: blob:")
    expect(html).toContain('name="viewport"')
    expect(html).toContain('apple-mobile-web-app-capable')
  })

  it('keeps PC-only actions off the phone', () => {
    for (const c of ['workspace:add', 'doc:reveal', 'settings:set', 'data:import', 'web:set', 'web:newSecret', 'update:install']) expect(ALLOWED.has(c)).toBe(false)
    for (const c of ['library:get', 'notes:save', 'notes:review', 'doc:readBinary', 'capture:save']) expect(ALLOWED.has(c)).toBe(true)
  })

  it('every call of the app is decided: allowed on the phone, or kept to the PC', () => {
    const main = readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8')
    const channels = [...main.matchAll(/ipcMain\.handle\(\s*'([^']+)'/g)].map((m) => m[1])
    expect(channels.length).toBeGreaterThan(50)
    const undecided = channels.filter((c) => !ALLOWED.has(c) && !PC_ONLY.has(c))
    expect(undecided).toEqual([])
    expect([...ALLOWED].filter((c) => PC_ONLY.has(c))).toEqual([])
  })
})

describe('WebServer', () => {
  let server: WebServer | null = null
  afterEach(async () => {
    await server?.stop()
    server = null
  })

  async function start(handlers: Record<string, Handler>): Promise<{ base: string; secret: string }> {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'web-'))
    mkdirSync(path.join(dir, 'assets'))
    writeFileSync(path.join(dir, 'index.html'), '<head></head><body>app</body>')
    writeFileSync(path.join(dir, 'assets', 'a.js'), 'x')
    server = new WebServer({
      handlers: new Map(Object.entries(handlers)),
      serveDoc: async (req) => new Response(`doc ${new URL(req.url).pathname}`, { headers: { 'Content-Type': 'text/html' } }),
      rendererDir: dir
    })
    const secret = newSecret()
    // Port 0: the system picks a free one (tests running side by side never clash).
    await server.start(0, secret, '127.0.0.1')
    return { base: `http://127.0.0.1:${server.port}/s/${secret}/`, secret }
  }
  const call = (base: string, channel: string, ...args: unknown[]): Promise<Response> =>
    fetch(`${base}api/invoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: encodeJson({ channel, args }) })

  it('serves nothing without the secret', async () => {
    const { base } = await start({})
    const root = base.replace(/\/s\/.*$/, '/')
    expect((await fetch(root)).status).toBe(404)
    expect((await fetch(`${root}s/wrong/`)).status).toBe(404)
    expect((await fetch(`${root}s/wrong/api/invoke`, { method: 'POST', body: '{}' })).status).toBe(404)
    expect((await fetch(base)).status).toBe(200)
    expect((await fetch(`${base}../../etc/passwd`)).status).toBe(404)
  })

  it('calls handlers, refuses blocked ones, and returns errors', async () => {
    const seen: unknown[] = []
    const { base } = await start({
      'notes:save': (_e, p, a) => {
        seen.push(p, a)
        return { ok: true }
      },
      'workspace:add': () => 'never',
      'doc:read': () => {
        throw new Error('nope')
      },
      'doc:readBinary': () => new Uint8Array([7, 8, 9])
    })
    const ok = await call(base, 'notes:save', 'r/a.md', { id: 1 })
    expect(decodeJson(await ok.text())).toEqual({ value: { ok: true } })
    expect(seen).toEqual(['r/a.md', { id: 1 }])
    for (const c of ['workspace:add', 'no:such']) expect((decodeJson(await (await call(base, c)).text()) as { error?: string }).error).toBeTruthy()
    expect(decodeJson(await (await call(base, 'doc:read', 'x')).text())).toEqual({ error: 'nope' })
    const bin = await call(base, 'doc:readBinary', 'x')
    expect(bin.headers.get('x-bytes')).toBe('1')
    expect(Array.from(new Uint8Array(await bin.arrayBuffer()))).toEqual([7, 8, 9])
  })

  it('refuses calls that do not come from the app itself', async () => {
    let calls = 0
    const { base } = await start({ 'fs:trash': () => ++calls })
    const body = encodeJson({ channel: 'fs:trash', args: ['r/a.md'] })
    const host = new URL(base).host
    const post = (headers: Record<string, string>): Promise<Response> => fetch(`${base}api/invoke`, { method: 'POST', headers, body })
    // A form or a "simple" fetch from a document page: no JSON type.
    expect((await post({ 'Content-Type': 'text/plain' })).status).toBe(403)
    expect((await post({})).status).toBe(403)
    // From a sandboxed document page, or another site.
    expect((await post({ 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect((await post({ 'Content-Type': 'application/json', Origin: 'null' })).status).toBe(403)
    expect((await post({ 'Content-Type': 'application/json', Origin: 'http://evil.test' })).status).toBe(403)
    expect(calls).toBe(0)
    // The app's own page.
    expect((await post({ 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Origin: `http://${host}` })).status).toBe(200)
    expect(calls).toBe(1)
    // Events: only for the app's page too.
    const ev = await fetch(`${base}api/events`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })
    expect(ev.status).toBe(403)
  })

  it('serves documents in a sandbox of their own', async () => {
    const { base, secret } = await start({})
    const res = await fetch(new URL(`/d/${docKeyOf(secret)}/r/a.html`, base))
    expect(await res.text()).toBe('doc /r/a.html')
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
  })

  it('gives documents a key that is not the secret, and only opens documents', async () => {
    const { base, secret } = await start({ 'library:get': () => 1 })
    const key = docKeyOf(secret)
    expect(key).not.toContain(secret)
    expect(docKeyOf(newSecret())).not.toBe(key)
    const at = (p: string): URL => new URL(p, base)
    // The page tells the app where documents are.
    expect(await (await fetch(base)).text()).toContain(`content="/d/${key}/"`)
    // The document key opens neither the app nor its calls; the secret is not a document key.
    const json = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: encodeJson({ channel: 'library:get', args: [] }) }
    expect((await fetch(at(`/s/${key}/`))).status).toBe(404)
    expect((await fetch(at(`/s/${key}/api/invoke`), json)).status).toBe(404)
    expect((await fetch(at(`/d/${key}/api/invoke`), json)).status).toBe(405)
    expect((await fetch(at(`/d/${secret}/r/a.html`))).status).toBe(404)
    // The old address, with the secret in it, is gone.
    expect((await fetch(`${base}doc/r/a.html`)).status).toBe(404)
  })

  it('stops answering after a new secret', async () => {
    const { base } = await start({ 'library:get': () => 1 })
    const port = Number(new URL(base).port)
    await server!.start(port, newSecret(), '127.0.0.1')
    expect(server!.port).toBe(port)
    expect((await call(base, 'library:get')).status).toBe(404)
  })
})
