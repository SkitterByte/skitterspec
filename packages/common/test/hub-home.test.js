'use strict'

/**
 * The hub's home (feat-hub-agents-home): Needs you across every project,
 * then a section per project with its agents, its specs by group and its
 * ideas, every project the board read listed whether or not it has a spec.
 * `hub-page.test.js` keeps the item, the cards and the reads; `hub-agents`
 * the agents; `hub-routes` where the old places' addresses go.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const { assembleBoard, boardJson } = require('../src/env/board.js')

const NOW = new Date(2026, 11, 7, 10, 42)

const r = (project, repo, spec, verb, text, extra = {}) => ({ project, repo, spec, verb, command: null, text, ...extra })

// Two projects, every group, as `status --board --all-projects --json` prints it.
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

// --- every project, from the board's own list ---------------------------------------

test('the board lists every project it read, rows or none, and names the ones it could not', () => {
  const board = assembleBoard({
    projects: [
      { name: 'busy', repo: '/busy', rows: [{ spec: 'feat-x', found: true, bucket: 'in-progress', next: { verb: 'building', state: 'building', command: null } }], done: [] },
      { name: 'quiet', repo: '/quiet', rows: [], done: [] },
      { name: 'gone', repo: '/gone', rows: null, reason: 'its checkout could not be read', done: [] },
      { name: 'home', repo: '/home', here: true, rows: [], done: [] },
    ],
  })
  assert.deepStrictEqual(board.projects, [{ name: 'home', repo: '/home' }, { name: 'busy', repo: '/busy' }, { name: 'quiet', repo: '/quiet' }], 'in board order, the empty one too')
  assert.deepStrictEqual(board.cannotTell, [{ project: 'gone', reason: 'its checkout could not be read' }], 'never listed as an empty project')
  assert.deepStrictEqual(boardJson(board).projects, board.projects, 'and the JSON carries it')
})

test('an unreachable project is named in its own words, with no section of guesses', () => {
  const board = JSON.parse(JSON.stringify(BOARD))
  board.data.projects = [{ name: 'alpha', repo: '/a' }, { name: 'beta', repo: '/b' }]
  board.data.cannotTell = [{ project: 'gamma', reason: 'its checkout could not be read' }]
  const html = renderHubPage(buildModel({ board, now: NOW }), { now: NOW })
  assert.match(html, /<h2>gamma could not be read<\/h2><p class="mu">Its checkout could not be read\. There is no telling what is in flight there\.<\/p>/)
  assert.doesNotMatch(html, /id="p-gamma"/)
  assert.match(html, /gamma did not answer\./)
})

test('stays silent: an older engine that sends no project list still draws the projects its rows name', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  assert.deepStrictEqual(m.projects.map((p) => [p.name, p.repo, p.rows.length]), [['alpha', '/a', 4], ['beta', '/b', 4]])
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

test('the home sits in the frame: the four views with the count, the strip, no sidebar, and only the page\'s own scripts', () => {
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  const { COPY_JS, BADGE_JS, FIT_JS } = require('../src/hub/page.js')
  assert.deepStrictEqual([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]), [COPY_JS, BADGE_JS, FIT_JS], 'Copy\'s, the tab badge, and the frame fitter the item always carries (bug-hub-fold-collapses)')
  assert.deepStrictEqual(html.match(/<script[^>]*>/gi), ['<script src="./_hub.js" defer>', '<script>', '<script>', '<script>', '<script data-events="./_events" data-fragment="./_fragment/">'], 'and the keyboard, served like the stylesheet')
  assert.match(html, /<body class="hub c">/)
  const top = /<header class="top" data-live="sb"[^>]*>(.*?)<\/header>/s.exec(html)[1]
  const nav = /<nav class="nav views" aria-label="Views">(.*?)<\/nav>/s.exec(top)[1]
  assert.deepStrictEqual([...nav.matchAll(/<a[^>]*>([^<]+)/g)].map((m) => m[1].trim()), ['Needs you', 'Running', 'Waiting', 'Day'], 'four views, never more')
  assert.match(nav, /<a class="on" aria-current="page" href="\.\/" data-key="1">Needs you <span class="n">2<\/span><\/a>/)
  assert.match(top, /aria-label="Status"/, 'the strip is on the page')
  assert.doesNotMatch(html, /<nav class="sb"/, 'the sidebar went with the frame')
  assert.doesNotMatch(html, /_day|\?view=/, 'no link to a place that is gone')
  assert.match(html, /<nav class="tabbar" aria-label="Views" data-live="tabs">/, 'the phone\'s tab bar, which the stylesheet shows under 760px')
  assert.match(html, /<title>\(2\) Hub<\/title>/, 'the count is in the title, so a browser tab shows it')
})

test('Needs you is one queue across projects; each project\'s groups are on the view that holds them', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  const html = renderHubPage(m, { now: NOW })
  const strip = /<section class="nl q" aria-label="Needs you">(.*?)<\/section><section class="rd"/s.exec(html)[1]
  assert.match(strip, /2 need you · longest wait first/)
  assert.ok(strip.indexOf('feat-review') >= 0 && strip.indexOf('feat-due') > strip.indexOf('feat-review'), 'the board\'s order where no age says otherwise')
  assert.match(strip, /<span class="kh t-needs">Give a verdict<\/span><br><span class="sp">feat-review<\/span><br><span class="sm13 mu">Phase 1 of 3 is built and waits for your verdict\.<\/span>/)
  assert.match(strip, /<a class="row" href="\.\/\?row=beta%2Ffeat-due">/, 'a row with no agent opens its spec')
  assert.doesNotMatch(html, /<section class="proj"/, 'no project sections on Needs you: the rail has each project')
  // Waiting (phase 5) is one set of columns across projects, each card naming its project.
  const waiting = /<div class="wgrid">(.*?)<\/div><p class="mu sm13 rl">/s.exec(renderHubPage(m, { view: 'waiting', now: NOW }))[1]
  const col = (label) => new RegExp(`<section class="col stack g8" aria-label="${label}">(.*?)</section>`, 's').exec(waiting)[1]
  assert.match(col('Parked'), /Parked · 2[^]*feat-parked[^]*feat-held/, 'every project\'s parked specs')
  assert.match(col('Not started'), /Not started · 2[^]*feat-backlog[^]*feat-backlog-2/, 'and not started')
  assert.doesNotMatch(waiting, /feat-due|feat-build/, 'only Waiting\'s rows')
  assert.match(waiting, /href="spec\/alpha\/feat-backlog"/, 'every spec opens its page')
})

test('the rail lists every project, one with something running first, then the rest in the board\'s order', () => {
  const board = JSON.parse(JSON.stringify(BOARD))
  board.data.projects = [{ name: 'quiet', repo: '/q' }, { name: 'alpha', repo: '/a' }, { name: 'beta', repo: '/b' }]
  board.data.groups.needsYou = board.data.groups.needsYou.filter((x) => x.project === 'beta')
  const html = renderHubPage(buildModel({ board, now: NOW }), { now: NOW })
  const rail = /<aside class="rail" aria-label="Running">(.*?)<\/aside>/s.exec(html)[1]
  const order = [...rail.matchAll(/<div class="stack g4" id="p-(\w+)">/g)].map((m) => m[1])
  assert.deepStrictEqual(order, ['beta', 'alpha', 'quiet'])
})

test('stays silent: a project with no agents and an empty backlog is one quiet line, not an empty board', () => {
  const board = EMPTY()
  board.data.projects = [{ name: 'quiet', repo: '/q' }]
  const m = buildModel({ board, now: NOW })
  assert.deepStrictEqual(m.projects, [{ name: 'quiet', repo: '/q', rows: [] }], 'listed, though nothing names it')
  const html = renderHubPage(m, { now: NOW })
  const section = html.split('id="p-quiet">')[1].split('</aside>')[0]
  assert.match(section, /<span class="kh sm13">quiet<\/span><span class="sm13 mu end">idle<\/span>/)
  assert.doesNotMatch(section, /Agents|Backlog|Running|could not|cannot tell/i)
  assert.doesNotMatch(html, /class="needs"|<span class="o">/, 'nothing counted')
})

test('Today and Parked are filters on every project\'s specs, each link keeping its place', () => {
  const m = buildModel({ board: BOARD, now: NOW })
  // All goes to Needs you at the project, which is its block in the rail.
  assert.match(renderHubPage(m, { now: NOW }), /<div class="stack g4" id="p-alpha">/)
  const parked = renderHubPage(m, { only: 'parked', now: NOW })
  // `?only=parked` draws Waiting (feat-hub-control-surface phase 5): its
  // Parked and Not started columns, across projects; finished today is its
  // Done today column, and the whole day is Day's.
  const col = (html, label) => new RegExp(`<section class="col stack g8" aria-label="${label}">(.*?)</section>`, 's').exec(html)[1]
  assert.match(col(parked, 'Parked'), /feat-parked/)
  assert.match(col(parked, 'Not started'), /feat-backlog/)
  assert.doesNotMatch(col(parked, 'Parked') + col(parked, 'Not started'), /bug-fixed/)
  assert.match(parked, /<h1 class="vt">Waiting<\/h1>/)
  assert.match(parked, /Needs you <span class="n">2<\/span>/, 'a filter never hides what needs you: the nav carries its count')
  // `?only=today` draws Day (phase 6): what the Today filter showed, running
  // now and done today, is its Today so far block, across projects.
  const today = /<section class="card" aria-label="Today so far"[^>]*>(.*?)<\/section>/s.exec(renderHubPage(m, { only: 'today', now: NOW }))[1]
  assert.match(today, /bug-fixed/)
  assert.match(today, /feat-build/)
  assert.match(col(parked, 'Parked'), /feat-held/)
  const odd = renderHubPage(m, { only: 'nonsense', now: NOW })
  assert.match(odd, /<main class="app nv"/, 'an unknown filter is Needs you, unfiltered')
})

test('a product is a badge on its spec, inside its project', () => {
  const m = buildModel({ board: PRODUCTS, now: NOW })
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<span class="sp">feat-bids<\/span>[^]*?<span class="chip">ereqs Tendering<\/span>/, 'in Needs you, the project and product')
  assert.match(html, /<span class="sp">feat-inbox<\/span>[^]*?<span class="chip">ereqs<\/span><\/a>/, 'the product named after its project adds nothing to the badge')
  // Running is across projects (feat-hub-control-surface phase 3), so its row names both.
  assert.match(renderHubPage(m, { view: 'running', now: NOW }), />feat-run<\/a><br><span class="chip">ereqs Tendering<\/span>/, 'on Running, the project and product')
  assert.match(renderHubPage(m, { view: 'waiting', now: NOW }), /href="spec\/solo\/feat-solo">feat-solo<\/a><span class="chip">solo<\/span><\/div>/, 'a project with no products badges its name only')
})


// --- the tab carries the count (phase 2) --------------------------------------------

test('the tab\'s title and icon carry the Needs you count, and the header carries what they should become', () => {
  const { faviconHref, faviconSvg } = require('../src/hub/icon.js')
  const html = renderHubPage(buildModel({ board: BOARD, now: NOW }), { now: NOW })
  assert.match(html, /<title>\(2\) Hub<\/title>/)
  const icon = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/.exec(html)[1]
  assert.strictEqual(icon, faviconHref(2).replace(/&/g, '&amp;'))
  assert.match(faviconSvg(2), /<circle[^>]*\/><text[^>]*>2<\/text>/, 'a badge with the count')
  assert.match(faviconSvg(14), />9\+<\/text>/, 'nine and over is 9+')
  const sb = /<header class="top" data-live="sb" data-title="([^"]*)" data-icon="([^"]*)">/.exec(html)
  assert.strictEqual(sb[1], '(2) Hub')
  assert.strictEqual(sb[2], icon, 'the swapped section names the same icon the page was drawn with')
})

test('stays silent: nothing needing you is a plain title and an icon with no badge', () => {
  const { faviconSvg } = require('../src/hub/icon.js')
  const html = renderHubPage(buildModel({ board: EMPTY(), now: NOW }), { now: NOW })
  assert.match(html, /<title>Hub<\/title>/)
  assert.match(html, /data-title="Hub"/)
  for (const n of [0, -1, null, 1.5, 'x']) assert.doesNotMatch(faviconSvg(n), /<circle|<text/, `${n}: no badge`)
})

test('a live swap of the sidebar moves the tab\'s title and icon, with no reload', () => {
  const vm = require('node:vm')
  const { BADGE_JS } = require('../src/hub/page.js')
  const listeners = {}
  const attrs = { 'data-title': 'Hub', 'data-icon': 'data:one' }
  const icon = { href: 'data:one', getAttribute: () => icon.href, setAttribute: (_k, v) => (icon.href = v) }
  const document = {
    title: 'Hub',
    addEventListener: (type, fn) => (listeners[type] = fn),
    querySelector: (sel) => (sel.startsWith('[data-live="sb"]') ? { getAttribute: (k) => attrs[k] } : sel === 'link[rel="icon"]' ? icon : null),
  }
  vm.runInNewContext(BADGE_JS, { document })
  assert.strictEqual(document.title, 'Hub')
  attrs['data-title'] = '(3) Hub'
  attrs['data-icon'] = 'data:three'
  listeners['live:swap']()
  assert.strictEqual(document.title, '(3) Hub', 'the needs event re-read the sidebar, and the tab follows it')
  assert.strictEqual(icon.href, 'data:three')
})

test('served, a fragment of the sidebar carries the count as it is now', async () => {
  const { createHubServer, startHubServer, hubRenderer } = require('../src/hub/server.js')
  const http = require('node:http')
  let board = EMPTY()
  const run = async (args) => (args[0] === 'status' ? board : { ok: true, data: { ideas: [] } })
  const HUB = 'f'.repeat(32) // a made-up hub path segment
  const server = createHubServer({ render: hubRenderer({ run, boardTtlMs: 0 }) })
  const { port } = await startHubServer(server, { port: 0 })
  const get = (p) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: p }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve(t)) }).on('error', reject))
  try {
    assert.match(await get(`/_fragment/sb`), /data-title="Hub"/)
    board = BOARD
    let part = ''
    for (let i = 0; i < 20 && !/data-title="\(2\) Hub"/.test(part); i += 1) {
      part = await get(`/_fragment/sb`)
      if (!/\(2\)/.test(part)) await new Promise((r) => setTimeout(r, 25))
    }
    assert.match(part, /data-title="\(2\) Hub"/, 'what the live client swaps in names the new count')
  } finally {
    server.close()
  }
})
