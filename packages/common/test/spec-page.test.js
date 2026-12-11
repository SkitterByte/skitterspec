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
  assert.strictEqual(page.openTurn({ present: true, corrupt: false, store: fakeTurn([]) }), null, 'a turn with no items')
  assert.strictEqual(page.pickTurnTab(null), 'turn')
  assert.strictEqual(page.pickTurnTab('questions'), 'turn', 'Questions is an item now')
  assert.strictEqual(page.pickTurnTab('steps'), 'turn')
  assert.strictEqual(page.pickTurnTab('history'), 'history')
  assert.strictEqual(page.pickTurnTab('review'), 'review')
})

test('turnPane: the message, the bar, done folded, the current open, later grey, and every value escaped', () => {
  let qs = ask.emptyQuestions('feat-x')
  qs = ask.addQuestion(qs, ask.validateQuestion({ text: 'Which group?', options: ['rg-a', 'rg-b'] }).question, { at: iso(-60000) }).store
  const t = fakeTurn(['done', 'current', 'later'])
  t.items[1] = { ...t.items[1], type: 'question', ref: { question: 'q1' }, new: true }
  const html = page.turnPane(t, { questions: qs.questions, guide: [], steps: null, answerAction: 'feat-x/answer', stepAction: 'feat-x/step' })
  assert.match(html, /<div class="agm"><span class="chip">SKS 1<\/span>/)
  assert.match(html, /I need &lt;b&gt;you&lt;\/b&gt;\./)
  assert.doesNotMatch(html, /<b>you<\/b>|<0>|<1>|<2>/)
  const bar = /<ol class="stp"[^>]*>(.*?)<\/ol>/.exec(html)[1]
  assert.deepStrictEqual([...bar.matchAll(/<li class="(\w*)"/g)].map((m) => m[1]), ['dn', 'on', ''])
  assert.match(bar, /2 Question<span class="new">New<\/span>/)
  assert.match(html, /<div class="dnr">.*1 Item &lt;0&gt;.*answer 0/)
  assert.match(html, /<div class="lat"><b>3 Review<\/b>Item &lt;2&gt;<span>after step 2<\/span><\/div>/)
  assert.match(html, /2 of 3, Question/)
  // Only the current item is a form, and its form comes back to the turn.
  assert.strictEqual((html.match(/<form/g) || []).length, 1)
  assert.match(html, /<form class="qs stack g16" method="post" action="feat-x\/answer"><input type="hidden" name="back" value="turn">/)
})

test('turnPane: a steps item is drawn by the step screen, a review item links to the review', () => {
  const guide = [{ n: 2, title: 'The page', steps: [{ n: 1, text: 'Check the API is up', scripts: [{ lang: 'sh', body: 'curl -s localhost/health', result: null }], wantsResult: false }] }]
  const t = fakeTurn(['done', 'current', 'later'])
  const html = page.turnPane(t, { questions: [], guide, steps: { entries: [] }, answerAction: 'a', stepAction: 'feat-x/step' })
  assert.match(html, /Check the API is up/)
  assert.match(html, /curl -s localhost\/health/)
  assert.match(html, /action="feat-x\/step"><input type="hidden" name="back" value="turn">/)
  const review = page.turnPane(fakeTurn(['done', 'done', 'current']), { questions: [], guide, steps: null, answerAction: 'a', stepAction: 'b' })
  assert.match(review, /href="\?tab=review">Open the review/)
  assert.doesNotMatch(review, /<form/, 'a review is answered on the review, never here')
})

test('stays silent: a current item whose question the store lacks, or whose step is done, offers no form', () => {
  const t = fakeTurn(['current', 'later', 'later'])
  const gone = page.turnPane(t, { questions: [], guide: [], steps: null, answerAction: 'a', stepAction: 'b' })
  assert.doesNotMatch(gone, /<form/)
  assert.match(gone, /not in the question store/)
  const unreadable = page.turnPane(t, { questions: null, guide: [], steps: null, answerAction: 'a', stepAction: 'b' })
  assert.match(unreadable, /could not be read/)
  const steps = page.turnPane(fakeTurn(['done', 'current', 'later']), { questions: [], guide: [], steps: null, answerAction: 'a', stepAction: 'b' })
  assert.match(steps, /is done, or no longer open/)
  assert.doesNotMatch(steps, /<form/)
})

