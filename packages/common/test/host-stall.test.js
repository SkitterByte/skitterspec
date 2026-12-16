'use strict'

// feat-run-stall-watchdog phase 1: a hosted turn that ends early, with its run
// still active and nothing owed, is `stalled`, gets one automatic resume, and
// is never recorded `ended`.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHost, stallFrom, stallReason, STALL_PROMPT } = require('../src/host/server.js')

const tick = () => new Promise((r) => setTimeout(r, 15))
const ACTIVE = { ok: true, record: { active: true, startedAt: 'R1', stops: [] } }

// ---- the rule ----------------------------------------------------------------

test('stall: an active run with no stop recorded this turn is a stall', () => {
  const s = stallFrom(ACTIVE, { lastWokeAt: 'T5', lastResult: 'error_during_execution', lastError: 'usage limit reached\nmore' })
  assert.deepStrictEqual(s, { run: 'R1', reason: 'error_during_execution: usage limit reached' })
})

test('stall: a clean early ending says so, and the reason is cut to 200 characters', () => {
  assert.strictEqual(stallReason({ lastResult: 'success' }), 'the turn ended with phases left')
  assert.strictEqual(stallReason({}), 'the turn ended')
  assert.strictEqual(stallReason({ lastResult: 'error', lastError: 'x'.repeat(500) }).length, 200)
})

test('stall stays silent: a run that ended, no record, an unreadable answer, a corrupt record', () => {
  assert.strictEqual(stallFrom({ ok: true, record: { active: false, startedAt: 'R1' } }, {}), null)
  assert.strictEqual(stallFrom({ ok: true, record: null }, {}), null)
  assert.strictEqual(stallFrom(null, {}), null)
  assert.strictEqual(stallFrom({ ok: false, corrupt: true }, {}), null)
  assert.strictEqual(stallFrom({ ok: true, record: 'nonsense' }, {}), null)
})

test('stall stays silent: the run recorded its own stop during this turn', () => {
  const status = { ok: true, record: { active: true, startedAt: 'R1', stops: [{ at: 'T7', reason: 'parked on a deploy' }] } }
  assert.strictEqual(stallFrom(status, { lastWokeAt: 'T5' }), null)
  // A stop from before this turn began is history: the run was resumed since.
  assert.ok(stallFrom(status, { lastWokeAt: 'T9' }))
})

test('the resume prompt is fixed text', () => {
  assert.match(STALL_PROMPT, /^\/spec-next\n/)
  assert.match(STALL_PROMPT, /stopped early/)
})

// ---- the host ----------------------------------------------------------------

function fixture({ sessionsJson = null, engine = {} } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-stall-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: 3 }))
  if (sessionsJson) fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify(sessionsJson))
  const runs = []
  const waits = []
  const answers = { resolve: { ok: true, worktree: '/wt/x' }, gate: { state: 'clear' }, turn: { turn: null }, ask: { questions: [] }, run: { ok: true, record: null }, ...engine }
  const make = () =>
    createHost(stateDir, {
      existsImpl: () => true, // the resolved worktrees are fakes
      hubDir: path.join(stateDir, 'hub'),
      exec: async (args) => {
        const key = args[1] === 'review' && args[2] === 'gate' ? 'gate' : args[1] === 'turn' ? 'turn' : args[1] === 'ask' ? 'ask' : args[1] === 'run' ? 'run' : 'resolve'
        if (answers[key] === 'garbage') return { stdout: 'not json' }
        return { stdout: JSON.stringify(answers[key]) }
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
        const w = { args, done: new Promise((r) => (fire = r)) }
        w.cancel = () => fire(false)
        w.fire = () => fire(true)
        waits.push(w)
        return w
      },
    })
  return { host: make(), make, runs, waits, answers, stateDir, cleanup: () => fs.rmSync(stateDir, { recursive: true, force: true }) }
}

/** Start `feat-x`, name its session, and end its first turn. */
async function firstTurn(f, result = { type: 'result', subtype: 'success' }) {
  await f.host.start('feat-x', 'start')
  f.runs[0].onEvent({ type: 'system', subtype: 'init', session_id: 's-1' })
  f.runs[0].onEvent(result)
  f.runs[0].end()
  await tick()
}

