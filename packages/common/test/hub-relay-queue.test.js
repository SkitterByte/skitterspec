'use strict'

/**
 * feat-hosted-hub-relay-reach-the phase 3: a verdict sent on the relay while
 * the hub is away is delivered when it is back, through the hub's own
 * senders, to a real review server, and what that server said is shown on the
 * relay. An in-process relay, the hub's relay client, and the project's
 * review server through the production wiring.
 */

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { createReviewServer, startReviewServer, serverHooks } = require('../src/env/serve.js')
const { createForwarder, createVerdictSender, createAnswerSender } = require('../src/hub/forward.js')
const { createRelayClient } = require('../src/hub/relay-client.js')
// The relay is a sibling package; its server is what this test talks to.
const { createRelay } = require('../../relay/src/server.js')

// A fixed test value, not a credential.
const HUB_KEY = 'queue-test-key-0123456789'
const PROJECT_TOKEN = 'tok123'

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-relayq-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' }, hub: { relay: true } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\ntwo\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\nTWO\n')
  return dir
}

async function runQuiet(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  return out
}

/** The whole rig: a project with a review server, a relay, and the hub's client. */
async function rig(t) {
  const dir = scaffold()
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayq-data-'))
  const { config } = loadEnvConfig(dir)
  const review = createReviewServer({ ...serverHooks(dir, config), token: PROJECT_TOKEN })
  const addr = await startReviewServer(review, { port: 0, host: '127.0.0.1' })

  const clock = { at: new Date() }
  const relay = createRelay({ dataDir, secret: HUB_KEY, now: () => clock.at, secureCookie: false })
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${relay.server.address().port}`

  t.after(() => {
    relay.server.closeAllConnections()
    relay.stop()
    review.close()
    try {
      git(dir, 'worktree', 'prune')
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
    fs.rmSync(dataDir, { recursive: true, force: true })
  })

  // The board as the hub reads it: one Review row on phase 1.
  const board = { project: 'alpha', repo: dir, spec: 'feat-alpha', review: { verdicts: ['commit'], phase: 1 }, questions: [{ id: 'q1', text: 'Which way?', options: [{ value: 'a', label: 'A' }] }] }
  const repoOf = async (p) => (p === 'alpha' ? dir : null)
  const serverFor = () => ({ port: addr.port, token: PROJECT_TOKEN })
  const rowOf = async (p, s) => (p === board.project && s === board.spec ? board : null)
  const forward = createForwarder({ repoOf, serverFor })
  const sendVerdict = createVerdictSender({ repoOf, serverFor, forward, rowOf })
  const sendAnswer = createAnswerSender({ repoOf, serverFor, forward, rowOf })
  const delivered = []
  const deliver = async (w) => {
    delivered.push(w)
    const p = w.payload || {}
    if (w.kind === 'verdict') return sendVerdict({ project: w.project, spec: w.spec, verdict: p.verdict, passId: w.passId, phase: w.phase })
    return sendAnswer({ project: w.project, spec: w.spec, id: p.id, option: p.option, text: p.text })
  }
  // The model the hub would push, as buildModel draws the board's row.
  const getModel = async () => ({
    readAt: new Date().toISOString(),
    ok: true,
    reason: null,
    groups: {
      needsYou: [{ project: 'alpha', repo: dir, spec: 'feat-alpha', group: 'needsYou', type: 'review', verb: 'verdict', text: 'Phase 1 waits', sentence: 'Phase 1 waits on your verdict', verdicts: board.review.verdicts, reviewPhase: board.review.phase, questions: [], questionsUnreadable: false, turn: null, serverDown: false }],
      running: [], inProgress: [], parked: [], done: [], backlog: [],
    },
    projects: [],
    cannotTell: [],
    checksUnreadable: null,
  })
  const client = createRelayClient({ url: base, secret: HUB_KEY, machine: { id: 'mac-1', label: 'Laptop' }, getModel, deliver, heartbeatMs: 60_000, pollWaitS: 0 })
  t.after(() => client.stop())

  /** Pair a browser: mint a code at the hub, type it at the relay. */
  async function pair() {
    const minted = await client.pair()
    assert.equal(minted.ok, true)
    const res = await fetch(`${base}/pair`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base }, body: `code=${minted.code}` })
    assert.equal(res.status, 303)
    const set = res.headers.get('set-cookie')
    assert.match(set, /HttpOnly/)
    return set.split(';')[0]
  }
  const press = (cookie, form, project = 'alpha', spec = 'feat-alpha') =>
    fetch(`${base}/_forward/${project}/${spec}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(form).toString() })
  const page = async (cookie, row = 'alpha/feat-alpha') => (await fetch(`${base}/?row=${encodeURIComponent(row)}`, { headers: cookie ? { cookie } : {} })).text()

  return { dir, base, relay, client, board, clock, pair, press, page, delivered, sendVerdict }
}

