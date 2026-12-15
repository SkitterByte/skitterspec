'use strict'

// feat-run-evals phase 2: the scorecard, the committed baseline and the delta.

const { test } = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

const { readStops } = require('../src/eval/transcript.js')
const { scoreStops, formatScore, baselineOf, deltaOf } = require('../src/eval/command.js')
const { surfaces } = require('../src/eval/surfaces.js')

const FIX = path.join(__dirname, 'fixtures', 'eval')

async function report(...names) {
  const stops = []
  for (const n of names) stops.push(...(await readStops(path.join(FIX, `${n}.jsonl`))).stops)
  return {
    window: { since: '2026-12-10T00:00:00.000Z', until: '2026-12-11T00:00:00.000Z', label: '2026-12-10 → 2026-12-11' },
    sessions: names.length,
    unreadable: [],
    ...scoreStops(stops),
    surfaces: surfaces(stops),
  }
}

test('baselineOf: counts, rules and spec names only, and no message text or links', async () => {
  const b = baselineOf(await report('supervised', 'questions', 'nospec-2026-12-15'), '2026-12-15T00:00:00.000Z')
  const text = JSON.stringify(b)
  assert.ok(!/placeholder/.test(text), 'no message text')
  assert.ok(!/https?:\/\//.test(text), 'no links')
  assert.ok(!/"(text|message|content)"\s*:/.test(text), 'no text-shaped keys')
  assert.strictEqual(b.totals.stops, 7)
  assert.strictEqual(b.surfaces.offHub, 12, "four banners, three review links each")
  assert.strictEqual(b.avoidablePerPhase, 0.67, "two greens over three phases seen")
})

test('deltaOf: this run minus the baseline, per count', async () => {
  const base = baselineOf(await report('supervised', 'nospec-2026-12-15'), '2026-12-14T00:00:00.000Z')
  const now = await report('supervised')
  const d = deltaOf(now, base)
  assert.strictEqual(d.since, '2026-12-14T00:00:00.000Z')
  assert.strictEqual(d.stops, -1)
  assert.strictEqual(d.offHub, -3)
  assert.strictEqual(d.avoidable, -1, 'the no-spec fix was a verdict on green')
})

test('deltaOf stays silent: no baseline, or one that is not an object, gives no delta', async () => {
  const now = await report('supervised')
  assert.strictEqual(deltaOf(now, null), null)
  assert.strictEqual(deltaOf(now, 'nonsense'), null)
  // A baseline from an older shape: only the counts both carry are compared.
  assert.deepStrictEqual(deltaOf(now, { recordedAt: 'x', totals: { stops: 2 } }), { since: 'x', stops: 0 })
})

test('formatScore: the surfaces line and the delta line', async () => {
  const r = await report('nospec-2026-12-15')
  r.delta = { since: '2026-12-14T00:00:00.000Z', avoidable: 1, offHub: -2 }
  const text = formatScore(r)
  assert.match(text, /surfaces: {2}3 off-hub link\(s\) · 0 hub link\(s\) · 0 double-verdict · 0 stale-waiting/)
  assert.match(text, /vs baseline \(2026-12-14\): avoidable \+1 · offHub -2/)
})
