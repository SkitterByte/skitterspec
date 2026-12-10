'use strict'

/**
 * The roster (feat-agent-liveness phase 2). It accuses twice: `gone` says a
 * session has ended, and `working` says it has not. Each is paired with the
 * healthy-but-unusual input that must not trip it: a day-old beat from an
 * idle session still running, a beat from another machine, a beat with no
 * pid.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { rosterOf, proven, readRoster, machineIdOf, GONE_LIST_MS } = require('../src/host/roster.js')
const { agentLine } = require('../src/host/command.js')

const P = path.resolve('/repo/acme')
const NOW = new Date('2026-12-10T12:00:00Z')
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const M = { id: 'mac', label: 'mbp' }

const beat = (over = {}) => ({ session: 's1', name: 'SKS 1', state: 'working', event: 'UserPromptSubmit', at: ago(1000), repo: P, machine: M, pid: 100, pidStart: 'T0', ...over })
const run = (beats, opts = {}) => rosterOf({ beats, project: P, machineId: 'mac', now: NOW, alive: () => true, startOf: () => 'T0', ...opts })

test('a running process is working, idle after a stop, and carries its last tool', () => {
  const [w] = run([beat({ tool: { name: 'Edit', target: 'a.js', at: ago(1000) } })])
  assert.strictEqual(w.state, 'working')
  assert.deepStrictEqual(w.tool, { name: 'Edit', target: 'a.js', at: ago(1000) })
  assert.strictEqual(run([beat({ state: 'waiting', event: 'Stop' })])[0].state, 'idle')
})

test('a process that has exited is gone, whatever the beat last said', () => {
  const [a] = run([beat()], { alive: () => false })
  assert.strictEqual(a.state, 'gone')
})

test('a pid now belonging to another process is gone', () => {
  const [a] = run([beat()], { startOf: () => 'T-other' })
  assert.strictEqual(a.state, 'gone')
})

test('stays silent: an idle session with a day-old beat whose process runs is idle, not gone', () => {
  const [a] = run([beat({ state: 'waiting', event: 'Stop', at: ago(30 * 60 * 60 * 1000) })])
  assert.strictEqual(a.state, 'idle')
})

test('stays silent: a start time that cannot be read now leaves the pid to answer', () => {
  assert.strictEqual(run([beat()], { startOf: () => null })[0].state, 'working')
})

test('a beat from another machine is cannot-tell with its age, never working', () => {
  const [a] = run([beat({ machine: { id: 'win', label: 'vm' }, at: ago(5000) })])
  assert.strictEqual(a.state, 'cannot-tell')
  assert.strictEqual(a.ageMs, 5000)
})

test('a beat with no pid is cannot-tell, never working', () => {
  assert.strictEqual(run([beat({ pid: undefined, pidStart: undefined })])[0].state, 'cannot-tell')
  // no machine id here either: nothing can be proven
  assert.strictEqual(run([beat()], { machineId: null })[0].state, 'cannot-tell')
})

test('a permission prompt, or a need on its spec, is needs-you', () => {
  assert.strictEqual(run([beat({ state: 'waiting', event: 'Notification', notice: 'permission' })])[0].state, 'needs-you')
  // stays silent: an idle notice, or one this version cannot read, is idle
  assert.strictEqual(run([beat({ state: 'waiting', event: 'Notification', notice: 'idle' })])[0].state, 'idle')
  assert.strictEqual(run([beat({ state: 'waiting', event: 'Notification' })])[0].state, 'idle')
  const needs = new Map([['feat-x', { kind: 'review', since: ago(60000) }]])
  const [a] = run([beat({ spec: 'feat-x', state: 'waiting', event: 'Stop' })], { needs })
  assert.strictEqual(a.state, 'needs-you')
  assert.deepStrictEqual(a.need, { kind: 'review', since: ago(60000) })
  // a gone session owes nothing, even with a need on its spec
  assert.strictEqual(run([beat({ spec: 'feat-x' })], { needs, alive: () => false })[0].state, 'gone')
})

test('an ended session is not listed; a gone one is, for an hour', () => {
  assert.deepStrictEqual(run([beat({ state: 'ended', event: 'SessionEnd' })]), [])
  assert.strictEqual(run([beat({ at: ago(GONE_LIST_MS - 1000) })], { alive: () => false }).length, 1)
  assert.strictEqual(run([beat({ at: ago(GONE_LIST_MS + 1000) })], { alive: () => false }).length, 0)
})

test('the project is matched by repo, then by binding, then by working directory', () => {
  assert.strictEqual(run([beat({ repo: path.resolve('/repo/other') })]).length, 0)
  const noRepo = beat({ repo: undefined, cwd: path.resolve('/elsewhere') })
  assert.strictEqual(run([noRepo]).length, 0)
  assert.strictEqual(run([noRepo], { bindings: [{ session: 's1', project: P, spec: 'feat-x' }] }).length, 1)
  assert.strictEqual(run([beat({ repo: undefined, cwd: path.join(P, 'src') })]).length, 1)
})

test('the spec is the binding’s, else the beat’s', () => {
  assert.strictEqual(run([beat({ spec: 'feat-old' })], { bindings: [{ session: 's1', project: P, spec: 'feat-x' }] })[0].spec, 'feat-x')
  assert.strictEqual(run([beat({ spec: 'feat-old' })])[0].spec, 'feat-old')
  assert.strictEqual(run([beat()])[0].spec, null)
})

test('the roster lists needs-you first, then working, idle, cannot-tell and gone', () => {
  const list = run(
    [
      beat({ session: 'g', pid: 1 }),
      beat({ session: 'i', state: 'waiting', event: 'Stop' }),
      beat({ session: 'n', event: 'Notification', state: 'waiting', notice: 'permission' }),
      beat({ session: 'c', pid: undefined }),
      beat({ session: 'w' }),
    ],
    { alive: (pid) => pid !== 1 },
  )
  assert.deepStrictEqual(list.map((a) => a.state), ['needs-you', 'working', 'idle', 'cannot-tell', 'gone'])
})

test('proven needs this machine and a pid', () => {
  assert.strictEqual(proven({ pid: 5 }, { local: false, alive: () => true }), 'unknown')
  assert.strictEqual(proven({}, { local: true, alive: () => true }), 'unknown')
  assert.strictEqual(proven({ pid: 5 }, { local: true, alive: () => true }), 'yes')
})

test('readRoster reads the beats, bindings and machine from the hub state dir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-roster-'))
  try {
    fs.mkdirSync(path.join(dir, 'agents'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'bindings'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'machine.json'), JSON.stringify(M))
    fs.writeFileSync(path.join(dir, 'agents', 's1.json'), JSON.stringify(beat({ at: new Date().toISOString(), pid: process.pid, pidStart: null })))
    fs.writeFileSync(path.join(dir, 'agents', 's1.proc.json'), JSON.stringify({ pid: 1 }))
    fs.writeFileSync(path.join(dir, 'bindings', 's1.json'), JSON.stringify({ session: 's1', project: P, spec: 'feat-x' }))
    assert.strictEqual(machineIdOf(dir), 'mac')
    const r = readRoster({ hubDir: dir, project: P })
    assert.strictEqual(r.ok, true)
    assert.strictEqual(r.agents.length, 1)
    assert.strictEqual(r.agents[0].state, 'working') // this test's own pid runs
    assert.strictEqual(r.agents[0].spec, 'feat-x')
    // a hub dir with nothing in it is no agents, not a failure
    assert.deepStrictEqual(readRoster({ hubDir: path.join(dir, 'none'), project: P }), { ok: true, agents: [] })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('agentLine shows what a working agent is doing, and the age of one it cannot vouch for', () => {
  assert.match(agentLine({ session: 's1', name: 'SKS 1', state: 'working', spec: 'feat-x', tool: { name: 'Edit', target: 'a.js' } }), /SKS 1 +working +feat-x {2}Edit a\.js/)
  assert.match(agentLine({ session: 's1', name: null, state: 'cannot-tell', spec: null, ageMs: 120000 }), /s1 +cannot-tell +no spec {2}\(last beat 2m ago\)/)
})

// ── end to end: a real process, the real hook, a real exit ──────────────────

test('a session process that exits reads gone on the next check, with no SessionEnd', { skip: process.platform === 'win32' }, async () => {
  const { spawn } = require('node:child_process')
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-e2e-hub-'))
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-e2e-proj-'))
  const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'agent-beat.cjs')
  let fake = null
  try {
    fs.mkdirSync(path.join(proj, '.git'))
    fs.mkdirSync(path.join(proj, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(proj, 'specs', '.core', 'env.config.json'), JSON.stringify({ session: { title: 'agent' } }))
    // A stand-in for `claude`: a process that runs the hook through a shell,
    // as Claude Code does, then stays up until it is killed.
    const payload = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'e2e', cwd: proj })
    const script = `
      const { spawnSync } = require('node:child_process')
      spawnSync('/bin/sh', ['-c', ${JSON.stringify(`'${process.execPath}' '${HOOK}'`)}], { input: ${JSON.stringify(payload)}, env: { ...process.env } })
      process.stdout.write('beat\\n')
      setInterval(() => {}, 1000)
    `
    fake = spawn(process.execPath, ['-e', script], { env: { ...process.env, SKITTERSPEC_HUB_DIR: hub, CLAUDE_PROJECT_DIR: proj }, stdio: ['ignore', 'pipe', 'ignore'] })
    await new Promise((resolve, reject) => {
      fake.stdout.on('data', resolve)
      fake.on('exit', () => reject(new Error('the stand-in exited early')))
    })
    const written = JSON.parse(fs.readFileSync(path.join(hub, 'agents', 'e2e.json'), 'utf8'))
    if (written.pid === null) return // no ps here: the hook could not tell, and claimed nothing
    assert.strictEqual(written.pid, fake.pid)
    assert.strictEqual(written.repo, fs.realpathSync(proj) === proj ? proj : written.repo)
    const before = readRoster({ hubDir: hub, project: written.repo })
    assert.strictEqual(before.agents[0].state, 'working')
    fake.kill('SIGKILL')
    await new Promise((r) => fake.on('exit', r))
    fake = null
    const after = readRoster({ hubDir: hub, project: written.repo })
    assert.strictEqual(after.agents[0].state, 'gone')
  } finally {
    if (fake) fake.kill('SIGKILL')
    fs.rmSync(hub, { recursive: true, force: true })
    fs.rmSync(proj, { recursive: true, force: true })
  }
})
