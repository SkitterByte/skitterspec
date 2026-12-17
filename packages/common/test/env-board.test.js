'use strict'

/**
 * `assembleBoard` (feat-spec-board, phase 2): rows across projects, pure.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { assembleBoard, formatProjectsBoard, boardJson } = require('../src/env/board.js')

const row = (spec, verb, command = null) => ({
  spec,
  worktree: `/wt/${spec}`,
  specless: false,
  found: true,
  bucket: 'in-progress',
  next: { verb, state: 'phase 1 of 2', command, link: null, why: null },
})

test('this project leads by its own name and keeps its commands; another loses them, keeps its words', () => {
  const { rows } = assembleBoard({
    projects: [
      { name: 'zeta', repo: '/z', rows: [row('feat-z', 'next', '/spec-next')] },
      { name: 'alpha', repo: '/a', here: true, rows: [row('feat-a', 'next', '/spec-next')] },
    ],
  })
  assert.deepStrictEqual(rows.map((r) => [r.project, r.spec, r.next.command]), [
    ['alpha', 'feat-a', '/spec-next'],
    ['zeta', 'feat-z', null],
  ])
})

test('an unreadable project is cannot-tell and contributes no rows', () => {
  const board = assembleBoard({ projects: [{ name: 'lsc', repo: '/l', rows: null, reason: 'config unreadable' }] })
  assert.deepStrictEqual(board.rows, [])
  assert.deepStrictEqual(board.cannotTell, [{ project: 'lsc', reason: 'config unreadable' }])
  assert.strictEqual(formatProjectsBoard(board), 'cannot tell: lsc — config unreadable\n')
})

test('Done today lists finished specs once, and never a spec still in flight', () => {
  const { rows } = assembleBoard({
    projects: [{ name: 'p', repo: '/p', here: true, rows: [row('feat-a', 'next')], done: ['feat-b', 'feat-b', 'feat-a'] }],
  })
  const json = boardJson({ rows, cannotTell: [] })
  assert.deepStrictEqual(json.groups.done.map((r) => r.spec), ['feat-b'])
  assert.deepStrictEqual(json.groups.needsYou.map((r) => r.spec), ['feat-a'])
})

test('stays silent: a finished spec whose worktree was kept is not on the board', () => {
  const kept = { ...row('feat-old', 'done'), bucket: 'complete' }
  const { rows } = assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [kept] }] })
  assert.deepStrictEqual(rows, [])
  assert.strictEqual(formatProjectsBoard({ rows, cannotTell: [] }), 'no specs in flight\n')
})

test('the JSON row carries its type, its start line and a sentence; another project keeps its start line', () => {
  const board = assembleBoard({
    projects: [
      { name: 'zeta', repo: '/z', rows: [row('feat-z', 'next', '/spec-next')] },
      { name: 'alpha', repo: '/a', here: true, rows: [row('feat-a', 'verdict')] },
    ],
  })
  const json = boardJson(board)
  const [a, z] = json.groups.needsYou
  assert.deepStrictEqual([a.spec, a.type, a.start, a.sentence], ['feat-a', 'review', "cd /wt/feat-a && claude '/spec-resume feat-a'", 'Phase 1 of 2 is built and waits for your verdict.'])
  assert.deepStrictEqual([z.spec, z.command, z.type, z.start], ['feat-z', null, 'continue', 'cd /wt/feat-z && claude /spec-next'])
})

test('a backlog spec is Backlog and a parked one Parked, each with no type', () => {
  const ready = { ...row('feat-new', 'start', '/spec-start feat-new'), bucket: 'backlog', worktree: undefined }
  const json = boardJson(assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [ready, row('feat-p', 'parked')] }] }))
  assert.deepStrictEqual(json.groups.backlog.map((r) => [r.spec, r.type, r.start]), [['feat-new', null, "cd /p && claude '/spec-start feat-new'"]])
  assert.deepStrictEqual(json.groups.parked.map((r) => [r.spec, r.type]), [['feat-p', null]])
  assert.deepStrictEqual(json.groups.needsYou, [])
})

test('a Done today row has no start line', () => {
  const json = boardJson(assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [], done: ['feat-b'] }] }))
  assert.deepStrictEqual(json.groups.done.map((r) => [r.spec, r.start, r.sentence]), [['feat-b', null, 'Finished today.']])
})

test('a row carries its product where the project declares products, and null where it does not', () => {
  const tnd = { ...row('feat-t', 'next', '/spec-next'), product: 'tendering', code: 'TND' }
  const json = boardJson(assembleBoard({ projects: [{ name: 'ereqs', repo: '/e', here: true, rows: [tnd, row('feat-e', 'verdict')], done: ['feat-d'] }] }))
  assert.deepStrictEqual(json.groups.needsYou.map((r) => [r.spec, r.product]), [['feat-t', 'tendering'], ['feat-e', null]])
  assert.strictEqual(json.groups.done[0].product, null)
})

test('a parked or due wait carries the day it turns; a dateless one carries none', () => {
  const dated = { ...row('feat-p', 'parked'), next: { verb: 'parked', state: 'phase 1 of 2', command: null, link: null, why: 'w', on: '2026-12-11' } }
  const json = boardJson(assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [dated, row('feat-q', 'parked')] }] }))
  assert.deepStrictEqual(json.groups.parked.map((r) => [r.spec, r.on]), [['feat-p', '2026-12-11'], ['feat-q', null]])
})

// feat-spec-page-questions: the board's JSON carries the open questions the
// hub lists, so the terminal and the hub cannot disagree about them.
test('a row with an open question is a Question under Needs you, carrying its questions', () => {
  const asked = { ...row('feat-q', 'answer'), next: { verb: 'answer', state: 'phase 1 of 2 · 1 question open', command: null, link: null, why: 'asked: Which group?' }, questions: [{ id: 'q1', text: 'Which group?' }] }
  const json = boardJson(assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [asked] }] }))
  const out = json.groups.needsYou[0]
  assert.deepStrictEqual([out.verb, out.type, out.questions, out.questionsUnreadable], ['answer', 'question', [{ id: 'q1', text: 'Which group?' }], false])
  assert.strictEqual(out.sentence, 'A question waits for you: Which group?')
})

test('stays silent: no questions is an empty list; an unreadable store is flagged, not counted', () => {
  const json = boardJson(assembleBoard({ projects: [{ name: 'p', repo: '/p', here: true, rows: [row('feat-a', 'next'), { ...row('feat-b', 'verdict'), questions: null }] }] }))
  const all = Object.values(json.groups).flat()
  const a = all.find((r) => r.spec === 'feat-a')
  const b = all.find((r) => r.spec === 'feat-b')
  assert.deepStrictEqual([a.questions, a.questionsUnreadable], [[], false])
  assert.deepStrictEqual([b.questions, b.questionsUnreadable], [[], true])
})

test('no project is called (here), and the one you run from still sorts first (feat-hub-easy-access)', () => {
  const board = assembleBoard({
    projects: [
      { name: 'aaa', repo: '/a', rows: [row('feat-a', 'next', '/spec-next')] },
      { name: 'skitterspec', repo: '/s', here: true, rows: [row('feat-s', 'next', '/spec-next')] },
    ],
  })
  assert.deepStrictEqual(board.projects.map((p) => p.name), ['skitterspec', 'aaa'])
  assert.ok(board.rows.every((r) => r.project !== '(here)'))
  assert.doesNotMatch(formatProjectsBoard(board), /\(here\)/)
})
