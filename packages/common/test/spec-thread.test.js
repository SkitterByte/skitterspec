'use strict'

// The spec page as a thread with one reply box (feat-hub-thread phase 1).
//
// WHAT WOULD FOOL A LOOSER VERSION OF THESE: asserting the thread renders.
// The weight is on what must NOT be there: a second form or Send beside the
// reply box, the old turn bar and "may change" plan, counts, a reply applied
// to an item the reader did not see, and markup from any text that arrived
// through a file or a browser.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const page = require('../src/env/specpage.js')
const ask = require('../src/env/ask.js')
const turn = require('../src/env/turn.js')
const thread = require('../src/env/thread.js')
const { serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath, readPending } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()
const HOUR = 60 * 60 * 1000

// ── pure ─────────────────────────────────────────────────────────────────────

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

function oneQuestion(raw = { text: 'Spec the <double-press> bug now?', detail: 'It isn\'t this spec\'s to fix.', options: ['Spec it now', 'Not <now>'] }) {
  return ask.addQuestion(ask.emptyQuestions('feat-x'), ask.validateQuestion(raw).question, { at: iso(-60000) }).store.questions
}

const sends = (html) => (html.match(/type="submit" data-send/g) || []).length

test('a question waits: the message, the question once, its options as chips in the one reply box', () => {
  const t = fakeTurn(['current', 'later'])
  const { body, foot } = page.threadPane(t, { questions: oneQuestion(), guide: [], replyAction: 'feat-x/reply', passId: 'reply-abc' })
  assert.match(body, /<article class="msg ag" data-k="t-[^"]+"><div class="who"><span class="tag mono">SKS 1<\/span>/)
  // The question sits inside the message that asks it (decision 11).
  assert.match(body, /<article class="msg ag"[^>]*>(?:(?!<\/article>).)*<h2 class="ask-h">Spec the/)
  assert.match(body, /I need &lt;b&gt;you&lt;\/b&gt;\./)
  assert.match(body, /<h2 class="ask-h">Spec the &lt;double-press&gt; bug now\?<\/h2>/)
  assert.match(body, /It isn&#39;t this spec&#39;s to fix\./)
  assert.doesNotMatch(body + foot, /<b>you<\/b>|<double-press>|Not <now>/, 'every value escaped')
  // One way to answer (rule 1): the reply box is the only form, with one Send.
  assert.doesNotMatch(body, /<form/, 'the thread itself holds no form')
  assert.strictEqual((foot.match(/<form/g) || []).length, 1)
  assert.strictEqual(sends(foot), 1)
  assert.match(foot, /<form class="rbox" method="post" action="feat-x\/reply" data-reply><input type="hidden" name="item" value="i0"><input type="hidden" name="passId" value="reply-abc">/)
  assert.match(foot, /Reply to SKS 1/)
  const chips = [...foot.matchAll(/<button class="opt-chip" type="submit" name="chip" value="([^"]*)" aria-pressed="false"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[1], m[2]])
  const opts = oneQuestion()[0].options
  assert.deepStrictEqual(chips, [[opts[0].value, 'Spec it now'], ['Not &lt;now&gt;', 'Not &lt;now&gt;']], 'values and labels escaped')
  assert.match(foot, /placeholder="Add a note, or type any reply…"/)
  assert.match(foot, /<button class="btn pri send" type="submit" data-send>Send<\/button>/)
  // Only now and next (rule 6): no bar, no numbered later items, no counts.
  assert.doesNotMatch(body + foot, /class="stp"|class="lat"|may change|\d+ of \d+/)
})

test('a review waits: the thread offers the review page verdicts, Commit included (bug-hub-hides-page-commit)', () => {
  const t = fakeTurn(['done', 'done', 'current'])
  const committing = page.threadPane(t, { questions: [], guide: [], verdictSet: 'committing' })
  assert.match(committing.body, /<h2 class="ask-h">Your verdict on phase 2<\/h2>/)
  assert.match(committing.body, /<a href="\?tab=review">Open the changes<\/a>/)
  const labels = (f) => [...f.matchAll(/class="opt-chip"[^>]*>([^<]*)</g)].map((m) => m[1])
  // Every verdict where the reader is (bug-hub-hides-page-commit): the
  // thread offers the review page's own set, Commit included.
  assert.deepStrictEqual(labels(committing.foot), ['Commit', 'Commit &amp; continue', 'Request changes'])
  assert.match(committing.foot, /value="changes" aria-pressed="false" data-ph="What should change\?"/)
  assert.deepStrictEqual(labels(page.threadPane(t, { questions: [], guide: [], verdictSet: 'authoring' }).foot), ['Commit &amp; Start', 'Commit', 'Request changes'])
  assert.deepStrictEqual(labels(page.threadPane(t, { questions: [], guide: [], verdictSet: 'fix' }).foot), ['Commit', 'Request changes'])
  assert.deepStrictEqual(labels(page.threadPane(t, { questions: [], guide: [], verdictSet: 'nonsense' }).foot), ['Commit', 'Commit &amp; continue', 'Request changes'], 'an unknown set is the committing one')
  assert.strictEqual(sends(committing.foot), 1)
  assert.deepStrictEqual(page.verdictChips('final'), ['complete', 'push', 'pr', 'changes'])
  assert.strictEqual(page.verdictWord('discuss'), 'Discuss')
})

test('a step is a card in the agent\'s message, answered from the one box (phase 4)', () => {
  const guide = [{ n: 2, title: 'The page', steps: [{ n: 1, text: 'Check the API is up', scripts: [{ lang: 'sh', body: 'curl -s localhost/health', result: null }], wantsResult: false }] }]
  const { body, foot } = page.threadPane(fakeTurn(['done', 'current', 'later']), { questions: [], guide, steps: { entries: [] }, stepAction: 'feat-x/step' })
  assert.match(body, /<article class="msg ag"[^>]*>(?:(?!<\/article>).)*<section class="ask stepcard" data-item="i1">/, 'the step sits inside the message')
  assert.doesNotMatch(body, /<form/, 'one form to answer it: the box')
  assert.strictEqual(sends(foot), 1)
  assert.match(foot, />Done<\/button>/)
})

test('stays silent: a question the store lacks, an unreadable store or a done step offer no form and no box', () => {
  const t = fakeTurn(['current', 'later'])
  const gone = page.threadPane(t, { questions: [], guide: [] })
  assert.match(gone.body, /not in the question store/)
  assert.strictEqual(gone.foot.includes('opt-chip'), false, 'no chips for a question nobody can read')
  const unreadable = page.threadPane(t, { questions: null, guide: [] })
  assert.match(unreadable.body, /could not be read/)
  const step = page.threadPane(fakeTurn(['done', 'current']), { questions: [], guide: [] })
  assert.match(step.body, /is done, or no longer open/)
  assert.doesNotMatch(step.body + step.foot, /<form/)
})

test('finished things fold: earlier turns to one line with Show, done items to one line each', () => {
  const t = fakeTurn(['done', 'current'])
  const log = {
    entries: [
      { kind: 'turn', at: iso(-3 * HOUR), turn: 1, by: 'SKS 1', message: 'Phase 1 is <built>.' },
      { kind: 'reply', at: iso(-2 * HOUR), item: { type: 'review', title: 'Phase 1' }, chip: 'Commit & continue', note: null },
      { kind: 'turn', at: iso(-HOUR), turn: 2, by: 'SKS 1', message: 'Phase 2 is built.' },
      { kind: 'reply', at: iso(-HOUR / 2), item: { type: 'review', title: 'Phase 2' }, chip: 'Commit', note: 'Looks <fine>' },
      { kind: 'turn', at: t.posted, turn: 3, by: 'SKS 1', message: t.message },
      { kind: 'reply', at: iso(-1000), item: { title: 'Which?' }, chip: 'Spec it now', note: 'yes <please>' },
    ],
    unreadable: 1,
    skipped: 0,
  }
  const { body } = page.threadPane(t, { questions: oneQuestion(), guide: [], thread: log })
  assert.match(body, /<details class="fold" data-k="fold" data-fold="earlier"><summary>.*<span>2 earlier turns<\/span><span class="show">Show<\/span><\/summary>/)
  assert.match(body, /Phase 1 is &lt;built&gt;\./)
  assert.match(body, /Looks &lt;fine&gt;/)
  assert.match(body, /1 entry of this thread could not be read/)
  assert.match(body, /<article class="msg you" data-k="r-[^"]+"><div class="bub"><strong>Spec it now<\/strong><div class="note"><p>yes &lt;please&gt;<\/p><\/div><\/div>/)
  assert.strictEqual((body.match(/<article class="msg ag"/g) || []).length, 1, 'only the latest turn shows in full')
  assert.match(body, /<div class="dnr">.*<span>Item &lt;0&gt;<\/span><span class="small muted">answer 0 · /)
})

test('a turn the log has not got is still shown, and its report rides under the latest message', () => {
  const t = fakeTurn(['current'])
  const report = { at: iso(-30000), rows: [{ field: 'Tests', value: '6103 passed <ok>' }] }
  const { body } = page.threadPane(t, { questions: oneQuestion(), guide: [], thread: { entries: [], unreadable: 0, skipped: 0 }, report })
  assert.match(body, /<article class="msg ag"[^>]*>.*I need &lt;b&gt;you&lt;\/b&gt;.*<table class="rep"><tbody><tr><th scope="row">Tests<\/th><td>6103 passed &lt;ok&gt;<\/td><\/tr>/)
  const old = page.threadPane(t, { questions: oneQuestion(), guide: [], thread: { entries: [{ kind: 'turn', at: iso(-HOUR), turn: 2, message: 'before' }, { kind: 'turn', at: t.posted, turn: 3, message: t.message }], unreadable: 0, skipped: 0 }, report: { at: iso(-2 * HOUR), rows: [{ field: 'Tests', value: 'stale' }] } })
  assert.doesNotMatch(old.body, /stale/, 'a report older than the turn before it is not this turn\'s')
})

test('the Next line is the agent\'s one line, and absent when it gave none', () => {
  const html = page.turnPane(fakeTurn(['current'], { next: 'Point the <hub> at the relay' }), { questions: oneQuestion(), guide: [] })
  assert.match(html, /<p class="nxt" data-k="nxt"><b>Next<\/b><span>Point the &lt;hub&gt; at the relay<\/span><\/p>/)
  assert.doesNotMatch(page.turnPane(fakeTurn(['current']), { questions: oneQuestion(), guide: [] }), /class="nxt"/)
})

test('the agent\'s name: the bound agent first, then the turn\'s, never "The agent"', () => {
  const bound = page.threadPane(fakeTurn(['current']), { questions: oneQuestion(), guide: [], agentName: 'SKS 4' })
  assert.match(bound.foot, /Reply to SKS 4/)
  const none = page.threadPane(fakeTurn(['current'], { by: null }), { questions: oneQuestion(), guide: [] })
  assert.match(none.foot, /Reply to Agent/)
  assert.doesNotMatch(none.body + none.foot, /The agent/)
})

test('the strip and the way back: the thread, then About this spec, and no counts', () => {
  const t = fakeTurn(['done', 'current', 'later'])
  const strip = page.turnTabsHtml('history', t)
  assert.deepStrictEqual([...strip.matchAll(/>(Thread|Summary|Spec|History|Reviews)</g)].map((m) => m[1]), ['Thread', 'Summary', 'Spec', 'History', 'Reviews'])
  assert.match(strip, /About this spec/)
  assert.doesNotMatch(strip, /<b>|of 3/)
  assert.match(page.backToTurnHtml(t), /<div class="back2">Waiting on you: Item &lt;1&gt;<a href="\?tab=turn">Back to the thread<\/a><\/div>/)
})

test('the page: the thread grows by key, the reply box is its own live part with its script; no box, no script', () => {
  const t = page.threadPane(fakeTurn(['current']), { questions: oneQuestion(), guide: [] })
  const full = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: t.body, foot: t.foot, strip: '<nav></nav>' })
  assert.match(full, /<title>Thread · feat-x<\/title>/)
  assert.ok(full.indexOf('data-live="main"') < full.indexOf('</main>') && full.indexOf('</main>') < full.indexOf('<div class="rfoot" data-live="foot">'), 'the box is after the thread, a live part of its own')
  assert.match(full, /<main class="stack g16 pad thread" data-live="main" data-live-keyed="data-k">/, 'the thread is patched by key, never redrawn whole')
  assert.match(full, /<button class="newmsg" type="button" data-newmsg hidden>New message ↓<\/button>/)
  assert.match(full, /live:added/, 'a new message is followed, or a pill is shown')
  assert.match(full, /'content-type': 'application\/json'/, 'a reply is sent in place, not by reloading the page')
  assert.match(full, /form\[data-reply\]/)
  assert.match(full, /e\.metaKey \|\| e\.ctrlKey/, '⌘⏎ sends')
  const none = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: '<p>x</p>', strip: '<nav></nav>' })
  assert.doesNotMatch(none, /<div class="rfoot"|form\[data-reply\]/)
  const css = page.turnCss()
  assert.match(css, /\.opt-chip\[aria-pressed="true"\] \{ background:var\(--accent-tint\);border-color:var\(--accent\)/)
  assert.match(css, /@media \(max-width: 760px\) \{\n  \.opt-chip \{ min-height:44px/)
  assert.match(css, /\.rbox \.rb-t \{ font-size:16px \}/, 'no iOS zoom on a phone')
})

const status = (state, extra = {}) => ({ state, item: { id: 'i0', type: 'question', title: 'Item <0>' }, sentAt: iso(-50000), ...extra })

test('waiting: no panel, the question stays in its message, and the box takes a queued message instead', () => {
  const t = fakeTurn(['current', 'later'])
  const { body, foot } = page.threadPane(t, { status: status('sent'), spec: 'feat-x', questions: oneQuestion(), guide: [] })
  assert.doesNotMatch(body, /class="whn"|has your answer|data-poll=|data-refresh|class="trk"|class="wt/, 'status lives in the receipt, never a panel')
  assert.match(body, /<h2 class="ask-h">Spec the/, 'what was asked stays where it was asked')
  assert.match(foot, /<input type="hidden" name="queue" value="1"><label class="rb-l small" for="rb-note">SKS 1 is on it · a message waits for it<\/label>/)
  assert.doesNotMatch(foot, /opt-chip|name="item"/)
  assert.match(foot, /<div class="chips" role="group" aria-label="Options"><\/div>/, 'the box keeps its shape')
  assert.match(foot, /<button class="btn pri send" type="submit" data-send data-word="Queue">Queue<\/button>/)
  assert.strictEqual(sends(foot), 1)
})

test('nothing is waiting: the box says so, the thread names the next spec, and the box still takes a message', () => {
  const t = fakeTurn(['done', 'done'], { reply: { text: 'Committed phase 5.', changed: false, at: iso() } })
  const { body, foot } = page.threadPane(t, { nextUp: { spec: 'feat-batch', type: 'question', title: 'Keep <rows>?' } })
  assert.match(body, /Committed phase 5\./)
  assert.match(foot, /Nothing is waiting on you · message SKS 1/)
  assert.match(body, /<a href="feat-batch">Next for you: feat-batch — Keep &lt;rows&gt;\?<\/a>/)
  assert.match(foot, /name="queue" value="1"/, 'the reply box never closes')
})

test('a turn that asks for nothing is the agent replying: the conversation stays open, the box stays', () => {
  const t = fakeTurn([], { message: 'Got it: step cards go first.', reply: { text: 'Phase 3 goes ahead.', changed: false } })
  const entries = [
    { kind: 'turn', at: iso(-120000), turn: 2, message: 'Which first?', items: [{ id: 'q1', type: 'question', title: 'Receipt check' }] },
    { kind: 'reply', at: iso(-90000), item: { id: 'q1', type: 'question', title: 'Receipt check' }, chip: 'Step cards', code: '408082', via: 'page' },
    { kind: 'turn', at: t.posted, turn: 3, message: 'Got it: step cards go first.', items: [] },
  ]
  const { body, foot } = page.threadPane(t, { thread: { entries, unreadable: 0, skipped: 0, present: true }, picked: new Map([['408082', iso(-80000)]]) })
  assert.doesNotMatch(body, /class="fold"/, 'nothing folds without a verdict')
  const order = ['Which first?', 'Receipt check', '<strong>Step cards</strong>', 'Got it: step cards go first.'].map((x) => body.indexOf(x))
  assert.ok(order.every((k, i) => k > -1 && (i === 0 || k > order[i - 1])), 'message, what it asked, the reply, the next message: in time order')
  assert.match(body, /<p class="ask-h was">Receipt check<\/p>/, 'an earlier question is a line inside its own message')
  assert.match(foot, /name="queue" value="1"/, 'the box takes a message')
})

test('every part of the thread carries a key, so a live update adds and never re-lays out', () => {
  const t = fakeTurn(['current'], { next: 'Phase 4' })
  const log = { entries: [{ kind: 'turn', at: t.posted, turn: 3, message: t.message }, { kind: 'reply', at: iso(-1000), note: 'hi', queued: true }], unreadable: 1, skipped: 0 }
  const { body } = page.threadPane(t, { questions: oneQuestion(), guide: [], thread: log, error: 'nope' })
  const top = body.match(/<(?:article|section|p|details|div)\b[^>]*>/g).filter((tag, k, all) => true)
  // Each top-level part opens with a data-k; check every top-level opener.
  const depth0 = []
  let d = 0
  for (const m of body.matchAll(/<(\/?)(article|section|p|details|div)\b[^>]*>/g)) {
    if (m[1]) d--
    else {
      if (d === 0) depth0.push(m[0])
      d++
    }
  }
  assert.ok(depth0.length >= 5, 'error, unreadable, turn, reply, stall, next')
  for (const tag of depth0) assert.match(tag, /data-k="[^"]+"/, tag)
  assert.ok(top.length)
})

// ── served ───────────────────────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-thread-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }))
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
  return { base: `http://127.0.0.1:${addr.port}/${token}/`, close: () => new Promise((r) => server.close(r)) }
}

function askOne(out, raw) {
  const r = ask.readQuestions(out, 'feat-alpha')
  const added = ask.addQuestion(r.store, ask.validateQuestion(raw).question, { at: iso(-60000) })
  ask.writeQuestions(out, added.store)
  return added.question
}

function postTurn(wt, out, items, extra = {}) {
  const v = turn.validateTurn({ message: 'Phase 2 is built, but I need you.', by: 'SKS 1', items, ...extra })
  assert.ok(v.ok, v.reason)
  const ctx = turn.turnContext(out, 'feat-alpha', path.join(wt, 'specs', 'in-progress', 'feat-alpha'))
  const t = turn.deriveTurn(v.turn, turn.readTurn(out, 'feat-alpha').store, ctx, { at: iso(), spec: 'feat-alpha' })
  turn.writeTurn(out, t)
  return t
}

const form = (fields) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })

