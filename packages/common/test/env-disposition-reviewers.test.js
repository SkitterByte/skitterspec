'use strict'

/**
 * `spec-env disposition --reviewers` — the reviewers run over the whole branch
 * through the CLI, against a real git fixture, with `sh` one-liners as the
 * reviewers (the contract is a command line, so a fake that skipped the shell
 * would prove nothing). Run in a subprocess for the reason
 * env-review-run-reviewers.test.js gives: the run awaits a spawned child.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { findingId } = require('../src/env/disposition.js')

function git(cwd, ...argv) {
  return execFileSync('git', ['-C', cwd, ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

const FINDING = (file, line, severity, message) => JSON.stringify({ path: file, range: { start: { line } }, severity, message })
const sh = (name, command) => ({ name, command, format: 'rdjsonl' })

function scaffold(reviewers = []) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-disprev-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, worktree: { root: '../{repo}-wt', folderPattern: '{slug}' }, review: { reader: 'local', serve: 'never', reviewers } }, null, 2),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\ntwo\nthree\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(
    path.join(specDir, '00-overview.md'),
    '# feat-x\n\n## Phases\n\n| # | Phase | Status | File |\n|---|-------|--------|------|\n| 1 | first | ✅ | [01-first.md](01-first.md) |\n\n## Changelog\n\n- 2026-12-03 — Spec created.\n',
  )
  fs.writeFileSync(path.join(specDir, '01-first.md'), '# Phase 1 — first ✅\n\n- [x] done\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'init')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt/x`)
  git(dir, 'worktree', 'add', '-q', wt, '-b', 'feat/x')
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\nTWO\nthree\n')
  git(wt, 'commit', '-qam', 'work')
  return { dir, wt, overview: path.join(wt, 'specs', 'in-progress', 'feat-x', '00-overview.md') }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

const CLI = path.join(__dirname, '..', 'src', 'cli.js')
function runCli(argv) {
  return execFileSync(
    process.execPath,
    ['-e', `require(${JSON.stringify(CLI)}).run(process.argv.slice(1)).catch((e) => { console.error(e); process.exit(1) })`, ...argv],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  )
}
const disposition = (dir, ...extra) => JSON.parse(runCli(['spec-env', 'disposition', 'feat-x', '--dir', dir, '--json', ...extra]))

test('an ERROR finding over the branch is an open finding, and blocks', () => {
  const { dir } = scaffold([sh('claude', `printf '%s\\n' '${FINDING('app.js', 2, 'ERROR', 'spec not met')}'`)])
  try {
    const d = disposition(dir, '--reviewers')
    assert.strictEqual(d.findings.length, 1)
    assert.strictEqual(d.findings[0].note, 'spec not met')
    assert.strictEqual(d.findings[0].source, 'claude')
    assert.strictEqual(d.clean, false)
  } finally {
    cleanup(dir)
  }
})

test('the reviewer is handed the branch scope', () => {
  const { dir } = scaffold([sh('scope', `printf '%s\\n' '{"path":"app.js","line":1,"severity":"WARNING","message":"'\${scope}'"}'`)])
  try {
    const d = disposition(dir, '--reviewers')
    assert.strictEqual(d.notes[0].note, 'branch')
    assert.strictEqual(d.clean, true, 'a warning is a note, not a block')
  } finally {
    cleanup(dir)
  }
})

test('a disposed finding stops blocking', () => {
  const { dir, overview } = scaffold([sh('claude', `printf '%s\\n' '${FINDING('app.js', 2, 'ERROR', 'spec not met')}'`)])
  try {
    const id = findingId({ source: 'claude', file: 'app.js', note: 'spec not met' })
    fs.appendFileSync(overview, `- 2026-12-03 — Finding disposed: ${id} — dropped: covered by the API test.\n`)
    const d = disposition(dir, '--reviewers')
    assert.deepStrictEqual(d.findings, [])
    assert.strictEqual(d.clean, true)
  } finally {
    cleanup(dir)
  }
})

test('a reviewer that failed is a loose end', () => {
  const { dir } = scaffold([sh('broken', 'echo nope >&2; exit 3')])
  try {
    const d = disposition(dir, '--reviewers')
    assert.strictEqual(d.reviewerProblems.length, 1)
    assert.strictEqual(d.reviewerProblems[0].state, 'failed')
    assert.strictEqual(d.clean, false)
  } finally {
    cleanup(dir)
  }
})

test('stays silent: no reviewers configured says so and stays clean', () => {
  const { dir } = scaffold([])
  try {
    const d = disposition(dir, '--reviewers')
    assert.strictEqual(d.clean, true)
    assert.match(d.reviewersSaid, /none configured/)
  } finally {
    cleanup(dir)
  }
})

test('without --reviewers nothing runs, as before', () => {
  const { dir } = scaffold([sh('claude', `printf '%s\\n' '${FINDING('app.js', 2, 'ERROR', 'spec not met')}'`)])
  try {
    const d = disposition(dir)
    assert.deepStrictEqual(d.findings, [])
    assert.strictEqual(d.clean, true)
    assert.ok(!fs.existsSync(path.join(dir, '.spec-env', 'reviews', 'feat-x.checks.json')))
  } finally {
    cleanup(dir)
  }
})

test('a second run over the same branch reuses the first run\'s findings', () => {
  // The counter lives OUTSIDE the worktree: the branch view includes
  // untracked files, so a counter inside it would change the diff it counts.
  const counter = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-count-')), 'runs')
  const { dir } = scaffold([sh('counting', `echo x >> '${counter}'; printf '%s\\n' '${FINDING('app.js', 2, 'ERROR', 'once')}'`)])
  try {
    disposition(dir, '--reviewers')
    const d = disposition(dir, '--reviewers')
    assert.strictEqual(fs.readFileSync(counter, 'utf8').trim().split('\n').length, 1)
    assert.strictEqual(d.findings.length, 1, 'the cached finding still blocks')
    assert.match(d.reviewersSaid, /reused/)
  } finally {
    cleanup(dir)
  }
})
