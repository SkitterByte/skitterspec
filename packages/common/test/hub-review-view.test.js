'use strict'

/**
 * bug-hub-review-view: the hub's item view of a spec waiting on a verdict,
 * as seen on a phone on 2026-12-09 (bug-steps-not-needs-you):
 *   1. "Phase 0 of 0 is built" for a spec with no phase files;
 *   2. "Nothing is open on its page" heading a Commit button;
 *   3. Commit offered twice, by the hub card and by the framed page;
 *   4. the framed page scrolling on its own inside the hub page.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { nextAction } = require('../src/env/nextaction.js')
const { sentenceOf } = require('../src/env/inflight.js')
const { itemHtml, verdictsHtml, FIT_JS } = require('../src/hub/page.js')

const flying = (over = {}) => ({ spec: 'bug-a', bucket: 'in-progress', phases: [], gate: 'armed', passes: [], dirty: 5, syncWaits: [], ...over })

test('1. a spec with no phase files never reads "phase 0 of 0"', () => {
  const a = nextAction(flying())
  assert.strictEqual(a.verb, 'verdict')
  assert.doesNotMatch(a.state, /phase 0 of 0/)
  const s = sentenceOf({ found: true, bucket: 'in-progress', next: a })
  assert.doesNotMatch(s, /Phase 0 of 0/)
  assert.strictEqual(s, 'The work is built and waits for your verdict.')
})

// STAYS SILENT: a phased spec keeps its phase words.
test('1. a phased spec still says which phase', () => {
  const a = nextAction(flying({ phases: [{ n: 1, done: true }, { n: 2, done: false }] }))
  assert.strictEqual(sentenceOf({ found: true, bucket: 'in-progress', next: a }), 'Phase 2 of 2 is built and waits for your verdict.')
})

const ROW = { project: 'p', spec: 'bug-a', group: 'needsYou', type: 'review', sentence: 's', served: true, verdicts: ['commit'], pressId: 'hub-1' }

test('2. the verdict card says it waits for a verdict, not that nothing is open', () => {
  const html = verdictsHtml(ROW)
  assert.doesNotMatch(html, /Nothing is open/)
  assert.match(html, /<h3[^>]*>Waiting for your verdict<\/h3>/)
  assert.match(html, /No notes are open on its page/)
})

test('3. when the card offers verdicts, the framed page keeps its own Commit (bug-hub-hides-page-commit)', () => {
  // A long diff puts the card's buttons a screen away from the reader, who
  // then sees only Request changes and Discuss on the page. The page's
  // Commit stays, so it is never missing where the reader is.
  const html = itemHtml(ROW)
  const tag = /<iframe class="pv"[^>]*>/.exec(html)[0]
  assert.doesNotMatch(tag, /data-hide-commit/)
  assert.doesNotMatch(FIT_JS, /v-commit\{display:none/)
})

// STAYS SILENT: with no verdicts on the card (notes open), the page keeps all.
test('3. with no verdicts on the card, the framed page keeps its Commit', () => {
  const html = itemHtml({ ...ROW, verdicts: [] })
  const tag = /<iframe class="pv"[^>]*>/.exec(html)[0]
  assert.doesNotMatch(tag, /data-hide-commit/)
})

test('4. the frame is sized to its page, so only the hub page scrolls', () => {
  const html = itemHtml(ROW)
  assert.match(html, /<iframe class="pv"[^>]*scrolling="no"/)
  assert.match(html, /data-fit/)
  assert.match(FIT_JS, /ResizeObserver/)
  assert.match(FIT_JS, /scrollHeight/)
})
