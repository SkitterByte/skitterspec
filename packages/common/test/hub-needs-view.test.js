'use strict'

/**
 * Needs you (feat-hub-control-surface phase 2): the queue across projects,
 * longest wait first, the open item with its one action, and the running
 * rail. A fixture model with one of each need kind the hub can prove, drawn
 * by the real page; and the routes that open the next item once an action
 * is taken.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const { kindOf, queueOf } = require('../src/hub/views/needs.js')
const { createHubServer, startHubServer } = require('../src/hub/server.js')

const NOW = new Date(2026, 11, 21, 11, 0)
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const MIN = 60_000
const HOUR = 60 * MIN

const r = (project, spec, verb, type, sentence, extra = {}) => ({ project, repo: `/${project}`, spec, verb, type, command: null, text: extra.text || '', sentence, worktree: `/wt/${spec}`, ...extra })

// One of each kind, in the board's order. Only alpha's review server is up.
const BOARD = {
  ok: true,
  data: {
    projects: [{ name: 'alpha', repo: '/alpha' }, { name: 'beta', repo: '/beta' }, { name: 'quiet', repo: '/quiet' }],
    groups: {
      needsYou: [
        r('alpha', 'feat-review', 'verdict', 'review', 'Phase 2 of 4 is built and waits for your verdict.', { text: 'phase 2 of 4 · page waits', review: { verdicts: ['commit', 'commit-continue'], phase: 2 } }),
        r('alpha', 'feat-ask', 'answer', 'question', 'A question waits for you: quote every field?', { questions: [{ id: 'q1', text: 'Quote every field?', options: [{ value: 'all', label: 'Quote every field' }, { value: 'some', label: 'Only when needed' }] }] }),
        r('alpha', 'feat-steps', 'steps', 'steps', 'Phase 2 waits on steps only you can do.'),
        r('beta', 'feat-due', 'due', 'check', 'Its wait should be over: the vendor ships 4.2.', { on: '2026-12-20' }),
        r('beta', 'feat-done', 'complete', 'complete', 'Every phase is done.'),
        r('beta', 'feat-pick', 'claim', 'pickup', 'A verdict is waiting to be picked up.'),
        r('beta', 'feat-stop', 'stalled', 'look', 'Its run stopped early: two tests red.'),
        r('alpha', 'feat-lost', 'verdict', 'review', 'Phase 1 of 2 is built and waits for your verdict.'),
        r('beta', 'feat-proof', 'steps', 'steps', 'Phase 3 waits on steps only you can do.', { turn: { turn: 1, current: { id: 'p3', type: 'proof', title: 'Did the fix hold?' }, more: 0 } }),
      ],
      running: [r('alpha', 'feat-build', 'building', null, 'Phase 2 of 4 is being built.', { text: 'phase 2 of 4 · building' })],
      parked: [],
      done: [],
      backlog: [],
    },
    cannotTell: [],
  },
}

const up = (repo) => (repo === '/alpha' ? { port: 7760, token: 'tok', loopbackOnly: false } : null)

/** The fixture model, with what the hub's renderer joins to it per request. */
function model() {
  const m = buildModel({ board: BOARD, serverFor: up, now: NOW })
  const row = (spec) => Object.values(m.groups).flat().find((x) => x.spec === spec)
  for (const x of Object.values(m.groups).flat()) x.drive = { action: `/_drive/${encodeURIComponent(x.project)}` }
  row('feat-review').pressId = 'hub-feedface'
  // A wait-due answered nothing yet; a run that stopped; an answer that never arrived.
  row('feat-stop').hosted = { state: 'stalled', stall: { reason: 'Two tests red it could not fix' }, sessionId: 'abcdef1234' }
  row('feat-lost').sent = { ok: false, kind: 'down', verdict: 'commit', why: "alpha's review server is not running, so nothing was sent" }
  // Manual steps, as the step guide reads them: one done, one open, one asking for a result.
  row('feat-steps').manual = { phase: { n: 2 }, steps: [{ n: 1, text: 'Create the endpoint' }, { n: 2, text: 'Store the signing secret' }, { n: 3, text: 'Send a test event' }] }
  row('feat-steps').stepGuide = {
    phase: { n: 2, title: 'Webhooks' },
    spec: 'feat-steps',
    steps: [
      { n: 1, text: 'Create the endpoint', where: null, scripts: [], wantsResult: false, result: null, message: null, waitingOn: null },
      { n: 2, text: 'Store the signing secret', where: 'your own terminal', scripts: [{ lang: 'sh', body: 'pnpm vault set WEBHOOK_SECRET', result: null, written: [], replaced: false }], wantsResult: false, result: null, message: null, waitingOn: null },
      { n: 3, text: 'Send a test event', where: null, scripts: [{ lang: 'sh', body: 'curl -s https://x.invalid/test', result: 'a 200 and an event id', written: [], replaced: false }], wantsResult: false, result: null, message: null, waitingOn: null },
    ],
    entries: [
      { phase: 2, step: 1, script: 0, kind: 'done', at: ago(20 * MIN) },
      { phase: 2, step: 3, script: 1, kind: 'result', text: '200 evt_<1>', at: ago(10 * MIN), verdict: { kind: 'fail', why: 'no event id' } },
    ],
  }
  // Ages: two rows with a waiting agent, and one agent waiting on no spec.
  const agent = (session, name, at, x = null) => ({ session, name, state: 'waiting', at, ageMs: NOW.getTime() - Date.parse(at), asOf: NOW.toISOString(), project: x ? x.project : 'beta', row: x, spec: x ? x.spec : null, context: null, remote: false })
  const lost = agent('s-lost', 'SKS 1', ago(2 * HOUR), row('feat-lost'))
  const ask = agent('s-ask', 'SKS 2', ago(30 * MIN), row('feat-ask'))
  const loose = agent('s-loose', 'SKS 9', ago(HOUR))
  row('feat-lost').agent = lost
  row('feat-ask').agent = ask
  const working = { session: 's-build', name: 'SKS 4', state: 'working', at: ago(40 * 1000), ageMs: 40_000, asOf: NOW.toISOString(), project: 'alpha', row: row('feat-build'), spec: 'feat-build', context: { pct: 41, size: 1_000_000 }, tool: { name: 'Edit', target: '/wt/feat-build/src/hub/page.js' }, remote: false }
  row('feat-build').agent = working
  m.agents = [lost, ask, loose, working]
  // Each project's runner: alpha's host runs with one slot in use and one queued.
  m.hosts = {
    alpha: { running: true, maxSessions: 3, sessions: { 'feat-build': { target: 'feat-build', state: 'working' }, 'feat-next': { target: 'feat-next', state: 'queued' } } },
    beta: { running: false, maxSessions: null, sessions: {} },
  }
  m.canary = { ok: false, need: true, at: ago(3 * HOUR), ageMs: 3 * HOUR, scheduled: true, failure: { expected: 'a verdict', why: 'timed out' } }
  return m
}

