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

const r = (project, repo, spec, verb, text, extra = {}) => ({ project, repo, spec, verb, command: null, text, ...extra })

// Two projects, every group, as `status --board --all-projects --json` prints
// it since feat-hub-restyle phase 3: five groups, and a type, a start line and
// a sentence on each row.
const BOARD = {
  ok: true,
  data: {
    scope: 'all',
    groups: {
      needsYou: [
        r('alpha', '/a', 'feat-review', 'verdict', 'phase 1 of 3 · page waits · press a verdict on its page', { type: 'review', sentence: 'Phase 1 of 3 is built and waits for your verdict.', start: "cd /wt/feat-review && claude '/spec-resume feat-review'" }),
        r('beta', '/b', 'feat-due', 'due', 'phase 2 of 2 · due: the deploy', { type: 'check', on: '2026-12-05', sentence: 'Its wait should be over: the deploy.', start: "cd /wt/feat-due && claude '/spec-resume feat-due <what happened>'" }),
      ],
      running: [r('beta', '/b', 'feat-build', 'building', 'phase 2 of 4 · building — nothing to run yet', { sentence: 'Phase 2 of 4 is being built.' })],
      parked: [
        r('alpha', '/a', 'feat-parked', 'parked', 'phase 2 of 3 · waits on prod logs (until 2026-12-11)', { on: '2026-12-11', sentence: 'Waits on prod logs (until 2026-12-11).' }),
        r('beta', '/b', 'feat-held', 'held', 'phase 1 of 2 · phase 1 waits on feat-x', { sentence: 'Phase 1 waits on feat-x.' }),
      ],
      done: [r('alpha', '/a', 'bug-fixed', 'done', 'done today', { sentence: 'Finished today.' })],
      backlog: [
        r('alpha', '/a', 'feat-backlog', 'start', 'backlog · ready', { sentence: 'Ready to start.', start: "cd /a && claude '/spec-start feat-backlog'" }),
        r('beta', '/b', 'feat-backlog-2', 'blocked', 'backlog', { sentence: 'Waits on feat-x.' }),
      ],
    },
    cannotTell: [],
  },
}

const EMPTY = () => ({ ok: true, data: { groups: { needsYou: [], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } })

const up = (repo) => (repo === '/a' ? { port: 7760, token: 'tok', loopbackOnly: false } : null)

// --- the model ---------------------------------------------------------------------

test('rows land in the board\'s own five groups, with its types, sentences and start lines', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  assert.strictEqual(m.ok, true)
  assert.deepStrictEqual(m.groups.needsYou.map((x) => [x.project, x.spec, x.type]), [['alpha', 'feat-review', 'review'], ['beta', 'feat-due', 'check']])
  assert.deepStrictEqual(m.groups.running.map((x) => [x.spec, x.type]), [['feat-build', null]])
  assert.deepStrictEqual(m.groups.parked.map((x) => x.spec), ['feat-parked', 'feat-held'])
  assert.deepStrictEqual(m.groups.backlog.map((x) => x.spec), ['feat-backlog', 'feat-backlog-2'])
  assert.deepStrictEqual(m.groups.done.map((x) => x.spec), ['bug-fixed'])
  assert.strictEqual(m.groups.needsYou[0].sentence, 'Phase 1 of 3 is built and waits for your verdict.')
  assert.strictEqual(m.groups.backlog[0].start, "cd /a && claude '/spec-start feat-backlog'")
  assert.deepStrictEqual(m.projects.map((p) => [p.name, p.rows.length]), [['alpha', 4], ['beta', 4]])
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
    assert.doesNotMatch(html, /Nothing needs you/, 'unreadable is never drawn as empty')
  }
})

test('a project that cannot be read is named as such, in the sidebar and on its board, and adds no rows', () => {
  const board = EMPTY()
  board.data.cannotTell = [{ project: 'gamma', reason: 'its checkout could not be read' }]
  const m = buildModel({ board, now: NOW })
  assert.strictEqual(m.projects.length, 0)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<h2>gamma could not be read<\/h2>/)
  assert.match(html, /There is no telling what is in flight there/)
  assert.match(html, /gamma<span>not read<\/span>/)
  assert.match(html, /Read 10:42\. gamma did not answer\./)
  assert.match(renderHubPage(m, { view: 'project', project: 'gamma', now: NOW }), /<h2>gamma could not be read<\/h2>/)
})

// The stays-silent pairs: healthy but unusual inputs accuse nobody.
test('stays silent: no specs in flight is an empty hub, not a failure', () => {
  const m = buildModel({ board: EMPTY(), now: NOW })
  assert.strictEqual(m.ok, true)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /Nothing needs you\. No spec is in flight\./)
  assert.doesNotMatch(html, /could not be read/)
  assert.match(renderHubPage(m, { view: 'parked', now: NOW }), /Nothing is parked/)
  assert.match(renderHubPage(m, { view: 'projects', now: NOW }), /No project has a spec/)
})

test('stays silent: a project with no review server gets cards without links and no warning', () => {
  const m = buildModel({ board: BOARD, serverFor: () => null, now: NOW })
  assert.ok(Object.values(m.groups).flat().every((x) => x.url === null))
  assert.strictEqual(m.groups.running[0].serverDown, false, 'a row that is not waiting on a page says nothing about the server')
  const html = renderHubPage(m, { now: NOW })
  assert.strictEqual((html.match(/Its page is not being served/g) || []).length, 1, 'only the item waiting on a verdict says so')
  assert.match(html, /skitterspec spec-env review serve --host 0\.0\.0\.0/)
})

test('stays silent: an older engine with no types, or a verb this page does not know, is still drawn', () => {
  const board = { ok: true, data: { groups: { needsYou: [r('alpha', '/a', 'feat-x', 'brand-new-verb', 'something new')], waiting: [r('alpha', '/a', 'feat-y', 'parked', 'old group')] } } }
  const m = buildModel({ board, now: NOW })
  assert.strictEqual(m.ok, true)
  assert.strictEqual(m.groups.needsYou[0].type, 'look', 'listed under Needs you as look, never dropped')
  assert.strictEqual(m.groups.needsYou[0].sentence, 'something new', 'the shorthand stands in for a missing sentence')
  assert.match(renderHubPage(m, { now: NOW }), /<b>Look<\/b>something new/)
})

test('stays silent: a branch with no spec is work under way, drawn as running', () => {
  const board = { ok: true, data: { groups: { running: [r('alpha', '/a', 'bump-deps', null, '(no spec)', { sentence: 'Work with no spec, in its own worktree.' })] } } }
  const m = buildModel({ board, now: NOW })
  assert.strictEqual(m.groups.running[0].type, null)
  assert.match(renderHubPage(m, { now: NOW }), /Work with no spec, in its own worktree\./)
})

// --- the links ---------------------------------------------------------------------

