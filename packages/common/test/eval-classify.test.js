'use strict'

// feat-run-evals phase 1: the stops in a transcript, and whether each was
// needed. Fixtures carry placeholder text only.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { readStops, readText, sessionsFor, encodeDir } = require('../src/eval/transcript.js')
const { classify } = require('../src/eval/classify.js')
const { scoreStops } = require('../src/eval/command.js')

const FIX = path.join(__dirname, 'fixtures', 'eval')
const stopsOf = async (name) => (await readStops(path.join(FIX, `${name}.jsonl`))).stops

// ---- reading the stops ----------------------------------------------------------

test('readStops: a supervised phase stops on its banner, and the page wake ends the turn', async () => {
  const stops = await stopsOf('supervised')
  assert.deepStrictEqual(stops.map((s) => s.kind), ['review', 'review'])
  assert.deepStrictEqual(stops.map((s) => [s.signals.spec, s.signals.phase, s.signals.verdict]), [
    ['feat-x', 1, '✅'],
    ['feat-x', 2, '❌'],
  ])
  assert.strictEqual(stops[1].signals.redTests, true)
})

test('readStops: an auto run that asked nothing has no stops', async () => {
  assert.deepStrictEqual(await stopsOf('auto-quiet'), [])
})

test('readStops: a banner quoted before the turn went on is not a stop', async () => {
  assert.deepStrictEqual(await stopsOf('quoted'), [])
})

test('readStops: a picker, a refused tool, a steps banner and a manual stop', async () => {
  const stops = await stopsOf('questions')
  assert.deepStrictEqual(stops.map((s) => s.kind), ['question', 'permission', 'steps', 'review'])
  assert.strictEqual(stops[3].signals.manual, true)
})

test('readStops: links keep no query, so no pair code leaves the transcript', async () => {
  const [stop] = await stopsOf('nospec-2026-12-15')
  assert.deepStrictEqual(stop.links, [
    'http://127.0.0.1:7760/7e9e123e7540/fix-hub-grant-test-clock',
    'http://192.168.0.241:7760/7e9e123e7540/fix-hub-grant-test-clock',
    'http://100.126.111.34:7760/7e9e123e7540/fix-hub-grant-test-clock',
  ])
  assert.strictEqual(stop.signals.spec, 'fix-hub-grant-test-clock')
  assert.strictEqual(stop.signals.redTests, false, '"0 failed" is green')
})

test('readStops: a stop carries no message text', async () => {
  for (const name of ['supervised', 'questions', 'nospec-2026-12-15']) {
    for (const s of await stopsOf(name)) assert.ok(!JSON.stringify(s).includes('placeholder'), `${name} leaked text`)
  }
})

test('readStops: a file with no readable entry is cannot-tell (stamped 0)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-'))
  const file = path.join(dir, 's.jsonl')
  fs.writeFileSync(file, '{"type":"user","when":"renamed"}\nnot json\n')
  const r = await readStops(file)
  assert.strictEqual(r.stamped, 0)
  assert.deepStrictEqual(r.stops, [])
})

test('readText: the verdict sentence names the spec and phase', () => {
  const t = readText('⚠️ **Phase 2 built** — `feat-foo`, 2 of 4\n')
  assert.strictEqual(t.signals.spec, 'feat-foo')
  assert.strictEqual(t.signals.phase, 2)
  assert.strictEqual(t.banner, null)
})

// ---- sessions of this project only --------------------------------------------------

test('sessionsFor: reads the project and its worktree root, and nothing else', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-root-'))
  const mine = path.join(root, encodeDir('/work/app'))
  const wt = path.join(root, encodeDir('/work/app-wt') + '-feat-x')
  const other = path.join(root, encodeDir('/work/other'))
  for (const d of [mine, wt, other]) fs.mkdirSync(d)
  fs.copyFileSync(path.join(FIX, 'nospec-2026-12-15.jsonl'), path.join(mine, 'a.jsonl'))
  fs.copyFileSync(path.join(FIX, 'supervised.jsonl'), path.join(wt, 'b.jsonl'))
  fs.copyFileSync(path.join(FIX, 'supervised.jsonl'), path.join(other, 'c.jsonl'))
  const r = await sessionsFor({ root, dirs: ['/work/app', '/work/app-wt'], since: new Date(0), until: new Date(8.64e15) })
  assert.strictEqual(r.sessions, 2)
  assert.strictEqual(r.stops.length, 3)
})

// ---- classing --------------------------------------------------------------------

const stop = (kind, signals = {}) => ({ kind, signals: { verdict: null, redTests: false, manual: false, authoring: false, spec: 'feat-x', phase: 1, ...signals } })

test('classify: each rule by name', () => {
  assert.deepStrictEqual(classify(stop('review', { verdict: '✅' })), { cls: 'avoidable', rule: 'verdict-on-green' })
  assert.deepStrictEqual(classify(stop('review', { verdict: '❌' })), { cls: 'needed', rule: 'red-test' })
  assert.deepStrictEqual(classify(stop('review', { verdict: '✅', redTests: true })), { cls: 'needed', rule: 'red-test' })
  assert.deepStrictEqual(classify(stop('question')), { cls: 'needed', rule: 'open-decision' })
  const justified = () => [{ phase: 1, whyPerson: 'eyes on a phone' }]
  const unjustified = () => [{ phase: 1, whyPerson: 'eyes on a phone' }, { phase: 1, whyPerson: null }]
  assert.deepStrictEqual(classify(stop('steps'), { stepsFor: justified }), { cls: 'needed', rule: 'manual-step' })
  assert.deepStrictEqual(classify(stop('steps'), { stepsFor: unjustified }), { cls: 'avoidable', rule: 'could-self-check' })
  assert.deepStrictEqual(classify(stop('review', { verdict: '⚠️', manual: true }), { stepsFor: justified }), { cls: 'needed', rule: 'manual-step' })
})

