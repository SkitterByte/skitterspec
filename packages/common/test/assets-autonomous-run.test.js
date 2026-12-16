'use strict'

/**
 * The skill wiring of autonomous runs (feat-autonomous-run, phase 5). Prose is
 * the only place this behaviour lives, so the sentences it hangs on are pinned.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const SKILLS = path.join(__dirname, '..', 'assets', 'skills')
const read = (...p) => fs.readFileSync(path.join(SKILLS, ...p), 'utf8')

const NEXT = read('spec-next', 'SKILL.md')
const AUTO = read('spec-next', 'autonomous.md')
const START = read('spec-start', 'SKILL.md')
const DIFF = read('spec-diff', 'SKILL.md')
const COMPLETE = read('spec-complete', 'SKILL.md')
const PR = read('spec-pr', 'SKILL.md')
const SPEC = read('spec', 'SKILL.md')

test('/spec-next asks the engine which mode, and hands an auto run to autonomous.md', () => {
  assert.match(NEXT, /spec-env run resolve <spec>/)
  assert.match(NEXT, /\[`autonomous\.md`\]\(autonomous\.md\)/)
  assert.match(NEXT, /On `supervised`, the default everywhere/)
})

test('every phase page carries its report rows, supervised included', () => {
  assert.match(NEXT, /--report <rows\.json> --phase <n>/)
})

test('an autonomous phase snapshots, commits and records — and never arms or waits', () => {
  assert.match(AUTO, /--report <file> --phase <n> --snapshot/)
  assert.match(AUTO, /\*\*Do not arm the gate and do not wait\.\*\*/)
  assert.match(AUTO, /spec-env run phase <spec> <n> --commit <sha>/)
  assert.match(AUTO, /\*\*Re-read before building\.\*\*/)
})

test('the four stop conditions are named, and the run stays active across a stop', () => {
  for (const c of [/maxFixAttempts/, /Blocked on:/, /only a person can do/, /more than one defensible answer/]) assert.match(AUTO, c)
  assert.match(AUTO, /spec-env run stop <spec> --reason/)
  assert.match(AUTO, /\*\*The run stays active\.\*\*/)
  assert.match(AUTO, /Never step past a stop condition/)
})

