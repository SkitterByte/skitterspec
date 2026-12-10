'use strict'

// feat-hub-hosted-agents phase 4: a paired device drives hosted sessions from
// the hub; the hub's read link alone drives nothing.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const pairing = require('../src/host/pairing.js')
const { createDriver } = require('../src/host/drive.js')
const { finishingVerb } = require('../src/host/server.js')
const { routeFor, createHubServer } = require('../src/hub/server.js')
const { renderHubPage } = require('../src/hub/page.js')

const HUB = '0123456789abcdef0123456789abcdef' // a made-up hub path segment
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hub-drive-'))

// ---- pairing -------------------------------------------------------------------

test('pairing: a code pairs once, and only its device token verifies', () => {
  const dir = tmp()
  try {
    const m = pairing.mintPairing(dir, 'phone')
    assert.ok(m.ok)
    const r = pairing.redeem(dir, m.code)
    assert.ok(r.ok)
    assert.strictEqual(pairing.verify(dir, r.token).name, 'phone')
    assert.strictEqual(pairing.redeem(dir, m.code).ok, false, 'a code works once')
    assert.strictEqual(pairing.verify(dir, 'nope'), null)
    assert.strictEqual(pairing.verify(dir, ''), null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: an expired code pairs nothing', () => {
  const dir = tmp()
  try {
    const m = pairing.mintPairing(dir, 'phone', 1000)
    assert.strictEqual(pairing.redeem(dir, m.code, 1000 + pairing.CODE_TTL_MS + 1).ok, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: only hashes are stored', () => {
  const dir = tmp()
  try {
    const m = pairing.mintPairing(dir, 'phone')
    const r = pairing.redeem(dir, m.code)
    const raw = fs.readFileSync(path.join(dir, 'pairs.json'), 'utf8')
    assert.ok(!raw.includes(m.code))
    assert.ok(!raw.includes(r.token))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: revoke ends a device; a pairs file that will not parse verifies nobody', () => {
  const dir = tmp()
  try {
    const r = pairing.redeem(dir, pairing.mintPairing(dir, 'phone').code)
    assert.strictEqual(pairing.revoke(dir, 'phone'), true)
    assert.strictEqual(pairing.verify(dir, r.token), null)
    fs.writeFileSync(path.join(dir, 'pairs.json'), '{not json')
    assert.strictEqual(pairing.verify(dir, r.token), null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: a device name is checked, and a name already paired is refused', () => {
  const dir = tmp()
  try {
    assert.strictEqual(pairing.mintPairing(dir, '').ok, false)
    assert.strictEqual(pairing.mintPairing(dir, '<script>').ok, false)
    pairing.redeem(dir, pairing.mintPairing(dir, 'phone').code)
    assert.strictEqual(pairing.mintPairing(dir, 'phone').ok, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pairing: the device cookie is read from a Cookie header', () => {
  assert.strictEqual(pairing.tokenFromCookie('a=1; ss_drive=abc; b=2'), 'abc')
  assert.strictEqual(pairing.tokenFromCookie('a=1'), null)
  assert.strictEqual(pairing.tokenFromCookie(undefined), null)
})

// ---- routes --------------------------------------------------------------------

test('routes: _pair is a GET link; _drive is POST only; both behind the hub path', () => {
  assert.deepStrictEqual(routeFor(`/${HUB}/_pair?code=abc`, { token: HUB }), { kind: 'pair', code: 'abc' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_pair`, { token: HUB, method: 'POST' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_drive/alpha`, { token: HUB, method: 'POST' }), { kind: 'drive', project: 'alpha' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_drive/alpha`, { token: HUB }), { kind: 'method' })
  assert.deepStrictEqual(routeFor('/_drive/alpha', { token: HUB, method: 'POST' }), { kind: 'notfound' })
})

async function hub({ drive = async () => ({ ok: true }) } = {}) {
  const pairsDir = tmp()
  const calls = []
  const server = createHubServer({ token: HUB, pairsDir, drive: async (a) => (calls.push(a), drive(a)) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}/${HUB}/`
  const post = (body, headers = {}) => fetch(`${base}_drive/alpha`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body })
  return { base, post, calls, pairsDir, close: () => (server.close(), fs.rmSync(pairsDir, { recursive: true, force: true })) }
}

async function pairedCookie(h) {
  const m = pairing.mintPairing(h.pairsDir, 'phone')
  const r = await fetch(`${h.base}_pair?code=${m.code}`, { redirect: 'manual' })
  assert.strictEqual(r.status, 303)
  const set = r.headers.get('set-cookie')
  assert.match(set, /HttpOnly/)
  assert.match(set, /SameSite=Strict/)
  // Host-wide since feat-hub-followups phase 3, so the review page sends it.
  assert.match(set, /Path=\/;/)
  return set.split(';')[0]
}

test('drive: the hub link alone cannot start anything', async () => {
  const h = await hub()
  try {
    const r = await h.post('target=feat-x&verb=next')
    assert.strictEqual(r.status, 403)
    assert.strictEqual(h.calls.length, 0)
  } finally {
    h.close()
  }
})

test('drive: a paired device starts a session and is sent back to the row', async () => {
  const h = await hub()
  try {
    const cookie = await pairedCookie(h)
    const r = await h.post('target=feat-x&verb=next', { cookie })
    assert.strictEqual(r.status, 303)
    assert.match(r.headers.get('location'), /\?row=alpha%2Ffeat-x$/)
    assert.deepStrictEqual(h.calls[0], { project: 'alpha', target: 'feat-x', verb: 'next', stop: false })
  } finally {
    h.close()
  }
})

test('drive: free text, another site, a used link and a revoked device are all refused', async () => {
  const h = await hub()
  try {
    const cookie = await pairedCookie(h)
    assert.strictEqual((await h.post('target=feat-x&verb=next&prompt=push+it', { cookie })).status, 400)
    assert.strictEqual((await h.post('target=feat-x&verb=next', { cookie, origin: 'http://evil.example' })).status, 403)
    pairing.revoke(h.pairsDir, 'phone')
    assert.strictEqual((await h.post('target=feat-x&verb=next', { cookie })).status, 403)
    assert.strictEqual(h.calls.length, 0)
    assert.strictEqual((await fetch(`${h.base}_pair?code=deadbeef`, { redirect: 'manual' })).status, 403)
  } finally {
    h.close()
  }
})

test('drive: a refusal from the host is shown in its own words', async () => {
  const h = await hub({ drive: async () => ({ ok: false, status: 409, why: 'feat-x already has a hosted session (waiting)' }) })
  try {
    const cookie = await pairedCookie(h)
    const r = await h.post('target=feat-x&verb=next', { cookie })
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

test('page: an unpaired device is told how to pair, and gets no buttons', () => {
  const html = renderHubPage(modelWith({ drive: null }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /skitterspec host pair/)
  assert.doesNotMatch(html, /_drive\//)
})

test('page: a paired device gets the fixed verbs as forms', () => {
  const html = renderHubPage(modelWith({ drive: { action: `/${HUB}/_drive/alpha` } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /name="verb" value="next"/)
  assert.match(html, /name="verb" value="resume"/)
  assert.doesNotMatch(html, /<textarea[^>]*name="prompt"/)
})

test('page: a session already working or waiting offers Stop, not a second start', () => {
  const html = renderHubPage(modelWith({ drive: { action: `/${HUB}/_drive/alpha` }, hosted: { state: 'waiting', wait: { kind: 'review' }, sessionId: 'abcdef1234' } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /waiting on you/)
  assert.match(html, /name="stop" value="1"/)
  assert.doesNotMatch(html, /name="verb"/)
})

test('page: a backlog spec offers Start even when it already has a worktree', () => {
  const html = renderHubPage(modelWith({ group: 'backlog', worktree: '/wt/x', drive: { action: `/${HUB}/_drive/alpha` } }), { view: 'now', row: 'alpha/feat-x' })
  assert.match(html, /name="verb" value="start"/)
  assert.doesNotMatch(html, /name="verb" value="next"/)
})

test('page: a just-paired device is told so on Projects', () => {
  assert.match(renderHubPage(modelWith({}), { view: 'projects', paired: true }), /This device is paired/)
  assert.doesNotMatch(renderHubPage(modelWith({}), { view: 'projects' }), /This device is paired/)
})