test('a card opens its item, and the item shows the spec\'s page through the hub, never the project\'s address', () => {
  const m = buildModel({ board: BOARD, serverFor: up, host: '192.168.0.9', now: NOW })
  const review = m.groups.needsYou.find((x) => x.spec === 'feat-review')
  assert.strictEqual(review.served, true)
  assert.strictEqual(m.groups.running[0].served, false, 'beta has no server')
  assert.strictEqual(m.groups.done[0].served, false, 'a finished spec has no page to open')
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<a class="cd hot on" href="\.\/\?row=alpha%2Ffeat-review" aria-current="true">/)
  assert.match(html, /<iframe class="pv" src="\.\/p\/alpha\/feat-review" title="feat-review, its page"[^>]*><\/iframe>/)
  assert.match(html, /<details class="st"><summary>Start an agent on it/, 'beside a page, the start line folds away')
  for (const view of ['now', 'today', 'parked', 'projects', 'project']) {
    const page = renderHubPage(m, { view, project: 'alpha', row: 'alpha/feat-parked', now: NOW })
    assert.ok(!page.includes(':7760') && !page.includes('/tok/'), `${view}: the project's server and token never reach the browser`)
  }
  // On a project's board a card opens its item too.
  assert.match(renderHubPage(m, { view: 'project', project: 'alpha', now: NOW }), /<a class="cd" href="\.\/\?row=alpha%2Ffeat-parked">/)
  // A parked spec opened from its card is the item, though Now does not list it.
  assert.match(renderHubPage(m, { row: 'alpha/feat-parked', now: NOW }), /<iframe class="pv" src="\.\/p\/alpha\/feat-parked"/)
})

test('a loopback-only review server is still shown: the hub reaches it over loopback', () => {
  const local = () => ({ port: 7760, token: null, loopbackOnly: true })
  assert.strictEqual(buildModel({ board: BOARD, serverFor: local, host: '100.100.1.1', now: NOW }).groups.needsYou[0].served, true)
})

test('the arrows move through Needs you, in list order, and wrap', () => {
  const m = buildModel({ board: BOARD, serverFor: up, now: NOW })
  const html = renderHubPage(m, { row: 'alpha/feat-review', now: NOW })
  assert.match(html, /<div class="nav">1 of 2<a class="ib" href="\.\/\?row=beta%2Ffeat-due" aria-label="Previous: feat-due">.*<a class="ib" href="\.\/\?row=beta%2Ffeat-due" aria-label="Next: feat-due">/s)
  assert.doesNotMatch(renderHubPage(m, { row: 'beta/feat-build', now: NOW }), /class="nav"/, 'a running spec is not in the Needs you order')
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
  const board = { ok: true, data: { groups: { needsYou: [r('<b>p</b>', '/a', 'feat-<script>', 'verdict', 'waits on "x" & <img src=x onerror=alert(1)>', { type: 'review', sentence: '<img src=y>', start: "cd '/x <y>' && claude" })] }, cannotTell: [{ project: '<i>q</i>', reason: '<u>why</u>' }] } }
  const m = buildModel({ board, serverFor: up, host: '127.0.0.1', now: NOW })
  for (const view of ['now', 'today', 'parked', 'projects', 'project']) {
    // The page's own scripts (Copy, and the frame fit) are the only `<script>`s
    // allowed; they are constants, so strip them all first.
    const html = renderHubPage(m, { view, project: '<b>p</b>', now: NOW }).replace(/<script>[\s\S]*?<\/script>/g, '')
    for (const raw of ['<b>p</b>', '<script>', '<img', '<i>q</i>', '<u>why</u>', '<y>']) assert.ok(!html.includes(raw), `${view}: ${raw}`)
  }
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /feat-&lt;script&gt;/)
  assert.match(html, /src="\.\/p\/%3Cb%3Ep%3C%2Fb%3E\/feat-%3Cscript%3E"/)
})

test('the four places are links in a sidebar and a bottom bar, with no script but Copy\'s and the live client', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  const { COPY_JS, FIT_JS } = require('../src/hub/page.js')
  assert.deepStrictEqual([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]), [COPY_JS, FIT_JS], 'Copy\'s, and the frame fitter Now always carries (bug-hub-fold-collapses)')
  const parked = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'parked', now: NOW })
  // Copy's rides every page, since a live swap can bring a command onto a
  // page drawn without one (bug-live-swap-hides-copy).
  assert.deepStrictEqual(parked.match(/<script[^>]*>/gi), ['<script>', '<script data-events="./_events" data-fragment="./_fragment/">'], 'a page with no command carries Copy\'s and the live client')
  assert.match(html, /<body class="hub c">/)
  const sb = /<nav class="sb" aria-label="Places" data-live="sb">(.*?)<\/nav>/s.exec(html)[1]
  assert.match(sb, /<a class="v on" href="\.\/" aria-current="page">Now<span class="o">2<\/span><\/a>/)
  assert.match(sb, /<a class="v" href="\.\/_day">Today<\/a>/)
  assert.match(sb, /<a class="v" href="\.\/\?view=parked">Parked<span class="w2">1 due<\/span><\/a>/)
  assert.match(sb, /<a class="v" href="\.\/\?project=alpha">alpha<span class="o">1<\/span><\/a>/)
  const nb = /<nav class="nb" aria-label="Places" data-live="nb">(.*?)<\/nav>/s.exec(html)[1]
  for (const [href, label] of [['./', 'Now'], ['./_day', 'Today'], ['./?view=parked', 'Parked'], ['./?view=projects', 'Projects']]) {
    assert.ok(nb.includes(`href="${href}"><svg`) || nb.includes(`aria-current="page" href="${href}"><svg`), label)
  }
  assert.match(nb, /Now<em>2<\/em>/)
  assert.match(html, /<title>\(2\) Now<\/title>/, 'the count is in the title, so a browser tab shows it')
})

test('Now: Needs you then Running, each a group that folds without script', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  const list = /<div class="nl"[^>]*>(.*?)<section class="rd"/s.exec(html)[1]
  assert.match(list, /<details data-fold="[^"]+" open><summary><span class="dot needs"[^>]*><\/span>Needs you<span class="mu">2<\/span>/)
  assert.match(list, /<details data-fold="[^"]+" open><summary><span class="dot run"[^>]*><\/span>Running<span class="mu">1<\/span>/)
  assert.ok(list.indexOf('Needs you') < list.indexOf('Running'))
  assert.doesNotMatch(list, /feat-parked|feat-backlog|bug-fixed/, 'Now lists only what needs you and what is running')
  assert.match(list, /<span class="ss"><b>Review<\/b>Phase 1 of 3 is built and waits for your verdict\.<\/span>/)
  assert.match(list, /<a class="cd chk" href="\.\/\?row=beta%2Ffeat-due"><span class="ci"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10v9\.5H3z/)
})

test('Now: the item is the row the address names, else the first Needs you row', () => {
  const m = buildModel({ board: BOARD, serverFor: up, host: '127.0.0.1', now: NOW })
  const first = renderHubPage(m, { now: NOW })
  assert.match(first, /<main class="app" /, 'no row named: a phone shows the list')
  assert.match(first, /<section class="rd" id="item">.*<h1>feat-review<\/h1>/s)
  const second = renderHubPage(m, { row: 'beta/feat-due', now: NOW })
  assert.match(second, /<main class="app open" /, 'a row named: a phone shows the item in place of the list')
  assert.match(second, /<section class="rd" id="item">.*<h1>feat-due<\/h1>.*<div class="mu sm13">Check: Its wait should be over: the deploy\.<\/div>/s)
  assert.match(second, /<a class="b gh bk only-narrow" href="\.\/">/, 'a way back to the list on a phone')
  const unknown = renderHubPage(m, { row: 'nobody/nothing', now: NOW })
  assert.match(unknown, /<main class="app" /)
  assert.match(unknown, /<section class="rd" id="item">.*<h1>feat-review<\/h1>/s, 'an address that names no row shows the first')
})