test('served: a question answered through the reply box lands in its store and in the thread', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    const q = askOne(out, { text: 'Spec it?', options: ['Spec it now', 'Not now'] })
    postTurn(wt, out, [{ type: 'question', title: 'Spec it?', ref: { question: q.id } }], { next: 'Phase 3, if you say yes' })
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /<title>Thread · feat-alpha<\/title>/)
    assert.strictEqual(sends(html), 1, 'one Send on the page')
    assert.match(html, /action="feat-alpha\/reply"/)
    assert.match(html, /<p class="nxt" data-k="nxt"><b>Next<\/b>/)
    // Asked for by name, Questions is the thread too.
    assert.match(await (await fetch(s.base + 'feat-alpha?tab=questions')).text(), /<title>Thread · feat-alpha<\/title>/)

    const value = q.options[0].value
    const sent = await fetch(s.base + 'feat-alpha/reply', form({ item: q.id, chip: value, note: 'yes <now>' }))
    assert.strictEqual(sent.status, 303)
    assert.strictEqual(sent.headers.get('location'), '/tok123/feat-alpha?tab=turn')
    const stored = ask.readQuestions(out, 'feat-alpha').store.questions[0].answer
    assert.strictEqual(stored.option, value)
    assert.strictEqual(stored.text, 'yes <now>')
    const log = thread.readThread(out).entries.filter((e) => e.kind === 'reply')
    assert.strictEqual(log.length, 1, 'one line per reply, not one per store and one per route')
    assert.deepStrictEqual([log[0].chip, log[0].note, log[0].item.id], ['Spec it now', 'yes <now>', q.id])
    const after = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(after, /<article class="msg you" data-k="r-[^"]+"><div class="bub"><strong>Spec it now<\/strong><div class="note"><p>yes &lt;now&gt;<\/p>/)
    assert.match(after, /is on it · a message waits for it/, 'the answer is with the agent, and the box says so')
    // The page sends in place, as JSON: the same reply, and no redirect.
    const queued = await fetch(s.base + 'feat-alpha/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queue: '1', note: 'and one more thing' }) })
    // No agent runs in this test, so the message is refused in words the box shows.
    assert.strictEqual(queued.status, 422)
    assert.match(await queued.text(), /no agent is open on this spec|cannot tell which agent/)
    assert.strictEqual(queued.headers.get('location'), null, 'never a redirect')
    assert.match(after, /class="rcpt small" role="status" aria-live="polite">.*Sent .*Waiting for SKS 1 to pick it up|class="rcpt small" role="status" aria-live="polite">.*Sent .*Waiting for Agent to pick it up/)
    assert.doesNotMatch(after, /class="opt-chip"/, 'no chips while the agent has it')
    assert.match(after, /name="queue" value="1"/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a refused reply goes back to the thread with the reason, and changes nothing', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    const q = askOne(out, { text: 'Spec it?', options: ['Yes'] })
    postTurn(wt, out, [{ type: 'question', title: 'Spec it?', ref: { question: q.id } }])
    const stale = await fetch(s.base + 'feat-alpha/reply', form({ item: 'q99', chip: 'yes' }))
    assert.strictEqual(stale.status, 303)
    assert.match(stale.headers.get('location'), /\?tab=turn&err=[0-9a-f]{8}$/)
    assert.match(await (await fetch(new URL(stale.headers.get('location'), s.base))).text(), /the page was out of date/)
    const empty = await fetch(s.base + 'feat-alpha/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: q.id }) })
    assert.strictEqual(empty.status, 422)
    assert.match(await empty.text(), /pick an option or type a reply/)
    assert.ok(!ask.readQuestions(out, 'feat-alpha').store.questions[0].answer)
    assert.strictEqual(thread.readThread(out).present, false, 'a refusal writes no line')
    assert.strictEqual((await fetch(s.base + 'feat-alpha/reply')).status, 404, 'a GET is not a route')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: Request changes is held as a pass with the note and needs one; an unknown chip is refused', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postTurn(wt, out, [{ type: 'review', title: 'Phase 2', ref: { phases: [2] } }])
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /Your verdict on phase 2/)
    assert.match(html, /name="chip" value="commit-continue"/, 'the thread offers Commit & Continue')
    const json = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
    const bad = await fetch(s.base + 'feat-alpha/reply', json({ item: 'review-2', chip: 'delete-everything' }))
    assert.strictEqual(bad.status, 422)
    const bare = await fetch(s.base + 'feat-alpha/reply', json({ item: 'review-2', chip: 'changes' }))
    assert.strictEqual(bare.status, 422)
    assert.match(await bare.text(), /say what should change/)
    assert.strictEqual((readPending(out, 'feat-alpha').pending.passes || []).length, 0)
    const ok = await fetch(s.base + 'feat-alpha/reply', json({ item: 'review-2', chip: 'changes', note: 'Rename <it>', passId: 'reply-one' }))
    assert.strictEqual(ok.status, 200, await ok.clone().text())
    const passes = readPending(out, 'feat-alpha').pending.passes
    assert.strictEqual(passes.length, 1)
    assert.strictEqual(passes[0].blob.verdict, 'changes')
    assert.strictEqual(passes[0].blob.phase, 2)
    assert.deepStrictEqual(passes[0].blob.comments.map((c) => [c.file, c.note]), [['(review)', 'Rename <it>']])
    const again = await fetch(s.base + 'feat-alpha/reply', json({ item: 'review-2', chip: 'changes', note: 'Rename <it>', passId: 'reply-one' }))
    assert.strictEqual(again.status, 200)
    assert.strictEqual(readPending(out, 'feat-alpha').pending.passes.length, 1, 'a retried Send is the same press')
    const log = thread.readThread(out).entries.filter((e) => e.kind === 'reply')
    assert.deepStrictEqual(log.map((e) => [e.chip, e.note]), [['Request changes', 'Rename <it>']])
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a note with no verdict is Discuss', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postTurn(wt, out, [{ type: 'review', title: 'Phase 2', ref: { phases: [2] } }])
    const r = await fetch(s.base + 'feat-alpha/reply', form({ item: 'review-2', note: 'Why the new table?' }))
    assert.strictEqual(r.status, 303)
    assert.strictEqual(readPending(out, 'feat-alpha').pending.passes[0].blob.verdict, 'discuss')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: About holds Summary, Spec, History and Reviews, each with a way back to the thread', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    const q = askOne(out, { text: 'Which group?', options: ['rg-a'] })
    postTurn(wt, out, [{ type: 'question', title: 'Which group?', ref: { question: q.id } }])
    for (const tab of ['summary', 'spec', 'history']) {
      const html = await (await fetch(s.base + `feat-alpha?tab=${tab}`)).text()
      assert.match(html, /<div class="back2">Waiting on you: Which group\?<a href="\?tab=turn">Back to the thread<\/a><\/div>/, tab)
      assert.match(html, />Thread<\/a>/, tab)
    }
    const doc = await (await fetch(s.base + 'feat-alpha/doc/02-page.md')).text()
    assert.match(doc, /<a href="\.\.\/\.\.\/feat-alpha\?tab=turn">Back to the thread/)
    const review = await (await fetch(s.base + 'feat-alpha?tab=review')).text()
    assert.match(review, /id="review-data"/)
    assert.match(review, /class="tab on" href="\?tab=review" aria-current="page">Reviews/)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('stays silent: no turn and a corrupt turn open the page as today; a finished turn names the next spec', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    askOne(out, { text: 'Which group?', options: ['rg-a'] })
    const today = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(today, /<title>Questions · feat-alpha<\/title>/)
    assert.doesNotMatch(today, /data-reply|>Thread</)
    fs.writeFileSync(turn.turnPath(out), '{')
    assert.match(await (await fetch(s.base + 'feat-alpha')).text(), /<title>Questions · feat-alpha<\/title>/, 'a corrupt turn')
    const other = reviewOutPath(dir, 'feat-beta', null)
    turn.writeTurn(other, { version: 1, spec: 'feat-beta', turn: 1, by: null, posted: iso(-HOUR), message: 'm', items: [{ id: 'q1', type: 'question', title: 'Keep rows?', ref: { question: 'q1' }, state: 'current' }], reply: null })
    turn.writeTurn(out, { version: 1, spec: 'feat-alpha', turn: 2, by: 'SKS 1', posted: iso(), message: 'm', items: [{ id: 'r', type: 'review', title: 'P2', ref: { phases: [2] }, state: 'done', answer: { text: 'commit', at: iso() } }], reply: null })
    const { nextUpFor } = require('../src/env/serve.js')
    assert.strictEqual(nextUpFor(dir, ['feat-alpha', 'feat-beta'], 'feat-alpha').spec, 'feat-beta')
    const over = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(over, /Nothing is waiting on you/)
    assert.doesNotMatch(over, /class="opt-chip"|data-poll=/, 'nothing to answer, nothing to poll')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

// ── the changes panel (phase 6) ──────────────────────────────────────────────

test('changes: the button is on every box, with counts or the word Changes', () => {
  const t = fakeTurn(['current'])
  const counted = page.threadPane(t, { questions: oneQuestion(), guide: [], changes: { files: 10, additions: 308, deletions: 21 } })
  assert.match(counted.foot, /<a class="btn quiet rb-ch" href="\?tab=review" data-changes aria-controls="chpanel" aria-pressed="false">± 10 files <span class="a">\+308<\/span> <span class="d">−21<\/span><\/a>/)
  const none = page.threadPane(fakeTurn(['done', 'done']), { changes: { files: 0, additions: 0, deletions: 0 } })
  assert.match(none.foot, /data-changes aria-controls="chpanel" aria-pressed="false">Changes<\/a>/, 'the queue box has it too')
  const unknown = page.threadPane(t, { questions: oneQuestion(), guide: [], changes: null })
  assert.match(unknown.foot, />Changes<\/a>/, 'cannot tell is no count, never a zero')
  assert.match(page.changesButtonHtml({ files: 1, additions: 2, deletions: 0 }), /± 1 file </)
})

test('changes: the panel is drawn closed beside the thread, from the diff page in panel mode', () => {
  const t = page.threadPane(fakeTurn(['current']), { questions: oneQuestion(), guide: [] })
  const full = page.renderTabPage({ spec: 'feat-x', tab: 'turn', body: t.body, foot: t.foot, strip: '<nav></nav>' })
  assert.match(full, /<aside class="chpanel" id="chpanel" aria-label="Changes" data-src="\?tab=review&amp;panel=1" hidden>/)
  assert.match(full, /skitterspec:changes/, 'the framed page tells the hub')
  assert.match(full, /body\.marks = m/, 'marks made in the panel ride with the verdict')
  const css = page.turnCss()
  assert.match(css, /\.chpanel \{ position:fixed;right:0;bottom:0;top:var\(--top-h,120px\);width:60vw/, 'about 1 : 1.5')
  const rep = page.threadPane(fakeTurn(['current']), { questions: oneQuestion(), guide: [], report: { at: iso(), rows: [{ field: 'Changes', value: '10 files <b>' }] } })
  assert.match(rep.body, /<a href="\?tab=review" data-changes-open>10 files &lt;b&gt;<\/a>/, 'the report row opens the panel, escaped')
})

test('changes: the diff page in panel mode drops its verdict bar, folds checks, steps files with j/k, and hands over its marks', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'assets', 'review', 'page.html'), 'utf8')
  assert.match(html, /\.panel #verdict, \.panel \.verdict, \.panel \.spec-tabs/)
  assert.match(html, /window\.reviewMarks = function/)
  assert.match(html, /e\.key !== 'j' && e\.key !== 'k'/)
  assert.match(html, /Checks passed/)
  assert.match(html, /Show bookkeeping/, 'spec bookkeeping stays folded')
  const hub = require('../src/hub/page.js')
  const src = fs.readFileSync(require.resolve('../src/hub/page.js'), 'utf8')
  assert.ok(hub, 'hub page loads')
  assert.match(src, /m\.type!=='skitterspec:changes'\|\|e\.origin!==location\.origin/, 'the hub listens only to its own origin')
})

test('served: line notes from the panel ride with Request changes, and alone are enough', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postTurn(wt, out, [{ type: 'review', title: 'Phase 2', ref: { phases: [2] } }])
    const json = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })
    const marks = { accepted: [], unaccepted: [], comments: [{ id: 'c1', file: 'app.js', line: 2, lineText: 'two', note: 'rename <this>' }, { note: '   ' }, 'junk'] }
    const r = await fetch(s.base + 'feat-alpha/reply', json({ item: 'review-2', chip: 'changes', passId: 'reply-marks', marks }))
    assert.strictEqual(r.status, 200, await r.clone().text())
    const pass = readPending(out, 'feat-alpha').pending.passes[0]
    assert.strictEqual(pass.blob.verdict, 'changes')
    assert.deepStrictEqual(pass.blob.comments.map((c) => [c.file, c.line, c.note]), [['app.js', 2, 'rename <this>']], 'a blank or malformed note is dropped')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

// bug-hub-hides-page-commit: the hub opens a review on its thread, so Commit
// must be there too. Pressed on the thread, it is held as the page's own pass.
test('served: Commit pressed on the thread is held as a commit pass for that phase', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postTurn(wt, out, [{ type: 'review', title: 'Phase 2', ref: { phases: [2] } }])
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /name="chip" value="commit"/, 'the thread offers Commit')
    const res = await fetch(s.base + 'feat-alpha/reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: 'review-2', chip: 'commit', passId: 'reply-commit' }) })
    assert.strictEqual(res.status, 200, await res.clone().text())
    const passes = readPending(out, 'feat-alpha').pending.passes
    assert.strictEqual(passes.length, 1)
    assert.strictEqual(passes[0].blob.verdict, 'commit')
    assert.strictEqual(passes[0].blob.phase, 2)
  } finally {
    await s.close()
  }
})
