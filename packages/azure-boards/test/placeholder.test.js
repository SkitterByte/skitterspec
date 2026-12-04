'use strict'

// bug-azure-placeholder-stripping: Azure's sanitiser deletes tag-shaped tokens
// (`<name>`, `<level|x.y.z>`) from a stored markdown description, even inside
// a code span. The send side must encode them so they survive, and verify must
// REPORT a lost one, never reduce it away.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { compareStored, normalizeLocal, snapshotOf, planChanges, remoteDescriptionEdited } = require('@skitterbyte/skitterspec-sync-core')
const { dialect, encodeForSend, decodeEntities } = require('../src/dialect.js')
const { loadAzureConfig } = require('../src/config.js')
const { markdownCanonicalForCompare } = require('@skitterbyte/skitterspec-provider-kit/src/md-compare.js')
const { azureStores } = require('./_azure-stores.js')

// --- accusing: a dropped placeholder is loss ---------------------------------

test('a stored copy missing <bucket> and <name> reports loss', () => {
  const r = compareStored('path specs/<bucket>/<name>/x', 'path specs///x', { dialect })
  assert.strictEqual(r.ok, false, 'the dropped placeholders were reduced away and verified clean')
})

test('a code span missing <product> and <p> counts every dropped token', () => {
  const sent = 'Run `--<product> <level|x.y.z> [--skip <p>]` now'
  const stored = 'Run `--  [--skip ]` now'
  const r = compareStored(sent, stored, { dialect })
  assert.strictEqual(r.ok, false)
  // product (7) + levelxyz (8) + p (1)
  assert.strictEqual(r.lost, 16, `only ${r.lost} lost characters counted`)
})

test('an encoded body whose stored copy lost <name> anyway reports loss', () => {
  const sent = encodeForSend('Write to `specs/<name>/x` and <name> in prose')
  const r = compareStored(sent, 'Write to `specs//x` and  in prose', { dialect })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.lost, 8)
})

// --- stays silent: encode, store, read back, compare -------------------------

test('<name> in prose and a code span round-trips clean through encode, store and compare', () => {
  const body = 'Run release <name> now, or `release.cjs --<product> <level|x.y.z> [--skip <p>]`.\n\n```sh\nrm -r specs/<bucket>/<name>\n```'
  const sent = encodeForSend(body)
  const stored = azureStores(sent)
  // What Boards would display, and what the adapter's read decodes to.
  assert.strictEqual(decodeEntities(stored), body)
  assert.deepStrictEqual(compareStored(sent, stored, { dialect }).ok, true)
  assert.deepStrictEqual(compareStored(sent, decodeEntities(stored), { dialect }).ok, true)
})

test('encodeForSend leaves comparisons, arrows and comment delimiters byte-identical', () => {
  for (const text of [
    'a < b and c <= d, x <- y, <3',
    '<!-- skitterspec:begin -->\nbody\n<!-- skitterspec:end -->',
    '> a blockquote -> with arrows',
    'qty < 10 AND note <> \'x\'',
  ]) {
    assert.strictEqual(encodeForSend(text), text)
  }
})

test('encodeForSend encodes only the tag-opening <', () => {
  assert.strictEqual(encodeForSend('<name> </div> <?xml> <level|x.y.z>'), '&lt;name> &lt;/div> &lt;?xml> &lt;level|x.y.z>')
  assert.strictEqual(encodeForSend(null), null)
})

// --- repair: a spec mirrored before the fix re-pushes ------------------------

const MIXED = 'Run `release.cjs --<product> <level|x.y.z>` per <name>.'

function specTree(summary = MIXED) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'azure-placeholder-'))
  const dir = path.join(root, 'specs', 'in-progress', 'chore-demo')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, '00-overview.md'),
    `---\nazure_identifier: "AB#7"\n---\n\n# Demo\n\n## Summary\n\n${summary}\n\n## Problem\n\nPlain prose.\n`,
  )
  fs.writeFileSync(
    path.join(dir, '01-ship.md'),
    '---\nazure_item_id: "AB#8"\n---\n\n# Phase 1 — Ship 🔄\n\n**Goal:** write `specs/<bucket>/<name>`.\n\n## Tasks\n\n- [ ] Do it\n',
  )
  return dir
}

// The dialect as 5.4.2 shipped it: no send encoding, and a compare that
// stripped tag-shaped tokens from both sides.
const before = Object.freeze({
  ...dialect,
  encodeForSend: (text) => text,
  canonicalForCompare: (text) =>
    markdownCanonicalForCompare(decodeEntities(String(text == null ? '' : text)).replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*>/g, '')),
})

for (const mode of ['spec', 'summary']) {
  const configs = () => {
    const now = loadAzureConfig('/nonexistent').config
    now.mapping = { ...now.mapping, description: mode }
    return { now, then: { ...now, dialect: before } }
  }

  test(`${mode} mode: a snapshot recorded before the fix plans a description update`, () => {
    const { now, then } = configs()
    const dir = specTree()
    const old = normalizeLocal(dir, then)
    const fresh = normalizeLocal(dir, now)
    assert.ok(fresh.description.includes('&lt;name>'), fresh.description)
    assert.ok(fresh.subIssues[0].goal.includes('&lt;bucket>'), fresh.subIssues[0].goal)
    const plan = planChanges(fresh, snapshotOf(old, then), { linked: true })
    assert.ok(plan.issue && typeof plan.issue.description === 'string', JSON.stringify(plan))
    assert.ok(plan.subIssues.update && plan.subIssues.update.length === 1, JSON.stringify(plan.subIssues))
  })

  test(`${mode} mode: a re-push after the fix is clean and plans nothing more`, () => {
    const { now } = configs()
    const dir = specTree()
    const sent = normalizeLocal(dir, now)
    assert.strictEqual(compareStored(sent.description, azureStores(sent.description), now).ok, true)
    const plan = planChanges(normalizeLocal(dir, now), snapshotOf(sent, now), { linked: true })
    assert.ok(!plan.issue, JSON.stringify(plan.issue))
  })

  // What 5.4.2 left on Boards for a body: sent raw, tokens stripped on store.
  const lossyMirror = (old) => ({ description: decodeEntities(azureStores(old.description)) })

  test(`${mode} mode: after an upgrade, an intact-but-lossy mirror is not called a Boards-side edit`, () => {
    const { now, then } = configs()
    // Only tokens the old compare stripped too: its recorded stream lacks
    // them, and so does the lossy mirror.
    const dir = specTree('Run `release.cjs --<product>` per <name> in specs/<bucket>.')
    const old = normalizeLocal(dir, then)
    assert.strictEqual(remoteDescriptionEdited(snapshotOf(old, then), lossyMirror(old), now), false)
  })

  test(`${mode} mode: a token the old compare missed answers the same before and after the fix`, () => {
    // `<level|x.y.z>` was never stripped by the old compare but was by Azure,
    // so its mirror already read as edited — a warning (apply never refuses
    // on it), once, until the repair push records a fresh snapshot. The fix
    // must not widen that; it does not narrow it either.
    const { now, then } = configs()
    const dir = specTree()
    const old = normalizeLocal(dir, then)
    const snap = snapshotOf(old, then)
    assert.strictEqual(
      remoteDescriptionEdited(snap, lossyMirror(old), now),
      remoteDescriptionEdited(snap, lossyMirror(old), then),
    )
  })
}
