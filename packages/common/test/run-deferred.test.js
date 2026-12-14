'use strict'

// feat-run-self-checks phase 2: an auto run commits a phase with its manual
// steps open, the record says so, `run status` lists them, and a spec with
// every phase built but a step open never reads as finished.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { recordPhase } = require('../src/env/run.js')
const { nextAction } = require('../src/env/nextaction.js')

const CLI = path.join(__dirname, '..', 'bin', 'skitterspec.js')

test('record: a phase committed with steps open says so, and an ordinary one does not', () => {
  const a = recordPhase({ phases: [] }, { n: 1, commit: 'abc', stepsOpen: true, at: 'T1' }).record
  assert.deepStrictEqual(a.phases, [{ n: 1, commit: 'abc', snapshot: null, stepsOpen: true, at: 'T1' }])
  const b = recordPhase(a, { n: 2, commit: 'def', at: 'T2' }).record
  assert.strictEqual('stepsOpen' in b.phases[1], false)
})

const BASE = { spec: 'feat-x', bucket: 'in-progress', gate: 'clear', passes: [], questions: [], turn: null, dirty: 0, running: false, blocker: undefined, page: null }
const ALL_DONE = [{ n: 1, done: true, cancelled: false }, { n: 2, done: true, cancelled: false }]

test('board: every phase built with a step open is steps, never complete', () => {
  const a = nextAction({ ...BASE, phases: ALL_DONE, stepsOpen: 2 })
  assert.strictEqual(a.verb, 'steps')
  assert.strictEqual(a.state, '2 of 2 ✅ · 2 steps open')
  assert.strictEqual(a.command, null)
})

test('board stays silent: no open steps, and a count that could not be read, are complete as before', () => {
  for (const stepsOpen of [0, null, undefined]) {
    const a = nextAction({ ...BASE, phases: ALL_DONE, stepsOpen })
    assert.strictEqual(a.verb, 'complete', String(stepsOpen))
  }
})

test('board stays silent: open steps in a spec with phases left do not ask for anything yet', () => {
  const a = nextAction({ ...BASE, phases: [{ n: 1, done: true, cancelled: false }, { n: 2, done: false, cancelled: false }], stepsOpen: 3 })
  assert.strictEqual(a.verb, 'next')
})

// ---- the verb: phase 1 of 2 has manual steps, and the run carries on ------------

const F = '```'
const P1 = `# Phase 1 — First ✅\n\n> Spec: [00-overview.md](00-overview.md) · **Status:** Done · steps open\n\n## Tasks\n\n- [x] Build it\n\n## Manual steps\n\n- [ ] Look at it on a phone\n  - Why a person: a real screen\n\n- [ ] Sign it off\n  - Why a person: a judgement\n  - Blocks: phase 3\n`
const P2 = `# Phase 2 — Second ⬜\n\n> Spec: [00-overview.md](00-overview.md) · **Status:** Not started\n\n## Tasks\n\n- [ ] Build it\n`
const P3 = `# Phase 3 — Third ⬜\n\n> Spec: [00-overview.md](00-overview.md) · **Status:** Not started\n\n## Tasks\n\n- [ ] Build it\n`

function repo() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'run-deferred-')))
  const specDir = path.join(root, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Type:** Feature\n> **Run:** auto\n')
  fs.writeFileSync(path.join(specDir, '01-first.md'), P1)
  fs.writeFileSync(path.join(specDir, '02-second.md'), P2)
  fs.writeFileSync(path.join(specDir, '03-third.md'), P3)
  fs.mkdirSync(path.join(root, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(root, 'specs', '.core', 'env.config.json'), JSON.stringify({ mode: 'checkout' }))
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.invalid')
  git('config', 'user.name', 'T')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  const run = (...a) => {
    const r = spawnSync(process.execPath, [CLI, 'spec-env', 'run', ...a, '--json'], { cwd: root, encoding: 'utf8' })
    return { ...r, json: r.stdout ? JSON.parse(r.stdout) : null }
  }
  return { root, specDir, run, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('a run with manual steps in phase 1 records it, carries on, and lists the steps', () => {
  const f = repo()
  try {
    assert.strictEqual(f.run('resolve', 'feat-x', '--phase', '1').json.mode, 'auto')
    assert.strictEqual(f.run('phase', 'feat-x', '1', '--commit', 'aaa1111', '--steps-open').json.ok, true)
    let st = f.run('status', 'feat-x').json
    assert.strictEqual(st.record.active, true, 'the run did not stop')
    assert.strictEqual(st.record.phases[0].stepsOpen, true)
    assert.deepStrictEqual(st.deferred.map((s) => [s.phase, s.n, s.text]), [[1, 1, 'Look at it on a phone'], [1, 2, 'Sign it off']])
    assert.deepStrictEqual(st.blocking, [], 'phase 2 is next, and nothing blocks it')

    assert.strictEqual(f.run('phase', 'feat-x', '2', '--commit', 'bbb2222').json.ok, true)
    st = f.run('status', 'feat-x').json
    assert.deepStrictEqual(st.blocking.map((s) => s.text), ['Sign it off'], 'phase 3 is next, and one step blocks it')
    assert.strictEqual(st.deferred.length, 2, 'listed once, from one place')
  } finally {
    f.cleanup()
  }
})

test('stays silent: a ticked blocking step blocks nothing', () => {
  const f = repo()
  try {
    fs.writeFileSync(path.join(f.specDir, '01-first.md'), P1.replace('- [ ] Sign it off', '- [x] Sign it off'))
    f.run('resolve', 'feat-x', '--phase', '1')
    f.run('phase', 'feat-x', '1', '--commit', 'aaa1111', '--steps-open')
    f.run('phase', 'feat-x', '2', '--commit', 'bbb2222')
    const st = f.run('status', 'feat-x').json
    assert.deepStrictEqual(st.blocking, [])
    assert.strictEqual(st.deferred.length, 1)
  } finally {
    f.cleanup()
  }
})
