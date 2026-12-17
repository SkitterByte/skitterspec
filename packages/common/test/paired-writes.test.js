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
