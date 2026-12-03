'use strict'

const { test } = require('node:test')
const assert = require('node:assert')

const { collectDisposition } = require('../src/env/disposition.js')

const OVERVIEW = `# Spec

## Phases

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Data model | ✅ | [01-data-model.md](01-data-model.md) |
| 2 | API | 🔄 | [02-api.md](02-api.md) |
| 3 | Docs | ⬜ | [03-docs.md](03-docs.md) |

## Changelog

- 2026-01-09 — Follow-up surfaced: connect's port picker assumes a free port.
- 2026-01-10 — Spec created.
`

test('enumerates unticked tasks with file and line, skipping ticked ones', () => {
  const d = collectDisposition({
    overview: OVERVIEW,
    phases: [
      { file: '02-api.md', content: '## Tasks\n\n- [x] Add handler\n- [ ] Add validation\n  - [ ] nested too\n' },
    ],
  })
  assert.deepStrictEqual(d.tasks, [
    { file: '02-api.md', line: 4, text: 'Add validation' },
    { file: '02-api.md', line: 5, text: 'nested too' },
  ])
  assert.strictEqual(d.clean, false)
})

test('enumerates phase-index rows that are not ✅, and surfaced follow-ups', () => {
  const d = collectDisposition({ overview: OVERVIEW, phases: [] })
  assert.deepStrictEqual(d.phases, [
    { n: 2, title: 'API', status: '🔄', file: '02-api.md' },
    { n: 3, title: 'Docs', status: '⬜', file: '03-docs.md' },
  ])
  assert.strictEqual(d.followUps.length, 1)
  assert.match(d.followUps[0].text, /port picker/)
})

test('stays silent on a finished spec: everything ticked and ✅ is clean', () => {
  const d = collectDisposition({
    overview: OVERVIEW.replace(/🔄|⬜/g, '✅').replace(/^- .*Follow-up surfaced.*\n/m, ''),
    phases: [{ file: '01-data-model.md', content: '- [x] Done thing\n' }],
  })
  assert.deepStrictEqual(d, { tasks: [], phases: [], followUps: [], findings: [], notes: [], reviewerProblems: [], clean: true })
})

test('empty input is clean, never a throw', () => {
  assert.strictEqual(collectDisposition({}).clean, true)
  assert.strictEqual(collectDisposition(null).clean, true)
})

/* ==========================================================================
 * Reviewer findings (feat-review-stopgap)
 * ========================================================================== */

const { findingId } = require('../src/env/disposition.js')

const FLAG = { level: 'flag', file: 'src/a.js', line: 12, note: 'null deref on empty list', source: 'claude' }
const CONFIRM = { level: 'confirm', file: 'src/b.js', line: 3, note: 'consider a name', source: 'claude' }
const DONE_OVERVIEW = `# Spec

## Phases

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Data model | ✅ | [01-data-model.md](01-data-model.md) |
`

test('an open flag finding keeps the disposition from being clean', () => {
  const d = collectDisposition({ overview: DONE_OVERVIEW, phases: [], reviewers: { checks: [FLAG], outcomes: [{ name: 'claude', state: 'findings' }] } })
  assert.strictEqual(d.findings.length, 1)
  assert.strictEqual(d.findings[0].id, findingId(FLAG))
  assert.strictEqual(d.findings[0].file, 'src/a.js')
  assert.strictEqual(d.clean, false)
})

test('a finding named by a Finding disposed: line is no longer listed', () => {
  const overview = `${DONE_OVERVIEW}\n## Changelog\n\n- 2026-12-03 — Finding disposed: ${findingId(FLAG)} — dropped: the list is never empty here.\n`
  const d = collectDisposition({ overview, phases: [], reviewers: { checks: [FLAG], outcomes: [{ name: 'claude', state: 'findings' }] } })
  assert.deepStrictEqual(d.findings, [])
  assert.strictEqual(d.clean, true)
})

test('a confirm finding is a note and does not block', () => {
  const d = collectDisposition({ overview: DONE_OVERVIEW, phases: [], reviewers: { checks: [CONFIRM], outcomes: [{ name: 'claude', state: 'findings' }] } })
  assert.deepStrictEqual(d.findings, [])
  assert.strictEqual(d.notes.length, 1)
  assert.strictEqual(d.clean, true)
})

test('a reviewer that failed, timed out or went missing is an item to dispose', () => {
  for (const state of ['failed', 'timeout', 'missing']) {
    const d = collectDisposition({ overview: DONE_OVERVIEW, phases: [], reviewers: { checks: [], outcomes: [{ name: 'claude', state, detail: 'boom' }] } })
    assert.deepStrictEqual(d.reviewerProblems, [{ name: 'claude', state, detail: 'boom' }], state)
    assert.strictEqual(d.clean, false, state)
  }
})

test('stays silent: no reviewers run, and clean or cached reviewers, add nothing', () => {
  assert.strictEqual(collectDisposition({ overview: DONE_OVERVIEW, phases: [] }).clean, true)
  assert.strictEqual(collectDisposition({ overview: DONE_OVERVIEW, phases: [], reviewers: null }).clean, true)
  const d = collectDisposition({
    overview: DONE_OVERVIEW,
    phases: [],
    reviewers: { checks: [], outcomes: [{ name: 'a', state: 'clean' }, { name: 'b', state: 'cached' }] },
  })
  assert.deepStrictEqual(d.reviewerProblems, [])
  assert.strictEqual(d.clean, true)
})

test('a finding id survives a line move but not a different message', () => {
  assert.strictEqual(findingId(FLAG), findingId({ ...FLAG, line: 40 }))
  assert.notStrictEqual(findingId(FLAG), findingId({ ...FLAG, note: 'something else' }))
  assert.match(findingId(FLAG), /^[0-9a-f]{8}$/)
})
