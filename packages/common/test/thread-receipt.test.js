'use strict'

// Receipts, the stall box and queued messages (feat-hub-thread phase 2).
//
// WHAT WOULD FOOL A LOOSER VERSION OF THESE: a receipt that says "picked up"
// because nothing said otherwise. Every state here is asserted from a store
// that says it, and the unknown cases are asserted to stay at Sent.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const page = require('../src/env/specpage.js')
const thread = require('../src/env/thread.js')
const ask = require('../src/env/ask.js')
const turn = require('../src/env/turn.js')
const { reviewOutPath, writeNotes, emptyNotes } = require('../src/env/review.js')

const T0 = Date.parse('2026-12-11T16:11:00Z')
const at = (s) => new Date(T0 + s * 1000).toISOString()
const reply = (extra = {}) => ({ kind: 'reply', at: at(0), item: { id: 'q1', type: 'question', title: 'Spec it?' }, chip: 'Spec it now', note: null, code: '123456', queued: false, session: null, ...extra })

// ── receiptOf ────────────────────────────────────────────────────────────────

test('sent and not picked up: waiting under two minutes, stalled at two, not a second before', () => {
  const r = reply()
  assert.strictEqual(thread.receiptOf(r, { now: T0 + 40000 }).state, 'waiting')
  assert.strictEqual(thread.receiptOf(r, { now: T0 + thread.STALL_MS - 1000 }).state, 'waiting')
  assert.strictEqual(thread.receiptOf(r, { now: T0 + thread.STALL_MS }).state, 'stalled')
  assert.strictEqual(thread.receiptOf(r, { now: T0 }).stallAt, at(120))
})

test('picked up: replying with the agent on it, picked up alone once it is gone', () => {
  const picked = new Map([['123456', at(60)]])
  const live = thread.receiptOf(reply(), { picked, agent: { name: 'SKS 1', state: 'working' }, now: T0 + 5 * 60000 })
  assert.deepStrictEqual([live.state, live.pickedAt], ['replying', at(60)], 'picked up is never stalled, however long ago')
  assert.strictEqual(thread.receiptOf(reply(), { picked, agent: { name: 'SKS 1', state: 'gone' }, now: T0 }).state, 'picked-up')
  assert.deepStrictEqual(thread.receiptOf(reply(), { picked: new Map([['123456', 'unknown']]), now: T0 }).pickedAt, null, 'a mark with no time is picked up, at no time')
})

test('replied: a newer turn from the agent folds the receipt, whatever else is known', () => {
  const entries = [reply(), { kind: 'turn', at: at(90), message: 'Done.' }]
  assert.strictEqual(thread.receiptOf(reply(), { entries, now: T0 + 10 * 60000 }).state, 'replied')
  assert.strictEqual(thread.receiptOf(reply(), { entries: [{ kind: 'turn', at: at(-60) }], now: T0 }).state, 'waiting', 'an older turn is not a reply')
})

test('stays silent on a code nothing claimed: no code, no pick-up, whatever else is in the map', () => {
  const picked = new Map([['999999', at(5)]])
  assert.strictEqual(thread.receiptOf(reply({ code: null }), { picked, now: T0 }).state, 'waiting')
  assert.strictEqual(thread.receiptOf(reply(), { picked, now: T0 }).state, 'waiting')
  assert.strictEqual(thread.receiptOf(reply({ queued: true }), { now: T0 }).state, 'queued')
})

// ── what the page draws ──────────────────────────────────────────────────────

const fakeTurn = (states, extra = {}) => ({
  version: 1,
  spec: 'feat-x',
  turn: 2,
  by: 'SKS 1',
  posted: at(-600),
  message: 'Phase 3 is built.',
  items: states.map((state, k) => ({ id: `i${k}`, type: k === 0 ? 'question' : 'review', title: `Item ${k}`, ref: k === 0 ? { question: 'q1' } : { phases: [3] }, state, new: false, since: at(-600) })),
  reply: null,
  ...extra,
})
const logOf = (...entries) => ({ entries, unreadable: 0, skipped: 0 })
const turnLine = (t) => ({ kind: 'turn', at: t.posted, turn: t.turn, by: t.by, message: t.message })

