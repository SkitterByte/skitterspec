'use strict'

/**
 * `/spec-next` shows a phase's manual steps in the terminal and asks whether
 * they are done, rather than pointing at the phase file.
 *
 * It once met a phase of manual testing, said the next steps were manual and
 * named the file — the reader had to leave the terminal to learn what to do,
 * and nothing recorded what happened. The rule is prose, so what is checkable
 * is that the prose names the list, the three answers, and the stop.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting only that "manual"
 * appears. The skill already said "manual" before this rule existed — in the
 * manual-parallel path — so the assertions are on the shape, not the word.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const text = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'skills', 'spec-next', 'SKILL.md'),
  'utf8',
)
const section = text.split('### Manual steps')[1]?.split('\n## ')[0] ?? ''

test('spec-next has a manual-steps section inside §3', () => {
  assert.ok(section, 'a "### Manual steps" subsection exists')
  assert.ok(text.indexOf('### Manual steps') < text.indexOf('## 4. Record progress'))
})

test('the steps are listed verbatim, never only pointed at', () => {
  assert.match(section, /verbatim and numbered/)
  assert.match(section, /never only the phase file's path/)
  assert.match(section, /every command in it/)
})

// feat-manual-steps-inline: the commands come from the engine, so the
// terminal shows what the review page and the hub show, and never a file.
test('the steps and their commands come from spec-env manual, words unfenced', () => {
  assert.match(section, /skitterspec spec-env manual <spec>/)
  assert.match(section, /the step's words are never fenced/)
  assert.match(section, /run-all/)
})

// Phase 3: pasted run-all output is the engine's to read, never the model's.
test('pasted output goes to --results, then only the open steps are asked about', () => {
  assert.match(section, /spec-env manual <spec> --results <file>/)
  assert.match(section, /Never tick a step\s+from the output yourself/)
  assert.match(section, /evidence\/phase-N-manual\.txt/)
  assert.match(section, /\*\*failed\*\* one, show the output/)
  assert.match(section, /\*\*not run\*\*, ask whether it was done/)
})

test('it asks with exactly the three answers', () => {
  for (const answer of ['All done', 'Some failed', 'Not yet']) {
    assert.match(section, new RegExp(`\\*\\*${answer}\\*\\*`), answer)
  }
  assert.match(section, /\/spec-bug/, 'a defect is offered the bug door')
})

// The stays-silent half: an unconfirmed step must not end the phase, arm the
// gate, or ask for a verdict on work nobody finished.
test('an unconfirmed step leaves the phase open and arms nothing', () => {
  assert.match(section, /leave the phase `🔄`/)
  assert.match(section, /no page, no arm, no wait/)
})

// Steps the run wrote itself lived only in the conversation, so a `/clear` lost
// them and the next run listed a different set from the one the reader saw.
test('steps the skill had to write are saved to the phase file before asking', () => {
  assert.match(section, /Steps you had to write are saved first/)
  assert.match(section, /`## Manual steps` section, creating it if\s+there is none, \*\*before\*\* you list them/)
  // Each script in a fenced block, so the ticket renders it copyable.
  assert.match(section, /each\s+script goes in a fenced block under its step/)
})

// The report that broke came from `/commit`, not `/spec-next`, so the rule
// lives in the report contract and every skill's block is held to it.
const rule = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'rules', 'spec-reports.md'),
  'utf8',
)
const rows = rule.split('### Open manual steps are rows')[1]?.split('\n## ')[0] ?? ''

test('the report contract lists open manual steps in Next, a row each', () => {
  assert.ok(rows, 'an "Open manual steps are rows" subsection exists')
  assert.ok(
    rule.indexOf('### Open manual steps are rows') < rule.indexOf('## Field vocabulary'),
    'it sits with the other rules about Next',
  )
  assert.match(rows, /one per row/)
  assert.match(rows, /A count is not a list/)
  assert.match(rows, /Copy them from the phase file, never from an earlier message/)
  assert.match(rows, /every skill's block/)
  assert.match(rows, /skitterspec spec-env manual <spec>/, 'the commands are printed, from the engine')
  assert.match(rows, /above the verdict sentence/)
  assert.doesNotMatch(rows, /script stays in the phase file/, 'the rule that let a file stand in is gone')
  assert.match(section, /Open manual steps are rows/, '/spec-next points at the rule')
})

test('the example continues Next on label-less rows, and Next stays last', () => {
  // The first example table only: the second shape has its own.
  const table = rows.split('\n\n').find((b) => b.includes('| **Next**')).split('\n').filter((l) => l.startsWith('|'))
  const next = table.findIndex((l) => l.startsWith('| **Next**'))
  assert.ok(next > 0, 'the example has a Next row')
  const after = table.slice(next + 1)
  assert.ok(after.length >= 2, 'steps follow the Next label')
  for (const l of after) assert.match(l, /^\| \| /, `a continuation row has a blank label: ${l}`)
})

// STAYS SILENT: with nothing manual open, Next is still one row — the
// amendment must not read as "Next always spans rows".
test('stays silent: a report with no open manual steps keeps a one-row Next', () => {
  assert.match(rows, /no\s+open manual steps keeps its one-row `Next`/)
})

// Seen in ereqs, 2026-11-24: the run printed the steps and asked "All done /
// Some failed / Not yet" in the same turn. The harness's question dialog hid
// the text before it, so the operator saw the question with no steps, and the
// work was not yet reachable (not live, not on main), so there was nothing to
// test. The first listing therefore ends the turn and asks nothing; the
// question waits for the operator to come back.
//
// WHAT WOULD FOOL THIS: a section that adds "ends the turn" somewhere but still
// tells the run to "Then ask" straight after listing. The ordering assertion
// below is on the instruction that introduces the answers, not on a phrase.
test('the first listing ends the turn and asks no question', () => {
  assert.match(section, /ends the turn/)
  assert.match(section, /asks\s+no\s+(picker\s+)?question/)
  assert.doesNotMatch(section, /Then ask one question/, 'no ask straight after listing')
  const listed = section.indexOf('verbatim and numbered')
  const answers = section.indexOf('**All done**')
  const ends = section.indexOf('ends the turn')
  assert.ok(listed >= 0 && ends > listed && answers > ends, 'list, end the turn, and only then the answers')
})

// feat-steps-when-reachable: steps were listed behind a `/commit` they did
// not need (feat-hub-address, 2026-12-09), and listed before an action the
// reader had to do first, which only buried the action. Two shapes now.
test('the stop first asks whether the steps can be done as things stand', () => {
  assert.match(section, /First ask whether the steps can be done as things stand/)
  assert.match(section, /Write the answer into the `Why` row/)
  const ask = section.indexOf('First ask whether')
  const list = section.indexOf('verbatim and numbered')
  assert.ok(ask >= 0 && list > ask, 'the question comes before the listing')
})

test('reachable now: the steps are listed with no prerequisite in front', () => {
  assert.match(section, /\*\*Reachable now\*\*: `Next` starts at step 1/)
  assert.match(section, /Put no `\/commit` in front\s+of steps that do not need it/)
})

test('needs an action first: Next is the action alone, and no steps are listed', () => {
  assert.match(section, /Steps that need an action first are not listed yet/)
  assert.match(section, /\*\*Needs an action first\*\*: `Next` is that action alone/)
  assert.match(section, /No step rows/)
  assert.match(section, /the steps follow once it is done/)
})

// STAYS SILENT, the other way: a cannot-tell never prints steps.
test('a cannot-tell is treated as needing an action', () => {
  assert.match(section, /When you cannot tell, treat it as needing an action/)
  assert.match(rows, /When you cannot tell which applies, it is the second shape/)
})

test('the report contract carries both shapes', () => {
  assert.match(rows, /If they can, `Next` lists every one of them/)
  assert.match(rows, /If something must happen first/)
  assert.match(rows, /List no steps and print no scripts yet/)
  // The old example led with `/spec-live` and then listed the steps.
  assert.doesNotMatch(rows, /\| \*\*Next\*\* \| `\/spec-live`, then: \|/)
})

test('the action names how to reach the work, live and migrations included', () => {
  assert.match(section, /`\/spec-live`/)
  assert.match(section, /migration/)
})

// feat-pr-mode-verbs: the refused branch used to be sent to /spec-to-main,
// which in PR mode only opened a draft — nowhere testable. The reach is now
// the project's answer, and an unset key lists every route rather than one.
test('a branch live refuses follows live.refusedReach, and unset lists all four', () => {
  assert.match(section, /live\.refusedReach/)
  for (const v of ['worktree', 'pr', 'live-confirm', 'snapshot']) assert.match(section, new RegExp('`' + v + '`'))
  assert.match(section, /\*\*Unset → say live refuses it and why, and list all four\*\*/)
  assert.match(section, /never guess the way round it/)
  assert.doesNotMatch(section, /spec-to-main/)
})