test('the item shows how to start an agent on it, and answers nothing but a Check', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  const review = renderHubPage(m, { row: 'alpha/feat-review', now: NOW })
  assert.match(review, /Start an agent on it/)
  assert.doesNotMatch(review, /<(textarea|input|form)\b/i, 'a review is answered on its page, not by the hub')
  const buttons = [...review.matchAll(/<button[^>]*>([^<]*)<\/button>/g)]
  assert.ok(buttons.length > 0 && buttons.every((x) => /data-copy hidden/.test(x[0]) && x[1] === 'Copy'), 'the only buttons are Copy, drawn hidden until the script shows them')
  const check = renderHubPage(m, { row: 'beta/feat-due', now: NOW })
  assert.match(check, /<pre>cd \/wt\/feat-due &amp;&amp; claude &#39;\/spec-resume feat-due &lt;what happened&gt;&#39;<\/pre>/)
  assert.doesNotMatch(check, /<textarea\b/i)
  const actions = [...check.matchAll(/<form method="post" action="([^"]*)"/g)].map((x) => x[1])
  assert.ok(actions.length >= 5 && actions.every((x) => x === './check/beta/feat-due'), 'every form is the Check\'s own, posting to the hub')
})

test('every command shown has a Copy button over exactly its text', () => {
  const m = buildModel({ board: BOARD, serverFor: () => null, now: NOW })
  const html = renderHubPage(m, { now: NOW })
  // feat-review waits on a verdict with no server: the serve command and the start line.
  const blocks = [...html.matchAll(/<div class="sx"><div class="t">sh<button class="b gh" type="button" data-copy hidden[^>]*>Copy<\/button><\/div><pre>([^<]*)<\/pre><\/div>/g)].map((x) => x[1])
  assert.deepStrictEqual(blocks, ['skitterspec spec-env review serve --host 0.0.0.0', 'cd /wt/feat-review &amp;&amp; claude &#39;/spec-resume feat-review&#39;'])
  assert.strictEqual((html.match(/<pre>/g) || []).length, blocks.length, 'no command without its button')
  const { COPY_JS } = require('../src/hub/page.js')
  assert.match(COPY_JS, /navigator\.clipboard && window\.isSecureContext/, 'the clipboard API only where it exists')
  assert.match(COPY_JS, /execCommand\('copy'\)/, 'a fallback for plain HTTP on the LAN')
  assert.match(COPY_JS, /'Copied'/)
  assert.match(COPY_JS, /2000/, 'says Copied for two seconds')
})

const PRODUCTS = {
  ok: true,
  data: {
    groups: {
      needsYou: [r('ereqs', '/e', 'feat-inbox', 'verdict', 'phase 1 of 2', { type: 'review', sentence: 'x', product: 'ereqs' }), r('ereqs', '/e', 'feat-bids', 'next', 'phase 2 of 3', { type: 'continue', sentence: 'y', product: 'tendering' })],
      running: [r('ereqs', '/e', 'feat-run', 'building', 'phase 1 of 1', { sentence: 'z', product: 'tendering' })],
      parked: [],
      done: [],
      backlog: [r('solo', '/s', 'feat-solo', 'start', 'backlog', { sentence: 'w' })],
    },
    cannotTell: [],
  },
}

test('a project with products is split into them: sidebar, badges, list and board', () => {
  const m = buildModel({ board: PRODUCTS, now: NOW })
  const now = renderHubPage(m, { now: NOW })
  const sb = /<nav class="sb" aria-label="Places" data-live="sb">(.*?)<\/nav>/s.exec(now)[1]
  assert.match(sb, /<a class="v" href="\.\/\?project=ereqs">ereqs<span class="o">2<\/span><\/a><a class="v sb2" href="\.\/\?project=ereqs&amp;product=ereqs">Ereqs<span class="o">1<\/span><\/a><a class="v sb2" href="\.\/\?project=ereqs&amp;product=tendering">Tendering<span class="o">1<\/span><\/a>/)
  assert.match(now, /<span class="nn">feat-bids<\/span><span class="pb">ereqs Tendering<\/span>/)
  assert.match(now, /<span class="nn">feat-inbox<\/span><span class="pb">ereqs<\/span>/, 'the product named after its project adds nothing to the badge')
  const board = renderHubPage(m, { view: 'project', project: 'ereqs', now: NOW })
  assert.match(board, /<nav class="pill2"[^>]*><a class="on" aria-current="page" href="\.\/\?project=ereqs">All<\/a><a href="\.\/\?project=ereqs&amp;product=ereqs">Ereqs<\/a><a href="\.\/\?project=ereqs&amp;product=tendering">Tendering<\/a><\/nav>/)
  assert.match(board, /<span class="nn">feat-bids<\/span><span class="pb">Tendering<\/span>/)
  const tnd = renderHubPage(m, { view: 'project', project: 'ereqs', product: 'tendering', now: NOW })
  assert.match(tnd, /<a class="on" aria-current="page" href="\.\/\?project=ereqs&amp;product=tendering">Tendering<\/a>/)
  assert.doesNotMatch(tnd.split('<div class="kb')[1], /feat-inbox/, 'only that product\'s specs')
  assert.match(tnd, /<a class="v sb2 on" href="\.\/\?project=ereqs&amp;product=tendering" aria-current="page">/)
  const list = renderHubPage(m, { view: 'projects', now: NOW })
  assert.match(list, /<a class="ln2" style="padding:13px 0 13px 20px;font-size:15px" href="\.\/\?project=ereqs&amp;product=tendering"><span>Tendering<\/span>/)
})

test('stays silent: a project with no products, or one product, is not split', () => {
  const m = buildModel({ board: PRODUCTS, now: NOW })
  const html = renderHubPage(m, { view: 'project', project: 'solo', now: NOW })
  assert.doesNotMatch(html, /class="pill2"/)
  assert.doesNotMatch(html, /sb2[^"]*" href="\.\/\?project=solo&amp;/)
  const one = { ok: true, data: { groups: { needsYou: [r('x', '/x', 'feat-a', 'next', 'p', { type: 'continue', sentence: 's', product: 'only' })] }, cannotTell: [] } }
  const page = renderHubPage(buildModel({ board: one, now: NOW }), { view: 'project', project: 'x', product: 'nope', now: NOW })
  assert.doesNotMatch(page, /class="pill2"|sb2/)
  assert.match(page, /feat-a/, 'a product the project does not have shows everything')
})

test('Parked: a calendar by date, due Checks in it, then what waits on something with no day', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'parked', now: NOW })
  assert.match(html, /<a class="v on" href="\.\/\?view=parked" aria-current="page">Parked/)
  const cols = html.split('<section><div class="ac"').slice(1)
  assert.strictEqual(cols.length, 2, 'By date, and Until something happens: no Due now column')
  assert.match(cols[0], /By date<span class="mu">2<\/span>/)
  const days = [...cols[0].matchAll(/<div class="dh"><span>([^<]*)<\/span><span class="dn (\w+)">([^<]*)<\/span><\/div>/g)].map((m) => [m[1], m[2], m[3]])
  assert.deepStrictEqual(days, [['5th Dec 26 (Sat)', 'over', '2d over'], ['11th Dec 26 (Fri)', 'soon', '4d']], 'earliest first; a passed day is red, this week orange')
  assert.ok(cols[0].indexOf('feat-due') < cols[0].indexOf('feat-parked'))
  assert.match(cols[0], /value="yes"><button class="b" type="submit">Yes<\/button>/, 'a due Check carries its answers')
  assert.match(cols[1], /Until something happens<span class="mu">1<\/span>.*feat-held/s)
  assert.match(html, /<title>\(2\) Parked<\/title>/)
})

