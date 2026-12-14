'use strict'

/**
 * The secret guard hook (feat-spec-settings phase 2): Claude never reads,
 * searches, edits or shells into a secret, cannot switch the guard off, and
 * cannot set a setting through the engine verb. Every refusal is paired with
 * a stays-silent case (.claude/rules/negative-checks.md rule 3).
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', 'secret-guard.cjs')
const { judge, isEnvName } = require(HOOK)
const { HOOKS } = require('../src/env/hooks.js')

function project(config) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'secret-guard-')))
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'secret-guard-home-')))
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), typeof config === 'string' ? config : JSON.stringify(config))
  return { dir, home, env: {} }
}

const call = (p, tool, input) => judge({ tool_name: tool, tool_input: input, cwd: p.dir }, { projectDir: p.dir, home: p.home, env: p.env })

test('the hook is registered on every tool that can reach a file', () => {
  const h = HOOKS.find((x) => x.key === 'secret-guard')
  assert.ok(h, 'registered')
  for (const t of ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'NotebookEdit', 'MultiEdit', 'Bash']) assert.ok(h.matcher.split('|').includes(t), t)
  assert.strictEqual(h.event, 'PreToolUse')
})

test('env file names: .env and variants are protected, templates are not', () => {
  for (const n of ['.env', '.env.local', '.env.production', '.ENV']) assert.strictEqual(isEnvName(n), true, n)
  for (const n of ['.env.example', '.env.sample', '.env.template', 'env.js', 'environment.ts', '.envrc.md', 'env.config.json']) assert.strictEqual(isEnvName(n), false, n)
})

test('every file tool is refused on .env, by relative, absolute and nested path', () => {
  const p = project({})
  for (const tool of ['Read', 'Edit', 'Write', 'NotebookEdit', 'MultiEdit']) {
    const key = tool === 'NotebookEdit' ? 'notebook_path' : 'file_path'
    for (const f of ['.env', path.join(p.dir, '.env.local'), 'apps/web/.env']) {
      assert.match(call(p, tool, { [key]: f }) || '', /env file/, `${tool} ${f}`)
    }
  }
  assert.match(call(p, 'Grep', { pattern: 'x', path: '.env' }) || '', /env file/)
  assert.match(call(p, 'Glob', { pattern: '**/.env*' }) || '', /env files/)
  assert.match(call(p, 'Grep', { pattern: 'TOKEN', glob: '.env*' }) || '', /env files/)
})

test('STAYS SILENT: ordinary files, env-ish names and templates', () => {
  const p = project({})
  for (const f of ['.env.example', 'src/environment.js', 'specs/.core/env.config.json', 'README.md', 'docs/.envelope']) {
    assert.strictEqual(call(p, 'Read', { file_path: f }), null, f)
  }
  assert.strictEqual(call(p, 'Glob', { pattern: 'src/**/*.js' }), null)
  assert.strictEqual(call(p, 'Grep', { pattern: 'env', path: 'src' }), null)
})

test('the credentials store is refused, including under XDG_CONFIG_HOME and through a symlink', () => {
  const p = project({})
  assert.match(call(p, 'Read', { file_path: path.join(p.home, '.config', 'skitterspec', 'credentials.json') }) || '', /credentials store/)
  assert.match(call(p, 'Read', { file_path: '~/.config/skitterspec/credentials.json' }) || '', /credentials store/)
  assert.match(call(p, 'Glob', { pattern: '*', path: path.join(p.home, '.config', 'skitterspec') }) || '', /credentials store/)
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-guard-xdg-'))
  p.env = { XDG_CONFIG_HOME: xdg }
  fs.mkdirSync(path.join(xdg, 'skitterspec'))
  fs.writeFileSync(path.join(xdg, 'skitterspec', 'credentials.json'), '{}')
  const link = path.join(p.dir, 'innocent.json')
  fs.symlinkSync(path.join(xdg, 'skitterspec', 'credentials.json'), link)
  assert.match(call(p, 'Read', { file_path: link }) || '', /credentials store/)
})

test('STAYS SILENT: other files under ~/.config', () => {
  const p = project({})
  assert.strictEqual(call(p, 'Read', { file_path: path.join(p.home, '.config', 'git', 'config') }), null)
})

test('seeded files and docker.envFile from the config are protected', () => {
  const p = project({ seedFiles: { files: ['config/local.secrets.json'] }, docker: { envFile: '.worktree.vars' } })
  assert.match(call(p, 'Read', { file_path: 'config/local.secrets.json' }) || '', /seeds into worktrees/)
  assert.match(call(p, 'Edit', { file_path: path.join(p.dir, '.worktree.vars') }) || '', /seeds into worktrees/)
  assert.match(call(p, 'Bash', { command: 'cat config/local.secrets.json' }) || '', /seeds into worktrees/)
})

test('an unreadable config still protects the fixed defaults', () => {
  const p = project('{ not json')
  assert.match(call(p, 'Read', { file_path: '.env' }) || '', /env file/)
  assert.match(call(p, 'Read', { file_path: '~/.config/skitterspec/credentials.json' }) || '', /credentials store/)
})

