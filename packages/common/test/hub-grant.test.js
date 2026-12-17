'use strict'

/**
 * feat-hub-link-pairs phase 1: the hub honours a review link's grant. A real
 * hub server, a stand-in project server behind its forwarder, a real grant
 * store in a temp folder, and a remote address stubbed in, since every test
 * request is loopback and loopback needs no pairing.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHubServer, startHubServer } = require('../src/hub/server.js')
const { createForwarder } = require('../src/hub/forward.js')
const { createHubGrant } = require('../src/hub/grant.js')
const grant = require('../src/env/grant.js')
const pairing = require('../src/host/pairing.js')

const HUB = 'd'.repeat(32)
const PROJ = 'abcdef123456'
const REMOTE = '192.168.1.50'

function call(port, urlPath, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { ...headers, ...(body !== null ? { 'content-type': headers['content-type'] || 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
    })
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

/** A hub in front of one project, `alpha`, whose reviews live in a temp folder. */
async function world({ address = REMOTE, pairByLink = true, now = () => Date.now() } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-grant-'))
  const repo = path.join(dir, 'repo')
  const pairsDir = path.join(dir, 'state')
  fs.mkdirSync(path.join(repo, 'reviews'), { recursive: true })
  const out = (spec) => path.join(repo, 'reviews', `${spec}.html`)
  const seen = []
  const project = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body })
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
    })
  })
  const projPort = (await startHubServer(project, { port: 0 })).port
  const repoOf = async (name) => (name === 'alpha' ? repo : null)
  const forward = createForwarder({ repoOf, serverFor: (r) => (r === repo ? { port: projPort, token: PROJ, loopbackOnly: true } : null) })
  const pressed = []
  const drove = []
  const hubServer = createHubServer({
    token: HUB,
    forward,
    pairsDir,
    addressOf: () => address,
    grant: createHubGrant({ repoOf, configOf: () => ({ review: { pairByLink } }), outPath: (r, spec) => out(spec), now }),
    verdict: async (v) => (pressed.push(v), { ok: true, status: 200 }),
    drive: async (d) => (drove.push(d), { ok: true }),
    check: async () => ({ ok: true }),
  })
  const port = (await startHubServer(hubServer, { port: 0 })).port
  const close = () => {
    hubServer.close()
    project.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return { port, out, seen, pressed, drove, pairsDir, now, close }
}

const cookieOf = (res) => String((res.headers['set-cookie'] || [])[0] || '').split(';')[0]

/** Open the spec's hub link with its code, as a phone does; the cookie it buys. */
async function openLink(w, spec) {
  // Minted on the world's clock, the one the hub checks with: a grant minted
  // on the real clock outlives a test clock that started before it.
  const { code } = grant.ensureGrant(w.out(spec), spec, w.now())
  const res = await call(w.port, `/${HUB}/p/alpha/${spec}?pair=${code}`)
  return { res, code, cookie: cookieOf(res) }
}

test('the code leaves the address bar, and is never forwarded to the project', async () => {
  const w = await world()
  try {
    const { res, code, cookie } = await openLink(w, 'feat-x')
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers.location, `/${HUB}/p/alpha/feat-x`)
    assert.match(cookie, new RegExp(`^${grant.cookieName('feat-x')}=[0-9a-f]{64}$`))
    assert.strictEqual(w.seen.length, 0, 'the hub answered it itself')
    // Another query on the link survives the redirect.
    const again = await call(w.port, `/${HUB}/p/alpha/feat-x?branch=1&pair=${code}`)
    assert.strictEqual(again.headers.location, `/${HUB}/p/alpha/feat-x?branch=1`)
  } finally {
    w.close()
  }
})

