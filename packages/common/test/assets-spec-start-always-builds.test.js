'use strict'

// `/spec-start` ends by BUILDING phase 1 — in both modes, without asking.
//
// `worktree` mode used to end on a question, "build phase 1 now?". It dated from
// when the session could not move into the worktree and had to hand off, and it
// outlived that by arguing that provisioning's yes should not buy a build. It was
// removed deliberately: the operator who typed `/spec-start`, or pressed
// `Commit & Start`, has already said to start.
//
// So these tests hold the ABSENCE of the question, and the three cases where the
// run still stops without building — each one a case where building would be
// wrong, not a case where someone might prefer otherwise.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const ASSETS = path.join(__dirname, '..', 'assets')
const SKILL = fs.readFileSync(path.join(ASSETS, 'skills', 'spec-start', 'SKILL.md'), 'utf8')
const STEP6 = SKILL.slice(SKILL.indexOf('## 6. Build phase 1'), SKILL.indexOf('## Opt-outs'))
const STOP = STEP6.slice(STEP6.indexOf('### Stop without building'), STEP6.indexOf('## 7. Report'))

test('step 6 carries straight on into /spec-next, always', () => {
  assert.match(STEP6, /\*\*Otherwise carry straight on into `\/spec-next`, in this session — always\.\*\*/)
  assert.match(STEP6, /Both modes, both run modes/)
  assert.match(STEP6, /pressed `Commit & Start`/, 'the page route is the same route')
})

test('nothing in the skill offers the build or a decline', () => {
  // The only mention of the question is the instruction not to ask it.
  const asks = SKILL.match(/build phase 1 now\?/gi) || []
  assert.strictEqual(asks.length, 1)
  assert.match(STEP6, /Do not ask "build phase 1 now\?"/)
  assert.doesNotMatch(SKILL, /offer it, then do what they say/i)
  assert.doesNotMatch(SKILL, /\*\*Stop here\*\*/)
  assert.doesNotMatch(SKILL, /stop-here ending/i)
  assert.doesNotMatch(SKILL, /one yes should not cover both/i)
})

test('it says why the question went, so it is not added back', () => {
  // Without the reason, a later edit reads the missing prompt as an oversight.
  assert.match(STEP6, /\*\*This step used to ask, in `worktree` mode\.\*\*/)
  assert.match(STEP6, /Do not add it\s+back, and do not add a flag that brings it back/)
})

test('the build path is a BARE /spec-next, and says why bare is right', () => {
  assert.match(STEP6, /a bare \*\*`\/spec-next`\*\*/)
  assert.match(STEP6, /rule 2 resolves this spec/)
  assert.match(STEP6, /nothing passed and nothing guessed/i)
})

test('run flags pass through, and never decide whether phase 1 is built', () => {
  assert.match(STEP6, /\*\*Run flags pass straight through\.\*\*/)
  for (const flag of ['--auto', '--supervised', '--then pause|push|pr']) assert.ok(STEP6.includes(flag), flag)
  assert.match(STEP6, /They never decide whether\s+phase 1 is built/)
})

test('--plan is the opt-out, and stops before provisioning', () => {
  assert.match(STEP6, /\*\*`--plan`\*\* is the opt-out/)
  assert.match(STEP6, /this step does not run at all/i)
})

// The stays-silent half (.claude/rules/negative-checks.md rule 3): removing the
// question must not remove the stops that protect the base branch.
test('exactly three cases stop without building', () => {
  assert.match(STOP, /Three cases end here instead, and only these/)
  assert.match(STOP, /\*\*The `cd` did not take\*\*/)
  assert.match(STOP, /\*\*The operator cancelled an epic-wait bypass\*\*/)
  assert.match(STOP, /\*\*An epic\*\*/)
  assert.strictEqual((STOP.match(/^- \*\*/gm) || []).length, 3)
  // A stopped run is picked up from anywhere, which is what makes stopping safe.
  assert.match(STOP, /`Next` is `\/spec-next`/)
})

test('a failed cd and a cancelled bypass both point at that ending', () => {
  const step3 = SKILL.slice(SKILL.indexOf('### `worktree` mode'), SKILL.indexOf('### `checkout` mode'))
  assert.match(step3, /end at\s+step 6's \*\*stop without building\*\*/)
  assert.match(step3, /do not build a phase from a session whose location\s+you could not confirm/)
  const step4c = SKILL.slice(SKILL.indexOf('## 4c.'), SKILL.indexOf('## 5.'))
  assert.match(step4c, /Cancel ends at step\s+6's \*\*stop without building\*\*/)
})

test('--worktree survives as the exception, and is not a way around the refusal', () => {
  assert.match(STEP6, /`--worktree <path>` is still there/)
  assert.match(STEP6, /the\s*\n?\s*exception rather than the normal path/i)
  assert.match(STEP6, /not a way around the refusal/i)
  assert.match(STEP6, /not a path\s*\n?anything guessed/i)
})

test('/add-dir is advice, never a step the run waits on', () => {
  const step3 = SKILL.slice(SKILL.indexOf('### `worktree` mode'), SKILL.indexOf('### `checkout` mode'))
  assert.match(step3, /\*\*Trust the worktree — and never stop for it\.\*\*/)
  assert.match(step3, /\*\*carry on anyway\*\*/)
  assert.match(step3, /Only a person can type `\/add-dir`/)
  assert.doesNotMatch(step3, /run \*\*`\/add-dir/)
  const seam = fs.readFileSync(path.join(__dirname, '..', 'seams', 'worktree-bootstrap.md'), 'utf8')
  assert.match(seam, /never stop for it/)
  assert.doesNotMatch(seam, /— run `\/add-dir/)
})

// The build must not become a second PROVISIONING path. Worktree mode still has
// exactly one of those, which is why `assets-spec-start-one-path.test.js` passes.
test('the build comes after provisioning and housekeeping', () => {
  const provision = SKILL.indexOf('**One path.')
  const housekeep = SKILL.indexOf('## 4. Move the spec into development')
  const build = SKILL.indexOf('**Otherwise carry straight on into `/spec-next`')
  assert.ok(provision !== -1 && housekeep !== -1 && build !== -1)
  assert.ok(provision < housekeep, 'provisioning first')
  assert.ok(housekeep < build, 'the spec is in flight before anything is built')
})

test('the report section is only for runs that did not build', () => {
  const report = SKILL.slice(SKILL.indexOf('## 7. Report'), SKILL.indexOf('## Opt-outs'))
  assert.match(report, /When step 6 carried on into `\/spec-next`, emit no block here/)
  assert.match(report, /phase 1 was not built/)
})
