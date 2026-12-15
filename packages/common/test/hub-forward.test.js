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
  // feat-hub-thread: the thread's one reply box.
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/reply`, { token: HUB, method: 'POST' }), { kind: 'proxy', project: 'alpha', path: ['feat-x', 'reply'], query: '' })
  // phase 5: a screenshot sent with a reply; reading one back is a GET, as any read is.
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/attach`, { token: HUB, method: 'POST' }), { kind: 'proxy', project: 'alpha', path: ['feat-x', 'attach'], query: '' })
  assert.deepStrictEqual(routeFor(`/${HUB}/p/alpha/feat-x/attach/img-0123456789abcdef.png`, { token: HUB, method: 'POST' }), { kind: 'method' }, 'nothing is written to a stored image')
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

/* --------------------------------------------------------------------------
 * Verdicts pressed on a hub row (feat-hub-verdicts, phase 1)
 * ------------------------------------------------------------------------ */

const fsx = require('node:fs')
const osx = require('node:os')
const pathx = require('node:path')
const { createVerdictSender } = require('../src/hub/forward.js')
const { createReviewServer } = require('../src/env/serve.js')
const { validateNotesBlob, readPending, writePending, addPending, claimPending } = require('../src/env/review.js')

// The board's row for a Review whose page has nothing open on it.
const ROW = { project: 'alpha', spec: 'feat-x', repo: '/a', review: { verdicts: ['commit', 'commit-continue'], phase: 2 } }

/** A hub with a verdict sender, over a stand-in project at `port`. */
async function verdictHub({ port, token = PROJ, row = ROW }) {
  const repoOf = async (name) => (name === 'alpha' ? '/a' : null)
  const serverFor = (repo) => (repo === '/a' && port ? { port, token, loopbackOnly: true } : null)
  const forward = createForwarder({ repoOf, serverFor })
  const verdict = createVerdictSender({ repoOf, serverFor, forward, rowOf: async (p, s) => (row && p === row.project && s === row.spec ? row : null) })
  const server = createHubServer({ token: HUB, forward, verdict })
  const addr = await startHubServer(server, { port: 0 })
  return { server, port: addr.port, verdict }
}

function press(port, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body), ...headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body: text }))
    })
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

test('the verdict route: a POST, and only a POST, to one spec', () => {
  assert.deepStrictEqual(routeFor(`/${HUB}/_forward/alpha/feat-x`, { token: HUB, method: 'POST' }), { kind: 'verdict', project: 'alpha', spec: 'feat-x' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_forward/alpha/feat-x`, { token: HUB, method: 'GET' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/${HUB}/_forward/alpha`, { token: HUB, method: 'POST' }), { kind: 'method' })
  assert.deepStrictEqual(routeFor(`/x/_forward/alpha/feat-x`, { token: HUB, method: 'POST' }), { kind: 'notfound' })
})

test('a verdict pressed on the hub is claimed by the waiting agent exactly as one pressed on the spec page', async () => {
  // The REAL review server, writing a real pending store, so the claim below
  // is the one `/spec-reviewed` and `review --claim-since` make.
  const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'hub-verdict-'))
  const out = pathx.join(dir, 'feat-x.html')
  const receive = (spec, blob) => {
    try {
      validateNotesBlob(blob, spec)
    } catch (e) {
      return { error: e.message }
    }
    const added = addPending(readPending(out, spec).pending, { blob, at: new Date().toISOString(), render: null, passId: blob.passId || null })
    if (!added.repeat) writePending(out, added.pending)
    return { code: added.code, ...(added.repeat ? { state: added.repeat } : {}) }
  }
  const proj = createReviewServer({ resolveEntries: () => [], render: () => ({ html: '<p>page</p>' }), receive, token: PROJ })
  const { port: pport } = await startHubServer(proj, { port: 0 })
  const h = await verdictHub({ port: pport })
  try {
    const res = await press(h.port, `/${HUB}/_forward/alpha/feat-x`, 'verdict=commit-continue&passId=hub-0123abcd')
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.location, `/${HUB}/?row=${encodeURIComponent('alpha/feat-x')}&flow=1`, 'back to its row, on to Next for you')
    const held = readPending(out, 'feat-x').pending.passes
    assert.strictEqual(held.length, 1)
    const claimed = claimPending(readPending(out, 'feat-x').pending, held[0].code)
    assert.ok(claimed.pass, 'the agent claims it by its code')
    const parsed = validateNotesBlob(claimed.pass.blob, 'feat-x')
    assert.deepStrictEqual([parsed.verdict, parsed.phase, parsed.passId, parsed.comments.length], ['commit-continue', 2, 'hub-0123abcd', 0])
    // A second press of the same form is the same press, not a second pass.
    await press(h.port, `/${HUB}/_forward/alpha/feat-x`, 'verdict=commit-continue&passId=hub-0123abcd')
    assert.strictEqual(readPending(out, 'feat-x').pending.passes.length, 1)
  } finally {
    h.server.close()
    proj.close()
    fsx.rmSync(dir, { recursive: true, force: true })
  }
})

