'use strict'

// feat-hub-hosted-agents phase 3: the host owns every wait, wakes the same
// session, survives its own restart, and queues starts past maxSessions.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHost, owedFrom, wakePrompt } = require('../src/host/server.js')

const tick = () => new Promise((r) => setTimeout(r, 15))

// ---- what is owed ------------------------------------------------------------

test('owed: an armed gate is a review wait from its arming', () => {
  assert.deepStrictEqual(owedFrom({ gate: { state: 'armed', armedAt: 'T1' } }), { kind: 'review', since: 'T1' })
})

test('owed: else the turn\'s current item says what is waited on', () => {
  const turn = (type) => ({ turn: { items: [{ type: 'review', state: 'done', since: 'T0' }, { type, state: 'current', since: 'T2' }] } })
  assert.deepStrictEqual(owedFrom({ gate: { state: 'clear' }, turn: turn('question') }), { kind: 'ask', since: 'T2' })
  assert.deepStrictEqual(owedFrom({ gate: { state: 'clear' }, turn: turn('steps') }), { kind: 'steps', since: 'T2' })
})

test('owed: else an open question waits from the oldest one', () => {
  const questions = { questions: [{ askedAt: 'T5', answer: null }, { askedAt: 'T3', answer: null }, { askedAt: 'T1', answer: { at: 'x' } }] }
  assert.deepStrictEqual(owedFrom({ gate: null, turn: null, questions }), { kind: 'ask', since: 'T3' })
})

test('owed: nothing armed, current or open is nothing owed; unreadable reads as nothing', () => {
  assert.strictEqual(owedFrom({ gate: { state: 'clear' }, turn: { turn: null }, questions: { questions: [] } }), null)
  assert.strictEqual(owedFrom({ gate: null, turn: null, questions: null }), null)
})

test('owed: a finished spec owes nothing, even with a review still current on its turn', () => {
  const turn = { turn: { items: [{ type: 'review', state: 'current', since: 'T2' }] } }
  for (const bucket of ['complete', 'cancelled']) assert.strictEqual(owedFrom({ gate: { state: 'clear' }, turn, resolved: { ok: true, bucket } }), null, bucket)
  // In flight, or unreadable, the turn still decides.
  assert.deepStrictEqual(owedFrom({ gate: { state: 'clear' }, turn, resolved: { ok: true, bucket: 'in-progress' } }), { kind: 'review', since: 'T2' })
  assert.deepStrictEqual(owedFrom({ gate: { state: 'clear' }, turn, resolved: null }), { kind: 'review', since: 'T2' })
  assert.deepStrictEqual(owedFrom({ gate: { state: 'clear' }, turn, resolved: { ok: false, bucket: 'complete' } }), { kind: 'review', since: 'T2' })
})

test('wake: fixed prompts; only the spec and the window vary', () => {
  for (const kind of ['review', 'ask', 'steps']) {
    const p = wakePrompt(kind, 'feat-x', 'T9')
    assert.match(p, /--claim-since T9/)
    assert.match(p, /Do not start a wait/)
    assert.strictEqual(p.replace(/feat-x/g, 'S').replace(/T9/g, 'W'), wakePrompt(kind, 'S', 'W'))
  }
  assert.match(wakePrompt('review', 'feat-x', 'T'), /render the page again/, 'changes are re-rendered (the spike\'s gap)')
})

// ---- the host ----------------------------------------------------------------

/**
 * A host over fakes: `engine` answers the engine's JSON reads by their first
 * three words; each session and each wait is held until the test lets it go.
 */
function fixture({ max = 3, sessionsJson = null, engine = {} } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-w-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: max }))
  if (sessionsJson) fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify(sessionsJson))
  const runs = []
  const waits = []
  const answers = { resolve: { ok: true, worktree: '/wt/x' }, gate: { state: 'clear' }, turn: { turn: null }, ask: { questions: [] }, ...engine }
  const host = createHost(stateDir, {
    existsImpl: () => true, // the resolved worktrees are fakes
    exec: async (args) => {
      const key = args[1] === 'review' && args[2] === 'gate' ? 'gate' : args[1] === 'turn' ? 'turn' : args[1] === 'ask' ? 'ask' : 'resolve'
      return { stdout: JSON.stringify(typeof answers[key] === 'function' ? answers[key](args) : answers[key]) }
    },
    runSessionImpl: (o) => {
      let end
      const p = new Promise((r) => (end = r))
      p.stop = () => end({ sessionId: o.resume, code: null })
      runs.push({ ...o, end: (r = {}) => end({ sessionId: o.resume || 's-new', code: 0, ...r }) })
      return p
    },
    waitImpl: (args) => {
      let fire
      const w = { args, done: new Promise((r) => (fire = r)), cancelled: false }
      w.cancel = () => {
        w.cancelled = true
        fire(false)
      }
      w.fire = () => fire(true)
      waits.push(w)
      return w
    },
  })
  return { host, runs, waits, answers, stateDir, cleanup: () => fs.rmSync(stateDir, { recursive: true, force: true }) }
}

