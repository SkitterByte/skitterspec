'use strict'

// Run controls in the reply box (feat-hub-run-controls phase 2): the chips a
// state offers, the receipts derived from it, the routing of each control,
// and the route a link grant cannot reach.
//
// WHAT WOULD FOOL A LOOSER VERSION: asserting the chips render. The weight is
// on what must NOT happen: a control the state does not offer applied anyway,
// a receipt that asserts a state nobody read, an unpaired device stopping a
// run, and a typed note reaching the page as markup.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const controls = require('../src/env/controls.js')
const page = require('../src/env/specpage.js')
const { routeFor: hubRouteFor } = require('../src/hub/server.js')
const { createReviewServer, startReviewServer, receiveControl } = require('../src/env/serve.js')
const thread = require('../src/env/thread.js')

const RUN_AUTO = { active: true, mode: 'auto' }
const RUN_PAUSED = { active: true, mode: 'supervised' }
const working = { state: 'working', session: 's-1', name: 'SKS 1' }
const idle = { state: 'idle', session: 's-1', name: 'SKS 1' }
const values = (s) => controls.controlsFor(s).map((c) => c.value)

// ── which chips ──────────────────────────────────────────────────────────────

test('chips: a working auto run offers Pause after this phase and Stop now', () => {
  assert.deepStrictEqual(values(controls.runState({ agent: working, run: RUN_AUTO })), ['pause', 'stop'])
  assert.deepStrictEqual(
    controls.controlsFor(controls.runState({ agent: working, run: RUN_AUTO })).map((c) => c.label),
    ['Pause after this phase', 'Stop now'],
  )
})

test('chips: a working supervised session offers Stop now alone; a hosted one counts as working', () => {
  assert.deepStrictEqual(values(controls.runState({ agent: working })), ['stop'])
  assert.deepStrictEqual(values(controls.runState({ hosted: { state: 'working' } })), ['stop'])
})

test('chips: a stopped session offers Resume and Resume on auto; a paused run, Resume on auto', () => {
  assert.deepStrictEqual(values(controls.runState({ agent: idle, held: true, run: RUN_AUTO })), ['resume', 'resume-auto'])
  assert.deepStrictEqual(values(controls.runState({ agent: working, held: true })), ['resume', 'resume-auto'], 'held wins over working')
  assert.deepStrictEqual(values(controls.runState({ agent: idle, run: RUN_PAUSED })), ['resume-auto'])
})

test('chips stay silent: an idle agent, a gone one, a waiting host session, nothing read', () => {
  assert.deepStrictEqual(values(controls.runState({ agent: idle, run: RUN_AUTO })), [])
  assert.deepStrictEqual(values(controls.runState({ agent: { state: 'gone' } })), [])
  assert.deepStrictEqual(values(controls.runState({ hosted: { state: 'waiting' } })), [], 'a waiting session is on its review, not working')
  assert.deepStrictEqual(values(controls.runState({})), [])
  assert.deepStrictEqual(controls.controlsFor(null), [])
})

// ── receipts, derived ────────────────────────────────────────────────────────

test('receipt: Stopping while the agent still works, then Stopped with the uncommitted count', () => {
  assert.deepStrictEqual(controls.controlReceipt('stop', controls.runState({ agent: working, held: true })), { state: 'stopping', label: 'Stopping' })
  assert.deepStrictEqual(controls.controlReceipt('stop', controls.runState({ agent: idle, held: true }), { uncommitted: 3 }), { state: 'stopped', label: 'Stopped · 3 uncommitted files, kept' })
  assert.strictEqual(controls.controlReceipt('stop', controls.runState({ agent: idle, held: true }), { uncommitted: 0 }).label, 'Stopped · nothing uncommitted')
  assert.strictEqual(controls.controlReceipt('stop', controls.runState({ agent: idle, held: true })).label, 'Stopped', 'a count it cannot read is not drawn')
})

test('receipt: Pausing after phase N while it works, then Paused on its review', () => {
  assert.deepStrictEqual(controls.controlReceipt('pause', controls.runState({ agent: working, run: RUN_PAUSED }), { phase: 2 }), { state: 'pausing', label: 'Pausing after phase 2' })
  assert.deepStrictEqual(controls.controlReceipt('pause', controls.runState({ agent: idle, run: RUN_PAUSED })), { state: 'paused', label: 'Paused on its review' })
})