test('with the project\'s review server down, the hub sends nothing and names the command', async () => {
  const h = await verdictHub({ port: null })
  try {
    const out = await h.verdict({ project: 'alpha', spec: 'feat-x', verdict: 'commit' })
    assert.strictEqual(out.ok, false)
    assert.strictEqual(out.kind, 'down')
    assert.strictEqual(out.command, 'skitterspec spec-env review serve --host 0.0.0.0')
    const res = await press(h.port, `/${HUB}/_forward/alpha/feat-x`, 'verdict=commit')
    assert.strictEqual(res.status, 303, 'back to the row, which says it was not sent')
  } finally {
    h.server.close()
  }
})

test('the project\'s refusal is relayed verbatim, never reported as sent', async () => {
  const p = await project((req, res) => {
    res.writeHead(422, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('notes blob: phase 2 is not the phase this page waits on')
  })
  const h = await verdictHub({ port: p.port })
  try {
    const out = await h.verdict({ project: 'alpha', spec: 'feat-x', verdict: 'commit' })
    assert.deepStrictEqual([out.ok, out.kind, out.why], [false, 'refused', 'notes blob: phase 2 is not the phase this page waits on'])
    const sent = JSON.parse(p.seen[0].body)
    assert.deepStrictEqual([p.seen[0].url, sent.verdict, sent.spec, sent.phase], [`/${PROJ}/feat-x`, 'commit', 'feat-x', 2], 'the pass a page would send, to the spec\'s own page')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('a server that cannot be reached is cannot tell, not refused', async () => {
  const p = await project(() => {})
  const port = p.port
  p.server.close()
  const h = await verdictHub({ port })
  try {
    const out = await h.verdict({ project: 'alpha', spec: 'feat-x', verdict: 'commit' })
    assert.deepStrictEqual([out.ok, out.kind], [false, 'unreachable'])
  } finally {
    h.server.close()
  }
})

test('a verdict the row does not offer, or a spec the board does not name, asks nothing', async () => {
  const p = await project((req, res) => res.end('{}'))
  const h = await verdictHub({ port: p.port, row: { ...ROW, review: { verdicts: ['commit'], phase: 3 } } })
  try {
    for (const verdict of ['commit-continue', 'changes', 'complete', null]) {
      const out = await h.verdict({ project: 'alpha', spec: 'feat-x', verdict })
      assert.deepStrictEqual([out.ok, out.kind, out.status], [false, 'refused', 409], String(verdict))
    }
    assert.strictEqual((await press(h.port, `/${HUB}/_forward/alpha/feat-nobody`, 'verdict=commit')).status, 404)
    assert.strictEqual(p.seen.length, 0, 'the project was never asked')
  } finally {
    h.server.close()
    p.server.close()
  }
})

test('a verdict from another site is refused, and nothing is asked', async () => {
  const p = await project((req, res) => res.end('{}'))
  const h = await verdictHub({ port: p.port })
  try {
    const res = await press(h.port, `/${HUB}/_forward/alpha/feat-x`, 'verdict=commit', { origin: 'http://evil.example' })
    assert.strictEqual(res.status, 403)
    assert.strictEqual(p.seen.length, 0)
  } finally {
    h.server.close()
    p.server.close()
  }
})

/* --------------------------------------------------------------------------
 * Answers given on a hub row (feat-hub-verdicts, phase 2)
 * ------------------------------------------------------------------------ */

const ask = require('../src/env/ask.js')
const { createAnswerSender } = require('../src/hub/forward.js')

const QROW = { project: 'alpha', spec: 'feat-x', repo: '/a', questions: [{ id: 'q1', text: 'Keep or drop?', options: [{ value: 'keep', label: 'Keep them' }, { value: 'drop', label: 'Drop them' }], free: true }] }

/** The REAL answer route, over a real question store in a temp dir. */
async function asking() {
  const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'hub-answer-'))
  const out = pathx.join(dir, 'feat-x.html')
  const q = ask.validateQuestion({ text: 'Keep or drop?', options: [{ value: 'keep', label: 'Keep them' }, { value: 'drop', label: 'Drop them' }], free: true }).question
  ask.writeQuestions(out, ask.addQuestion(ask.emptyQuestions('feat-x'), q, { at: new Date().toISOString() }).store)
  // What `receiveAnswer` in env/serve.js does, against this store.
  const answer = (spec, body) => {
    const read = ask.readQuestions(out, 'feat-x')
    const str = (v) => (typeof v === 'string' ? v : null)
    const res = ask.answerQuestion(read.store, { id: str(body.id) || '', option: str(body.option), text: str(body.text), at: new Date().toISOString(), via: 'page' })
    if (!res.ok) return { error: res.reason }
    ask.writeQuestions(out, res.store)
    return { code: res.code, id: res.question.id }
  }
  const proj = createReviewServer({ resolveEntries: () => [], render: () => ({ html: '<p>page</p>' }), answer, token: PROJ })
  const { port } = await startHubServer(proj, { port: 0 })
  return { dir, out, port, close: () => (proj.close(), fsx.rmSync(dir, { recursive: true, force: true })) }
}

async function answerHub({ port, row = QROW }) {
  const repoOf = async (name) => (name === 'alpha' ? '/a' : null)
  const serverFor = (repo) => (repo === '/a' && port ? { port, token: PROJ, loopbackOnly: true } : null)
  const forward = createForwarder({ repoOf, serverFor })
  const answerTo = createAnswerSender({ repoOf, serverFor, forward, rowOf: async (p, s) => (row && p === row.project && s === row.spec ? row : null) })
  const server = createHubServer({ token: HUB, forward, answerTo })
  const addr = await startHubServer(server, { port: 0 })
  return { server, port: addr.port, answerTo }
}

test('an option answered on the hub is recorded by the project exactly as one from its page', async () => {
  const p = await asking()
  const h = await answerHub({ port: p.port })
  try {
    const res = await press(h.port, `/${HUB}/_forward/alpha/feat-x`, 'id=q1&option=keep&text=')
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.location, `/${HUB}/?row=${encodeURIComponent('alpha/feat-x')}&flow=1`)
    const q = ask.readQuestions(p.out, 'feat-x').store.questions[0]
    assert.deepStrictEqual([q.answer.option, q.answer.text, q.answer.via, q.answer.claimedAt], ['keep', null, 'page', null], 'waiting for the agent to claim it')
    assert.match(q.answer.code, /^\d{6}$/)
  } finally {
    h.server.close()
    p.close()
  }
})

test('a question already answered elsewhere is refused by the project, in its words', async () => {
  const p = await asking()
  const h = await answerHub({ port: p.port })
  try {
    assert.strictEqual((await h.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'drop' })).ok, true)
    const second = await h.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })
    assert.deepStrictEqual([second.ok, second.kind, second.why], [false, 'refused', 'q1 is already answered'])
    assert.strictEqual(ask.readQuestions(p.out, 'feat-x').store.questions[0].answer.option, 'drop', 'the first answer wins')
  } finally {
    h.server.close()
    p.close()
  }
})

