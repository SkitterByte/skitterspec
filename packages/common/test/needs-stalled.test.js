'use strict'

// feat-run-stall-watchdog phase 2: a run that stopped early is a need, from
// the host's record (hosted) or from an idle bound tab, with Resume.

const { test } = require('node:test')
const assert = require('node:assert')

const { stalledOf, needsOf, formatNeeds, STALL_IDLE_MS, KINDS } = require('../src/env/needs.js')
const { handedBack, openRun } = require('../src/env/run.js')
const { stalledNeedHtml } = require('../src/hub/agentpage.js')
const { nextAction } = require('../src/env/nextaction.js')

const RUN = { active: true, startedAt: 'T1', stops: [] }
const idle = (ageMs, over = {}) => ({ session: 's-1', name: 'SKS 1', state: 'idle', ageMs, at: 'T8', ...over })

// ---- the run handing back ------------------------------------------------------

test('handedBack: a stop newer than the last pick-up stands; an older one is history', () => {
  assert.strictEqual(handedBack({ startedAt: 'T1', stops: [] }), false)
  assert.strictEqual(handedBack({ startedAt: 'T1', stops: [{ at: 'T3' }] }), true)
  assert.strictEqual(handedBack({ startedAt: 'T1', resumedAt: 'T5', stops: [{ at: 'T3' }] }), false)
  assert.strictEqual(handedBack({ startedAt: 'T1', resumedAt: 'T5', stops: [{ at: 'T3' }, { at: 'T7' }] }), true)
  assert.strictEqual(handedBack(null), false)
})

test('a resolve over an active run stamps when it was picked up again', () => {
  const again = openRun({ active: true, startedAt: 'T1', stops: [{ at: 'T3' }] }, { mode: 'auto', then: 'pause', maxFixAttempts: 3 }, { spec: 'feat-x', at: 'T5' })
  assert.strictEqual(again.resumedAt, 'T5')
  assert.strictEqual(handedBack(again), false)
})

// ---- the rule ----------------------------------------------------------------

test('hosted: a stalled session is the need, with the host\'s reason', () => {
  const n = stalledOf({ hosted: { state: 'stalled', endedAt: 'T9', stall: { reason: 'error: usage limit', at: 'T9', resumed: true } } })
  assert.deepStrictEqual(n, { source: 'hosted', since: 'T9', reason: 'error: usage limit', resuming: false })
})

test('hosted: a stall whose one resume is on its way says so', () => {
  const n = stalledOf({ hosted: { state: 'stalled', stall: { reason: 'x', at: 'T9', resumed: true } } })
  assert.strictEqual(n.resuming, true)
})

test('hosted: a failed session is the same need, with its error', () => {
  const n = stalledOf({ hosted: { state: 'failed', error: 'cannot run claude: not found', endedAt: 'T4' } })
  assert.deepStrictEqual(n, { source: 'hosted', since: 'T4', reason: 'cannot run claude: not found', failed: true })
})

test('tab: an idle bound agent past the threshold, with an active run and nothing owed', () => {
  const n = stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS)] })
  assert.strictEqual(n.source, 'tab')
  assert.strictEqual(n.session, 's-1')
  assert.strictEqual(n.name, 'SKS 1')
  assert.strictEqual(n.since, 'T8')
})

test('stays silent: under the threshold, owed, handed back, no run, an ended run', () => {
  assert.strictEqual(stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS - 1)] }), null)
  assert.strictEqual(stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS)], owed: true }), null)
  assert.strictEqual(stalledOf({ run: { ...RUN, stops: [{ at: 'T2' }] }, agents: [idle(STALL_IDLE_MS)] }), null)
  assert.strictEqual(stalledOf({ run: null, agents: [idle(STALL_IDLE_MS)] }), null)
  assert.strictEqual(stalledOf({ run: { ...RUN, active: false }, agents: [idle(STALL_IDLE_MS)] }), null)
})

test('stays silent: a working agent, a cannot-tell agent, a gone one, nobody at all', () => {
  assert.strictEqual(stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS), idle(0, { session: 's-2', state: 'working' })] }), null)
  assert.strictEqual(stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS, { state: 'cannot-tell' })] }), null)
  assert.strictEqual(stalledOf({ run: RUN, agents: [idle(STALL_IDLE_MS, { state: 'gone' })] }), null)
  assert.strictEqual(stalledOf({ run: RUN, agents: [] }), null)
})

test('stays silent: a hosted session that is working, queued or waiting hides the tab rule', () => {
  for (const state of ['working', 'queued', 'waiting']) {
    assert.strictEqual(stalledOf({ hosted: { state }, run: RUN, agents: [idle(STALL_IDLE_MS)] }), null)
  }
})

// ---- the need ------------------------------------------------------------------

