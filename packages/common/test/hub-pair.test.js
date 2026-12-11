'use strict'

/**
 * feat-hub-address, phase 2: pair once, then the bare address opens the hub;
 * a home-screen icon that opens it too. A browser never paired still gets the
 * plain 404 a port scan gets.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHubServer, routeFor, sameSecret, pairingOf, pairingHeader, readHubSettings, ensureHubSettings, rotateHubToken, tailnetPortFor, SETTINGS_FILE } = require('../src/hub/server.js')
const pairing = require('../src/host/pairing.js')
const { iconPng, manifest, SIZES } = require('../src/hub/icon.js')
const { renderHubPage } = require('../src/hub/page.js')

const TOKEN = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)

function serve(token = TOKEN) {
  const server = createHubServer({ token, render: () => '<p>hub</p>' })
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

const cookie = (value) => ({ cookie: `other=1; hub=${value}` })

test('routeFor: the bare address is the hub only with the matching cookie, and only for a read', () => {
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, cookie: TOKEN }), { kind: 'bare' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, method: 'HEAD', cookie: TOKEN }), { kind: 'bare' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, cookie: OTHER }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, method: 'POST', cookie: TOKEN }), { kind: 'notfound' })
  // A cookie never stands in for the token below the root.
  assert.deepStrictEqual(routeFor('/_day', { token: TOKEN, cookie: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/', { token: null, cookie: '' }), { kind: 'notfound' })
})

test('routeFor: the manifest and icons live under the token', () => {
  assert.deepStrictEqual(routeFor(`/${TOKEN}/manifest.webmanifest`, { token: TOKEN }), { kind: 'manifest' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/_icon-192.png`, { token: TOKEN }), { kind: 'icon', size: 192 })
  assert.deepStrictEqual(routeFor('/manifest.webmanifest', { token: TOKEN, cookie: TOKEN }), { kind: 'notfound' })
})

test('sameSecret and pairingOf', () => {
  assert.strictEqual(sameSecret(TOKEN, TOKEN), true)
  assert.strictEqual(sameSecret(TOKEN, OTHER), false)
  assert.strictEqual(sameSecret('short', TOKEN), false)
  assert.strictEqual(sameSecret(null, TOKEN), false)
  assert.strictEqual(sameSecret('', ''), false)
  assert.strictEqual(pairingOf({ headers: cookie(TOKEN) }), TOKEN)
  assert.strictEqual(pairingOf({ headers: { cookie: 'hubx=1' } }), null)
  assert.strictEqual(pairingOf({ headers: {} }), null)
})

test('the pairing header is HttpOnly and SameSite=Lax, Secure only when asked', () => {
  const plain = pairingHeader(TOKEN)
  assert.match(plain, new RegExp(`^hub=${TOKEN}; Path=/; Max-Age=\\d+; HttpOnly; SameSite=Lax$`))
  assert.match(pairingHeader(TOKEN, { secure: true }), /; Secure$/)
})

// THE TAILNET DOOR (decision 10): `tailscale serve` proxies to a listener of
// its own, and nothing arriving there counts as this machine.

function door(kind, dir) {
  const forwarded = []
  const forward = async (r) => (forwarded.push(r), { status: 200, body: '{}', type: 'application/json' })
  const server = createHubServer({ token: TOKEN, pairsDir: dir, forward, render: () => '<p>hub</p>', door: kind })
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

test('tailnet door: a write from an unpaired device is refused, though its socket is loopback', async () => {
  const dir = tmp()
  const t = await door('tailnet', dir)
  try {
    const r = await post(t.port, `/${TOKEN}/p/alpha/feat-x`)
    assert.strictEqual(r.status, 403)
    assert.strictEqual(t.forwarded.length, 0, 'nothing was forwarded')
    // Headers buy nothing: claiming to be local is still the tailnet door.
    const claim = await post(t.port, `/${TOKEN}/p/alpha/feat-x`, { 'x-forwarded-for': '127.0.0.1', 'x-forwarded-proto': 'http' })
    assert.strictEqual(claim.status, 403)
    const m = pairing.mintPairing(dir, 'phone')
    const device = pairing.redeem(dir, m.code).token
    const ok = await post(t.port, `/${TOKEN}/p/alpha/feat-x`, { cookie: `${pairing.COOKIE}=${device}` })
    assert.strictEqual(ok.status, 200, 'a paired device sends through it')
  } finally {
    t.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stays silent: the main door still lets this machine write unpaired', async () => {
  const dir = tmp()
  const m = await door('main', dir)
  try {
    const r = await post(m.port, `/${TOKEN}/p/alpha/feat-x`)
    assert.strictEqual(r.status, 200)
    assert.strictEqual(m.forwarded.length, 1)
  } finally {
    m.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('tailnet door: the pairing cookie is Secure there and only there; a forwarded header changes nothing', async () => {
  const dir = tmp()
  const t = await door('tailnet', dir)
  const m = await door('main', dir)
  try {
    const viaTailnet = [].concat((await request(t.port, `/${TOKEN}/`)).headers['set-cookie'] || [])
    assert.ok(viaTailnet.some((c) => c.startsWith('hub=') && /; Secure$/.test(c)), viaTailnet.join(' | '))
    const spoofed = [].concat((await request(m.port, `/${TOKEN}/`, { headers: { 'x-forwarded-proto': 'https' } })).headers['set-cookie'] || [])
    assert.ok(spoofed.some((c) => c.startsWith('hub=') && !/Secure/.test(c)), spoofed.join(' | '))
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
    assert.strictEqual(rotateHubToken(dir).settings.tailnetPort, moved.settings.tailnetPort, 'a rotate keeps the door')
    // A settings file from before the door: it gets the default, not a refusal.
    fs.writeFileSync(path.join(dir, SETTINGS_FILE), JSON.stringify({ token: TOKEN, port: 7800, host: '0.0.0.0' }))
    const old = readHubSettings(dir)
    assert.strictEqual(old.corrupt, false)
    assert.strictEqual(old.settings.tailnetPort, 7801)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a tokened page pairs the browser; the paired bare address redirects to the hub', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const page = await request(port, `/${TOKEN}/`)
    assert.strictEqual(page.status, 200)
    const set = String(page.headers['set-cookie'])
    assert.match(set, new RegExp(`hub=${TOKEN};`))
    assert.doesNotMatch(set, /Secure/)
    const bare = await request(port, '/', { headers: cookie(TOKEN) })
    assert.strictEqual(bare.status, 302)
    assert.strictEqual(bare.headers.location, `/${TOKEN}/`)
  } finally {
    server.close()
  }
})

test('an unpaired bare address answers exactly what a probe does', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const bare = await request(port, '/')
    const probe = await request(port, '/nothing-here')
    assert.strictEqual(bare.status, 404)
    assert.strictEqual(bare.body.toString(), probe.body.toString())
    assert.strictEqual(bare.headers['set-cookie'], undefined)
    const wrong = await request(port, '/', { headers: cookie(OTHER) })
    assert.strictEqual(wrong.status, 404)
    assert.strictEqual(wrong.body.toString(), probe.body.toString())
  } finally {
    server.close()
  }
})

test('after a rotate, the old pairing opens nothing', async () => {
  // A rotate is a restart on a new token; the old cookie no longer matches.
  const server = await serve(OTHER)
  const { port } = server.address()
  try {
    const bare = await request(port, '/', { headers: cookie(TOKEN) })
    assert.strictEqual(bare.status, 404)
  } finally {
    server.close()
  }
})

test('the cookie never admits a write', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const post = await request(port, '/', { method: 'POST', headers: cookie(TOKEN) })
    assert.strictEqual(post.status, 404)
    const forward = await request(port, '/_forward/proj/spec', { method: 'POST', headers: cookie(TOKEN) })
    assert.strictEqual(forward.status, 404)
  } finally {
    server.close()
  }
})

test('the manifest starts at the tokened address and names its icons', async () => {
  const server = await serve()
  const { port } = server.address()
  try {
    const res = await request(port, `/${TOKEN}/manifest.webmanifest`)
    assert.strictEqual(res.status, 200)
    assert.match(res.headers['content-type'], /^application\/manifest\+json/)
    const m = JSON.parse(res.body.toString())
    assert.strictEqual(new URL(m.start_url, `http://h/${TOKEN}/manifest.webmanifest`).pathname, `/${TOKEN}/`)
    assert.strictEqual(m.display, 'standalone')
    for (const icon of m.icons) {
      const path = new URL(icon.src, `http://h/${TOKEN}/manifest.webmanifest`).pathname
      const got = await request(port, path)
      assert.strictEqual(got.status, 200, path)
      assert.strictEqual(got.headers['content-type'], 'image/png')
    }
    const odd = await request(port, `/${TOKEN}/_icon-33.png`)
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