test('the receipt line: one line, polite, Sent then Picked up then replying with its clock', () => {
  const t = fakeTurn(['current'])
  const sent = page.threadPane(t, { thread: logOf(turnLine(t), reply()), now: T0 + 40000, spec: 'feat-x' })
  assert.match(sent.body, /<div class="rcpt small" role="status" aria-live="polite"><span class="ok" aria-hidden="true">✓<\/span> Sent (11 Dec )?16:11 UTC · <span class="spin" aria-hidden="true">◌<\/span> Waiting for SKS 1 to pick it up · <span data-since="2026-12-11T16:11:00.000Z">/)
  const replying = page.threadPane(t, { thread: logOf(turnLine(t), reply()), picked: new Map([['123456', at(60)]]), agent: { name: 'SKS 1', state: 'working' }, agentName: 'SKS 1', now: T0 + 80000, spec: 'feat-x' })
  assert.match(replying.body, /Sent (11 Dec )?16:11 UTC · <span class="ok" aria-hidden="true">✓<\/span> Picked up (11 Dec )?16:12 UTC · <span class="spin" aria-hidden="true">◌<\/span> SKS 1 replying · <span data-since="2026-12-11T16:12:00.000Z">/)
  assert.doesNotMatch(replying.body, /class="stall"/, 'picked up: no stall box')
  const t3 = fakeTurn(['current'], { turn: 3, posted: at(300) })
  const replied = page.threadPane(t3, { thread: logOf(turnLine(t), reply(), turnLine(t3)), now: T0 + 400000, spec: 'feat-x' })
  assert.doesNotMatch(replied.body, /role="status" aria-live/, 'replied: the receipt folds into the message')
})

test('the stall box: drawn hidden for its time, shown once due, the answer kept, the command for that tab', () => {
  const t = fakeTurn(['current'])
  const early = page.threadPane(t, { thread: logOf(turnLine(t), reply()), agent: { name: 'SKS 1', state: 'waiting', session: 's1' }, agentName: 'SKS 1', now: T0 + 40000, spec: 'feat-x' })
  assert.match(early.body, /<section class="stall" data-k="stall" role="status" data-stall-at="2026-12-11T16:13:00.000Z" hidden>/)
  // The box's own display would beat the hidden attribute and show it at 0s.
  const css = fs.readFileSync(path.join(__dirname, '..', 'assets', 'hub', 'hub.css'), 'utf8')
  assert.match(css, /\.stall\[hidden\] \{ display:none \}/, 'a hidden stall box stays hidden')
  const late = page.threadPane(t, { thread: logOf(turnLine(t), reply()), agent: { name: 'SKS 1', state: 'waiting', session: 's1' }, agentName: 'SKS 1', now: T0 + 121000, spec: 'feat-x' })
  assert.match(late.body, /<section class="stall" data-k="stall" role="status" data-stall-at="[^"]+">/)
  assert.match(late.body, /Not picked up after 2m/)
  assert.match(late.body, /SKS 1 may have stopped\. Your answer is kept\. To hand it over, type this in terminal tab SKS 1:/)
  assert.match(late.body, /<pre class="sc">\/spec-resume feat-x<\/pre>/, 'an answer is handed over by resuming')
  assert.match(late.body, /data-copy hidden>Copy<\/button>/)
  const verdict = page.threadPane(fakeTurn(['done', 'current']), { thread: logOf(reply({ item: { id: 'review-3', type: 'review', title: 'Phase 3' }, chip: 'Commit' })), agent: { name: 'SKS 1', state: 'waiting' }, agentName: 'SKS 1', now: T0 + 130000, spec: 'feat-x' })
  assert.match(verdict.body, /<pre class="sc">\/spec-reviewed<\/pre>/, 'a verdict is handed over with /spec-reviewed')
  const none = page.threadPane(t, { thread: logOf(reply()), agent: null, now: T0 + 130000, spec: 'feat-x' })
  assert.match(none.body, /No agent is open on this spec\. Your answer is kept\./)
  assert.match(none.body, /<pre class="sc">\/spec-resume feat-x<\/pre>/)
  const queued = page.threadPane(t, { thread: logOf(reply({ queued: true, item: null, chip: null, note: 'skip the docs' })), agent: { name: 'SKS 1', state: 'working' }, agentName: 'SKS 1', now: T0 + 130000, spec: 'feat-x' })
  assert.match(queued.body, /Your message is kept, and is delivered when SKS 1 next runs or wakes\./)
  assert.doesNotMatch(queued.body, /<pre class="sc">/, 'a queued message needs no command')
})

