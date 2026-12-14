'use strict'

// feat-run-self-checks phase 1: a phase's `## Self-checks` are run by the run,
// recorded, and a `fail` (never a `cannot-tell`) exits non-zero.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const sc = require('../src/env/selfcheck.js')
const { validateReport } = require('../src/env/report.js')

const CLI = path.join(__dirname, '..', 'bin', 'skitterspec.js')
const F = '```'

const PHASE = (checks) => `# Phase 1 — Thing ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

## Tasks

- [ ] Build it

## Self-checks

${checks}

## Notes

- [ ] not a check
`

const CHECK = (title, script, expect, mark = ' ') => `- [${mark}] ${title}

  ${F}sh
  ${script}
  ${F}

${expect === null ? '' : `  - Expect: ${expect}\n`}`

const parse = (text) => sc.parseSelfChecks(text.split('\n'))
const fake = (answers) => {
  const calls = []
  const spawn = (body, opts) => {
    calls.push({ body, opts })
    return answers[calls.length - 1] || { status: 0, stdout: '', stderr: '' }
  }
  return { spawn, calls }
}

// ---- the parser ---------------------------------------------------------------

test('parse: each top-level checkbox is a check with its script and Expect', () => {
  const checks = parse(PHASE(CHECK('Verb runs', 'echo hi', 'prints hi') + CHECK('Second', 'true', 'exit 0', 'x')))
  assert.strictEqual(checks.length, 2)
  assert.deepStrictEqual(
    checks.map((c) => [c.n, c.text, c.done, c.script.lang, c.script.body, c.expect]),
    [
      [1, 'Verb runs', false, 'sh', 'echo hi', 'prints hi'],
      [2, 'Second', true, 'sh', 'true', 'exit 0'],
    ],
  )
})

test('parse stays silent: no section, an empty section, and a Manual steps section are no checks', () => {
  assert.deepStrictEqual(parse('# Phase 1 — X ⬜\n\n## Tasks\n\n- [ ] a\n'), [])
  assert.deepStrictEqual(parse('## Self-checks\n\nNone yet.\n\n## Notes\n'), [])
  assert.deepStrictEqual(parse(`## Manual steps\n\n- [ ] Do it\n\n  ${F}sh\n  ls\n  ${F}\n`), [])
})

// ---- the judge ----------------------------------------------------------------

test('judge: exit, prints and json each pass and fail on what ran', () => {
  assert.strictEqual(sc.judge('exit 0', { exit: 0, output: '' }).status, 'pass')
  assert.strictEqual(sc.judge('exit 0', { exit: 2, output: '' }).status, 'fail')
  assert.strictEqual(sc.judge('exit 3', { exit: 3, output: '' }).status, 'pass')
  assert.strictEqual(sc.judge('prints sandbox: down', { exit: 0, output: 'x\nsandbox: down\n' }).status, 'pass')
  assert.strictEqual(sc.judge('prints "two words"', { exit: 0, output: 'two words' }).status, 'pass')
  assert.strictEqual(sc.judge('prints nope', { exit: 0, output: 'yes' }).status, 'fail')
  assert.strictEqual(sc.judge('json needs.permission = 0', { exit: 0, output: '{"needs":{"permission":0}}' }).status, 'pass')
  assert.strictEqual(sc.judge('json a.0.b = yes', { exit: 0, output: '{"a":[{"b":"yes"}]}' }).status, 'pass')
  assert.strictEqual(sc.judge('json needs.permission = 0', { exit: 0, output: '{"needs":{"permission":2}}' }).status, 'fail')
  assert.match(sc.judge('json x = 1', { exit: 0, output: 'not json' }).reason, /not JSON/)
  assert.match(sc.judge('json x = 1', { exit: 0, output: '{}' }).reason, /not in the output/)
})

test('judge stays silent: an Expect it cannot read, or none, is cannot-tell and never a fail', () => {
  assert.strictEqual(sc.judge('the card turns green', { exit: 1, output: '' }).status, 'cannot-tell')
  assert.strictEqual(sc.judge(null, { exit: 1, output: '' }).status, 'cannot-tell')
  assert.strictEqual(sc.judge('', { exit: 0, output: '' }).status, 'cannot-tell')
})

// ---- the runner ---------------------------------------------------------------

