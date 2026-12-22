'use strict'

// feat-hub-control-surface phase 5, decision 2: a new idea typed on the hub
// reaches the project's idea list through its host. The hub forwards the
// text to the host's `idea` verb, the host runs `skitterspec idea add` in the
// project, and the hub writes no project file itself. `idea add` is never run
// for real here: it commits onto a base branch, so every engine is a fake.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const verbs = require('../src/host/verbs.js')
const { createHost } = require('../src/host/server.js')
const { createDriver } = require('../src/host/drive.js')
const { routeFor, createHubServer } = require('../src/hub/server.js')

const HUB = '0123456789abcdef0123456789abcdef' // an old hub token path segment
const LAN = '192.168.0.50'
const tmp = (p = 'hub-idea-') => fs.mkdtempSync(path.join(os.tmpdir(), p))
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

// ---- the route -----------------------------------------------------------------

test('route: _idea/<project> is a POST only, at the bare address', () => {
  assert.deepStrictEqual(routeFor('/_idea/alpha', { method: 'POST' }), { kind: 'idea', project: 'alpha' })
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE']) assert.deepStrictEqual(routeFor('/_idea/alpha', { method }), { kind: 'method' }, `${method} is not a write the hub takes`)
  assert.strictEqual(routeFor(`/${HUB}/_idea/alpha`, { method: 'POST' }).kind, 'notfound', 'an old token path')
  assert.strictEqual(routeFor('/_idea/alpha/more', { method: 'POST' }).kind, 'method', 'one project, nothing under it')
})

// ---- the verb ------------------------------------------------------------------

test('verb: idea is a fixed host verb that starts no session and takes one line of text', () => {
  assert.deepStrictEqual(verbs.VERBS.idea.args('Bulk refund'), ['idea', 'add', 'Bulk refund', '--json'])
  assert.strictEqual(verbs.VERBS.idea.session, false)
  assert.strictEqual(verbs.parseRun('Bulk refund', 'idea').ok, false, 'never a /run')
  assert.deepStrictEqual(verbs.parseIdea('  Bulk\nrefund  from\tthe list '), { ok: true, text: 'Bulk refund from the list' })
  for (const bad of ['', '   ', null, 42, '--dir /elsewhere', 'x'.repeat(verbs.IDEA_MAX + 1), 'bell\u0007']) assert.strictEqual(verbs.parseIdea(bad).ok, false, JSON.stringify(bad))
  assert.strictEqual(verbs.ideaHandle({ ok: true, id: 'k1' }), 'idea:k1')
  assert.strictEqual(verbs.ideaHandle({ ok: true, identifier: '#42' }), '#42')
  assert.strictEqual(verbs.ideaHandle({ ok: true, id: 'x y' }), null, 'a handle `spec` would refuse is no handle')
})

// ---- the host runs idea add ----------------------------------------------------