test('a day more than a week off is blue, and today says today', () => {
  const far = JSON.parse(JSON.stringify(BOARD))
  far.data.groups.parked[0].on = '2026-12-21'
  far.data.groups.needsYou[1].on = '2026-12-07'
  const html = renderHubPage(buildModel({ board: far, now: NOW }), { view: 'parked', now: NOW })
  assert.match(html, /<span>7th Dec 26 \(Mon\)<\/span><span class="dn soon">today<\/span>/)
  assert.match(html, /<span>21st Dec 26 \(Mon\)<\/span><span class="dn later">14d<\/span>/)
})

test('stays silent: a due Check whose day the engine did not say is still listed, first', () => {
  const noday = JSON.parse(JSON.stringify(BOARD))
  delete noday.data.groups.needsYou[1].on
  const html = renderHubPage(buildModel({ board: noday, now: NOW }), { view: 'parked', now: NOW })
  const cal = html.split('<section><div class="ac"')[1]
  assert.match(cal, /^.*?<div class="dh"><span>Due now<\/span><\/div>.*feat-due/s)
  assert.ok(cal.indexOf('feat-due') < cal.indexOf('feat-parked'))
})

test('a project\'s board: six columns on a wide screen, groups that fold on a phone', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'project', project: 'alpha', now: NOW })
  const wide = /<div class="kb only-wide">(.*?)<\/div><div class="secs only-narrow"/s.exec(html)[1]
  const heads = [...wide.matchAll(/<div class="kh">.*?<\/span>(.*?)<span class="mu">(\d+)<\/span>/g)].map((m) => [m[1], Number(m[2])])
  assert.deepStrictEqual(heads, [['Backlog', 1], ['Parked', 1], ['In progress', 0], ['Running', 0], ['Needs you', 1], ['Done today', 1]])
  assert.doesNotMatch(wide, /feat-due|feat-build/, 'only this project\'s rows')
  const narrow = /<div class="secs only-narrow"[^>]*>(.*)<\/div><\/section>/s.exec(html)[1]
  assert.match(narrow, /<details data-fold="[^"]+" open><summary>.*Needs you/s)
  assert.match(narrow, /<details data-fold="[^"]+"><summary><span class="dot "[^>]*><\/span>Backlog/, 'the backlog stays closed')
  assert.match(html, /<title>\(2\) alpha<\/title>/)
})

test('Projects, on a phone: one line each, saying what it holds', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'projects', now: NOW })
  assert.match(html, /<a class="ln2"[^>]*href="\.\/\?project=alpha"><span>alpha<\/span><span style="font-size:14px" class=""><span style="color:var\(--needs-ink\)">1 needs you<\/span>/)
  assert.match(html, /<nav class="nb" aria-label="Places" data-live="nb">.*<a class="on" aria-current="page" href="\.\/\?view=projects">/s)
})

test('a project the hub does not know is said so, not drawn as an empty board', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'project', project: 'nobody', now: NOW })
  assert.match(html, /<h2>Nothing here<\/h2>/)
})

test('the phase bar is drawn from the board\'s own words, and never guessed', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  assert.match(html, /<div class="segs" role="img" aria-label="4 phases, 1 done"><i class="d"><\/i><i class="r"><\/i><i class="x"><\/i><i class="x"><\/i><\/div>/)
  const { segsHtml } = require('../src/hub/page.js')
  assert.strictEqual(segsHtml({ text: 'backlog · ready', group: 'backlog' }), '')
  assert.strictEqual(segsHtml({ text: 'phase 5 of 3', group: 'running' }), '', 'a count that makes no sense draws nothing')
  assert.strictEqual(segsHtml({ text: '(no spec)', group: 'running' }), '')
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

test('Today: to do, doing, done and parked from the board, then where each project was left, with its own read time', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { view: 'today', day: DAY, dayAt: NOW.getTime() - 5 * 60_000, now: NOW })
  assert.match(html, /<h1>Monday 7 December<\/h1>/)
  assert.match(html, /2 need you, 1 is running\./)
  const kb = /<div class="kb k4"[^>]*>(.*?)<h2 class="h"/s.exec(html)[1]
  const heads = [...kb.matchAll(/<div class="kh">.*?<\/span>(.*?)<span class="mu">/g)].map((m) => m[1])
  assert.deepStrictEqual(heads, ['To do', 'Doing', 'Done', 'Parked'])
  assert.match(html, /Left off Friday 4 December 2026 <span class="mu" style="font-weight:400">read 10:37<\/span>/, 'the day says its own read time')
  assert.match(html, /Read 10:42\./, 'and the board its own')
  assert.match(html, /left: abc1234 feat\(x\): add &lt;thing&gt; · now: phase 1 of 3/)
  assert.match(html, /<span class="mono">bug-fixed<\/span><span class="mu sm13">alpha<\/span><p>Finished<\/p>/)
  assert.match(html, /prod logs/)
  assert.match(html, /one transcript could not be read/)
  assert.match(html, /<a class="v on" href="\.\/_day" aria-current="page">Today<\/a>/)
})

test('a day that could not be read says so, and an empty one is not a failure', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  const failed = renderHubPage(m, { view: 'today', day: { ok: false, reason: 'skitterspec todo gave no answer in 300s' }, now: NOW })
  assert.match(failed, /The day could not be read/)
  assert.match(failed, /gave no answer in 300s/)
  const empty = renderHubPage(m, { view: 'today', day: { ok: true, data: { kind: 'todo', leftOff: null, lookbackDays: 14, projects: [], notes: [] } }, now: NOW })
  assert.match(empty, /Nothing in the last 14 days/)
  assert.match(empty, /No project has a spec open/)
  assert.doesNotMatch(empty, /could not be read/)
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
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
      })
      .on('error', reject)
  })
}

