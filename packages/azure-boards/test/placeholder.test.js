'use strict'

// bug-azure-placeholder-stripping: Azure's sanitiser deletes tag-shaped tokens
// (`<name>`, `<level|x.y.z>`) from a stored markdown description, even inside
// a code span. Verify must REPORT that loss, never reduce it away.

const { test } = require('node:test')
const assert = require('node:assert')

const { compareStored } = require('@skitterbyte/skitterspec-sync-core')
const { dialect } = require('../src/dialect.js')

// RED until phase 2 lands the fix; it drops this flag. A todo still runs and
// reports its failure, without failing the suite the branch commits under.
const RED = 'bug-azure-placeholder-stripping phase 2'

test('a stored copy missing <bucket> and <name> reports loss', { todo: RED }, () => {
  const r = compareStored('path specs/<bucket>/<name>/x', 'path specs///x', { dialect })
  assert.strictEqual(r.ok, false, 'the dropped placeholders were reduced away and verified clean')
})

test('a code span missing <product> and <p> counts every dropped token', { todo: RED }, () => {
  const sent = 'Run `--<product> <level|x.y.z> [--skip <p>]` now'
  const stored = 'Run `--  [--skip ]` now'
  const r = compareStored(sent, stored, { dialect })
  assert.strictEqual(r.ok, false)
  // product (7) + levelxyz (8) + p (1)
  assert.strictEqual(r.lost, 16, `only ${r.lost} lost characters counted`)
})