test('a queued message: Queued, not interrupting, and the box goes on taking messages', () => {
  const t = fakeTurn(['current'])
  const { body, foot } = page.threadPane(t, { thread: logOf(turnLine(t), reply({ queued: true, item: null, chip: null, note: 'use the <helper>' })), agentName: 'SKS 1', now: T0 + 20000, spec: 'feat-x', questions: [] })
  assert.match(body, /<div class="note"><p>use the &lt;helper&gt;<\/p><\/div>/)
  assert.match(body, /Sent (11 Dec )?16:11 UTC · Queued, not interrupting · /)
  assert.doesNotMatch(body, /class="whn"|gets your message after/, 'the receipt says Queued; no panel says it again')
  assert.ok(foot.includes('rbox'), 'the reply box never closes')
})

test('a takeover is said in one line, and the thread names the agent bound now', () => {
  const t = fakeTurn(['current'])
  const { body, foot } = page.threadPane(t, { thread: logOf(turnLine(t)), agentName: 'SKS 4', questions: [], spec: 'feat-x' })
  assert.match(body, /<p class="small muted tko" data-k="tko">SKS 4 picked this up from SKS 1\.<\/p>/)
  assert.match(foot, /Reply to SKS 4/)
  assert.doesNotMatch(page.threadPane(t, { thread: logOf(turnLine(t)), agentName: 'SKS 1', questions: [], spec: 'feat-x' }).body, /class="small muted tko"/)
})

test('the page carries the receipt clock and no reload poll', () => {
  const t = page.threadPane(fakeTurn(['current']), { questions: [], spec: 'feat-x' })
  const full = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: t.body, foot: t.foot, strip: '<nav></nav>' })
  assert.match(full, /querySelectorAll\('\[data-stall-at\]\[hidden\]'\)/)
  assert.doesNotMatch(full, /location\.reload/, 'a reload would take a half-typed note')
})

// ── pickedFor and the queue, against real stores ─────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-receipt-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }))
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  const sd = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(sd, { recursive: true })
  fs.writeFileSync(path.join(sd, '00-overview.md'), '# feat-alpha\n')
  fs.writeFileSync(path.join(sd, '01-page.md'), '# Phase 1 — The page 🔄\n\n> **Status:** In progress\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-receipt-hub-'))
  return { dir, wt, hub, out: reviewOutPath(dir, 'feat-alpha', null) }
}

function cleanup({ dir, hub }) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  for (const d of [dir, path.resolve(dir, `../${path.basename(dir)}-wt`), hub]) fs.rmSync(d, { recursive: true, force: true })
}

function beat(hub, wt, dir, extra = {}) {
  fs.mkdirSync(path.join(hub, 'agents'), { recursive: true })
  fs.writeFileSync(path.join(hub, 'agents', 's1.json'), JSON.stringify({ session: 's1', at: new Date().toISOString(), state: 'waiting', name: 'SKS 1', cwd: wt, spec: 'feat-alpha', repo: dir, ...extra }))
}

