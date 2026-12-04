'use strict'

/**
 * `/spec` asks for a contract-first phase when work crosses a service or repo
 * boundary, and writes the consumer's cross-repo wait in one agreed form
 * (feat-contract-first-grill).
 *
 * The rule is prose, so what is checkable is that the shipped skill names it.
 * They read the BUILT distribution, so run `pnpm build` after an asset edit.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting only that
 * "contract" appears. The grill is scoped to item 5, so the assertions are on
 * that item's text, cut out between "5." and "6.".
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const DIST = path.join(__dirname, '..', '..', 'skitterspec', 'assets')
const read = (...p) => fs.readFileSync(path.join(DIST, ...p), 'utf8')
const flat = (s) => s.replace(/\s+/g, ' ')

const spec = read('skills', 'spec', 'SKILL.md')
const item5 = flat(spec.split('  5. **Data / API impact**')[1]?.split('  6. **')[0] ?? '')
const template = flat(spec.split('# Phase 1 — <goal> ⬜')[1]?.split('**Goal:**')[0] ?? '')
const format = flat(read('rules', 'spec-format.md'))

test('item 5 asks whether the change crosses a service or repo boundary', () => {
  assert.ok(item5, 'Phase A item 5 is found')
  assert.match(item5, /crosses a service or repo boundary/)
  assert.match(item5, /who builds the other side/)
})

test('it recommends a contract-first phase 1 and records the answer either way', () => {
  assert.match(item5, /recommend a contract-first phase 1/)
  assert.match(item5, /consumer stub test/)
  assert.match(item5, /Offer, don't impose/)
  assert.match(item5, /record the answer in Decisions either way/)
})

test('it skips the question in silence when one service owns both sides', () => {
  // The stays-silent half: a single-service change must not be grilled about
  // a boundary it does not have.
  assert.match(item5, /one service owns both sides, skip this question in silence/)
})

test('a same-repo epic pair waits with Waits on:, not Blocked on:', () => {
  assert.match(item5, /Two epic members in one repo wait with `Waits on:`/)
})

test('the phase template shows the cross-repo wait form', () => {
  assert.ok(template, 'the phase template header is found')
  assert.match(template, /"release: <repo>\/<spec> phase N"/)
  assert.match(template, /never a Blocked on: line/)
})

test('spec-format names the cross-repo form under Blocked on:', () => {
  const blocked = format.split('`> **Blocked on:**`')[1]?.split('`> **Proven by:**`')[0] ?? ''
  assert.match(blocked, /`release: <repo>\/<spec> phase N`/)
})
