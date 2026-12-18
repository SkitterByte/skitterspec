'use strict'

// feat-auto-by-default: /spec-init asks for the run mode, writes the key only
// for auto, and leaves the shipped fallback supervised.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const text = fs.readFileSync(path.join(__dirname, '..', 'assets', 'skills', 'spec-init', 'SKILL.md'), 'utf8')
const section = text.split('## 0a. Run mode')[1]?.split('\n## ')[0] ?? ''

test('spec-init asks auto or supervised, between workspace mode and gating', () => {
  assert.ok(section, 'a "## 0a. Run mode" section exists')
  assert.ok(text.indexOf('## 0. Workspace mode') < text.indexOf('## 0a. Run mode'))
  assert.ok(text.indexOf('## 0a. Run mode') < text.indexOf('## 0b. Release gating'))
})

test('auto writes auto.default; supervised writes nothing; a set value is not re-asked', () => {
  assert.match(section, /"auto": \{ "default": "auto" \}/)
  assert.match(section, /\*\*Supervised writes nothing\.\*\*/)
  assert.match(section, /Skip the question when `auto\.default` is already set/)
})

test('the shipped fallback stays supervised', () => {
  const { resolveRun } = require('../src/env/run.js')
  assert.strictEqual(resolveRun({ config: {} }).mode, 'supervised')
})
