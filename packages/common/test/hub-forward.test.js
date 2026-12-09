'use strict'

/**
 * A spec's pages through the hub (feat-hub-restyle, phase 5): the hub asks
 * the project's review server over loopback and serves the answer at its own
 * address, forwarding one write, the verdict a page sends. A real HTTP server
 * stands in for the project's review server; the hub is the real server.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const http = require('node:http')

const { createHubServer, startHubServer, routeFor } = require('../src/hub/server.js')
const { createForwarder, rewrite } = require('../src/hub/forward.js')

const HUB = 'c'.repeat(32)
const PROJ = 'abcdef123456'

function call(port, path, { method = 'GET', body = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...headers, ...(body !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: text }))
    })
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

/** A stand-in review server that records what it was asked. */
async function project(handler) {
  const seen = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, body })
      handler(req, res, body)
    })
  })
  const { port } = await startHubServer(server, { port: 0 })
  return { server, port, seen }
}

async function hub({ port, token = PROJ, repos = { alpha: '/a' }, timeoutMs }) {
  const forward = createForwarder({
    repoOf: async (name) => repos[name] || null,
    serverFor: (repo) => (repo === '/a' && port ? { port, token, loopbackOnly: true } : null),
    ...(timeoutMs ? { timeoutMs } : {}),
  })
  const server = createHubServer({ token: HUB, forward })
  const addr = await startHubServer(server, { port: 0 })
  return { server, port: addr.port }
}

const PAGE = (spec) => `<!doctype html><title>${spec}</title><a href="/${PROJ}/${spec}?branch=1">whole spec</a><a href="/${PROJ}">index</a><script>var t = "${PROJ}"</script>`