const queue = (html) => /<section class="nl q" aria-label="Needs you">(.*?)<\/section><section class="rd"/s.exec(html)[1]
const item = (html) => html.slice(html.indexOf('<section class="rd" id="item">'), html.indexOf('<aside class="rail"'))
const rail = (html) => /<aside class="rail" aria-label="Running">(.*?)<\/aside>/s.exec(html)[1]
const rows = (html) => [...queue(html).matchAll(/<span class="kh t-\w+">([^<]+)<\/span>(?:<span class="mu"> · (\w+)<\/span>)?<br><span class="sp">(.*?)<\/span><br>/g)].map((x) => [x[1], x[2] || '', x[3].replace(/<[^>]+>/g, ' ').trim()])

// ── the queue ────────────────────────────────────────────────────────────────

test('the queue: every kind named by its headline, longest wait first, then the board\'s order', () => {
  const html = renderHubPage(model(), { now: NOW })
  assert.deepStrictEqual(rows(html), [
    ['The self-test failed', '3h', 'self-test'],
    ['Your answer was not delivered', '2h', 'SKS 1 feat-lost'],
    ['An agent waits on you', '1h', 'SKS 9  No spec'],
    ['Answer a question', '30m', 'SKS 2 feat-ask'],
    ['Give a verdict', '', 'feat-review'],
    ['Do 3 manual steps', '', 'feat-steps'],
    ['A wait is due', '', 'feat-due'],
    ['Every phase is done', '', 'feat-done'],
    ['Pick up', '', 'feat-pick'],
    ['A run stopped', '', 'feat-stop'],
    ['Sign off a proof', '', 'feat-proof'],
  ])
  assert.match(queue(html), /11 need you · longest wait first/)
  // An age is drawn only where a waiting agent's beat gives one: never guessed.
  assert.match(queue(html), /<span class="kh t-needs">Give a verdict<\/span><br>/)
})

