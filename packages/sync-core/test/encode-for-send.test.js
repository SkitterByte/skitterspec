'use strict'

// The `encodeForSend` dialect hook (bug-azure-placeholder-stripping): the last
// transform on every projected body, applied before anything hashes it.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeLocal, snapshotOf } = require('../index.js')
const { identityDialect } = require('../src/dialect.js')
const { neutralConfig } = require('./_config.js')

function specTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'encode-for-send-'))
  const dir = path.join(root, 'specs', 'in-progress', 'feat-demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '00-overview.md'), '# Demo\n\n## Problem\n\nUse <name> here.\n')
  fs.writeFileSync(path.join(dir, '01-a.md'), '# Phase 1 — A ⬜\n\n**Goal:** write <name>.\n')
  fs.writeFileSync(path.join(dir, '02-b.md'), '# Phase 2 — B ⬜\n\n**Goal:** read <name>.\n')
  return dir
}

const MARK = '⁣'
const marking = (base) => ({ ...base, dialect: { ...base.dialect, encodeForSend: (t) => `${t}${MARK}` } })

test('the identity default leaves every body exactly as it was', () => {
  assert.strictEqual(identityDialect.encodeForSend('a <name> b'), 'a <name> b')
  const cfg = neutralConfig()
  const { encodeForSend, ...withoutHook } = cfg.dialect
  const a = normalizeLocal(specTree(), cfg)
  const b = normalizeLocal(specTree(), { ...cfg, dialect: withoutHook })
  assert.strictEqual(a.description, b.description)
  assert.deepStrictEqual(a.subIssues.map((s) => s.goal), b.subIssues.map((s) => s.goal))
})

test('a provider hook runs once, last, on the description and every sub-issue body', () => {
  const p = normalizeLocal(specTree(), marking(neutralConfig()))
  assert.strictEqual(p.subIssues.length, 2)
  for (const body of [p.description, ...p.subIssues.map((s) => s.goal)]) {
    assert.ok(body.endsWith(MARK), JSON.stringify(body))
    assert.strictEqual(body.split(MARK).length, 2, 'applied more than once')
  }
})

test('the encoded body is what the snapshot hashes, so changing the hook re-plans the push', () => {
  const plain = snapshotOf(normalizeLocal(specTree(), neutralConfig()), neutralConfig())
  const marked = snapshotOf(normalizeLocal(specTree(), marking(neutralConfig())), neutralConfig())
  assert.notStrictEqual(JSON.stringify(plain.issueFields), JSON.stringify(marked.issueFields))
})
