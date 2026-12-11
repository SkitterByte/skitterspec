'use strict'

// feat-hub-followups phase 3: an answer, a verdict or a step sent from another
// device needs that device paired, on the review server and through the hub.
// This machine is exempt, and reads are unchanged.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const pairing = require('../src/host/pairing.js')
const { createReviewServer, startReviewServer } = require('../src/env/serve.js')
const { createHubServer, startHubServer } = require('../src/hub/server.js')

const PAGE = 'a'.repeat(12) // a made-up review page path segment
const HUB = 'b'.repeat(32) // a made-up hub path segment
const PHONE = '100.64.0.7' // a tailnet address: not this machine
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'paired-writes-'))

function request(port, { method = 'GET', url, body = '', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { 'content-length': Buffer.byteLength(body), ...headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

function paired(dir) {
  const m = pairing.mintPairing(dir, 'phone')
  return pairing.redeem(dir, m.code).token
}

async function reviewServer(dir, from) {
  const got = []
  const server = createReviewServer({
    token: PAGE,
    pairsDir: dir,
    addressOf: () => from,
    resolveEntries: () => [{ name: 'feat-x' }],
    render: () => '<html>page</html>',
    receive: (spec, pass) => (got.push(['verdict', spec, pass]), { code: '123456' }),
    answer: (spec, body) => (got.push(['answer', spec, body]), { code: '654321', id: 'q1' }),
  })
  const { port } = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { server, port, got }
}

test('pairing: writeAllowed lets loopback and a paired device through, nothing else', () => {
  const dir = tmp()
  try {
    const device = paired(dir)
    assert.deepStrictEqual(pairing.writeAllowed({ address: '127.0.0.1' }, dir), { ok: true, via: 'loopback' })
    assert.strictEqual(pairing.writeAllowed({ address: '::1' }, dir).ok, true)
    assert.strictEqual(pairing.writeAllowed({ address: '::ffff:127.0.0.1' }, dir).ok, true)
    assert.strictEqual(pairing.writeAllowed({ address: PHONE, cookie: `${pairing.COOKIE}=${device}` }, dir).via, 'paired')
    const no = pairing.writeAllowed({ address: PHONE }, dir)
    assert.strictEqual(no.ok, false)
    assert.match(no.why, /skitterspec host pair/)
    assert.strictEqual(pairing.writeAllowed({ address: PHONE, cookie: `${pairing.COOKIE}=forged` }, dir).ok, false)
    assert.strictEqual(pairing.writeAllowed({ address: PHONE, cookie: `${pairing.COOKIE}=${device}` }, null).ok, false, 'no pairings store pairs nobody')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: the device cookie is scoped to the host, so a review page on another port sends it', () => {
  assert.match(pairing.deviceCookie('v'), /^ss_drive=v; Path=\/; .*HttpOnly; SameSite=Lax$/)
})

test('review server: an unpaired device off this machine cannot send a verdict or an answer', async () => {
  const dir = tmp()
  const { server, port, got } = await reviewServer(dir, PHONE)
  try {
    const v = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{"verdict":"commit"}', headers: { 'content-type': 'application/json' } })
    assert.strictEqual(v.status, 403)
    assert.match(v.body, /not paired/)
    const a = await request(port, { method: 'POST', url: `/${PAGE}/feat-x/answer`, body: '{"id":"q1","option":"a"}', headers: { 'content-type': 'application/json' } })
    assert.strictEqual(a.status, 403)
    const f = await request(port, { method: 'POST', url: `/${PAGE}/feat-x/answer`, body: 'option.q1=a', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    assert.strictEqual(f.status, 303, 'a form answer goes back to its tab')
    assert.match(f.headers.location, /tab=questions.*&err=/)
    assert.deepStrictEqual(got, [], 'nothing reached the store')
    const r = await request(port, { url: `/${PAGE}/feat-x` })
    assert.strictEqual(r.status, 200, 'reads are unchanged')
  } finally {
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('review server: a paired device sends, and so does this machine', async () => {
  const dir = tmp()
  const device = paired(dir)
  const phone = await reviewServer(dir, PHONE)
  const here = await reviewServer(dir, '127.0.0.1')
  try {
    const v = await request(phone.port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{"verdict":"commit"}', headers: { 'content-type': 'application/json', cookie: `${pairing.COOKIE}=${device}` } })
    assert.strictEqual(v.status, 200)
    assert.strictEqual(phone.got.length, 1)
    const l = await request(here.port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{"verdict":"commit"}', headers: { 'content-type': 'application/json' } })
    assert.strictEqual(l.status, 200)
  } finally {
    phone.server.close()
    here.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('hub: a write through the hub from an unpaired device is refused before it is forwarded', async () => {
  const dir = tmp()
  const forwarded = []
  const forward = async (r) => (forwarded.push(r), { status: 200, body: '{}', type: 'application/json' })
  const make = (from) => createHubServer({ token: HUB, pairsDir: dir, forward, addressOf: () => from })
  const phone = make(PHONE)
  const { port } = await startHubServer(phone, { port: 0 })
  try {
    const p = await request(port, { method: 'POST', url: `/${HUB}/p/alpha/feat-x`, body: '{"verdict":"commit"}', headers: { 'content-type': 'application/json' } })
    assert.strictEqual(p.status, 403)
    assert.match(p.body, /not paired/)
    assert.strictEqual(forwarded.length, 0)
    const g = await request(port, { url: `/${HUB}/p/alpha/feat-x` })
    assert.strictEqual(g.status, 200, 'reading through the hub is unchanged')
    const device = paired(dir)
    const ok = await request(port, { method: 'POST', url: `/${HUB}/p/alpha/feat-x`, body: '{"verdict":"commit"}', headers: { 'content-type': 'application/json', cookie: `${pairing.COOKIE}=${device}` } })
    assert.strictEqual(ok.status, 200)
  } finally {
    phone.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('hub: pairing sets the host-wide device cookie', async () => {
  const dir = tmp()
  const server = createHubServer({ token: HUB, pairsDir: dir })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const m = pairing.mintPairing(dir, 'phone')
    const r = await request(port, { url: `/${HUB}/_pair?code=${m.code}` })
    assert.strictEqual(r.status, 303)
    assert.match(String(r.headers['set-cookie']), /^ss_drive=[^;]+; Path=\/; /)
  } finally {
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('hub: a device paired under the old path-scoped cookie gets it re-issued host-wide on its next visit', async () => {
  const dir = tmp()
  const server = createHubServer({ token: HUB, pairsDir: dir, render: async () => '<html></html>' })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const device = paired(dir)
    const r = await request(port, { url: `/${HUB}/`, headers: { cookie: `${pairing.COOKIE}=${device}` } })
    assert.strictEqual(r.status, 200)
    // The hub's link cookie (feat-hub-address) rides beside it on every page.
    const set = [].concat(r.headers['set-cookie'] || [])
    assert.ok(set.includes(pairing.deviceCookie(device)), set.join(' | '))
    const stranger = await request(port, { url: `/${HUB}/` })
    const theirs = [].concat(stranger.headers['set-cookie'] || [])
    assert.ok(!theirs.some((c) => c.startsWith(`${pairing.COOKIE}=`)), 'no device cookie is issued to an unpaired visitor')
  } finally {
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
