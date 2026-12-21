'use strict'

/**
 * The hub reads liveness (feat-agent-liveness phase 3). Two accusations: a
 * spec moved out of Running, and an agent called gone. Each is paired with
 * the healthy-but-unusual case that must not trip it: an idle session with a
 * week-old beat whose process runs, a project whose sessions do not beat, a
 * hosted session with no heartbeat at all.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { agentOf, joinAgents, splitRunning, proofFor, PROVEN_GONE_LIST_MS } = require('../src/hub/agents.js')
const { renderHubPage } = require('../src/hub/page.js')

const NOW = new Date('2026-12-10T12:00:00Z')
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const DAY = 24 * 60 * 60 * 1000
const beat = (over = {}) => ({ session: 's1', name: 'SKS 1', state: 'waiting', at: ago(1000), cwd: '/wt/x', ...over })

test('a proven beat keeps its state whatever its age', () => {
  assert.strictEqual(agentOf(beat({ at: ago(7 * DAY) }), NOW, { proof: () => 'yes' }).state, 'waiting')
  assert.strictEqual(agentOf(beat({ state: 'working', at: ago(5 * 60 * 60 * 1000) }), NOW, { proof: () => 'yes' }).state, 'working')
})

test('a beat whose process is gone is gone at once, and listed for an hour', () => {
  assert.strictEqual(agentOf(beat(), NOW, { proof: () => 'no' }).state, 'gone')
  assert.strictEqual(agentOf(beat({ at: ago(PROVEN_GONE_LIST_MS + 1000) }), NOW, { proof: () => 'no' }), null)
})

test('stays silent: a beat nothing can prove keeps the age rules it had', () => {
  assert.strictEqual(agentOf(beat({ at: ago(DAY / 2) }), NOW).state, 'waiting')
  assert.strictEqual(agentOf(beat({ state: 'working', at: ago(3 * 60 * 60 * 1000) }), NOW).state, 'gone')
})

test('an agent is matched by its binding before its working directory', () => {
  const rows = [
    { spec: 'feat-a', repo: '/r', worktree: '/wt/a', group: 'running' },
    { spec: 'feat-b', repo: '/r', worktree: '/wt/b', group: 'running' },
  ]
  const model = { groups: { running: rows } }
  joinAgents(model, { ok: true, beats: [beat({ cwd: '/wt/a', spec: 'feat-b', repo: '/r' })] }, NOW, { proof: () => 'yes' })
  assert.strictEqual(rows[1].agent.session, 's1')
  assert.strictEqual(rows[0].agent, null)
})

test('a binding in another checkout does not claim a row of the same name', () => {
  const rows = [{ spec: 'feat-a', repo: '/r', worktree: '/wt/a', group: 'running' }]
  const model = { groups: { running: rows } }
  joinAgents(model, { ok: true, beats: [beat({ cwd: '/elsewhere', spec: 'feat-a', repo: '/other' })] }, NOW, { proof: () => 'yes' })
  assert.ok(!rows[0].agent)
})

test('running keeps rows with a live agent or a live hosted session, and moves the rest', () => {
  const live = { spec: 'a', group: 'running', agent: { state: 'working' } }
  const idle = { spec: 'b', group: 'running', agent: { state: 'waiting' } }
  const hosted = { spec: 'c', group: 'running', hosted: { state: 'waiting' } }
  const none = { spec: 'd', group: 'running', agent: null }
  const gone = { spec: 'e', group: 'running', agent: { state: 'gone' } }
  const unknown = { spec: 'f', group: 'running' }
  const model = { groups: { running: [live, idle, hosted, none, gone, unknown] } }
  splitRunning(model)
  assert.deepStrictEqual(model.groups.running.map((r) => r.spec), ['a', 'b', 'c'])
  assert.deepStrictEqual(model.groups.inProgress.map((r) => [r.spec, r.noAgent]), [
    ['d', true],
    ['e', true],
    ['f', false],
  ])
  assert.strictEqual(none.group, 'inProgress')
})

test('stays silent: a model with no running group is left as it is', () => {
  const model = { groups: { needsYou: [] } }
  splitRunning(model)
  assert.deepStrictEqual(model, { groups: { needsYou: [] } })
})

test('proofFor proves only this machine’s beats with a pid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-proof-'))
  try {
    fs.writeFileSync(path.join(dir, 'machine.json'), JSON.stringify({ id: 'mac' }))
    const proof = proofFor(dir, { alive: (pid) => pid === 1, startOf: () => null })
    assert.strictEqual(proof({ machine: { id: 'mac' }, pid: 1 }), 'yes')
    assert.strictEqual(proof({ machine: { id: 'mac' }, pid: 2 }), 'no')
    assert.strictEqual(proof({ machine: { id: 'win' }, pid: 1 }), 'unknown')
    assert.strictEqual(proof({ machine: { id: 'mac' } }), 'unknown')
    assert.strictEqual(proofFor(null)({ machine: { id: 'mac' }, pid: 1 }), 'unknown')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a project lists In progress, no agent below Running, folded', () => {
  const row = (spec, group) => ({ project: 'p', repo: '/r', spec, group, text: '', sentence: '', questions: [], verdicts: [] })
  const model = {
    readAt: NOW.toISOString(),
    ok: true,
    groups: { needsYou: [], running: [row('feat-live', 'running')], inProgress: [row('feat-idle', 'inProgress')], parked: [], done: [], backlog: [] },
    projects: [{ name: 'p', rows: [row('feat-live', 'running'), row('feat-idle', 'inProgress')] }],
    cannotTell: [],
    agents: [],
  }
  // A project's groups are on Running now (feat-hub-control-surface); Needs
  // you's rail says the same in a line.
  assert.match(renderHubPage(model, { now: NOW }), /In progress with nobody on it: feat-idle/)
  // Running's groups (feat-hub-control-surface phase 3): working first, then
  // in progress with nobody on it.
  const html = renderHubPage(model, { view: 'running', now: NOW })
  const working = html.indexOf('Working. Nothing to do.')
  const nobody = html.indexOf('In progress with nobody on it.')
  assert.ok(working > 0 && nobody > working)
  assert.ok(html.indexOf('feat-live') > working && html.indexOf('feat-live') < nobody, 'feat-live is working')
  assert.ok(html.indexOf('feat-idle') > nobody, 'feat-idle has nobody on it')
})
