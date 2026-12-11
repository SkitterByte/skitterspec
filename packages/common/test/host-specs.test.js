'use strict'

/**
 * The spec index and the host's `/agents` and `/specs` (feat-agent-liveness
 * phase 2). A spec is running only while a proven agent holds it; the folder
 * bucket alone never says so.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { specIndexOf, groupOf } = require('../src/host/roster.js')
const { createHost } = require('../src/host/server.js')
const { hostCommand } = require('../src/host/command.js')

const agent = (spec, state, name = 'SKS 1') => ({ session: name, name, spec, state })
const group = (specs, name) => specs.find((s) => s.name === name).group

test('an in-progress spec with no agent is no-agent, never running', () => {
  const specs = specIndexOf({ folders: [{ folder: 'feat-x', bucket: 'in-progress' }] })
  assert.strictEqual(group(specs, 'feat-x'), 'no-agent')
})

test('a spec held by a proven agent is running, whatever its folder says', () => {
  for (const state of ['working', 'idle', 'needs-you']) {
    assert.strictEqual(group(specIndexOf({ folders: [{ folder: 'feat-x', bucket: 'in-progress' }], roster: [agent('feat-x', state)] }), 'feat-x'), 'running', state)
  }
  // bound before the folder moved: the agent's word is newer
  assert.strictEqual(group(specIndexOf({ folders: [{ folder: 'feat-x', bucket: 'backlog' }], roster: [agent('feat-x', 'working')] }), 'feat-x'), 'running')
})

test('a spec held only by an agent nobody can vouch for is unconfirmed; by a gone one, no-agent', () => {
  const folders = [{ folder: 'feat-x', bucket: 'in-progress' }]
  assert.strictEqual(group(specIndexOf({ folders, roster: [agent('feat-x', 'cannot-tell')] }), 'feat-x'), 'unconfirmed')
  const gone = specIndexOf({ folders, roster: [agent('feat-x', 'gone')] })
  assert.strictEqual(group(gone, 'feat-x'), 'no-agent')
  assert.deepStrictEqual(gone[0].agents, [])
})

test('done and cancelled stay so, and backlog with no agent is backlog', () => {
  assert.strictEqual(groupOf('complete', [agent('x', 'working')]), 'done')
  assert.strictEqual(groupOf('cancelled', []), 'cancelled')
  assert.strictEqual(groupOf('backlog', []), 'backlog')
})

test('every spec in every bucket is listed, and a branch copy replaces the disk entry', () => {
  const specs = specIndexOf({
    folders: [
      { folder: 'a', bucket: 'backlog' },
      { folder: 'b', bucket: 'complete' },
      { folder: 'c', bucket: 'cancelled' },
      { folder: 'd', bucket: 'backlog' },
    ],
    branches: [
      { folder: 'd', bucket: 'in-progress', ref: 'refs/heads/feat/d' },
      { folder: 'e', bucket: 'backlog', ref: 'refs/remotes/origin/feat/e' },
    ],
  })
  assert.deepStrictEqual(specs.map((s) => [s.name, s.group, s.source]), [
    ['a', 'backlog', 'disk'],
    ['b', 'done', 'disk'],
    ['c', 'cancelled', 'disk'],
    ['d', 'no-agent', 'branch'],
    ['e', 'backlog', 'branch'],
  ])
})

// ── the daemon ─────────────────────────────────────────────────────────────

function hostAt(opts = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hostspecs-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c0ntrol', engine: '/e.js' }))
  const host = createHost(stateDir, { exec: async () => ({ stdout: '{}' }), hubDir: stateDir, ...opts })
  return { stateDir, host, cleanup: () => fs.rmSync(stateDir, { recursive: true, force: true }) }
}

function get(host, route, secret = 'c0ntrol') {
  return new Promise((resolve) => {
    const server = http.createServer(host.handler).listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      const started = Date.now()
      http
        .get({ host: '127.0.0.1', port, path: route, headers: { 'x-skitterspec-host': secret } }, (res) => {
          let text = ''
          res.on('data', (d) => (text += d))
          res.on('end', () => server.close(() => resolve({ status: res.statusCode, json: JSON.parse(text), ms: Date.now() - started })))
        })
        .end()
    })
  })
}

test('the host answers /agents and /specs from its cache, under a second', async () => {
  let reads = 0
  const h = hostAt({
    readRosterImpl: () => (reads++, { ok: true, agents: [agent('feat-x', 'working')] }),
    scanFoldersImpl: () => [
      { folder: 'feat-x', bucket: 'in-progress' },
      { folder: 'feat-y', bucket: 'in-progress' },
    ],
    scanBranchesImpl: () => [],
  })
  try {
    await h.host.refresh()
    const before = reads
    const a = await get(h.host, '/agents')
    assert.strictEqual(a.status, 200)
    assert.strictEqual(a.json.agents[0].state, 'working')
    const s = await get(h.host, '/specs')
    assert.deepStrictEqual(s.json.specs.map((x) => [x.name, x.group]), [
      ['feat-x', 'running'],
      ['feat-y', 'no-agent'],
    ])
    assert.strictEqual(reads, before, 'served from the cache, not re-read')
    assert.ok(a.ms < 1000 && s.ms < 1000)
    assert.strictEqual((await get(h.host, '/agents', 'wrong')).status, 403)
  } finally {
    h.cleanup()
  }
})

test('the host asks the engine for the needs of a held spec, and marks its agent', async () => {
  const asked = []
  const h = hostAt({
    exec: async (args) => {
      asked.push(args.join(' '))
      if (args[1] === 'review' && args[2] === 'gate') return { stdout: JSON.stringify({ state: 'armed', armedAt: '2026-12-10T10:00:00Z' }) }
      return { stdout: '{}' }
    },
    readRosterImpl: ({ needs }) => ({ ok: true, agents: [{ ...agent('feat-x', needs && needs.has('feat-x') ? 'needs-you' : 'idle'), need: needs ? needs.get('feat-x') || null : null }] }),
    scanFoldersImpl: () => [],
    scanBranchesImpl: () => [],
  })
  try {
    await h.host.refresh()
    assert.ok(asked.includes('spec-env review gate feat-x --json'))
    assert.strictEqual(h.host.agents().agents[0].state, 'needs-you')
    assert.deepStrictEqual(h.host.agents().agents[0].need, { kind: 'review', since: '2026-12-10T10:00:00Z' })
  } finally {
    h.cleanup()
  }
})

test('a refresh that cannot read the beats keeps the last good list and says why', async () => {
  let fail = false
  const h = hostAt({
    readRosterImpl: () => (fail ? { ok: false, why: 'EACCES' } : { ok: true, agents: [agent('feat-x', 'idle')] }),
    scanFoldersImpl: () => [],
    scanBranchesImpl: () => [],
  })
  try {
    await h.host.refresh()
    fail = true
    await h.host.refresh()
    const now = h.host.agents()
    assert.strictEqual(now.ok, false)
    assert.strictEqual(now.why, 'EACCES')
    assert.strictEqual(now.agents.length, 1)
  } finally {
    h.cleanup()
  }
})

test('host agents and host specs answer with no host running, and say so', async () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hostcli-'))
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hostcli-hub-'))
  try {
    fs.mkdirSync(path.join(project, 'specs', 'in-progress', 'feat-x'), { recursive: true })
    let text = ''
    const out = { write: (s) => (text += s) }
    const opts = { out, project, hubDir: hub, env: { SKITTERSPEC_HOST_DIR: path.join(hub, 'host') } }
    assert.strictEqual(await hostCommand(['specs'], opts), 0)
    assert.match(text, /not running/)
    assert.match(text, /In progress, no agent\n {2}feat-x/)
    text = ''
    assert.strictEqual(await hostCommand(['agents', '--json'], opts), 0)
    const body = JSON.parse(text)
    assert.strictEqual(body.from, 'computed')
    assert.deepStrictEqual(body.agents, [])
  } finally {
    fs.rmSync(project, { recursive: true, force: true })
    fs.rmSync(hub, { recursive: true, force: true })
  }
})

test('every refresh reads again, also when no agent holds a spec and nothing awaits', async () => {
  // Measured 2026-12-11: the first refresh's promise stayed set as "in
  // flight", so a host listed what it read at its start for good.
  let reads = 0
  const h = hostAt({
    readRosterImpl: () => (reads++, { ok: true, agents: [] }),
    scanFoldersImpl: () => [],
    scanBranchesImpl: () => [],
  })
  try {
    await h.host.refresh()
    await h.host.refresh()
    await h.host.refresh()
    assert.strictEqual(reads, 3)
  } finally {
    h.cleanup()
  }
})
