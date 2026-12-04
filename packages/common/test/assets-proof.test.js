'use strict'

/**
 * `/spec-next` on a phase with a `## Proof` section, and `/spec` writing one
 * (feat-proof-phases, phase 2).
 *
 * The rule is prose, so what is checkable is that the shipped skills name the
 * shape: show the command and confirm it once, run it, write `Actual` and the
 * evidence file, stop for a person, and never tick `Passed`. They read the
 * BUILT distribution, so run `pnpm build` after an asset edit.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting only that "Proof"
 * appears. The word turns up in other senses ("Prove nothing leaked"), so the
 * assertions are on the section and its parts.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const DIST = path.join(__dirname, '..', '..', 'skitterspec', 'assets')
const read = (...p) => fs.readFileSync(path.join(DIST, ...p), 'utf8')

const next = read('skills', 'spec-next', 'SKILL.md')
const section = next.split('### Proof — ')[1]?.split('\n## ')[0] ?? ''

test('spec-next has a Proof subsection inside §3, after the manual steps', () => {
  assert.ok(section, 'a "### Proof — " subsection exists')
  assert.ok(next.indexOf('### Manual steps') < next.indexOf('### Proof — '))
  assert.ok(next.indexOf('### Proof — ') < next.indexOf('## 4. Record progress'))
})

test('it confirms the command once, runs it, and writes Actual and the evidence file', () => {
  assert.match(section, /confirm it, once per phase/)
  assert.match(section, /`evidence\/<phase>-<YYYY-MM-DD>\.txt`/)
  assert.match(section, /Write `Actual`/)
  assert.match(section, /set `Evidence` to that file's path/)
})

test('the agent never ticks Passed, and stops for a person on a manual page', () => {
  assert.match(section, /\*\*Never tick `Passed`\*\*/)
  assert.match(section, /--buttons manual/)
  assert.match(section, /End `⚠️`/)
  assert.match(section, /names \*\*the `Passed` box\*\*/)
})

// The stays-silent half: a command that cannot run is not a failed proof.
test('a command that cannot run is cannot-tell, and nothing is marked failed', () => {
  assert.match(section, /cannot-tell, not a failure/)
  assert.match(section, /Nothing is\s+marked failed/)
  assert.match(section, /negative-checks\.md` rule 4/)
})

test('an unpassed proof leaves the phase open and skips the committing render', () => {
  assert.match(section, /An unpassed proof leaves the phase `🔄`/)
  assert.match(section, /skip §4's done-marking and §5's committing render/)
  assert.match(next.split('## 4. Record progress')[1], /`## Proof` whose `Passed` box is unticked keeps the phase open/)
})

test('stop conditions: an autonomous run stops at an unpassed proof', () => {
  const auto = read('skills', 'spec-next', 'autonomous.md')
  const stops = auto.split('## Stop conditions')[1]?.split('\n## ')[0] ?? ''
  assert.match(stops, /\| The phase has a `## Proof` whose `Passed` box is not ticked \| §3 \*Proof\* \|/)
})

test('the /spec grill asks about after-deploy checks and the template carries the section', () => {
  const spec = read('skills', 'spec', 'SKILL.md')
  assert.match(spec, /whether anything is proven only after a deploy/)
  assert.match(spec, /`> \*\*Blocked on:\*\*` line in the same breath/)
  const template = spec.split('Each phase file uses this template:')[1]?.split('\n````\n')[0] ?? ''
  for (const field of ['## Proof', '**Hypothesis:**', '**Query:**', '**Expected:**', '**Actual:** —', '**Evidence:** —', '- [ ] Passed']) {
    assert.ok(template.includes(field), field)
  }
})