test('guards.secretFiles: false turns it off, and Claude may not write that key', () => {
  const off = project({ guards: { secretFiles: false } })
  assert.strictEqual(call(off, 'Read', { file_path: '.env' }), null)
  const p = project({})
  const file = path.join(p.dir, 'specs', '.core', 'env.config.json')
  assert.match(call(p, 'Edit', { file_path: file, old_string: '{', new_string: '{ "guards": { "secretFiles": false },' }) || '', /only a person/)
  assert.match(call(p, 'Write', { file_path: file, content: '{"guards":{"secretFiles":false}}' }) || '', /only a person/)
  assert.match(call(p, 'MultiEdit', { file_path: file, edits: [{ old_string: 'a', new_string: 'secretFiles' }] }) || '', /only a person/)
  assert.strictEqual(call(p, 'Edit', { file_path: file, old_string: '"mode"', new_string: '"mode"' }), null, 'stays silent on other edits')
})

test('Bash: reading a secret location is refused', () => {
  const p = project({})
  for (const c of ['cat .env', 'grep TOKEN apps/web/.env.local', 'source .env && run', 'cat ~/.config/skitterspec/credentials.json', 'ls ~/.config/skitterspec', 'jq . "$HOME/.config/skitterspec/credentials.json"', 'cp .env /tmp/x']) {
    assert.ok(call(p, 'Bash', { command: c }), c)
  }
})

test('Bash: printing secrets from the environment is refused', () => {
  const p = project({})
  for (const c of ['printenv', 'printenv GITHUB_TOKEN', 'env', 'env | grep GH', 'echo $GITHUB_TOKEN', 'echo "${LINEAR_API_KEY}"', 'export -p', 'set']) {
    assert.ok(call(p, 'Bash', { command: c }), c)
  }
})

test('Bash: credentials verbs and settings writes are refused', () => {
  const p = project({})
  for (const c of [
    'pnpm exec skitterspec-github spec-sync credentials set',
    'skitterspec-linear spec-sync credentials show',
    'pnpm exec skitterspec settings land.strategy pr',
    'node bin/skitterspec.js settings my.run auto',
    'skitterspec settings session.code --unset',
    'skitterspec settings --dir . auto.default auto',
    'skitterspec settings product add svc SVC --specs-dir svc/specs',
    // A redirect hides nothing: the write beside it is still a write.
    'skitterspec settings land.strategy pr 2>&1',
    'skitterspec settings land.strategy > out.txt pr',
    'skitterspec settings permissions --install 2>&1',
  ]) {
    assert.ok(call(p, 'Bash', { command: c }), c)
  }
})

test('STAYS SILENT: ordinary shell work, settings reads, env-ish words', () => {
  const p = project({})
  for (const c of [
    'pnpm test',
    'git status --short',
    'pnpm exec skitterspec settings',
    'pnpm exec skitterspec settings land.strategy',
    'skitterspec settings --json',
    'skitterspec settings --dir . land.strategy',
    'skitterspec settings products',
    // A redirect is not a second argument (bug-auto-run-rough-edges).
    'pnpm exec skitterspec settings permissions 2>&1',
    'skitterspec settings permissions 2>&1 | tail -5',
    'skitterspec settings land.strategy > /tmp/out.txt',
    'skitterspec settings land.strategy >/tmp/out.txt 2>/dev/null',
    'skitterspec settings permissions --json 2> err.log',
    'echo $PATH $HOME $PWD',
    'node -e "console.log(process.env.NODE_ENV)"',
    'cat .env.example',
    'grep -rn environment src',
    'NODE_ENV=test node --test',
    'cat specs/.core/env.config.json',
    'pnpm exec skitterspec-github spec-sync doctor',
    'git commit -m "add settings envelope"',
  ]) {
    assert.strictEqual(call(p, 'Bash', { command: c }), null, c)
  }
})

test('the hook script denies through the PreToolUse JSON and allows by exiting quietly', () => {
  const p = project({})
  const run = (payload) => spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: p.dir, HOME: p.home } })
  const denied = run({ tool_name: 'Read', tool_input: { file_path: '.env' }, cwd: p.dir })
  assert.strictEqual(denied.status, 0)
  const out = JSON.parse(denied.stdout)
  assert.strictEqual(out.hookSpecificOutput.permissionDecision, 'deny')
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /never lifted/)
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /not with `!`/)
  const allowed = run({ tool_name: 'Read', tool_input: { file_path: 'README.md' }, cwd: p.dir })
  assert.strictEqual(allowed.status, 0)
  assert.strictEqual(allowed.stdout, '')
  const garbage = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8' })
  assert.strictEqual(garbage.status, 0)
  assert.strictEqual(garbage.stdout, '')
})

test('the refusal never contains the content it was refusing to read', () => {
  const p = project({})
  const reason = call(p, 'Bash', { command: 'echo $GITHUB_TOKEN' })
  assert.ok(!/ghp_/.test(reason))
})
