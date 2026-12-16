'use strict'

/**
 * feat-live-edits-follow phase 2 — migrations written while live.
 *
 * Edits made while a spec is live land on the live copy, migrations included.
 * The engine says so: `live take` records the HEAD it left the primary
 * checkout on, and `live status` and the page's `live:` line name every
 * migration file changed since. Under `live.refusedReach: "snapshot"`,
 * `live snapshot` takes the database copy a take did not, so release can
 * still undo it.
 *
 * The stays-silent half (`.claude/rules/negative-checks.md` rule 3): a
 * non-migration edit, an older receipt with no `headAtTake`, and a spec that
 * is not live all print nothing.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const { readReceipt, writeReceipt, liveStateLine, migrationsSinceTake } = require('../src/env/live.js')

const CFG = { registry: '.spec-env/registry.json' }
const NODE = JSON.stringify(process.execPath)
const SNAPSHOT = `${NODE} -e "require('fs').writeFileSync(process.env.SPEC_ENV_SNAPSHOT, 'db')"`
const RESTORE = `${NODE} -e "0"`

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold(live = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-live-edits-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({
      baseBranch: 'main',
      docker: { enabled: false },
      review: { reader: 'local', serve: 'never' },
      live: { migrations: ['db/migrations/**'], ...live },
    }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'two\n')
  git(wt, 'commit', '-q', '-am', 'phase work')
  return { dir, wt }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function runQuiet(argv) {
  const orig = process.stdout.write
  const origErr = process.stderr.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  process.stderr.write = () => true
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
    process.stderr.write = origErr
  }
  return out
}

async function takeLive(dir) {
  const out = await runQuiet(['spec-env', 'live', 'take', 'feat-alpha', '--dir', dir])
  assert.match(out, /is live on the primary checkout/, out)
}

function writeMigration(dir, name = '002_add_col.sql') {
  fs.mkdirSync(path.join(dir, 'db', 'migrations'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'db', 'migrations', name), 'ALTER TABLE t ADD c int;\n')
}

test('the take records the HEAD it left the primary checkout on', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    assert.strictEqual(readReceipt(dir, CFG).headAtTake, git(dir, 'rev-parse', 'HEAD'))
  } finally {
    cleanup(dir)
  }
})

test('a migration written while live is named by status, text and json', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    writeMigration(dir)
    const text = await runQuiet(['spec-env', 'live', 'status', '--dir', dir])
    assert.match(text, /migrations changed since take: db\/migrations\/002_add_col\.sql/)
    const json = JSON.parse(await runQuiet(['spec-env', 'live', 'status', '--dir', dir, '--json']))
    assert.deepStrictEqual(json.migrationsSinceTake, ['db/migrations/002_add_col.sql'])
  } finally {
    cleanup(dir)
  }
})

test('a committed migration still counts as changed since take', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    writeMigration(dir)
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'migration')
    const text = await runQuiet(['spec-env', 'live', 'status', '--dir', dir])
    assert.match(text, /migrations changed since take: db\/migrations\/002_add_col\.sql/)
  } finally {
    cleanup(dir)
  }
})

test('stays silent: a non-migration edit while live', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    fs.writeFileSync(path.join(dir, 'app.js'), 'three\n')
    const text = await runQuiet(['spec-env', 'live', 'status', '--dir', dir])
    assert.doesNotMatch(text, /migrations changed/)
    const json = JSON.parse(await runQuiet(['spec-env', 'live', 'status', '--dir', dir, '--json']))
    assert.strictEqual(json.migrationsSinceTake, undefined)
  } finally {
    cleanup(dir)
  }
})

test('stays silent: an older receipt with no headAtTake is cannot-tell', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    const { headAtTake, ...older } = readReceipt(dir, CFG)
    assert.ok(headAtTake)
    writeReceipt(dir, CFG, older)
    writeMigration(dir)
    const text = await runQuiet(['spec-env', 'live', 'status', '--dir', dir])
    assert.doesNotMatch(text, /migrations changed/)
  } finally {
    cleanup(dir)
  }
})

test('the page live: line names the migrations, and only when there are some', () => {
  const on = { state: 'on', holder: null, url: null, reason: null }
  assert.doesNotMatch(liveStateLine(on), /migrations/)
  assert.match(liveStateLine({ ...on, migrations: ['db/migrations/002.sql'] }), /; migrations changed since take: db\/migrations\/002\.sql$/)
})

test('migrationsSinceTake: three states', () => {
  const patterns = ['db/migrations/**']
  assert.strictEqual(migrationsSinceTake({}, ['db/migrations/a.sql'], patterns), null, 'no headAtTake')
  assert.strictEqual(migrationsSinceTake({ headAtTake: 'abc' }, null, patterns), null, 'no diff')
  assert.deepStrictEqual(migrationsSinceTake({ headAtTake: 'abc' }, ['app.js'], patterns), [])
  assert.deepStrictEqual(
    migrationsSinceTake({ headAtTake: 'abc' }, ['db/migrations/b.sql', 'app.js', 'db/migrations/a.sql', 'db/migrations/a.sql'], patterns),
    ['db/migrations/a.sql', 'db/migrations/b.sql'],
  )
})

test('live snapshot stores one on the receipt, then release restores it', async () => {
  const { dir } = scaffold({ refusedReach: 'snapshot', snapshot: SNAPSHOT, restore: RESTORE })
  try {
    await takeLive(dir)
    assert.strictEqual(readReceipt(dir, CFG).snapshot, undefined, 'a code-only take snapshots nothing')
    const out = await runQuiet(['spec-env', 'live', 'snapshot', '--dir', dir])
    assert.match(out, /restored on release/, out)
    const snap = readReceipt(dir, CFG).snapshot
    assert.ok(snap && fs.existsSync(snap.path), 'the snapshot file was written and recorded')
    const again = await runQuiet(['spec-env', 'live', 'snapshot', 'feat-alpha', '--dir', dir])
    assert.match(again, /already held/)
    assert.strictEqual(readReceipt(dir, CFG).snapshot.path, snap.path, 'no second copy')
    const rel = await runQuiet(['spec-env', 'live', 'release', '--dir', dir])
    assert.match(rel, /restored:\s+the database from/, rel)
  } finally {
    cleanup(dir)
  }
})

test('live snapshot refuses when nothing is live', async () => {
  const { dir } = scaffold({ refusedReach: 'snapshot', snapshot: SNAPSHOT, restore: RESTORE })
  try {
    const out = await runQuiet(['spec-env', 'live', 'snapshot', '--dir', dir])
    assert.match(out, /blocked — nothing is live/)
  } finally {
    cleanup(dir)
  }
})

test('live snapshot refuses a project that does not snapshot', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    const out = await runQuiet(['spec-env', 'live', 'snapshot', '--dir', dir])
    assert.match(out, /blocked — this project does not snapshot/)
    assert.strictEqual(readReceipt(dir, CFG).snapshot, undefined)
  } finally {
    cleanup(dir)
  }
})

test('live snapshot refuses a spec other than the live one', async () => {
  const { dir } = scaffold({ refusedReach: 'snapshot', snapshot: SNAPSHOT, restore: RESTORE })
  try {
    await takeLive(dir)
    const out = await runQuiet(['spec-env', 'live', 'snapshot', 'feat-beta', '--dir', dir])
    assert.match(out, /blocked — feat-alpha is live, not feat-beta/)
  } finally {
    cleanup(dir)
  }
})

test('the review render prints the migrations on its live: line', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    writeMigration(dir)
    const out = await runQuiet(['spec-env', 'review', 'feat-alpha', '--dir', dir])
    assert.match(out, /live:\s+on.*; migrations changed since take: db\/migrations\/002_add_col\.sql/)
  } finally {
    cleanup(dir)
  }
})
