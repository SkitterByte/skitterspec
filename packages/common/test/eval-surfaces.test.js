'use strict'

// feat-run-evals phase 2: where the workflow sent the reader, whether two
// pages offered the same verdict, and whether a claimed pass still read as
// waiting. Each count has its stays-silent case.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { readStops } = require('../src/eval/transcript.js')
const { linkKind, linkCounts, doubleVerdicts, staleWaits, surfaces } = require('../src/eval/surfaces.js')

const FIX = path.join(__dirname, 'fixtures', 'eval')
const HUB = 'http://mac.tail1.ts.net:7770/0123456789abcdef0123456789abcdef/p/app/feat-x'

function reviewsDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-reviews-'))
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof body === 'string' ? body : JSON.stringify(body))
  return dir
}
const turn = (items) => ({ version: 1, items })
const PAGE_WITH_BAR = '<div><span class="verdict-title">Your verdict</span></div>'

// ---- off-hub ------------------------------------------------------------------

test('linkKind: the shape of the first segment decides, and other links are neither', () => {
  assert.strictEqual(linkKind('http://127.0.0.1:7760/7e9e123e7540/feat-x'), 'review')
  assert.strictEqual(linkKind(HUB), 'hub')
  assert.strictEqual(linkKind('https://github.com/SkitterByte/skitterspec/issues/1'), 'other')
  assert.strictEqual(linkKind('not a url'), 'other')
})

test('off-hub: the 2026-12-15 /no-spec fix handed out three review links and no hub link', async () => {
  const { stops } = await readStops(path.join(FIX, 'nospec-2026-12-15.jsonl'))
  assert.deepStrictEqual(linkCounts(stops), { hub: 0, review: 3, other: 0 })
})

test('off-hub stays silent: hub links and other links count nothing against it', () => {
  const stops = [{ links: [HUB, 'https://github.com/x/y/pull/2'] }]
  assert.strictEqual(surfaces(stops).offHub, 0)
  assert.strictEqual(surfaces(stops).hubLinks, 1)
})

// ---- double-verdict ---------------------------------------------------------------

test('double-verdict: an open review on the thread and a verdict bar on the page', () => {
  const dir = reviewsDir({
    'fix-hub-grant-test-clock.turn.json': turn([{ type: 'review', state: 'current', ref: { phases: [1] } }]),
    'fix-hub-grant-test-clock.html': PAGE_WITH_BAR,
  })
  // As the thread drew it before feat-hub-is-the-door: Commit on the thread too.
  const before = () => ['commit', 'commit-continue', 'changes']
  assert.deepStrictEqual(doubleVerdicts(dir, { threadVerdicts: before }), ['fix-hub-grant-test-clock'])
})

test('double-verdict reads 0 for the same store now: the thread offers Request changes, never Commit', () => {
  const page = require('../src/env/specpage.js')
  for (const set of ['committing', 'authoring', 'nospec', 'final', 'midrun']) {
    assert.deepStrictEqual(page.threadVerdicts(set), ['changes'], set)
  }
  const dir = reviewsDir({
    'fix-hub-grant-test-clock.turn.json': turn([{ type: 'review', state: 'current', ref: { phases: [1] } }]),
    'fix-hub-grant-test-clock.html': PAGE_WITH_BAR,
  })
  assert.deepStrictEqual(doubleVerdicts(dir), [])
  assert.strictEqual(surfaces([], { reviewsDir: dir }).doubleVerdict, 0)
})

test('double-verdict stays silent: one surface only, or a review already done', () => {
  const dir = reviewsDir({
    // The thread asks a question, not a verdict: the page's bar is the one surface.
    'a.turn.json': turn([{ type: 'question', state: 'current' }]),
    'a.html': PAGE_WITH_BAR,
    // A review item on the thread, and a page with no verdict bar.
    'b.turn.json': turn([{ type: 'review', state: 'current' }]),
    'b.html': '<p>no bar</p>',
    // The review was answered.
    'c.turn.json': turn([{ type: 'review', state: 'done' }]),
    'c.html': PAGE_WITH_BAR,
    // A turn that cannot be read.
    'd.turn.json': '{not json',
    'd.html': PAGE_WITH_BAR,
  })
  assert.deepStrictEqual(doubleVerdicts(dir), [])
})

// ---- stale-waiting -----------------------------------------------------------------

test('stale-waiting: a claimed pass the engine still answers waiting for', () => {
  const dir = reviewsDir({ 'a.notes.json': { decisions: [{ code: '111111' }, { code: '222222' }] } })
  const states = { 111111: 'claimed', 222222: 'waiting' }
  assert.deepStrictEqual(staleWaits(dir, { passState: (_o, _s, code) => ({ state: states[code] }) }), [{ spec: 'a', code: '222222' }])
})

test('stale-waiting stays silent: a claimed pass, an unknown one, and the real engine over a clean store', () => {
  const dir = reviewsDir({ 'a.notes.json': { decisions: [{ code: '111111' }, { code: '333333' }] } })
  const states = { 111111: 'claimed', 333333: 'unknown' }
  assert.deepStrictEqual(staleWaits(dir, { passState: (_o, _s, code) => ({ state: states[code] }) }), [])
  // The engine itself: the code is in the decision log and not held, so claimed.
  assert.deepStrictEqual(staleWaits(dir), [])
})

test('stale-waiting: the real engine, with the code both held and logged', () => {
  const dir = reviewsDir({
    'a.notes.json': { decisions: [{ code: '444444' }] },
    'a.pending.json': { version: 1, spec: 'a', passes: [{ code: '444444' }] },
  })
  assert.deepStrictEqual(staleWaits(dir), [{ spec: 'a', code: '444444' }])
})

test('surfaces: no reviews folder counts nothing on the store side', () => {
  const r = surfaces([], { reviewsDir: path.join(os.tmpdir(), 'eval-no-such-dir') })
  assert.deepStrictEqual([r.offHub, r.doubleVerdict, r.staleWaiting], [0, 0, 0])
})