test('needsOf: the stall is a need of kind stalled; with none read, nothing changes', () => {
  assert.ok(KINDS.includes('stalled'))
  const base = { spec: 'feat-x', guide: [] }
  assert.deepStrictEqual(needsOf(base).needs, [])
  assert.deepStrictEqual(needsOf({ ...base, stall: { hosted: null, run: null, agents: [] } }).needs, [])
  const got = needsOf({ ...base, stall: { hosted: null, run: RUN, agents: [idle(STALL_IDLE_MS)] } })
  assert.strictEqual(got.needs.length, 1)
  assert.strictEqual(got.needs[0].kind, 'stalled')
  assert.strictEqual(got.needs[0].id, 'stalled')
  assert.match(formatNeeds(got), /stopped early/)
})

test('needsOf: an open question is owed, so an idle tab is waiting, not stalled', () => {
  const questions = { store: { questions: [{ id: 'q1', text: 'which?', askedAt: 'T2', answer: null }] } }
  const got = needsOf({ spec: 'feat-x', guide: [], questions, stall: { hosted: null, run: RUN, agents: [idle(STALL_IDLE_MS)] } })
  assert.deepStrictEqual(got.needs.map((n) => n.kind), ['question'])
})

// ---- the card ------------------------------------------------------------------

const RESUME = { paired: true, spec: 'feat-x', messageAction: '/t/agent/p/SKS%201/message', driveAction: '/t/_drive/p' }

test('card: a tab is resumed by an inbox /spec-next; a hosted session by the resume verb', () => {
  const tab = stalledNeedHtml({ source: 'tab', reason: 'idle' }, { resume: RESUME })
  assert.match(tab, /action="\/t\/agent\/p\/SKS%201\/message"/)
  assert.match(tab, /name="text" value="\/spec-next"/)
  const hosted = stalledNeedHtml({ source: 'hosted', reason: 'error' }, { resume: RESUME })
  assert.match(hosted, /action="\/t\/_drive\/p"/)
  assert.match(hosted, /name="target" value="feat-x"/)
  assert.match(hosted, /name="verb" value="resume"/)
})

test('card: an unpaired device gets no Resume, only how to pair', () => {
  const html = stalledNeedHtml({ source: 'tab', reason: 'idle' }, { resume: { ...RESUME, paired: false } })
  assert.doesNotMatch(html, /<form/)
  assert.match(html, /host pair/)
  assert.doesNotMatch(stalledNeedHtml({ source: 'tab', reason: 'idle' }), /<form/)
})

test('card: a stall being resumed by the host offers no button', () => {
  assert.doesNotMatch(stalledNeedHtml({ source: 'hosted', reason: 'x', resuming: true }, { resume: RESUME }), /<form/)
})

test('card: the reason is escaped', () => {
  const html = stalledNeedHtml({ source: 'hosted', reason: '<script>alert(1)</script>' }, { resume: RESUME })
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /&lt;script&gt;/)
})

// ---- the board -----------------------------------------------------------------

const ROW = { spec: 'feat-x', bucket: 'in-progress', phases: [{ n: 1, done: true }, { n: 2, done: false }], passes: [], questions: [], gate: 'clear', dirty: 3, running: true }

test('board: a stalled run is its own row, ahead of "building"', () => {
  const n = nextAction({ ...ROW, stalled: 'the session went idle with phases left' })
  assert.strictEqual(n.verb, 'stalled')
  assert.match(n.state, /stopped early/)
  assert.strictEqual(n.command, '/spec-resume feat-x')
})

test('board stays silent: no stall read is the row it always was; an armed gate still comes first', () => {
  assert.strictEqual(nextAction(ROW).verb, 'building')
  assert.strictEqual(nextAction({ ...ROW, stalled: null }).verb, 'building')
  assert.strictEqual(nextAction({ ...ROW, gate: 'armed', stalled: 'x' }).verb, 'verdict')
})

// ---- whose host is read ---------------------------------------------------------

test('readStall: a host that names its own state dir is read there, not the project host', () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const { readStall } = require('../src/env/needs.js')
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'needs-host-')))
  try {
    const own = path.join(dir, 'sandbox-host')
    fs.mkdirSync(own, { recursive: true })
    fs.writeFileSync(path.join(own, 'sessions.json'), JSON.stringify({ 'feat-x': { state: 'stalled', stall: { reason: 'the turn ended', at: 'T9' } } }))
    const got = readStall(dir, {}, { folder: 'feat-x' }, { hostState: own })
    assert.strictEqual(got.hosted.state, 'stalled')
    assert.strictEqual(stalledOf({ ...got, owed: false }).source, 'hosted')
    // Stays silent: a named dir with no sessions file is no stall, never an error.
    assert.strictEqual(readStall(dir, {}, { folder: 'feat-x' }, { hostState: path.join(dir, 'none') }).hosted, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
