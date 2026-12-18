import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BLOCKED, decodeJson, encodeJson, newSecret, underSecret, webIndex, WebServer, type Handler } from '../src/main/web-server'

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
    const html = webIndex(`<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' doc: data:; frame-src doc: blob:" /></head>`)
    expect(html).toContain("frame-src 'self' doc: blob:")
    expect(html).toContain('name="viewport"')
    expect(html).toContain('apple-mobile-web-app-capable')
  })

  it('keeps PC-only actions off the phone', () => {
    for (const c of ['workspace:add', 'doc:reveal', 'settings:set', 'data:import', 'web:set', 'web:newSecret', 'update:install']) expect(BLOCKED.has(c)).toBe(true)
    for (const c of ['library:get', 'notes:save', 'notes:review', 'doc:readBinary', 'capture:save']) expect(BLOCKED.has(c)).toBe(false)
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
    const port = 40000 + Math.floor(Math.random() * 20000)
    await server.start(port, secret, '127.0.0.1')
    return { base: `http://127.0.0.1:${port}/s/${secret}/`, secret }
  }
  const call = (base: string, channel: string, ...args: unknown[]): Promise<Response> =>
    fetch(`${base}api/invoke`, { method: 'POST', body: encodeJson({ channel, args }) })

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

  it('serves documents in a sandbox of their own', async () => {
    const { base } = await start({})
    const res = await fetch(`${base}doc/r/a.html`)
    expect(await res.text()).toBe('doc /r/a.html')
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
  })

  it('stops answering after a new secret', async () => {
    const { base } = await start({ 'library:get': () => 1 })
    const port = Number(new URL(base).port)
    await server!.start(port, newSecret(), '127.0.0.1')
    expect((await call(base, 'library:get')).status).toBe(404)
  })
})