test('receipt stays silent once the state has moved past the control', () => {
  assert.strictEqual(controls.controlReceipt('stop', controls.runState({ agent: working })), null, 'resumed: no longer held')
  assert.strictEqual(controls.controlReceipt('pause', controls.runState({ agent: working, run: RUN_AUTO })), null, 'back on auto')
  assert.strictEqual(controls.controlReceipt('resume', controls.runState({ agent: working })), null)
  assert.strictEqual(controls.controlReceipt('stop', null), null)
})

// ── the page ─────────────────────────────────────────────────────────────────

test('page: the reply box draws the offered controls, aimed at the control route', () => {
  const s = controls.runState({ agent: working, run: RUN_AUTO })
  const html = page.replyBoxHtml(null, { agentName: 'SKS 1', replyAction: 'feat-x/reply', controlAction: 'feat-x/control', controls: controls.controlsFor(s), noChanges: true }, { queue: true })
  assert.match(html, /formaction="feat-x\/control"[^>]*name="control" value="pause"[^>]*>Pause after this phase<\/button>/)
  assert.match(html, /value="stop" data-control="stop">Stop now<\/button>/)
  assert.strictEqual((html.match(/data-send/g) || []).length, 1, 'still one Send')
})

test('page stays silent: no controls offered, or no route, draws no control row', () => {
  assert.doesNotMatch(page.replyBoxHtml(null, { agentName: 'A', controls: [], controlAction: 'x/control', noChanges: true }, { queue: true }), /class="ctls"/)
  assert.doesNotMatch(page.replyBoxHtml(null, { agentName: 'A', controls: [{ value: 'stop', label: 'Stop now' }], noChanges: true }, { queue: true }), /class="ctls"/)
})

test('page: a control in the thread shows its receipt, and its note is escaped', () => {
  const e = thread.shapeEntry({ kind: 'reply', at: new Date().toISOString(), chip: 'Stop now', control: 'stop', note: 'wrong <script>alert(1)</script> branch' })
  const html = page.controlReplyHtml(e, { state: 'stopping', label: 'Stopping' })
  assert.match(html, /<strong>Stop now<\/strong>/)
  assert.match(html, /Stopping<\/div>/)
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(page.controlReplyHtml(e, null), /<div class="rcpt small muted">Sent /)
})

test('page: the thread gives only the newest control its live receipt', () => {
  const at = (m) => new Date(Date.now() - m * 60000).toISOString()
  const log = { entries: [thread.shapeEntry({ kind: 'reply', at: at(5), chip: 'Stop now', control: 'stop' }), thread.shapeEntry({ kind: 'reply', at: at(1), chip: 'Stop now', control: 'stop' })], unreadable: 0, skipped: 0 }
  const t = page.threadPane({ items: [], synthetic: true }, { thread: log, agentName: 'SKS 1', controlState: controls.runState({ agent: working, held: true }), controls: [], spec: 'feat-x' })
  assert.strictEqual((t.body.match(/Stopping<\/div>/g) || []).length, 1)
  assert.strictEqual((t.body.match(/class="msg you ctl"/g) || []).length, 2)
})

test('thread log: a control is kept by name, and an unknown one is dropped', () => {
  assert.strictEqual(thread.shapeEntry({ kind: 'reply', control: 'stop' }).control, 'stop')
  assert.strictEqual(thread.shapeEntry({ kind: 'reply', control: 'rm -rf' }).control, null)
})

// ── routing ──────────────────────────────────────────────────────────────────

