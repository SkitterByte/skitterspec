'use strict'

/**
 * feat-live-edits-follow phase 1 — while a spec is live, its build tree is the
 * primary checkout.
 *
 * `live take` detaches the spec's worktree and hands the branch to the primary
 * checkout, so an edit made in the worktree never reaches the running server.
 * `spec-env resolve` now says where to build (`build:` / `buildTree`), the leak
 * check stands down while live (it says `cannot tell`, never `clean`), and the
 * review gate follows the branch into the primary checkout.
 *
 * The not-live cases are the stays-silent half (`.claude/rules/negative-checks.md`
 * rule 3): nothing changes for a spec that is not live.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const { HOOK_SCRIPT } = require('../src/env/hooks.js')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', path.basename(HOOK_SCRIPT))
const ENGINE = path.join(__dirname, '..', 'bin', 'skitterspec.js')

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-live-build-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\ntwo\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\nTWO\n')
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
  assert.strictEqual(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feat/alpha')
}

const resolveJson = async (dir) =>
  JSON.parse(await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir, '--json']))

function runHook({ cwd, command = 'git commit -m "feat(app): more"' }) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({
      session_id: 's',
      cwd,
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command },
    }),
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SKITTERSPEC_BIN: ENGINE },
  })
  try {
    return JSON.parse(res.stdout).hookSpecificOutput
  } catch {
    return null
  }
}

async function arm(dir) {
  await runQuiet(['spec-env', 'review', 'feat-alpha', '--dir', dir])
  await runQuiet(['spec-env', 'review', 'arm', 'feat-alpha', '--dir', dir, '--phase', '1'])
}

test('not live: build is the worktree, and live is false', async () => {
  const { dir, wt } = scaffold()
  try {
    const r = await resolveJson(dir)
    assert.strictEqual(r.buildTree, wt)
    assert.strictEqual(r.worktree, wt)
    assert.strictEqual(r.live, false)
    const text = await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir])
    assert.match(text, new RegExp(`build:\\s+${wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n`))
    assert.doesNotMatch(text, /hot-reload/)
  } finally {
    cleanup(dir)
  }
})

test('live: build is the primary checkout, and worktree keeps its meaning', async () => {
  const { dir, wt } = scaffold()
  try {
    await takeLive(dir)
    const r = await resolveJson(dir)
    assert.strictEqual(r.buildTree, dir)
    assert.strictEqual(r.live, true)
    assert.strictEqual(r.worktree, wt, 'worktree: still names the worktree on disk')
    const text = await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', wt])
    assert.match(text, /build:\s+.* \(live — edits hot-reload\)/)
  } finally {
    cleanup(dir)
  }
})

test('live: the leak check stands down with cannot tell, never clean', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    const rec = await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir, '--record-primary'])
    assert.match(rec, /no baseline recorded — primary is the build tree while feat-alpha is live/)
    fs.writeFileSync(path.join(dir, 'live-edit.js'), 'x\n')
    const out = await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir, '--assert-primary-clean'])
    assert.match(out, /cannot tell — primary is the build tree while feat-alpha is live/)
    assert.doesNotMatch(out, /primary checkout clean/)
  } finally {
    cleanup(dir)
  }
})

test('not live: the leak check still accuses a write into the primary', async () => {
  const { dir } = scaffold()
  try {
    await runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir, '--record-primary'])
    fs.writeFileSync(path.join(dir, 'leaked.js'), 'x\n')
    await assert.rejects(
      runQuiet(['spec-env', 'resolve', 'feat-alpha', '--dir', dir, '--assert-primary-clean']),
      /appeared in the PRIMARY checkout/,
    )
  } finally {
    cleanup(dir)
  }
})

test('live: an armed gate refuses a commit from the primary checkout', async () => {
  const { dir } = scaffold()
  try {
    await takeLive(dir)
    await arm(dir)
    const decision = runHook({ cwd: dir })
    assert.ok(decision, 'the hook gave an opinion')
    assert.strictEqual(decision.permissionDecision, 'deny')
  } finally {
    cleanup(dir)
  }
})

test('not live: an armed gate leaves a commit on the base branch alone', async () => {
  const { dir } = scaffold()
  try {
    await arm(dir)
    assert.strictEqual(runHook({ cwd: dir }), null)
  } finally {
    cleanup(dir)
  }
})

test('a stale receipt naming a branch the primary is not on answers nothing', async () => {
  const { dir } = scaffold()
  try {
    await arm(dir)
    const { writeReceipt } = require('../src/env/live.js')
    writeReceipt(dir, { registry: '.spec-env/registry.json' }, {
      spec: 'feat-alpha',
      branch: 'feat/alpha',
      holder: 'Test',
      heldSince: '2026-08-03T10:00:00Z',
      baseMainCommit: git(dir, 'rev-parse', 'HEAD'),
    })
    assert.strictEqual(runHook({ cwd: dir }), null, 'primary is on main, so this is no live commit')
  } finally {
    cleanup(dir)
  }
})