test('typed text is forwarded as typed, and an oversized answer is refused by the project', async () => {
  const p = await asking()
  const h = await answerHub({ port: p.port })
  try {
    const tooLong = 'x'.repeat(ask.MAX_ANSWER + 1)
    const refused = await h.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q1', text: tooLong })
    assert.deepStrictEqual([refused.ok, refused.kind, refused.why], [false, 'refused', `the answer is longer than ${ask.MAX_ANSWER} characters`])
    // Through the hub's own route: the form is let through, and the refusal is
    // the project's, not the hub's.
    const viaRoute = await press(h.port, `/${HUB}/_forward/alpha/feat-x`, new URLSearchParams({ id: 'q1', option: '', text: tooLong }).toString())
    assert.strictEqual(viaRoute.status, 303)
    assert.strictEqual(ask.readQuestions(p.out, 'feat-x').store.questions[0].answer, null, 'nothing recorded')
    // Past the hub's own bound, nothing is read further or sent.
    assert.strictEqual((await press(h.port, `/${HUB}/_forward/alpha/feat-x`, `id=q1&text=${'y'.repeat(70_000)}`)).status, 413)
    const typed = 'Keep them, but <flag> each one'
    const ok = await h.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q1', text: typed })
    assert.strictEqual(ok.ok, true)
    assert.strictEqual(ask.readQuestions(p.out, 'feat-x').store.questions[0].answer.text, typed)
  } finally {
    h.server.close()
    p.close()
  }
})

