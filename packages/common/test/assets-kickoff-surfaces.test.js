'use strict'

// Every shipped surface has to tell the same story about how a start ends.
//
// The failure this prevents is specific and has happened before: the SKILL was
// changed and the rules file, the README and the docs site kept describing the
// previous shape — so the skill offered a choice while the documentation said it
// stopped. `33c6479` had to sweep six surfaces for exactly this reason. These
// are cheap assertions on prose, and they are the only thing that notices.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..', '..')
const ASSETS = path.join(__dirname, '..', 'assets')
const read = (p) => fs.readFileSync(p, 'utf8')

const PLANNING = read(path.join(ASSETS, 'rules', 'spec-planning.md'))
const README = read(path.join(__dirname, '..', 'README.md'))
const MIGRATION = read(path.join(ROOT, 'MIGRATION.md'))
// The skills table and the engine table both live on the reference page since
// the docs-site restructure — the landing page carries the workflow only.
const DOCS = read(path.join(ROOT, 'docs', 'reference.html'))

// The workspace detail moved into the skill file /spec-start reads
// (feat-rules-budget); the rule keeps the one-line summary.
const ISOLATION = read(path.join(ASSETS, 'skills', 'spec-start', 'isolation.md'))

test('the rules describe a start that moves you and builds, unasked', () => {
  assert.match(PLANNING, /`\/spec-start` moves the session into the\nworktree with a plain `cd`/)
  assert.match(ISOLATION, /moves the session in with a plain `cd`, and builds phase 1 without asking/)
})

test('the rules say the primary checkout is left alone', () => {
  // Your session followed the spec, your checkout did not.
  assert.match(ISOLATION, /The\s+primary checkout stays on the base branch/)
})

test('the README describes the same single ending', () => {
  assert.match(README, /It then builds phase 1 without asking/)
  assert.match(README, /moves your session into it\*\* — a plain `cd`/)
  assert.doesNotMatch(README, /say no and you are already there/i)
})

test('the docs site row for /spec-start says it builds rather than offers', () => {
  assert.match(DOCS, /promote it, mirror the change, then build phase 1 there\. It does not ask first/)
})

test('the docs site documents the two new resolve flags', () => {
  assert.match(DOCS, /--record-primary/)
  assert.match(DOCS, /--assert-primary-clean/)
})

// The version headings are the first thing an upgrader reads, and this one used
// to promise the opposite of what the release now does.
test('the migration headings no longer say a start stops', () => {
  assert.doesNotMatch(MIGRATION, /starting a spec builds a branch, and stops/)
  assert.match(MIGRATION, /v18 → v19 \(starting a spec offers phase 1\)/)
  assert.match(MIGRATION, /v12 → v13 \(starting a spec offers phase 1\)/)
})

test('the migration entry warns that the shell moves', () => {
  // The one change that alters what an upgrader's NEXT command does. A release
  // note that only mentions the offer would let someone find out by running a
  // script in a directory they did not expect to be in.
  assert.match(MIGRATION, /Your shell will not be where it was/)
  assert.match(MIGRATION, /Expect your shell to move/)
  assert.match(MIGRATION, /nothing prompts you\s*\n?for approval/i)
  assert.match(MIGRATION, /primary checkout\s*\n?is untouched/i)
  // The guard `assets-spec-start-one-path.test.js` cannot make: that file's
  // SURFACES set checks for `open.command` too, and this entry has to name that
  // key to tell people to delete it. Narrow it to the tool, which must never
  // appear here — a migration guide naming it reads as advice to call it.
  assert.doesNotMatch(MIGRATION, /EnterWorktree/)
})

test('the migration entry says how to get back out again', () => {
  // Teardown deletes the directory the upgrader is now standing in, and git does
  // not refuse — so this has to be in the entry, not only in the skills.
  assert.match(MIGRATION, /Leaving is a `cd` too/)
  assert.match(MIGRATION, /Unable to read current working directory/)
})

test('the migration entry states the refusal is not loosened', () => {
  assert.match(MIGRATION, /not a loosened refusal/i)
  assert.match(MIGRATION, /bare `\/spec-next` still refuses/)
})

test('the migration entry says the check reports rather than accuses', () => {
  assert.match(MIGRATION, /reports rather than accuses/i)
  assert.match(MIGRATION, /deletes nothing/i)
})

// The provider distribution gained a behaviour the base one did not, so "nothing
// here is Linear-specific" stopped being true the moment /spec-start pushed.
//
// Scoped to the v12 -> v13 entry deliberately: older entries say that sentence
// and are still correct, so a whole-file doesNotMatch would fail on history it
// has no business editing.
test('the Linear v13 entry no longer claims nothing is Linear-specific', () => {
  const start = MIGRATION.indexOf('v12 → v13 (starting a spec offers phase 1)')
  assert.ok(start !== -1, 'the v13 entry exists')
  const entry = MIGRATION.slice(start, MIGRATION.indexOf('\n## ', start))
  assert.doesNotMatch(entry, /nothing here\s*\n?is Linear-specific/)
  assert.match(entry, /One thing here is Linear-specific/)
  assert.match(entry, /one more Linear call per `\/spec-start`/)
})

// COMPOSITION. The base distribution must stay tracker-free: the source carries
// a marker, and only the provider build fills it.
//
// Composed IN MEMORY from the source, not read out of `packages/skitterspec*/`.
// Those directories are gitignored build output, so reading them makes the test
// depend on whether anyone has run a build in this checkout — it passes on a
// developer's machine and fails on a fresh clone or in CI, which is the worst
// way for a test to be wrong. `composeText` is the same function the build uses.
test('the composed distributions carry the right halves of the start seam', () => {
  const { composeText, loadFragments, mergeFragments } = require(path.join(ROOT, 'scripts', 'compose.js'))
  const source = read(path.join(ASSETS, 'skills', 'spec-start', 'SKILL.md'))
  const commonSeams = loadFragments(path.join(ASSETS, 'seams'))
  const linearSeams = mergeFragments(
    commonSeams,
    loadFragments(path.join(ROOT, 'packages', 'linear', 'assets', 'seams')),
  )

  const base = composeText(source, commonSeams)
  const linear = composeText(source, linearSeams)

  assert.match(source, /<!-- seam:spec-tracker-start -->/, 'the source carries the marker')
  assert.doesNotMatch(base, /<!-- seam:spec-tracker-start -->/, 'no marker survives a build')
  assert.doesNotMatch(linear, /<!-- seam:spec-tracker-start -->/, 'no marker survives a build')
  assert.doesNotMatch(base, /linear/i, 'the base distribution names no tracker')
  assert.match(linear, /Refresh the mirror now, without asking/, 'the provider build is filled')

  // Both builds carry on into phase 1 — it is provider-neutral.
  for (const [name, text] of [['base', base], ['linear', linear]]) {
    assert.match(text, /carry straight on into `\/spec-next`, in this session — always/, `${name} builds phase 1`)
    assert.match(text, /`--worktree <path>` is still there/, `${name} keeps the flag as the exception`)
  }
})
