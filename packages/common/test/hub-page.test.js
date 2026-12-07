'use strict'

/**
 * The hub page (feat-hub-page, phase 3): the model built from the board's
 * JSON, the links to each project's own pages, and the page drawn from it.
 * The engine is stubbed throughout — `env-board.test.js` owns what the board
 * says; this file owns what the hub does with it.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { runCli, readBoard, readDay, reviewServerFor, buildModel, cached } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const { createHubServer, startHubServer, hubRenderer, hostOf } = require('../src/hub/server.js')

const KEY = 'b'.repeat(32)
const NOW = new Date(2026, 11, 7, 10, 42)

const r = (project, repo, spec, verb, text) => ({ project, repo, spec, verb, command: null, text })

// Two projects, every group, as `status --board --all-projects --json` prints.
const BOARD = {
  ok: true,
  data: {
    scope: 'all',
    groups: {
      needsYou: [
        r('alpha', '/a', 'feat-review', 'verdict', 'phase 1 of 3 · page waits · press a verdict on its page'),
        r('beta', '/b', 'feat-due', 'due', 'phase 2 of 2 · waits on the deploy (after 5d)'),
        r('alpha', '/a', 'feat-backlog', 'start', 'backlog · ready'),
        r('beta', '/b', 'feat-backlog-2', 'start', 'backlog · ready'),
      ],
      running: [r('beta', '/b', 'feat-build', 'building', 'phase 2 of 4 · building — nothing to run yet')],
      waiting: [r('alpha', '/a', 'feat-parked', 'parked', 'phase 2 of 3 · waits on prod logs (until 2026-12-11)')],
      done: [r('alpha', '/a', 'bug-fixed', 'done', 'done today')],
    },
    cannotTell: [],
  },
}

const up = (repo) => (repo === '/a' ? { port: 7760, token: 'tok', loopbackOnly: false } : null)

// --- the model ---------------------------------------------------------------------

test('rows from both projects land in the board\'s four groups', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  assert.strictEqual(m.ok, true)
  assert.deepStrictEqual(m.groups.needsYou.map((x) => [x.project, x.spec]), [['alpha', 'feat-review'], ['beta', 'feat-due']])
  assert.deepStrictEqual(m.groups.running.map((x) => x.spec), ['feat-build'])
  assert.deepStrictEqual(m.groups.waiting.map((x) => x.spec), ['feat-parked'])
  assert.deepStrictEqual(m.groups.done.map((x) => x.spec), ['bug-fixed'])
  assert.deepStrictEqual(m.projects.map((p) => [p.name, p.rows.length]), [['alpha', 4], ['beta', 3]])
})

test('a backlog spec is ready to start, not something waiting on the reader', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  assert.deepStrictEqual(m.groups.ready.map((x) => x.spec), ['feat-backlog', 'feat-backlog-2'])
  assert.ok(!m.groups.needsYou.some((x) => x.verb === 'start'))
})

test('a wait that is due needs the reader, and one that is not shows its date under Waiting', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  const due = m.groups.needsYou.find((x) => x.spec === 'feat-due')
  assert.strictEqual(due.kind, 'due')
  const parked = m.groups.waiting.find((x) => x.spec === 'feat-parked')
  assert.match(parked.text, /until 2026-12-11/)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<div class="k">Due<\/div><span class="nm"><span class="sess none">beta<\/span><span>feat-due<\/span>/)
  assert.match(html, /until 2026-12-11/)
})

test('a board that could not be read is named and contributes no rows', () => {
  for (const board of [{ ok: false, reason: 'skitterspec status --board exited 1' }, null, { ok: true, data: { nothing: true } }, { ok: true, data: null }]) {
    const m = buildModel({ board, now: NOW })
    assert.strictEqual(m.ok, false)
    assert.ok(m.reason)
    assert.strictEqual(Object.values(m.groups).flat().length, 0)
    const html = renderHubPage(m, { now: NOW })
    assert.match(html, /The board could not be read/)
    assert.match(html, /says nothing about what is in flight/)
    assert.doesNotMatch(html, /Nothing is in flight/, 'unreadable is never drawn as empty')
  }
})

test('a project that cannot be read is named as such and adds no rows', () => {
  const board = { ok: true, data: { groups: { needsYou: [], running: [], waiting: [], done: [] }, cannotTell: [{ project: 'gamma', reason: 'its checkout could not be read' }] } }
  const m = buildModel({ board, now: NOW })
  assert.deepStrictEqual(m.cannotTell, [{ project: 'gamma', reason: 'its checkout could not be read' }])
  assert.strictEqual(m.projects.length, 0)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<section class="state">.*<strong class="mono">gamma<\/strong> <strong>could not be read<\/strong>/)
  assert.match(html, /says nothing about what is in flight there/)
  assert.doesNotMatch(html, /Nothing is in flight/)
})

// The stays-silent pairs: healthy but unusual inputs accuse nobody.
test('stays silent: no specs in flight is an empty hub, not a failure', () => {
  const board = { ok: true, data: { groups: { needsYou: [], running: [], waiting: [], done: [] }, cannotTell: [] } }
  const m = buildModel({ board, now: NOW })
  assert.strictEqual(m.ok, true)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<section class="state solid"><h2 class="t-head">Nothing is in flight<\/h2>/)
  assert.doesNotMatch(html, /could not be read/)
  assert.match(renderHubPage(m, { view: 'project', now: NOW }), /Nothing is in flight/)
})

test('stays silent: a project with no review server gets rows without links and no warning', () => {
  const m = buildModel({ board: BOARD, serverFor: () => null, now: NOW })
  assert.ok(Object.values(m.groups).flat().every((x) => x.url === null))
  const building = m.groups.running[0]
  assert.strictEqual(building.serverDown, false, 'a row that is not waiting on a page says nothing about the server')
  const html = renderHubPage(m, { now: NOW })
  assert.strictEqual((html.match(/Its page is not being served/g) || []).length, 2, 'only the row waiting on a verdict says so: once in the pane, once on the narrow row')
  assert.match(html, /skitterspec spec-env review serve --host 0\.0\.0\.0/)
})

test('stays silent: a board with a group missing or a verb it does not know is still drawn', () => {
  const board = { ok: true, data: { groups: { needsYou: [r('alpha', '/a', 'feat-x', 'brand-new-verb', 'something new')] } } }
  const m = buildModel({ board, now: NOW })
  assert.strictEqual(m.ok, true)
  assert.strictEqual(m.groups.needsYou[0].kind, 'brand-new-verb')
  assert.match(renderHubPage(m, { now: NOW }), /<div class="k">Brand-new-verb<\/div>/)
})

test('stays silent: a branch with no spec is work under way, not a cannot-tell', () => {
  const board = { ok: true, data: { groups: { running: [r('alpha', '/a', 'bump-deps', null, '(no spec)')] } } }
  assert.strictEqual(buildModel({ board, now: NOW }).groups.running[0].kind, 'no spec')
})

// --- the links ---------------------------------------------------------------------

test('a row links to its project\'s review page only when that server is up', () => {
  const m = buildModel({ board: BOARD, serverFor: up, host: '192.168.0.9', now: NOW })
  const review = m.groups.needsYou.find((x) => x.spec === 'feat-review')
  assert.strictEqual(review.url, 'http://192.168.0.9:7760/tok/feat-review')
  assert.strictEqual(review.serverDown, false)
  assert.strictEqual(m.groups.running[0].url, null, 'beta has no server')
  assert.strictEqual(m.groups.done[0].url, null, 'a finished spec has no page to open')
  const html = renderHubPage(m, { now: NOW })
  // A Needs you row opens the pane; the pane is what links out.
  assert.match(html, /<a class="row on" href="\.\/\?row=alpha%2Ffeat-review#detail" aria-current="true">/)
  assert.match(html, /<a class="btn pri push" href="http:\/\/192\.168\.0\.9:7760\/tok\/feat-review">Open its page<\/a>/)
  // Every other row with a page links straight to it.
  assert.match(html, /<a class="row" href="http:\/\/192\.168\.0\.9:7760\/tok\/feat-parked">/)
})

test('a loopback-only review server is linked from this machine and from nowhere else', () => {
  const local = () => ({ port: 7760, token: null, loopbackOnly: true })
  assert.strictEqual(buildModel({ board: BOARD, serverFor: local, host: '127.0.0.1', now: NOW }).groups.needsYou[0].url, 'http://127.0.0.1:7760/feat-review')
  assert.strictEqual(buildModel({ board: BOARD, serverFor: local, host: '100.100.1.1', now: NOW }).groups.needsYou[0].url, null)
})

test('the review server is found from its settings and a live pid, and nothing less', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-repo-'))
  const sdir = path.join(repo, '.spec-env')
  assert.strictEqual(reviewServerFor(repo), null, 'no state at all')
  assert.strictEqual(reviewServerFor(null), null)
  fs.mkdirSync(path.join(sdir, 'pids'), { recursive: true })
  fs.writeFileSync(path.join(sdir, 'review-serve.json'), JSON.stringify({ port: 7761, host: '0.0.0.0', token: 'abc' }))
  assert.strictEqual(reviewServerFor(repo), null, 'settings without a pid prove nothing')
  fs.writeFileSync(path.join(sdir, 'pids', 'review-serve.pid'), '4242\n')
  assert.strictEqual(reviewServerFor(repo, { alive: () => false }), null, 'a stale pid is not a server')
  assert.deepStrictEqual(reviewServerFor(repo, { alive: () => true }), { port: 7761, token: 'abc', loopbackOnly: false })
  fs.writeFileSync(path.join(sdir, 'review-serve.json'), '{ not json')
  assert.strictEqual(reviewServerFor(repo, { alive: () => true }), null)
})

// --- the page ----------------------------------------------------------------------

test('every value is escaped', () => {
  const board = { ok: true, data: { groups: { needsYou: [r('<b>p</b>', '/a', 'feat-<script>', 'verdict', 'waits on "x" & <img src=x onerror=alert(1)>')] }, cannotTell: [{ project: '<i>q</i>', reason: '<u>why</u>' }] } }
  const html = renderHubPage(buildModel({ board, serverFor: up, host: '127.0.0.1', now: NOW }), { now: NOW })
  for (const raw of ['<b>p</b>', '<script>', '<img', '<i>q</i>', '<u>why</u>']) assert.ok(!html.includes(raw), raw)
  assert.match(html, /feat-&lt;script&gt;/)
  assert.match(html, /href="http:\/\/127\.0\.0\.1:7760\/tok\/feat-%3Cscript%3E"/)
})

test('the page carries no script, and its tabs are links', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  assert.doesNotMatch(html, /<script/i)
  assert.match(html, /<a class="navl on" href="\.\/" aria-current="page">Status<\/a>/)
  assert.match(html, /<a class="navl" href="\.\/\?view=project">Projects<\/a>/)
  assert.match(html, /<a class="navl" href="\.\/_day">Day<\/a>/)
  assert.match(html, /<a class="pill only-wide" href="\.\/">2 need you<\/a>/)
  assert.match(html, /<title>Hub \(2\)<\/title>/)
})

test('by project shows the same rows under each project, most urgent first', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'project', now: NOW })
  // The matrix for a wide window: a row per project, a column per group.
  assert.match(html, /<table class="mx"/)
  const alpha = /<tr><th scope="row"[^>]*><span class="mono t-label">alpha<\/span><\/th>(.*?)<\/tr>/s.exec(html)[1]
  const cells = alpha.split('<td>').slice(1)
  assert.strictEqual(cells.length, 4)
  assert.match(cells[0], /feat-review/)
  assert.strictEqual(cells[1].replace('</td>', ''), '', 'alpha has nothing running')
  assert.match(cells[2], /feat-parked/)
  assert.match(cells[3], /bug-fixed/)
  // The same rows stacked for a narrow one, most urgent first.
  const narrow = html.slice(html.indexOf('only-narrow'))
  assert.match(narrow, /<h2 class="mono">alpha<\/h2><span class="n">1 needs you<\/span>/)
  assert.ok(narrow.indexOf('feat-review') < narrow.indexOf('feat-parked'))
  assert.ok(narrow.indexOf('feat-parked') < narrow.indexOf('bug-fixed'))
  assert.match(html, /Ready to start <span class="chip">2<\/span>/)
})

const DAY = {
  ok: true,
  data: {
    kind: 'todo',
    leftOff: { day: '2026-12-04', label: 'Friday 4 December 2026' },
    todayLabel: 'Monday 7 December 2026',
    lookbackDays: 14,
    projects: [
      {
        repo: '/a',
        name: 'alpha',
        here: false,
        groups: [{ spec: 'feat-review', branch: 'feat/review', left: 'abc1234 feat(x): add <thing>', prompt: '/spec-next', inFlight: { detail: 'phase 1 of 3', next: 'press a verdict' } }],
        finished: ['bug-fixed'],
        today: { commits: 2, moves: 1 },
        blocked: [{ spec: 'feat-parked', kind: 'parked', where: 'phase 2', text: 'prod logs', until: '2026-12-11' }],
      },
    ],
    notes: ['one transcript could not be read'],
  },
}

test('the day shows where each project was left, what is in the way and today so far', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'day', day: DAY, dayAt: NOW.getTime(), now: NOW })
  assert.match(html, /Left off Friday 4 December 2026<span[^>]*> · today Monday 7 December 2026<\/span>/)
  assert.match(html, /left: abc1234 feat\(x\): add &lt;thing&gt;/)
  assert.match(html, /last typed: \/spec-next/)
  assert.match(html, /now: phase 1 of 3 · next: press a verdict/)
  assert.match(html, /today: 2 commits, 1 move/)
  assert.match(html, /<span class="chip done">Finished<\/span>/)
  assert.match(html, /<span class="chip wait">Blocked<\/span>/)
  assert.match(html, /prod logs/)
  assert.match(html, /one transcript could not be read/)
  assert.match(html, /read 10:42, day read 10:42/, 'the board and the day each say when they were read')
  assert.match(html, /<a class="navl on" href="\.\/_day" aria-current="page">Day<\/a>/)
})

test('a day that could not be read says so, and an empty one is not a failure', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  const failed = renderHubPage(m, { view: 'day', day: { ok: false, reason: 'skitterspec todo gave no answer in 300s' }, now: NOW })
  assert.match(failed, /The day could not be read/)
  assert.match(failed, /gave no answer in 300s/)
  const empty = renderHubPage(m, { view: 'day', day: { ok: true, data: { kind: 'todo', leftOff: null, lookbackDays: 14, projects: [], notes: [] } }, now: NOW })
  assert.match(empty, /Nothing in the last 14 days/)
  assert.match(empty, /Nothing in flight/)
  assert.doesNotMatch(empty, /could not be read/)
})

test('the pane shows the row its address names, and the first Needs you row otherwise', () => {
  const m = buildModel({ board: BOARD, serverFor: up, host: '127.0.0.1', now: NOW })
  const first = renderHubPage(m, { now: NOW })
  assert.match(first, /<div class="r only-wide" id="detail">.*<div class="t-title">Review<\/div>/s)
  const second = renderHubPage(m, { row: 'beta/feat-due', now: NOW })
  assert.match(second, /<div class="r only-wide" id="detail">.*<div class="t-title">Due<\/div>/s)
  assert.match(second, /<a class="row on" href="\.\/\?row=beta%2Ffeat-due#detail"/)
  assert.match(second, /It has no page to open from here/, 'beta has no review server')
  const unknown = renderHubPage(m, { row: 'nobody/nothing', now: NOW })
  assert.match(unknown, /<div class="r only-wide" id="detail">.*<div class="t-title">Review<\/div>/s, 'an address that names no row shows the first')
})

test('on a narrow screen there is no pane: a Needs you row opens its page', () => {
  const html = renderHubPage(buildModel({ board: BOARD, serverFor: up, host: '127.0.0.1', now: NOW }), { now: NOW })
  const narrow = /<section class="needbox only-narrow">(.*?)<\/section>/s.exec(html)[1]
  assert.match(narrow, /<a class="row" href="http:\/\/127\.0\.0\.1:7760\/tok\/feat-review">/)
  assert.doesNotMatch(narrow, /\?row=/, 'no row there leads to a pane that is not shown')
  assert.match(narrow, /<div class="row"><span class="tile">.*feat-due/s, 'a row with no page is not a link')
  assert.match(html, /<section class="needbox only-wide">/)
  assert.match(html, /max-width: 759\.98px\) \{ \.only-wide \{ display: none !important/)
})

test('the pane links and says; it offers no way to answer', () => {
  const html = renderHubPage(buildModel({ board: BOARD, serverFor: up, host: '127.0.0.1', now: NOW }), { now: NOW })
  assert.doesNotMatch(html, /<(button|textarea|input|form)\b/i)
})

test('a row leads with a tile for its kind, and backlog specs stay closed after Done today', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  assert.match(html, /<a class="row on"[^>]*><span class="tile"><svg viewBox="0 0 16 16" aria-hidden="true">/)
  assert.ok(html.indexOf('Done today') < html.indexOf('<details class="ready">'))
  assert.doesNotMatch(html, /<details class="ready" open/)
  assert.match(html, /<span class="sess none">alpha<\/span>/, 'the session badge slot holds the project until sessions are numbered')
})

test('the phase bar is drawn from the board\'s own words, and never guessed', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  assert.match(html, /<div class="segs" role="img" aria-label="4 phases, 1 done"><i class="d"><\/i><i class="r"><\/i><i class="x"><\/i><i class="x"><\/i><\/div>/)
  const { segsHtml } = require('../src/hub/page.js')
  assert.strictEqual(segsHtml({ text: 'backlog · ready', group: 'ready' }), '')
  assert.strictEqual(segsHtml({ text: 'phase 5 of 3', group: 'running' }), '', 'a count that makes no sense draws nothing')
  assert.strictEqual(segsHtml({ text: '(no spec)', group: 'running' }), '')
})

// --- reading the engine ------------------------------------------------------------

test('the board and the day are the CLI\'s own answers, for every project', async () => {
  const asked = []
  const run = async (args, opts) => {
    asked.push([args.join(' '), opts.timeoutMs])
    return { ok: true, data: {} }
  }
  await readBoard(run)
  await readDay(run)
  assert.deepStrictEqual(asked.map((a) => a[0]), ['status --board --all-projects --json', 'todo --all-projects --json'])
  assert.ok(asked[1][1] > asked[0][1], 'the day is allowed longer than the board')
})

test('an engine that fails, stalls or prints something else is a named cannot-tell', async () => {
  const fake = (error, stdout) => (file, args, opts, cb) => cb(error, stdout)
  assert.deepStrictEqual(await runCli(['x', '--json'], { execFileImpl: fake(null, '{"a":1}') }), { ok: true, data: { a: 1 } })
  const exited = await runCli(['x'], { execFileImpl: fake(Object.assign(new Error('boom'), { code: 2 }), '') })
  assert.deepStrictEqual(exited, { ok: false, reason: 'skitterspec x exited 2' })
  const stalled = await runCli(['x'], { timeoutMs: 5000, execFileImpl: fake(Object.assign(new Error('t'), { killed: true }), '') })
  assert.deepStrictEqual(stalled, { ok: false, reason: 'skitterspec x gave no answer in 5s' })
  const garbage = await runCli(['x'], { execFileImpl: fake(null, 'not json') })
  assert.deepStrictEqual(garbage, { ok: false, reason: 'skitterspec x printed something that is not JSON' })
})

test('a cached read runs once per window, and a failure never replaces a good answer', async () => {
  let clock = 0
  let reads = 0
  let ok = true
  const c = cached(async () => ({ ok, n: (reads += 1) }), { ttlMs: 100, now: () => clock })
  const [a, b] = await Promise.all([c.get(), c.get()])
  assert.strictEqual(reads, 1, 'two requests at once share one read')
  assert.strictEqual(a.value.n, b.value.n)
  clock = 50
  assert.strictEqual((await c.get()).value.n, 1, 'inside the window: no new read')
  clock = 200
  assert.strictEqual((await c.get()).value.n, 2, 'past the window: read again')
  ok = false
  clock = 400
  const kept = await c.get()
  assert.deepStrictEqual([kept.value.ok, kept.value.n, kept.at], [true, 2, 200], 'the last good answer stays, with its own time')
  ok = true
  clock = 401
  assert.strictEqual((await c.get()).value.n, 4, 'and the failure is retried at once, not served for the window')
})

test('with no good answer yet, a failed read is what is said', async () => {
  const c = cached(async () => ({ ok: false, reason: 'nope' }), { ttlMs: 100, now: () => 0 })
  assert.deepStrictEqual((await c.get()).value, { ok: false, reason: 'nope' })
  const thrown = cached(async () => { throw new Error('exploded') }, { ttlMs: 100, now: () => 0 })
  assert.deepStrictEqual((await thrown.get()).value, { ok: false, reason: 'exploded' })
})

test('a stale answer is served at once while a new one is read behind it', async () => {
  let clock = 0
  let release = null
  let reads = 0
  const c = cached(
    () => {
      reads += 1
      if (reads === 1) return { ok: true, n: 1 }
      return new Promise((resolve) => (release = () => resolve({ ok: true, n: reads })))
    },
    { ttlMs: 100, stale: true, now: () => clock },
  )
  assert.deepStrictEqual([(await c.get()).value.n, reads], [1, 1])
  clock = 500
  const old = await c.get()
  assert.deepStrictEqual([old.value.n, old.refreshing, old.at], [1, true, 0], 'the old board, at once, and it says a read is under way')
  await c.get()
  assert.strictEqual(reads, 2, 'only one refresh in flight')
  release()
  await new Promise((r) => setImmediate(r))
  const next = await c.get()
  assert.deepStrictEqual([next.value.n, next.refreshing], [2, false])
})

// --- the server, with the real renderer ---------------------------------------------

function get(port, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: pathname, headers }, (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode, body }))
      })
      .on('error', reject)
  })
}

test('the served hub draws the board, both groupings and the day', async () => {
  let dayReads = 0
  let boardReads = 0
  const run = async (args) => {
    if (args[0] === 'status') {
      boardReads += 1
      return BOARD
    }
    dayReads += 1
    return DAY
  }
  const server = createHubServer({ token: KEY, render: hubRenderer({ run }) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const status = await get(port, `/${KEY}/`)
    assert.strictEqual(status.status, 200)
    assert.match(status.body, /<h2>2 need you<\/h2>/)
    assert.match(status.body, /feat-review/)
    const project = await get(port, `/${KEY}/?view=project`)
    assert.match(project.body, /<span class="mono t-label">alpha<\/span>/)
    assert.strictEqual(dayReads, 0, 'the day is not read until it is asked for')
    const day = await get(port, `/${KEY}/_day`)
    assert.match(day.body, /Left off Friday 4 December 2026/)
    await get(port, `/${KEY}/_day`)
    assert.strictEqual(dayReads, 1, 'the day is cached')
    assert.strictEqual(boardReads, 1, 'the board is kept between requests')
  } finally {
    server.close()
  }
})

test('links follow the door the reader came in by', () => {
  assert.strictEqual(hostOf({ headers: { host: '100.100.1.1:7790' } }), '100.100.1.1')
  assert.strictEqual(hostOf({ headers: { host: 'my-mac.local:7790' } }), 'my-mac.local')
  assert.strictEqual(hostOf({ headers: { host: 'evil"><x>:1' } }), '127.0.0.1')
  assert.strictEqual(hostOf({ headers: {} }), '127.0.0.1')
})
