'use strict'

// feat-hub-hosted-agents phase 4: hosted sessions are driven from the hub by
// whoever is in (feat-hub-easy-access: this machine, the tailnet or a login).

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createDriver } = require('../src/host/drive.js')
const { finishingVerb } = require('../src/host/server.js')
const { routeFor, createHubServer } = require('../src/hub/server.js')
const { renderHubPage } = require('../src/hub/page.js')

const HUB = '0123456789abcdef0123456789abcdef' // an old hub token path segment
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-drive-'))

// ---- routes --------------------------------------------------------------------

test('routes: _drive is POST only, at the bare address; _pair is gone', () => {
  assert.deepStrictEqual(routeFor(`/_drive/alpha`, { method: 'POST' }), { kind: 'drive', project: 'alpha' })
  assert.deepStrictEqual(routeFor(`/_drive/alpha`), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_drive/alpha`, { method: 'POST' }), { kind: 'notfound' }, 'an old token path')
  assert.deepStrictEqual(routeFor(`/_pair?code=abc`), { kind: 'notfound' }, 'device pairing is gone')
})

async function hub({ drive = async () => ({ ok: true }) } = {}) {
  const pairsDir = tmp()
  const calls = []
  const server = createHubServer({ pairsDir, drive: async (a) => (calls.push(a), drive(a)) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}/`
  const post = (body, headers = {}) => fetch(`${base}_drive/alpha`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body })
  return { base, post, calls, pairsDir, close: () => (server.close(), fs.rmSync(pairsDir, { recursive: true, force: true })) }
}

test('drive: this machine starts a session with no cookie and is sent back to the row', async () => {
  const h = await hub()
  try {
    const r = await h.post('target=feat-x&verb=next')
    assert.strictEqual(r.status, 303)
    assert.match(r.headers.get('location'), /\?row=alpha%2Ffeat-x$/)
    assert.deepStrictEqual(h.calls[0], { project: 'alpha', target: 'feat-x', verb: 'next', stop: false })
  } finally {
    h.close()
  }
})

test('drive: a refusal from the host is shown in its own words', async () => {
  const h = await hub({ drive: async () => ({ ok: false, status: 409, why: 'feat-x already has a hosted session (waiting)' }) })
  try {
    const r = await h.post('target=feat-x&verb=next')
    assert.strictEqual(r.status, 409)
    assert.match(await r.text(), /already has a hosted session/)
  } finally {
    h.close()
  }
})

// ---- the driver ------------------------------------------------------------------

test('driver: checks the verb before anything, and starts the host on first use', async () => {
  let started = 0
  let up = false
  const sent = []
  const drive = createDriver({
    repoOf: async (p) => (p === 'alpha' ? '/repo/alpha' : null),
    runningHostImpl: () => (up ? { port: 1, control: 'c' } : null),
    startHost: async () => ((started += 1), (up = true), true),
    callImpl: async (cfg, method, route, body) => (sent.push({ route, body }), { status: 202, json: { state: 'working' } }),
  })
  assert.strictEqual((await drive({ project: 'alpha', target: 'feat-x', verb: 'deploy' })).status, 400)
  assert.strictEqual(started, 0)
  assert.strictEqual((await drive({ project: 'nope', target: 'feat-x', verb: 'next' })).status, 404)
  const ok = await drive({ project: 'alpha', target: 'feat-x', verb: 'next' })
  assert.strictEqual(ok.ok, true)
  assert.strictEqual(started, 1)
  assert.deepStrictEqual(sent[0], { route: '/run', body: { target: 'feat-x', verb: 'next' } })
})

test('driver: stop never starts a host', async () => {
  let started = 0
  const drive = createDriver({ repoOf: async () => '/r', runningHostImpl: () => null, startHost: async () => ((started += 1), true) })
  assert.strictEqual((await drive({ project: 'alpha', target: 'feat-x', stop: true })).status, 409)
  assert.strictEqual(started, 0)
})

// ---- finishing verdicts ---------------------------------------------------------

test('finishing: Complete runs as complete, Push and Open PR as pr, the rest as they were', () => {
  assert.strictEqual(finishingVerb('complete'), 'complete')
  assert.strictEqual(finishingVerb('commit-land'), 'complete')
  assert.strictEqual(finishingVerb('push'), 'pr')
  assert.strictEqual(finishingVerb('pr'), 'pr')
  for (const v of ['commit', 'commit-continue', 'changes', 'discuss']) assert.strictEqual(finishingVerb(v), null)
})

// ---- the page --------------------------------------------------------------------

function modelWith(row) {
  const r = { project: 'alpha', repo: '/r', spec: 'feat-x', group: 'running', type: null, sentence: 's', text: 't', worktree: '/wt/x', questions: [], verdicts: [], turn: null, manual: null, served: false, ...row }
  return { ok: true, groups: { needsYou: [], running: [r], parked: [], done: [], backlog: [] }, projects: [{ name: 'alpha', rows: [r] }], cannotTell: [] }
}

test('STAYS SILENT: a row with no drive action gets no buttons and no pairing line', () => {
  const html = renderHubPage(modelWith({ drive: null }), { view: 'now', row: 'alpha/feat-x' })
  assert.doesNotMatch(html, /host pair|pair this device/i)
  assert.doesNotMatch(html, /_drive\//)
})

test('page: a row with a drive action gets the fixed verbs as forms', () => {
  const html = renderHubPage(modelWith({ drive: { action: `/_drive/alpha` } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /name="verb" value="next"/)
  assert.match(html, /name="verb" value="resume"/)
  assert.doesNotMatch(html, /<textarea[^>]*name="prompt"/)
})

test('page: a session already working or waiting offers Stop, not a second start', () => {
  const html = renderHubPage(modelWith({ drive: { action: `/_drive/alpha` }, hosted: { state: 'waiting', wait: { kind: 'review' }, sessionId: 'abcdef1234' } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /waiting on you/)
  assert.match(html, /name="stop" value="1"/)
  assert.doesNotMatch(html, /name="verb"/)
})

test('page: a backlog spec offers Start even when it already has a worktree', () => {
  const html = renderHubPage(modelWith({ group: 'backlog', worktree: '/wt/x', drive: { action: `/_drive/alpha` } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /name="verb" value="start"/)
  assert.doesNotMatch(html, /name="verb" value="next"/)
})

test('page: a ?paired=1 landing draws nothing about pairing', () => {
  assert.doesNotMatch(renderHubPage(modelWith({}), { view: 'projects', paired: true }), /This device is paired/)
})