function ctx(state, extra = {}) {
  const calls = { mode: [], held: [], released: [], host: [], queued: [], log: [] }
  return {
    calls,
    c: {
      spec: 'feat-x',
      note: 'hold on',
      state,
      hosted: null,
      sessions: () => ['s-1'],
      setMode: (m) => (calls.mode.push(m), { ok: true }),
      hold: (ids, n) => calls.held.push({ ids, n }),
      release: (ids) => calls.released.push(ids),
      // As the host's own route checks it: `/stop` takes the target alone.
      host: async (route, body) => {
        calls.host.push({ route, body })
        const allowed = route === '/run' ? ['target', 'verb', 'auto', 'then'] : ['target']
        if (Object.keys(body).some((k) => !allowed.includes(k))) return { status: 400, json: { error: `${allowed.join(', ')} only` } }
        return { status: route === '/run' ? 202 : 200, json: {} }
      },
      queue: (s, text) => (calls.queued.push({ s, text }), { ok: true }),
      log: (e) => calls.log.push(e),
      ...extra,
    },
  }
}

test('routing: pause switches the run to supervised and logs it', async () => {
  const { c, calls } = ctx(controls.runState({ agent: working, run: RUN_AUTO }))
  assert.deepStrictEqual(await controls.applyControl('pause', c), { ok: true, state: 'pausing' })
  assert.deepStrictEqual(calls.mode, ['supervised'])
  assert.deepStrictEqual(calls.log, [{ control: 'pause', chip: 'Pause after this phase', note: 'hold on' }])
  assert.strictEqual(calls.held.length, 0)
})

test('routing: stop on a CLI tab holds its session; on a hosted one, asks the host too', async () => {
  const cli = ctx(controls.runState({ agent: working }))
  assert.strictEqual((await controls.applyControl('stop', cli.c)).state, 'stopping')
  assert.deepStrictEqual(cli.calls.held, [{ ids: ['s-1'], n: 'hold on' }])
  assert.strictEqual(cli.calls.host.length, 0)
  const hosted = ctx(controls.runState({ hosted: { state: 'working' } }), { hosted: { state: 'working', sessionId: 's-1' } })
  await controls.applyControl('stop', hosted.c)
  assert.deepStrictEqual(hosted.calls.host, [{ route: '/stop', body: { target: 'feat-x' } }])
  assert.deepStrictEqual(hosted.calls.held, [{ ids: ['s-1'], n: 'hold on' }], 'the note rides on the hold')
})

test('routing: a host that does not end the process is said, with the hold still on', async () => {
  const down = ctx(controls.runState({ hosted: { state: 'working' } }), { hosted: { state: 'working', sessionId: 's-1' }, host: async () => ({ status: null, json: { error: 'the host is not running' } }) })
  const r = await controls.applyControl('stop', down.c)
  assert.match(r.error, /held and will run no more tools, but the host did not end its process: the host is not running/)
  assert.strictEqual(down.calls.held.length, 1)
})

test('routing: resume on a CLI tab lifts the hold and queues /spec-next with the note', async () => {
  const { c, calls } = ctx(controls.runState({ agent: idle, held: true }))
  assert.strictEqual((await controls.applyControl('resume', c)).state, 'resumed')
  assert.deepStrictEqual(calls.released, [['s-1']])
  assert.strictEqual(calls.mode.length, 0, 'plain Resume carries on supervised')
  assert.match(calls.queued[0].text, /^\/spec-next\n\nThe operator stopped this run .* The operator said: hold on/)
})

test('routing: resume on auto switches the mode back first; a hosted resume asks the host', async () => {
  const { c, calls } = ctx(controls.runState({ hosted: { state: 'stopped' }, held: true }), { hosted: { state: 'stopped', sessionId: 's-1' } })
  await controls.applyControl('resume-auto', c)
  assert.deepStrictEqual(calls.mode, ['auto'])
  assert.deepStrictEqual(calls.host, [{ route: '/run', body: { target: 'feat-x', verb: 'resume' } }])
  assert.strictEqual(calls.queued.length, 0)
})

test('routing: resume on auto of a paused run is the mode switch alone', async () => {
  const { c, calls } = ctx(controls.runState({ agent: idle, run: RUN_PAUSED }))
  assert.strictEqual((await controls.applyControl('resume-auto', c)).state, 'resumed')
  assert.deepStrictEqual(calls.mode, ['auto'])
  assert.strictEqual(calls.released.length + calls.queued.length + calls.host.length, 0)
})