test('a row is its spec, its project\'s chip and one sentence, and opens its item here', () => {
  const q = queue(renderHubPage(model(), { now: NOW }))
  assert.match(q, /<a class="row" href="\.\/\?row=beta%2Ffeat-stop">[^]*?<span class="sp">feat-stop<\/span><br><span class="sm13 mu">Two tests red it could not fix<\/span><\/span><span class="chip">beta<\/span><\/a>/, 'a stopped run says why')
  assert.match(q, /<span class="sp">feat-steps<\/span><br><span class="sm13 mu">Create the endpoint<\/span>/, 'steps: the first one')
  assert.match(q, /<a class="row" href="\.\/agent\/beta\/SKS%209">/, 'an agent on no spec opens its own page')
  assert.match(q, /<a class="row" href="system">/, 'the self-test opens System')
})

test('kinds the model cannot prove are never claimed: no Allow or refuse, no Read a new spec', () => {
  const html = renderHubPage(model(), { now: NOW })
  assert.doesNotMatch(html, /Allow or refuse|Read a new spec/)
  // A row whose turn's item is a question is a question, whatever the engine's type.
  assert.strictEqual(kindOf({ row: { type: 'steps', turn: { current: { type: 'question' }, status: null } } }).key, 'question')
  // An answer the relay queued is not "not delivered".
  assert.strictEqual(kindOf({ row: { type: 'review', sent: { ok: false, queued: true, kind: 'queued' } } }).key, 'review')
  assert.strictEqual(kindOf({ row: { type: 'review', turn: { current: null, status: { state: 'not-picked-up' } } } }).key, 'undelivered')
})

// ── the open item ────────────────────────────────────────────────────────────

test('with no row named, the oldest item with a spec is open', () => {
  const html = renderHubPage(model(), { now: NOW })
  assert.match(html, /<main class="app nv" [^>]*data-open="spec\/alpha\/feat-lost">/)
  assert.match(item(html), /<h1>feat-lost<\/h1>/)
  assert.match(queue(html), /<a class="row sel" href="\.\/\?row=alpha%2Ffeat-lost" aria-current="true">/)
  assert.match(item(html), /Your answer was not delivered<\/p><h2 class="step">Phase 1 of 2 is built and waits for your verdict\.<\/h2>/)
  assert.match(item(html), /Commit was not sent/, 'with the reason the project gave')
})

/** The form actions in an item, in order, with the next item each names. */
const forms = (html) => [...item(html).matchAll(/<form method="post" action="([^"]*)"[^>]*>(?:<input type="hidden" name="next" value="([^"]*)">)?/g)].map((x) => [x[1].replace(/&amp;/g, '&'), x[2] || null])

test('each kind\'s one action is the form the hub already forwards, and it comes first', () => {
  const open = (row) => renderHubPage(model(), { row, now: NOW })
  // A verdict: the two committing verdicts, to the hub's forward route.
  const review = forms(open('alpha/feat-review'))
  assert.deepStrictEqual(review.slice(0, 2), [['./_forward/alpha/feat-review', 'alpha/feat-steps'], ['./_forward/alpha/feat-review', 'alpha/feat-steps']])
  assert.match(item(open('alpha/feat-review')), /name="verdict" value="commit-continue"><input type="hidden" name="passId" value="hub-feedface"><button class="b p" type="submit">Commit &amp; Continue/)
  // A question: its options, verbatim, to the same route.
  assert.deepStrictEqual(forms(open('alpha/feat-ask'))[0], ['./_forward/alpha/feat-ask', 'alpha/feat-review'])
  assert.match(item(open('alpha/feat-ask')), /<strong>Quote every field<\/strong>[^]*<strong>Only when needed<\/strong>/)
  // A Check: Yes, the later dates, Stop asking, all to the hub's check route.
  const due = forms(open('beta/feat-due'))
  assert.ok(due.length >= 5 && due.slice(0, 5).every(([a, n]) => a === './check/beta/feat-due' && n === 'beta/feat-done'))
  // Every phase done: Complete, Open PR and Resume, to the host, the next item on the action.
  assert.deepStrictEqual(forms(open('beta/feat-done')).map((x) => x[0]), ['/_drive/beta?next=beta%2Ffeat-pick', '/_drive/beta?next=beta%2Ffeat-pick', '/_drive/beta?next=beta%2Ffeat-pick'])
  assert.match(item(open('beta/feat-done')), /name="verb" value="complete"><button class="b pri" type="submit" data-destructive>Complete<\/button>/)
  // A stopped run: Resume, and why it stopped.
  const stop = open('beta/feat-stop')
  assert.match(item(stop), /name="verb" value="resume"><button class="b pri" type="submit" data-primary>Resume<\/button>/)
  assert.match(item(stop), /<dt>Hosted session<\/dt><dd>stopped early — Two tests red it could not fix<\/dd>/)
  // Pick up: the verbs, and the line that starts it in a terminal where there is one.
  assert.match(item(open('beta/feat-pick')), /A verdict is waiting to be picked up\./)
})

