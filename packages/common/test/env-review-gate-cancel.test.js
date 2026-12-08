'use strict'

/**
 * bug-cancel-blocked-by-gate — a cancel owes no verdict.
 *
 * `/spec-cancel` moves the spec to `cancelled/` and commits that move. Where the
 * phase it abandons had ended on its page, the gate was armed, so the hook
 * refused that commit: the operator asked to cancel, gave the reason the skill
 * demands, and the run stopped part-way with the tracker already reading
 * Cancelled. The only exit was a `/spec-skip` the person had to type.
 *
 * THE POSITIVE SIGNAL is the spec's own folder standing in `cancelled/` in its
 * worktree, and nowhere else. Moving it there is the cancellation, so this is
 * not a way around the review: the work under review is being thrown away, and
 * nothing that keeps it can reach this state.
 *
 * MOST OF THIS SUITE IS THE STAYS-SILENT HALF (`.claude/rules/negative-checks.md`
 * rule 3): an in-progress spec is still refused, a spec in `cancelled/` while a
 * copy stays in `in-progress/` is still refused, and the obligation itself is
 * left exactly as it was.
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
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-cancel-gate-')))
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
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  return out
}

function runHook({ cwd, command = 'git commit -m "chore(spec): cancel feat-alpha"' }) {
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
  let decision = null
  try {
    decision = JSON.parse(res.stdout).hookSpecificOutput
  } catch {
    /* no JSON is "no opinion" */
  }
  return decision
}

async function armed(dir) {
  await runQuiet(['spec-env', 'review', 'feat-alpha', '--dir', dir])
  await runQuiet(['spec-env', 'review', 'arm', 'feat-alpha', '--dir', dir, '--phase', '1'])
}

function cancelIn(wt) {
  fs.mkdirSync(path.join(wt, 'specs', 'cancelled'), { recursive: true })
  git(wt, 'mv', 'specs/in-progress/feat-alpha', 'specs/cancelled/feat-alpha')
}

const gateJson = async (dir) =>
  JSON.parse(await runQuiet(['spec-env', 'review', 'gate', 'feat-alpha', '--dir', dir, '--json']))

test('the commit that cancels the spec is let through', async () => {
  // RED BEFORE THE FIX: denied, with the spec moved and nothing committed.
  const { dir, wt } = scaffold()
  try {
    await armed(dir)
    cancelIn(wt)
    assert.strictEqual(runHook({ cwd: wt }), null, 'no opinion: the cancel commits')
  } finally {
    cleanup(dir)
  }
})

test('the gate itself is untouched: a cancel answers nothing on the record', async () => {
  const { dir, wt } = scaffold()
  try {
    await armed(dir)
    cancelIn(wt)
    const gate = await gateJson(dir)
    assert.strictEqual(gate.state, 'armed')
    assert.deepStrictEqual(gate.log, [])
  } finally {
    cleanup(dir)
  }
})

test('stays silent: an in-progress spec is still refused', async () => {
  const { dir, wt } = scaffold()
  try {
    await armed(dir)
    const decision = runHook({ cwd: wt })
    assert.ok(decision, 'a decision was returned')
    assert.strictEqual(decision.permissionDecision, 'deny')
  } finally {
    cleanup(dir)
  }
})

test('stays silent: a copy in cancelled/ beside the in-progress one is still refused', async () => {
  // Only the MOVE is the cancellation. A folder copied into cancelled/ while
  // the spec stays in flight would otherwise be a one-line way past the gate.
  const { dir, wt } = scaffold()
  try {
    await armed(dir)
    fs.cpSync(path.join(wt, 'specs', 'in-progress', 'feat-alpha'), path.join(wt, 'specs', 'cancelled', 'feat-alpha'), {
      recursive: true,
    })
    const decision = runHook({ cwd: wt })
    assert.ok(decision, 'a decision was returned')
    assert.strictEqual(decision.permissionDecision, 'deny')
  } finally {
    cleanup(dir)
  }
})
