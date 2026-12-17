'use strict'

// feat-hub-run-controls phase 1: the host's `/stop` ends a hosted session and
// holds it, so nothing wakes it (a late verdict, a message, the stall
// watchdog); the hub's Resume lifts the hold and continues the same session.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHost, STALL_PROMPT } = require('../src/host/server.js')
const hold = require('../src/env/hold.js')

const tick = () => new Promise((r) => setTimeout(r, 15))
const ACTIVE = { ok: true, record: { active: true, startedAt: 'R1', stops: [] } }

function fixture({ engine = {} } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-stop-'))
  const hubDir = path.join(stateDir, 'hub')
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: 3 }))
  const runs = []
  const waits = []
  const answers = { resolve: { ok: true, worktree: '/wt/x' }, gate: { state: 'clear' }, turn: { turn: null }, ask: { questions: [] }, run: { ok: true, record: null }, waiting: { waiting: [] }, ...engine }
  const make = () =>
    createHost(stateDir, {
      existsImpl: () => true,
      hubDir,
      exec: async (args) => {
        const key = args[1] === 'review' && args[2] === 'gate' ? 'gate' : args[1] === 'review' && args[2] === 'waiting' ? 'waiting' : args[1] === 'turn' ? 'turn' : args[1] === 'ask' ? 'ask' : args[1] === 'run' ? 'run' : 'resolve'
        return { stdout: JSON.stringify(answers[key]) }
      },
      runSessionImpl: (o) => {
        let end
        const p = new Promise((r) => (end = r))
        const run = { ...o, stopped: false, end: (r = {}) => end({ sessionId: o.resume || 's-new', code: 0, ...r }) }
        p.stop = () => {
          run.stopped = true
          end({ sessionId: o.resume, code: null })
        }
        runs.push(run)
        return p
      },
      waitImpl: (args) => {
        let fire
        const w = { args, cancelled: false, done: new Promise((r) => (fire = r)) }
        w.cancel = () => {
          w.cancelled = true
          fire(false)
        }
        w.fire = () => fire(true)
        waits.push(w)
        return w
      },
    })
  return { host: make(), make, runs, waits, answers, stateDir, hubDir, cleanup: () => fs.rmSync(stateDir, { recursive: true, force: true }) }
}

async function named(f) {
  await f.host.start('feat-x', 'start')
  f.runs[0].onEvent({ type: 'system', subtype: 'init', session_id: 's-1' })
}

test('stop ends the process, records stopped and holds the session id', async () => {
  const f = fixture()
  try {
    await named(f)
    const r = f.host.stop('feat-x', { by: 'hub', note: 'wrong branch' })
    assert.deepStrictEqual(r, { status: 200, body: { target: 'feat-x', state: 'stopped' } })
    assert.strictEqual(f.runs[0].stopped, true, 'the process was told to end')
    await tick()
    assert.strictEqual(f.host.live.size, 0, 'and it has ended')
    assert.strictEqual(f.host.list()[0].state, 'stopped')
    const h = hold.readHold(f.hubDir, 's-1')
    assert.strictEqual(h.spec, 'feat-x')
    assert.strictEqual(h.by, 'hub')
    assert.strictEqual(h.note, 'wrong branch')
  } finally {
    f.cleanup()
  }
})

test('resume lifts the hold and continues the same session id from stopped', async () => {
  const f = fixture()
  try {
    await named(f)
    f.host.stop('feat-x')
    await tick()
    const r = await f.host.start('feat-x', 'resume')
    assert.strictEqual(r.status, 202)
    assert.strictEqual(f.runs.length, 2)
    assert.strictEqual(f.runs[1].resume, 's-1', 'the same session')
    assert.strictEqual(hold.readHold(f.hubDir, 's-1'), null, 'lifted before the launch')
  } finally {
    f.cleanup()
  }
})

test('a held waiting session is not woken by its verdict', async () => {
  const f = fixture({ engine: { gate: { state: 'armed', armedAt: 'T1' } } })
  try {
    await named(f)
    f.runs[0].end({ sessionId: 's-1' })
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'waiting')
    // Held from a terminal, while the wait is armed.
    hold.setHold(f.hubDir, { session: 's-1', spec: 'feat-x', project: f.stateDir })
    f.waits[0].fire()
    await tick()
    assert.strictEqual(f.runs.length, 1, 'nothing launched')
    assert.strictEqual(f.host.list()[0].state, 'stopped')
  } finally {
    f.cleanup()
  }
})