test('Enter is never handed a verdict, an answer, Stop, Complete or Open PR', () => {
  for (const row of ['alpha/feat-review', 'alpha/feat-ask', 'beta/feat-done', 'beta/feat-due', 'beta/feat-stop', 'alpha/feat-steps']) {
    const it = item(renderHubPage(model(), { row, now: NOW }))
    for (const f of it.match(/<form\b[^]*?<\/form>/g) || []) {
      if (!/data-primary/.test(f)) continue
      assert.doesNotMatch(f, /_forward\/|name="stop"|value="complete"|value="pr"/, `${row}: ${f.slice(0, 120)}`)
    }
  }
})

test('the item names the next one, and every hub form carries it so it opens once this is taken', () => {
  const html = renderHubPage(model(), { row: 'alpha/feat-review', now: NOW })
  assert.match(item(html), /After you act, the next item opens: Do 3 manual steps · feat-steps\./)
  const last = renderHubPage(model(), { row: 'beta/feat-proof', now: NOW })
  assert.match(item(last), /After you act, the next item opens: Your answer was not delivered · feat-lost\./, 'it wraps')
  const one = model()
  one.groups.needsYou = one.groups.needsYou.filter((x) => x.spec === 'feat-due')
  one.agents = []
  one.canary = null
  const alone = item(renderHubPage(one, { now: NOW }))
  assert.match(alone, /Nothing else needs you after this\./)
  assert.doesNotMatch(alone, /name="next"|\?next=/, 'no next to name, none named')
})