test('the served hub draws the four places and a project, and reads the day only for Today', async () => {
  let dayReads = 0
  let boardReads = 0
  const run = async (args) => {
    if (args[0] === 'status') {
      boardReads += 1
      return BOARD
    }
    // A project's page reads its ideas (feat-hub-followups phase 5).
    if (args[0] === 'idea') return { ok: true, data: { ideas: [] } }
    dayReads += 1
    return DAY
  }
  const server = createHubServer({ token: KEY, render: hubRenderer({ run }) })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const status = await get(port, `/${KEY}/`)
    assert.strictEqual(status.status, 200)
    assert.match(status.body, /<title>\(2\) Now<\/title>/)
    assert.match(status.body, /feat-review/)
    const old = await get(port, `/${KEY}/?view=project`)
    assert.strictEqual(old.status, 301, 'the first design\'s project view is sent to Projects')
    assert.strictEqual(old.headers.location, './?view=projects')
    const projects = await get(port, `/${KEY}/?view=projects`)
    assert.match(projects.body, /<h1 style="padding-bottom:10px">Projects<\/h1>/)
    const alpha = await get(port, `/${KEY}/?project=alpha`)
    assert.match(alpha.body, /<title>\(2\) alpha<\/title>/)
    const parked = await get(port, `/${KEY}/?view=parked`)
    assert.match(parked.body, /<h1>Parked<\/h1>/)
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

// --- Check (phase 6) --------------------------------------------------------------

const { readChecks, writeCheck, addDays, nextMonday } = require('../src/hub/state.js')

test('a Check offers Yes, ask again tomorrow, in three days, next Monday or on a date, and Stop asking', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { row: 'beta/feat-due', now: NOW })
  assert.match(html, /<input type="hidden" name="answer" value="yes"><button class="b p" type="submit">Yes, carry on<\/button>/)
  for (const [label, date] of [['Tomorrow', '2026-12-08'], ['In 3 days', '2026-12-10'], ['Next Monday', '2026-12-14']]) {
    assert.ok(html.includes(`<input type="hidden" name="answer" value="later"><input type="hidden" name="until" value="${date}"><button class="b" type="submit">${label}</button>`), label)
  }
  assert.match(html, /<input class="ta" type="date" name="until" min="2026-12-08" required/)
  assert.match(html, /value="stop"><button class="b gh" type="submit">Stop asking<\/button>/)
  assert.strictEqual(addDays(NOW, 1), '2026-12-08')
  assert.strictEqual(nextMonday(NOW), '2026-12-14', 'from a Monday, the next one')
  assert.strictEqual(nextMonday(new Date(2026, 11, 9)), '2026-12-14')
})

test('Yes turns the Check into Continue with its start line, and can be undone', () => {
  const checks = { ok: true, checks: { 'beta/feat-due': { answer: 'yes', at: 'x' } } }
  const m = buildModel({ board: BOARD, now: NOW, checks, today: '2026-12-07' })
  const row = m.groups.needsYou.find((x) => x.spec === 'feat-due')
  assert.strictEqual(row.type, 'continue')
  const html = renderHubPage(m, { row: 'beta/feat-due', now: NOW })
  assert.match(html, /Ready to carry on/)
  assert.match(html, /value="undo"><button class="b gh" type="submit">Undo: it has not happened<\/button>/)
  assert.match(html, /\/spec-resume feat-due &lt;what happened&gt;/)
})

test('Ask later moves the Check to Parked until its day, then asks again', () => {
  const checks = { ok: true, checks: { 'beta/feat-due': { answer: 'later', until: '2026-12-10', at: 'x' } } }
  const before = buildModel({ board: BOARD, now: NOW, checks, today: '2026-12-07' })
  assert.ok(!before.groups.needsYou.some((x) => x.spec === 'feat-due'))
  assert.match(before.groups.parked.find((x) => x.spec === 'feat-due').sentence, /Asking again on 2026-12-10\./)
  assert.match(renderHubPage(before, { view: 'parked', now: NOW }), /<span>10th Dec 26 \(Thu\)<\/span><span class="dn soon">3d<\/span><\/div><div class="stack g8"><a class="cd" href="\.\/\?row=beta%2Ffeat-due"/, 'under the day it will ask again')
  const on = buildModel({ board: BOARD, now: NOW, checks, today: '2026-12-10' })
  assert.strictEqual(on.groups.needsYou.find((x) => x.spec === 'feat-due').type, 'check', 'its day has come')
})

test('Stop asking leaves it in Parked with no reminder', () => {
  const checks = { ok: true, checks: { 'beta/feat-due': { answer: 'stop', at: 'x' } } }
  const m = buildModel({ board: BOARD, now: NOW, checks, today: '2099-01-01' })
  assert.ok(!m.groups.needsYou.some((x) => x.spec === 'feat-due'))
  assert.match(renderHubPage(m, { row: 'beta/feat-due', now: NOW }), /Not asking again\. It stays in Parked\./)
})

test('stays silent: an answer for a spec that is no longer a Check is ignored', () => {
  const checks = { ok: true, checks: { 'alpha/feat-review': { answer: 'stop', at: 'x' }, 'alpha/feat-parked': { answer: 'yes', at: 'x' } } }
  const m = buildModel({ board: BOARD, now: NOW, checks, today: '2026-12-07' })
  assert.strictEqual(m.groups.needsYou.find((x) => x.spec === 'feat-review').type, 'review')
  assert.strictEqual(m.groups.parked.find((x) => x.spec === 'feat-parked').check, undefined)
})

test('a checks file that cannot be read applies nothing and says so in the read line', () => {
  const m = buildModel({ board: BOARD, now: NOW, checks: { ok: false, why: 'not JSON' } })
  assert.strictEqual(m.groups.needsYou.find((x) => x.spec === 'feat-due').type, 'check')
  const html = renderHubPage(m, { now: NOW })
  const sb = /<nav class="sb" aria-label="Places" data-live="sb">(.*?)<\/nav>/s.exec(html)[1]
  assert.match(sb, /Your Check answers cannot be read \(not JSON\), so none is applied\./, 'in the read line, which a phone sees under the list')
})

test('checks.json: absent, readable, corrupt; each answer round-trips; a corrupt file is kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-checks-'))
  assert.deepStrictEqual(readChecks(dir), { ok: true, checks: {} }, 'no file is no answers, not an error')
  const now = new Date(2026, 11, 7, 9)
  assert.deepStrictEqual(writeCheck(dir, 'p/s', { answer: 'yes' }, { now }), { ok: true })
  assert.strictEqual(readChecks(dir).checks['p/s'].answer, 'yes')
  assert.deepStrictEqual(writeCheck(dir, 'p/s', { answer: 'later', until: '2026-12-09' }, { now }), { ok: true })
  assert.strictEqual(readChecks(dir).checks['p/s'].until, '2026-12-09')
  assert.deepStrictEqual(writeCheck(dir, 'p/s', { answer: 'stop' }, { now }), { ok: true })
  assert.deepStrictEqual(writeCheck(dir, 'p/s', { answer: 'undo' }, { now }), { ok: true })
  assert.deepStrictEqual(readChecks(dir).checks, {})
  for (const bad of [{ answer: 'maybe' }, { answer: 'later' }, { answer: 'later', until: '2026-02-30' }, { answer: 'later', until: '2026-12-07' }, { answer: 'later', until: 'soon' }]) {
    assert.strictEqual(writeCheck(dir, 'p/s', bad, { now }).ok, false, JSON.stringify(bad))
  }
  fs.writeFileSync(path.join(dir, 'checks.json'), '{ hand edit')
  assert.strictEqual(readChecks(dir).ok, false)
  const refused = writeCheck(dir, 'p/s', { answer: 'yes' }, { now })
  assert.strictEqual(refused.ok, false)
  assert.strictEqual(refused.status, 409)
  assert.strictEqual(fs.readFileSync(path.join(dir, 'checks.json'), 'utf-8'), '{ hand edit', 'never written over')
})

// feat-spec-page-questions: the hub lists each open question under Needs you,
// with a link to answer it on the spec's page.
const asking = (extra = {}) => ({
  ok: true,
  data: {
    groups: {
      needsYou: [r('alpha', '/a', 'feat-ask', 'answer', 'phase 2 of 3 · 1 question open', { type: 'question', sentence: 'A question waits for you: Which <group>?', questions: [{ id: 'q1', text: 'Which <group>?' }], ...extra })],
      running: [], parked: [], done: [], backlog: [],
    },
    cannotTell: [],
  },
})