test('the turn strip and BackToTurn: the turn first, then About\'s four', () => {
  const t = fakeTurn(['done', 'current', 'later'])
  const strip = page.turnTabsHtml('history', t)
  assert.deepStrictEqual([...strip.matchAll(/>(Your turn|Summary|Spec|History|Reviews)/g)].map((m) => m[1]), ['Your turn', 'Summary', 'Spec', 'History', 'Reviews'])
  assert.match(strip, /Your turn<b>2 of 3<\/b>/)
  assert.doesNotMatch(strip, />Questions|>Steps|>Review</)
  assert.match(page.backToTurnHtml(t), /It’s your turn on this spec: 2 of 3, Item &lt;1&gt;<a href="\?tab=turn">Go back<\/a>/)
  assert.match(page.turnCss(), /^\/\* ── Your turn[\s\S]*\.agm \{[\s\S]*\.stp \{[\s\S]*end Your turn ── \*\/$/, 'the spec page finds the turn rules in hub.css')
})

test('served: a posted turn opens the spec on it, and a form answer comes back to it', async () => {
  const { dir, wt, out } = scaffold()
  withManual(dir, wt)
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a', 'rg-b'] })
    postTurn(dir, wt, out, TURN_ITEMS)
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /<title>Your turn · feat-alpha<\/title>/)
    assert.match(html, /<div class="agm"/)
    assert.match(html, /1 of 3, Question/)
    assert.match(html, /\.stp \{/, 'the turn rules are on the page')
    assert.strictEqual((html.match(/<form/g) || []).length, 1, 'only the current item is a form')
    assert.match(html, /<div class="lat"><b>2 Steps<\/b>Check the API/)
    assert.doesNotMatch(html, /href="\?tab=questions"|href="\?tab=steps"/, 'Steps and Questions are items, not tabs')
    // Asked for by name, Questions is the turn too.
    assert.match(await (await fetch(s.base + 'feat-alpha?tab=questions')).text(), /<title>Your turn · feat-alpha<\/title>/)

    const sent = await fetch(s.base + 'feat-alpha/answer', form({ id: 'q1', option: 'rg-a', back: 'turn' }))
    assert.strictEqual(sent.status, 303)
    assert.strictEqual(sent.headers.get('location'), '/tok123/feat-alpha?tab=turn')
    const after = await (await fetch(new URL(sent.headers.get('location'), s.base))).text()
    assert.match(after, /<section class="wt/, 'the answer is with the agent')
    assert.doesNotMatch(after, /<form/, 'answered, so nothing opens until the agent posts again')

    const refused = await fetch(s.base + 'feat-alpha/step', form({ phase: '2', step: '1', kind: 'done', back: 'turn' }))
    assert.match(refused.headers.get('location'), /\?tab=turn&err=[0-9a-f]{8}$/)
    assert.match(await (await fetch(new URL(refused.headers.get('location'), s.base))).text(), /not yet/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a steps item is the current form once the question is taken, and posts back to the turn', async () => {
  const { dir, wt, out } = scaffold()
  withManual(dir, wt)
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a'] })
    const r = ask.readQuestions(out, 'feat-alpha')
    const answered = ask.answerQuestion(r.store, { id: 'q1', option: 'rg-a', at: iso(-1000), via: 'page' }).store
    answered.questions[0].answer.claimedAt = iso(-500)
    ask.writeQuestions(out, answered)
    postTurn(dir, wt, out, TURN_ITEMS)
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /<div class="dnr">.*1 Which group\?.*rg-a/)
    assert.match(html, /2 of 3, Steps/)
    assert.match(html, /Check the API is up/)
    const done = await fetch(s.base + 'feat-alpha/step', form({ phase: '2', step: '1', kind: 'done', back: 'turn' }))
    assert.strictEqual(done.status, 303)
    assert.strictEqual(done.headers.get('location'), '/tok123/feat-alpha?tab=turn')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: About holds Summary, Spec, History and Reviews, each with a way back to the turn', async () => {
  const { dir, wt, out } = scaffold()
  withManual(dir, wt)
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a'] })
    postTurn(dir, wt, out, TURN_ITEMS)
    for (const tab of ['summary', 'spec', 'history']) {
      const html = await (await fetch(s.base + `feat-alpha?tab=${tab}`)).text()
      assert.match(html, /<div class="back2">It’s your turn on this spec: 1 of 3, Which group\?<a href="\?tab=turn">Go back<\/a><\/div>/, tab)
      assert.match(html, /Your turn<b>1 of 3<\/b>/, tab)
    }
    const doc = await (await fetch(s.base + 'feat-alpha/doc/02-page.md')).text()
    assert.match(doc, /<a href="\.\.\/\.\.\/feat-alpha\?tab=turn">Go back/)
    const review = await (await fetch(s.base + 'feat-alpha?tab=review')).text()
    assert.match(review, /id="review-data"/)
    assert.match(review, /class="tab on" href="\?tab=review" aria-current="page">Reviews/)
    assert.match(review, /Your turn<b>1 of 3<\/b>/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('stays silent: no turn and a corrupt turn open the page as today; a finished turn says so', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a'] })
    const today = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(today, /<title>Questions · feat-alpha<\/title>/)
    assert.doesNotMatch(today, /<div class="agm"|>Your turn</)
    fs.writeFileSync(turn.turnPath(out), '{')
    assert.strictEqual(await (await fetch(s.base + 'feat-alpha')).text().then((h) => /<title>Questions · feat-alpha<\/title>/.test(h)), true, 'a corrupt turn')
    fs.rmSync(turn.turnPath(out))
    const r = ask.readQuestions(out, 'feat-alpha')
    const answered = ask.answerQuestion(r.store, { id: 'q1', option: 'rg-a', at: iso(-1000), via: 'page' }).store
    answered.questions[0].answer.claimedAt = iso(-500)
    ask.writeQuestions(out, answered)
    postTurn(dir, wt, out, [TURN_ITEMS[0]])
    const over = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(over, /That’s everything for now/, 'a turn with nothing left')
    assert.doesNotMatch(over, /<form|data-poll=|<script>\n\(function \(\) \{\n  var box/, 'nothing to answer, nothing to poll')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

// ── the turn's states (feat-turn-page phase 2) ───────────────────────────────

const status = (state, extra = {}) => ({ state, item: { id: 'i0', type: 'question', title: 'Item <0>' }, sentAt: iso(-50000), ...extra })

test('waiting: Sent, Picked up and Replying, the agent\'s segment, later items may change, and a poll', () => {
  const t = fakeTurn(['current', 'later', 'later'])
  const sent = page.turnPane(t, { status: status('sent'), spec: 'feat-x', questions: [], guide: [] })
  assert.match(sent, /<section class="wt" role="status" data-poll="feat-x\/turn" data-sig="3\|sent">/)
  assert.match(sent, /<span class="live"><\/span>Waiting for SKS 1/)
  assert.match(sent, /<li class="dn">1 Question<span>Sent<\/span><\/li><li class="wt2" aria-current="step">SKS 1<span>Reading your answer<\/span><\/li>/)
  assert.match(sent, /<li class="">2 Steps<span>May change<\/span>/)
  assert.match(sent, /<span>may change<\/span><\/div>/)
  assert.match(sent, /You can leave this page/)
  assert.match(sent, /href="\?tab=turn" data-refresh>Refresh/)
  assert.doesNotMatch(sent, /<form/, 'nothing answerable while the agent has it')
  assert.doesNotMatch(sent, /<li class="dn">Picked up/)

  const now = Date.now()
  const replying = page.turnPane(t, { status: status('replying', { since: new Date(now - 40000).toISOString() }), spec: 'feat-x', now })
  assert.match(replying, /<li class="dn">Picked up<span>/)
  assert.match(replying, /<li class="on">Replying<span data-since="[^"]+">for 40s<\/span>/)
  assert.strictEqual(page.forWords(40000), '40s')
  assert.strictEqual(page.forWords(5 * 60000), '5m')
})

test('not picked up: amber, the engine\'s reason, and the command for the agent\'s tab', () => {
  const t = fakeTurn(['current', 'later'])
  const stuck = page.turnPane(t, { status: status('not-picked-up', { because: 'no-wait' }), unread: turn.unreadWords({ name: 'SKS 1', state: 'waiting' }, 'feat-x'), spec: 'feat-x' })
  assert.match(stuck, /<section class="wt amb"/)
  assert.match(stuck, /Sent, but not picked up/)
  assert.match(stuck, /SKS 1 may be stopped at a prompt in its tab/)
  assert.match(stuck, /<pre class="sc">\/spec-resume feat-x<\/pre>/)
  assert.match(stuck, /SKS 1<span>Not picked up<\/span>/)
  const busy = page.turnPane(t, { status: status('not-picked-up'), unread: turn.unreadWords({ name: 'SKS 1', state: 'working' }, 'feat-x'), spec: 'feat-x' })
  assert.match(busy, /is busy and will read it when it stops/)
  assert.doesNotMatch(busy, /\/spec-resume/, 'a busy agent needs no command')
  const none = page.turnPane(t, { status: status('not-picked-up'), unread: turn.unreadWords(null, 'feat-x'), spec: 'feat-x' })
  assert.match(none, /No agent is open on it/)
  assert.match(none, /in a new session in this project/)
  assert.match(none, /\/spec-resume feat-x/)
  const unsure = page.turnPane(t, { status: status('not-picked-up', { because: 'cannot-tell' }), spec: 'feat-x' })
  assert.match(unsure, /cannot tell whether an agent is open/)
})

test('a reply: one line when nothing changed, on top with New items when the plan did', () => {
  const same = fakeTurn(['done', 'current', 'later'], { reply: { text: 'rg-a it is. Nothing changes.', changed: false, at: iso(-1000) } })
  const html = page.turnPane(same, { questions: [], guide: [], spec: 'feat-x' })
  assert.match(html, /<div class="vd read">.*<b>SKS 1 has your answer\.<\/b> rg-a it is\. Nothing changes\./)
  assert.doesNotMatch(html, /<div class="agm">.*<ol class="stp"/, 'the reply leads, not the message')
  assert.match(html, /<details><summary>SKS 1’s message<\/summary><div class="agm">/)

  const changed = fakeTurn(['done', 'current', 'later'], { reply: { text: 'The CTO needs to add a profile first.', changed: true, at: iso(-1000) } })
  changed.items[1].new = true
  const ch = page.turnPane(changed, { questions: [], guide: [], spec: 'feat-x' })
  assert.ok(ch.indexOf('class="chg"') < ch.indexOf('class="stp"'), 'the reply goes on top')
  assert.match(ch, /SKS 1 replied, and changed the plan\./)
  assert.match(ch, /2 Steps<span class="new">New<\/span>/)
  assert.match(ch, /<b>3 Review<\/b>Item &lt;2&gt;<span>after step 2<\/span>/)
})

test('done: that\'s everything, the done items, and the next spec that needs you', () => {
  const t = fakeTurn(['done', 'done'], { reply: { text: 'Committed phase 5.', changed: false, at: iso() } })
  const html = page.turnPane(t, { nextUp: { spec: 'feat-batch', type: 'question', title: 'Keep rows?', more: 2 } })
  assert.match(html, /That’s everything for now/)
  assert.match(html, /Committed phase 5\. SKS 1 is carrying on with the work\./)
  assert.strictEqual((html.match(/class="dnr"/g) || []).length, 2)
  assert.match(html, /<b>Question<\/b>, then 2 more: Keep rows\?/)
  assert.match(html, /<a class="btn pri" href="feat-batch">Open it<\/a>/)
  assert.match(page.turnPane(t, {}), /Nothing else on this project is waiting on you/)
})

test('served: the turn reads with its status, the waiting page polls, and an open item does not', async () => {
  const { dir, wt, out } = scaffold()
  withManual(dir, wt)
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a'] })
    postTurn(dir, wt, out, TURN_ITEMS)
    const open = await (await fetch(s.base + 'feat-alpha')).text()
    assert.doesNotMatch(open, /data-poll=|Date\.parse\(since/, 'nothing in flight: no poll')
    const before = await (await fetch(s.base + 'feat-alpha/turn')).json()
    assert.strictEqual(before.status, null)

    await fetch(s.base + 'feat-alpha/answer', form({ id: 'q1', option: 'rg-a', back: 'turn' }))
    const read = await (await fetch(s.base + 'feat-alpha/turn')).json()
    assert.ok(['sent', 'not-picked-up'].includes(read.status.state), read.status.state)
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /data-poll="feat-alpha\/turn"/)
    assert.match(html, /Date\.parse\(since/, 'the poll script rides only with a waiting page')
    assert.match(html, /data-refresh>Refresh/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a finished turn names the next spec on the server whose turn is open', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    const other = reviewOutPath(dir, 'feat-beta', null)
    turn.writeTurn(other, { version: 1, spec: 'feat-beta', turn: 1, by: null, posted: iso(-HOUR), message: 'm', items: [{ id: 'q1', type: 'question', title: 'Keep rows?', ref: { question: 'q1' }, state: 'current' }, { id: 'r', type: 'review', title: 'P1', ref: { phases: [1] }, state: 'later' }], reply: null })
    turn.writeTurn(out, { version: 1, spec: 'feat-alpha', turn: 2, by: 'SKS 1', posted: iso(), message: 'm', items: [{ id: 'r', type: 'review', title: 'P2', ref: { phases: [2] }, state: 'done', answer: { text: 'commit', at: iso() } }], reply: null })
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /That’s everything for now/)
    assert.match(html, /1 P2.*commit/)
    const { nextUpFor } = require('../src/env/serve.js')
    assert.deepStrictEqual(
      (({ spec, type, title, more }) => ({ spec, type, title, more }))(nextUpFor(dir, ['feat-alpha', 'feat-beta', 'feat-nobody'], 'feat-alpha')),
      { spec: 'feat-beta', type: 'question', title: 'Keep rows?', more: 1 },
    )
    assert.strictEqual(nextUpFor(dir, ['feat-alpha'], 'feat-alpha'), null, 'stays silent: nothing else is open')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('on a phone the turn keeps its words readable: the spec page carries the turn\'s narrow rules', () => {
  const css = page.turnCss()
  assert.match(css, /@media \(max-width: 760px\) \{[\s\S]*\.spec \.agm \{ font-size:15px/)
  assert.match(css, /\.spec \.stp \{ font-size:14px/)
})

test('on a phone the turn fits: short times on a second line, no position chip, framed without its own header', () => {
  const now = Date.parse('2026-12-09T14:10:00Z')
  assert.strictEqual(page.shortWhen('2026-12-09T13:56:30Z', now), '13:56 UTC')
  assert.strictEqual(page.shortWhen('2026-12-07T09:05:00Z', now), '7 Dec 09:05 UTC')
  assert.strictEqual(page.shortWhen('nonsense', now), '')
  const t = fakeTurn(['done', 'current', 'later'])
  const html = page.turnPane(t, { questions: [], guide: [], spec: 'feat-x' })
  assert.match(html, /<div class="dnr">.*?<div><span>1 Item &lt;0&gt;<\/span><span class="small muted">answer 0 · /)
  assert.doesNotMatch(html, /class="chip needs">\d+ of \d+/, 'the bar says where this is')
  assert.match(html, /<section class="stack g16" aria-label="2 of 3, Steps">/)
  const css = page.turnCss()
  assert.match(css, /\.framed \.spec-head \{ display:none \}/)
  assert.match(css, /\.vd\.read svg, \.dnr svg \{ width:15px;height:15px/, 'an icon never fills the screen')
  assert.match(css, /\.spec \.stp li:not\(\.on\):not\(\.wt2\) span:not\(\.new\) \{ display:none \}/)
  const full = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: html, strip: '<nav></nav>' })
  assert.match(full, /window\.top !== window\) document\.body\.classList\.add\('framed'\)/)
})
