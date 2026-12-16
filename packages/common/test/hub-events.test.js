'use strict'

/**
 * Live events (feat-hub-live-updates phase 1): a host sends `roster`, `specs`
 * and `needs` on its `/events` when they change, and the hub fans them out to
 * every browser on its `/_events`, behind the read token.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { createHost, signatureOf, sseFrame } = require('../src/host/server.js')
const { createEventHub, sseParser, listHosts } = require('../src/hub/events.js')
const { createHubServer, routeFor, fragmentOf } = require('../src/hub/server.js')

const TOKEN = 'a'.repeat(32)
const agent = (spec, state, extra = {}) => ({ session: 's1', name: 'SKS 1', spec, state, ...extra })

function hostAt(opts = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hostevents-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c0ntrol', engine: '/e.js' }))
  const host = createHost(stateDir, { exec: async () => ({ stdout: '{}' }), hubDir: stateDir, scanFoldersImpl: () => [], scanBranchesImpl: () => [], ...opts })
  return { stateDir, host, cleanup: () => (host.close(), fs.rmSync(stateDir, { recursive: true, force: true })) }
}

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const shut = (server) => new Promise((r) => (server.closeAllConnections && server.closeAllConnections(), server.close(() => r())))

/** Opens an event stream; collects `{ type, data }` and the raw text. */
function subscribe(port, route, headers = {}) {
  const got = { events: [], raw: '', status: null }
  const waiters = []
  const check = () => {
    for (const w of [...waiters]) if (w.pred(got.events)) (waiters.splice(waiters.indexOf(w), 1), w.resolve())
  }
  const req = http.get({ host: '127.0.0.1', port, path: route, headers }, (res) => {
    got.status = res.statusCode
    res.setEncoding('utf8')
    const push = sseParser((type, data) => {
      got.events.push({ type, data: JSON.parse(data) })
      check()
    })
    res.on('data', (d) => {
      got.raw += d
      push(d)
    })
    res.on('end', () => check())
    if (got.onStatus) got.onStatus()
  })
  req.on('error', () => {})
  got.close = () => req.destroy()
  got.until = (pred, ms = 2000) =>
    new Promise((resolve, reject) => {
      if (pred(got.events)) return resolve()
      const t = setTimeout(() => reject(new Error(`no matching event within ${ms}ms; got ${JSON.stringify(got.events.map((e) => e.type))}`)), ms)
      waiters.push({ pred, resolve: () => (clearTimeout(t), resolve()) })
    })
  got.status_ = () => new Promise((r) => (got.status !== null ? r(got.status) : (got.onStatus = () => r(got.status))))
  return got
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── the host ───────────────────────────────────────────────────────────────

test('a host sends the current state at once, then a change in under 2s', async () => {
  let state = 'working'
  const h = hostAt({ readRosterImpl: () => ({ ok: true, agents: [agent('feat-x', state)] }) })
  const server = http.createServer(h.host.handler)
  const port = await listen(server)
  try {
    await h.host.refresh()
    const s = subscribe(port, '/events', { 'x-skitterspec-host': 'c0ntrol' })
    await s.until((ev) => ['roster', 'specs', 'needs'].every((t) => ev.some((e) => e.type === t)))
    assert.strictEqual(s.events.find((e) => e.type === 'roster').data.agents[0].state, 'working')
    state = 'idle'
    const started = Date.now()
    await h.host.refresh()
    await s.until((ev) => ev.some((e) => e.type === 'roster' && e.data.agents[0].state === 'idle'))
    assert.ok(Date.now() - started < 2000)
    s.close()
  } finally {
    await shut(server)
    h.cleanup()
  }
})

test('a host sends nothing when a read changes only ages and times', async () => {
  let age = 1
  const h = hostAt({ readRosterImpl: () => ({ ok: true, agents: [agent('feat-x', 'working', { ageMs: (age += 1000) })] }) })
  const server = http.createServer(h.host.handler)
  const port = await listen(server)
  try {
    await h.host.refresh()
    const s = subscribe(port, '/events', { 'x-skitterspec-host': 'c0ntrol' })
    await s.until((ev) => ev.some((e) => e.type === 'roster'))
    const before = s.events.length
    await h.host.refresh()
    await h.host.refresh()
    await sleep(100)
    assert.strictEqual(s.events.length, before, 'no event for a change nobody would see')
    s.close()
  } finally {
    await shut(server)
    h.cleanup()
  }
})

test('a host refuses its event stream without the control secret', async () => {
  const h = hostAt({ readRosterImpl: () => ({ ok: true, agents: [] }) })
  const server = http.createServer(h.host.handler)
  const port = await listen(server)
  try {
    const s = subscribe(port, '/events', { 'x-skitterspec-host': 'wrong' })
    assert.strictEqual(await s.status_(), 403)
    s.close()
  } finally {
    await shut(server)
    h.cleanup()
  }
})

test('a need appearing is sent as a needs event', async () => {
  let armed = false
  let clock = Date.parse('2026-12-10T10:00:00Z')
  const h = hostAt({
    now: () => new Date(clock),
    exec: async (args) => (args[2] === 'gate' && armed ? { stdout: JSON.stringify({ state: 'armed', armedAt: '2026-12-10T10:00:00Z' }) } : { stdout: '{}' }),
    readRosterImpl: () => ({ ok: true, agents: [agent('feat-x', 'idle')] }),
  })
  const server = http.createServer(h.host.handler)
  const port = await listen(server)
  try {
    await h.host.refresh()
    const s = subscribe(port, '/events', { 'x-skitterspec-host': 'c0ntrol' })
    await s.until((ev) => ev.some((e) => e.type === 'needs'))
    assert.deepStrictEqual(s.events.find((e) => e.type === 'needs').data.needs, {})
    armed = true
    clock += 60_000 // past the needs cache, as a change under .spec-env/reviews clears it
    await h.host.refresh()
    await s.until((ev) => ev.some((e) => e.type === 'needs' && e.data.needs['feat-x']))
    assert.deepStrictEqual(s.events.filter((e) => e.type === 'needs').pop().data.needs['feat-x'], { kind: 'review', since: '2026-12-10T10:00:00Z' })
    s.close()
  } finally {
    await shut(server)
    h.cleanup()
  }
})

test('the signature leaves out read times and ages, and nothing else', () => {
  const a = { ok: true, why: null, at: '1', agents: [{ session: 's', state: 'working', ageMs: 1 }] }
  const b = { ok: true, why: null, at: '2', agents: [{ session: 's', state: 'working', ageMs: 9 }] }
  const c = { ok: true, why: null, at: '2', agents: [{ session: 's', state: 'idle', ageMs: 9 }] }
  assert.strictEqual(signatureOf('roster', a), signatureOf('roster', b))
  assert.notStrictEqual(signatureOf('roster', a), signatureOf('roster', c))
  assert.strictEqual(signatureOf('specs', { at: '1', specs: [] }), signatureOf('specs', { at: '2', specs: [] }))
})

test('the parser reads events across chunks and skips keep-alives', () => {
  const got = []
  const push = sseParser((type, data) => got.push([type, data]))
  const frame = sseFrame('roster', { a: 1 })
  push(': keep-alive\n\n' + frame.slice(0, 7))
  assert.deepStrictEqual(got, [])
  push(frame.slice(7) + 'data: plain\r\n\r\n')
  assert.deepStrictEqual(got, [
    ['roster', '{"a":1}'],
    ['message', 'plain'],
  ])
})

// ── the hub ────────────────────────────────────────────────────────────────

async function hubWith(discover, opts = {}) {
  const events = createEventHub({ discover, rescanMs: 50, retryMs: 50, ...opts })
  const server = createHubServer({ token: TOKEN, events, render: async () => '<main><section data-live="now"><p>hi</p><section>inner</section></section></main>' })
  const port = await listen(server)
  return { events, server, port, close: async () => (events.close(), await shut(server)) }
}

test('the hub fans a host event out to its browsers, tagged with the project, in under 2s', async () => {
  let state = 'working'
  const h = hostAt({ readRosterImpl: () => ({ ok: true, agents: [agent('feat-x', state)] }) })
  const hostServer = http.createServer(h.host.handler)
  const hostPort = await listen(hostServer)
  await h.host.refresh()
  const hub = await hubWith(() => [{ project: h.stateDir, port: hostPort, control: 'c0ntrol' }])
  try {
    const one = subscribe(hub.port, `/${TOKEN}/_events`)
    const two = subscribe(hub.port, `/${TOKEN}/_events`)
    for (const b of [one, two]) await b.until((ev) => ev.some((e) => e.type === 'roster'))
    assert.strictEqual(one.events.find((e) => e.type === 'roster').data.repo, h.stateDir)
    state = 'idle'
    const started = Date.now()
    await h.host.refresh()
    for (const b of [one, two]) await b.until((ev) => ev.some((e) => e.type === 'roster' && e.data.agents[0].state === 'idle'))
    assert.ok(Date.now() - started < 2000)
    one.close()
    two.close()
  } finally {
    await hub.close()
    await shut(hostServer)
    h.cleanup()
  }
})

test('the hub refuses its event stream without the read token', async () => {
  const hub = await hubWith(() => [])
  try {
    const s = subscribe(hub.port, `/${'b'.repeat(32)}/_events`)
    assert.strictEqual(await s.status_(), 404)
    s.close()
    assert.deepStrictEqual(routeFor(`/${TOKEN}/_events`, { token: TOKEN }), { kind: 'events' })
    assert.deepStrictEqual(routeFor(`/${TOKEN}/_events`, { token: TOKEN, method: 'POST' }), { kind: 'method' })
  } finally {
    await hub.close()
  }
})

test('a host whose stream drops is subscribed to again', async () => {
  let connects = 0
  const fake = http.createServer((req, res) => {
    connects += 1
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(sseFrame('roster', { n: connects }))
    if (connects === 1) res.end() // the first stream drops at once
  })
  const port = await listen(fake)
  const hub = await hubWith(() => [{ project: '/p', port, control: 'x' }])
  try {
    const s = subscribe(hub.port, `/${TOKEN}/_events`)
    await s.until((ev) => ev.some((e) => e.data.n === 2))
    assert.ok(connects >= 2)
    s.close()
  } finally {
    await hub.close()
    await shut(fake)
  }
})

test('a hub with no host sends no events and stays quiet', async () => {
  const hub = await hubWith(() => [])
  try {
    const s = subscribe(hub.port, `/${TOKEN}/_events`)
    assert.strictEqual(await s.status_(), 200)
    await sleep(200)
    assert.deepStrictEqual(s.events, [])
    assert.ok(!/^event:/m.test(s.raw))
    assert.strictEqual(hub.events.subs.size, 0)
    s.close()
  } finally {
    await hub.close()
  }
})

test('the hub holds no host stream once its last browser leaves', async () => {
  const fake = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': hi\n\n'))
  const port = await listen(fake)
  const hub = await hubWith(() => [{ project: '/p', port, control: 'x' }])
  try {
    const s = subscribe(hub.port, `/${TOKEN}/_events`)
    await s.status_()
    await sleep(50)
    assert.strictEqual(hub.events.subs.size, 1)
    s.close()
    await sleep(100)
    assert.strictEqual(hub.events.subs.size, 0)
  } finally {
    await hub.close()
    await shut(fake)
  }
})