test('a granted browser answers its own spec through the hub and no other', async () => {
  const w = await world()
  try {
    const { cookie } = await openLink(w, 'feat-x')
    // The thread's reply route (feat-hub-thread) is a proxied POST too, so the
    // same gate covers it once that route exists.
    for (const tail of ['', '/answer', '/step']) {
      const ok = await call(w.port, `/${HUB}/p/alpha/feat-x${tail}`, { method: 'POST', body: '{}', headers: { cookie } })
      assert.strictEqual(ok.status, 200, `feat-x${tail}`)
    }
    assert.deepStrictEqual(w.seen.map((s) => s.url), [`/${PROJ}/feat-x`, `/${PROJ}/feat-x/answer`, `/${PROJ}/feat-x/step`])
    const other = await call(w.port, `/${HUB}/p/alpha/feat-y`, { method: 'POST', body: '{}', headers: { cookie } })
    assert.strictEqual(other.status, 403)
    assert.match(other.body, /not paired/i)
    const none = await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}' })
    assert.strictEqual(none.status, 403, 'no cookie, no write')
    assert.strictEqual(w.seen.length, 3, 'neither refusal reached the project')
  } finally {
    w.close()
  }
})

test('a granted browser cannot press a run control: it wants a paired device (feat-hub-run-controls)', async () => {
  const w = await world()
  try {
    const { cookie } = await openLink(w, 'feat-x')
    const refused = await call(w.port, `/${HUB}/p/alpha/feat-x/control`, { method: 'POST', body: '{"control":"stop"}', headers: { cookie } })
    assert.strictEqual(refused.status, 403)
    assert.match(refused.body, /not paired/i)
    assert.strictEqual(w.seen.length, 0, 'the refusal never reached the project')
  } finally {
    w.close()
  }
})

test('a paired device presses a run control, forwarded to its spec\'s control route', async () => {
  const w = await world()
  try {
    const { code } = pairing.mintPairing(w.pairsDir, 'phone')
    const cookie = `${pairing.COOKIE}=${pairing.redeem(w.pairsDir, code).token}`
    const ok = await call(w.port, `/${HUB}/p/alpha/feat-x/control`, { method: 'POST', body: '{"control":"stop"}', headers: { cookie } })
    assert.strictEqual(ok.status, 200)
    assert.deepStrictEqual(w.seen.map((s) => s.url), [`/${PROJ}/feat-x/control`])
  } finally {
    w.close()
  }
})

test('a granted browser presses its own row\'s verdict and no other row\'s', async () => {
  const w = await world()
  try {
    const { cookie } = await openLink(w, 'feat-x')
    const form = { method: 'POST', body: 'verdict=commit', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' } }
    assert.strictEqual((await call(w.port, `/${HUB}/_forward/alpha/feat-x`, form)).status, 303)
    assert.strictEqual((await call(w.port, `/${HUB}/_forward/alpha/feat-y`, form)).status, 403)
    assert.deepStrictEqual(w.pressed.map((p) => p.spec), ['feat-x'])
  } finally {
    w.close()
  }
})

test('the grant never drives: drive, a message, a need form and a Check stay refused', async () => {
  const w = await world()
  try {
    const { cookie } = await openLink(w, 'feat-x')
    const post = (p) => call(w.port, `/${HUB}/${p}`, { method: 'POST', body: 'action=start&spec=feat-x', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' } })
    for (const p of ['_drive/alpha', '_check/alpha/feat-x', 'a/alpha/someone', 'a/alpha/someone/message']) {
      const r = await post(p)
      assert.ok(r.status === 403 || r.status === 404 || r.status === 405, `${p} answered ${r.status}`)
      assert.notStrictEqual(r.status, 200, p)
    }
    assert.strictEqual((await post('_drive/alpha')).status, 403)
    assert.deepStrictEqual(w.drove, [])
    assert.strictEqual(w.seen.length, 0, 'nothing reached the project')
  } finally {
    w.close()
  }
})

test('one cookie, both doors: a cookie the review server set is honoured by the hub', async () => {
  const w = await world()
  try {
    const { code } = grant.ensureGrant(w.out('feat-x'), 'feat-x')
    const bought = grant.redeemGrant(w.out('feat-x'), 'feat-x', code)
    const cookie = grant.grantCookie('feat-x', bought.token).split(';')[0]
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 200)
  } finally {
    w.close()
  }
})

test('STAYS SILENT: a wrong code redirects with no cookie, and the page still opens', async () => {
  const w = await world()
  try {
    grant.ensureGrant(w.out('feat-x'), 'feat-x')
    const res = await call(w.port, `/${HUB}/p/alpha/feat-x?pair=${'0'.repeat(32)}`)
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers['set-cookie'], undefined)
    assert.strictEqual((await call(w.port, res.headers.location)).status, 200)
    // A spec with no grant at all answers the same way, so the route is no oracle.
    const none = await call(w.port, `/${HUB}/p/alpha/feat-none?pair=${'0'.repeat(32)}`)
    assert.strictEqual(none.status, 303)
    assert.strictEqual(none.headers['set-cookie'], undefined)
  } finally {
    w.close()
  }
})

test('STAYS SILENT: a lapsed grant and a revoked one admit nothing', async () => {
  // The clock starts a minute behind the real one, as a slow setup would leave
  // it: the grant has to lapse by this clock, not by when the test got there.
  let clock = Date.now() - 60_000
  const w = await world({ now: () => clock })
  try {
    const { cookie } = await openLink(w, 'feat-x')
    clock += grant.GRANT_TTL_MS + 1
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 403)
    clock -= grant.GRANT_TTL_MS + 1
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 200)
    grant.revokeGrant(w.out('feat-x'))
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 403, 'a claimed verdict ended it')
  } finally {
    w.close()
  }
})

