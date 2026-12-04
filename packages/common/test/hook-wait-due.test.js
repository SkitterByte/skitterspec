'use strict'

/**
 * The SessionStart line for due waits (feat-wait-reminders): one line when a
 * wait is due or worth asking about, nothing otherwise — and nothing on any
 * cannot-tell. Run as the real script over a real repo, with the engine
 * pointed at this checkout through SKITTERSPEC_BIN.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const { outputFor } = require('../assets/hooks/wait-due.cjs')
const { addDays } = require('../src/env/resume.js')
const { localDay } = require('../src/tada/window.js')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'wait-due.cjs')
const BIN = path.join(__dirname, '..', '..', 'skitterspec', 'bin', 'skitterspec.js')
const TODAY = localDay(new Date())

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}

// A project with one in-progress spec per entry: { name: Blocked on: value }.
function project(specs, { isolation = true } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-waitdue-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  if (isolation) write(dir, 'specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', docker: { enabled: false } }))
  write(dir, '.gitignore', '/.spec-env/\n')
  for (const [name, blocked] of Object.entries(specs)) {
    write(dir, `specs/in-progress/${name}/00-overview.md`, `# ${name}\n\n> **Type:** Feature\n${blocked ? `> **Blocked on:** ${blocked}\n` : ''}\n## Summary\n`)
    write(dir, `specs/in-progress/${name}/01-one.md`, '# Phase 1 ⬜\n')
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  return dir
}

function hook(dir, payload = {}) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: dir, ...payload }),
    env: { ...process.env, SKITTERSPEC_BIN: BIN, CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
    timeout: 20000,
  })
  return { status: r.status, out: r.stdout }
}

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true })

test('one due wait prints one line naming it and the way back', () => {
  const dir = project({ 'feat-a': `deploy: Prod release (until ${addDays(TODAY, -1)})` })
  try {
    const { status, out } = hook(dir)
    assert.strictEqual(status, 0)
    const msg = JSON.parse(out)
    assert.strictEqual(out.trim().split('\n').length, 1)
    assert.match(msg.systemMessage, /^1 wait to look at: feat-a is due — deploy: Prod release · \/spec-resume feat-a$/)
    assert.strictEqual(msg.hookSpecificOutput.additionalContext, msg.systemMessage)
  } finally {
    cleanup(dir)
  }
})

test('several waits name the count and the first, due before ask', () => {
  const dir = project({ 'feat-a': 'release: LSC 4.2 (after 5d)', 'feat-b': `soak (until ${TODAY})` })
  try {
    const msg = JSON.parse(hook(dir).out)
    assert.match(msg.systemMessage, /^2 waits to look at: feat-b is due — soak · \/spec-resume feat-b \(\+1 more · skitterspec todo\)$/)
  } finally {
    cleanup(dir)
  }
})

// STAYS SILENT: a healthy project whose waits are all still running.
test('stays silent: only waiting lines, or no waits at all', () => {
  const dir = project({
    'feat-a': `deploy: Prod (until ${addDays(TODAY, 3)})`,
    'feat-b': `deploy: Prod (after 5d, check ${addDays(TODAY, 2)})`,
    'feat-c': 'waiting on ops',
    'feat-d': null,
  })
  try {
    const { status, out } = hook(dir)
    assert.strictEqual(status, 0)
    assert.strictEqual(out, '')
  } finally {
    cleanup(dir)
  }
})

// STAYS SILENT: every cannot-tell is silence, never an error line.
test('stays silent: no isolation, no engine, a /clear, or another event', () => {
  const bare = project({ 'feat-a': `x (until ${TODAY})` }, { isolation: false })
  const due = project({ 'feat-a': `x (until ${TODAY})` })
  try {
    assert.strictEqual(hook(bare).out, '')
    const noEngine = spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: due }),
      env: { ...process.env, SKITTERSPEC_BIN: path.join(due, 'no-such-engine'), CLAUDE_PROJECT_DIR: due },
      encoding: 'utf8',
    })
    assert.strictEqual(noEngine.status, 0)
    assert.strictEqual(noEngine.stdout, '')
    assert.strictEqual(hook(due, { source: 'clear' }).out, '')
    assert.strictEqual(hook(due, { hook_event_name: 'UserPromptSubmit' }).out, '')
  } finally {
    cleanup(bare)
    cleanup(due)
  }
})

test('outputFor says nothing for output it cannot read', () => {
  for (const s of ['', 'not json', '{"ok":false}', '{"ok":true,"line":null}', '{"ok":true,"line":"  "}']) {
    assert.strictEqual(outputFor('SessionStart', s), null, s)
  }
})

test('the hook is registered on SessionStart', () => {
  const { HOOKS } = require('../src/env/hooks.js')
  const entry = HOOKS.find((h) => h.key === 'wait-due')
  assert.ok(entry)
  assert.strictEqual(entry.event, 'SessionStart')
  assert.strictEqual(entry.script, '.claude/hooks/wait-due.cjs')
})
