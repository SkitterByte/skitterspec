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
const at = (rest) => `/${HUB}/${rest}`

test('every old place is sent to the home, or to the part of it it named', () => {
  const to = (rest) => routeFor(at(rest), { token: HUB })
  assert.deepStrictEqual(to('?view=parked'), { kind: 'redirect', to: './?only=parked' }, 'Parked is the Parked filter')
  assert.deepStrictEqual(to('?view=projects'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?view=agents'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?view=project'), { kind: 'redirect', to: './' }, 'the first design\'s matrix too')
  assert.deepStrictEqual(to('?view=nonsense'), { kind: 'redirect', to: './' })
  assert.deepStrictEqual(to('?project=lsc%20app'), { kind: 'redirect', to: './#p-lsc-app' }, 'a project\'s board is its section')
  assert.deepStrictEqual(to('?project=ereqs&product=tendering'), { kind: 'redirect', to: './#p-ereqs' })
  assert.deepStrictEqual(to('_day'), { kind: 'redirect', to: './?only=today' }, 'Today is the Today filter')
})

test('a redirect keeps what the page still reads: the item, the flow, a pairing', () => {
  const to = (rest) => routeFor(at(rest), { token: HUB }).to
  assert.strictEqual(to('?view=projects&paired=1'), './?paired=1', 'a device paired before this landed on Projects')
  assert.strictEqual(to('?view=parked&row=beta%2Ffeat-due'), './?only=parked&row=beta%2Ffeat-due')
  assert.strictEqual(to('?view=agents&flow=1&started=1'), './?flow=1&started=1')
})

test('stays silent: the home\'s own addresses are not redirected', () => {
  for (const rest of ['', '?row=alpha%2Ffeat-x', '?row=alpha%2Ffeat-x&flow=1', '?only=today', '?only=parked', '?paired=1', '?x=1']) {
    assert.strictEqual(routeFor(at(rest), { token: HUB }).kind, 'index', rest || 'the bare home')
  }
  assert.deepStrictEqual(routeFor(at('?only=nonsense'), { token: HUB }), { kind: 'index', view: 'home' }, 'an unknown filter is the plain home')
  assert.strictEqual(routeFor(`/${'e'.repeat(32)}/?view=parked`, { token: HUB }).kind, 'notfound', 'behind the token, as before')
  assert.strictEqual(routeFor(at('_day/x'), { token: HUB }).kind, 'notfound')
  assert.strictEqual(routeFor(at('?view=parked'), { token: HUB, method: 'POST' }).kind, 'method', 'a write is never redirected')
})

test('served, an old address answers 301 with where it went, and nothing is drawn for it', async () => {
  let drawn = 0
  const server = createHubServer({ token: HUB, render: () => ((drawn += 1), '<!doctype html><p>home</p>') })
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
