'use strict'

/**
 * `collectInFlight` / `formatInFlight` — the rows behind `skitterspec status`.
 * Pure: the reader is injected, so every shape is pinned without a worktree.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { collectInFlight, formatInFlight, detailOf, isInFlight } = require('../src/env/inflight.js')

const DIR = '/repo'
const found = (bucket, over = {}) => ({
  found: true,
  bucket,
  legacy: false,
  phasesDone: 1,
  phasesTotal: 3,
  currentPhase: 2,
  status: null,
  developer: null,
  ...over,
})

// `there[folder]` is the worktree's reading; `here[folder]` this checkout's.
function reader(there, here) {
  return (root, folder) => {
    const table = root === DIR ? here : there
    return table[folder] || { found: false, reason: `no spec named ${folder} under specs/` }
  }
}

const P = (folder, specless = false) => ({ folder, wt: `/wt/${folder}`, specless })

test('a pull-era spec: bucket and progress, no headers, nothing marked unknown', () => {
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('feat-a')],
    read: reader({ 'feat-a': found('in-progress') }, { 'feat-a': found('backlog') }),
  })
  assert.strictEqual(detailOf(rows[0]), 'in-progress · 1 of 3 phases done, phase 2 in progress')
  assert.doesNotMatch(formatInFlight(rows, { dir: DIR }), /unknown/)
})

test('a spec that still carries legacy headers shows them after the bucket', () => {
  const row = { ...found('in-progress', { status: 'In Progress — Phase 2', developer: 'Jane Dev' }) }
  assert.strictEqual(detailOf(row), 'in-progress · 1 of 3 phases done, phase 2 in progress · In Progress — Phase 2 · Jane Dev')
})

test('two specs at different phases are both listed, with their worktree paths', () => {
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('feat-a'), P('feat-b')],
    read: reader(
      { 'feat-a': found('in-progress'), 'feat-b': found('in-progress', { phasesDone: 0, phasesTotal: 1, currentPhase: 1 }) },
      { 'feat-a': found('backlog'), 'feat-b': found('backlog') },
    ),
  })
  const out = formatInFlight(rows, { dir: DIR })
  assert.match(out, /^2 specs in flight$/m)
  assert.match(out, /feat-a\s+in-progress · 1 of 3 phases done, phase 2 in progress/)
  assert.match(out, /feat-b\s+in-progress · 0 of 1 phases done, phase 1 in progress/)
  assert.match(out, /\.\.[\\/]wt[\\/]feat-a/)
})

test('a /no-spec record is listed as (no spec), never read, never unknown', () => {
  let reads = 0
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('docs-catch-up', true)],
    read: () => {
      reads++
      return { found: false, reason: 'x' }
    },
  })
  assert.strictEqual(reads, 0)
  const out = formatInFlight(rows, { dir: DIR })
  assert.match(out, /docs-catch-up\s+\(no spec\)/)
  assert.match(out, /^no specs in flight$/m)
  assert.doesNotMatch(out, /unknown|differently/)
})

test('an unreadable worktree copy is listed as status unknown, not dropped', () => {
  const rows = collectInFlight({ dir: DIR, provisioned: [P('feat-a')], read: reader({}, {}) })
  const out = formatInFlight(rows, { dir: DIR })
  assert.match(out, /feat-a\s+status unknown — no spec named feat-a/)
  assert.strictEqual(isInFlight(rows[0]), true, 'cannot tell counts as in flight')
  assert.doesNotMatch(out, /differently/, 'an unread copy is never called a disagreement')
})

test('a finished spec with a worktree left behind is listed but not counted', () => {
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('feat-done'), P('feat-a')],
    read: reader(
      { 'feat-done': found('complete'), 'feat-a': found('in-progress') },
      { 'feat-done': found('complete'), 'feat-a': found('in-progress') },
    ),
  })
  const out = formatInFlight(rows, { dir: DIR })
  assert.match(out, /^1 spec in flight$/m)
  assert.match(out, /feat-done\s+complete/)
})

test('the closing line names how many read differently, and only those', () => {
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('feat-a'), P('feat-b')],
    read: reader(
      { 'feat-a': found('in-progress'), 'feat-b': found('in-progress') },
      { 'feat-a': found('backlog'), 'feat-b': found('in-progress') },
    ),
  })
  assert.match(formatInFlight(rows, { dir: DIR }), /On this branch 1 of these reads differently — a spec's bucket moves on its own branch\./)
})

test('a spec absent from this checkout altogether reads differently', () => {
  const rows = collectInFlight({ dir: DIR, provisioned: [P('feat-a')], read: reader({ 'feat-a': found('in-progress') }, {}) })
  assert.strictEqual(rows[0].here, null)
  assert.match(formatInFlight(rows, { dir: DIR }), /1 of these reads differently/)
})

test('stays silent: worktrees that all agree with this checkout get no closing line', () => {
  const rows = collectInFlight({
    dir: DIR,
    provisioned: [P('feat-a')],
    read: reader({ 'feat-a': found('in-progress') }, { 'feat-a': found('in-progress') }),
  })
  assert.doesNotMatch(formatInFlight(rows, { dir: DIR }), /differently/)
})

test('stays silent: nothing provisioned is a plain answer, not a finding', () => {
  assert.strictEqual(formatInFlight([], { dir: DIR }), 'no specs in flight\n')
})

test('a spec with no countable phases says nothing about phases', () => {
  const row = found('backlog', { phasesDone: null, phasesTotal: null, currentPhase: null })
  assert.strictEqual(detailOf(row), 'backlog')
})

// ── the board (feat-spec-board) ──────────────────────────────────────────────

const { groupOf, boardGroups, formatBoard } = require('../src/env/inflight.js')

const row = (spec, verb, over = {}) => ({
  spec,
  worktree: `/wt/${spec}`,
  specless: false,
  ...found('in-progress'),
  next: verb ? { verb, state: 'phase 2 of 3', command: null, link: null, why: `${verb} why` } : undefined,
  ...over,
})

test('groupOf maps every verb to exactly one group (Decision 4, feat-hub-restyle decision 5)', () => {
  const table = {
    needsYou: ['claim', 'verdict', 'complete', 'next', 'ask', 'due', 'idle', 'cannot-tell'],
    running: ['building'],
    parked: ['held', 'parked'],
    backlog: ['start', 'blocked'],
    done: ['done'],
  }
  for (const [group, verbs] of Object.entries(table)) {
    for (const v of verbs) assert.strictEqual(groupOf(row('feat-x', v)), group, v)
  }
})

test('groupOf: an unreadable copy or an unknown verb is listed under Needs you, never dropped', () => {
  assert.strictEqual(groupOf({ spec: 'feat-x', found: false, reason: 'nope', specless: false }), 'needsYou')
  assert.strictEqual(groupOf(row('feat-x', 'some-new-verb')), 'needsYou')
  assert.strictEqual(groupOf({ spec: 'chore-x', specless: true }), 'running')
})

test('boardGroups puts every row in exactly one group', () => {
  const rows = [row('a', 'next'), row('b', 'building'), row('c', 'parked'), row('d', 'cannot-tell'), { spec: 'e', specless: true }]
  const groups = boardGroups(rows)
  const all = Object.values(groups).flat()
  assert.strictEqual(all.length, rows.length)
  assert.deepStrictEqual(new Set(all.map((r) => r.spec)), new Set(rows.map((r) => r.spec)))
})

test('formatBoard: headings in order, empty groups omitted, cannot-tell under its own sub-line', () => {
  const text = formatBoard([row('feat-new', 'start', { bucket: 'backlog' }), row('feat-park', 'parked'), row('feat-go', 'next'), row('feat-odd', 'cannot-tell'), row('feat-run', 'building')])
  const lines = text.trimEnd().split('\n')
  assert.deepStrictEqual(
    lines.filter((l) => !l.startsWith(' ')),
    ['Needs you', 'Running', 'Parked', 'Backlog'],
  )
  assert.ok(!text.includes('Done today'))
  const sub = lines.indexOf('  cannot tell')
  assert.ok(sub > lines.findIndex((l) => l.includes('feat-go')))
  assert.match(lines[sub + 1], /^ {4}feat-odd/)
})

test('formatBoard: a prefix leads each row when given', () => {
  const text = formatBoard([row('feat-go', 'next', { project: 'ereqs' })], { prefixOf: (r) => r.project })
  assert.match(text, /^ {2}ereqs {2}feat-go/m)
})

// ── action types, start lines and sentences (feat-hub-restyle, phase 3) ─────

const { actionTypeOf, startLine, sentenceOf, ACTION_TYPES } = require('../src/env/inflight.js')

test('actionTypeOf: each Needs you verb has its type, and no other group has one', () => {
  const table = { verdict: 'review', claim: 'pickup', next: 'continue', complete: 'complete', due: 'check', ask: 'check', idle: 'look', 'cannot-tell': 'look' }
  for (const [verb, type] of Object.entries(table)) {
    assert.strictEqual(actionTypeOf(row('feat-x', verb)), type, verb)
    assert.ok(ACTION_TYPES.includes(type))
  }
  for (const verb of ['building', 'held', 'parked', 'start', 'blocked', 'done']) assert.strictEqual(actionTypeOf(row('feat-x', verb)), null, verb)
  assert.ok(ACTION_TYPES.includes('question') && ACTION_TYPES.includes('steps'), 'reserved for feat-spec-page-questions')
})

test('actionTypeOf: an unknown verb or an unreadable copy stays in Needs you, as look', () => {
  assert.strictEqual(actionTypeOf(row('feat-x', 'some-new-verb')), 'look')
  assert.strictEqual(actionTypeOf({ spec: 'feat-x', found: false, reason: 'nope', specless: false }), 'look')
})

test('startLine: a spec in flight starts in its worktree with its own command', () => {
  assert.strictEqual(startLine(row('feat-x', 'next'), { repo: '/p', command: '/spec-next' }), "cd /wt/feat-x && claude /spec-next")
  assert.strictEqual(startLine(row('feat-x', 'verdict'), { repo: '/p' }), "cd /wt/feat-x && claude '/spec-resume feat-x'")
})

test('startLine: a due wait leaves the blank for the reader; a backlog spec starts from the project', () => {
  assert.strictEqual(startLine(row('feat-x', 'due'), { repo: '/p', command: '/spec-resume feat-x' }), "cd /wt/feat-x && claude '/spec-resume feat-x <what happened>'")
  assert.strictEqual(startLine(row('feat-y', 'start', { bucket: 'backlog', worktree: undefined }), { repo: '/p', command: '/spec-start feat-y' }), "cd /p && claude '/spec-start feat-y'")
})

test('startLine: a folder or a spec name with a space or a quote is quoted for the shell', () => {
  const line = startLine(row("feat-it's", 'next', { worktree: '/my code/wt' }), { command: "/spec-resume feat-it's" })
  assert.strictEqual(line, "cd '/my code/wt' && claude '/spec-resume feat-it'\\''s'")
})

test('startLine: stays silent where there is nothing to start', () => {
  assert.strictEqual(startLine(row('feat-x', 'done'), { repo: '/p' }), null)
  assert.strictEqual(startLine(row('feat-x', 'blocked', { bucket: 'backlog' }), { repo: '/p' }), null)
  assert.strictEqual(startLine(row('feat-x', 'start', { bucket: 'backlog' }), {}), null)
  assert.strictEqual(startLine({ spec: 'chore-x', specless: true, worktree: '/wt/chore-x' }, {}), 'cd /wt/chore-x && claude')
})

test('sentenceOf: plain words in place of the shorthand', () => {
  assert.strictEqual(sentenceOf(row('feat-x', 'complete', { next: { verb: 'complete', state: '7 of 7 ✅ · clean' } })), 'Every phase is done.')
  assert.strictEqual(sentenceOf(row('feat-x', 'verdict')), 'Phase 2 of 3 is built and waits for your verdict.')
  assert.strictEqual(sentenceOf(row('feat-x', 'next')), 'Phase 2 of 3 is ready to build.')
  assert.strictEqual(sentenceOf(row('feat-x', 'parked', { next: { verb: 'parked', state: 'phase 2 of 3', why: 'waits on deploy: prod' } })), 'Waits on deploy: prod.')
  assert.strictEqual(sentenceOf(row('feat-x', 'ask', { next: { verb: 'ask', state: 'phase 2 of 3', why: 'ask: has the deploy happened?' } })), 'Has the deploy happened?')
  assert.strictEqual(sentenceOf({ spec: 'feat-x', found: false, reason: 'its copy is gone', specless: false }), 'Cannot tell: its copy is gone.')
  assert.match(sentenceOf(row('feat-x', 'some-new-verb')), /does not know "some-new-verb"/)
  for (const r of [row('a', 'claim'), row('b', 'building'), row('c', 'idle'), row('d', 'cannot-tell'), { spec: 'e', specless: true }]) {
    assert.doesNotMatch(sentenceOf(r), /✅|·/, 'no shorthand in a sentence')
  }
})

test('stays silent: nothing in flight is a plain answer', () => {
  assert.strictEqual(formatBoard([]), 'no specs in flight\n')
})
