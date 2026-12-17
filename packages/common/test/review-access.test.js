'use strict'

/**
 * feat-hub-easy-access phase 1: the review server answers by the hub's rule,
 * and one login covers both.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const access = require('../src/hub/access.js')
const { createReviewServer, startReviewServer } = require('../src/env/serve.js')

const PAGE = 'a'.repeat(12)
const LAN = '192.168.0.50'
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'review-access-'))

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

async function reviewServer(dir, from) {
  const got = []
  const server = createReviewServer({
    token: PAGE,
    pairsDir: dir,
    addressOf: () => from,
    resolveEntries: () => [{ name: 'feat-x' }],
    render: () => '<html>THE PAGE</html>',
    receive: (spec, pass) => (got.push(['verdict', spec, pass]), { code: '123456' }),
  })
  const { port } = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { server, port, got }
}

const pass = JSON.stringify({ verdict: 'commit', passId: 'p1', comments: [] })

test('review: a LAN device gets the login page and cannot send a verdict', async () => {
  const dir = tmp()
  const { server, port, got } = await reviewServer(dir, LAN)
  try {
    const page = await request(port, { url: `/${PAGE}/feat-x` })
    assert.strictEqual(page.status, 401)
    assert.doesNotMatch(page.body, /THE PAGE/)
    const post = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: pass, headers: { 'content-type': 'application/json' } })
    assert.strictEqual(post.status, 403)
    assert.strictEqual(got.length, 0)
  } finally {
    server.close()
  }
})

test('review: the hub login admits the review page too, and it logs in on its own', async () => {
  const dir = tmp()
  access.setPassword(dir, 'correct horse')
  // A cookie the hub would set: same state dir, same secret.
  const cookie = access.login(dir, 'correct horse').cookie.split(';')[0]
  const { server, port, got } = await reviewServer(dir, LAN)
  try {
    assert.strictEqual((await request(port, { url: `/${PAGE}/feat-x`, headers: { cookie } })).status, 200)
    const post = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: pass, headers: { 'content-type': 'application/json', cookie } })
    assert.notStrictEqual(post.status, 403)
    assert.strictEqual(got.length, 1)
    const own = await request(port, { method: 'POST', url: `/${PAGE}/_login`, body: `password=correct+horse&next=/${PAGE}/feat-x`, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    assert.strictEqual(own.status, 303)
    assert.strictEqual(own.headers.location, `/${PAGE}/feat-x`)
    assert.match(String(own.headers['set-cookie']), /hub-login=/)
  } finally {
    server.close()
  }
})

test('review: this machine reads and writes with no cookie, as before', async () => {
  const { server, port, got } = await reviewServer(tmp(), '127.0.0.1')
  try {
    assert.strictEqual((await request(port, { url: `/${PAGE}/feat-x` })).status, 200)
    await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: pass, headers: { 'content-type': 'application/json' } })
    assert.strictEqual(got.length, 1)
  } finally {
    server.close()
  }
})
