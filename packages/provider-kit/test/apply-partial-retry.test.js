'use strict'

// A push that fails PART-WAY must not make its own retry accuse the tracker
// (bug-partial-apply-phantom-edit). The sub-issue write landed, a later call
// threw, so the snapshot was never recorded — and the retry compared the
// tracker against that stale snapshot and warned that someone else had edited
// the body, when the only edit was this push's own first attempt.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { applySpecPlan } = require('../src/apply.js')
const { push } = require('@skitterbyte/skitterspec-sync-core')
const { neutralConfig } = require('../../sync-core/test/_config.js')

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-partial-'))
  const spec = path.join(dir, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(spec, { recursive: true })
  fs.writeFileSync(
    path.join(spec, '00-overview.md'),
    [
      '---',
      'linear_identifier: "T-1"',
      '---',
      '',
      '# X',
      '',
      '## Phases',
      '',
      '| # | Phase | Status | File |',
      '|---|-------|--------|------|',
      '| 1 | One | 🔄 | [01-one.md](01-one.md) |',
      '',
    ].join('\n'),
  )
  fs.writeFileSync(
    path.join(spec, '01-one.md'),
    '---\nlinear_issue_id: "T-2"\n---\n\n# Phase 1 — One 🔄\n\n**Goal:** do one.\n\n## Tasks\n\n- [ ] First\n',
  )
  return { dir, snapshotDir: spec }
}

// An in-memory tracker: bodies keyed by id. `failReadBack` makes the read-back
// after the writes throw once — the shape of GitHub's "Something went wrong"
// arriving after the write itself had landed.
function tracker() {
  const bodies = { 'T-1': '', 'T-2': '' }
  const state = { failReadBack: false, writes: 0 }
  const read = (id) => ({ id, identifier: id, url: `u/${id}`, description: bodies[id] })
  return {
    bodies,
    state,
    adapter: {
      readIssue: async (id) => {
        if (state.failReadBack && state.writes > 0) {
          state.failReadBack = false
          throw new Error('Something went wrong while executing your query')
        }
        return read(id)
      },
    },
    ops: {
      prevalidateStates() {},
      missingIssueMessage: (id) => `no ${id}`,
      remoteEditedLine: (id) => `  !! ${id} edited`,
      updateIssue: async (existing, issue) => {
        if (issue.description !== undefined) bodies[existing.id] = issue.description
        state.writes++
      },
      updateSubIssue: async (sub) => {
        if (sub.goal != null) bodies[sub.id] = sub.goal
        state.writes++
      },
    },
  }
}

const config = neutralConfig()

async function pushOnce(r, t) {
  const { plan } = push({ dir: r.dir, snapshotDir: r.snapshotDir, identifier: 'T-1', config })
  t.state.writes = 0
  return applySpecPlan({ dir: r.dir, config, snapshotDir: r.snapshotDir, plan, adapter: t.adapter, ops: t.ops })
}

const edited = (lines) => lines.filter((l) => l.includes('edited'))

test('a retry after a part-way failure does not report its own write as a remote edit', async () => {
  const r = repo()
  const t = tracker()
  await pushOnce(r, t) // links the base: the next push compares against this

  const phase = path.join(r.snapshotDir, '01-one.md')
  fs.writeFileSync(phase, fs.readFileSync(phase, 'utf8').replace('**Goal:** do one.', '**Goal:** do one, then two.'))
  t.state.failReadBack = true
  await assert.rejects(pushOnce(r, t), /Something went wrong/)
  assert.match(t.bodies['T-2'], /then two/, 'the write landed before the failure')

  const { lines } = await pushOnce(r, t)
  assert.deepStrictEqual(edited(lines), [], lines.join('\n'))
})

// Stays silent the other way round: a body someone really did edit on the
// tracker is still reported, retry or not.
test('a body edited on the tracker by someone else is still reported', async () => {
  const r = repo()
  const t = tracker()
  await pushOnce(r, t)

  const phase = path.join(r.snapshotDir, '01-one.md')
  fs.writeFileSync(phase, fs.readFileSync(phase, 'utf8').replace('**Goal:** do one.', '**Goal:** do one, then two.'))
  t.bodies['T-2'] = 'rewritten by hand on the board'
  const { lines } = await pushOnce(r, t)
  assert.deepStrictEqual(edited(lines), ['  !! T-2 edited'], lines.join('\n'))
})
