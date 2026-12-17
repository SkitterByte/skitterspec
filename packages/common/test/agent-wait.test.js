'use strict'

/**
 * The one agent wait (feat-agent-inbox phase 2): an idle session keeps a
 * single background `agent wait`, which exits on a message, a verdict, an
 * answer or a Steps press, whichever came first. A second wait for the same
 * session is refused. The Stop hook hands over late messages, and asks an
 * interactive session once to arm the wait when none is.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const aw = require('../src/agentwait.js')
const inbox = require('../src/hub/inbox.js')
const review = require('../src/env/review.js')
const ask = require('../src/env/ask.js')
const steps = require('../src/env/steps.js')
const SCRIPT = path.join(__dirname, '..', 'assets', 'hooks', 'agent-inbox.cjs')
const hook = require(SCRIPT)
const { HOOKS, hooksFor } = require('../src/env/hooks.js')
const { agentWaitCommand } = require('../src/agentcmd.js')

const SESSION = '7d1e2f3a-aaaa-4bbb-8ccc-ddddeeeeffff'
const SPEC = 'feat-x'
const SINCE = '2026-01-02T03:00:00.000Z'
const at = (s) => new Date(Date.parse(SINCE) + s * 1000).toISOString()

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-wait-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

const page = (project) => review.reviewOutPath(project, SPEC)

function verdictAt(project, when, code = '111111') {
  fs.mkdirSync(path.dirname(page(project)), { recursive: true })
  review.writePending(page(project), { version: 1, spec: SPEC, passes: [{ code, at: when, verdict: 'commit' }] })
}
function answerAt(project, when, code = '222222') {
  fs.mkdirSync(path.dirname(page(project)), { recursive: true })
  ask.writeQuestions(page(project), { version: 1, spec: SPEC, questions: [{ id: 'q1', text: 'Which?', askedAt: SINCE, answer: { code, at: when, text: 'this' } }] })
}
function pressAt(project, when, id = 'abc123') {
  fs.mkdirSync(path.dirname(page(project)), { recursive: true })
  steps.writeSteps(page(project), { version: steps.STEPS_VERSION, spec: SPEC, entries: [{ id, at: when, kind: 'done', phase: 1, step: 1 }] })
}
function messageAt(hub, when) {
  return inbox.queueMessage(hub, { session: SESSION, text: 'hello', now: new Date(when) }).message
}

// A wait that never sleeps for real: it polls, and the test adds to the stores between polls.
function fastWait(opts, between = []) {
  let i = 0
  return aw.agentWait({ pollMs: 0, sleep: async () => { const f = between[i++]; if (f) f(); if (i > 50) throw new Error('never woke') }, ...opts })
}

// ── each wake source ───────────────────────────────────────────────────────

test('wait: a message wakes it, whenever it was queued', async () => {
  const { dir: hub, cleanup } = scratch()
  try {
    const m = messageAt(hub, at(-3600))
    const r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE })
    assert.deepStrictEqual(r, { state: 'arrived', kind: 'message', code: m.id, at: m.at })
    assert.strictEqual(aw.armedWait(hub, SESSION), null, 'the lock is dropped on the way out')
  } finally {
    cleanup()
  }
})

test('wait: a verdict, an answer and a Steps press for the bound spec each wake it', async () => {
  for (const [kind, put] of [['review', verdictAt], ['ask', answerAt], ['steps', pressAt]]) {
    const { dir: hub, cleanup: c1 } = scratch()
    const { dir: project, cleanup: c2 } = scratch()
    try {
      const r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project }, [null, () => put(project, at(5))])
      assert.strictEqual(r.state, 'arrived', kind)
      assert.strictEqual(r.kind, kind)
      assert.match(aw.claimCommand(r, { spec: SPEC, since: SINCE }), kind === 'review' ? /review feat-x --claim-since/ : kind === 'ask' ? /ask feat-x --claim-since .* --all/ : /steps feat-x --claim-since/)
    } finally {
      c1()
      c2()
    }
  }
})

test('wait: a verdict sent before the window does not wake it; one inside it does', async () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    verdictAt(project, at(-10), '999999')
    assert.deepStrictEqual(aw.arrivals({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project }), [])
    verdictAt(project, at(1), '123456')
    assert.strictEqual(aw.arrivals({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project })[0].code, '123456')
  } finally {
    c1()
    c2()
  }
})

test('wait: a verdict before a message wins by order, and a message before a verdict wins', async () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    verdictAt(project, at(1))
    messageAt(hub, at(2))
    let r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project })
    assert.strictEqual(r.kind, 'review')
    verdictAt(project, at(9))
    r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project })
    assert.strictEqual(r.kind, 'message')
  } finally {
    c1()
    c2()
  }
})

test('wait: with no spec bound, only a message wakes it; a corrupt store wakes nothing', () => {
  const { dir: hub, cleanup: c1 } = scratch()
  const { dir: project, cleanup: c2 } = scratch()
  try {
    verdictAt(project, at(1))
    assert.deepStrictEqual(aw.arrivals({ stateDir: hub, session: SESSION, since: SINCE }), [])
    fs.writeFileSync(page(project).replace(/\.html$/, '.pending.json'), '{ half')
    assert.deepStrictEqual(aw.arrivals({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project }), [])
  } finally {
    c1()
    c2()
  }
})

test('wait: an unusable window returns at once and takes no lock', async () => {
  const { dir: hub, cleanup } = scratch()
  try {
    assert.deepStrictEqual(await aw.agentWait({ stateDir: hub, session: SESSION, since: 'yesterday' }), { state: 'unusable' })
    assert.strictEqual(fs.existsSync(aw.lockFile(hub, SESSION)), false)
  } finally {
    cleanup()
  }
})

// ── one wait per session ───────────────────────────────────────────────────

test('lock: a second wait for the same session is refused while the first lives', async () => {
  const { dir: hub, cleanup } = scratch()
  try {
    assert.deepStrictEqual(aw.takeLock(hub, SESSION, { since: SINCE, pid: 4242, alive: () => true }), { ok: true })
    const r = await aw.agentWait({ stateDir: hub, session: SESSION, since: SINCE, pid: 5353, alive: (p) => p === 4242 })
    assert.strictEqual(r.state, 'busy')
    assert.strictEqual(r.holder.pid, 4242)
    assert.strictEqual(JSON.parse(fs.readFileSync(aw.lockFile(hub, SESSION), 'utf8')).pid, 4242, 'the refusal leaves the holder alone')
  } finally {
    cleanup()
  }
})

test('lock: a dead holder is taken over; another session is not blocked', async () => {
  const { dir: hub, cleanup } = scratch()
  try {
    aw.takeLock(hub, SESSION, { since: SINCE, pid: 4242, alive: () => true })
    assert.strictEqual(aw.takeLock(hub, SESSION, { since: SINCE, pid: 5353, alive: () => false }).ok, true)
    assert.strictEqual(aw.takeLock(hub, 'other-session', { since: SINCE, pid: 6464, alive: () => true }).ok, true)
    aw.releaseLock(hub, SESSION, 4242)
    assert.ok(fs.existsSync(aw.lockFile(hub, SESSION)), 'a release by a process that does not hold it removes nothing')
    aw.releaseLock(hub, SESSION, 5353)
    assert.strictEqual(fs.existsSync(aw.lockFile(hub, SESSION)), false)
  } finally {
    cleanup()
  }
})

test('cli: agent wait names what arrived and how to pick it up; refuses with no window or no session', async () => {
  const { dir: hub, cleanup } = scratch()
  try {
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    assert.strictEqual(await agentWaitCommand({ flags: {}, session: SESSION, stateDir: hub, project: '/p', out, say }), 1)
    assert.match(text, /--since <iso> is required/)
    assert.strictEqual(await agentWaitCommand({ flags: { since: SINCE }, session: null, stateDir: hub, project: '/p', out, say }), 1)
    text = ''
    messageAt(hub, at(1))
    const code = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project: '/p', out, say })
    assert.strictEqual(code, 0)
    assert.match(text, /a message from the hub arrived/)
    assert.match(text, /pick it up: skitterspec agent inbox --claim/)
  } finally {
    cleanup()
  }
})

test('wait and hook agree on where the lock is', () => {
  assert.strictEqual(hook.WAITS_DIR, aw.WAITS_DIR)
  const { dir: hub, cleanup } = scratch()
  try {
    aw.takeLock(hub, SESSION, { since: SINCE, pid: process.pid })
    assert.strictEqual(hook.waitArmed(hub, SESSION), true)
    aw.releaseLock(hub, SESSION, process.pid)
    assert.strictEqual(hook.waitArmed(hub, SESSION), false)
  } finally {
    cleanup()
  }
})

// ── the Stop hook ──────────────────────────────────────────────────────────

const stop = (extra = {}) => ({ hook_event_name: 'Stop', session_id: SESSION, stop_hook_active: false, ...extra })
const CLI = { CLAUDE_CODE_ENTRYPOINT: 'cli' }

test('stop: an interactive session with no wait armed is asked once to arm one', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    const out = JSON.parse(hook.stopOutput(stop(), { stateDir: hub, env: CLI, now: new Date(SINCE) }))
    assert.strictEqual(out.decision, 'block')
    assert.match(out.reason, /skitterspec agent wait --since 2026-01-02T03:00:00\.000Z/)
    assert.match(out.reason, /one wait per session/)
    assert.strictEqual(hook.stopOutput(stop({ stop_hook_active: true }), { stateDir: hub, env: CLI }), '', 'asked once: not again while continuing for it')
  } finally {
    cleanup()
  }
})

test('stop: silent with a wait armed, in a headless or hosted session, and for an unknown entrypoint', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    assert.strictEqual(hook.stopOutput(stop(), { stateDir: hub, env: CLI, alive: () => true, now: new Date() }) === '', false)
    aw.takeLock(hub, SESSION, { since: SINCE, pid: 4242, alive: () => true })
    assert.strictEqual(hook.stopOutput(stop(), { stateDir: hub, env: CLI, alive: () => true }), '')
    assert.strictEqual(hook.stopOutput(stop(), { stateDir: hub, env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' }, alive: () => false }), '')
    assert.strictEqual(hook.stopOutput(stop(), { stateDir: hub, env: {}, alive: () => false }), '')
  } finally {
    cleanup()
  }
})

test('stop: undelivered messages are handed over as the block reason, even headless', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    inbox.queueMessage(hub, { session: SESSION, text: 'one more thing' })
    const out = JSON.parse(hook.stopOutput(stop({ stop_hook_active: true }), { stateDir: hub, env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } }))
    assert.strictEqual(out.decision, 'block')
    assert.match(out.reason, /one more thing/)
    assert.match(out.reason, /while you were replying/)
    assert.notStrictEqual(inbox.listMessages(hub, SESSION)[0].deliveredAt, null)
  } finally {
    cleanup()
  }
})

test('stop: the script is silent outside agent mode, and on Stop in agent mode asks as above', () => {
  const { dir: project, cleanup: c1 } = scratch()
  const { dir: hub, cleanup: c2 } = scratch()
  try {
    const run = (agentMode) => {
      fs.mkdirSync(path.join(project, 'specs', '.core'), { recursive: true })
      fs.writeFileSync(path.join(project, 'specs', '.core', 'env.config.json'), JSON.stringify(agentMode ? { session: { title: 'agent' } } : {}))
      return spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(stop()), encoding: 'utf8', env: { PATH: process.env.PATH, HOME: hub, CLAUDE_PROJECT_DIR: project, SKITTERSPEC_HUB_DIR: hub, CLAUDE_CODE_ENTRYPOINT: 'cli' } })
    }
    const off = run(false)
    assert.strictEqual(off.status, 0)
    assert.strictEqual(off.stdout, '')
    const on = run(true)
    assert.strictEqual(on.status, 0)
    assert.strictEqual(JSON.parse(on.stdout).decision, 'block')
  } finally {
    c1()
    c2()
  }
})

test('hooks: the inbox script is registered on Stop too, only in agent mode', () => {
  const h = HOOKS.find((x) => x.key === 'agent-inbox-Stop')
  assert.ok(h)
  assert.strictEqual(h.event, 'Stop')
  assert.strictEqual(h.script, '.claude/hooks/agent-inbox.cjs')
  assert.ok(!hooksFor({}).some((x) => x.key === 'agent-inbox-Stop'))
})

// bug-agent-wait-docs-page: `/spec` and `/spec-bug` write in a spec's own
// worktree and wait on its page, but never bind the session. The wait then
// watched no spec, and a verdict pressed on that page woke nothing.
test('wait: unbound, standing in a spec\'s worktree, a verdict for that spec wakes it', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    verdictAt(project, at(5), '424242')
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    const code = await agentWaitCommand({ flags: { since: SINCE, timeout: '1' }, session: SESSION, stateDir: hub, project, out, say, hereSpec: SPEC, waitImpl: (o) => fastWait(o) })
    assert.strictEqual(code, 0, text)
    assert.match(text, /a review verdict for feat-x arrived/)
    assert.match(text, /pick it up: skitterspec spec-env review feat-x --claim-since/)
  } finally {
    cleanup()
    done()
  }
})

test('wait: the worktree it runs from beats a binding left from a finished spec', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    verdictAt(project, at(5), '424242')
    // The session was bound to a spec it has since completed and left.
    require('../src/env/binding.js').bind(hub, { session: SESSION, project, spec: 'feat-finished', alive: () => false })
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    const code = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out, say, hereSpec: SPEC, waitImpl: (o) => fastWait(o) })
    assert.strictEqual(code, 0, text)
    assert.match(text, /a review verdict for feat-x arrived/)
  } finally {
    cleanup()
    done()
  }
})

test('wait: stays silent: from the primary checkout the binding is watched, and with neither only a message wakes it', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    verdictAt(project, at(5), '424242')
    require('../src/env/binding.js').bind(hub, { session: SESSION, project, spec: 'feat-other', alive: () => false })
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    const r = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out, say, hereSpec: null, waitImpl: (o) => aw.agentWait({ ...o, pollMs: 1, timeoutMs: 30 }) })
    assert.match(text, /for feat-other since/, 'the bound spec is the one watched')
    assert.doesNotMatch(text, /verdict for feat-x arrived/)
    assert.notStrictEqual(r, 0)
  } finally {
    cleanup()
    done()
  }
})

// ── bug-agent-wait-no-stamp: the page can see an agent wait is listening ──

test('while an agent wait watches a spec, the page reads a wait as running, and the code it woke on', async () => {
  const { dir, cleanup } = scratch()
  const hub = path.join(dir, 'hub')
  const project = path.join(dir, 'project')
  const turn = require('../src/env/turn.js')
  let during = null
  try {
    const r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE, spec: SPEC, project }, [
      () => {
        during = turn.readWaits(page(project))
        verdictAt(project, at(5), '333333')
      },
    ])
    assert.strictEqual(r.state, 'arrived')
    assert.strictEqual(during.running, true, 'a running agent wait is a running wait to the page')
    const after = turn.readWaits(page(project))
    assert.strictEqual(after.running, false, 'and it ends with the wait')
    assert.ok(after.woke.has('333333'), 'with the code it woke on')
  } finally {
    cleanup()
  }
})

test('STAYS SILENT: an agent wait on no spec writes no stamp anywhere', async () => {
  const { dir, cleanup } = scratch()
  const hub = path.join(dir, 'hub')
  try {
    const r = await fastWait({ stateDir: hub, session: SESSION, since: SINCE }, [() => messageAt(hub, at(1))])
    assert.strictEqual(r.state, 'arrived')
    assert.deepStrictEqual(fs.readdirSync(dir), ['hub'])
  } finally {
    cleanup()
  }
})

// ── bug-agent-wait-one-spec: one wait covers every spec the session owes ──

function verdictOn(project, spec, when, code) {
  const p = review.reviewOutPath(project, spec)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  review.writePending(p, { version: 1, spec, passes: [{ code, at: when, verdict: 'commit' }] })
}

test('wait: bound to one spec and standing in another\'s worktree, a verdict on the bound spec wakes it', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    // Bound to feat-bound by /spec-start, then /spec wrote feat-x in its own worktree.
    require('../src/env/binding.js').bind(hub, { session: SESSION, project, spec: 'feat-bound', alive: () => false })
    verdictOn(project, 'feat-bound', at(5), '515151')
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    const code = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out, say, hereSpec: SPEC, waitImpl: (o) => aw.agentWait({ ...o, pollMs: 1, timeoutMs: 50 }) })
    assert.strictEqual(code, 0, text)
    assert.match(text, /a review verdict for feat-bound arrived/)
    assert.match(text, /pick it up: skitterspec spec-env review feat-bound --claim-since/)
  } finally {
    cleanup()
    done()
  }
})

test('wait: watching two specs, both pages read a wait as running', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    require('../src/env/binding.js').bind(hub, { session: SESSION, project, spec: 'feat-bound', alive: () => false })
    const turn = require('../src/env/turn.js')
    const seen = {}
    let i = 0
    await agentWaitCommand({
      flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out: () => {}, say: () => {}, hereSpec: SPEC,
      waitImpl: (o) => aw.agentWait({ ...o, pollMs: 0, sleep: async () => {
        if (i++) return verdictOn(project, SPEC, at(5), '535353')
        for (const s of [SPEC, 'feat-bound']) seen[s] = turn.readWaits(review.reviewOutPath(project, s))
      } }),
    })
    for (const s of [SPEC, 'feat-bound']) assert.ok(seen[s] && seen[s].running, `${s}'s page should read a wait as running: ${JSON.stringify(seen[s])}`)
  } finally {
    cleanup()
    done()
  }
})

test('STAYS SILENT: a verdict on a spec the session neither stands in nor is bound to wakes nothing', async () => {
  const { dir: hub, cleanup } = scratch()
  const { dir: project, cleanup: done } = scratch()
  try {
    require('../src/env/binding.js').bind(hub, { session: SESSION, project, spec: 'feat-bound', alive: () => false })
    verdictOn(project, 'feat-someone-else', at(5), '545454')
    let text = ''
    const out = (s) => (text += s)
    const say = (_o, t) => out(t)
    const code = await agentWaitCommand({ flags: { since: SINCE }, session: SESSION, stateDir: hub, project, out, say, hereSpec: SPEC, waitImpl: (o) => aw.agentWait({ ...o, pollMs: 1, timeoutMs: 30 }) })
    assert.notStrictEqual(code, 0, text)
    assert.doesNotMatch(text, /  arrived: /)
  } finally {
    cleanup()
    done()
  }
})