test('the route: reads below a project, and a POST only to a spec\'s own page', () => {
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x?branch=1`, { token: HUB }), { kind: 'proxy', project: 'alpha', path: ['feat-x'], query: 'branch=1' })
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/run`, { token: HUB }), { kind: 'proxy', project: 'alpha', path: ['feat-x', 'run'], query: '' })
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x`, { token: HUB, method: 'POST' }).kind, 'proxy')
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/run/mode`, { token: HUB, method: 'POST' }), { kind: 'method' }, 'one write, and only that one')
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x`, { token: HUB, method: 'DELETE' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/wrong/p/alpha/feat-x`, { token: HUB, method: 'POST' }), { kind: 'notfound' }, 'without the token a write confirms nothing')
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha`, { token: HUB }), { kind: 'notfound' })
})

test('a spec\'s page is forwarded behind the hub\'s token and nothing answers in front of it', async () => {
  const p = await project((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(PAGE('feat-x'))
  })
  const h = await hub({ port: p.port })
  try {
    const ok = await call(h.port, `/${HUB}/p/alpha/feat-x?branch=1`)
    assert.strictEqual(ok.status, 200)
    assert.match(ok.body, /<title>feat-x<\/title>/)
    assert.deepStrictEqual(p.seen.map((x) => x.url), [`/${PROJ}/feat-x?branch=1`], 'the project\'s token is added on the way out')
    const front = await call(h.port, `/wrong/p/alpha/feat-x`)
    assert.strictEqual(front.status, 404)
    assert.strictEqual(p.seen.length, 1, 'nothing reached the project from in front of the token')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('the project\'s token never reaches the browser: links come back at the hub\'s address', async () => {
  const p = await project((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(PAGE('feat-x'))
  })
  const h = await hub({ port: p.port })
  try {
    const page = await call(h.port, `/${HUB}/p/alpha/feat-x`)
    assert.ok(!page.body.includes(PROJ), 'no copy of the project token')
    assert.match(page.body, new RegExp(`href="/${HUB}/p/alpha/feat-x\\?branch=1"`))
    assert.match(page.body, new RegExp(`href="/${HUB}/p/alpha"`))
  } finally {
    h.server.close()
    p.server.close()
  }
  assert.strictEqual(rewrite('no token here', { token: PROJ, prefix: '/h/p/a/' }), 'no token here')
})

test('a verdict pressed inside the hub is forwarded untouched, and the project\'s answer comes back', async () => {
  const p = await project((req, res, body) => {
    if (req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      return res.end(JSON.stringify({ code: '123456', echoed: JSON.parse(body).verdict }))
    }
    res.writeHead(404)
    res.end()
  })
  const h = await hub({ port: p.port })
  try {
    const sent = JSON.stringify({ verdict: 'commit', note: 'looks <good>' })
    const out = await call(h.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: sent })
    assert.strictEqual(out.status, 200)
    assert.deepStrictEqual(JSON.parse(out.body), { code: '123456', echoed: 'commit' })
    assert.deepStrictEqual(p.seen, [{ method: 'POST', url: `/${PROJ}/feat-x`, body: sent }], 'the body is the browser\'s, byte for byte')
    const deep = await call(h.port, `/${HUB}/p/alpha/feat-x/run/mode`, { method: 'POST', body: '{}' })
    assert.strictEqual(deep.status, 405)
    const big = await call(h.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: 'x'.repeat(1_000_001) })
    assert.strictEqual(big.status, 413)
    assert.strictEqual(p.seen.length, 1, 'neither reached the project')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('the project\'s refusal is passed on, not hidden', async () => {
  const p = await project((req, res) => {
    res.writeHead(422, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('verdict must be one of …')
  })
  const h = await hub({ port: p.port })
  try {
    const out = await call(h.port, `/${HUB}/p/alpha/feat-x`, { method: 'POST', body: '{"verdict":"nonsense"}' })
    assert.strictEqual(out.status, 422)
    assert.strictEqual(out.body, 'verdict must be one of …')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('a project the board does not name is not found, and nothing is asked', async () => {
  const p = await project((req, res) => res.end('should not be asked'))
  const h = await hub({ port: p.port })
  try {
    assert.strictEqual((await call(h.port, `/${HUB}/p/nobody/feat-x`)).status, 404)
    assert.strictEqual(p.seen.length, 0)
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('a server that is not running, refuses or stalls is cannot tell, never an empty page', async () => {
  // Not running: no settings or no live pid.
  const none = await hub({ port: null })
  try {
    const out = await call(none.port, `/${HUB}/p/alpha/feat-x`)
    assert.strictEqual(out.status, 502)
    assert.match(out.body, /Its page is not being served/)
    assert.match(out.body, /skitterspec spec-env review serve --host 0\.0\.0\.0/)
    assert.match(out.body, new RegExp(`href="/${HUB}/_hub\\.css"`), 'drawn in the hub\'s own stylesheet')
  } finally {
    none.server.close()
  }
  // Refuses: a port nothing listens on.
  const gone = await project(() => {})
  const port = gone.port
  await new Promise((r) => gone.server.close(r))
  const refused = await hub({ port })
  try {
    const out = await call(refused.port, `/${HUB}/p/alpha/feat-x`)
    assert.strictEqual(out.status, 502)
    assert.match(out.body, /could not be reached/)
  } finally {
    refused.server.close()
  }
  // Stalls past the timeout.
  const slow = await project(() => {})
  const stalled = await hub({ port: slow.port, timeoutMs: 100 })
  try {
    const out = await call(stalled.port, `/${HUB}/p/alpha/feat-x`)
    assert.strictEqual(out.status, 502)
    assert.match(out.body, /gave no answer in 0s/)
  } finally {
    stalled.server.close()
    slow.server.closeAllConnections()
    slow.server.close()
  }
})

test('stays silent: a healthy page that is empty is passed on as it is', async () => {
  const p = await project((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('')
  })
  const h = await hub({ port: p.port })
  try {
    const out = await call(h.port, `/${HUB}/p/alpha/feat-x`)
    assert.strictEqual(out.status, 200)
    assert.strictEqual(out.body, '')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('a project name in the cannot-tell page is escaped', async () => {
  const h = await hub({ port: null, repos: { '<b>x</b>': '/a' } })
  try {
    const out = await call(h.port, `/${HUB}/p/${encodeURIComponent('<b>x</b>')}/feat-x`)
    assert.strictEqual(out.status, 502)
    assert.ok(!out.body.includes('<b>x</b>'))
    assert.match(out.body, /&lt;b&gt;x&lt;\/b&gt;/)
  } finally {
    h.server.close()
  }
})

// feat-spec-page-questions: a question answered on a spec's page inside the
// hub is the second write the hub passes on, and the page's redirect back to
// its Questions tab comes back on the hub's address, never the project's token.
test('the answer and step routes are forwarded, and nothing else two segments deep is', () => {
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/answer`, { token: HUB, method: 'POST' }), { kind: 'proxy', project: 'alpha', path: ['feat-x', 'answer'], query: '' })
  // phase 5: a manual step's result or press, sent from the page's Steps tab.
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/step`, { token: HUB, method: 'POST' }), { kind: 'proxy', project: 'alpha', path: ['feat-x', 'step'], query: '' })
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/other`, { token: HUB, method: 'POST' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/answer/x`, { token: HUB, method: 'POST' }), { kind: 'method' })
})

test('a form answer through the hub is forwarded, and its redirect points back into the hub', async () => {
  const p = await project((req, res) => {
    res.writeHead(303, { location: `/${PROJ}/feat-x?tab=questions`, 'content-type': 'text/plain; charset=utf-8' })
    res.end('')
  })
  const h = await hub({ port: p.port })
  try {
    const out = await new Promise((resolve, reject) => {
      const body = 'id=q1&option=left'
      const req = http.request({ host: '127.0.0.1', port: h.port, path: `/${HUB}/p/alpha/feat-x/answer`, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } }, (res) => {
        res.resume()
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }))
      })
      req.on('error', reject)
      req.write(body)
      req.end()
    })
    assert.strictEqual(out.status, 303)
    assert.strictEqual(out.location, `/${HUB}/p/alpha/feat-x?tab=questions`)
    assert.deepStrictEqual(p.seen.map((s) => [s.method, s.url, s.body]), [['POST', `/${PROJ}/feat-x/answer`, 'id=q1&option=left']])
  } finally {
    h.server.close()
    p.server.close()
  }
})
