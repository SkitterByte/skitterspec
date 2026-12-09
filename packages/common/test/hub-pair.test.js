'use strict'

/**
 * feat-hub-address, phase 2: pair once, then the bare address opens the hub;
 * a home-screen icon that opens it too. A browser never paired still gets the
 * plain 404 a port scan gets.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const { createHubServer, routeFor, sameSecret, pairingOf, pairingHeader, viaHttps } = require('../src/hub/server.js')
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
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, cookie: TOKEN }), { kind: 'pair' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN, method: 'HEAD', cookie: TOKEN }), { kind: 'pair' })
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

test('the pairing header is HttpOnly and SameSite=Strict, Secure only over HTTPS', () => {
  const plain = pairingHeader(TOKEN)
  assert.match(plain, new RegExp(`^hub=${TOKEN}; Path=/; Max-Age=\\d+; HttpOnly; SameSite=Strict$`))
  assert.match(pairingHeader(TOKEN, { secure: true }), /; Secure$/)
  const loop = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-proto': 'https' } }
  const lan = { socket: { remoteAddress: '192.168.0.9' }, headers: { 'x-forwarded-proto': 'https' } }
  assert.strictEqual(viaHttps(loop), true)
  assert.strictEqual(viaHttps(lan), false)
  assert.strictEqual(viaHttps({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), false)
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
