'use strict'

/**
 * feat-hub-assign phase 1: a spec assigned to an idle agent from the hub is a
 * message in its inbox, recorded as pending until the agent's beat carries
 * the spec, and refused for a busy agent, a held spec or another origin.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const A = require('../src/hub/assign.js')
const inbox = require('../src/hub/inbox.js')
const binding = require('../src/env/binding.js')
const { createHubServer, startHubServer, routeFor } = require('../src/hub/server.js')

const NOW = new Date()
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-assign-'))
const REPO = path.join(os.tmpdir(), 'proj-checkout')

const agentOf = (over = {}) => ({ session: 's-idle', name: 'SKS 1', project: 'proj', repo: REPO, cwd: REPO, state: 'waiting', bound: null, spec: null, row: null, ageMs: 1000, ...over })
const rowOf = (over = {}) => ({ project: 'proj', spec: 'feat-x', repo: REPO, group: 'backlog', worktree: null, agent: null, hosted: null, ...over })
const modelOf = ({ rows = [rowOf()], agents = [agentOf()] } = {}) => ({ groups: { backlog: rows.filter((r) => r.group === 'backlog'), inProgress: rows.filter((r) => r.group === 'inProgress'), done: rows.filter((r) => r.group === 'done') }, agents })
const armed = () => true

test('an idle agent is offered on a backlog spec, with the start verb', () => {
  const dir = tmp()
  const model = modelOf()
  A.joinAssign(model, { stateDir: dir, now: NOW, waitArmed: armed, action: (p) => `/_assign/${p}` })
  const r = model.groups.backlog[0]
  assert.deepStrictEqual(r.assign.agents, ['SKS 1'])
  assert.strictEqual(r.assign.verb, '/spec-start feat-x --auto --then pause')
  assert.strictEqual(r.assign.action, '/_assign/proj')
})

test('an in-flight spec is assigned with /spec-resume', () => {
  assert.strictEqual(A.verbFor(rowOf({ group: 'inProgress', worktree: '/wt/x' })), '/spec-resume feat-x')
  assert.strictEqual(A.verbFor(rowOf({ group: 'backlog', worktree: '/wt/x' })), '/spec-start feat-x --auto --then pause')
  assert.strictEqual(A.verbFor(rowOf({ group: 'done' })), null)
})

test('a busy, bound, unlistening or other-project agent is not offered', () => {
  for (const [why, agent, waitArmed] of [
    ['working', agentOf({ state: 'working' }), armed],
    ['bound', agentOf({ bound: 'feat-y' }), armed],
    ['in a worktree', agentOf({ spec: 'feat-y' }), armed],
    ['gone', agentOf({ state: 'gone' }), armed],
    ['no wait armed', agentOf(), () => false],
    ['another project', agentOf({ repo: '/elsewhere', project: 'other' }), armed],
  ]) {
    const model = modelOf({ agents: [agent] })
    A.joinAssign(model, { stateDir: tmp(), now: NOW, waitArmed, action: () => 'x' })
    assert.deepStrictEqual(model.groups.backlog[0].assign.agents, [], why)
  }
})

test('a finished spec, or one held by a live agent, offers nothing (stays silent)', () => {
  const done = modelOf({ rows: [rowOf({ group: 'done' })] })
  A.joinAssign(done, { stateDir: tmp(), now: NOW, waitArmed: armed })
  assert.strictEqual(done.groups.done[0].assign, undefined)
  const held = modelOf({ rows: [rowOf({ group: 'inProgress', worktree: '/wt', agent: agentOf({ session: 's2', name: 'SKS 2', state: 'working' }) })] })
  A.joinAssign(held, { stateDir: tmp(), now: NOW, waitArmed: armed })
  assert.strictEqual(held.groups.inProgress[0].assign, undefined)
})

test('assign queues the verb in the inbox and records it pending', () => {
  const dir = tmp()
  const out = A.assign(dir, modelOf(), { project: 'proj', spec: 'feat-x', name: 'SKS 1', from: 'phone', now: NOW, waitArmed: armed })
  assert.strictEqual(out.ok, true)
  const msgs = inbox.listMessages(dir, 's-idle')
  assert.strictEqual(msgs.length, 1)
  assert.strictEqual(msgs[0].text, '/spec-start feat-x --auto --then pause')
  const recs = A.readAssignments(dir)
  assert.strictEqual(recs.length, 1)
  assert.strictEqual(recs[0].spec, 'feat-x')
})

test('a busy agent is refused, and nothing is queued', () => {
  const dir = tmp()
  const out = A.assign(dir, modelOf({ agents: [agentOf({ state: 'working' })] }), { project: 'proj', spec: 'feat-x', name: 'SKS 1', now: NOW, waitArmed: armed })
  assert.strictEqual(out.ok, false)
  assert.strictEqual(out.status, 409)
  assert.match(out.why, /busy/)
  assert.strictEqual(inbox.listMessages(dir, 's-idle').length, 0)
  assert.strictEqual(A.readAssignments(dir).length, 0)
})

test('a spec held by a live agent, or already being assigned, is refused', () => {
  const dir = tmp()
  const live = modelOf({ rows: [rowOf({ agent: agentOf({ session: 's2', name: 'SKS 2', state: 'waiting', bound: 'feat-x' }) })] })
  const held = A.assign(dir, live, { project: 'proj', spec: 'feat-x', name: 'SKS 1', now: NOW, waitArmed: armed })
  assert.strictEqual(held.status, 409)
  assert.match(held.why, /held by SKS 2/)
  // A second agent cannot be given a spec still being assigned to the first.
  const two = modelOf({ agents: [agentOf(), agentOf({ session: 's-two', name: 'SKS 3' })] })
  assert.strictEqual(A.assign(dir, two, { project: 'proj', spec: 'feat-x', name: 'SKS 1', now: NOW, waitArmed: armed }).ok, true)
  const again = A.assign(dir, two, { project: 'proj', spec: 'feat-x', name: 'SKS 3', now: NOW, waitArmed: armed })
  assert.strictEqual(again.status, 409)
  assert.match(again.why, /held by SKS 1/)
})

test('pending becomes bound when the beat carries the spec, and the record goes', () => {
  const dir = tmp()
  assert.strictEqual(A.assign(dir, modelOf(), { project: 'proj', spec: 'feat-x', name: 'SKS 1', now: NOW, waitArmed: armed }).ok, true)
  const before = modelOf()
  A.joinAssign(before, { stateDir: dir, now: NOW, waitArmed: armed })
  assert.deepStrictEqual(before.agents[0].assignment, { spec: 'feat-x', state: 'assigning' })
  assert.strictEqual(before.groups.backlog[0].assign.pending.state, 'assigning')
  const after = modelOf({ agents: [agentOf({ bound: 'feat-x', spec: 'feat-x' })] })
  A.joinAssign(after, { stateDir: dir, now: NOW, waitArmed: armed })
  assert.strictEqual(after.agents[0].assignment, undefined)
  assert.strictEqual(A.readAssignments(dir).length, 0)
})

test("an assignment not taken in 60s says didn't take, and frees the spec", () => {
  const dir = tmp()
  const then = new Date(NOW.getTime() - A.TAKE_MS - 1000)
  assert.strictEqual(A.assign(dir, modelOf(), { project: 'proj', spec: 'feat-x', name: 'SKS 1', now: then, waitArmed: armed }).ok, true)
  const model = modelOf()
  A.joinAssign(model, { stateDir: dir, now: NOW, waitArmed: armed, action: () => 'x' })
  assert.strictEqual(model.agents[0].assignment.state, 'didnt-take')
  const r = model.groups.backlog[0]
  assert.strictEqual(r.assign.pending.state, 'didnt-take')
  // Not held any more: it can be assigned again, to the same agent or another.
  assert.deepStrictEqual(r.assign.agents, ['SKS 1'])
})

test('unassign unbinds the session, drops the record and tells the agent', () => {
  const dir = tmp()
  binding.bind(dir, { session: 's-idle', project: REPO, spec: 'feat-x', now: NOW })
  const model = modelOf({ agents: [agentOf({ bound: 'feat-x', spec: 'feat-x' })] })
  const out = A.unassign(dir, model, { project: 'proj', name: 'SKS 1', now: NOW })
  assert.deepStrictEqual(out, { ok: true, spec: 'feat-x' })
  assert.strictEqual(binding.readBinding(dir, 's-idle'), null)
  const msgs = inbox.listMessages(dir, 's-idle')
  assert.match(msgs[0].text, /unassigned from feat-x/)
  // An agent on nothing has nothing to release.
  const none = A.unassign(tmp(), modelOf(), { project: 'proj', name: 'SKS 1', now: NOW })
  assert.strictEqual(none.status, 409)
})

test('the routes: assign and unassign are POST only', () => {
  assert.deepStrictEqual(routeFor('/_assign/proj', { method: 'POST' }), { kind: 'assign', project: 'proj' })
  assert.deepStrictEqual(routeFor('/_assign/proj', { method: 'GET' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor('/agent/proj/SKS%201/unassign', { method: 'POST' }), { kind: 'unassign', project: 'proj', name: 'SKS 1' })
  assert.deepStrictEqual(routeFor('/agent/proj/SKS%201/unassign', { method: 'GET' }), { kind: 'method' })
})

async function serve(assignment) {
  const pairsDir = tmp()
  const render = async () => ''
  render.assignment = assignment
  const server = createHubServer({ render, pairsDir, addressOf: () => '127.0.0.1' })
  const addr = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  return { server, base: `http://127.0.0.1:${addr.port}` }
}
const form = (body, origin) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin ? { origin } : {}) }, body })

test('a POST from another origin is refused with 403', async () => {
  const calls = []
  const { server, base } = await serve({ assign: async (x) => (calls.push(x), { ok: true }), unassign: async () => ({ ok: true }) })
  try {
    assert.strictEqual((await fetch(`${base}/_assign/proj`, form('spec=feat-x&agent=SKS+1', 'http://evil.example'))).status, 403)
    assert.strictEqual((await fetch(`${base}/agent/proj/SKS%201/unassign`, form('', 'http://evil.example'))).status, 403)
    assert.strictEqual(calls.length, 0)
  } finally {
    server.close()
  }
})

test('the hub page assigns with a spec and an agent only', async () => {
  const calls = []
  const { server, base } = await serve({ assign: async (x) => (calls.push(x), { ok: true }), unassign: async (x) => (calls.push(x), { ok: true, spec: 'feat-x' }) })
  try {
    const res = await fetch(`${base}/_assign/proj`, form('spec=feat-x&agent=SKS+1'))
    assert.strictEqual(res.status, 303)
    assert.match(res.headers.get('location'), /row=proj%2Ffeat-x/)
    assert.deepStrictEqual(calls[0], { project: 'proj', spec: 'feat-x', name: 'SKS 1', from: 'this machine' })
    // The verb is the hub's: a form that tries to carry one is refused.
    assert.strictEqual((await fetch(`${base}/_assign/proj`, form('spec=feat-x&agent=SKS+1&text=rm'))).status, 400)
    const un = await fetch(`${base}/agent/proj/SKS%201/unassign`, form(''))
    assert.strictEqual(un.status, 303)
    assert.match(un.headers.get('location'), /unassigned=1/)
  } finally {
    server.close()
  }
})

test('a refusal is said with its status, and the page shows the pending state', async () => {
  const { server, base } = await serve({ assign: async () => ({ ok: false, status: 409, why: 'SKS 1 is busy' }), unassign: async () => ({ ok: true }) })
  try {
    const res = await fetch(`${base}/_assign/proj`, form('spec=feat-x&agent=SKS+1'))
    assert.strictEqual(res.status, 409)
    assert.match(await res.text(), /busy/)
  } finally {
    server.close()
  }
  const ap = require('../src/hub/agentpage.js')
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 1', agent: { ...agentOf(), assignment: { spec: 'feat-x', state: 'assigning' }, at: NOW.toISOString() }, unassignAction: './SKS%201/unassign' })
  assert.match(html, /Assigned <span class="mono">feat-x<\/span>: assigning…/)
  assert.match(html, /Unassign/)
})

test('the row offers Assign to idle agents, says pending, and offers nothing without an action', () => {
  const page = require('../src/hub/page.js')
  const draw = (assign) => page.itemHtml(rowOf({ assign, text: 'not started' }), [], NOW)
  const offered = draw({ action: '/_assign/proj', verb: '/spec-start feat-x --auto --then pause', agents: ['SKS 1'], pending: null })
  assert.match(offered, /<option value="SKS 1">/)
  assert.match(offered, /action="\/_assign\/proj"/)
  assert.strictEqual(draw({ action: null, verb: 'v', agents: ['SKS 1'], pending: null }).includes('Assign to an idle agent'), false)
  const pending = draw({ action: '/_assign/proj', verb: 'v', agents: [], pending: { name: 'SKS 1', state: 'assigning' } })
  assert.match(pending, /data-assign="pending"/)
  assert.doesNotMatch(pending, /<option/)
  // Nobody idle and nothing pending: nothing is drawn (phase 2 adds the ways out).
  assert.doesNotMatch(draw({ action: '/_assign/proj', verb: 'v', agents: [], pending: null }), /Assign to an idle agent/)
})