test('the three endings, each ending the run on the record', () => {
  assert.match(AUTO, /spec-env review <spec> --final --run-reviewers/)
  assert.match(AUTO, /spec-env integrate <spec> --push/)
  assert.match(AUTO, /Hand off to \*\*`\/spec-pr`\*\*/)
  assert.match(AUTO, /spec-env run end <spec> --outcome <ending>/)
  assert.match(AUTO, /\*\*is\*\* the operator's consent to push for this run/)
})

test('a finish or a stop notifies where the harness can', () => {
  assert.match(AUTO, /PushNotification/)
  assert.match(AUTO, /A harness without one sends\s+nothing/)
})

test('/spec-start passes the run flags through and asks nothing of any run', () => {
  assert.match(START, /\*\*Run flags pass straight through\.\*\*/)
  assert.match(START, /Do not ask "build phase 1 now\?"/)
})

test('/spec-diff routes the final page’s three endings', () => {
  assert.match(DIFF, /### `complete`, `push`, `pr` — the final page of an autonomous run/)
  for (const v of ['complete', 'push', 'pr']) assert.match(DIFF, new RegExp(`- \\*\\*\`${v}\`\\*\\*`))
  assert.match(DIFF, /run end <spec> --outcome <verdict>/)
})

test('/spec-pr lists each phase in the PR body and takes the run’s consent', () => {
  assert.match(PR, /spec-env run status <name> --json/)
  assert.match(PR, /\*\*An autonomous run that ends on `pr` has already consented\*\*/)
})

test('/spec asks the Run: question only as a difference from the default', () => {
  assert.match(SPEC, /\*\*Run mode\*\*/)
  assert.match(SPEC, /> \*\*Run:\*\* <auto or supervised/)
  assert.match(SPEC, /Matching the default writes no line/)
})

/* feat-spec-auto-command: /spec-auto, and the loop re-reading the mode */

const ASSETS = path.join(__dirname, '..', 'assets')
const PKGS = path.join(__dirname, '..', '..')
const AUTO_CMD = fs.readFileSync(path.join(ASSETS, 'commands', 'spec-auto.md'), 'utf8')
const PLANNING = fs.readFileSync(path.join(ASSETS, 'rules', 'spec-planning.md'), 'utf8')

test('/spec-auto is person-only and pre-runs one engine verb', () => {
  assert.match(AUTO_CMD, /^disable-model-invocation: true$/m)
  assert.match(AUTO_CMD, /^!`\{\{exec\}\} skitterspec spec-env run mode \$ARGUMENTS`$/m)
  assert.match(AUTO_CMD, /^allowed-tools: Bash\(\{\{exec\}\} skitterspec spec-env run mode:\*\)$/m)
  assert.match(AUTO_CMD, /a guard aimed at Claude/)
  assert.match(PLANNING, /`\/spec-skip` and `\/spec-auto` lift guards/)
})

test('/spec-auto ships in every distribution', () => {
  for (const pkg of ['skitterspec', 'skitterspec-github', 'skitterspec-azure-boards']) {
    const built = path.join(PKGS, pkg, 'assets', 'commands', 'spec-auto.md')
    assert.ok(fs.existsSync(built), `${built} — run pnpm build`)
    assert.match(fs.readFileSync(built, 'utf8'), /^disable-model-invocation: true$/m, pkg)
  }
})

test('the loop re-reads the mode before each phase and before each auto-commit', () => {
  assert.match(AUTO, /\*\*Re-read the mode, twice per phase\.\*\*/)
  assert.match(AUTO, /\*\*before each phase is built\*\*/)
  assert.match(AUTO, /\*\*just before the §5 auto-commit\*\*/)
  assert.match(AUTO, /spec-env run status <spec> --json/)
  assert.match(AUTO, /Do not call `run stop`/)
  assert.match(AUTO, /`\/spec-auto off`/)
})

test('/spec-next names /spec-auto and forbids running it', () => {
  assert.match(NEXT, /\*\*`\/spec-auto on\|off`\*\*/)
  assert.match(NEXT, /never run it or its engine verb\s+yourself/)
})

/* ---- the auto review gate (feat-auto-review-gate phase 3) --------------- */

test('step 2 reads the auto gate, fixes blocking findings up to the limit, then commits or stops', () => {
  assert.match(AUTO, /spec-env review gate <spec> --json/)
  assert.match(AUTO, /`auto\.state`/)
  assert.match(AUTO, /\*\*`blocking`\.\*\*[\s\S]*under `maxFixAttempts`[\s\S]*render again/)
  assert.match(AUTO, /\*\*`not-run`\.\*\*[\s\S]*never a pass/)
  assert.match(AUTO, /\*\*`stale`\.\*\* The diff changed/)
  assert.match(AUTO, /--commit <sha> --rounds <rounds>/)
  assert.doesNotMatch(AUTO, /never acted on/, 'findings are acted on in an auto run now')
  // The engine, not the prose, holds the line.
  assert.match(AUTO, /`review-gate\.cjs` refuses\s+`git commit`/)
})

test('the two review stops are in the stop table, with their kind and their page', () => {
  assert.match(AUTO, /\| A blocking finding after the fix limit/)
  assert.match(AUTO, /\| The reviewer did not run/)
  assert.match(AUTO, /--kind review/)
  assert.match(AUTO, /\*\*A review stop's page is the need\.\*\*/)
  assert.match(AUTO, /findings are\s+on it as checks/)
  // The unrun bypass is offered once, and answered only by the operator.
  assert.match(AUTO, /Commit this phase unreviewed/)
  assert.match(AUTO, /spec-env run unreviewed <spec>/)
  assert.match(AUTO, /review gate <spec> --offered/)
  assert.match(AUTO, /A blocking finding carries no offer/)
})

test('SKILL.md scopes "findings never gate" to supervised phases and points at autonomous.md', () => {
  assert.match(NEXT, /\*\*In a supervised phase, findings never gate\.\*\*/)
  assert.match(NEXT, /\*\*An auto run has no such reader\*\*[\s\S]*\[`autonomous\.md`\]\(autonomous\.md\), step 2/)
})
