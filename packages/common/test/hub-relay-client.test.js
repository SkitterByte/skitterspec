'use strict'

// feat-hosted-hub-relay-reach-the phase 2: the hub's side of the relay.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { createRelayClient, startRelayClient, readRelayStatus, filterModel } = require('../src/hub/relay-client.js')
const { readRelayConfig, writeRelayKey, checkUrl, checkEnvName, optedIn } = require('../src/hub/relay-config.js')
const { createEventHub } = require('../src/hub/events.js')
const { writeSetting } = require('../src/settings/write.js')
const { resolveEntry } = require('../src/settings/resolve.js')
const { findEntry } = require('../src/settings/registry.js')

// A fixed test value, not a credential.
const HUB_KEY = 'relay-test-key-0123456789'
const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-relay-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}

/** A checkout whose env.config.json says `hub.relay` (or has none). */
function repo(t, relay) {
  const d = tmp(t)
  if (relay !== undefined) {
    fs.mkdirSync(path.join(d, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(d, 'specs', '.core', 'env.config.json'), JSON.stringify({ hub: { relay } }))
  }
  return d
}

/** A hub model as hubRenderer's modelFor leaves it, with every local field filled. */
function hubModel({ open, closed }) {
  const row = (project, repoDir, spec, group) => ({
    project, repo: repoDir, spec, group, verb: 'verdict', type: group === 'needsYou' ? 'review' : null,
    text: `${spec} text`, sentence: `${spec} waits`, start: `cd ${repoDir} && claude "/spec-resume ${spec}"`,
    worktree: path.join(repoDir, '..', `${spec}-wt`), product: null, on: null, questions: [], questionsUnreadable: false,
    turn: null, verdicts: ['commit'], url: 'http://127.0.0.1:7760/tok/' + spec, served: true, serverDown: false,
    drive: { action: '/0123456789abcdef0123456789abcdef/_drive/x' }, pressId: 'hub-abc', manual: null,
    hosted: { target: spec, verb: 'next', state: 'working', wait: null, sessionId: 'sess-secret-id' },
  })
  const a = row('open-proj', open, 'feat-open', 'needsYou')
  const b = row('closed-proj', closed, 'feat-closed', 'needsYou')
  const c = row('closed-proj', closed, 'feat-closed-run', 'running')
  const agent = { session: 'sess-1', name: 'SKS 1', project: 'open-proj', cwd: a.worktree, state: 'working', at: '2026-12-11T12:00:00Z', ageMs: 1, asOf: '2026-12-11T12:00:00Z', remote: false, machine: null, proven: 'yes', bound: 'feat-open', repo: open, tool: { name: 'Bash' }, spec: 'feat-open', row: a }
  a.agent = agent
  const agent2 = { ...agent, session: 'sess-2', project: 'closed-proj', cwd: closed, repo: closed, spec: 'feat-closed', row: b }
  b.agent = agent2
  return {
    readAt: '2026-12-11T12:00:00.000Z', ok: true, reason: null,
    groups: { needsYou: [a, b], running: [c], inProgress: [], parked: [], done: [], backlog: [] },
    projects: [{ name: 'open-proj', rows: [a] }, { name: 'closed-proj', rows: [b, c] }],
    cannotTell: [{ project: 'closed-proj', reason: 'closed reason' }, { project: 'nameless', reason: 'x' }],
    checksUnreadable: '/Users/someone/.skitterspec/hub/checks.json', agentsUnreadable: null,
    agents: [agent, agent2], limits: { five: 1 },
  }
}

/** A stand-in relay: records every PUT; `answer` decides the status. */
async function fakeRelay(t, { answer = () => 200 } = {}) {
  const got = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null })
      res.writeHead(answer(got.length), { 'content-type': 'application/json' })
      res.end('{}')
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}`, got }
}

const until = async (cond, ms = 2000) => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 10))
  }
}

test('a project not opted in is absent from the request body, name and all', async (t) => {
  const open = repo(t, true)
  const closed = repo(t, false)
  const relay = await fakeRelay(t)
  const client = createRelayClient({ url: relay.url, secret: HUB_KEY, machine: { id: 'mac-1', label: 'Laptop' }, getModel: async () => hubModel({ open, closed }), heartbeatMs: 60_000 })
  t.after(() => client.stop())
  await client.tick()
  assert.equal(relay.got.length, 1)
  const sent = relay.got[0]
  assert.equal(sent.method, 'PUT')
  assert.equal(sent.url, '/api/machines/mac-1/snapshot')
  assert.equal(sent.auth, `Bearer ${HUB_KEY}`)
  const text = JSON.stringify(sent.body)
  assert.ok(!text.includes('closed-proj'), 'a project not opted in was named')
  assert.ok(!text.includes('feat-closed'), 'a row of a project not opted in was sent')
  assert.ok(!text.includes('closed reason'))
  assert.deepEqual(sent.body.model.groups.needsYou.map((r) => r.spec), ['feat-open'])
  assert.deepEqual(sent.body.model.groups.running, [])
  assert.deepEqual(sent.body.model.projects.map((p) => p.name), ['open-proj'])
  assert.deepEqual(sent.body.machine, { id: 'mac-1', label: 'Laptop' })
  assert.deepEqual(client.status().projects, ['open-proj'])
})

test('no local path, start command, drive address or session id leaves the machine', async (t) => {
  const open = repo(t, true)
  const closed = repo(t, false)
  const out = filterModel(hubModel({ open, closed }), optedIn)
  const text = JSON.stringify(out)
  assert.ok(!text.includes(open), 'a checkout path was sent')
  assert.ok(!text.includes('/Users/'), 'a home path was sent')
  assert.ok(!text.includes('_drive'), "the hub's drive address (its token) was sent")
  assert.ok(!text.includes('sess-'), 'a session id was sent')
  assert.ok(!text.includes('7760'), "a project server's address was sent")
  assert.ok(!text.includes('claude "/spec-resume'), 'a start command was sent')
  const row = out.groups.needsYou[0]
  assert.equal(row.served, false)
  assert.equal(row.url, null)
  assert.equal(row.agent.name, 'SKS 1')
  assert.deepEqual(row.hosted, { verb: 'next', state: 'working', wait: null })
  assert.equal(out.agents.length, 1)
  assert.equal(out.limits, undefined)
})

test('a board that could not be read is sent as cannot-tell, with no reason from the machine', () => {
  const out = filterModel({ readAt: '2026-12-11T12:00:00Z', ok: false, reason: 'cannot read /Users/me/code/secret-proj' }, optedIn)
  assert.equal(out.ok, false)
  assert.ok(!JSON.stringify(out).includes('secret-proj'))
})

test('only a literal true opts a project in', (t) => {
  assert.equal(optedIn(repo(t, true)), true)
  assert.equal(optedIn(repo(t, 'true')), false)
  assert.equal(optedIn(repo(t, 1)), false)
  assert.equal(optedIn(repo(t, false)), false)
  assert.equal(optedIn(repo(t)), false)
  assert.equal(optedIn(null), false)
  const torn = repo(t)
  fs.mkdirSync(path.join(torn, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(torn, 'specs', '.core', 'env.config.json'), '{ torn')
  assert.equal(optedIn(torn), false)
})

test('a push follows a change', async (t) => {
  const open = repo(t, true)
  const relay = await fakeRelay(t)
  let n = 0
  const client = createRelayClient({ url: relay.url, secret: HUB_KEY, machine: { id: 'm' }, getModel: async () => hubModel({ open, closed: repo(t, false) }), heartbeatMs: 60_000, debounceMs: 5, onStatus: () => (n += 1) })
  t.after(() => client.stop())
  client.start()
  await until(() => relay.got.length === 1)
  client.changed()
  await until(() => relay.got.length === 2)
  assert.equal(relay.got.length, 2)
})

test('the heartbeat pushes with no change', async (t) => {
  const open = repo(t, true)
  const relay = await fakeRelay(t)
  const client = createRelayClient({ url: relay.url, secret: HUB_KEY, machine: { id: 'm' }, getModel: async () => hubModel({ open, closed: repo(t, false) }), heartbeatMs: 30 })
  t.after(() => client.stop())
  client.start()
  await until(() => relay.got.length >= 3)
})

test('a relay that is down backs off, logs once, and the hub keeps serving', async (t) => {
  const open = repo(t, true)
  const relay = await fakeRelay(t, { answer: (n) => (n <= 3 ? 503 : 200) })
  const lines = []
  const client = createRelayClient({
    url: relay.url, secret: HUB_KEY, machine: { id: 'm' }, getModel: async () => hubModel({ open, closed: repo(t, false) }),
    heartbeatMs: 60_000, firstBackoffMs: 10_000, maxBackoffMs: 40_000, log: (l) => lines.push(l),
  })
  t.after(() => client.stop())
  // Three failures in a row: one line for the change of state, none per retry.
  // Backoffs are long here, so only these ticks push.
  for (let i = 0; i < 3; i += 1) await client.tick()
  assert.equal(client.status().state, 'failing')
  assert.match(client.status().lastError, /503/)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /cannot push/)
  // A change while failing does not jump the backoff.
  const seen = relay.got.length
  client.changed()
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(relay.got.length, seen)
  // The hub's own work is not held: a push is never awaited by a request.
  await client.tick()
  assert.equal(client.status().state, 'ok')
  assert.equal(lines.length, 2)
  assert.match(lines[1], /pushing to/)
})

test('a relay that refuses connections is a failure, never a throw', async (t) => {
  const client = createRelayClient({ url: 'http://127.0.0.1:9', secret: HUB_KEY, machine: { id: 'm' }, getModel: async () => ({ ok: false }), heartbeatMs: 60_000 })
  t.after(() => client.stop())
  await client.tick()
  assert.equal(client.status().state, 'failing')
})

test('a missing secret variable starts nothing, and says so once', async (t) => {
  const dir = tmp(t)
  writeRelayKey(dir, 'url', 'https://relay.example.com')
  const lines = []
  let fetched = 0
  const out = startRelayClient({ stateDir: dir, env: {}, readStored: () => ({ value: null }), getModel: async () => ({}), log: (l) => lines.push(l), fetchImpl: async () => { fetched += 1 }, machineOf: () => ({ id: 'm' }) })
  assert.equal(out.client, null)
  assert.match(out.why, /SKITTERSPEC_RELAY_SECRET is not set/)
  assert.equal(lines.length, 1)
  assert.equal(fetched, 0)
  const st = readRelayStatus(dir)
  assert.equal(st.status.state, 'off')
})

test('no relay configured starts nothing and says nothing', (t) => {
  const dir = tmp(t)
  const lines = []
  const out = startRelayClient({ stateDir: dir, env: { SKITTERSPEC_RELAY_SECRET: HUB_KEY }, readStored: () => ({ value: null }), getModel: async () => ({}), log: (l) => lines.push(l) })
  assert.equal(out.client, null)
  assert.deepEqual(lines, [])
  assert.equal(readRelayStatus(dir).present, false)
})

test('a relay.json that will not parse starts nothing and is not written over', (t) => {
  const dir = tmp(t)
  fs.writeFileSync(path.join(dir, 'relay.json'), '{ torn')
  const lines = []
  const out = startRelayClient({ stateDir: dir, env: { SKITTERSPEC_RELAY_SECRET: HUB_KEY }, readStored: () => ({ value: null }), getModel: async () => ({}), log: (l) => lines.push(l) })
  assert.equal(out.client, null)
  assert.equal(lines.length, 1)
  const w = writeRelayKey(dir, 'url', 'https://relay.example.com')
  assert.equal(w.ok, false)
  assert.equal(fs.readFileSync(path.join(dir, 'relay.json'), 'utf-8'), '{ torn')
})

test('a configured relay with its variable set starts and reports ok', async (t) => {
  const dir = tmp(t)
  const relay = await fakeRelay(t)
  writeRelayKey(dir, 'url', relay.url)
  writeRelayKey(dir, 'secretEnv', 'MY_RELAY_VAR')
  const open = repo(t, true)
  const out = startRelayClient({ stateDir: dir, env: { MY_RELAY_VAR: HUB_KEY }, getModel: async () => hubModel({ open, closed: repo(t, false) }), machineOf: () => ({ id: 'mac-9', label: 'Studio' }), heartbeatMs: 60_000 })
  t.after(() => out.client && out.client.stop())
  await until(() => relay.got.length === 1)
  assert.equal(relay.got[0].auth, `Bearer ${HUB_KEY}`)
  await until(() => {
    const st = readRelayStatus(dir).status
    return st && st.state === 'ok'
  })
  const st = readRelayStatus(dir).status
  assert.deepEqual(st.projects, ['open-proj'])
  assert.ok(!JSON.stringify(st).includes(HUB_KEY), 'the status file holds the secret')
})

test('relay.url takes https, or http to loopback only; secretEnv takes a name only', () => {
  assert.equal(checkUrl('https://relay.example.com/').value, 'https://relay.example.com')
  assert.equal(checkUrl('http://127.0.0.1:8080').ok, true)
  assert.equal(checkUrl('http://relay.example.com').ok, false)
  assert.equal(checkUrl('not a url').ok, false)
  // Typed without a scheme: http for this machine, https for anywhere else.
  assert.equal(checkUrl('127.0.0.1:7792').value, 'http://127.0.0.1:7792')
  assert.equal(checkUrl('localhost:7792').value, 'http://localhost:7792')
  assert.equal(checkUrl('relay.example.com:8443').value, 'https://relay.example.com:8443')
  assert.equal(checkEnvName('MY_VAR').ok, true)
  assert.equal(checkEnvName('has spaces in it').ok, false)
})

test('the settings write and read relay.json through the registry', (t) => {
  const dir = tmp(t)
  const ctx = { hubDir: dir }
  assert.equal(resolveEntry(findEntry('relay.secretEnv'), ctx).value, 'SKITTERSPEC_RELAY_SECRET')
  assert.equal(resolveEntry(findEntry('relay.url'), ctx).source, 'unset')
  assert.equal(writeSetting('relay.url', 'http://relay.example.com', {}, ctx).ok, false)
  assert.equal(writeSetting('relay.url', 'https://relay.example.com', {}, ctx).ok, true)
  assert.equal(writeSetting('relay.secretEnv', 'MY_RELAY_VAR', {}, ctx).ok, true)
  assert.deepEqual(readRelayConfig(dir).config, { url: 'https://relay.example.com', secretEnv: 'MY_RELAY_VAR', secretEnvSet: true, publicUrl: null })
  assert.deepEqual(resolveEntry(findEntry('relay.url'), ctx), { value: 'https://relay.example.com', source: 'this machine' })
  assert.equal(writeSetting('relay.url', null, { unset: true }, ctx).ok, true)
  assert.equal(readRelayConfig(dir).config.url, null)
})

test('a retained event hub subscribes with no browser connected, and lets go', async () => {
  let scans = 0
  const events = createEventHub({ discover: () => ((scans += 1), []), rescanMs: 10 })
  assert.equal(scans, 0)
  const release = events.retain()
  assert.equal(scans, 1)
  await new Promise((r) => setTimeout(r, 35))
  assert.ok(scans >= 2)
  release()
  const after = scans
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(scans, after)
  events.close()
})
