'use strict'

/**
 * A Check answered from the hub (feat-hub-restyle, phase 6): a plain form
 * post to `/<token>/check/<project>/<spec>`, kept in the hub's own state.
 * The real server and the real renderer, with the board stubbed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { createHubServer, startHubServer, routeFor, hubRenderer } = require('../src/hub/server.js')
const { readChecks } = require('../src/hub/state.js')

const HUB = 'd'.repeat(32)

const BOARD = {
  ok: true,
  data: {
    groups: {
      needsYou: [
        { project: 'beta', repo: '/b', spec: 'feat-due', verb: 'due', type: 'check', text: 'due', sentence: 'Due.', start: null },
        { project: 'alpha', repo: '/a', spec: 'feat-review', verb: 'verdict', type: 'review', text: 'x', sentence: 'x', start: null },
      ],
      running: [],
      parked: [],
      done: [],
      backlog: [],
    },
    cannotTell: [],
  },
}

function post(port, url, form, headers = {}) {
  const body = new URLSearchParams(form).toString()
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body), ...headers } },
      (res) => {
        let text = ''
        res.on('data', (c) => (text += c))
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body: text }))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

function get(port, url) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, body: text }))
    }).on('error', reject)
  })
}

async function hub() {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-check-'))
  const render = hubRenderer({ run: async () => BOARD, stateDir })
  const server = createHubServer({ token: HUB, render })
  const { port } = await startHubServer(server, { port: 0 })
  return { server, port, stateDir }
}

test('the route: a POST only, behind the token', () => {
  assert.deepStrictEqual(routeFor(`/${HUB}/check/beta/feat-due`, { token: HUB, method: 'POST' }), { kind: 'check', project: 'beta', spec: 'feat-due' })
  assert.deepStrictEqual(routeFor(`/${HUB}/check/beta/feat-due`, { token: HUB }), { kind: 'method' }, 'a GET never writes')
  assert.deepStrictEqual(routeFor(`/wrong/check/beta/feat-due`, { token: HUB, method: 'POST' }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor(`/${HUB}/check/beta`, { token: HUB, method: 'POST' }), { kind: 'method' })
})

test('each answer is kept in the hub\'s state and sends the reader back to the item', async () => {
  const h = await hub()
  try {
    const yes = await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'yes' })
    assert.strictEqual(yes.status, 303)
    assert.strictEqual(yes.location, `/${HUB}/?row=beta%2Ffeat-due`)
    assert.strictEqual(readChecks(h.stateDir).checks['beta/feat-due'].answer, 'yes')
    const page = await get(h.port, `/${HUB}/?row=beta%2Ffeat-due`)
    assert.match(page.body, /Ready to carry on/, 'the page draws what was said')
    const undo = await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'undo' })
    assert.strictEqual(undo.status, 303)
    assert.deepStrictEqual(readChecks(h.stateDir).checks, {})
  } finally {
    h.server.close()
  }
})

test('a bad answer, an unknown spec or one that is not a Check is refused, and nothing is written', async () => {
  const h = await hub()
  try {
    assert.strictEqual((await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'later', until: 'soon' })).status, 400)
    assert.strictEqual((await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'maybe' })).status, 400)
    assert.strictEqual((await post(h.port, `/${HUB}/check/nobody/feat-x`, { answer: 'yes' })).status, 404)
    const review = await post(h.port, `/${HUB}/check/alpha/feat-review`, { answer: 'stop' })
    assert.strictEqual(review.status, 409)
    assert.match(review.body, /not waiting on a check/)
    assert.ok(!fs.existsSync(path.join(h.stateDir, 'checks.json')), 'no answer was kept')
  } finally {
    h.server.close()
  }
})

test('an answer from another site is refused; one from the hub\'s own page is taken', async () => {
  const h = await hub()
  try {
    const foreign = await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'yes' }, { origin: 'http://evil.example' })
    assert.strictEqual(foreign.status, 403)
    assert.ok(!fs.existsSync(path.join(h.stateDir, 'checks.json')))
    const own = await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'yes' }, { origin: `http://127.0.0.1:${h.port}` })
    assert.strictEqual(own.status, 303)
  } finally {
    h.server.close()
  }
})

test('a corrupt checks file is reported and kept, never written over', async () => {
  const h = await hub()
  try {
    fs.writeFileSync(path.join(h.stateDir, 'checks.json'), '{ hand edit')
    const out = await post(h.port, `/${HUB}/check/beta/feat-due`, { answer: 'yes' })
    assert.strictEqual(out.status, 409)
    assert.match(out.body, /cannot be read/)
    assert.strictEqual(fs.readFileSync(path.join(h.stateDir, 'checks.json'), 'utf-8'), '{ hand edit')
    const page = await get(h.port, `/${HUB}/`)
    assert.match(page.body, /Your Check answers cannot be read/)
  } finally {
    h.server.close()
  }
})