test('a verdict sent while the hub is away is delivered on reconnect and claimed by --claim-since', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  const since = new Date(Date.now() - 1000).toISOString()

  const res = await r.press(cookie, { verdict: 'commit', passId: 'relay-press-1' })
  assert.equal(res.status, 303)
  // The hub has not polled: the row says it is queued, and where to.
  const queued = await r.page(cookie)
  assert.match(queued, /Commit is queued/)
  assert.match(queued, /delivers when Laptop is back/)
  assert.equal(r.delivered.length, 0)

  // The hub comes back.
  assert.equal(await r.client.pollOnce(), 1)
  assert.equal(r.delivered[0].phase, 1)
  assert.equal(r.delivered[0].passId, 'relay-press-1')
  const sent = await r.page(cookie)
  assert.match(sent, /Sent Commit to alpha's review server/)
  const code = sent.match(/Its code is <strong class="mono">(\d{6})<\/strong>/)[1]

  // And the agent waiting on the page claims it.
  const claimed = await runQuiet(['spec-env', 'review', 'feat-alpha', '--dir', r.dir, '--claim-since', since, '--json'])
  assert.ok(claimed.includes(code), `the claim did not take ${code}: ${claimed}`)
  // Nothing is left to deliver.
  assert.equal(await r.client.pollOnce(), 0)
})

test('the same press twice queues once, and delivering it twice mints no second code', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  await r.press(cookie, { verdict: 'commit', passId: 'relay-twice' })
  await r.press(cookie, { verdict: 'commit', passId: 'relay-twice' })
  assert.equal(r.relay.queue.shown().writes.length, 1)
  await r.client.pollOnce()
  // A hub that died after delivering, before reporting, delivers it again.
  const first = r.relay.queue.shown().writes[0].outcome
  const again = await r.sendVerdict({ project: 'alpha', spec: 'feat-alpha', verdict: 'commit', passId: 'relay-twice', phase: 1 })
  assert.equal(again.ok, true)
  assert.equal(again.code, first.code)
  assert.equal(again.state, 'waiting')
})

test('a verdict whose phase moved on is refused, and shown as refused', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  await r.press(cookie, { verdict: 'commit', passId: 'relay-late' })
  // Phase 1 was committed elsewhere while the press waited on the relay.
  r.board.review.phase = 2
  await r.client.pollOnce()
  const w = r.relay.queue.shown().writes[0]
  assert.equal(w.outcome.ok, false)
  assert.equal(w.outcome.stale, true)
  const html = await r.page(cookie)
  assert.match(html, /Commit was refused/)
  assert.match(html, /given against phase 1, and feat-alpha is now at phase 2/)
})

test('an answer is queued and delivered to the project answer route', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  const res = await r.press(cookie, { id: 'q1', option: 'a', text: '' })
  assert.equal(res.status, 303)
  await r.client.pollOnce()
  assert.deepEqual(r.delivered[0].payload, { id: 'q1', option: 'a', text: '' })
  // Whatever the project said is recorded; never a silent drop.
  const w = r.relay.queue.shown().writes[0]
  assert.ok(w.outcome, 'no outcome was recorded')
})

test('an unpaired browser gets 403 on a write and the pairing page with no row text', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const res = await r.press(null, { verdict: 'commit' })
  assert.equal(res.status, 403)
  assert.equal(r.relay.queue.shown().writes.length, 0)
  const html = await r.page(null)
  assert.match(html, /Pair this device/)
  assert.ok(!html.includes('feat-alpha'))
  assert.ok(!html.includes('Phase 1 waits'))
  // A cookie the relay never minted is no better.
  const forged = await r.press(`relay=${'0'.repeat(64)}`, { verdict: 'commit' })
  assert.equal(forged.status, 403)
})

test('a write from another site is refused even with a paired cookie', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  const res = await fetch(`${r.base}/_forward/alpha/feat-alpha`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example', cookie }, body: 'verdict=commit' })
  assert.equal(res.status, 403)
  assert.equal(r.relay.queue.shown().writes.length, 0)
})

test('an expired or reused pairing code is refused', async (t) => {
  const r = await rig(t)
  const typed = (code) => fetch(`${r.base}/pair`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: r.base }, body: `code=${code}` })
  // Reused: the first typing spends it.
  const once = await r.client.pair()
  assert.equal((await typed(once.code)).status, 303)
  assert.equal((await typed(once.code)).status, 403)
  // Expired: five minutes and a second later.
  const late = await r.client.pair()
  r.clock.at = new Date(r.clock.at.getTime() + 5 * 60_000 + 1000)
  const res = await typed(late.code)
  assert.equal(res.status, 403)
  assert.match(await res.text(), /may have expired or been used/)
  assert.equal(res.headers.get('set-cookie'), null)
})

test('a hub long-poll is answered as soon as a write is queued', async (t) => {
  const r = await rig(t)
  await r.client.tick()
  const cookie = await r.pair()
  const t0 = Date.now()
  const polled = fetch(`${r.base}/api/machines/mac-1/writes?wait=10`, { headers: { authorization: `Bearer ${HUB_KEY}` } }).then((x) => x.json())
  await new Promise((res) => setTimeout(res, 50))
  await r.press(cookie, { verdict: 'commit', passId: 'relay-wake' })
  const got = await polled
  assert.equal(got.writes.length, 1)
  assert.ok(Date.now() - t0 < 5000, 'the poll waited out its wait instead of waking')
  // Leased: a second poll inside the minute does not take it again.
  const second = await (await fetch(`${r.base}/api/machines/mac-1/writes?wait=0`, { headers: { authorization: `Bearer ${HUB_KEY}` } })).json()
  assert.equal(second.writes.length, 0)
  // Past the lease with no outcome, it is handed out again: at least once.
  r.clock.at = new Date(r.clock.at.getTime() + 61_000)
  const third = await (await fetch(`${r.base}/api/machines/mac-1/writes?wait=0`, { headers: { authorization: `Bearer ${HUB_KEY}` } })).json()
  assert.equal(third.writes.length, 1)
})
