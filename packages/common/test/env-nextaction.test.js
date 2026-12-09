'use strict'

/**
 * `nextAction` — the one verb per spec behind the `next` column (spec
 * feat-epic-next). Pure: every input arrives already read, so each precedence
 * branch and each cannot-tell is pinned without a worktree. `readNextInputs`
 * is exercised against real sidecars in a temp dir.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { nextAction, epicNext, epicRows, actionText, readNextInputs, readPhases } = require('../src/env/nextaction.js')

const phases = (...done) => done.map((d, i) => ({ n: i + 1, done: d }))
const flying = (over = {}) => ({
  spec: 'feat-a',
  bucket: 'in-progress',
  phases: phases(true, false, false),
  gate: 'clear',
  passes: [],
  dirty: 0,
  syncWaits: [],
  ...over,
})

// ── precedence for an in-flight spec ─────────────────────────────────────────

test('a waiting pass comes first, even over an armed gate and a dirty tree', () => {
  const a = nextAction(flying({ passes: ['324199'], gate: 'armed', dirty: 4 }))
  assert.strictEqual(a.verb, 'claim')
  assert.strictEqual(a.command, '/spec-reviewed 324199')
})

test('two waiting passes name neither — the operator has the codes', () => {
  const a = nextAction(flying({ passes: ['111111', '222222'] }))
  assert.strictEqual(a.command, '/spec-reviewed <code>')
  assert.match(a.why, /111111, 222222/)
})

test('an armed gate is a verdict, ahead of the dirty tree the phase left', () => {
  const a = nextAction(flying({ gate: 'armed', dirty: 7 }))
  assert.strictEqual(a.verb, 'verdict')
  assert.match(a.state, /page waits/)
  assert.strictEqual(a.command, null)
})

test('dirty with no phase ended is building, and names no command', () => {
  const a = nextAction(flying({ dirty: 3 }))
  assert.strictEqual(a.verb, 'building')
  assert.strictEqual(a.command, null)
  assert.match(a.state, /3 files uncommitted/)
})

test('the next phase held by an unmet sync point says what it waits on', () => {
  const a = nextAction(flying({ syncWaits: [{ phase: 2, state: 'unmet', raw: 'feat-b phase 1' }] }))
  assert.strictEqual(a.verb, 'held')
  assert.match(a.why, /phase 2 waits on feat-b phase 1/)
  assert.strictEqual(a.command, null)
})

test('a sync point on a LATER phase does not hold this one', () => {
  const a = nextAction(flying({ syncWaits: [{ phase: 3, state: 'unmet', raw: 'feat-b' }] }))
  assert.strictEqual(a.verb, 'next')
  assert.strictEqual(a.why, 'phase 2')
})

test('every phase done and the tree clean is /spec-complete', () => {
  const a = nextAction(flying({ phases: phases(true, true, true) }))
  assert.strictEqual(a.verb, 'complete')
  assert.strictEqual(a.command, '/spec-complete')
})

test('otherwise it is /spec-next for the first unfinished phase', () => {
  const a = nextAction(flying({ phases: phases(true, false, true) }))
  assert.strictEqual(a.command, '/spec-next')
  assert.strictEqual(a.why, 'phase 2')
})

// ── backlog members ──────────────────────────────────────────────────────────

const waiting = (over = {}) => ({ spec: 'feat-t', bucket: 'backlog', waits: [], freeLanes: null, clashWith: [], ...over })

test('a ready member is /spec-start with its name', () => {
  const a = nextAction(waiting({ waits: [{ state: 'met', raw: 'feat-a' }] }))
  assert.strictEqual(a.verb, 'start')
  assert.strictEqual(a.command, '/spec-start feat-t')
  assert.strictEqual(a.why, null)
})

test('no free lane and a clash qualify the start without withholding it', () => {
  const a = nextAction(waiting({ freeLanes: 0, clashWith: ['feat-c'] }))
  assert.strictEqual(a.command, '/spec-start feat-t')
  assert.strictEqual(a.why, 'no free lane · clashes with feat-c')
})

test('a blocked member names its unmet waits and no command', () => {
  const a = nextAction(waiting({ waits: [{ state: 'unmet', raw: 'feat-pay phase 2' }, { state: 'met', raw: 'feat-x' }] }))
  assert.strictEqual(a.verb, 'blocked')
  assert.strictEqual(a.why, 'waits on feat-pay phase 2')
  assert.strictEqual(a.command, null)
})

test('complete and cancelled show nothing to do', () => {
  for (const bucket of ['complete', 'cancelled']) {
    const a = nextAction({ spec: 'feat-x', bucket })
    assert.strictEqual(a.verb, 'done')
    assert.strictEqual(a.command, null)
  }
})

// ── the epic's own row ───────────────────────────────────────────────────────

test('the epic row offers /spec-complete only once no member is open', () => {
  assert.strictEqual(epicNext('epic-x', [{ bucket: 'complete' }, { bucket: 'in-progress' }]), null)
  assert.strictEqual(epicNext('epic-x', [{ bucket: 'complete' }, { bucket: 'cancelled' }]).command, '/spec-complete epic-x')
})

test('an epic with no members invites no completion', () => {
  assert.strictEqual(epicNext('epic-x', []), null)
})

// ── cannot tell, never a verb ────────────────────────────────────────────────

test('an unreadable gate, pending store, tree or phase list is cannot-tell', () => {
  for (const over of [{ gate: 'unreadable' }, { passes: null }, { dirty: null }, { phases: null }, { bucket: null }]) {
    const a = nextAction(flying(over))
    assert.strictEqual(a.verb, 'cannot-tell', JSON.stringify(over))
    assert.strictEqual(a.command, null)
  }
})

test('a backlog wait that cannot be read is cannot-tell, not ready', () => {
  const a = nextAction(waiting({ waits: [{ state: 'cannot-tell', raw: 'feat-gone' }] }))
  assert.strictEqual(a.verb, 'cannot-tell')
  assert.strictEqual(a.command, null)
})

// ── stays silent on healthy, unusual input ───────────────────────────────────

test('review.required: false is silence — the rest of the precedence answers', () => {
  const a = nextAction(flying({ gate: 'off' }))
  assert.strictEqual(a.verb, 'next')
})

test('a spec with no phase files yet names no command', () => {
  const a = nextAction(flying({ phases: [] }))
  assert.strictEqual(a.verb, 'idle')
  assert.strictEqual(a.command, null)
})

test('a wait on a spec outside the epic, met, starts like any other', () => {
  const a = nextAction(waiting({ waits: [{ state: 'met', raw: 'chore-elsewhere' }] }))
  assert.strictEqual(a.verb, 'start')
})

// ── the disk half ────────────────────────────────────────────────────────────

function tmpTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nextaction-'))
  const dir = path.join(root, 'specs', 'in-progress', 'feat-a')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '00-overview.md'), '# A\n')
  fs.writeFileSync(path.join(dir, '01-one.md'), '# Phase 1 ✅\n\n> **Status:** Done\n')
  fs.writeFileSync(path.join(dir, '02-two.md'), '# Phase 2 🔄\n\n> **Status:** In progress\n')
  return root
}

test('readPhases reads done-ness off each phase file in its own copy', () => {
  const root = tmpTree()
  assert.deepStrictEqual(readPhases(root, 'in-progress', 'feat-a'), [
    { n: 1, done: true, cancelled: false },
    { n: 2, done: false, cancelled: false },
  ])
  assert.strictEqual(readPhases(root, 'backlog', 'feat-a'), null)
})

test('readNextInputs: an armed gate and a waiting pass, read off the sidecars', () => {
  const root = tmpTree()
  const out = path.join(root, '.spec-env', 'reviews', 'feat-a.html')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out.replace(/\.html$/, '.gate.json'), JSON.stringify({ version: 1, spec: 'feat-a', armed: true, phase: 2 }))
  fs.writeFileSync(out.replace(/\.html$/, '.pending.json'), JSON.stringify({ version: 1, spec: 'feat-a', passes: [{ code: '324199' }] }))
  const inputs = readNextInputs({ folder: 'feat-a', bucket: 'in-progress', worktree: root, outPath: out, required: true, git: () => '' })
  assert.strictEqual(inputs.gate, 'armed')
  assert.deepStrictEqual(inputs.passes, ['324199'])
  assert.strictEqual(inputs.dirty, 0)
})

test('readNextInputs: a corrupt gate is unreadable, but an opted-out project is off', () => {
  const root = tmpTree()
  const out = path.join(root, '.spec-env', 'reviews', 'feat-a.html')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out.replace(/\.html$/, '.gate.json'), '{not json')
  const base = { folder: 'feat-a', bucket: 'in-progress', worktree: root, outPath: out, git: () => '' }
  assert.strictEqual(readNextInputs({ ...base, required: true }).gate, 'unreadable')
  assert.strictEqual(readNextInputs({ ...base, required: false }).gate, 'off')
})

test('readNextInputs: git that cannot answer is an unknown tree, never a clean one', () => {
  const root = tmpTree()
  const out = path.join(root, '.spec-env', 'reviews', 'feat-a.html')
  const inputs = readNextInputs({ folder: 'feat-a', bucket: 'in-progress', worktree: root, outPath: out, required: true, git: () => null })
  assert.strictEqual(inputs.dirty, null)
  assert.strictEqual(inputs.gate, 'clear')
  assert.deepStrictEqual(inputs.passes, [])
})

// ── member rows and their words ──────────────────────────────────────────────

const status = (over = {}) => ({
  epic: 'epic-x',
  freeLanes: 1,
  members: [
    { spec: 'feat-a', bucket: 'in-progress', waits: [] },
    { spec: 'feat-c', bucket: 'backlog', waits: [] },
    { spec: 'feat-d', bucket: 'backlog', waits: [] },
  ],
  inFlight: [{ spec: 'feat-a' }],
  syncPoints: [],
  clashes: [{ specs: ['feat-a', 'feat-c'], paths: ['src/x.js'] }, { specs: ['feat-c', 'feat-d'], paths: ['src/y.js'] }],
  ...over,
})
const clean = { bucket: 'in-progress', phases: phases(true, false), gate: 'clear', passes: [], dirty: 0 }

test('epicRows: an in-flight member with no worktree here is cannot-tell, with no tab', () => {
  const { rows } = epicRows(status())
  assert.strictEqual(rows[0].next.verb, 'cannot-tell')
  assert.match(rows[0].next.why, /no worktree/)
  assert.strictEqual(rows[0].tab, null)
})

test('epicRows: a verdict carries the served link, and a clash names only members in flight', () => {
  const { rows } = epicRows(status(), {
    inputsFor: () => ({ ...clean, gate: 'armed' }),
    tabFor: () => 'repo-wt/a',
    linkFor: (spec) => `http://127.0.0.1:7760/t/${spec}`,
  })
  assert.strictEqual(rows[0].next.link, 'http://127.0.0.1:7760/t/feat-a')
  assert.strictEqual(rows[0].tab, 'repo-wt/a')
  assert.strictEqual(rows[1].next.why, 'clashes with feat-a')
  assert.strictEqual(rows[2].next.why, null)
})

test('actionText words each verb once, for every rendering', () => {
  assert.strictEqual(actionText(nextAction(flying())), '/spec-next — phase 2')
  assert.strictEqual(actionText({ verb: 'verdict', link: null }), 'verdict — /spec-diff in its tab')
  assert.strictEqual(actionText({ verb: 'verdict', link: 'http://x' }), 'verdict → http://x')
  assert.strictEqual(actionText(nextAction(flying({ dirty: 2 }))), 'building — nothing to run yet')
  assert.strictEqual(actionText({ verb: 'done', command: null, why: null }), '—')
})

test('readPhases: a ✅ phase whose proof is not passed is not done, so /spec-next', () => {
  const root = tmpTree()
  const dir = path.join(root, 'specs', 'in-progress', 'feat-a')
  fs.writeFileSync(path.join(dir, '02-two.md'), '# Phase 2 ✅\n\n> **Status:** Done\n\n## Proof\n\n**Hypothesis:** it works\n\n- [ ] Passed\n')
  const read = readPhases(root, 'in-progress', 'feat-a')
  assert.deepStrictEqual(read[1], { n: 2, done: false, cancelled: false })
  const a = nextAction(flying({ phases: read }))
  assert.strictEqual(a.command, '/spec-next')
  assert.strictEqual(a.why, 'phase 2')

  fs.writeFileSync(path.join(dir, '02-two.md'), '# Phase 2 ✅\n\n> **Status:** Done\n\n## Proof\n\n**Hypothesis:** it works\n\n- [x] Passed\n')
  assert.strictEqual(nextAction(flying({ phases: readPhases(root, 'in-progress', 'feat-a') })).command, '/spec-complete')
})

// ── waits: a parked spec is not `/spec-next` (feat-spec-board) ──────────────

const blocker = (over = {}) => ({ where: 'spec', text: 'Prod release carrying phase 2', kind: 'deploy', until: null, afterDays: null, check: null, state: 'waiting', ...over })

test('a waiting blocker is parked: no /spec-next, and the row says what it waits on', () => {
  const a = nextAction(flying({ blocker: blocker({ until: '2099-01-01' }) }))
  assert.strictEqual(a.verb, 'parked')
  assert.strictEqual(a.command, null)
  assert.match(a.why, /deploy: Prod release carrying phase 2 \(until 2099-01-01\)/)
})

test('a due blocker names /spec-resume and says what is due', () => {
  const a = nextAction(flying({ blocker: blocker({ state: 'due', where: 2 }) }))
  assert.strictEqual(a.verb, 'due')
  assert.strictEqual(a.command, '/spec-resume feat-a')
  assert.match(a.why, /^due: deploy: Prod release/)
  assert.strictEqual(a.state, 'phase 2 of 3', 'the next phase is named once, by the progress')
})

test('a parked or due wait carries the day it turns, its until before its check; a dateless one carries none', () => {
  assert.strictEqual(nextAction(flying({ blocker: blocker({ until: '2099-01-01' }) })).on, '2099-01-01')
  assert.strictEqual(nextAction(flying({ blocker: blocker({ state: 'due', until: '2026-12-05', check: '2026-12-01' }) })).on, '2026-12-05')
  assert.strictEqual(nextAction(flying({ blocker: blocker({ state: 'ask', check: '2026-12-09' }) })).on, '2026-12-09')
  assert.ok(!('on' in nextAction(flying({ blocker: blocker({ state: 'ask', afterDays: 5 }) }))), 'counting from an event that has not happened')
})

test('a blocker on a phase the progress does not name says which', () => {
  const a = nextAction(flying({ blocker: blocker({ where: 7 }) }))
  assert.strictEqual(a.state, 'phase 2 of 3 · phase 7')
})

test('an ask blocker asks whether the event happened', () => {
  const a = nextAction(flying({ blocker: blocker({ state: 'ask', afterDays: 5 }) }))
  assert.strictEqual(a.verb, 'ask')
  assert.strictEqual(a.command, '/spec-resume feat-a')
  assert.match(a.why, /has deploy: Prod release carrying phase 2 happened\?/)
})

test('an unreadable blocker is cannot-tell, never /spec-next', () => {
  const a = nextAction(flying({ blocker: null }))
  assert.strictEqual(a.verb, 'cannot-tell')
  assert.match(a.why, /Blocked on/)
})

test('stays silent: no blocker, or a caller that reads none, is still /spec-next', () => {
  assert.strictEqual(nextAction(flying({ blocker: false })).verb, 'next')
  assert.strictEqual(nextAction(flying()).verb, 'next')
})

test('a pass and a page still come before a parked line', () => {
  assert.strictEqual(nextAction(flying({ blocker: blocker(), passes: ['123456'] })).verb, 'claim')
  assert.strictEqual(nextAction(flying({ blocker: blocker(), gate: 'armed' })).verb, 'verdict')
})

test('an active autonomous run is running on a clean tree', () => {
  const a = nextAction(flying({ running: true }))
  assert.strictEqual(a.verb, 'building')
  assert.match(a.why, /autonomous run/)
})

// ── the disk half of waits ───────────────────────────────────────────────────

function parkedTree({ overview = '# A\n', one = '# Phase 1 ✅\n', two = '# Phase 2 🔄\n', three = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nextaction-wait-'))
  const dir = path.join(root, 'specs', 'in-progress', 'feat-a')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '00-overview.md'), overview)
  fs.writeFileSync(path.join(dir, '01-one.md'), one)
  fs.writeFileSync(path.join(dir, '02-two.md'), two)
  if (three) fs.writeFileSync(path.join(dir, '03-three.md'), three)
  return root
}
const inputsAt = (root, over = {}) =>
  readNextInputs({ folder: 'feat-a', bucket: 'in-progress', worktree: root, outPath: path.join(root, '.spec-env', 'reviews', 'feat-a.html'), required: true, git: () => '', today: '2026-12-04', ...over })

test('readNextInputs: the next phase\'s Blocked on: line, dated on today', () => {
  const root = parkedTree({ two: '# Phase 2 🔄\n\n> **Blocked on:** release: LSC release N (until 2026-12-01)\n' })
  const inputs = inputsAt(root)
  assert.strictEqual(inputs.blocker.where, 2)
  assert.strictEqual(inputs.blocker.kind, 'release')
  assert.strictEqual(inputs.blocker.state, 'due')
  assert.strictEqual(nextAction({ spec: 'feat-a', ...inputs }).verb, 'due')
})

test('stays silent: a spec blocked only on a later phase still says next', () => {
  const root = parkedTree({ three: '# Phase 3 ⬜\n\n> **Blocked on:** deploy: Prod (after 5d)\n' })
  const inputs = inputsAt(root)
  assert.strictEqual(inputs.blocker, false)
  assert.strictEqual(nextAction({ spec: 'feat-a', ...inputs }).verb, 'next')
})

test('stays silent: a done phase\'s stale Blocked on: line is ignored', () => {
  const root = parkedTree({ one: '# Phase 1 ✅\n\n> **Blocked on:** deploy: Test (until 2026-11-01)\n' })
  const inputs = inputsAt(root)
  assert.strictEqual(inputs.blocker, false)
  assert.strictEqual(nextAction({ spec: 'feat-a', ...inputs }).verb, 'next')
})

test('readNextInputs: a phase file that cannot be read leaves the blocker unknown', () => {
  const root = parkedTree()
  const io = {
    readdir: (d) => fs.readdirSync(d),
    readFile: (f) => {
      if (f.endsWith('02-two.md')) throw new Error('EACCES')
      return fs.readFileSync(f, 'utf8')
    },
  }
  assert.strictEqual(inputsAt(root, { io }).blocker, null)
})

test('readNextInputs: an active run is running; a stopped one, an ended one or none is not', () => {
  const root = parkedTree()
  const stateDir = path.join(root, '.spec-env')
  fs.mkdirSync(path.join(stateDir, 'runs'), { recursive: true })
  const write = (record) => fs.writeFileSync(path.join(stateDir, 'runs', 'feat-a.json'), JSON.stringify(record))
  assert.strictEqual(inputsAt(root, { stateDir }).running, false)
  write({ active: true, phases: [], stops: [] })
  assert.strictEqual(inputsAt(root, { stateDir }).running, true)
  write({ active: true, phases: [{ n: 1, at: '2026-12-04T10:00:00Z' }], stops: [{ phase: 2, at: '2026-12-04T11:00:00Z' }] })
  assert.strictEqual(inputsAt(root, { stateDir }).running, false)
  write({ active: true, phases: [{ n: 2, at: '2026-12-04T12:00:00Z' }], stops: [{ phase: 2, at: '2026-12-04T11:00:00Z' }] })
  assert.strictEqual(inputsAt(root, { stateDir }).running, true)
  write({ active: false, phases: [], stops: [] })
  assert.strictEqual(inputsAt(root, { stateDir }).running, false)
  fs.writeFileSync(path.join(stateDir, 'runs', 'feat-a.json'), '{nope')
  assert.strictEqual(inputsAt(root, { stateDir }).running, false)
})

// feat-spec-page-questions: an open question is the next thing, after a pass
// someone already sent; an unreadable store (null) is not counted and hides
// nothing behind it.
test('an open question comes after a waiting pass and before an armed gate', () => {
  const asked = nextAction(flying({ questions: [{ id: 'q1', text: 'Which group?' }], gate: 'armed' }))
  assert.strictEqual(asked.verb, 'answer')
  assert.strictEqual(asked.why, 'asked: Which group?')
  assert.match(asked.state, /1 question open/)
  assert.strictEqual(nextAction(flying({ questions: [{ id: 'q1', text: 'x' }], passes: ['123456'] })).verb, 'claim')
  assert.match(nextAction(flying({ questions: [{ id: 'q1', text: 'a' }, { id: 'q2', text: 'b' }] })).why, /2 questions are open/)
})

test('stays silent: no questions, and an unreadable store, leave the precedence as it was', () => {
  assert.strictEqual(nextAction(flying({ questions: [], gate: 'armed' })).verb, 'verdict')
  assert.strictEqual(nextAction(flying({ questions: null, gate: 'armed' })).verb, 'verdict')
})

test('readNextInputs reads the open questions, and null for an unreadable store', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-nextq-'))
  try {
    const ask = require('../src/env/ask.js')
    const out = path.join(dir, 'feat-a.html')
    const git = () => ''
    let store = ask.addQuestion(ask.emptyQuestions('feat-a'), ask.validateQuestion({ text: 'Go?', options: ['y'] }).question, { at: new Date().toISOString() }).store
    store = ask.addQuestion(store, ask.validateQuestion({ text: 'Done?', options: ['y'] }).question, { at: new Date().toISOString() }).store
    store = ask.answerQuestion(store, { id: 'q2', option: 'y', at: new Date().toISOString() }).store
    ask.writeQuestions(out, store)
    assert.deepStrictEqual(readNextInputs({ folder: 'feat-a', bucket: null, worktree: dir, outPath: out, git }).questions, [{ id: 'q1', text: 'Go?', options: [{ value: 'y', label: 'y' }], free: false }], 'what the hub needs to answer it in place')
    fs.writeFileSync(ask.questionsPath(out), 'nope')
    assert.strictEqual(readNextInputs({ folder: 'feat-a', bucket: null, worktree: dir, outPath: out, git }).questions, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── the verdicts a hub row may send (feat-hub-verdicts) ─────────────────────

const { hubVerdicts } = require('../src/env/nextaction.js')

const offered = (page, over = {}) => {
  const inputs = flying({ gate: 'armed', page, ...over })
  return hubVerdicts(nextAction(inputs), inputs)
}

test('hubVerdicts: a page with nothing open offers Commit, and Commit & Continue while a phase is left', () => {
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons: null }), ['commit', 'commit-continue'])
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons: 'committing' }), ['commit', 'commit-continue'])
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 3, buttons: null }, { phases: phases(true, true, true) }), ['commit'], 'nothing left to continue to')
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons: 'manual' }), ['commit'])
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons: 'fix' }), ['commit'])
})

test('hubVerdicts stays silent: open notes, unreadable notes, another button set, or no verdict owed', () => {
  assert.deepStrictEqual(offered({ openNotes: 2, phase: 1, buttons: null }), [], 'a page carrying a comment needs reading')
  assert.deepStrictEqual(offered({ openNotes: null, phase: 1, buttons: null }), [], 'notes that would not parse are cannot-tell')
  for (const buttons of ['midrun', 'authoring', 'snapshot', 'final', 'refresh', 'nospec']) {
    assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons }), [], buttons)
  }
  assert.deepStrictEqual(offered({ openNotes: 0, phase: 1, buttons: null }, { passes: ['324199'] }), [], 'a pass already waits: the row is a pick-up')
  assert.deepStrictEqual(offered(null), [])
  const clear = flying()
  assert.deepStrictEqual(hubVerdicts(nextAction(clear), clear), [])
})

test('readNextInputs: an armed gate reads its page\'s open notes, phase and button set', () => {
  const root = tmpTree()
  const out = path.join(root, '.spec-env', 'reviews', 'feat-a.html')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out.replace(/\.html$/, '.gate.json'), JSON.stringify({ version: 1, spec: 'feat-a', armed: true, phase: '2' }))
  fs.writeFileSync(out.replace(/\.html$/, '.notes.json'), JSON.stringify({ version: 1, spec: 'feat-a', comments: [{ id: 'c1', file: 'a.js', note: 'why?' }, { id: 'c2', file: 'b.js', note: 'ok', resolved: true }] }))
  fs.writeFileSync(out.replace(/\.html$/, '.render.json'), JSON.stringify({ spec: 'feat-a', buttons: 'manual' }))
  const base = { folder: 'feat-a', bucket: 'in-progress', worktree: root, outPath: out, required: true, git: () => '' }
  assert.deepStrictEqual(readNextInputs(base).page, { openNotes: 1, phase: 2, buttons: 'manual' })
  fs.writeFileSync(out.replace(/\.html$/, '.notes.json'), '{not json')
  assert.strictEqual(readNextInputs(base).page.openNotes, null)
  fs.writeFileSync(out.replace(/\.html$/, '.gate.json'), JSON.stringify({ version: 1, spec: 'feat-a', armed: false }))
  assert.strictEqual(readNextInputs(base).page, null, 'nothing is read where no verdict is owed')
})

// ── bug-steps-not-needs-you ──────────────────────────────────────────────────
// Seen 2026-12-09 on feat-hub-address phase 3: /spec-next stopped at its
// manual steps and posted a turn whose current item was the steps, but the
// board filed the row under Running as "building — nothing to run yet". A
// manual-steps stop never arms the gate and always leaves the phase's code
// uncommitted, so the dirty tree won before the turn was ever read.
const stepsTurn = (type = 'steps') => ({ turn: 6, current: { id: 'p3s1', type, title: 'Scan the code' }, more: 0, status: null })

test('a turn waiting on the person\'s steps is Needs you, even with a dirty tree', () => {
  const { groupOf, actionTypeOf } = require('../src/env/inflight.js')
  const a = nextAction(flying({ dirty: 14, turn: stepsTurn() }))
  assert.strictEqual(a.verb, 'steps')
  assert.match(a.state, /phase 2 of 3/)
  const row = { found: true, bucket: 'in-progress', next: a }
  assert.strictEqual(groupOf(row), 'needsYou')
  assert.strictEqual(actionTypeOf(row), 'steps')
})

test('a turn waiting on a proof is Needs you too', () => {
  const a = nextAction(flying({ dirty: 3, turn: stepsTurn('proof') }))
  assert.strictEqual(a.verb, 'steps')
})

// STAYS SILENT: a turn whose current item is the review, or no turn at all,
// leaves a dirty tree reading as building, as it always did.
test('a dirty tree with no turn waiting on steps is still building', () => {
  assert.strictEqual(nextAction(flying({ dirty: 4 })).verb, 'building')
  assert.strictEqual(nextAction(flying({ dirty: 4, turn: stepsTurn('review') })).verb, 'building')
  assert.strictEqual(nextAction(flying({ dirty: 4, turn: { turn: 2, current: null, more: 0, status: null } })).verb, 'building')
})

// An answer in flight still outranks it: the reader has done their part.
test('a steps answer already sent reads as reading, not steps', () => {
  const t = { ...stepsTurn(), status: { state: 'sent' } }
  assert.strictEqual(nextAction(flying({ dirty: 4, turn: t })).verb, 'reading')
})

test('a steps row says in words that it waits on the person', () => {
  const { sentenceOf } = require('../src/env/inflight.js')
  const a = nextAction(flying({ dirty: 2, turn: stepsTurn() }))
  assert.strictEqual(sentenceOf({ found: true, bucket: 'in-progress', next: a }), 'Phase 2 of 3 waits on steps only you can do.')
})