test('arriving from a taken action, the item says what became of the last one', () => {
  const m = model()
  m.groups.needsYou.find((x) => x.spec === 'feat-review').sent = { ok: true, verdict: 'commit', code: '418207' }
  const html = renderHubPage(m, { row: 'alpha/feat-steps', from: 'alpha/feat-review', now: NOW })
  assert.match(item(html), /Just now, on <strong>feat-review<\/strong>:[^]*Sent Commit to alpha's review server/)
  const check = renderHubPage(model(), { row: 'beta/feat-done', from: 'beta/feat-due', now: NOW })
  assert.match(item(check), /<p class="say done" role="status">Taken for <strong>feat-due<\/strong>\. This is the next item\.<\/p>/)
})

// ── manual steps, one at a time ──────────────────────────────────────────────

test('manual steps open one at a time: done ones ticked, the open one whole, the rest a tap away', () => {
  const html = item(renderHubPage(model(), { row: 'alpha/feat-steps', now: NOW }))
  assert.match(html, /Only you can do these\. 1 of 3 marked done\./)
  assert.match(html, /<span class="num ok" aria-label="done">✓<\/span><span class="grow sm13"><strong>1 · Create the endpoint<\/strong>/)
  // Step 2 is open: its script to copy, and Done, since it asks for no result.
  assert.match(html, /<span class="num cur">2<\/span><div class="card grow cur"><h3>Store the signing secret<\/h3><p class="sm13 mu">Where: your own terminal<\/p>/)
  assert.match(html, /<pre>pnpm vault set WEBHOOK_SECRET<\/pre>/)
  assert.match(html, /<form method="post" action="\.\/p\/alpha\/feat-steps\/step\?back=hub"><input type="hidden" name="phase" value="2"><input type="hidden" name="step" value="2"><input type="hidden" name="kind" value="done"><button class="b p" type="submit" data-primary>Done, next step<\/button><\/form>/)
  assert.match(html, /<summary class="b gh">Something went wrong<\/summary>[^]*<legend class="sm13"><strong>What happened\?<\/strong><\/legend>/)
  // Step 3 waits its turn as a link.
  assert.match(html, /<a class="num" href="\.\/\?row=alpha%2Ffeat-steps&amp;step=3"/)
})

test('a step that asks for a result has a result box and no Done, and shows what came back', () => {
  const html = item(renderHubPage(model(), { row: 'alpha/feat-steps', step: 3, now: NOW }))
  assert.match(html, /<h3>Send a test event<\/h3>/)
  assert.match(html, /A good result:<\/span> a 200 and an event id/)
  assert.match(html, /Result sent 10:50<\/span><pre class="code">200 evt_&lt;1&gt;<\/pre><p class="say wait">The agent says it did not pass: no event id\.<\/p>/)
  const box = /<form class="stack g4" method="post" action="\.\/p\/alpha\/feat-steps\/step\?back=hub">([^]*?)<\/form>/.exec(html)[1]
  assert.match(box, /name="script" value="1"><input type="hidden" name="kind" value="result">/)
  assert.match(box, /<textarea class="ta mono" id="r-2-3-1" name="text" rows="3" maxlength="20000" required><\/textarea>/)
  assert.doesNotMatch(html.split('<h3>Send a test event</h3>')[1], /value="done"/, 'a result is how it is finished')
})

test('stays silent: a store that could not be read says so, and never claims nothing was sent', () => {
  const m = model()
  m.groups.needsYou.find((x) => x.spec === 'feat-steps').stepGuide.entries = null
  const html = item(renderHubPage(m, { row: 'alpha/feat-steps', now: NOW }))
  assert.match(html, /The steps store could not be read/)
  assert.doesNotMatch(html, /not sent|nothing was sent/i)
})

// ── the running rail ─────────────────────────────────────────────────────────

test('the rail: slots from the host, each working agent\'s last action, the queue, and an idle runner as normal', () => {
  const html = rail(renderHubPage(model(), { now: NOW }))
  assert.match(html, /1 running · leave them alone<a class="end" href="running">All<\/a>/)
  const alpha = html.split('id="p-alpha">')[1].split('<div class="stack g4"')[0]
  assert.match(alpha, /<span class="sm13 mu end">1 of 3 slots · 1 queued<\/span>/)
  assert.match(alpha, /<a class="grow" href="spec\/alpha\/feat-build">feat-build<\/a><span class="sm13 mu">2 of 4<\/span>/)
  assert.match(alpha, /aria-label="Context 41% of 1M"[^]*Edit hub\/page\.js · 40s ago/)
  assert.match(alpha, /Queued: feat-next, starts when a slot frees/)
  const beta = html.split('id="p-beta">')[1].split('<div class="stack g4"')[0]
  assert.match(beta, /Runner not started yet\. That is normal: any action starts it\./)
  assert.match(html, /id="p-quiet"><div class="f"><span class="kh sm13">quiet<\/span><span class="sm13 mu end">idle<\/span>/)
  assert.ok(html.indexOf('id="p-alpha"') < html.indexOf('id="p-beta"'), 'the running project first')
})

test('the rail: in progress with nobody on it, and a project that could not be read as such', () => {
  const m = model()
  const idle = { ...m.groups.running[0], spec: 'feat-audit', group: 'inProgress', agent: null }
  m.groups.inProgress = [idle]
  m.projects.find((p) => p.name === 'alpha').rows.push(idle)
  m.cannotTell = [{ project: 'mobile', reason: 'its checkout could not be read' }]
  const html = renderHubPage(m, { now: NOW })
  assert.match(rail(html), /In progress with nobody on it: feat-audit/)
  assert.match(rail(html), /<span class="kh sm13">mobile<\/span><span class="chip unk end">cannot tell<\/span><\/div><div class="card unk">/)
  assert.match(queue(html), /11 need you, and mobile cannot be read, so there may be more/, 'a project not read may hold a need')
})

// ── empty and partial reads ──────────────────────────────────────────────────

const EMPTY = { ok: true, data: { projects: [{ name: 'alpha', repo: '/alpha' }, { name: 'beta', repo: '/beta' }], groups: { needsYou: [], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }

test('an empty queue says Nothing needs you, with how many projects were read and when', () => {
  const html = renderHubPage(buildModel({ board: EMPTY, now: NOW }), { now: NOW })
  assert.match(queue(html), /<h2>Nothing needs you\.<\/h2><p class="mu">2 projects read at 11:00\.<\/p>/)
  assert.match(item(html), /Nothing to open\./)
})

test('stays silent: with a project unread, an empty queue never says Nothing needs you', () => {
  const board = JSON.parse(JSON.stringify(EMPTY))
  board.data.cannotTell = [{ project: 'gamma', reason: 'its checkout could not be read' }]
  const html = renderHubPage(buildModel({ board, now: NOW }), { now: NOW })
  assert.doesNotMatch(html, /Nothing needs you/)
  assert.match(queue(html), /None found, and gamma cannot be read, so there may be more[^]*Nothing found that needs you[^]*1 project could not be read, so this is not the whole list\./)
  assert.match(queue(html), /<h2>gamma could not be read<\/h2>/)
})

test('the queue is the needs list, the self-test first only when a scheduled run failed', () => {
  const m = model()
  m.canary = { ok: false, need: false, at: ago(HOUR) }
  assert.ok(queueOf(m).every((e) => !e.canary), 'a failed run by hand is not a need')
})

// ── the routes: the next item opens ──────────────────────────────────────────

function post(port, path, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } }, (res) => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('a taken Check answer or verdict with a next item named opens that item; without one, as before', async () => {
  const server = createHubServer({ check: async () => ({ ok: true }), verdict: async () => ({ ok: true }) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    assert.strictEqual((await post(port, '/check/beta/feat-due', 'answer=yes&next=beta%2Ffeat-done')).location, '/?row=beta%2Ffeat-done&from=beta%2Ffeat-due')
    assert.strictEqual((await post(port, '/check/beta/feat-due', 'answer=yes')).location, '/?row=beta%2Ffeat-due')
    assert.strictEqual((await post(port, '/_forward/alpha/feat-review', 'verdict=commit&next=alpha%2Ffeat-steps')).location, '/?row=alpha%2Ffeat-steps&from=alpha%2Ffeat-review')
    assert.strictEqual((await post(port, '/_forward/alpha/feat-review', 'verdict=commit&next=..%2F..%2Fevil%2Fpath')).location, '/?row=alpha%2Ffeat-review&flow=1', 'a next that is not a row key is ignored')
  } finally {
    server.close()
  }
})

test('stays silent: a refused verdict goes back to its own row, whatever next it named', async () => {
  const server = createHubServer({ verdict: async () => ({ ok: false, kind: 'refused', why: 'stale' }) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    assert.strictEqual((await post(port, '/_forward/alpha/feat-review', 'verdict=commit&next=alpha%2Ffeat-steps')).location, '/?row=alpha%2Ffeat-review')
  } finally {
    server.close()
  }
})

test('a step taken from Needs you comes back to its item; a refused one goes to the tab that says why', async () => {
  const seen = []
  let answer = { status: 303, location: '/p/alpha/feat-steps?tab=steps&step=2.2', body: '', type: 'text/plain' }
  const forward = async (req) => (seen.push(req), answer)
  const server = createHubServer({ forward })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const ok = await post(port, '/p/alpha/feat-steps/step?back=hub', 'phase=2&step=2&kind=done')
    assert.strictEqual(ok.location, '/?row=alpha%2Ffeat-steps')
    assert.strictEqual(seen[0].query, '', 'the hub\'s flag is not sent on to the project')
    answer = { ...answer, location: '/p/alpha/feat-steps?tab=steps&step=2.2&err=abc' }
    assert.strictEqual((await post(port, '/p/alpha/feat-steps/step?back=hub', 'phase=2&step=2&kind=done')).location, '/p/alpha/feat-steps?tab=steps&step=2.2&err=abc')
    answer = { ...answer, location: '/p/alpha/feat-steps?tab=steps&step=2.2' }
    assert.strictEqual((await post(port, '/p/alpha/feat-steps/step', 'phase=2&step=2&kind=done')).location, '/p/alpha/feat-steps?tab=steps&step=2.2', 'from the spec\'s own page, as before')
  } finally {
    server.close()
  }
})