test('run: each open check runs in the cwd with the timeout, and is judged', () => {
  const checks = parse(PHASE(CHECK('A', 'echo one', 'prints one') + CHECK('B', 'false', 'exit 0')))
  const { spawn, calls } = fake([{ status: 0, stdout: 'one\n', stderr: '' }, { status: 1, stdout: '', stderr: 'boom' }])
  const results = sc.runSelfChecks(checks, { cwd: '/wt', timeoutMs: 5000, spawn })
  assert.deepStrictEqual(results.map((r) => r.status), ['pass', 'fail'])
  assert.strictEqual(results[1].output, 'boom')
  assert.strictEqual(calls[0].opts.cwd, '/wt')
  assert.strictEqual(calls[0].opts.timeout, 5000)
})

test('run: a script that times out is a fail that says so', () => {
  const checks = parse(PHASE(CHECK('Slow', 'sleep 999', 'exit 0')))
  const { spawn } = fake([{ status: null, stdout: '', stderr: '', error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }) }])
  const [r] = sc.runSelfChecks(checks, { cwd: '/wt', timeoutMs: 2000, spawn })
  assert.strictEqual(r.status, 'fail')
  assert.match(r.reason, /timed out after 2s/)
})

test('run: json reads stdout alone, so a warning on stderr does not break it', () => {
  const checks = parse(PHASE(CHECK('J', 'x', 'json ok = true')))
  const { spawn } = fake([{ status: 0, stdout: '{"ok":true}', stderr: 'warning: deprecated' }])
  assert.strictEqual(sc.runSelfChecks(checks, { cwd: '/wt', spawn })[0].status, 'pass')
})

test('run stays silent: a ticked check, a check with no script, a non-shell block and a global kill are not run', () => {
  const text = PHASE(
    CHECK('Done', 'echo x', 'exit 0', 'x') +
      '- [ ] No script\n\n  - Expect: exit 0\n\n' +
      `- [ ] Query\n\n  ${F}sql\n  select 1\n  ${F}\n\n  - Expect: exit 0\n\n` +
      CHECK('Kill', 'pkill -n -f "claude -p"', 'exit 0'),
  )
  const { spawn, calls } = fake([])
  const results = sc.runSelfChecks(parse(text), { cwd: '/wt', spawn })
  assert.strictEqual(calls.length, 0, 'nothing was spawned')
  assert.deepStrictEqual(results.map((r) => r.status), ['pass', 'cannot-tell', 'cannot-tell', 'cannot-tell'])
  assert.strictEqual(results[0].skipped, true)
  assert.match(results[3].reason, /pkill and killall/)
  assert.strictEqual(sc.tally(results).fail, 0)
})

test('run: --rerun runs a ticked check again', () => {
  const { spawn, calls } = fake([{ status: 0, stdout: '', stderr: '' }])
  sc.runSelfChecks(parse(PHASE(CHECK('Done', 'true', 'exit 0', 'x'))), { cwd: '/wt', spawn, all: true })
  assert.strictEqual(calls.length, 1)
})

// ---- the record, the ticks and the report row --------------------------------------