test('STAYS SILENT: a corrupt store grants nothing and breaks nothing', async () => {
  const w = await world()
  try {
    const { cookie } = await openLink(w, 'feat-x')
    fs.writeFileSync(grant.grantPath(w.out('feat-x')), '{ not json')
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 403)
    const res = await call(w.port, `/${HUB}/p/alpha/feat-x?pair=${'a'.repeat(32)}`)
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers['set-cookie'], undefined)
  } finally {
    w.close()
  }
})

test('STAYS SILENT: review.pairByLink false turns it off on the hub too', async () => {
  const w = await world({ pairByLink: false })
  try {
    const { res, code } = await openLink(w, 'feat-x')
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers['set-cookie'], undefined)
    // Even a cookie bought elsewhere is not honoured for this project.
    const bought = grant.redeemGrant(w.out('feat-x'), 'feat-x', code)
    const cookie = grant.grantCookie('feat-x', bought.token).split(';')[0]
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 403)
  } finally {
    w.close()
  }
})

test('STAYS SILENT: a paired device and this machine need no grant', async () => {
  const w = await world()
  try {
    const { code } = pairing.mintPairing(w.pairsDir, 'phone')
    const cookie = `${pairing.COOKIE}=${pairing.redeem(w.pairsDir, code).token}`
    assert.strictEqual((await call(w.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}', headers: { cookie } })).status, 200)
  } finally {
    w.close()
  }
  const local = await world({ address: '127.0.0.1' })
  try {
    assert.strictEqual((await call(local.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{}' })).status, 200)
  } finally {
    local.close()
  }
})

test('the hook: a project the board does not name, and a name that is no folder, grant nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-grant-hook-'))
  try {
    const out = (r, spec) => path.join(dir, `${spec}.html`)
    const hook = createHubGrant({ repoOf: async (p) => (p === 'alpha' ? dir : null), configOf: () => ({}), outPath: out })
    const { code } = grant.ensureGrant(out(dir, 'feat-x'), 'feat-x')
    assert.strictEqual(await hook.redeem('beta', 'feat-x', code), null)
    assert.strictEqual(await hook.redeem('alpha', '../feat-x', code), null)
    assert.strictEqual(await hook.allows('alpha', '..', 'x=y'), false)
    assert.strictEqual(await hook.codeFor('beta', 'feat-x'), null)
    assert.strictEqual(await hook.codeFor('alpha', 'feat-x'), code, 'the same code every render prints')
    // A config that cannot be read is cannot-tell, and grants nothing.
    const broken = createHubGrant({ repoOf: async () => dir, configOf: () => { throw new Error('no config') }, outPath: out })
    assert.strictEqual(await broken.redeem('alpha', 'feat-x', code), null)
    assert.strictEqual(await broken.allows('alpha', 'feat-x', 'x=y'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