test('pickedFor: each store\'s own claim, and a store that will not read adds nothing', () => {
  const s = scaffold()
  try {
    const serve = require('../src/env/serve.js')
    const spec = { folder: 'feat-alpha' }
    let store = ask.addQuestion(ask.emptyQuestions('feat-alpha'), ask.validateQuestion({ text: 'Which?', options: ['a'] }).question, { at: at(0) }).store
    const res = ask.answerQuestion(store, { id: 'q1', option: 'a', at: at(1), via: 'page' })
    res.store.questions[0].answer.claimedAt = at(30)
    ask.writeQuestions(s.out, res.store)
    const notes = emptyNotes('feat-alpha')
    notes.decisions = [{ verdict: 'commit', code: '654321', at: at(40) }]
    writeNotes(s.out, notes)
    const { queueMessage, markDelivered } = require('../src/hub/inbox.js')
    const q = queueMessage(s.hub, { session: 's1', text: 'hello', now: new Date(T0) })
    markDelivered(s.hub, 's1', q.message.id, new Date(T0 + 50000))
    const picked = serve.pickedFor(s.out, spec, { stateDir: s.hub, sessions: ['s1'] })
    assert.strictEqual(picked.get(String(res.code)), at(30))
    assert.strictEqual(picked.get('654321'), at(40))
    assert.strictEqual(picked.get(q.message.id), at(50))
    fs.writeFileSync(ask.questionsPath(s.out), '{')
    assert.strictEqual(serve.pickedFor(s.out, spec, {}).has(String(res.code)), false, 'a corrupt store claims nothing')
  } finally {
    cleanup(s)
  }
})

async function served(s) {
  const { serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
  const { loadEnvConfig } = require('../src/env/config.js')
  const { config } = loadEnvConfig(s.dir)
  const server = createReviewServer({ ...serverHooks(s.dir, config), token: 'tok' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { base: `http://127.0.0.1:${addr.port}/tok/`, close: () => new Promise((r) => server.close(r)) }
}

const form = (fields) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })

test('served: a queued message goes to the bound agent\'s inbox and the thread; with no agent it is refused', async () => {
  const s = scaffold()
  const before = process.env.SKITTERSPEC_HUB_DIR
  process.env.SKITTERSPEC_HUB_DIR = s.hub
  const srv = await served(s)
  try {
    const v = turn.validateTurn({ message: 'Working on it.', by: 'SKS 1', items: [{ type: 'review', title: 'Phase 1', ref: { phases: [1] } }] })
    turn.writeTurn(s.out, turn.deriveTurn(v.turn, null, turn.turnContext(s.out, 'feat-alpha', null), { at: new Date().toISOString(), spec: 'feat-alpha' }))
    const none = await fetch(srv.base + 'feat-alpha/reply', form({ queue: '1', note: 'anyone?' }))
    assert.strictEqual(none.status, 303)
    assert.match(await (await fetch(new URL(none.headers.get('location'), srv.base))).text(), /not queued/)
    assert.strictEqual(thread.readThread(s.out).present, false, 'a refused message writes no line')

    beat(s.hub, s.wt, s.dir)
    const ok = await fetch(srv.base + 'feat-alpha/reply', form({ queue: '1', note: 'skip the <docs> for now' }))
    assert.strictEqual(ok.status, 303)
    const { listMessages } = require('../src/hub/inbox.js')
    const msgs = listMessages(s.hub, 's1')
    assert.deepStrictEqual(msgs.map((m) => [m.text, m.from, m.deliveredAt]), [['skip the <docs> for now', 'page', null]])
    const line = thread.readThread(s.out).entries.find((e) => e.kind === 'reply')
    assert.deepStrictEqual([line.queued, line.session, line.code, line.item], [true, 's1', msgs[0].id, null])
    const html = await (await fetch(srv.base + 'feat-alpha')).text()
    assert.match(html, /skip the &lt;docs&gt; for now/)
    assert.match(html, /Queued, not interrupting/)
    const empty = await fetch(srv.base + 'feat-alpha/reply', form({ queue: '1', note: '  ' }))
    assert.match(await (await fetch(new URL(empty.headers.get('location'), srv.base))).text(), /type a message, then queue it/)
  } finally {
    await srv.close()
    if (before === undefined) delete process.env.SKITTERSPEC_HUB_DIR
    else process.env.SKITTERSPEC_HUB_DIR = before
    cleanup(s)
  }
})
