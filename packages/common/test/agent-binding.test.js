'use strict'

/**
 * Spec bindings and `skitterspec agent` (feat-agent-liveness phase 1). The
 * accusing half is the refusal: a bind refused against a session that is not
 * really running leaves an agent unable to say what it works. So every
 * refusal here is paired with the healthy-but-unusual case that must bind.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { bind, unbind, readBinding, readBindings, liveness } = require('../src/env/binding.js')
const { agentCommand } = require('../src/agentcmd.js')

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-bind-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function beatOf(stateDir, session, beat) {
  fs.mkdirSync(path.join(stateDir, 'agents'), { recursive: true })
  fs.writeFileSync(path.join(stateDir, 'agents', `${session}.json`), JSON.stringify({ session, state: 'working', at: new Date().toISOString(), ...beat }))
}

const P = '/repo/acme'

test('liveness: a running pid is yes, a gone one no, no pid unknown', () => {
  assert.strictEqual(liveness({ pid: 5 }, { alive: () => true }), 'yes')
  assert.strictEqual(liveness({ pid: 5 }, { alive: () => false }), 'no')
  assert.strictEqual(liveness({ pid: 5, state: 'ended' }, { alive: () => true }), 'no')
  assert.strictEqual(liveness({}, { alive: () => true }), 'unknown')
  assert.strictEqual(liveness(null), 'unknown')
})

test('liveness: a pid whose start time changed was reused, so the session is gone', () => {
  const alive = () => true
  assert.strictEqual(liveness({ pid: 5, pidStart: 'A' }, { alive, startOf: () => 'B' }), 'no')
  assert.strictEqual(liveness({ pid: 5, pidStart: 'A' }, { alive, startOf: () => 'A' }), 'yes')
  // a start that cannot be read now is not evidence: the pid answers
  assert.strictEqual(liveness({ pid: 5, pidStart: 'A' }, { alive, startOf: () => null }), 'yes')
})

test('bind writes the session’s spec, and says so again on a repeat', () => {
  const s = scratch()
  try {
    const r = bind(s.dir, { session: 's1', project: P, spec: 'feat-x' })
    assert.deepStrictEqual(r, { ok: true, spec: 'feat-x', contested: [] })
    assert.strictEqual(readBinding(s.dir, 's1').spec, 'feat-x')
    assert.strictEqual(bind(s.dir, { session: 's1', project: P, spec: 'feat-x' }).already, true)
    // a second spec replaces the first: one spec per session
    bind(s.dir, { session: 's1', project: P, spec: 'feat-y' })
    assert.strictEqual(readBinding(s.dir, 's1').spec, 'feat-y')
    assert.strictEqual(readBindings(s.dir).length, 1)
  } finally {
    s.cleanup()
  }
})

test('bind is refused while another running session holds the spec, naming it', () => {
  const s = scratch()
  try {
    bind(s.dir, { session: 'other', project: P, spec: 'feat-x' })
    beatOf(s.dir, 'other', { name: 'SKS 2', pid: 4242 })
    const r = bind(s.dir, { session: 's1', project: P, spec: 'feat-x', alive: (pid) => pid === 4242 })
    assert.deepStrictEqual(r, { ok: false, reason: 'held', holder: { session: 'other', name: 'SKS 2' } })
    assert.strictEqual(readBinding(s.dir, 's1'), null)
  } finally {
    s.cleanup()
  }
})

test('stays silent: a holder whose process is gone does not block the bind', () => {
  const s = scratch()
  try {
    bind(s.dir, { session: 'other', project: P, spec: 'feat-x' })
    beatOf(s.dir, 'other', { name: 'SKS 2', pid: 4242 })
    const r = bind(s.dir, { session: 's1', project: P, spec: 'feat-x', alive: () => false })
    assert.deepStrictEqual(r, { ok: true, spec: 'feat-x', contested: [] })
  } finally {
    s.cleanup()
  }
})

test('stays silent: a holder with no pid binds anyway, and is named as contested', () => {
  const s = scratch()
  try {
    bind(s.dir, { session: 'old', project: P, spec: 'feat-x' })
    beatOf(s.dir, 'old', { name: 'SKS 1' }) // a beat from before pids
    const r = bind(s.dir, { session: 's1', project: P, spec: 'feat-x', alive: () => true })
    assert.strictEqual(r.ok, true)
    assert.deepStrictEqual(r.contested, [{ session: 'old', name: 'SKS 1' }])
  } finally {
    s.cleanup()
  }
})

test('stays silent: the same spec name in another project is not a clash', () => {
  const s = scratch()
  try {
    bind(s.dir, { session: 'other', project: '/repo/other', spec: 'feat-x' })
    beatOf(s.dir, 'other', { pid: 1 })
    assert.strictEqual(bind(s.dir, { session: 's1', project: P, spec: 'feat-x', alive: () => true }).ok, true)
  } finally {
    s.cleanup()
  }
})

test('a bind with no session id writes nothing', () => {
  const s = scratch()
  try {
    assert.deepStrictEqual(bind(s.dir, { session: null, project: P, spec: 'feat-x' }), { ok: false, reason: 'no-session' })
    assert.deepStrictEqual(bind(s.dir, { session: '../x', project: P, spec: 'feat-x' }), { ok: false, reason: 'no-session' })
    assert.deepStrictEqual(readBindings(s.dir), [])
  } finally {
    s.cleanup()
  }
})

test('unbind releases what the session held', () => {
  const s = scratch()
  try {
    bind(s.dir, { session: 's1', project: P, spec: 'feat-x' })
    assert.deepStrictEqual(unbind(s.dir, { session: 's1' }), { ok: true, spec: 'feat-x' })
    assert.strictEqual(readBinding(s.dir, 's1'), null)
    assert.deepStrictEqual(unbind(s.dir, { session: 's1' }), { ok: true, spec: null })
  } finally {
    s.cleanup()
  }
})

test('agent command: bind, status and unbind for the session Claude Code names', () => {
  const s = scratch()
  try {
    let text = ''
    const out = (t) => (text += t)
    const env = { CLAUDE_CODE_SESSION_ID: 's1' }
    assert.strictEqual(agentCommand(['bind', 'feat-x'], { project: P, stateDir: s.dir, env, out }), 0)
    assert.match(text, /bound to feat-x/)
    text = ''
    agentCommand(['status', '--json'], { project: P, stateDir: s.dir, env, out })
    assert.deepStrictEqual(JSON.parse(text), { session: 's1', spec: 'feat-x', project: P })
    text = ''
    agentCommand(['unbind'], { project: P, stateDir: s.dir, env, out })
    assert.match(text, /released feat-x/)
  } finally {
    s.cleanup()
  }
})

test('agent command: no session id binds nothing and exits 0; a held spec exits 1', () => {
  const s = scratch()
  try {
    let text = ''
    const out = (t) => (text += t)
    assert.strictEqual(agentCommand(['bind', 'feat-x'], { project: P, stateDir: s.dir, env: {}, out }), 0)
    assert.match(text, /no session id/)
    bind(s.dir, { session: 'other', project: P, spec: 'feat-x' })
    beatOf(s.dir, 'other', { name: 'SKS 2', pid: 7 })
    text = ''
    assert.strictEqual(agentCommand(['bind', 'feat-x'], { project: P, stateDir: s.dir, env: { CLAUDE_CODE_SESSION_ID: 's1' }, out, alive: () => true }), 1)
    assert.match(text, /held by SKS 2/)
    assert.strictEqual(agentCommand(['bind', '../bad'], { project: P, stateDir: s.dir, env: {}, out }), 1)
  } finally {
    s.cleanup()
  }
})

// bug-binding-outlives-spec: a binding outlived the spec it named. Completing
// or cancelling a spec never unbinds, so the session read as working a spec
// that was finished and torn down, and its wait watched that spec.
test('a binding to a spec now in complete/ or cancelled/ is no binding', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-bind-'))
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-proj-'))
  const S1 = '11111111-aaaa-4bbb-8ccc-000000000001'
  const S2 = '11111111-aaaa-4bbb-8ccc-000000000002'
  try {
    fs.mkdirSync(path.join(project, 'specs', 'in-progress', 'feat-open'), { recursive: true })
    fs.mkdirSync(path.join(project, 'specs', 'complete', 'feat-done'), { recursive: true })
    bind(stateDir, { session: S1, project, spec: 'feat-done', alive: () => false })
    bind(stateDir, { session: S2, project, spec: 'feat-open', alive: () => false })
    assert.strictEqual(readBinding(stateDir, S1), null, 'a finished spec binds nobody')
    assert.deepStrictEqual(readBindings(stateDir).map((b) => b.spec), ['feat-open'])
    fs.mkdirSync(path.join(project, 'specs', 'cancelled'), { recursive: true })
    fs.renameSync(path.join(project, 'specs', 'in-progress', 'feat-open'), path.join(project, 'specs', 'cancelled', 'feat-open'))
    assert.strictEqual(readBinding(stateDir, S2), null, 'nor does a cancelled one')
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true })
    fs.rmSync(project, { recursive: true, force: true })
  }
})

test('stays silent: a spec in flight, on its branch only, or in a project that cannot be read keeps its binding', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-bind-'))
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-proj-'))
  const S1 = '11111111-aaaa-4bbb-8ccc-000000000003'
  const S2 = '11111111-aaaa-4bbb-8ccc-000000000004'
  try {
    bind(stateDir, { session: S1, project, spec: 'feat-branch-only', alive: () => false })
    bind(stateDir, { session: S2, project: path.join(project, 'gone'), spec: 'feat-done', alive: () => false })
    assert.strictEqual(readBinding(stateDir, S1).spec, 'feat-branch-only', 'not found is not finished')
    assert.strictEqual(readBinding(stateDir, S2).spec, 'feat-done', 'a project that cannot be read keeps it')
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true })
    fs.rmSync(project, { recursive: true, force: true })
  }
})