test('classify stays silent: what no rule matches is unclassed, never avoidable', () => {
  // A spec's own page (Commit & Start), a ⚠️ phase, a refused tool, and steps
  // that cannot be read or were all ticked since.
  assert.strictEqual(classify(stop('review', { verdict: '✅', authoring: true })).cls, 'unclassed')
  assert.strictEqual(classify(stop('review', { verdict: '⚠️' })).cls, 'unclassed')
  assert.strictEqual(classify(stop('permission')).cls, 'unclassed')
  assert.strictEqual(classify(stop('steps'), { stepsFor: () => null }).cls, 'unclassed')
  assert.strictEqual(classify(stop('steps'), { stepsFor: () => [] }).cls, 'unclassed')
  assert.strictEqual(classify(stop('steps'), { stepsFor: () => [{ phase: 2, whyPerson: null }] }).cls, 'unclassed', 'another phase’s step')
})

test('scoreStops: totals, rules and phases seen', async () => {
  const r = scoreStops([...(await stopsOf('supervised')), ...(await stopsOf('questions'))])
  assert.deepStrictEqual(r.totals, { stops: 6, needed: 2, avoidable: 1, unclassed: 3 })
  assert.strictEqual(r.phases, 3)
  assert.strictEqual(r.byRule['verdict-on-green'], 1)
  assert.deepStrictEqual(scoreStops([]).totals, { stops: 0, needed: 0, avoidable: 0, unclassed: 0 })
})

// ---- hand-backs (a headless run's only way to stop) -----------------------------

test('readText + classify: a hand-back with no banner is a stop, classed by its Why', () => {
  const asStop = (text) => {
    const t = require('../src/eval/transcript.js').readText(text)
    return { kind: t.banner || 'handback', signals: t.signals }
  }
  const asks = asStop("⏸ **Spec not started** — `feat-x`, 0 of 1\n\n| | |\n|---|---|\n| **Why** | The spec's open question has no default |\n")
  assert.deepStrictEqual(classify(asks), { cls: 'needed', rule: 'open-decision' })
  const manual = asStop("⚠️ **Phase 1 built** — `feat-x`, 1 of 1\n\n| | |\n|---|---|\n| **Why** | Phase 1's manual step has to be done by a person |\n")
  assert.deepStrictEqual(classify(manual, { stepsFor: () => [{ phase: 1, whyPerson: 'eyes on a phone' }] }), { cls: 'needed', rule: 'manual-step' })
  const refused = asStop("⏸ **`/spec-start` refused: no isolation config** — `feat-x`\n\n| | |\n|---|---|\n| **Why** | no config |\n")
  assert.deepStrictEqual(classify(refused), { cls: 'unclassed', rule: 'handback' })
})

test('readStops stays silent: a ✅ report with no banner finished, and is not a hand-back', async () => {
  assert.deepStrictEqual(await stopsOf('auto-quiet'), [])
})

test('classify: an auto run ending on the page it was told to pause on is run-end, needed', () => {
  const t = require('../src/eval/transcript.js').readText('✅ **Auto run paused for the final review** — `feat-x`, 2 of 2\n\n## ⏸ Review ready — 2 files\n')
  assert.deepStrictEqual(classify({ kind: t.banner, signals: t.signals }), { cls: 'needed', rule: 'run-end' })
  const green = require('../src/eval/transcript.js').readText('✅ **Phase 1 built** — `feat-x`, 1 of 2\n\n## ⏸ Review ready — 2 files\n')
  assert.deepStrictEqual(classify({ kind: green.banner, signals: green.signals }), { cls: 'avoidable', rule: 'verdict-on-green' })
})

test('readStops: a re-armed wait repeating the same stop is one stop; the same stop after a typed answer is a new one', async () => {
  const stops = await stopsOf('rearmed')
  assert.deepStrictEqual(stops.map((s) => s.kind), ['handback', 'handback'])
})

// feat-auto-by-default phase 2: a bug or no-spec run under auto titles its
// one page as the run's end, which is the decision to land and so needed.
test('a bug or no-spec final page under auto is run-end, never verdict-on-green', () => {
  for (const title of ['✅ **Fixed — paused for the final review** — `bug-x`', '✅ **Ready to land — paused for the final review**']) {
    const t = readText(`${title}\n\n| | |\n|---|---|\n| **Next** | the page |\n`)
    assert.strictEqual(t.signals.paused, true, title)
    assert.deepStrictEqual(classify({ kind: 'review', signals: t.signals }), { cls: 'needed', rule: 'run-end' })
  }
})

test('stays silent: a supervised bug\'s green page is still verdict-on-green', () => {
  const t = readText('✅ **Bug fixed** — `bug-x`\n\n| | |\n|---|---|\n| **Next** | the page |\n')
  assert.strictEqual(t.signals.paused, false)
  assert.deepStrictEqual(classify({ kind: 'review', signals: t.signals }), { cls: 'avoidable', rule: 'verdict-on-green' })
})