test('routing refuses: a control the state does not offer, an unknown one, a failed mode switch', async () => {
  const idleRun = ctx(controls.runState({ agent: idle, run: RUN_AUTO }))
  assert.match((await controls.applyControl('stop', idleRun.c)).error, /not offered now/)
  assert.strictEqual(idleRun.calls.held.length + idleRun.calls.log.length, 0, 'nothing done, nothing logged')
  assert.match((await controls.applyControl('drop-table', idleRun.c)).error, /not a control/)
  const bad = ctx(controls.runState({ agent: working, run: RUN_AUTO }), { setMode: () => ({ ok: false, reason: 'corrupt record' }) })
  assert.match((await controls.applyControl('pause', bad.c)).error, /corrupt record/)
  assert.strictEqual(bad.calls.log.length, 0)
})

// ── served: paired only ──────────────────────────────────────────────────────

test('served: the control route refuses an unpaired device, even one a link grant admits', async () => {
  const pairsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctl-pairs-'))
  let applied = 0
  const server = createReviewServer({
    resolveEntries: () => [],
    render: () => null,
    control: async () => (applied++, { ok: true, state: 'stopping' }),
    reply: () => ({ code: 'x' }),
    token: 'tok',
    pairsDir,
    grant: { allows: () => true },
    addressOf: () => '192.168.1.50',
  })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  try {
    const post = (p) => fetch(`http://127.0.0.1:${addr.port}/tok/feat-x/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ control: 'stop' }) })
    assert.strictEqual((await post('control')).status, 403)
    assert.strictEqual(applied, 0)
    assert.notStrictEqual((await post('reply')).status, 403, 'the grant still admits a reply')
  } finally {
    await new Promise((r) => server.close(r))
    fs.rmSync(pairsDir, { recursive: true, force: true })
  }
})

test('served: from this machine a control is applied and answered as JSON', async () => {
  let got = null
  const server = createReviewServer({ resolveEntries: () => [], render: () => null, control: async (spec, body) => ((got = { spec, body }), { ok: true, state: 'stopping' }), token: 'tok' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  try {
    const r = await fetch(`http://127.0.0.1:${addr.port}/tok/feat-x/control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ control: 'stop', note: 'n' }) })
    assert.strictEqual(r.status, 200)
    assert.deepStrictEqual(await r.json(), { state: 'stopping' })
    assert.deepStrictEqual(got, { spec: 'feat-x', body: { control: 'stop', note: 'n' } })
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('hub: a control POST is proxied to the spec, as a reply is; any other write below it is not', () => {
  assert.strictEqual(hubRouteFor('/T/p/proj/feat-x/control', { token: 'T', method: 'POST' }).kind, 'proxy')
  assert.strictEqual(hubRouteFor('/T/p/proj/feat-x/controls', { token: 'T', method: 'POST' }).kind, 'method')
})

test('receiveControl: a spec it cannot resolve is a 404', async () => {
  assert.strictEqual(await receiveControl('/nowhere', {}, null, { control: 'stop' }), null)
})

test('receiveControl: stop then resume on a CLI tab, through the hold store and the inbox', async () => {
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'ctl-hub-'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctl-proj-'))
  try {
    const hold = require('../src/env/hold.js')
    const spec = { folder: 'feat-x', path: null }
    let state = controls.runState({ agent: working })
    const read = () => ({ state, hosted: null, sessions: ['s-1'], agent: working })
    const stop = await receiveControl(dir, {}, spec, { control: 'stop', note: 'later' }, { stateDir: hub, read })
    assert.deepStrictEqual(stop, { ok: true, state: 'stopping' })
    assert.strictEqual(hold.readHold(hub, 's-1').note, 'later')
    assert.strictEqual(hold.readHold(hub, 's-1').by, 'hub')
    state = controls.runState({ agent: idle, held: true })
    const res = await receiveControl(dir, {}, spec, { control: 'resume' }, { stateDir: hub, read })
    assert.strictEqual(res.state, 'resumed')
    assert.strictEqual(hold.readHold(hub, 's-1'), null)
    const msgs = require('../src/hub/inbox.js').listMessages(hub, 's-1')
    assert.strictEqual(msgs.length, 1)
    assert.match(msgs[0].text, /^\/spec-next/)
  } finally {
    fs.rmSync(hub, { recursive: true, force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