test('a turn that ends on a review page waits, then wakes the same session with the claim prompt', async () => {
  const f = fixture()
  try {
    await f.host.start('feat-x', 'next')
    assert.strictEqual(f.runs.length, 1)
    f.runs[0].onEvent({ type: 'system', subtype: 'init', session_id: 's-1' })
    f.answers.gate = { state: 'armed', armedAt: 'T1' }
    f.runs[0].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'waiting')
    assert.deepStrictEqual(f.waits[0].args, ['spec-env', 'review', 'wait', 'feat-x', '--since', 'T1'])
    f.answers.gate = { state: 'clear' }
    f.waits[0].fire()
    await tick()
    assert.strictEqual(f.runs.length, 2)
    assert.strictEqual(f.runs[1].resume, 's-1', 'the same session, resumed')
    assert.match(f.runs[1].prompt, /--claim-since T1/)
    assert.strictEqual(f.host.list()[0].state, 'working')
  } finally {
    f.cleanup()
  }
})

test('a turn with nothing owed ends the session', async () => {
  const f = fixture()
  try {
    await f.host.start('feat-x', 'next')
    f.runs[0].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'ended')
    assert.strictEqual(f.waits.length, 0)
  } finally {
    f.cleanup()
  }
})

test('starts past maxSessions queue, and a waiting session does not hold a slot', async () => {
  const f = fixture({ max: 1 })
  try {
    await f.host.start('feat-a', 'next')
    const b = await f.host.start('feat-b', 'next')
    assert.strictEqual(b.body.state, 'queued')
    assert.strictEqual(f.runs.length, 1)
    f.answers.gate = { state: 'armed', armedAt: 'T1' }
    f.runs[0].end()
    await tick()
    assert.strictEqual(f.runs.length, 2, 'feat-a waits on a person, so feat-b runs')
    assert.strictEqual(f.runs[1].spec, 'feat-b')
  } finally {
    f.cleanup()
  }
})

test('a second start for a spec that is waiting or queued is refused', async () => {
  const f = fixture({ max: 1 })
  try {
    await f.host.start('feat-a', 'next')
    await f.host.start('feat-b', 'next')
    assert.strictEqual((await f.host.start('feat-b', 'resume')).status, 409)
    f.answers.gate = { state: 'armed', armedAt: 'T1' }
    f.runs[0].end()
    await tick()
    assert.strictEqual((await f.host.start('feat-a', 'next')).status, 409)
  } finally {
    f.cleanup()
  }
})

test('after a restart, a waiting session waits again on the SAME window and wakes by its id', async () => {
  const f = fixture({ sessionsJson: { 'feat-x': { target: 'feat-x', verb: 'next', cwd: '/wt/x', worktree: '/wt/x', sessionId: 's-7', state: 'waiting', wait: { kind: 'ask', since: 'T4' }, startedAt: 'T0' } } })
  try {
    assert.deepStrictEqual(f.waits[0].args, ['spec-env', 'ask', 'wait', 'feat-x', '--since', 'T4'])
    f.waits[0].fire()
    await tick()
    assert.strictEqual(f.runs[0].resume, 's-7')
    assert.match(f.runs[0].prompt, /ask feat-x --claim-since T4 --all/)
  } finally {
    f.cleanup()
  }
})

test('after a restart, a session that was mid-turn is interrupted, and resume carries its id', async () => {
  const f = fixture({ sessionsJson: { 'feat-x': { target: 'feat-x', verb: 'next', sessionId: 's-8', state: 'working', startedAt: 'T0' } } })
  try {
    assert.strictEqual(f.host.list()[0].state, 'interrupted')
    assert.strictEqual(f.waits.length, 0)
    await f.host.start('feat-x', 'resume')
    assert.strictEqual(f.runs[0].resume, 's-8')
  } finally {
    f.cleanup()
  }
})

test('stop cancels the wait, drops a queued start, and ends a running session', async () => {
  const f = fixture({ max: 1 })
  try {
    await f.host.start('feat-a', 'next')
    await f.host.start('feat-b', 'next')
    assert.strictEqual(f.host.stop('feat-b').status, 200)
    assert.strictEqual(f.host.queued.length, 0)
    f.answers.gate = { state: 'armed', armedAt: 'T1' }
    f.runs[0].end()
    await tick()
    f.host.stop('feat-a')
    assert.strictEqual(f.waits[0].cancelled, true)
    assert.strictEqual(f.host.list().find((s) => s.target === 'feat-a').state, 'stopped')
    assert.strictEqual(f.runs.length, 1, 'feat-b was dropped, not started')
    assert.strictEqual(f.host.stop('feat-nope').status, 404)
  } finally {
    f.cleanup()
  }
})

test('a wait that ends without an answer does not wake the session', async () => {
  const f = fixture()
  try {
    await f.host.start('feat-x', 'next')
    f.answers.gate = { state: 'armed', armedAt: 'T1' }
    f.runs[0].end()
    await tick()
    f.waits[0].cancel()
    await tick()
    assert.strictEqual(f.runs.length, 1)
  } finally {
    f.cleanup()
  }
})