async function daemon(answer) {
  const stateDir = tmp('host-idea-')
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c0ntrol', engine: '/e.js' }))
  const ran = []
  const started = []
  const host = createHost(stateDir, {
    exec: async (args) => (ran.push(args), typeof answer === 'function' ? answer(args) : answer),
    runSessionImpl: (o) => (started.push(o), new Promise(() => {})),
  })
  const server = http.createServer(host.handler)
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const cfg = { port: server.address().port, control: 'c0ntrol' }
  const req = (body, secret = 'c0ntrol') => fetch(`http://127.0.0.1:${cfg.port}/idea`, { method: 'POST', headers: { 'x-skitterspec-host': secret, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { cfg, ran, started, req, close: () => (server.close(), fs.rmSync(stateDir, { recursive: true, force: true })) }
}

test('host: runs skitterspec idea add in the project, no session, and answers with the id spec takes', async () => {
  const d = await daemon({ stdout: JSON.stringify({ ok: true, store: 'file', action: 'add', id: 'k1', title: 'Bulk refund' }) })
  try {
    const r = await d.req({ text: 'Bulk refund' })
    assert.strictEqual(r.status, 201)
    const body = await r.json()
    assert.strictEqual(body.id, 'idea:k1')
    assert.strictEqual(body.title, 'Bulk refund')
    assert.deepStrictEqual(d.ran, [['idea', 'add', 'Bulk refund', '--json']], 'the text is one argv element')
    assert.strictEqual(d.started.length, 0, 'no session')
  } finally {
    d.close()
  }
})

test('host: a refusal comes back in the store\'s own words; text it refuses runs nothing', async () => {
  const d = await daemon({ stdout: JSON.stringify({ ok: false, refused: 'nothing landed — the base branch moved underneath', text: 'Bulk refund' }) })
  try {
    const r = await d.req({ text: 'Bulk refund' })
    assert.strictEqual(r.status, 409)
    assert.deepStrictEqual(await r.json(), { error: 'nothing landed — the base branch moved underneath' })
    for (const body of [{ text: '' }, { text: '--dir /other' }, { text: 'x', prompt: 'and push' }, {}]) assert.strictEqual((await d.req(body)).status, 400, JSON.stringify(body))
    assert.strictEqual((await d.req({ text: 'x' }, 'wrong')).status, 403, 'the control secret, as every host route')
    assert.strictEqual(d.ran.length, 1, 'only the one accepted text ran')
  } finally {
    d.close()
  }
})

test('host: an answer it cannot read is a failure with the engine\'s first line, never a capture', async () => {
  const d = await daemon({ stdout: 'not json', stderr: 'error: spawn ENOENT\nat …' })
  try {
    const r = await d.req({ text: 'Bulk refund' })
    assert.strictEqual(r.status, 502)
    assert.match((await r.json()).error, /spawn ENOENT$/)
  } finally {
    d.close()
  }
})

// ---- the hub forwards ----------------------------------------------------------

async function hub({ idea = async () => ({ ok: true, status: 201, id: 'idea:k1', title: 't' }), drive = null, from = '127.0.0.1', pairsDir = tmp(), render } = {}) {
  const calls = { idea: [], drive: [] }
  const server = createHubServer({
    pairsDir,
    addressOf: () => from,
    idea: async (a) => (calls.idea.push(a), idea(a)),
    ...(drive ? { drive: async (a) => (calls.drive.push(a), drive(a)) } : {}),
    ...(render ? { render } : {}),
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${server.address().port}`
  const post = (url, body, headers = {}) => fetch(`${base}${url}`, { method: 'POST', redirect: 'manual', headers: { ...FORM, ...headers }, body })
  return { post, calls, pairsDir, close: () => (server.close(), fs.rmSync(pairsDir, { recursive: true, force: true })) }
}

test('hub: the text is forwarded to the project\'s host and the panel says it was saved', async () => {
  const h = await hub()
  try {
    const r = await h.post('/_idea/alpha?panel=idea&to=alpha', 'text=Bulk+refund&and=')
    assert.strictEqual(r.status, 303)
    assert.strictEqual(r.headers.get('location'), '/waiting?panel=idea&to=alpha&saved=idea%3Ak1')
    assert.deepStrictEqual(h.calls.idea, [{ project: 'alpha', text: 'Bulk refund' }])
  } finally {
    h.close()
  }
})

test('hub: Save and turn into a spec sends idea, then the spec verb on the new id', async () => {
  const h = await hub({ drive: async () => ({ ok: true, status: 200, target: 'feat-bulk-refund' }) })
  try {
    const r = await h.post('/_idea/alpha?panel=idea', 'text=Bulk+refund&and=spec')
    assert.strictEqual(r.status, 303)
    assert.strictEqual(r.headers.get('location'), '/?row=alpha%2Ffeat-bulk-refund&started=1')
    assert.deepStrictEqual(h.calls.drive, [{ project: 'alpha', target: 'idea:k1', verb: 'spec', stop: false }])
  } finally {
    h.close()
  }
})

test('hub: a refusal comes back in the host\'s words, in the panel with the text kept, or as plain text', async () => {
  const pages = []
  const render = async (o) => (pages.push(o), `<p>${o.panel.refusal}</p>`)
  const h = await hub({ idea: async () => ({ ok: false, status: 409, why: 'nothing landed — the base branch moved underneath' }), render })
  try {
    const r = await h.post('/_idea/alpha?panel=idea&to=alpha', 'text=Bulk+refund')
    assert.strictEqual(r.status, 409)
    assert.match(await r.text(), /nothing landed — the base branch moved underneath/)
    assert.deepStrictEqual(pages[0].panel, { kind: 'idea', to: 'alpha', refusal: 'nothing landed — the base branch moved underneath', text: 'Bulk refund' })
    const plain = await h.post('/_idea/alpha', 'text=Bulk+refund')
    assert.strictEqual(plain.status, 409)
    assert.strictEqual(await plain.text(), 'nothing landed — the base branch moved underneath\n')
  } finally {
    h.close()
  }
})

test('hub: a spec step the host refuses after the idea landed says the idea was kept', async () => {
  const pages = []
  const render = async (o) => (pages.push(o), 'page')
  const h = await hub({ drive: async () => ({ ok: false, status: 404, why: 'no idea idea:k1 is waiting in this project' }), render })
  try {
    const r = await h.post('/_idea/alpha?panel=idea', 'text=Bulk+refund&and=spec')
    assert.strictEqual(r.status, 404)
    assert.strictEqual(pages[0].panel.saved, 'idea:k1')
    assert.strictEqual(pages[0].panel.refusal, 'no idea idea:k1 is waiting in this project')
  } finally {
    h.close()
  }
})

test('hub: empty text is refused, in the driver before any host is asked', async () => {
  let started = 0
  const sent = []
  const drive = createDriver({ repoOf: async () => '/r', runningHostImpl: () => null, startHost: async () => ((started += 1), false), callImpl: async (...a) => (sent.push(a), { status: 201, json: { ok: true } }) })
  for (const text of ['', '   ', '\n']) assert.strictEqual((await drive.idea({ project: 'alpha', text })).status, 400, JSON.stringify(text))
  assert.strictEqual(started, 0)
  assert.strictEqual(sent.length, 0)
  const h = await hub({ idea: drive.idea })
  try {
    const r = await h.post('/_idea/alpha', 'text=')
    assert.strictEqual(r.status, 400)
    assert.match(await r.text(), /nothing to capture/)
  } finally {
    h.close()
  }
})

test('hub: only the text and the one choice are taken; free fields, cross-site posts and a read-only hub are refused', async () => {
  const h = await hub()
  try {
    assert.strictEqual((await h.post('/_idea/alpha', 'text=x&verb=start')).status, 400)
    assert.strictEqual((await h.post('/_idea/alpha', 'text=x&and=start')).status, 400)
    assert.strictEqual((await h.post('/_idea/alpha', 'text=x', { origin: 'http://evil.example', host: 'hub.local' })).status, 403)
    assert.strictEqual(h.calls.idea.length, 0)
  } finally {
    h.close()
  }
  const bare = createHubServer({ pairsDir: tmp() })
  await new Promise((r) => bare.listen(0, '127.0.0.1', r))
  try {
    const r = await fetch(`http://127.0.0.1:${bare.address().port}/_idea/alpha`, { method: 'POST', headers: FORM, body: 'text=x' })
    assert.strictEqual(r.status, 405, 'a hub built with no host to ask stays read-only')
  } finally {
    bare.close()
  }
})

test('access: the same rule as every write — a LAN device that is not in is refused, and nothing is sent', async () => {
  const h = await hub({ from: LAN })
  try {
    const r = await h.post('/_idea/alpha', 'text=Bulk+refund')
    assert.strictEqual(r.status, 403)
    assert.match(await r.text(), /log in first/)
    assert.strictEqual(h.calls.idea.length, 0)
  } finally {
    h.close()
  }
})

// ---- end to end: the hub writes nothing ------------------------------------------

/** Every file under `dir` with its bytes: what a write would change. */
function snapshot(dir) {
  const out = {}
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8')
    }
  }
  walk(dir)
  return out
}

test('end to end: hub to driver to host, the host runs idea add, and neither the hub nor its state is written', async () => {
  const repo = tmp('hub-idea-repo-')
  fs.mkdirSync(path.join(repo, 'specs'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'specs', 'ideas.md'), '# Ideas\n')
  const d = await daemon({ stdout: JSON.stringify({ ok: true, store: 'file', action: 'add', id: 'k7', title: 'Nightly export' }) })
  const pairsDir = tmp()
  const before = { repo: snapshot(repo), hub: snapshot(pairsDir) }
  const drive = createDriver({ repoOf: async (p) => (p === 'alpha' ? repo : null), runningHostImpl: () => d.cfg, startHost: async () => false })
  const h = await hub({ idea: drive.idea, pairsDir })
  try {
    const r = await h.post('/_idea/alpha', 'text=Nightly+export')
    assert.strictEqual(r.status, 303)
    assert.match(r.headers.get('location'), /saved=idea%3Ak7$/)
    assert.deepStrictEqual(d.ran, [['idea', 'add', 'Nightly export', '--json']], 'the host ran it')
    assert.deepStrictEqual(snapshot(repo), before.repo, 'the hub wrote no project file')
    assert.deepStrictEqual(snapshot(pairsDir), before.hub, 'nor anything of its own')
    assert.strictEqual((await h.post('/_idea/nope', 'text=x')).status, 404, 'a project the board does not name is not one it forwards to')
  } finally {
    h.close()
    d.close()
    fs.rmSync(repo, { recursive: true, force: true })
  }
})