test('an early stop is resumed once, in the same session, with the fixed prompt', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    assert.strictEqual(f.runs.length, 2, 'the host resumed it')
    assert.strictEqual(f.runs[1].resume, 's-1')
    assert.strictEqual(f.runs[1].prompt, STALL_PROMPT)
    const rec = f.host.list()[0]
    assert.strictEqual(rec.state, 'working')
    assert.strictEqual(rec.stall.resumed, true)
  } finally {
    f.cleanup()
  }
})

test('a second stall in the same run is held: stalled, not resumed, never ended', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.runs[1].onEvent({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'usage limit reached' })
    f.runs[1].end()
    await tick()
    assert.strictEqual(f.runs.length, 2, 'no second resume')
    const rec = f.host.list()[0]
    assert.strictEqual(rec.state, 'stalled')
    assert.strictEqual(rec.stall.reason, 'error_during_execution: usage limit reached')
    assert.strictEqual(rec.stall.run, 'R1')
    assert.ok(rec.stall.at)
  } finally {
    f.cleanup()
  }
})

test('a resume that carries the run on leaves nothing stalled', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.answers.run = { ok: true, record: { active: false, startedAt: 'R1', stops: [] } }
    f.runs[1].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'ended')
  } finally {
    f.cleanup()
  }
})

test('a new run on the same spec gets its own one resume', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.answers.run = { ok: true, record: { active: true, startedAt: 'R2', stops: [] } }
    f.runs[1].end()
    await tick()
    assert.strictEqual(f.runs.length, 3, 'run R2 had not been resumed yet')
  } finally {
    f.cleanup()
  }
})

test('a stalled session is kept across a host restart', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.runs[1].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'stalled')
    const again = f.make()
    const rec = again.list()[0]
    assert.strictEqual(rec.state, 'stalled')
    assert.strictEqual(rec.stall.resumed, true)
    assert.strictEqual(f.runs.length, 2, 'a restart resumes nothing')
  } finally {
    f.cleanup()
  }
})

test('stays silent: a run that ended is ended', async () => {
  const f = fixture({ engine: { run: { ok: true, record: { active: false, startedAt: 'R1' } } } })
  try {
    await firstTurn(f)
    assert.strictEqual(f.runs.length, 1)
    assert.strictEqual(f.host.list()[0].state, 'ended')
    assert.strictEqual(f.host.list()[0].stall, undefined)
  } finally {
    f.cleanup()
  }
})

test('stays silent: a session owed a review waits, whatever the run record says', async () => {
  const f = fixture({ engine: { run: ACTIVE, gate: { state: 'armed', armedAt: 'T1' } } })
  try {
    await firstTurn(f)
    assert.strictEqual(f.runs.length, 1)
    assert.strictEqual(f.host.list()[0].state, 'waiting')
  } finally {
    f.cleanup()
  }
})

test('stays silent: no run record, and an unreadable one, both end as before', async () => {
  for (const run of [{ ok: true, record: null }, 'garbage', { ok: false, corrupt: true }]) {
    const f = fixture({ engine: { run } })
    try {
      await firstTurn(f)
      assert.strictEqual(f.runs.length, 1)
      assert.strictEqual(f.host.list()[0].state, 'ended')
    } finally {
      f.cleanup()
    }
  }
})

// ---- phase 2: Resume from the hub ----------------------------------------------

test('a hub resume of a stalled session continues the same session', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.runs[1].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'stalled')
    const r = await f.host.start('feat-x', 'resume')
    assert.strictEqual(r.status, 202)
    assert.strictEqual(f.runs.length, 3)
    assert.strictEqual(f.runs[2].resume, 's-1')
    assert.strictEqual(f.host.list()[0].stall, undefined, 'a fresh record: the next stall gets its own resume')
  } finally {
    f.cleanup()
  }
})

test('a fresh verb on a stalled session is a fresh session', async () => {
  const f = fixture({ engine: { run: ACTIVE } })
  try {
    await firstTurn(f)
    f.runs[1].end()
    await tick()
    await f.host.start('feat-x', 'next')
    assert.strictEqual(f.runs[2].resume, null)
  } finally {
    f.cleanup()
  }
})
