'use strict'

/**
 * feat-hub-easy-access phase 1: one access rule. This machine and the tailnet
 * are in, a LAN device logs in once with the hub password, and in is
 * everything; out is the login page and nothing else.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const access = require('../src/hub/access.js')
const { createHubServer, startHubServer } = require('../src/hub/server.js')
const { hubCommand } = require('../src/hub/command.js')

const HUB = 'b'.repeat(32)
const LAN = '192.168.0.50'
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-access-'))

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
const form = { 'content-type': 'application/x-www-form-urlencoded' }

async function hub(dir, from, { door = 'main' } = {}) {
  const got = []
  const render = async () => '<html>THE HUB acme</html>'
  const agent = { page: async () => '<html>agent</html>', send: async () => ({ ok: true }), message: async (m) => (got.push(m), { ok: true }) }
  const server = createHubServer({ render, pairsDir: dir, agent, addressOf: () => from, door })
  const { port } = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  return { server, port, got }
}

async function loginCookie(port, password) {
  const res = await request(port, { method: 'POST', url: `/_login`, body: `password=${encodeURIComponent(password)}&next=/`, headers: form })
  return { res, cookie: String(res.headers['set-cookie'] || '').split(';')[0] }
}

test('decide: this machine and the tailnet are in, the LAN is out', () => {
  const dir = tmp()
  assert.deepStrictEqual(access.decide({ remoteAddress: '127.0.0.1' }, dir), { in: true, via: 'machine' })
  assert.deepStrictEqual(access.decide({ remoteAddress: '::ffff:127.0.0.1' }, dir), { in: true, via: 'machine' })
  assert.deepStrictEqual(access.decide({ localAddress: '100.126.111.34', remoteAddress: '100.90.1.2' }, dir), { in: true, via: 'tailnet' })
  assert.deepStrictEqual(access.decide({ localAddress: '::ffff:100.126.111.34', remoteAddress: '100.90.1.2' }, dir), { in: true, via: 'tailnet' })
  assert.deepStrictEqual(access.decide({ localAddress: 'fd7a:115c:a1e0::1', remoteAddress: 'fd7a:115c:a1e0::2' }, dir), { in: true, via: 'tailnet' })
  assert.deepStrictEqual(access.decide({ door: 'tailnet', remoteAddress: 'tailscale-serve' }, dir), { in: true, via: 'tailnet' })
  assert.deepStrictEqual(access.decide({ localAddress: '192.168.0.241', remoteAddress: LAN }, dir), { in: false, password: false })
  // This machine at its own LAN address is this machine (feat-hub-easy-access phase 2).
  assert.deepStrictEqual(access.decide({ localAddress: '192.168.0.241', remoteAddress: '192.168.0.241' }, dir), { in: true, via: 'machine' })
  assert.deepStrictEqual(access.decide({ localAddress: '::ffff:192.168.0.241', remoteAddress: '192.168.0.241' }, dir), { in: true, via: 'machine' })
  // STAYS SILENT: another device on the same subnet is still out, and an
  // empty address on either side matches nothing.
  assert.deepStrictEqual(access.decide({ localAddress: '192.168.0.241', remoteAddress: '192.168.0.242' }, dir), { in: false, password: false })
  assert.deepStrictEqual(access.decide({ localAddress: '', remoteAddress: '' }, dir), { in: false, password: false })
  assert.deepStrictEqual(access.decide({ localAddress: null, remoteAddress: null }, dir), { in: false, password: false })
  // A tailnet-shaped SOURCE on the LAN interface is still the LAN.
  assert.deepStrictEqual(access.decide({ localAddress: '192.168.0.241', remoteAddress: '100.64.0.7' }, dir), { in: false, password: false })
  assert.strictEqual(access.isTailnetAddress('100.128.0.1'), false)
  assert.strictEqual(access.isTailnetAddress('100.63.255.255'), false)
})

test('a password lets a LAN device log in; a wrong one does not', () => {
  const dir = tmp()
  assert.strictEqual(access.setPassword(dir, 'short').ok, false)
  assert.strictEqual(access.setPassword(dir, 'correct horse').ok, true)
  const lan = { localAddress: '192.168.0.241', remoteAddress: LAN }
  assert.deepStrictEqual(access.decide(lan, dir), { in: false, password: true })
  assert.strictEqual(access.login(dir, 'wrong one').status, 403)
  const ok = access.login(dir, 'correct horse')
  assert.strictEqual(ok.ok, true)
  assert.match(ok.cookie, /HttpOnly; SameSite=Lax/)
  assert.match(ok.cookie, /Max-Age=34560000/)
  assert.deepStrictEqual(access.decide({ ...lan, cookie: ok.cookie.split(';')[0] }, dir), { in: true, via: 'login' })
  // The file holds a hash, never the password.
  assert.doesNotMatch(fs.readFileSync(path.join(dir, access.PASSWORD_FILE), 'utf8'), /correct horse/)
})

test('five wrong tries a minute from one address, then every try is refused', () => {
  const dir = tmp()
  access.setPassword(dir, 'correct horse')
  let t = 0
  const limiter = access.createLimiter({ now: () => t })
  for (let i = 0; i < access.TRIES; i++) assert.strictEqual(access.login(dir, 'nope', { who: LAN, limiter }).status, 403)
  assert.strictEqual(access.login(dir, 'correct horse', { who: LAN, limiter }).status, 429)
  // Another address is not held up, and the minute passes.
  assert.strictEqual(access.login(dir, 'correct horse', { who: '192.168.0.51', limiter }).ok, true)
  t += 61_000
  assert.strictEqual(access.login(dir, 'correct horse', { who: LAN, limiter }).ok, true)
})

test('changing or clearing the password logs every device out', () => {
  const dir = tmp()
  access.setPassword(dir, 'correct horse')
  const cookie = access.login(dir, 'correct horse').cookie.split(';')[0]
  const lan = { localAddress: '192.168.0.241', remoteAddress: LAN, cookie }
  assert.strictEqual(access.decide(lan, dir).in, true)
  access.setPassword(dir, 'battery staple')
  assert.deepStrictEqual(access.decide(lan, dir), { in: false, password: true })
  access.clearPassword(dir)
  assert.deepStrictEqual(access.decide(lan, dir), { in: false, password: false })
})

test('STAYS SILENT: a password file that will not read is no password, and nothing throws', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, access.PASSWORD_FILE), '{not json')
  assert.deepStrictEqual(access.decide({ localAddress: '192.168.0.241', remoteAddress: LAN, cookie: 'hub-login=abc' }, dir), { in: false, password: false })
  assert.strictEqual(access.login(dir, 'anything').status, 403)
})

test('hub: a LAN device gets only the login page, for reads and writes alike', async () => {
  const dir = tmp()
  const { server, port, got } = await hub(dir, LAN)
  try {
    const page = await request(port, { url: `/` })
    assert.strictEqual(page.status, 401)
    assert.doesNotMatch(page.body, /THE HUB|acme/)
    assert.match(page.body, /No password is set/)
    assert.match(page.body, /skitterspec hub password/)
    const msg = await request(port, { method: 'POST', url: `/agent/acme/SKS%202/message`, body: 'text=hi', headers: form })
    assert.strictEqual(msg.status, 403)
    assert.strictEqual(got.length, 0)
    // With no password the login takes nothing.
    assert.strictEqual((await loginCookie(port, 'anything at all')).res.status, 403)
  } finally {
    server.close()
  }
})

test('hub: a LAN device that logs in can read and write everything', async () => {
  const dir = tmp()
  access.setPassword(dir, 'correct horse')
  const { server, port, got } = await hub(dir, LAN)
  try {
    assert.match((await request(port, { url: `/` })).body, /type="password"/)
    const wrong = await loginCookie(port, 'nope')
    assert.strictEqual(wrong.res.status, 403)
    assert.match(wrong.res.body, /not right/)
    const { res, cookie } = await loginCookie(port, 'correct horse')
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers.location, `/`)
    const page = await request(port, { url: `/`, headers: { cookie } })
    assert.strictEqual(page.status, 200)
    assert.match(page.body, /THE HUB/)
    const msg = await request(port, { method: 'POST', url: `/agent/acme/SKS%202/message`, body: 'text=hi', headers: { ...form, cookie } })
    assert.strictEqual(msg.status, 303)
    assert.deepStrictEqual(got.map((m) => m.from), ['login'])
  } finally {
    server.close()
  }
})

test('hub: this machine and the tailnet door write with no cookie', async () => {
  for (const [from, door, name] of [['127.0.0.1', 'main', 'this machine'], ['tailscale-serve', 'tailnet', 'tailnet']]) {
    const { server, port, got } = await hub(tmp(), from, { door })
    try {
      assert.strictEqual((await request(port, { url: `/` })).status, 200, door)
      const msg = await request(port, { method: 'POST', url: `/agent/acme/SKS%202/message`, body: 'text=hi', headers: form })
      assert.strictEqual(msg.status, 303, door)
      assert.deepStrictEqual(got.map((m) => m.from), [name])
    } finally {
      server.close()
    }
  }
})

test('hub: a login never sends the browser off this server', () => {
  assert.strictEqual(access.safeNext('//evil.example/x', '/home/'), '/home/')
  assert.strictEqual(access.safeNext('https://evil.example/', '/home/'), '/home/')
  assert.strictEqual(access.safeNext('/b/?row=x', '/home/'), '/b/?row=x')
})

test('cli: hub password sets and clears it, and refuses with no terminal to ask on', async () => {
  const dir = tmp()
  let said = ''
  const out = { write: (s) => (said += s) }
  const answers = ['correct horse', 'correct horse']
  assert.strictEqual(await hubCommand(['password', '--state-dir', dir], { out, ask: async () => answers.shift() }), 0)
  assert.ok(access.readPassword(dir))
  assert.doesNotMatch(said, /correct horse/)
  const mismatch = ['one password', 'another one']
  assert.strictEqual(await hubCommand(['password', '--state-dir', dir], { out, ask: async () => mismatch.shift() }), 1)
  assert.strictEqual(await hubCommand(['password', '--clear', '--state-dir', dir], { out }), 0)
  assert.strictEqual(access.readPassword(dir), null)
  // No `ask` and no TTY (as under a test runner or Claude's shell): refused.
  if (!process.stdin.isTTY) assert.strictEqual(await hubCommand(['password', '--state-dir', dir], { out }), 1)
})
