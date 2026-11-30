'use strict'

// feat-update-detect, phase 2: the update-check hook. It speaks once per
// version per session, words the action by the install's scope, and says
// nothing on every cannot-tell — and it never spawns a process.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'update-check.cjs')
const { decide } = require(HOOK)
const { ensureHooks } = require('../src/env/hooks.js')

const DIST = '@skitterbyte/skitterspec'

function project({ recorded = '25.0.0', installed = '26.0.0', scope, enabled, config } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-uc-')))
  const manifest = { version: 1, distribution: DIST, files: { a: 'x' } }
  if (recorded) manifest.installedVersion = recorded
  if (scope) manifest.scope = scope
  if (enabled === false) manifest.enabled = false
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', '.skitterspec-manifest.json'), JSON.stringify(manifest))
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), config)
  if (installed) {
    const pkg = path.join(dir, 'node_modules', DIST)
    fs.mkdirSync(pkg, { recursive: true })
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: DIST, version: installed }))
  }
  return dir
}

const prompt = (session = 's1') => ({ hook_event_name: 'UserPromptSubmit', session_id: session })
const say = (dir, payload = prompt()) => decide({ payload, projectDir: dir, env: { PATH: '' } })
const text = (out) => out.hookSpecificOutput.additionalContext

test('a newer install is announced once, then silent for the rest of the session', () => {
  const dir = project()
  const first = say(dir)
  assert.strictEqual(first.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
  assert.match(text(first), /26\.0\.0 is installed; this project was last set up by 25\.0\.0/)
  assert.strictEqual(say(dir), null)
})

test('a new session is told again, and so is a newer version in the same session', () => {
  const dir = project()
  say(dir)
  assert.ok(say(dir, prompt('s2')))
  fs.writeFileSync(path.join(dir, 'node_modules', DIST, 'package.json'), JSON.stringify({ name: DIST, version: '26.1.0' }))
  assert.match(text(say(dir)), /26\.1\.0 is installed/)
})

test('SessionStart is announced under its own event name', () => {
  const out = say(project(), { hook_event_name: 'SessionStart', session_id: 's1' })
  assert.strictEqual(out.hookSpecificOutput.hookEventName, 'SessionStart')
})

test('a local install is told to update now; a team install to ask and use /no-spec', () => {
  const local = text(say(project({ scope: 'local' })))
  assert.match(local, /local install/)
  assert.match(local, /run `skitterspec update` now/)
  const team = text(say(project()))
  assert.match(team, /team install/)
  assert.match(team, /ask the user once/)
  assert.match(team, /\/no-spec/)
  assert.match(team, /never on the base branch/)
})

test('an older install is mentioned, and update is ruled out', () => {
  const t = text(say(project({ recorded: '26.0.0', installed: '25.0.0' })))
  assert.match(t, /OLDER/)
  assert.match(t, /do not run update/)
})

test('stays silent: same version, nothing recorded, nothing installed', () => {
  assert.strictEqual(say(project({ installed: '25.0.0' })), null)
  assert.strictEqual(say(project({ recorded: null })), null)
  assert.strictEqual(say(project({ installed: null })), null)
})

test('stays silent: update.detect false, a disabled install, an unparseable config', () => {
  assert.strictEqual(say(project({ config: JSON.stringify({ update: { detect: false } }) })), null)
  assert.strictEqual(say(project({ enabled: false })), null)
  assert.strictEqual(say(project({ config: '{ not json' })), null)
  // A config without the key is not an opt-out.
  assert.ok(say(project({ config: JSON.stringify({ mode: 'worktree' }) })))
})

test('stays silent: another event, or no session id', () => {
  const dir = project()
  assert.strictEqual(say(dir, { hook_event_name: 'PreToolUse', session_id: 's1' }), null)
  assert.strictEqual(say(dir, { hook_event_name: 'UserPromptSubmit' }), null)
})

test('the script runs end to end, prints the context, and exits 0', () => {
  const dir = project()
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(prompt()),
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, PATH: '' },
    encoding: 'utf8',
  })
  assert.strictEqual(r.status, 0)
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /26\.0\.0 is installed/)
})

test('it fails open: garbage on stdin exits 0 and prints nothing', () => {
  const r = spawnSync(process.execPath, [HOOK], { input: 'nope', encoding: 'utf8' })
  assert.strictEqual(r.status, 0)
  assert.strictEqual(r.stdout, '')
})

test('it never spawns a process', () => {
  const src = fs.readFileSync(HOOK, 'utf8')
  assert.doesNotMatch(src, /child_process/)
})

test('init registers it for SessionStart and UserPromptSubmit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-uc-reg-'))
  ensureHooks(dir)
  const settings = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8'))
  for (const event of ['SessionStart', 'UserPromptSubmit']) {
    const cmds = settings.hooks[event].flatMap((g) => g.hooks.map((h) => h.command))
    assert.ok(cmds.some((c) => c.includes('.claude/hooks/update-check.cjs')), event)
  }
  // Idempotent: a second run adds nothing.
  assert.strictEqual(ensureHooks(dir).reason, 'present')
})