test('an open question is a Question under Needs you, with its text and a link to answer it', () => {
  const m = buildModel({ board: asking(), serverFor: up, now: NOW })
  const row = m.groups.needsYou[0]
  assert.strictEqual(row.type, 'question')
  assert.deepStrictEqual(row.questions, [{ id: 'q1', text: 'Which <group>?', options: [], free: false }], 'an older engine sends text alone')
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /A question waits for you/)
  assert.match(html, /<strong>Which &lt;group&gt;\?<\/strong>/)
  assert.match(html, /href="http:\/\/127\.0\.0\.1:7760\/tok\/feat-ask\?tab=questions"/)
  assert.doesNotMatch(html, /<group>/, 'the question is escaped')
})

test('stays silent: a row with no questions draws no question section', () => {
  const m = buildModel({ board: BOARD, serverFor: up, now: NOW })
  assert.deepStrictEqual(m.groups.needsYou[0].questions, [])
  assert.doesNotMatch(renderHubPage(m, { now: NOW }), /question waits for you|questions could not be read/)
})

test('an unreadable question store is named on the row and not counted', () => {
  const m = buildModel({ board: asking({ verb: 'verdict', type: 'review', sentence: 'Phase 2 of 3 is built and waits for your verdict.', questions: [], questionsUnreadable: true }), serverFor: up, now: NOW })
  const row = m.groups.needsYou[0]
  assert.strictEqual(row.questionsUnreadable, true)
  assert.deepStrictEqual(row.questions, [])
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /Its questions could not be read/)
  assert.doesNotMatch(html, /question waits for you/)
})

// --- verdicts on the hub (feat-hub-verdicts, phase 1) -------------------------------

const withReview = (review) => {
  const b = JSON.parse(JSON.stringify(BOARD))
  b.data.groups.needsYou[0].review = review
  return b
}

test('a Review row whose page has nothing open offers its verdicts as plain forms to the hub', () => {
  const m = buildModel({ board: withReview({ verdicts: ['commit', 'commit-continue'], phase: 1 }), serverFor: up, now: NOW })
  assert.deepStrictEqual(m.groups.needsYou[0].verdicts, ['commit', 'commit-continue'])
  m.groups.needsYou[0].pressId = 'hub-feedface'
  const html = renderHubPage(m, { now: NOW })
  const forms = html.match(/<form method="post" action="\.\/_forward\/alpha\/feat-review"[^]*?<\/form>/g) || []
  assert.strictEqual(forms.length, 2)
  assert.match(forms[0], /name="verdict" value="commit"/)
  assert.match(forms[1], /name="verdict" value="commit-continue"[^]*>Commit &amp; Continue</)
  assert.ok(forms.every((f) => f.includes('name="passId" value="hub-feedface"')), 'one press id per render')
})

test('stays silent: no verdict where the engine offered none, the server is down, or the row is not Needs you', () => {
  assert.deepStrictEqual(buildModel({ board: BOARD, serverFor: up, now: NOW }).groups.needsYou[0].verdicts, [], 'an older engine sends no review')
  assert.deepStrictEqual(buildModel({ board: withReview(null), serverFor: up, now: NOW }).groups.needsYou[0].verdicts, [])
  const down = buildModel({ board: withReview({ verdicts: ['commit'], phase: 1 }), serverFor: () => null, now: NOW })
  assert.deepStrictEqual(down.groups.needsYou[0].verdicts, [], 'a press with nowhere to go is never offered')
  assert.doesNotMatch(renderHubPage(down, { now: NOW }), /_forward/)
  const odd = buildModel({ board: withReview({ verdicts: ['complete', 'changes'], phase: 1 }), serverFor: up, now: NOW })
  assert.deepStrictEqual(odd.groups.needsYou[0].verdicts, [], 'only the two committing verdicts the hub sends')
})

