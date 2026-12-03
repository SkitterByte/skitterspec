'use strict'

/**
 * `.spec-env/env.config.local.json` — a person's own reviewers, on this
 * machine only (feat-local-reviewers). Unit half against `loadEnvConfig`, and
 * a CLI half proving a spec worktree reads the primary checkout's file.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { loadEnvConfig } = require('../src/env/config.js')

const TEAM = { name: 'team', command: 'team-review', format: 'rdjsonl' }
const MINE = { name: 'mine', command: 'node mine.js ${base}', format: 'rdjsonl' }

function project({ committed = { review: { reviewers: [TEAM] } }, local } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-localcfg-'))
  if (committed) {
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify(committed))
  }
  if (local !== undefined) {
    fs.mkdirSync(path.join(dir, '.spec-env'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.spec-env', 'env.config.local.json'), typeof local === 'string' ? local : JSON.stringify(local))
  }
  return dir
}

const names = (cfg) => cfg.review.reviewers.map((r) => r.name)

test('local reviewers run after the committed ones', () => {
  const { config, local } = loadEnvConfig(project({ local: { review: { reviewers: [MINE] } } }))
  assert.deepStrictEqual(names(config), ['team', 'mine'])
  assert.strictEqual(config.review.reviewers[1].command, 'node mine.js ${base}')
  assert.deepStrictEqual(local.notes, [])
})

test('a local reviewer works with no committed reviewers, and with no committed config at all', () => {
  assert.deepStrictEqual(names(loadEnvConfig(project({ committed: { review: {} }, local: { review: { reviewers: [MINE] } } })).config), ['mine'])
  assert.deepStrictEqual(names(loadEnvConfig(project({ committed: null, local: { review: { reviewers: [MINE] } } })).config), ['mine'])
})

test('stays silent: no local file changes nothing and says nothing', () => {
  const { config, local } = loadEnvConfig(project())
  assert.deepStrictEqual(names(config), ['team'])
  assert.deepStrictEqual(local.notes, [])
  assert.deepStrictEqual(local.bad, [])
})

test('a file that is not JSON is reported and ignored, never fatal', () => {
  const { config, local } = loadEnvConfig(project({ local: '{ nope' }))
  assert.deepStrictEqual(names(config), ['team'])
  assert.match(local.notes[0], /not valid JSON/)
})

test('keys other than review.reviewers are reported and ignored', () => {
  const { config, local } = loadEnvConfig(
    project({ local: { review: { reviewers: [MINE], required: false }, guards: { secretFiles: false } } }),
  )
  assert.deepStrictEqual(names(config), ['team', 'mine'])
  assert.strictEqual(config.review.required, true, 'a local file cannot turn the review gate off')
  assert.ok(local.notes.some((n) => /"review\.required" is not allowed/.test(n)))
  assert.ok(local.notes.some((n) => /"guards" is not allowed/.test(n)))
})

test('a malformed local entry is dropped and reported, the good ones kept', () => {
  const { config, local } = loadEnvConfig(project({ local: { review: { reviewers: [{ command: 'x' }, MINE] } } }))
  assert.deepStrictEqual(names(config), ['team', 'mine'])
  assert.deepStrictEqual(local.bad, [{ index: 0, reason: 'has a command but no name' }])
})

/* ==========================================================================
 * Through the CLI, from a spec worktree
 * ========================================================================== */

function git(cwd, ...argv) {
  return execFileSync('git', ['-C', cwd, ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

test('a spec worktree reads the primary checkout\'s local reviewers', () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-localcli-')))
  const wtRoot = path.resolve(dir, `../${path.basename(dir)}-wt`)
  try {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 'test@example.com')
    git(dir, 'config', 'user.name', 'Test')
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'specs', '.core', 'env.config.json'),
      JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, worktree: { root: '../{repo}-wt', folderPattern: '{slug}' }, review: { reader: 'local', serve: 'never' } }),
    )
    fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
    fs.writeFileSync(path.join(dir, 'app.js'), 'one\n')
    const specDir = path.join(dir, 'specs', 'in-progress', 'feat-x')
    fs.mkdirSync(specDir, { recursive: true })
    fs.writeFileSync(path.join(specDir, '00-overview.md'), '# feat-x\n\n| # | Phase | Status | File |\n|---|---|---|---|\n| 1 | a | ✅ | [01-a.md](01-a.md) |\n')
    fs.writeFileSync(path.join(specDir, '01-a.md'), '# Phase 1 ✅\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'init')
    const wt = path.join(wtRoot, 'x')
    git(dir, 'worktree', 'add', '-q', wt, '-b', 'feat/x')
    fs.writeFileSync(path.join(wt, 'app.js'), 'ONE\n')
    git(wt, 'commit', '-qam', 'work')
    fs.mkdirSync(path.join(dir, '.spec-env'), { recursive: true })
    const finding = JSON.stringify({ path: 'app.js', line: 1, severity: 'ERROR', message: 'mine found it' })
    fs.writeFileSync(
      path.join(dir, '.spec-env', 'env.config.local.json'),
      JSON.stringify({ review: { reviewers: [{ name: 'mine', command: `printf '%s\\n' '${finding}'`, format: 'rdjsonl' }] } }),
    )
    const CLI = path.join(__dirname, '..', 'src', 'cli.js')
    const out = execFileSync(
      process.execPath,
      ['-e', `require(${JSON.stringify(CLI)}).run(process.argv.slice(1)).catch((e) => { console.error(e); process.exit(1) })`, 'spec-env', 'disposition', 'feat-x', '--reviewers', '--json'],
      { cwd: wt, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const d = JSON.parse(out)
    assert.strictEqual(d.findings.length, 1)
    assert.strictEqual(d.findings[0].source, 'mine')
    assert.strictEqual(d.findings[0].note, 'mine found it')
  } finally {
    try {
      git(dir, 'worktree', 'prune')
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wtRoot, { recursive: true, force: true })
  }
})
