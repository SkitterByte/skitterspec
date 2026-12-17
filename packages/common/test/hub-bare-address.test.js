'use strict'

/**
 * The hub at its bare address (feat-hub-easy-access phase 2, after
 * feat-hub-address phase 2): `/` is the hub, with no token and no pairing
 * cookie; an old `/<token>/…` link is the plain 404; and a home-screen icon
 * opens it too.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHubServer, routeFor, readHubSettings, ensureHubSettings, tailnetPortFor, SETTINGS_FILE } = require('../src/hub/server.js')
const { iconPng, manifest, SIZES } = require('../src/hub/icon.js')
const { renderHubPage } = require('../src/hub/page.js')

// An old hub token, as a bookmark from before may still hold it.
const TOKEN = 'a'.repeat(32)

function serve() {
  const server = createHubServer({ render: () => '<p>hub</p>' })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function request(port, pathname, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('routeFor: the manifest and icons live at the bare address', () => {
  assert.deepStrictEqual(routeFor('/manifest.webmanifest'), { kind: 'manifest' })
  assert.deepStrictEqual(routeFor('/_icon-192.png'), { kind: 'icon', size: 192 })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/manifest.webmanifest`), { kind: 'notfound' }, 'an old token path')
  assert.deepStrictEqual(routeFor(`/${TOKEN}/_icon-192.png`), { kind: 'notfound' }, 'an old token path')
})

// THE TAILNET DOOR (decision 10): `tailscale serve` proxies to a listener of
// its own; this machine and the tailnet are both in (feat-hub-easy-access).

function door(kind, dir) {
  const forwarded = []
  const forward = async (r) => (forwarded.push(r), { status: 200, body: '{}', type: 'application/json' })
  const server = createHubServer({ pairsDir: dir, forward, render: () => '<p>hub</p>', door: kind })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, forwarded })))
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-door-'))

function post(port, pathname, headers = {}) {
  const body = '{"verdict":"commit"}'
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers } }, (res) => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('stays silent: both doors let a write through with no cookie', async () => {
  const dir = tmp()
  const m = await door('main', dir)
  const t = await door('tailnet', dir)
  try {
    assert.strictEqual((await post(m.port, '/p/alpha/feat-x')).status, 200)
    assert.strictEqual((await post(t.port, '/p/alpha/feat-x')).status, 200)
    assert.strictEqual(m.forwarded.length + t.forwarded.length, 2)
  } finally {
    m.server.close()
    t.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a page sets no cookie on either door: there is nothing to pair', async () => {
  const dir = tmp()
  const t = await door('tailnet', dir)
  const m = await door('main', dir)
  try {
    for (const port of [t.port, m.port]) {
      const page = await request(port, '/')
      assert.strictEqual(page.status, 200)
      assert.strictEqual(page.headers['set-cookie'], undefined)
    }
  } finally {
    t.server.close()
    m.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('settings: the tailnet port follows the hub port, is kept, and never equals it', () => {
  const dir = tmp()
  try {
    assert.strictEqual(tailnetPortFor(7790), 7791)
    assert.strictEqual(tailnetPortFor(65535), 65534)
    const first = ensureHubSettings(dir, {})
    assert.strictEqual(first.settings.tailnetPort, first.settings.port + 1)
    assert.strictEqual(readHubSettings(dir).settings.tailnetPort, first.settings.tailnetPort)
    const moved = ensureHubSettings(dir, { port: first.settings.tailnetPort })
    assert.notStrictEqual(moved.settings.tailnetPort, moved.settings.port, 'a port moved onto the door moves the door')
    // A settings file from before the door, with the old token in it: it gets
    // the default door, not a refusal.
    fs.writeFileSync(path.join(dir, SETTINGS_FILE), JSON.stringify({ token: TOKEN, port: 7800, host: '0.0.0.0' }))
    const old = readHubSettings(dir)
    assert.strictEqual(old.corrupt, false)
    assert.strictEqual(old.settings.tailnetPort, 7801)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the bare address is the hub; an old token link answers exactly what a probe does', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const bare = await request(port, '/')
    assert.strictEqual(bare.status, 200)
    assert.strictEqual(bare.body.toString(), '<p>hub</p>')
    const probe = await request(port, '/nothing-here')
    for (const old of [`/${TOKEN}/`, `/${TOKEN}/?row=alpha%2Ffeat-x`, `/${TOKEN}/p/alpha/feat-x`]) {
      const res = await request(port, old)
      assert.strictEqual(res.status, 404, old)
      assert.strictEqual(res.body.toString(), probe.body.toString(), old)
    }
    const oldWrite = await request(port, `/${TOKEN}/_forward/proj/spec`, { method: 'POST' })
    assert.strictEqual(oldWrite.status, 404, 'a write to an old token path says no more than a read')
  } finally {
    server.close()
  }
})

test('the manifest starts at the bare address and names its icons', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const res = await request(port, '/manifest.webmanifest')
    assert.strictEqual(res.status, 200)
    assert.match(res.headers['content-type'], /^application\/manifest\+json/)
    const m = JSON.parse(res.body.toString())
    assert.strictEqual(new URL(m.start_url, 'http://h/manifest.webmanifest').pathname, '/')
    assert.strictEqual(m.display, 'standalone')
    for (const icon of m.icons) {
      const path = new URL(icon.src, 'http://h/manifest.webmanifest').pathname
      const got = await request(port, path)
      assert.strictEqual(got.status, 200, path)
      assert.strictEqual(got.headers['content-type'], 'image/png')
    }
    const odd = await request(port, '/_icon-33.png')
    assert.strictEqual(odd.status, 404)
  } finally {
    server.close()
  }
})

test('each icon is a well-formed PNG of its size', () => {
  const zlib = require('node:zlib')
  for (const size of SIZES) {
    const png = iconPng(size)
    assert.deepStrictEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    assert.strictEqual(png.readUInt32BE(16), size)
    assert.strictEqual(png.readUInt32BE(20), size)
    // The IDAT inflates to one filter byte and size*3 bytes per row.
    const idatAt = png.indexOf(Buffer.from('IDAT'))
    const len = png.readUInt32BE(idatAt - 4)
    const raw = zlib.inflateSync(png.subarray(idatAt + 4, idatAt + 4 + len))
    assert.strictEqual(raw.length, size * (1 + size * 3))
  }
  assert.strictEqual(iconPng(33), null)
  assert.strictEqual(manifest().icons.length, 2)
})

test('the hub page names the manifest and the touch icon', () => {
  const { buildModel } = require('../src/hub/data.js')
  const html = renderHubPage(buildModel({ board: { projects: [] }, now: new Date() }), { view: 'now' })
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest">/)
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/_icon-180\.png">/)
})
