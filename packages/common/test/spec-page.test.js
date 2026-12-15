'use strict'

/**
 * The spec page (feat-spec-page-questions phase 2): Questions, Review, Summary
 * and History, served by the review server, with the answer route behind the
 * token. The server is stood up through `serverHooks`, the daemon's own
 * wiring, so what passes here is what ships.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting that a tab renders.
 * The refusals carry the weight: an answer without the token, an answer to a
 * question already answered, a GET on the write route, and markup in a
 * question showing as text. Timestamps are computed, never written in.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const page = require('../src/env/specpage.js')
const ask = require('../src/env/ask.js')
const { serverHooks, createReviewServer, startReviewServer, routeFor } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath, writeNotes, emptyNotes } = require('../src/env/review.js')
const { writeReport, recordReport, emptyReport } = require('../src/env/report.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()
const HOUR = 60 * 60 * 1000

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

// One spec with a worktree holding a change, and two phase files.
function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-specpage-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\n')
  const sd = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(sd, { recursive: true })
  fs.writeFileSync(path.join(sd, '00-overview.md'), '# feat-alpha\n\n> **Type:** Feature\n')
  fs.writeFileSync(path.join(sd, '01-engine.md'), '# Phase 1 — The engine ✅\n\n> **Status:** Done\n')
  fs.writeFileSync(path.join(sd, '02-page.md'), '# Phase 2 — The page 🔄\n\n> **Status:** In progress\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\ntwo\n')
  return { dir, wt, out: reviewOutPath(dir, 'feat-alpha', null) }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function serve(dir, token = 'tok123') {
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  const base = `http://127.0.0.1:${addr.port}/${token}/`
  return { base, port: addr.port, close: () => new Promise((r) => server.close(r)) }
}

function askOne(out, raw) {
  const r = ask.readQuestions(out, 'feat-alpha')
  const added = ask.addQuestion(r.store, ask.validateQuestion(raw).question, { at: iso(-60000) })
  ask.writeQuestions(out, added.store)
  return added.question
}

const form = (fields) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })

// ── pure ─────────────────────────────────────────────────────────────────────

test('the tabs follow decision 22, and the default is the first that needs the reader', () => {
  const html = page.tabsHtml('summary', { openQuestions: 2 })
  const order = [...html.matchAll(/>(Questions|Review|Summary|History)/g)].map((m) => m[1])
  assert.deepStrictEqual(order, ['Questions', 'Review', 'Summary', 'History'])
  assert.match(html, /Questions<b>2<\/b>/)
  assert.match(html, /class="tab on gap" href="\?tab=summary" aria-current="page"/)
  assert.strictEqual(page.pickTab(null, { openQuestions: 1 }), 'questions')
  assert.strictEqual(page.pickTab(null, { openQuestions: 0 }), 'review')
  assert.strictEqual(page.pickTab('nonsense', { openQuestions: 0 }), 'review')
  assert.strictEqual(page.pickTab('history', { openQuestions: 3 }), 'history')
})

test('stays silent: no questions says nothing is open, and shows no form', () => {
  const html = page.questionsPane(ask.emptyQuestions('feat-x'), { action: 'feat-x/answer' })
  assert.match(html, /Nothing is open/)
  assert.doesNotMatch(html, /<form/)
  assert.doesNotMatch(page.tabsHtml('review', { openQuestions: 0 }), /<b>/)
})

test('a question and its options are escaped, never markup', () => {
  let store = ask.emptyQuestions('feat-x')
  const v = ask.validateQuestion({ text: '<img src=x onerror=alert(1)>?', detail: '"quoted" & <b>', options: [{ value: '"><script>', label: '<script>x</script>', hint: "it's <i>" }], free: true })
  store = ask.addQuestion(store, v.question, { at: iso() }).store
  const html = page.questionsPane(store, { action: 'feat-x/answer' })
  assert.doesNotMatch(html, /<img|<script|<b>|<i>/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;\?/)
  assert.match(html, /value="&quot;&gt;&lt;script&gt;"/)
  const answered = ask.answerQuestion(store, { id: 'q1', text: '<svg onload=x>', at: iso() }).store
  assert.doesNotMatch(page.questionsPane(answered, { action: 'a' }), /<svg/)
})

test('history is derived and newest first: reports, verdicts and answered questions', () => {
  let report = emptyReport('feat-x')
  report = recordReport(report, { phase: '1', title: 'Phase 1 built', rows: [{ field: 'Built', value: 'the `engine`', more: [] }], at: iso(-3 * HOUR) })
  const decisions = [{ verdict: 'commit-continue', at: iso(-2 * HOUR), note: null }]
  let qs = ask.emptyQuestions('feat-x')
  qs = ask.addQuestion(qs, ask.validateQuestion({ text: 'Which way?', options: ['left'] }).question, { at: iso(-HOUR) }).store
  qs = ask.answerQuestion(qs, { id: 'q1', option: 'left', at: iso(-HOUR / 2) }).store
  const events = page.historyEvents({ report, decisions, questions: qs.questions })
  assert.deepStrictEqual(events.map((e) => e.kind), ['answer', 'verdict', 'report'])
  const html = page.historyPane(events)
  assert.match(html, /Verdict: Commit &amp; Continue/)
  assert.match(html, /<code class="mono">engine<\/code>/)
  assert.match(page.historyPane([]), /Nothing has happened/)
})

test('since you were here: only after two hours away, and only what came after', () => {
  const name = page.seenCookieName('feat-x')
  const now = Date.now()
  assert.strictEqual(page.sinceFrom(`${name}=${encodeURIComponent(new Date(now - HOUR).toISOString())}`, 'feat-x', now), null)
  const long = new Date(now - 3 * HOUR).toISOString()
  assert.strictEqual(page.sinceFrom(`other=1; ${name}=${encodeURIComponent(long)}`, 'feat-x', now), long)
  assert.strictEqual(page.sinceFrom('', 'feat-x', now), null)
  const html = page.summaryPane({ events: [{ at: new Date(now - HOUR).toISOString(), what: 'Phase 2 reported' }, { at: new Date(now - 4 * HOUR).toISOString(), what: 'old' }], since: long })
  assert.match(html, /Since you were here/)
  assert.match(html, /Phase 2 reported/)
  assert.doesNotMatch(html, />old </)
  assert.doesNotMatch(page.summaryPane({}), /Since you were here/)
})

test('routeFor: the answer route is two segments deep, and the tab rides the query', () => {
  assert.deepStrictEqual(routeFor('/t/feat-x/answer', { token: 't' }), { kind: 'answer', spec: 'feat-x' })
  assert.strictEqual(routeFor('/feat-x/answer', { token: 't' }).kind, 'notfound')
  assert.strictEqual(routeFor('/t/feat-x?tab=history', { token: 't' }).tab, 'history')
})

// ── served ───────────────────────────────────────────────────────────────────

test('served: an open question opens the page on Questions, and a form answer is recorded once', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group should the script target?', options: [{ value: 'rg-a', label: 'rg-a', hint: 'Recommended' }, 'rg-b'], free: true })
    const first = await fetch(s.base + 'feat-alpha')
    const html = await first.text()
    assert.strictEqual(first.status, 200)
    assert.match(html, /<title>Questions · feat-alpha<\/title>/)
    assert.match(html, /Which group should the script target\?/)
    assert.match(html, /action="feat-alpha\/answer"/)
    assert.match(String(first.headers.get('set-cookie')), /^seen_feat-alpha=.*HttpOnly/)

    const sent = await fetch(s.base + 'feat-alpha/answer', form({ id: 'q1', option: 'rg-a', text: 'then redirect it' }))
    assert.strictEqual(sent.status, 303)
    assert.strictEqual(sent.headers.get('location'), '/tok123/feat-alpha?tab=questions')
    const stored = ask.readQuestions(out, 'feat-alpha').store.questions[0].answer
    assert.deepStrictEqual([stored.option, stored.text, stored.via, stored.claimedAt], ['rg-a', 'then redirect it', 'page', null])

    const again = await fetch(s.base + 'feat-alpha/answer', form({ id: 'q1', option: 'rg-b' }))
    assert.strictEqual(again.status, 303)
    const back = again.headers.get('location')
    assert.match(back, /\?tab=questions&err=[0-9a-f]{8}$/)
    assert.match(await (await fetch(new URL(back, s.base))).text(), /q1 is already answered/)
    assert.strictEqual(ask.readQuestions(out, 'feat-alpha').store.questions[0].answer.option, 'rg-a')

    const after = await (await fetch(s.base + 'feat-alpha?tab=questions')).text()
    assert.match(after, /Nothing is open/)
    assert.match(after, /Answered on this page/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a JSON answer gets its code; a bad one is refused and writes nothing', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Go?', options: ['yes', 'no'] })
    const bad = await fetch(s.base + 'feat-alpha/answer', { method: 'POST', body: JSON.stringify({ id: 'q1', text: 'my own words' }) })
    assert.strictEqual(bad.status, 422)
    assert.match(await bad.text(), /takes one of its options/)
    assert.strictEqual(ask.readQuestions(out, 'feat-alpha').store.questions[0].answer, null)
    const ok = await fetch(s.base + 'feat-alpha/answer', { method: 'POST', body: JSON.stringify({ id: 'q1', option: 'no' }) })
    assert.strictEqual(ok.status, 200)
    assert.match((await ok.json()).code, /^\d{6}$/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: the write route refuses a GET, a missing token and an unknown spec', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Go?', options: ['yes'] })
    assert.strictEqual((await fetch(s.base + 'feat-alpha/answer')).status, 404)
    const noToken = await fetch(`http://127.0.0.1:${s.port}/feat-alpha/answer`, form({ id: 'q1', option: 'yes' }))
    assert.strictEqual(noToken.status, 404)
    assert.strictEqual((await fetch(s.base + 'feat-nope/answer', form({ id: 'q1', option: 'yes' }))).status, 404)
    assert.strictEqual(ask.readQuestions(out, 'feat-alpha').store.questions[0].answer, null)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: with nothing open the page opens on Review, the diff page with the tab strip', async () => {
  const { dir } = scaffold()
  const s = await serve(dir)
  try {
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /<nav class="spec-tabs"/)
    assert.match(html, /class="tab on" href="\?tab=review" aria-current="page">Review/)
    assert.match(html, /id="review-data"/)
    assert.doesNotMatch(html, /__REVIEW_TABS__/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: Summary shows the latest report and the phases; History lists every phase report', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    let report = emptyReport('feat-alpha')
    report = recordReport(report, { phase: '1', title: 'Phase 1 built', rows: [{ field: 'Built', value: 'the engine', more: [] }], at: iso(-2 * HOUR) })
    report = recordReport(report, { phase: '2', title: 'Phase 2 built', rows: [{ field: 'Tests', value: '12 passed', more: [] }], at: iso(-HOUR) })
    writeReport(out, report)
    writeNotes(out, { ...emptyNotes('feat-alpha'), decisions: [{ verdict: 'commit', at: iso(-90 * 60000), note: null }] })

    const summary = await (await fetch(s.base + 'feat-alpha?tab=summary')).text()
    assert.match(summary, /Last report, phase 2/)
    assert.match(summary, /12 passed/)
    assert.doesNotMatch(summary, /the engine/, 'only the latest report')
    assert.match(summary, /1 of 2 done/)
    assert.match(summary, /The engine<\/span>/)

    const history = await (await fetch(s.base + 'feat-alpha?tab=history')).text()
    const order = [...history.matchAll(/<strong>(Phase \d reported|Verdict: Commit)<\/strong>/g)].map((m) => m[1])
    assert.deepStrictEqual(order, ['Phase 2 reported', 'Verdict: Commit', 'Phase 1 reported'])
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a corrupt question store is shown as unreadable and answers nothing', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(ask.questionsPath(out), '{ nope')
    const html = await (await fetch(s.base + 'feat-alpha?tab=questions')).text()
    assert.match(html, /could not be read/)
    const sent = await fetch(s.base + 'feat-alpha/answer', { method: 'POST', body: JSON.stringify({ id: 'q1', option: 'yes' }) })
    assert.strictEqual(sent.status, 422)
    assert.strictEqual(fs.readFileSync(ask.questionsPath(out), 'utf8'), '{ nope')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

// ── the turn (feat-turn-page phase 1) ────────────────────────────────────────
//
// WHAT WOULD FOOL A LOOSER VERSION OF THESE: asserting the turn renders. The
// weight is on what must NOT be there: no form on a done or later item, the
// old tabs gone while a turn is posted, and a spec with no turn (or a turn
// that cannot be read, or has nothing left) opening exactly as before.

const turn = require('../src/env/turn.js')

const MANUAL = '# Phase 2 — The page 🔄\n\n> **Status:** In progress\n\n## Tasks\n\n- [x] Build\n\n## Manual steps\n\n- [ ] Check the API is up\n\n```sh\ncurl -s localhost/health\n```\n\n- [ ] Look at the badge\n'

function postTurn(dir, wt, out, items, by = 'SKS 1') {
  const v = turn.validateTurn({ message: 'Phase 2 is built, but I need you.\n\nThree things, in order.', by, items })
  assert.ok(v.ok, v.reason)
  const ctx = turn.turnContext(out, 'feat-alpha', path.join(wt, 'specs', 'in-progress', 'feat-alpha'))
  const t = turn.deriveTurn(v.turn, turn.readTurn(out, 'feat-alpha').store, ctx, { at: iso(), spec: 'feat-alpha' })
  turn.writeTurn(out, t)
  return t
}

function withManual(dir, wt) {
  for (const root of [dir, wt]) fs.writeFileSync(path.join(root, 'specs', 'in-progress', 'feat-alpha', '02-page.md'), MANUAL)
}

const TURN_ITEMS = [
  { type: 'question', title: 'Which group?', ref: { question: 'q1' } },
  { type: 'steps', title: 'Check the API', ref: { phase: 2, step: 1 } },
  { type: 'review', title: 'Phase 2', ref: { phases: [2] } },
]

const fakeTurn = (states, extra = {}) => ({
  version: 1,
  spec: 'feat-x',
  turn: 3,
  by: 'SKS 1',
  posted: iso(-60000),
  message: 'I need <b>you</b>.',
  items: states.map((state, k) => ({ id: `i${k}`, type: ['question', 'steps', 'review'][k % 3], title: `Item <${k}>`, ref: [{ question: 'q1' }, { phase: 2, steps: [1] }, { phases: [2] }][k % 3], state, new: false, since: iso(-60000), ...(state === 'done' ? { answer: { text: `answer ${k}`, at: iso(-30000) } } : {}) })),
  reply: null,
  ...extra,
})

test('openTurn: a turn opens when it was read and lists items, finished or not', () => {
  const t = fakeTurn(['current', 'later'])
  assert.strictEqual(page.openTurn({ present: true, corrupt: false, store: t }), t)
  assert.strictEqual(page.openTurn({ present: false, corrupt: false, store: null }), null, 'no turn posted')
  assert.strictEqual(page.openTurn({ present: true, corrupt: true, store: null }), null, 'a turn nobody can read')
  const over = fakeTurn(['done', 'done'])
  assert.strictEqual(page.openTurn({ present: true, corrupt: false, store: over }), over, 'a turn with nothing left opens on TDone')
  assert.strictEqual(page.openTurn({ present: true, corrupt: false, store: fakeTurn([]) }).items.length, 0, 'a turn that asks for nothing still opens: it is the agent replying')
  assert.strictEqual(page.pickTurnTab(null), 'turn')
  assert.strictEqual(page.pickTurnTab('questions'), 'turn', 'Questions is an item now')
  assert.strictEqual(page.pickTurnTab('steps'), 'turn')
  assert.strictEqual(page.pickTurnTab('history'), 'history')
  assert.strictEqual(page.pickTurnTab('review'), 'review')
})

// The turn view became the thread (feat-hub-thread): its tests are in
// spec-thread.test.js.