test('the operator\'s reply resolves it, or a later run asks', () => {
  assert.match(section, /next message/)
  assert.match(section, /come back/)
})

test('a picker carries the steps in its question text', () => {
  assert.match(section, /inside the question text/)
  assert.match(section, /never only in the text before it/)
})

// Same incident: the stop rendered no page, and left the built code
// uncommitted, so `/spec-live` refused a dirty worktree.
test('the stop renders a page with the manual set, and arms nothing', () => {
  assert.match(section, /--buttons manual/)
  assert.match(section, /does not arm/)
})

test('where the action is needed, the commit comes before live', () => {
  assert.match(section, /else `\/commit`, then `\/spec-live`/)
})

// feat-manual-steps-on-ticket: the `## Manual steps` section is the marker the
// tracker projects, so the skills that write phase files write it there, and
// `/spec-next` reads it first while legacy phases keep the judgment.
const asset = (...p) => fs.readFileSync(path.join(__dirname, '..', 'assets', ...p), 'utf8')

test('spec-next reads ## Manual steps first, and falls back to judgment', () => {
  assert.match(section, /`## Manual steps` section is where they are read from first/)
  assert.match(section, /falls back\s+to \*\*judgment\*\*/)
})

test('the /spec phase template carries a ## Manual steps section with a fenced script', () => {
  const spec = asset('skills', 'spec', 'SKILL.md')
  assert.match(spec, /## Manual steps\n\n- \[ \] <a step only a person can do/)
  assert.match(spec, /An \*\*Issue\*\* spec's steps all go\s+there/)
})

test('/spec-bug puts manual steps in a phase file, where they are read', () => {
  assert.match(asset('skills', 'spec-bug', 'SKILL.md'), /go under `## Manual steps` in a phase file/)
})

test('spec-format documents the section, and keeps inline steps valid', () => {
  const fmt = asset('rules', 'spec-format.md')
  assert.match(fmt, /^## Manual steps$/m)
  assert.match(fmt, /inline among a phase's tasks, as older specs do, stay\s+valid/)
})

// feat-steps-when-reachable, phase 2: a stop that needed a commit first
// ended on the Commit press, so the press is what lists the steps.
const diff = asset('skills', 'spec-diff', 'SKILL.md')
const pressed = diff.split("### `commit` on a manual stop's page")[1]?.split('\n### ')[0] ?? ''

test('a Commit pressed on a manual stop\'s page lists the steps once, then waits on them', () => {
  assert.ok(pressed, 'spec-diff §2a has a section for it')
  assert.match(pressed, /Only when the claim's `claimed\.buttons` is `manual`/)
  assert.match(pressed, /skitterspec spec-env manual <spec>/)
  assert.match(pressed, /start the steps\s+wait/)
  assert.match(pressed, /steps banner/)
  assert.ok(diff.indexOf("### `commit` on a manual stop's page") < diff.indexOf('### `commit-continue`'), 'it sits in §2a, before commit-continue')
})

// STAYS SILENT: any other Commit, and a cannot-tell, stop at the commit.
test('any other Commit stops at the commit, and cannot-tell lists nothing', () => {
  assert.match(pressed, /Any other `commit` stops at the commit/)
  assert.match(pressed, /absent or unreadable is cannot-tell, and stops at\s+the commit/)
  assert.match(pressed, /end on that action instead\s+and list no steps/)
})

test('the steps wait names the press as where a needs-a-commit stop picks up', () => {
  const wait = asset('skills', 'spec-diff', 'ask-wait.md')
  assert.match(wait, /starts this wait after the Commit press/)
})