function specFixture(phaseText) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'selfcheck-')))
  const specDir = path.join(root, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n')
  fs.writeFileSync(path.join(specDir, '01-thing.md'), phaseText)
  return { root, specDir, reviews: path.join(root, '.spec-env', 'reviews'), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('record: results are kept per phase, passed boxes are ticked, and the row summarises them', () => {
  const f = specFixture(PHASE(CHECK('A', 'echo one', 'prints one') + CHECK('B', 'false', 'exit 0') + CHECK('C', 'x', 'looks right')))
  try {
    const found = sc.readSelfChecks(f.specDir, 1)
    const { spawn } = fake([{ status: 0, stdout: 'one', stderr: '' }, { status: 1, stdout: '', stderr: '' }, { status: 0, stdout: '', stderr: '' }])
    const results = sc.runSelfChecks(found.checks, { cwd: f.root, spawn })
    sc.writeRecord(f.reviews, 'feat-x', 1, results, 'T1')
    assert.strictEqual(sc.tickPassed(found.file, results), 1)
    const after = sc.readSelfChecks(f.specDir, 1).checks
    assert.deepStrictEqual(after.map((c) => c.done), [true, false, false])
    assert.match(fs.readFileSync(found.file, 'utf8'), /- \[ \] not a check/, 'a checkbox outside the section is left alone')
    assert.strictEqual(sc.readRecord(f.reviews, 'feat-x').phases['1'].results.length, 3)
    const row = sc.summaryFor(f.reviews, 'feat-x', 1)
    assert.match(row, /^1 passed, 1 failed, 1 cannot tell · run by the run · B \(expected exit 0, got exit 1\); C /)
    assert.ok(validateReport([{ field: 'Tests', value: 'x' }, { field: 'Self-checks', value: row }, { field: 'Notes', value: 'n' }]).rows.map((r) => r.field).join() === 'Tests,Self-checks,Notes')
  } finally {
    f.cleanup()
  }
})

test('record stays silent: no record, an unreadable one and a phase with none give no row', () => {
  const f = specFixture(PHASE(''))
  try {
    assert.strictEqual(sc.summaryFor(f.reviews, 'feat-x', 1), null)
    fs.mkdirSync(f.reviews, { recursive: true })
    fs.writeFileSync(sc.recordPath(f.reviews, 'feat-x'), 'not json')
    assert.strictEqual(sc.summaryFor(f.reviews, 'feat-x', 1), null)
    assert.strictEqual(sc.readSelfChecks(f.specDir, 7), null, 'a phase file that is not there is cannot-tell, not no checks')
  } finally {
    f.cleanup()
  }
})

// ---- the verb -----------------------------------------------------------------

function repoFixture(phaseText) {
  const f = specFixture(phaseText)
  const git = (...a) => spawnSync('git', a, { cwd: f.root, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.invalid')
  git('config', 'user.name', 'T')
  fs.mkdirSync(path.join(f.root, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(f.root, 'specs', '.core', 'env.config.json'), JSON.stringify({ mode: 'checkout' }))
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  const run = (...a) => spawnSync(process.execPath, [CLI, 'spec-env', 'selfcheck', 'feat-x', ...a], { cwd: f.root, encoding: 'utf8' })
  return { ...f, run }
}

const nodeCmd = (code) => `"${process.execPath}" -e "${code}"`

test('verb: a passing phase exits 0, records and ticks', () => {
  const f = repoFixture(PHASE(CHECK('Says hi', nodeCmd("console.log('hi there')"), 'prints hi there')))
  try {
    const r = f.run('--phase', '1', '--json')
    assert.strictEqual(r.status, 0, r.stderr + r.stdout)
    const out = JSON.parse(r.stdout)
    assert.deepStrictEqual([out.phase, out.pass, out.fail], [1, 1, 0])
    assert.ok(fs.existsSync(out.record))
    assert.match(fs.readFileSync(path.join(f.specDir, '01-thing.md'), 'utf8'), /- \[x\] Says hi/)
  } finally {
    f.cleanup()
  }
})

test('verb: a red check exits non-zero and ticks nothing', () => {
  const f = repoFixture(PHASE(CHECK('Fails', nodeCmd('process.exit(4)'), 'exit 0')))
  try {
    const r = f.run('--phase', '1')
    assert.strictEqual(r.status, 1)
    assert.match(r.stdout, /FAIL · 1\. Fails/)
    assert.match(fs.readFileSync(path.join(f.specDir, '01-thing.md'), 'utf8'), /- \[ \] Fails/)
  } finally {
    f.cleanup()
  }
})

test('verb stays silent: no section, and only cannot-tell checks, both exit 0', () => {
  const none = repoFixture('# Phase 1 — Thing ⬜\n\n> Spec: [00-overview.md](00-overview.md) · **Status:** Not started\n\n## Tasks\n\n- [ ] a\n')
  try {
    const r = none.run('--phase', '1')
    assert.strictEqual(r.status, 0)
    assert.match(r.stdout, /no self-checks/)
    assert.ok(!fs.existsSync(sc.recordPath(none.reviews, 'feat-x')), 'nothing to record')
  } finally {
    none.cleanup()
  }
  const vague = repoFixture(PHASE(CHECK('Vague', nodeCmd('process.exit(1)'), 'it looks right')))
  try {
    const r = vague.run('--phase', '1')
    assert.strictEqual(r.status, 0)
    assert.match(r.stdout, /cannot tell · 1\. Vague/)
  } finally {
    vague.cleanup()
  }
})