test('a question the board does not list as open, or a server that is down, asks nothing', async () => {
  const p = await project((req, res) => res.end('{}'))
  const h = await answerHub({ port: p.port })
  try {
    const stale = await h.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q9', option: 'keep' })
    assert.deepStrictEqual([stale.ok, stale.status], [false, 409])
    assert.strictEqual(p.seen.length, 0)
  } finally {
    h.server.close()
    p.server.close()
  }
  const down = await answerHub({ port: null })
  try {
    const out = await down.answerTo({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })
    assert.deepStrictEqual([out.ok, out.kind], [false, 'down'])
  } finally {
    down.server.close()
  }
})

/* --------------------------------------------------------------------------
 * A tap the hub showed nothing for (bug-hub-answer-taps)
 * ------------------------------------------------------------------------ */

// The hub's real renderer, its board a fixed row with an open question, its
// review server the real answer route above. `reviewServerFor` reads a
// project's `.spec-env`, so it is pointed at that route for this test only.
async function renderingHub(port) {
  const data = require('../src/hub/data.js')
  const real = data.reviewServerFor
  data.reviewServerFor = (repo) => (repo === '/a' ? { port, token: PROJ, loopbackOnly: true } : null)
  const row = { project: 'alpha', repo: '/a', spec: 'feat-x', verb: 'answer', type: 'question', text: 'phase 1 of 2', sentence: 'Asked: Keep or drop?', questions: QROW.questions }
  const board = { ok: true, data: { groups: { needsYou: [row], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }
  const { hubRenderer } = require('../src/hub/server.js')
  const render = hubRenderer({ run: async () => board })
  return { render, restore: () => (data.reviewServerFor = real) }
}

test('a second tap on the same option does not turn the first tap\'s success into a refusal', async () => {
  const p = await asking()
  const h = await renderingHub(p.port)
  try {
    assert.strictEqual((await h.render.answer({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })).ok, true)
    const again = await h.render.answer({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })
    assert.strictEqual(again.ok, false, 'the project still refuses the repeat')
    const html = await h.render({ row: 'alpha/feat-x' })
    assert.doesNotMatch(html, /was refused/, 'the recorded answer is not reported as a failure')
    assert.match(html, /Answered: “Keep them”/)
  } finally {
    h.restore()
    p.close()
  }
})

test('a later tap on a different option says the first answer stands', async () => {
  const p = await asking()
  const h = await renderingHub(p.port)
  try {
    assert.strictEqual((await h.render.answer({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })).ok, true)
    await h.render.answer({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'drop' })
    const html = await h.render({ row: 'alpha/feat-x' })
    assert.match(html, /Answered: “Keep them”/)
    assert.match(html, /“Drop them” was not taken: the first answer stands/)
    assert.strictEqual(ask.readQuestions(p.out, 'feat-x').store.questions[0].answer.option, 'keep')
  } finally {
    h.restore()
    p.close()
  }
})

test('stays silent: a refusal with no success before it is still shown as a refusal', async () => {
  const p = await asking()
  // Answered elsewhere first: this hub never saw a success, so it cannot say which stood.
  const read = ask.readQuestions(p.out, 'feat-x')
  ask.writeQuestions(p.out, ask.answerQuestion(read.store, { id: 'q1', option: 'drop', at: new Date().toISOString(), via: 'tab' }).store)
  const h = await renderingHub(p.port)
  try {
    await h.render.answer({ project: 'alpha', spec: 'feat-x', id: 'q1', option: 'keep' })
    const html = await h.render({ row: 'alpha/feat-x' })
    assert.match(html, /was refused/)
    assert.doesNotMatch(html, /Answered:/)
  } finally {
    h.restore()
    p.close()
  }
})
