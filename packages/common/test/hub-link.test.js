'use strict'

/**
 * feat-hub-is-the-door phase 1: the review stack a session prints opens the
 * hub on the spec, starting the hub when it is down, and falls back to the
 * review server's stack, with a reason, when it cannot.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const link = require('../src/hub/link.js')
const { createHubServer, startHubServer, rowOf } = require('../src/hub/server.js')
const { createForwarder } = require('../src/hub/forward.js')
const { createHubGrant } = require('../src/hub/grant.js')
const grant = require('../src/env/grant.js')
const { hubStackFor } = require('../src/cli.js')

const HUB = 'f'.repeat(32)
const PROJ = 'abcdef123456'
const at = (host) => `http://${host}:7790/${HUB}/`
const HUB_TIERS = [
  { tier: 'local', url: at('127.0.0.1') },
  { tier: 'network', url: at('192.168.0.2'), alternates: [{ url: at('mac.local'), label: 'Apple devices' }] },
  { tier: 'remote', url: at('100.64.0.1'), label: 'tailnet' },
]
const ROW = '?row=alpha%2Ffeat-x'

function stubHub({ running = true, start = { ok: true }, tiers = HUB_TIERS } = {}) {
  const calls = { start: 0 }
  return {
    calls,
    running: () => running,
    start: async () => (calls.start++, start),
    tiers: async () => tiers,
  }
}

test('the hub stack opens the hub on the spec, with the code on the doors that leave the machine', () => {
  const tiers = link.hubSpecTiers(HUB_TIERS, { project: 'alpha', spec: 'feat-x', code: 'c0de' })
  assert.deepStrictEqual(tiers.map((t) => t.tier), ['local', 'network', 'remote'])
  assert.strictEqual(tiers[0].url, `${at('127.0.0.1')}${ROW}`, 'this machine needs no code')
  assert.strictEqual(tiers[1].url, `${at('192.168.0.2')}${ROW}&pair=c0de`)
  assert.strictEqual(tiers[1].alternates[0].url, `${at('mac.local')}${ROW}&pair=c0de`)
  assert.strictEqual(tiers[2].url, `${at('100.64.0.1')}${ROW}&pair=c0de`)
  assert.strictEqual(tiers[2].label, 'tailnet')
})

test('tailnet HTTPS leads the remote tier; a tier with no URL says why', () => {
  const tiers = link.hubSpecTiers(
    [{ tier: 'tailnet-https', url: `https://mac.ts.net/${HUB}/`, label: 'tailnet HTTPS' }, { tier: 'local', url: at('127.0.0.1') }, { tier: 'network', url: null, note: 'off — skitterspec hub start --host 0.0.0.0 turns it on' }, { tier: 'remote', url: at('100.64.0.1'), label: 'tailnet' }],
    { project: 'alpha', spec: 'feat-x' },
  )
  assert.strictEqual(tiers[2].url, `https://mac.ts.net/${HUB}/${ROW}`)
  assert.strictEqual(tiers[2].alternates[0].url, `${at('100.64.0.1')}${ROW}`)
  assert.deepStrictEqual(tiers[1], { tier: 'network', unavailable: true, note: 'off — skitterspec hub start --host 0.0.0.0 turns it on' })
})

test('STAYS SILENT: a running hub is asked, never started', async () => {
  const hub = stubHub()
  const r = await link.hubLinks({ project: 'alpha', spec: 'feat-x', hub })
  assert.strictEqual(hub.calls.start, 0)
  assert.strictEqual(r.started, false)
  assert.strictEqual(r.tiers[0].url, `${at('127.0.0.1')}${ROW}`)
})

test('a hub that is down is started, and its stack printed', async () => {
  const hub = stubHub({ running: false })
  const r = await link.hubLinks({ project: 'alpha', spec: 'feat-x', hub })
  assert.strictEqual(hub.calls.start, 1)
  assert.strictEqual(r.started, true)
  assert.ok(r.tiers)
})

test('a hub that cannot start, or gives no address, is a fallback with a reason', async () => {
  const down = await link.hubLinks({ project: 'alpha', spec: 'feat-x', hub: stubHub({ running: false, start: { ok: false, why: 'port 7790 is in use' } }) })
  assert.strictEqual(down.fallback, true)
  assert.match(down.why, /did not start \(port 7790 is in use\)/)
  const blank = await link.hubLinks({ project: 'alpha', spec: 'feat-x', hub: stubHub({ tiers: [] }) })
  assert.strictEqual(blank.fallback, true)
  const thrown = await link.hubLinks({ project: 'alpha', spec: 'feat-x', hub: { running: () => { throw new Error('boom') } } })
  assert.match(thrown.why, /could not be asked \(boom\)/)
})

test('the code on a printed stack is the one the hub link carries', () => {
  assert.strictEqual(link.codeOn([{ tier: 'local', url: 'http://127.0.0.1:7760/t/feat-x' }, { tier: 'network', url: 'http://192.168.0.2:7760/t/feat-x?pair=abc' }]), 'abc')
  assert.strictEqual(link.codeOn([{ tier: 'local', url: 'file:///x.html' }]), null)
})

test('a row key splits at its last slash', () => {
  assert.deepStrictEqual(rowOf('row=alpha%2Ffeat-x&flow=1'), { project: 'alpha', spec: 'feat-x' })
  assert.deepStrictEqual(rowOf('row=a%2Fb%2Ffeat-x'), { project: 'a/b', spec: 'feat-x' })
  assert.strictEqual(rowOf('row=alpha'), null)
  assert.strictEqual(rowOf(''), null)
})

const SERVED = { loopbackUrl: 'http://127.0.0.1:7760/t/feat-x', url: 'http://192.168.0.2:7760/t/feat-x' }
const DIRECT = [{ tier: 'local', url: SERVED.loopbackUrl }, { tier: 'network', url: `${SERVED.url}?pair=abc` }, { tier: 'remote', unavailable: true }]
const fakeHub = (over = {}) => ({ status: () => ({ running: true }), start: async () => ({ ok: true }), tiers: async () => HUB_TIERS, ...over })

test('STAYS SILENT: a page that is not served, a project that opted out, or a test run asks no hub', async () => {
  const hub = fakeHub({ status: () => { throw new Error('asked') } })
  const env = { SKITTERSPEC_HUB_LINKS: '1' }
  assert.deepStrictEqual(await hubStackFor(process.cwd(), {}, 'feat-x', { served: null, directTiers: DIRECT, env, hub }), {})
  assert.deepStrictEqual(await hubStackFor(process.cwd(), { review: { viaHub: false } }, 'feat-x', { served: SERVED, directTiers: DIRECT, env, hub }), {})
  assert.deepStrictEqual(await hubStackFor(process.cwd(), {}, 'feat-x', { served: SERVED, directTiers: DIRECT, env: { NODE_TEST_CONTEXT: 'child' }, hub }), {})
})

test('a served review prints the hub stack carrying the review link\'s code', async () => {
  const r = await hubStackFor(process.cwd(), { project: { name: 'alpha' } }, 'feat-x', { served: SERVED, directTiers: DIRECT, env: { SKITTERSPEC_HUB_LINKS: '1' }, hub: fakeHub() })
  assert.ok(r.tiers, JSON.stringify(r))
  assert.match(r.tiers[1].url, /\?row=[^&]+%2Ffeat-x&pair=abc$/)
})

test('a hub that cannot start leaves the review server\'s stack, and says why', async () => {
  const r = await hubStackFor(process.cwd(), {}, 'feat-x', { served: SERVED, directTiers: DIRECT, env: { SKITTERSPEC_HUB_LINKS: '1' }, hub: fakeHub({ status: () => ({ running: false }), start: async () => ({ ok: false, why: 'no' }) }) })
  assert.strictEqual(r.tiers, undefined)
  assert.match(r.why, /did not start \(no\) — these links open the review server/)
})

test('a local door hidden from a reader on another machine stays hidden on the hub', async () => {
  const direct = [{ ...DIRECT[0], hidden: true, reason: 'the reader is on another machine (ssh)' }, ...DIRECT.slice(1)]
  const r = await hubStackFor(process.cwd(), {}, 'feat-x', { served: SERVED, directTiers: direct, env: { SKITTERSPEC_HUB_LINKS: '1' }, hub: fakeHub() })
  assert.strictEqual(r.tiers[0].hidden, true)
})

function call(port, urlPath, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers: { ...headers, ...(body !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
    })
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

test('the printed link buys the grant, and a verdict through the hub reaches the review server\'s own route', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-link-'))
  const repo = path.join(dir, 'repo')
  fs.mkdirSync(path.join(repo, 'reviews'), { recursive: true })
  const out = (spec) => path.join(repo, 'reviews', `${spec}.html`)
  const seen = []
  const project = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => (seen.push({ method: req.method, url: req.url, body }), res.writeHead(200, { 'content-type': 'text/plain' }), res.end('ok')))
  })
  const projPort = (await startHubServer(project, { port: 0 })).port
  const repoOf = async (name) => (name === 'alpha' ? repo : null)
  const hubServer = createHubServer({
    token: HUB,
    forward: createForwarder({ repoOf, serverFor: (r) => (r === repo ? { port: projPort, token: PROJ, loopbackOnly: true } : null) }),
    pairsDir: path.join(dir, 'state'),
    addressOf: () => '192.168.1.50',
    grant: createHubGrant({ repoOf, configOf: () => ({ review: {} }), outPath: (r, spec) => out(spec) }),
  })
  const port = (await startHubServer(hubServer, { port: 0 })).port
  try {
    const { code } = grant.ensureGrant(out('feat-x'), 'feat-x', Date.now())
    const opened = await call(port, `/${HUB}/?row=alpha%2Ffeat-x&pair=${code}`)
    assert.strictEqual(opened.status, 303)
    assert.strictEqual(opened.headers.location, `/${HUB}/?row=alpha%2Ffeat-x`, 'the code leaves the address bar, the row stays')
    const cookie = String((opened.headers['set-cookie'] || [])[0] || '').split(';')[0]
    assert.match(cookie, new RegExp(`^${grant.cookieName('feat-x')}=`))
    const pressed = await call(port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{"verdict":"commit"}', headers: { cookie } })
    assert.strictEqual(pressed.status, 200)
    assert.deepStrictEqual(seen.map((s) => [s.method, s.url]), [['POST', `/${PROJ}/feat-x`]], 'the same route the review page posts to')
    // A bad code is the same redirect with no cookie.
    const bad = await call(port, `/${HUB}/?row=alpha%2Ffeat-x&pair=nope`)
    assert.strictEqual(bad.status, 303)
    assert.strictEqual(bad.headers['set-cookie'], undefined)
  } finally {
    hubServer.close()
    project.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
