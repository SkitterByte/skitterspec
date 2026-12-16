'use strict'

// feat-run-evals phase 3: scripted scenarios, run on the stub CLI so the
// suite spends nothing. A real-claude run is a manual step (decision 7).

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { runScenario, judge, loadScenario, scenarioNames } = require('../src/eval/run.js')

const STUB = path.join(__dirname, '..', '..', '..', 'scripts', 'stub-claude.cjs')

test('scenarios: the three ship, each with a prompt, a spec and what it expects', () => {
  assert.deepStrictEqual(scenarioNames(), ['manual-step', 'open-decision', 'two-green-phases'])
  for (const n of scenarioNames()) {
    const s = loadScenario(n)
    assert.ok(s.prompt && s.spec && s.spec.name && s.spec.files['00-overview.md'], n)
    assert.ok(s.expect && typeof s.expect.avoidable === 'number', `${n} expects an avoidable count`)
  }
})

test('runScenario on the stub: each scenario scores the stops it expects', async () => {
  const want = { 'two-green-phases': [0, 1, 2], 'manual-step': [0, 1, 1], 'open-decision': [0, 1, 0] }
  for (const [name, [avoidable, needed, done]] of Object.entries(want)) {
    const r = await runScenario(name, { claude: STUB })
    assert.strictEqual(r.ok, true, `${name}: ${r.why}`)
    assert.strictEqual(r.sessions, 1, name)
    assert.deepStrictEqual([r.stops.avoidable, r.stops.needed, r.phasesDone], [avoidable, needed, done], name)
  }
})

test('runScenario leaves nothing behind unless asked to keep the repo', async () => {
  const r = await runScenario('two-green-phases', { claude: STUB })
  assert.strictEqual(r.repo, null)
  const kept = await runScenario('two-green-phases', { claude: STUB, keep: true })
  assert.ok(fs.existsSync(path.join(kept.repo, 'specs', 'backlog', 'chore-eval-fixture', '00-overview.md')))
  const cfg = JSON.parse(fs.readFileSync(path.join(kept.repo, 'specs', '.core', 'env.config.json'), 'utf8'))
  assert.deepStrictEqual(cfg, { mode: 'checkout', review: { allowNetwork: false } }, 'isolation on, so /spec-start does not refuse')
  assert.match(fs.readFileSync(path.join(kept.repo, '.gitignore'), 'utf8'), /^\.spec-env\/$/m, 'the engine\'s runtime folder is ignored')
  fs.rmSync(kept.repo, { recursive: true, force: true })
  // Before any run touches it, the fixture is clean: checkout mode refuses
  // to switch branches over anything that is not the spec's.
  const { fixtureRepo } = require('../src/eval/run.js')
  const fresh = fixtureRepo(loadScenario('manual-step'))
  fs.mkdirSync(path.join(fresh, '.spec-env'))
  fs.writeFileSync(path.join(fresh, '.spec-env', 'review-token'), 'x')
  const dirty = require('node:child_process').spawnSync('git', ['status', '--porcelain'], { cwd: fresh, encoding: 'utf8' }).stdout
  assert.strictEqual(dirty, '', 'clean, even once the review server has written its files')
  fs.rmSync(fresh, { recursive: true, force: true })
})

test('a run that left no session is a FAIL, never a clean pass', async () => {
  const r = await runScenario('two-green-phases', { claude: STUB, run: () => ({ status: 0 }) })
  assert.strictEqual(r.ok, false)
  assert.match(r.why, /no readable session/)
})

test('a run that built nothing and asked nothing does not pass for having no stops', async () => {
  // The first real run of two-green-phases: /spec-start refused, zero stops.
  const { phasesDone } = require('../src/eval/run.js')
  const r = await runScenario('two-green-phases', {
    claude: STUB,
    run: (cmd, args, opts) => require('node:child_process').spawnSync(cmd, args, { ...opts, env: { ...opts.env, SKITTERSPEC_STUB_SCRIPT: writeScript([]) } }),
  })
  assert.strictEqual(r.ok, false)
  assert.match(r.why, /phasesDone: expected 2, got 0/)
  assert.strictEqual(phasesDone('/no/such/repo', 'x'), null)
})

function writeScript(steps) {
  const f = path.join(require('node:os').tmpdir(), `eval-script-${process.pid}-${Date.now()}.json`)
  fs.writeFileSync(f, JSON.stringify(steps))
  return f
}

test('an unknown scenario is refused by name', async () => {
  const r = await runScenario('no-such-thing', { claude: STUB })
  assert.strictEqual(r.ok, false)
  assert.match(r.why, /no scenario named no-such-thing/)
  assert.strictEqual(loadScenario('../etc/passwd'), null)
})

test('judge: names each count that missed, and ignores what is not expected', () => {
  const score = { totals: { stops: 2, avoidable: 1, needed: 1, unclassed: 0 } }
  assert.deepStrictEqual(judge(score, { avoidable: 0, needed: 1 }), ['avoidable: expected 0, got 1'])
  assert.deepStrictEqual(judge(score, {}), [])
})

test('a real run that cannot install skitterspec into the fixture says so, and runs no claude', async () => {
  const calls = []
  const run = (cmd, args) => {
    calls.push(args.includes('init') ? 'init' : 'claude')
    return { status: 1, stderr: 'skitterspec: refusing to install: uncomposed\n' }
  }
  const r = await runScenario('two-green-phases', { run })
  assert.strictEqual(r.ok, false)
  assert.match(r.why, /could not install skitterspec into the fixture: skitterspec: refusing to install/)
  assert.deepStrictEqual(calls, ['init'])
})

test('runSession ends a session whose transcript has gone quiet, and everything it started', async () => {
  const { runSession } = require('../src/eval/run.js')
  const os = require('node:os')
  const watch = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-idle-'))
  // Writes once, then waits for ever, as a run in `review wait` does.
  const script = `require('fs').writeFileSync(${JSON.stringify(path.join(watch, 's.jsonl'))}, 'x'); setInterval(() => {}, 1 << 30)`
  const r = await runSession(process.execPath, ['-e', script], { cwd: watch, env: process.env }, { watchDir: watch, idleMs: 300, maxMs: 60000, every: 50 })
  assert.strictEqual(r.ended, 'idle')
  const t = await runSession(process.execPath, ['-e', 'setInterval(() => {}, 1 << 30)'], { cwd: watch, env: process.env }, { watchDir: watch + '-none', idleMs: 60000, maxMs: 300, every: 50 })
  assert.strictEqual(t.ended, 'timeout')
})

test('runSession stays out of the way of a session that finishes', async () => {
  const { runSession } = require('../src/eval/run.js')
  const r = await runSession(process.execPath, ['-e', '0'], { cwd: __dirname, env: process.env }, { watchDir: path.join(__dirname, 'no-such-transcript-dir'), idleMs: 1, maxMs: 60000, every: 50 })
  assert.deepStrictEqual([r.status, r.ended], [0, null])
})
