'use strict'

// feat-auto-by-default phase 2: /spec-bug and /no-spec follow the run mode.
// Under auto the reviewers read the work before the page, the page is titled
// as the run's end (which the eval's `run-end` rule reads), and the run is
// ended once the verdict has been acted on.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { readText } = require('../src/eval/transcript.js')
const { classify } = require('../src/eval/classify.js')

const read = (skill) => fs.readFileSync(path.join(__dirname, '..', 'assets', 'skills', skill, 'SKILL.md'), 'utf8')

const cases = [
  { skill: 'spec-bug', title: '✅ **Fixed — paused for the final review**', before: '**Then arm the gate**' },
  { skill: 'no-spec', title: '✅ **Ready to land — paused for the final review**', before: '**Then arm the gate:**' },
]

for (const { skill, title, before } of cases) {
  test(`${skill}: resolves the run mode, gates on the reviewers, and ends the run (auto)`, () => {
    const text = read(skill)
    const at = text.indexOf('spec-env run resolve')
    assert.ok(at > 0, 'asks the engine for the run mode')
    assert.ok(at < text.indexOf(before), 'before the gate is armed')
    assert.match(text, /auto\.state/, 'reads the auto review gate')
    assert.match(text, /maxFixAttempts/, 'bounds the fix rounds')
    assert.match(text, /spec-env run end <\w+> --outcome <verdict>/, 'ends the run once the verdict is acted on')
  })

  test(`${skill}: its auto title is one the eval classes as run-end`, () => {
    assert.ok(read(skill).includes(`\`${title}`), 'the title is written in the skill')
    const t = readText(`${title} — \`x\`\n`)
    assert.deepStrictEqual(classify({ kind: 'review', signals: t.signals }), { cls: 'needed', rule: 'run-end' })
  })
}
