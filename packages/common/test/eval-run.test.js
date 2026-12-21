'use strict'

// feat-run-evals phase 3: scripted scenarios, run on the stub CLI so the
// suite spends nothing. A real-claude run is a manual step (decision 7).

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { runScenario, judge, loadScenario, scenarioNames, formatRun, shPath } = require('../src/eval/run.js')

const STUB = path.join(__dirname, '..', '..', '..', 'scripts', 'stub-claude.cjs')

test('scenarios: the four ship, each with a prompt, a spec and what it expects', () => {
  assert.deepStrictEqual(scenarioNames(), ['bug-green', 'manual-step', 'open-decision', 'two-green-phases'])
  for (const n of scenarioNames()) {
    const s = loadScenario(n)
    assert.ok(s.prompt && s.spec && s.spec.name && s.spec.files['00-overview.md'], n)
    assert.ok(s.expect && typeof s.expect.avoidable === 'number', `${n} expects an avoidable count`)
  }
})

test('runScenario on the stub: each scenario scores the stops it expects', async () => {
  const want = { 'bug-green': [0, 1, 0], 'two-green-phases': [0, 1, 2], 'manual-step': [0, 1, 1], 'open-decision': [0, 1, 0] }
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
  assert.deepStrictEqual(cfg, { auto: { default: 'auto' }, mode: 'checkout', review: { allowNetwork: false } }, 'isolation on, so /spec-start does not refuse; the scenario\'s auto default kept')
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

test('two-green-phases runs auto from the project default, not a flag (feat-auto-by-default)', async () => {
  const sc = loadScenario('two-green-phases')
  assert.doesNotMatch(sc.prompt, /--auto/, 'no flag: the config is what makes it auto')
  assert.deepStrictEqual(sc.config, { auto: { default: 'auto' } })
  const r = await runScenario('two-green-phases', { claude: STUB })
  assert.deepStrictEqual([r.ok, r.stops.avoidable, r.stops.needed, r.byRule['run-end']], [true, 0, 1, 1])
})

test('a scenario config cannot widen the review server or drop isolation', () => {
  const { fixtureRepo } = require('../src/eval/run.js')
  const repo = fixtureRepo({ ...loadScenario('manual-step'), config: { mode: 'worktree', review: { allowNetwork: true, reviewers: [] } } })
  const cfg = JSON.parse(fs.readFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), 'utf8'))
  assert.deepStrictEqual([cfg.mode, cfg.review.allowNetwork, cfg.review.reviewers], ['checkout', false, []])
  fs.rmSync(repo, { recursive: true, force: true })
})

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

// bug-windows-canary-eval-red: the hook's line is sourced by a POSIX shell
// (Git Bash on Windows), where `C:\dir` on PATH splits at its colon.
test('the PATH hook names a Windows directory the way its shell reads one', () => {
  assert.strictEqual(shPath('C:\\Users\\me\\AppData\\Local\\Temp\\bin', 'win32'), '/c/Users/me/AppData/Local/Temp/bin')
  assert.strictEqual(shPath('d:\\a\\b', 'win32'), '/d/a/b')
  // Left alone: a path with no drive letter, and every path off Windows.
  assert.strictEqual(shPath('\\\\Mac\\Home\\bin', 'win32'), '\\\\Mac\\Home\\bin')
  assert.strictEqual(shPath('/tmp/C:/bin', 'darwin'), '/tmp/C:/bin')
})

test('a real run puts the engine under test first on the session PATH, not the global one', async () => {
  const os = require('node:os')
  const seen = {}
  const run = (cmd, args, opts) => {
    if (args.includes('init')) return { status: 0 }
    if (cmd === 'claude') {
      const first = String(opts.env.PATH).split(path.delimiter)[0]
      seen.shim = fs.readFileSync(path.join(first, 'skitterspec'), 'utf8')
      seen.dir = first
      // The hook the session will run: its export must put the shim first
      // even after a profile that prepends its own bin directory.
      const cfg = JSON.parse(fs.readFileSync(path.join(opts.cwd, '.claude', 'settings.json'), 'utf8'))
      const hook = cfg.hooks.SessionStart.at(-1).hooks[0].command
      const envFile = path.join(root, 'env.sh')
      require('node:child_process').execFileSync('sh', ['-c', hook], { env: { ...process.env, CLAUDE_ENV_FILE: envFile } })
      seen.after = require('node:child_process').execFileSync('sh', ['-c', `PATH="/usr/local/bin:$PATH"; . "${envFile}"; command -v skitterspec`], { encoding: 'utf8' }).trim()
    }
    return { status: 0 }
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-path-'))
  const r = await runScenario('two-green-phases', { run, root })
  // The shim quotes its paths as JSON, so a Windows path's backslashes are doubled.
  assert.ok(seen.shim.includes(JSON.stringify(path.resolve(__dirname, '..', 'bin', 'skitterspec.js'))), seen.shim)
  assert.strictEqual(fs.existsSync(seen.dir), false, 'the shim goes when the run ends')
  assert.strictEqual(seen.after, shPath(path.join(seen.dir, 'skitterspec')), 'the hook puts the shim first after the profile')
  assert.strictEqual(r.engineCalls, 0)
  assert.match(formatRun(r), /engine: the session never ran this engine/)
  fs.rmSync(root, { recursive: true, force: true })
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