test('what became of a press is on its row, in the project\'s words, and sent only when the project said so', () => {
  const m = () => buildModel({ board: withReview({ verdicts: ['commit'], phase: 1 }), serverFor: up, now: NOW })
  const shown = (sent) => {
    const model = m()
    model.groups.needsYou[0].sent = { verdict: 'commit', ...sent }
    return renderHubPage(model, { now: NOW })
  }
  const ok = shown({ ok: true, code: '418207' })
  assert.match(ok, /Sent Commit to alpha's review server/)
  assert.match(ok, /418207/)
  assert.doesNotMatch(ok, /_forward/, 'a press that was taken is not offered again')
  const named = m()
  named.groups.needsYou[0].sent = { verdict: 'commit', ok: true, code: '1' }
  named.groups.needsYou[0].agent = { name: 'SKS 3', session: 'abc', state: 'waiting', at: NOW.toISOString() }
  assert.match(renderHubPage(named, { now: NOW }), /Sent Commit to SKS 3/)
  const refused = shown({ ok: false, kind: 'refused', why: 'notes blob: <phase> is stale' })
  assert.match(refused, /Commit was refused/)
  assert.match(refused, /notes blob: &lt;phase&gt; is stale/)
  assert.match(refused, /_forward/, 'a refused press can be pressed again')
  const down = shown({ ok: false, kind: 'down', why: 'alpha\'s review server is not running, so nothing was sent', command: 'skitterspec spec-env review serve --host 0.0.0.0' })
  assert.match(down, /Commit was not sent/)
  assert.match(down, /skitterspec spec-env review serve --host 0\.0\.0\.0/)
  assert.doesNotMatch(down, /Sent Commit/)
  assert.match(shown({ ok: false, kind: 'unreachable', why: 'it could not be reached' }), /Cannot tell whether Commit was taken/)
})

// --- answers on the hub (feat-hub-verdicts, phase 2) ---------------------------------

const { nextFor } = require('../src/hub/page.js')

const OPTIONS = [{ value: 'keep', label: 'Keep them, marked as <unmatched>', hint: 'Recommended. 212 rows' }, { value: 'drop', label: 'Drop them' }]
const questioned = (q) => asking({ questions: [{ id: 'q1', text: 'Keep or drop?', ...q }] })
const itemOf = (html) => html.slice(html.indexOf('<section class="rd" id="item">'))

test('a question with options is answered on the hub: each option its own button, verbatim and in order', () => {
  const m = buildModel({ board: questioned({ options: OPTIONS, free: false }), serverFor: up, now: NOW })
  const html = itemOf(renderHubPage(m, { now: NOW }))
  assert.match(html, /<form method="post" action="\.\/_forward\/alpha\/feat-ask"/)
  assert.match(html, /<input type="hidden" name="id" value="q1">/)
  const buttons = html.match(/<button class="opt"[^]*?<\/button>/g) || []
  assert.strictEqual(buttons.length, 2)
  assert.match(buttons[0], /name="option" value="keep"[^]*Keep them, marked as &lt;unmatched&gt;[^]*Recommended\. 212 rows/)
  assert.match(buttons[1], /value="drop"[^]*Drop them/)
  assert.doesNotMatch(html, /aria-pressed="true"|\schecked\b/, 'nothing is chosen for the reader')
  assert.match(html, /<div class="stack g8 only-wide"><label[^>]*>Add a note<\/label><textarea/, 'a note on a wide screen')
  assert.doesNotMatch(html, /Answer on its page/, 'answered here, so no trip to the page')
})

test('an offered bypass is shown with the engine\'s label verbatim and Cancel, and nothing else', () => {
  const m = buildModel({ board: questioned({ text: 'Its epic waits on feat-y.', options: ['Start anyway (recorded)', 'Cancel'], free: false }), serverFor: up, now: NOW })
  // The board sends options as `{ value, label }`; a bare string is an older shape and dropped.
  assert.deepStrictEqual(m.groups.needsYou[0].questions[0].options, [])
  const m2 = buildModel({ board: questioned({ options: [{ value: 'bypass', label: 'Start anyway (recorded)' }, { value: 'cancel', label: 'Cancel' }], free: false }), serverFor: up, now: NOW })
  const html = itemOf(renderHubPage(m2, { now: NOW }))
  const labels = (html.match(/<button class="opt"[^]*?<strong>([^<]*)<\/strong>/g) || []).map((b) => b.replace(/^[^]*<strong>/, '').replace('</strong>', ''))
  assert.deepStrictEqual(labels, ['Start anyway (recorded)', 'Cancel'])
  assert.doesNotMatch(html, /class="opt on"|aria-pressed="true"|Recommended/)
})

test('a question answered in words takes typed text on a wide screen and links to its page on a phone', () => {
  const free = buildModel({ board: questioned({ options: [], free: true }), serverFor: up, now: NOW })
  const html = itemOf(renderHubPage(free, { now: NOW }))
  assert.match(html, /<div class="only-wide"><form method="post" action="\.\/_forward\/alpha\/feat-ask"[^]*<textarea class="ta" id="q1-text" name="text"[^]*>Send<\/button>/)
  assert.match(html, /<p class="only-narrow"><a class="b" href="http:\/\/127\.0\.0\.1:7760\/tok\/feat-ask\?tab=questions" target="_top">Answer on its page<\/a><\/p>/)
  const both = itemOf(renderHubPage(buildModel({ board: questioned({ options: OPTIONS, free: true }), serverFor: up, now: NOW }), { now: NOW }))
  assert.match(both, /Add a note, or answer in your own words/)
  assert.match(both, /class="only-narrow"><a[^>]*>Answer in your own words on its page/)
})

test('stays silent: no form with the server down, from an older engine, or once an answer was taken', () => {
  const down = itemOf(renderHubPage(buildModel({ board: questioned({ options: OPTIONS, free: true }), serverFor: () => null, now: NOW }), { now: NOW }))
  assert.doesNotMatch(down, /_forward/)
  const older = itemOf(renderHubPage(buildModel({ board: asking(), serverFor: up, now: NOW }), { now: NOW }))
  assert.doesNotMatch(older, /_forward/)
  assert.match(older, /Answer on its page/)
  const m = buildModel({ board: questioned({ options: OPTIONS, free: false }), serverFor: up, now: NOW })
  m.groups.needsYou[0].sent = { ok: true, code: '555111', answer: { id: 'q1', label: 'Drop them', typed: false } }
  const html = itemOf(renderHubPage(m, { now: NOW }))
  assert.match(html, /Sent “Drop them” to alpha's review server/)
  assert.doesNotMatch(html, /_forward/)
})

// Next for you: three Needs you rows in list order.
const three = () => {
  const b = JSON.parse(JSON.stringify(BOARD))
  b.data.groups.needsYou.push(r('alpha', '/a', 'feat-third', 'verdict', 'phase 1 of 2 · page waits', { type: 'review', sentence: 'Phase 1 of 2 is built and waits for your verdict.' }))
  return buildModel({ board: b, serverFor: up, now: NOW })
}

test('Next for you goes through Needs you in list order, past the current row and any answered here', () => {
  const m = three()
  const [a, b, c] = m.groups.needsYou
  assert.strictEqual(nextFor(a, m.groups.needsYou), b)
  assert.strictEqual(nextFor(c, m.groups.needsYou), a, 'it wraps')
  b.sent = { ok: true, verdict: 'commit' }
  assert.strictEqual(nextFor(a, m.groups.needsYou), c, 'an item already answered here is passed over')
  assert.strictEqual(nextFor(a, [a]), null)
})

test('after a press is taken the item offers the next one; in the flow, Skip for now and Stop', () => {
  const m = three()
  m.groups.needsYou[0].sent = { ok: true, verdict: 'commit', code: '1' }
  const after = renderHubPage(m, { row: 'alpha/feat-review', flow: true, now: NOW })
  assert.match(after, /Next for you, 2 of 3: feat-due/)
  assert.match(after, /<a class="b p" href="\.\/\?row=beta%2Ffeat-due&amp;flow=1" data-next>Go on<\/a>/)
  assert.match(after, /data-stop>Stop<\/a>/)
  assert.match(after, /sessionStorage/, 'the skip memory is the browser\'s')
  const flowing = renderHubPage(three(), { row: 'beta/feat-due', flow: true, now: NOW })
  assert.match(flowing, /Next for you, 3 of 3/)
  assert.match(flowing, /href="\.\/\?row=alpha%2Ffeat-third&amp;flow=1" data-next data-skip>Skip for now<\/a>/)
  const plain = renderHubPage(three(), { row: 'beta/feat-due', now: NOW })
  assert.doesNotMatch(plain, /data-flow|sessionStorage/, 'outside the flow there is no bar and no script')
})

// --- a tap that shows nothing (bug-hub-answer-taps) ---------------------------

test('a hub option looks like the button it is, and a tap marks it and holds the rest', () => {
  const { answerHtml } = require('../src/hub/page.js')
  const row = { project: 'alpha', spec: 'feat-x', url: 'http://h/x' }
  const html = answerHtml(row, { id: 'q1', text: 'Keep?', options: [{ value: 'keep', label: 'Keep them' }, { value: 'drop', label: 'Drop them' }], free: false })
  assert.doesNotMatch(html, /<span class="r">/, 'no radio circle on a button that sends')
  assert.match(html, /<form [^>]*data-one-tap/)
  const m = buildModel({ board: turnlessBoard(), serverFor: up, now: NOW })
  const page = renderHubPage(m, { row: 'alpha/feat-q', now: NOW })
  assert.match(page, /Sending…/, 'the script that marks a tap rides with the form')
  assert.doesNotMatch(renderHubPage(buildModel({ board: BOARD, serverFor: up, now: NOW }), { now: NOW }), /data-one-tap/, 'stays silent: no question, no script')
})

function turnlessBoard() {
  return { ok: true, data: { groups: { needsYou: [r('alpha', '/a', 'feat-q', 'answer', 'phase 1 of 2', { type: 'question', sentence: 'Asked: Keep?', questions: [{ id: 'q1', text: 'Keep?', options: [{ value: 'keep', label: 'Keep them' }], free: false }] })], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }
}

// --- the turn on the hub (feat-turn-page phase 3) -------------------------------
//
// WHAT WOULD FOOL A LOOSER VERSION: checking the words alone. The weight is
// on the stays-silent pair (a row with no turn reads exactly as before) and
// on the poll riding only while an answer is in flight. The poll is told
// apart by its `.nl` read: the live client (feat-hub-live-updates) uses
// DOMParser on every page.

const { turnCard, answersInFlight, cardHtml, itemHtml } = require('../src/hub/page.js')

const turnBoard = (rows) => ({ ok: true, data: { groups: { needsYou: [], running: [], parked: [], done: [], backlog: [], ...rows }, cannotTell: [] } })
const withTurn = (current, more, status = null) => ({ turn: 3, current, more, status })

test('a card names the current item\'s type and how many follow, for each type', () => {
  const cases = [
    ['question', 'Question'],
    ['steps', 'Steps'],
    ['message', 'Steps'],
    ['wait', 'Steps'],
    ['proof', 'Steps'],
    ['review', 'Review'],
  ]
  for (const [type, word] of cases) {
    const m = buildModel({ board: turnBoard({ needsYou: [r('alpha', '/a', 'feat-t', 'verdict', 'phase 5 of 6', { type: 'review', sentence: 'old words', turn: withTurn({ id: 'x', type, title: 'Ask the CTO' }, 2) })] }), serverFor: up, now: NOW })
    const html = cardHtml(m.groups.needsYou[0])
    assert.match(html, new RegExp(`<span class="ss"><b>${word}</b>Ask the CTO, then 2 more</span>`), type)
  }
  const one = buildModel({ board: turnBoard({ needsYou: [r('alpha', '/a', 'feat-t', 'verdict', 'x', { type: 'review', sentence: 's', turn: withTurn({ id: 'q1', type: 'question', title: 'Which group?' }, 0) })] }), now: NOW })
  assert.match(cardHtml(one.groups.needsYou[0]), /<b>Question<\/b>Which group\?<\/span>/, 'nothing follows: no count')
})

test('an answer in flight: Reading your answer under Running, Answer not picked up under Needs you', () => {
  const m = buildModel({
    board: turnBoard({
      running: [r('alpha', '/a', 'feat-read', 'reading', 'x', { sentence: 'Reading your answer.', turn: withTurn({ id: 'q1', type: 'question', title: 'Which?' }, 1, { state: 'replying', sentAt: '2026-12-07T10:40:00Z', since: '2026-12-07T10:40:01Z' }) })],
      needsYou: [r('alpha', '/a', 'feat-unread', 'unread', 'x', { type: 'look', sentence: 'Answer not picked up.', turn: withTurn({ id: 'q1', type: 'question', title: 'Which?' }, 1, { state: 'not-picked-up', sentAt: '2026-12-07T10:40:00Z', because: 'no-wait' }) })],
    }),
    serverFor: up,
    now: NOW,
  })
  // The card mirrors the thread's receipt (feat-hub-thread phase 7).
  assert.match(cardHtml(m.groups.running[0]), /<span class="ss"><span class="live" aria-hidden="true"><\/span>◌ Agent replying · \d+[smhd]<\/span>/)
  assert.match(cardHtml(m.groups.needsYou[0]), /<div class="cd amber[^"]*"><span class="ci">.*<span class="ss"><b>Look<\/b>Not picked up · \d+[smhd]<\/span>/)
  assert.strictEqual(answersInFlight(m), true)
})

test('stays silent: a row with no turn says what the engine said, and the hub does not poll', () => {
  const m = buildModel({ board: BOARD, serverFor: up, now: NOW })
  const row = m.groups.needsYou[0]
  assert.deepStrictEqual(turnCard(row), { type: 'review', sentence: row.sentence, live: false })
  assert.match(cardHtml(row), /<b>Review<\/b>Phase 1 of 3 is built and waits for your verdict\./)
  assert.strictEqual(answersInFlight(m), false)
  const html = renderHubPage(m, { now: NOW })
  assert.doesNotMatch(html, /data-inflight|querySelector\('\.nl'\)/)
  assert.doesNotMatch(itemHtml(row, m.groups.needsYou, NOW), /\?tab=turn/, 'no turn: the page opens as before')
})

test('the opened item and every way to it land on the current item; the poll rides only while one is in flight', () => {
  const quiet = buildModel({ board: turnBoard({ needsYou: [r('alpha', '/a', 'feat-t', 'verdict', 'x', { type: 'review', sentence: 's', turn: withTurn({ id: 'q1', type: 'question', title: 'Which group?' }, 2) }), r('alpha', '/a', 'feat-u', 'verdict', 'y', { type: 'review', sentence: 's' })] }), serverFor: up, now: NOW })
  const row = quiet.groups.needsYou[0]
  const item = itemHtml(row, quiet.groups.needsYou, NOW)
  assert.match(item, /<iframe class="pv" src="\.\/p\/alpha\/feat-t\?tab=turn"/)
  // Only the header and the thread (feat-hub-thread phase 7): what is asked
  // is the thread's, never said twice; the ways to start or pair are under ⋯.
  assert.match(item, /<div class="rh th">/)
  assert.match(item, /<span class="tag">alpha<\/span><h1 class="mono">feat-t<\/h1>/)
  assert.match(item, />About this spec<\/a>/)
  assert.match(item, /<details class="more"><summary class="b gh" aria-label="More">⋯<\/summary>/)
  assert.match(item, /skitterspec host pair/)
  assert.doesNotMatch(item, /Which group\?/, 'the question is the thread\'s to show')
  assert.doesNotMatch(item, /class="segs"|Next for you|Go on/, 'no progress strip, no Next banner')
  // The arrows lead to each row's item on Now, which opens its page the same way.
  assert.match(item, /href="\.\/\?row=alpha%2Ffeat-u"/)
  const page = renderHubPage(quiet, { now: NOW })
  assert.doesNotMatch(page, /querySelector\('\.nl'\)/, 'nothing in flight: no poll')

  const busy = buildModel({ board: turnBoard({ running: [r('alpha', '/a', 'feat-t', 'reading', 'x', { sentence: 'Reading your answer.', turn: withTurn({ id: 'q1', type: 'question', title: 'Which?' }, 0, { state: 'sent', sentAt: '2026-12-07T10:40:00Z' }) })] }), serverFor: up, now: NOW })
  const live = renderHubPage(busy, { now: NOW })
  assert.match(live, /<body class="hub c" data-inflight>/)
  assert.match(live, /querySelector\('\.nl'\)/)
  assert.doesNotMatch(renderHubPage(busy, { view: 'agents', now: NOW }), /querySelector\('\.nl'\)/, 'only Now polls')
})

test('a served spec with a posted turn: the item is its page, with no hub form beside it', () => {
  const q = { id: 'q4', text: 'Which group?', options: [{ value: 'a', label: 'A' }], free: true }
  const row = (extra) =>
    buildModel({ board: turnBoard({ needsYou: [r('alpha', '/a', 'feat-t', 'question', 'x', { type: 'question', sentence: 's', questions: [q], review: { verdicts: ['commit'] }, ...extra })] }), serverFor: up, now: NOW }).groups.needsYou[0]
  const withTurnRow = row({ turn: withTurn({ id: 'q4', type: 'question', title: 'Which group?' }, 1) })
  const item = itemHtml(withTurnRow, [withTurnRow], NOW)
  assert.match(item, /<iframe class="pv" src="\.\/p\/alpha\/feat-t\?tab=turn"/)
  assert.doesNotMatch(item, /<form/, 'one place to answer: the page')
  assert.doesNotMatch(item, /name="option"/)
  // Sent from the hub before the turn view existed: still not drawn twice.
  const sent = { ...withTurnRow, sent: { ok: true, answer: { id: 'q4', label: 'A' } } }
  assert.doesNotMatch(itemHtml(sent, [sent], NOW), /Next for you/)

  const plain = row({})
  assert.match(itemHtml(plain, [plain], NOW), /name="option" value="a"/, 'stays: no turn, the hub still asks it')
})