test('the hub serves one section of a page as a fragment', async () => {
  const hub = await hubWith(() => [])
  try {
    const get = (p) => new Promise((r) => http.get({ host: '127.0.0.1', port: hub.port, path: p }, (res) => {
      let t = ''
      res.on('data', (d) => (t += d))
      res.on('end', () => r({ status: res.statusCode, text: t }))
    }))
    const ok = await get(`/${TOKEN}/_fragment/now`)
    assert.strictEqual(ok.status, 200)
    assert.strictEqual(ok.text, '<section data-live="now"><p>hi</p><section>inner</section></section>')
    assert.strictEqual((await get(`/${TOKEN}/_fragment/nope`)).status, 404)
    assert.strictEqual((await get(`/${'b'.repeat(32)}/_fragment/now`)).status, 404)
  } finally {
    await hub.close()
  }
  assert.deepStrictEqual(routeFor(`/${TOKEN}/_fragment/k?only=parked`, { token: TOKEN }), { kind: 'fragment', key: 'k', view: 'home', only: 'parked' }, 'drawn with the query its page has')
  assert.strictEqual(fragmentOf('<div data-live="x"><div>', 'x'), null, 'an unbalanced section is no fragment')
})

test('listHosts counts a host only while its pid is alive', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hostroot-'))
  try {
    for (const [name, pid] of [
      ['up', 111],
      ['down', 222],
    ]) {
      fs.mkdirSync(path.join(root, name))
      fs.writeFileSync(path.join(root, name, 'host.json'), JSON.stringify({ project: `/${name}`, port: 1, control: 'c' }))
      fs.writeFileSync(path.join(root, name, 'host.pid'), String(pid))
    }
    fs.mkdirSync(path.join(root, 'empty'))
    assert.deepStrictEqual(listHosts({ root, alive: (pid) => pid === 111 }), [{ project: '/up', port: 1, control: 'c' }])
    assert.deepStrictEqual(listHosts({ root: path.join(root, 'missing') }), [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
