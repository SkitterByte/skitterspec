'use strict'

/**
 * The hub server (feat-hub-page, phase 2): the route, the settings that keep
 * one token for good, the three address tiers, and the `skitterspec hub`
 * command driven against a temp state directory and a free port.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const http = require('node:http')

const {
  DEFAULT_PORT,
  SETTINGS_FILE,
  hubStateDir,
  readHubSettings,
  ensureHubSettings,
  rotateHubToken,
  routeFor,
  createHubServer,
  startHubServer,
  hubTiers,
  formatTiers,
} = require('../src/hub/server.js')
const { hubCommand } = require('../src/hub/command.js')

const TOKEN = 'a'.repeat(32)
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-'))

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

function request(port, pathname, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

// A stream that keeps what the command printed.
function sink() {
  const chunks = []
  return { write: (s) => chunks.push(String(s)), text: () => chunks.join('') }
}

const localUrl = (text) => (/local:\s+(\S+)/.exec(text) || [])[1]

// --- the state directory ---------------------------------------------------------

test('the state directory is --state-dir, then the env override, then the home folder', () => {
  assert.strictEqual(hubStateDir({ override: '/x/y', env: { SKITTERSPEC_HUB_DIR: '/env' }, home: '/home/u' }), path.resolve('/x/y'))
  assert.strictEqual(hubStateDir({ env: { SKITTERSPEC_HUB_DIR: '/env' }, home: '/home/u' }), path.resolve('/env'))
  assert.strictEqual(hubStateDir({ env: {}, home: '/home/u' }), path.join('/home/u', '.skitterspec', 'hub'))
})

// --- the route ---------------------------------------------------------------------

test('the index is the token alone, and anything else is not found', () => {
  const index = { kind: 'index', view: 'now' }
  assert.deepStrictEqual(routeFor(`/${TOKEN}/`, { token: TOKEN }), index)
  assert.deepStrictEqual(routeFor(`/${TOKEN}`, { token: TOKEN }), index)
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?x=1`, { token: TOKEN }), index)
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?view=parked`, { token: TOKEN }), { kind: 'index', view: 'parked' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?view=projects`, { token: TOKEN }), { kind: 'index', view: 'projects' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?project=lsc%20app`, { token: TOKEN }), { kind: 'index', view: 'project', project: 'lsc app' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?view=project`, { token: TOKEN }), { kind: 'redirect', to: './?view=projects' }, 'the first design\'s address still opens')
  assert.deepStrictEqual(routeFor(`/${TOKEN}/?view=nonsense`, { token: TOKEN }), index, 'an unknown view is the default')
  assert.deepStrictEqual(routeFor(`/${TOKEN}/_day`, { token: TOKEN }), { kind: 'index', view: 'today' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/_day/x`, { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/_day', { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor(`/${TOKEN}/anything`, { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/', { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/wrong/', { token: TOKEN }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/%E0%A4%A/', { token: TOKEN }), { kind: 'notfound' }, 'a path that will not decode')
})

test('a server with no token serves nothing', () => {
  assert.deepStrictEqual(routeFor('/', { token: null }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor('/undefined/', {}), { kind: 'notfound' })
})

test('a write is refused behind the token, and is only not-found in front of it', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.deepStrictEqual(routeFor(`/${TOKEN}/`, { token: TOKEN, method }), { kind: 'method' }, method)
    assert.deepStrictEqual(routeFor(`/${TOKEN}/anything`, { token: TOKEN, method }), { kind: 'method' }, method)
    // Without the token a POST must not confirm that a server is here.
    assert.deepStrictEqual(routeFor('/wrong/', { token: TOKEN, method }), { kind: 'notfound' }, method)
  }
  assert.deepStrictEqual(routeFor(`/${TOKEN}/`, { token: TOKEN, method: 'HEAD' }), { kind: 'index', view: 'now' })
})

// --- the settings ------------------------------------------------------------------

test('the token is minted once and read back the same', () => {
  const dir = tmp()
  const first = ensureHubSettings(dir)
  assert.strictEqual(first.ok, true)
  assert.strictEqual(first.minted, true)
  assert.match(first.settings.token, /^[0-9a-f]{32}$/)
  assert.strictEqual(first.settings.port, DEFAULT_PORT)

  const again = ensureHubSettings(dir, { mint: () => assert.fail('must not mint a second token') })
  assert.strictEqual(again.minted, false)
  assert.strictEqual(again.settings.token, first.settings.token)
})

test('a port or host override is kept, and the token survives it', () => {
  const dir = tmp()
  const first = ensureHubSettings(dir)
  const moved = ensureHubSettings(dir, { port: 7999, host: '127.0.0.1' })
  assert.strictEqual(moved.settings.token, first.settings.token)
  assert.deepStrictEqual([moved.settings.port, moved.settings.host], [7999, '127.0.0.1'])
  const read = readHubSettings(dir)
  assert.deepStrictEqual([read.settings.port, read.settings.host], [7999, '127.0.0.1'])
})

test('a settings file that cannot be read is kept, never minted over', () => {
  for (const content of ['{ not json', '{}', '[]', '{"token":"short"}', '']) {
    const dir = tmp()
    const file = path.join(dir, SETTINGS_FILE)
    fs.writeFileSync(file, content)
    const ensured = ensureHubSettings(dir)
    assert.strictEqual(ensured.ok, false, JSON.stringify(content))
    assert.match(ensured.reason, /cannot be read/)
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), content, 'the file is untouched')
    assert.strictEqual(rotateHubToken(dir).ok, false, 'rotate refuses it too')
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), content)
  }
})

// The stays-silent pair: a healthy but unusual file is not called corrupt.
test('a healthy settings file with extra or missing keys is read, not refused', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, SETTINGS_FILE), JSON.stringify({ token: TOKEN, somethingNewer: true }))
  const read = readHubSettings(dir)
  assert.strictEqual(read.corrupt, false)
  // A file from before the tailnet door gets the default door, not a refusal.
  assert.deepStrictEqual(read.settings, { token: TOKEN, port: DEFAULT_PORT, host: '0.0.0.0', tailnetPort: DEFAULT_PORT + 1 })
  assert.strictEqual(ensureHubSettings(dir).settings.token, TOKEN)
})

test('no settings file at all is absent, not corrupt', () => {
  const read = readHubSettings(tmp())
  assert.deepStrictEqual([read.present, read.corrupt, read.settings], [false, false, null])
})

test('rotate replaces the token and keeps the port and host', () => {
  const dir = tmp()
  const first = ensureHubSettings(dir, { port: 7998, host: '127.0.0.1' })
  const rotated = rotateHubToken(dir)
  assert.strictEqual(rotated.ok, true)
  assert.notStrictEqual(rotated.settings.token, first.settings.token)
  assert.deepStrictEqual([rotated.settings.port, rotated.settings.host], [7998, '127.0.0.1'])
})

// --- the tiers ---------------------------------------------------------------------

const isTailnet = (a) => a.startsWith('100.')

test('three tiers, always all three, in order', () => {
  const settings = { token: TOKEN, port: 7790, host: '0.0.0.0' }
  const tiers = hubTiers({ settings, addresses: ['192.168.0.9', '100.100.1.1'], isTailnet })
  assert.deepStrictEqual(
    tiers.map((t) => [t.tier, t.url]),
    [
      ['local', `http://127.0.0.1:7790/${TOKEN}/`],
      ['network', `http://192.168.0.9:7790/${TOKEN}/`],
      ['remote', `http://100.100.1.1:7790/${TOKEN}/`],
    ],
  )
  assert.match(formatTiers(tiers)[2], /\(tailnet\)$/)
})

test('a tier that is off keeps its line and says why', () => {
  const loop = hubTiers({ settings: { token: TOKEN, port: 7790, host: '127.0.0.1' }, addresses: ['192.168.0.9'], isTailnet })
  assert.deepStrictEqual(loop.map((t) => t.tier), ['local', 'network', 'remote'])
  assert.match(loop[1].note, /--host 0\.0\.0\.0 turns it on/)
  assert.match(loop[2].note, /--host 0\.0\.0\.0 turns it on/)

  const bare = hubTiers({ settings: { token: TOKEN, port: 7790, host: '0.0.0.0' }, addresses: [], isTailnet })
  assert.strictEqual(bare[1].note, 'no network address on this machine')
  assert.strictEqual(bare[2].note, 'no tailnet address on this machine')
  assert.strictEqual(formatTiers(bare).length, 3)
})

// --- the server --------------------------------------------------------------------

test('the page answers behind the token and nothing answers in front of it', async () => {
  const server = createHubServer({ token: TOKEN, render: () => '<p>hub</p>' })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const ok = await request(port, `/${TOKEN}/`)
    assert.strictEqual(ok.status, 200)
    assert.strictEqual(ok.body, '<p>hub</p>')
    assert.strictEqual(ok.headers['cache-control'], 'no-store')
    assert.strictEqual((await request(port, '/')).status, 404)
    assert.strictEqual((await request(port, '/nope/')).status, 404)
    const head = await request(port, `/${TOKEN}/`, 'HEAD')
    assert.deepStrictEqual([head.status, head.body], [200, ''])
  } finally {
    server.close()
  }
})

test('every write is refused, on any path', async () => {
  let rendered = 0
  const server = createHubServer({ token: TOKEN, render: () => String((rendered += 1)) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const p of [`/${TOKEN}/`, `/${TOKEN}/feat-x`, `/${TOKEN}/_forward/a/b`]) {
        const res = await request(port, p, method)
        assert.strictEqual(res.status, 405, `${method} ${p}`)
        assert.strictEqual(res.headers.allow, 'GET, HEAD')
      }
      assert.strictEqual((await request(port, '/wrong/', method)).status, 404, `${method} without the token`)
    }
    assert.strictEqual(rendered, 0, 'a refused write renders nothing')
  } finally {
    server.close()
  }
})

test('a render that throws answers 500 and the server stays up', async () => {
  let fail = true
  const server = createHubServer({
    token: TOKEN,
    render: async () => {
      if (fail) throw new Error('board unreadable')
      return 'ok'
    },
  })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const bad = await request(port, `/${TOKEN}/`)
    assert.strictEqual(bad.status, 500)
    assert.match(bad.body, /board unreadable/)
    fail = false
    assert.strictEqual((await request(port, `/${TOKEN}/`)).status, 200)
  } finally {
    server.close()
  }
})

// --- the command -------------------------------------------------------------------

test('the URL is the same after a stop and a start, and changes on rotate', async () => {
  const dir = tmp()
  const port = await freePort()
  const run = async (...args) => {
    const out = sink()
    const code = await hubCommand([...args, '--state-dir', dir], { out, addresses: [], env: {}, procEnv: { SKITTERSPEC_HUB_NO_READS: '1' } })
    return { code, text: out.text() }
  }
  try {
    const started = await run('start', '--port', String(port), '--host', '127.0.0.1')
    assert.strictEqual(started.code, 0, started.text)
    assert.match(started.text, /^skitterspec hub: started \(pid \d+\)/)
    const first = localUrl(started.text)
    assert.match(first, new RegExp(`^http://127\\.0\\.0\\.1:${port}/[0-9a-f]{32}/$`))
    assert.strictEqual((await request(port, new URL(first).pathname)).status, 200)
    assert.strictEqual((await request(port, new URL(first).pathname, 'POST')).status, 405)

    const again = await run('start')
    assert.match(again.text, /already running/)
    assert.strictEqual(localUrl(again.text), first)

    const stopped = await run('stop')
    assert.match(stopped.text, /stopped \(pid \d+\)/)
    const idle = await run('url')
    assert.match(idle.text, /not running/)
    assert.strictEqual(localUrl(idle.text), first, 'the link is known while it is down')

    const restarted = await run('start')
    assert.strictEqual(restarted.code, 0, restarted.text)
    assert.strictEqual(localUrl(restarted.text), first, 'the link survives a restart')
    assert.strictEqual((await request(port, new URL(first).pathname)).status, 200)

    const rotated = await run('rotate')
    assert.strictEqual(rotated.code, 0, rotated.text)
    const second = localUrl(rotated.text)
    assert.notStrictEqual(second, first)
    assert.strictEqual((await request(port, new URL(second).pathname)).status, 200)
    assert.strictEqual((await request(port, new URL(first).pathname)).status, 404, 'the old link is dead')

    const status = await run('status', '--json')
    const parsed = JSON.parse(status.text)
    assert.strictEqual(parsed.running, true)
    assert.deepStrictEqual(parsed.tiers.map((t) => t.tier), ['local', 'network', 'remote'])
  } finally {
    await run('stop')
  }
})

test('start refuses a corrupt settings file and writes nothing', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, SETTINGS_FILE), '{ not json')
  const out = sink()
  const code = await hubCommand(['start', '--state-dir', dir], { out, addresses: [], env: {} })
  assert.strictEqual(code, 1)
  assert.match(out.text(), /cannot be read/)
  assert.strictEqual(fs.readFileSync(path.join(dir, SETTINGS_FILE), 'utf-8'), '{ not json')
  assert.strictEqual(fs.existsSync(path.join(dir, 'hub.pid')), false)
})

test('start refuses a port something else holds', async () => {
  const dir = tmp()
  const squatter = net.createServer()
  await new Promise((r) => squatter.listen(0, '127.0.0.1', r))
  try {
    const out = sink()
    const code = await hubCommand(['start', '--port', String(squatter.address().port), '--host', '127.0.0.1', '--state-dir', dir], { out, addresses: [], env: {} })
    assert.strictEqual(code, 1)
    assert.match(out.text(), /is in use/)
  } finally {
    squatter.close()
  }
})

test('status before any start says so and exits 0; an unknown verb prints usage', async () => {
  const out = sink()
  assert.strictEqual(await hubCommand(['status', '--state-dir', tmp()], { out, addresses: [], env: {} }), 0)
  assert.match(out.text(), /not started yet/)
  const bad = sink()
  assert.strictEqual(await hubCommand(['explode'], { out: bad, env: {} }), 1)
  assert.match(bad.text(), /^Usage: skitterspec hub/)
  const port = sink()
  assert.strictEqual(await hubCommand(['start', '--port', 'eighty', '--state-dir', tmp()], { out: port, env: {} }), 1)
  assert.match(port.text(), /--port wants a number/)
})

test('with a verdict sender, every write but the verdict route is still refused (feat-hub-verdicts)', async () => {
  let asked = 0
  const verdict = async () => {
    asked += 1
    return { ok: true, code: '123456' }
  }
  const server = createHubServer({ token: TOKEN, render: () => 'page', verdict })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const p of [`/${TOKEN}/`, `/${TOKEN}/feat-x`, `/${TOKEN}/_forward/a`, `/${TOKEN}/_forward/a/b/c`, `/${TOKEN}/_day`]) {
        const res = await request(port, p, method)
        assert.strictEqual(res.status, 405, `${method} ${p}`)
      }
      if (method !== 'POST') assert.strictEqual((await request(port, `/${TOKEN}/_forward/a/b`, method)).status, 405, `${method} to the verdict route`)
    }
    assert.strictEqual(asked, 0, 'nothing but a POST to the verdict route reaches the sender')
    assert.strictEqual((await request(port, `/${TOKEN}/_forward/a/b`, 'POST')).status, 303)
    assert.strictEqual(asked, 1)
  } finally {
    server.close()
  }
})