test('a held waiting session is not woken by a message either', async () => {
  const f = fixture({ engine: { gate: { state: 'armed', armedAt: 'T1' } } })
  try {
    await named(f)
    f.runs[0].end({ sessionId: 's-1' })
    await tick()
    hold.setHold(f.hubDir, { session: 's-1', spec: 'feat-x', project: f.stateDir })
    fs.mkdirSync(path.join(f.hubDir, 'inbox', 's-1'), { recursive: true })
    fs.writeFileSync(path.join(f.hubDir, 'inbox', 's-1', '1765965600000-0a0b0c0d.json'), JSON.stringify({ text: 'go on', at: 'T2' }))
    f.host.checkInbox()
    await tick()
    assert.strictEqual(f.runs.length, 1)
    assert.strictEqual(f.host.list()[0].state, 'stopped')
  } finally {
    f.cleanup()
  }
})

test('a held session that ends its turn early is not resumed by the stall watchdog', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await named(f)
    hold.setHold(f.hubDir, { session: 's-1', spec: 'feat-x', project: f.stateDir })
    f.runs[0].end({ sessionId: 's-1' })
    await tick()
    assert.strictEqual(f.runs.length, 1, 'no STALL_PROMPT resume')
    assert.ok(!f.runs.some((r) => r.prompt === STALL_PROMPT))
    assert.strictEqual(f.host.list()[0].state, 'stopped')
  } finally {
    f.cleanup()
  }
})

test('stop keeps a hold already on the session, note and all', async () => {
  const f = fixture()
  try {
    await named(f)
    hold.setHold(f.hubDir, { session: 's-1', spec: 'feat-x', project: f.stateDir, by: 'hub', note: 'from the page' })
    f.host.stop('feat-x')
    assert.strictEqual(hold.readHold(f.hubDir, 's-1').note, 'from the page')
  } finally {
    f.cleanup()
  }
})

test('the host route takes a stop by target alone', async () => {
  const f = fixture()
  try {
    await named(f)
    const call = (body) =>
      new Promise((resolve) => {
        const req = { method: 'POST', url: '/stop', headers: { 'x-skitterspec-host': 'c' }, on: (ev, fn) => (ev === 'data' ? fn(JSON.stringify(body)) : ev === 'end' ? fn() : null) }
        const res = { writeHead: (status) => (res.status = status), end: (text) => resolve({ status: res.status, json: JSON.parse(text) }), setHeader: () => {} }
        f.host.handler(req, res)
      })
    assert.strictEqual((await call({ target: 'feat-x', note: 'x' })).status, 400)
    assert.strictEqual((await call({ target: 'feat-x' })).status, 200)
  } finally {
    f.cleanup()
  }
})

test('a held waiting session is not re-armed by a host restart', async () => {
  const f = fixture({ engine: { gate: { state: 'armed', armedAt: 'T1' } } })
  try {
    await named(f)
    f.runs[0].end({ sessionId: 's-1' })
    await tick()
    assert.strictEqual(f.waits.length, 1)
    hold.setHold(f.hubDir, { session: 's-1', spec: 'feat-x', project: f.stateDir })
    f.make()
    assert.strictEqual(f.waits.length, 1, 'no second wait armed')
  } finally {
    f.cleanup()
  }
})

test('stays silent: an unheld session is woken as before, and another spec’s hold changes nothing', async () => {
  const f = fixture({ engine: { gate: { state: 'armed', armedAt: 'T1' } } })
  try {
    await named(f)
    f.runs[0].end({ sessionId: 's-1' })
    await tick()
    hold.setHold(f.hubDir, { session: 's-other', spec: 'feat-y', project: f.stateDir })
    f.waits[0].fire()
    await tick()
    assert.strictEqual(f.runs.length, 2, 'woken')
    assert.strictEqual(f.runs[1].resume, 's-1')
  } finally {
    f.cleanup()
  }
})
