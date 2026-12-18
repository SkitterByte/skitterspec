'use strict'

/**
 * Autonomous runs (feat-autonomous-run): mode/ending precedence and the run
 * record's pure transitions.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const {
  parseRunHeader,
  resolveRun,
  openRun,
  currentPhase,
  recordPhase,
  recordStop,
  recordCompaction,
  endRun,
  compactionSummary,
  switchMode,
  firstUnfinishedPhase,
  readUserDefault,
  writeUserDefault,
} = require('../src/env/run.js')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { mergeConfig, defaultConfig } = (() => {
  const c = require('../src/env/config.js')
  return { mergeConfig: c.mergeConfig, defaultConfig: () => c.loadEnvConfig('/nonexistent-skitterspec-dir').config }
})()

const cfg = (auto) => ({ auto: { default: 'supervised', then: 'pause', maxFixAttempts: 3, ...auto } })

test('the Run: header reads auto and supervised, case-insensitively', () => {
  assert.strictEqual(parseRunHeader('# X\n\n> **Run:** auto\n'), 'auto')
  assert.strictEqual(parseRunHeader('> **Run:** Supervised'), 'supervised')
})

test('a Run: header that is not a mode is cannot-tell, never a mode', () => {
  assert.strictEqual(parseRunHeader('> **Run:** autoo'), null)
  assert.strictEqual(parseRunHeader('> **Run:** auto please'), null)
  assert.strictEqual(parseRunHeader('> **Run:**'), null)
  assert.strictEqual(parseRunHeader('# no header here'), null)
})

test('nothing anywhere resolves to supervised and pause — today, unchanged', () => {
  const r = resolveRun({ config: cfg() })
  assert.deepStrictEqual([r.mode, r.modeFrom, r.then, r.thenFrom, r.maxFixAttempts], ['supervised', 'default', 'pause', 'default', 3])
})

test('precedence: flag > active run > header > config', () => {
  const config = cfg({ default: 'auto', then: 'push' })
  assert.deepStrictEqual(pick(resolveRun({ config })), ['auto', 'config', 'push', 'config'])
  assert.deepStrictEqual(pick(resolveRun({ config, header: 'supervised' })), ['supervised', 'header', 'push', 'config'])
  const active = { active: true, mode: 'auto', then: 'pr' }
  assert.deepStrictEqual(pick(resolveRun({ config, header: 'supervised', active })), ['auto', 'run', 'pr', 'run'])
  assert.deepStrictEqual(
    pick(resolveRun({ config, header: 'auto', active, flags: { supervised: true, then: 'pause' } })),
    ['supervised', 'flag', 'pause', 'flag'],
  )
})

test('an ended run does not speak for the next one', () => {
  const r = resolveRun({ config: cfg(), active: { active: false, mode: 'auto', then: 'pr' } })
  assert.deepStrictEqual(pick(r), ['supervised', 'default', 'pause', 'default'])
})

test('contradictory or unknown flags refuse rather than guess', () => {
  assert.strictEqual(resolveRun({ flags: { auto: true, supervised: true } }).ok, false)
  assert.match(resolveRun({ flags: { then: 'merge' } }).reason, /not an ending/)
})

test('config: auto merges its keys and drops bad values to the default', () => {
  const base = defaultConfig()
  assert.deepStrictEqual(base.auto, { default: 'supervised', then: 'pause', maxFixAttempts: 3, selfCheckTimeoutMs: 120000, gate: 'blocking' })
  const good = mergeConfig(defaultConfig(), { auto: { default: 'auto', then: 'pr', maxFixAttempts: 5, selfCheckTimeoutMs: 9000, gate: 'off' } })
  assert.deepStrictEqual(good.auto, { default: 'auto', then: 'pr', maxFixAttempts: 5, selfCheckTimeoutMs: 9000, gate: 'off' })
  // A typo in `gate` leaves the guard ON: only a literal "off" turns it off.
  const bad = mergeConfig(defaultConfig(), { auto: { default: 'Auto', then: 'merge', maxFixAttempts: -1, selfCheckTimeoutMs: 0, gate: 'Off' } })
  assert.deepStrictEqual(bad.auto, { default: 'supervised', then: 'pause', maxFixAttempts: 3, selfCheckTimeoutMs: 120000, gate: 'blocking' })
})

test('the record: open, phases, stop, compaction, end', () => {
  const resolved = { mode: 'auto', then: 'pause', maxFixAttempts: 3 }
  let r = openRun(null, resolved, { spec: 'feat-x', at: 't0', startPhase: '2' })
  assert.strictEqual(r.active, true)
  assert.strictEqual(currentPhase(r), 2)
  r = recordCompaction(r, { at: 't1' })
  r = recordPhase(r, { n: 2, commit: 'abc', at: 't2' }).record
  assert.strictEqual(currentPhase(r), 3)
  r = recordStop(r, { reason: 'red after 3', at: 't3' })
  assert.deepStrictEqual(r.stops, [{ phase: 3, reason: 'red after 3', at: 't3' }])
  r = recordCompaction(r, { at: 't4' })
  r = recordCompaction(r, { at: 't5' })
  assert.strictEqual(compactionSummary(r), 'compacted 3×, during phases 2 and 3')
  r = endRun(r, { at: 't6' })
  assert.deepStrictEqual([r.active, r.outcome, r.endedAt], [false, 'pause', 't6'])
})

test('reopening an active run keeps its history', () => {
  const resolved = { mode: 'auto', then: 'pause', maxFixAttempts: 3 }
  let r = openRun(null, resolved, { spec: 'feat-x', at: 't0' })
  r = recordPhase(r, { n: 1, at: 't1' }).record
  const again = openRun(r, { ...resolved, then: 'pr' }, { spec: 'feat-x', at: 't2' })
  assert.strictEqual(again.phases.length, 1)
  assert.strictEqual(again.then, 'pr')
  assert.strictEqual(again.startedAt, 't0')
})

test('a phase that is not a number is refused, and a re-recorded phase replaces itself', () => {
  const r = openRun(null, { mode: 'auto', then: 'pause', maxFixAttempts: 3 }, { spec: 'x', at: 't' })
  assert.strictEqual(recordPhase(r, { n: 'two', at: 't' }).ok, false)
  const twice = recordPhase(recordPhase(r, { n: 1, commit: 'a', at: 't' }).record, { n: 1, commit: 'b', at: 't' }).record
  assert.deepStrictEqual(twice.phases.map((p) => p.commit), ['b'])
})

test('no compactions says nothing', () => {
  assert.strictEqual(compactionSummary({ compactions: [] }), '')
  assert.strictEqual(compactionSummary(null), '')
})

test('the person\'s default sits between the header and config (feat-spec-auto-command)', () => {
  const config = cfg({ default: 'supervised', then: 'push' })
  const user = { mode: 'auto', then: 'pr' }
  assert.deepStrictEqual(pick(resolveRun({ config, user })), ['auto', 'user', 'pr', 'user'])
  assert.deepStrictEqual(pick(resolveRun({ config, user, header: 'supervised' })), ['supervised', 'header', 'pr', 'user'])
  const active = { active: true, mode: 'supervised', then: 'pause' }
  assert.deepStrictEqual(pick(resolveRun({ config, user, active })), ['supervised', 'run', 'pause', 'run'])
  assert.deepStrictEqual(pick(resolveRun({ config, user, flags: { supervised: true } })), ['supervised', 'flag', 'pr', 'user'])
})

test('no switch and no default resolves exactly as before', () => {
  for (const user of [null, {}, { mode: 'nonsense' }]) {
    assert.deepStrictEqual(pick(resolveRun({ config: cfg(), user })), ['supervised', 'default', 'pause', 'default'])
  }
})

test('switchMode: off keeps the run active and logs the switch', () => {
  let r = openRun(null, { mode: 'auto', then: 'push', maxFixAttempts: 3 }, { spec: 'feat-x', at: 't0' })
  r = recordPhase(r, { n: 1, at: 't1' }).record
  const off = switchMode(r, { mode: 'supervised', at: 't2', via: 'page' })
  assert.strictEqual(off.ok, true)
  assert.strictEqual(off.opened, false)
  assert.deepStrictEqual([off.record.active, off.record.mode, off.record.then], [true, 'supervised', 'push'])
  assert.deepStrictEqual(off.record.switches, [{ at: 't2', mode: 'supervised', phase: 2, via: 'page' }])
  assert.strictEqual(off.record.phases.length, 1)
  const on = switchMode(off.record, { mode: 'auto', then: 'pr', at: 't3' })
  assert.deepStrictEqual([on.record.mode, on.record.then, on.record.switches.length], ['auto', 'pr', 2])
})

test('switchMode: with no active record it opens one at the given phase', () => {
  const ended = { active: false, mode: 'auto', spec: 'feat-x' }
  const r = switchMode(ended, { mode: 'supervised', at: 't', spec: 'feat-x', startPhase: 3 })
  assert.deepStrictEqual([r.opened, r.record.active, r.record.mode, r.record.startPhase, currentPhase(r.record)], [true, true, 'supervised', 3, 3])
  assert.strictEqual(r.record.switches[0].via, 'command')
})

test('switchMode refuses a word that is not a mode or an ending', () => {
  assert.strictEqual(switchMode(null, { mode: 'on', at: 't' }).ok, false)
  assert.match(switchMode(null, { mode: 'auto', then: 'merge', at: 't' }).reason, /not an ending/)
})

test('firstUnfinishedPhase skips done and cancelled, and cannot-tell is null', () => {
  const phases = [
    { file: '01-a.md', content: '# Phase 1 — a ✅\n' },
    { file: '02-b.md', content: '# Phase 2 — b ➖\n' },
    { file: '03-c.md', content: '# Phase 3 — c 🔄\n' },
    { file: '04-d.md', content: '# Phase 4 — d ⬜\n' },
  ]
  assert.strictEqual(firstUnfinishedPhase(phases), 3)
  assert.strictEqual(firstUnfinishedPhase(phases.slice(0, 2)), null)
  assert.strictEqual(firstUnfinishedPhase([]), null)
})

test('the default file: absent, written, and corrupt is cannot-tell', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-auto-'))
  assert.deepStrictEqual(readUserDefault(dir), { value: null, corrupt: false })
  writeUserDefault(dir, { mode: 'auto', then: 'pr' })
  assert.deepStrictEqual(readUserDefault(dir), { value: { mode: 'auto', then: 'pr' }, corrupt: false })
  fs.writeFileSync(path.join(dir, 'auto.json'), '{nope')
  assert.deepStrictEqual(readUserDefault(dir), { value: null, corrupt: true })
})

function pick(r) {
  return [r.mode, r.modeFrom, r.then, r.thenFrom]
}

// feat-auto-by-default: this repo sets auto.default, so a spec with no Run:
// header runs auto here, and a supervised header still wins.
test('this repo\'s own config resolves a header-less spec to auto, and Run: supervised still stops', () => {
  const c = require('../src/env/config.js')
  const config = c.loadEnvConfig(path.join(__dirname, '..', '..', '..')).config
  assert.deepStrictEqual(pick(resolveRun({ config })).slice(0, 2), ['auto', 'config'])
  assert.deepStrictEqual(pick(resolveRun({ config, header: 'supervised' })).slice(0, 2), ['supervised', 'header'])
})
