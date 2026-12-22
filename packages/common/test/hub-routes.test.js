'use strict'

/**
 * The old places' addresses (feat-hub-agents-home). Now, Today, Parked,
 * Projects and Agents are gone, and the home is the one place: each old
 * address is sent there, or to the part of it the address named, so a saved
 * link or a bookmarked phone shortcut still opens something sensible.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const { routeFor, createHubServer, startHubServer } = require('../src/hub/server.js')

const HUB = 'd'.repeat(32) // a made-up hub path segment
const at = (rest) => `/${rest}`

test('every old place is sent to the home, or to the part of it it named', () => {
  const to = (rest) => routeFor(at(rest), {})
  assert.deepStrictEqual(to('?view=parked'), { kind: 'redirect', to: './?only=parked' }, 'Parked is the Parked filter')
  assert.deepStrictEqual(to('?view=projects'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?view=agents'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?view=project'), { kind: 'redirect', to: './' }, 'the first design\'s matrix too')
  assert.deepStrictEqual(to('?view=nonsense'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?project=lsc%20app'), { kind: 'redirect', to: './#p-lsc-app' }, 'a project\'s board is its section')
  assert.deepStrictEqual(to('?project=ereqs&product=tendering'), { kind: 'redirect', to: './#p-ereqs' })
  assert.deepStrictEqual(to('_day'), { kind: 'redirect', to: './?only=today' }, 'Today is the Today filter')
})

test('a redirect keeps what the page still reads: the item and the flow', () => {
  const to = (rest) => routeFor(at(rest), {}).to
  assert.strictEqual(to('?view=projects&paired=1'), './', 'pairing is gone (feat-hub-easy-access), so its flag is not kept')
  assert.strictEqual(to('?view=parked&row=beta%2Ffeat-due'), './?only=parked&row=beta%2Ffeat-due')
  assert.strictEqual(to('?view=agents&flow=1&started=1'), './?flow=1&started=1')
})

test('stays silent: the home\'s own addresses are not redirected', () => {
  for (const rest of ['', '?row=alpha%2Ffeat-x', '?row=alpha%2Ffeat-x&flow=1', '?only=today', '?only=parked', '?paired=1', '?x=1']) {
    assert.strictEqual(routeFor(at(rest), {}).kind, 'index', rest || 'the bare home')
  }
  assert.deepStrictEqual(routeFor(at('?only=nonsense'), {}), { kind: 'index', view: 'home' }, 'an unknown filter is the plain home')
  assert.strictEqual(routeFor(`/${'e'.repeat(32)}/?view=parked`, {}).kind, 'notfound', 'an old token path is not found')
  assert.strictEqual(routeFor(at('_day/x'), {}).kind, 'notfound')
  assert.strictEqual(routeFor(at('?view=parked'), { method: 'POST' }).kind, 'method', 'a write is never redirected')
})

test('served, an old address answers 301 with where it went, and nothing is drawn for it', async () => {
  let drawn = 0
  const server = createHubServer({ render: () => ((drawn += 1), '<!doctype html><p>home</p>') })
  const { port } = await startHubServer(server, { port: 0 })
  const get = (p) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: p }, (res) => { res.resume(); res.on('end', () => resolve(res)) }).on('error', reject))
  try {
    for (const [rest, location] of [['?view=agents', './'], ['_day', './?only=today'], ['?project=alpha', './#p-alpha']]) {
      const res = await get(at(rest))
      assert.strictEqual(res.statusCode, 301, rest)
      assert.strictEqual(res.headers.location, location, rest)
    }
    assert.strictEqual(drawn, 0, 'a redirect reads no board')
    assert.strictEqual((await get(at(''))).statusCode, 200)
  } finally {
    server.close()
  }
})

// The accusing half of the bare address (feat-hub-easy-access): an unknown
// first segment is not found, whatever the method. Its stays-silent pair:
// every route the hub has is still found at `/`, for the method it takes.
test('STAYS SILENT: every route the hub has is found at the bare address', () => {
  const found = [
    ['/', 'GET', 'index'],
    ['/_day', 'GET', 'redirect'],
    ['/_hub.css', 'GET', 'css'],
    ['/manifest.webmanifest', 'GET', 'manifest'],
    ['/_icon-192.png', 'GET', 'icon'],
    ['/_events', 'GET', 'events'],
    ['/_fragment/k', 'GET', 'fragment'],
    ['/_login', 'GET', 'login'],
    ['/_login', 'POST', 'login'],
    ['/_relay-pair', 'GET', 'relay-pair-page'],
    ['/_relay-pair', 'POST', 'relay-pair'],
    ['/_drive/alpha', 'POST', 'drive'],
    ['/_forward/alpha/feat-x', 'POST', 'verdict'],
    ['/check/alpha/feat-x', 'POST', 'check'],
    ['/p/alpha/feat-x', 'GET', 'proxy'],
    ['/p/alpha/feat-x', 'POST', 'proxy'],
    ['/agent/alpha/SKS%201', 'GET', 'agent'],
    ['/agent/alpha/SKS%201', 'POST', 'agent-send'],
    ['/agent/alpha/SKS%201/message', 'POST', 'agent-message'],
  ]
  for (const [url, method, kind] of found) assert.strictEqual(routeFor(url, { method }).kind, kind, `${method} ${url}`)
  assert.strictEqual(routeFor(`/${HUB}/`).kind, 'notfound', 'and an old token path is not')
})

test('a new idea (phase 5): _idea/<project> is one more write, a POST only, and nothing else changes', () => {
  assert.deepStrictEqual(routeFor('/_idea/alpha', { method: 'POST' }), { kind: 'idea', project: 'alpha' })
  assert.strictEqual(routeFor('/_idea/alpha').kind, 'method', 'a GET would be a link that writes')
  assert.strictEqual(routeFor('/_idea/alpha', { method: 'PUT' }).kind, 'method')
  assert.strictEqual(routeFor(`/${HUB}/_idea/alpha`, { method: 'POST' }).kind, 'notfound', 'an old token path')
  // A panel is a read: it opens on any view's GET and is never a write.
  for (const url of ['/?panel=start', '/waiting?panel=idea&to=alpha', '/spec/a/b?panel=start']) assert.strictEqual(routeFor(url).kind, 'index', url)
  assert.strictEqual(routeFor('/waiting?panel=idea', { method: 'POST' }).kind, 'method')
})

// --- the views (feat-hub-control-surface phase 1) -----------------------------------

test('the views have their own paths, each taking the project filter', () => {
  assert.deepStrictEqual(routeFor('/running'), { kind: 'index', view: 'running' })
  assert.deepStrictEqual(routeFor('/waiting?project=alpha'), { kind: 'index', view: 'waiting', project: 'alpha' })
  assert.deepStrictEqual(routeFor('/day'), { kind: 'index', view: 'day' })
  assert.deepStrictEqual(routeFor('/system'), { kind: 'index', view: 'system' })
  assert.deepStrictEqual(routeFor('/needs?project=lsc%20app'), { kind: 'index', view: 'home', project: 'lsc app' }, 'Needs you under a filter')
  assert.deepStrictEqual(routeFor('/spec/alpha/feat-x'), { kind: 'index', view: 'spec', row: 'alpha/feat-x' })
  assert.deepStrictEqual(routeFor('/spec/a%20b/feat-x'), { kind: 'index', view: 'spec', row: 'a b/feat-x' })
  assert.deepStrictEqual(routeFor('/_hub.js?v=abc'), { kind: 'js' })
})

test('each view\'s live sections are drawn as that view would draw them', () => {
  assert.deepStrictEqual(routeFor('/_fragment/running/main?project=alpha'), { kind: 'fragment', key: 'main', view: 'running', project: 'alpha' })
  assert.deepStrictEqual(routeFor('/_fragment/needs/sb'), { kind: 'fragment', key: 'sb', view: 'home' })
  assert.deepStrictEqual(routeFor('/_fragment/spec/alpha/feat-x/main'), { kind: 'fragment', key: 'main', view: 'spec', row: 'alpha/feat-x' })
  assert.deepStrictEqual(routeFor('/_fragment/main?project=beta'), { kind: 'fragment', key: 'main', view: 'home', project: 'beta' }, 'a filtered Needs you')
})

test('the old addresses keep their meaning: ?only=today is Day, ?only=parked Waiting, ?row= its item', () => {
  // Routed as the home, as they always were; the page draws the view.
  assert.deepStrictEqual(routeFor('/?only=today'), { kind: 'index', view: 'home', only: 'today' })
  assert.deepStrictEqual(routeFor('/?only=parked'), { kind: 'index', view: 'home', only: 'parked' })
  assert.strictEqual(routeFor('/?row=alpha%2Ffeat-x').kind, 'index')
  assert.deepStrictEqual(routeFor('/?project=alpha'), { kind: 'redirect', to: './#p-alpha' }, 'the bare ?project= still goes to its section')
  assert.strictEqual(routeFor('/agent/alpha/SKS%201').kind, 'agent')
  assert.strictEqual(routeFor('/p/alpha/feat-x?tab=steps').kind, 'proxy')
})

test('stays silent: a view takes no write, and a path under a view is not found', () => {
  for (const url of ['/running', '/waiting', '/day', '/system', '/needs', '/spec/a/b', '/_hub.js']) assert.strictEqual(routeFor(url, { method: 'POST' }).kind, 'method', `POST ${url}`)
  for (const url of ['/running/x', '/spec/a', '/spec/a/b/c', '/system/x', '/_hub.js/x']) assert.strictEqual(routeFor(url).kind, 'notfound', url)
})

test('served: each view and every old address is drawn with what it asked for', async () => {
  const asked = []
  const server = createHubServer({ render: (opts) => (asked.push(opts), '<!doctype html><p>view</p>') })
  const { port } = await startHubServer(server, { port: 0 })
  const get = (p) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: p }, (res) => { let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: t })) }).on('error', reject))
  const pick = (o) => ({ view: o.view, row: o.row, project: o.project, only: o.only })
  try {
    for (const [url, want] of [
      ['/running?project=alpha', { view: 'running', row: null, project: 'alpha', only: null }],
      ['/spec/alpha/feat-x', { view: 'spec', row: 'alpha/feat-x', project: null, only: null }],
      ['/?only=today', { view: 'home', row: null, project: null, only: 'today' }],
      ['/?only=parked', { view: 'home', row: null, project: null, only: 'parked' }],
      ['/?row=alpha%2Ffeat-x', { view: 'home', row: 'alpha/feat-x', project: null, only: null }],
      ['/needs?project=beta', { view: 'home', row: null, project: 'beta', only: null }],
    ]) {
      const res = await get(url)
      assert.strictEqual(res.status, 200, url)
      assert.deepStrictEqual(pick(asked.at(-1)), want, url)
    }
    const js = await get('/_hub.js?v=1')
    assert.strictEqual(js.status, 200)
    assert.match(js.headers['content-type'], /^text\/javascript/)
    assert.strictEqual(js.body, require('../src/hub/views/frame.js').KEYS_JS)
    for (const [url, location] of [['/?view=parked', './?only=parked'], ['/_day', './?only=today'], ['/?project=alpha', './#p-alpha']]) {
      const res = await get(url)
      assert.strictEqual(res.status, 301, url)
      assert.strictEqual(res.headers.location, location, url)
    }
  } finally {
    server.close()
  }
})
