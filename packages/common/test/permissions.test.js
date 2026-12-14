'use strict'

// feat-run-self-checks phase 4: the routine commands a run needs, as a list a
// person installs once. Claude never installs it, and it never allows a push,
// a guard lift, a settings change, credentials, landing or teardown.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const perms = require('../src/settings/permissions.js')
const { judge } = require('../assets/hooks/secret-guard.cjs')

const CONVENTIONS = [
  '- **Typecheck command:** none — plain CommonJS. `pnpm build` composes the distributions.',
  '- **Test command:** `pnpm test` (`node --test`). Single file:',
  '  `node --test packages/common/test/<file>.test.js`.',
].join('\n')

const rules = (opts) => perms.permissionList(opts).map((e) => e.rule)

/** Would Claude Code's prefix match let `command` through one of the rules? */
const allows = (list, command) => list.some((r) => command === r.slice(5, -3) || command.startsWith(r.slice(5, -3) + ' '))

function project(settings) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'perms-')))
  fs.mkdirSync(path.join(dir, '.claude', 'rules'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.claude', 'rules', 'project-conventions.md'), CONVENTIONS)
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'github.config.json'), '{}')
  if (settings !== undefined) fs.writeFileSync(perms.settingsFile(dir), typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2))
  let text = ''
  const run = (argv, person = () => true) => {
    text = ''
    const code = perms.permissionsCommand(argv, { out: { write: (s) => (text += s) }, project: dir, person })
    return { code, text }
  }
  const read = () => JSON.parse(fs.readFileSync(perms.settingsFile(dir), 'utf8'))
  return { dir, run, read, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// ---- the list ---------------------------------------------------------------------

test('the list covers engine verbs, the project\'s test and build commands, and pathspec commits', () => {
  const list = rules({ conventions: CONVENTIONS, providers: ['github'] })
  for (const c of [
    'skitterspec spec-env selfcheck feat-x --phase 1',
    'pnpm exec skitterspec spec-env review feat-x --snapshot',
    'pnpm exec skitterspec spec-env run phase feat-x 2 --commit abc',
    'pnpm exec skitterspec-github spec-sync ref',
    'pnpm exec skitterspec agent bind feat-x',
    'pnpm test',
    'pnpm build',
    'node --test packages/common/test/x.test.js',
    'git add -- a.js b.js',
    'git commit -m "feat: x" -- a.js',
    'git status --short',
  ]) {
    assert.ok(allows(list, c), `should allow: ${c}`)
  }
  assert.strictEqual(new Set(list).size, list.length, 'no rule is listed twice')
})

test('each of these stays out of the list, by name', () => {
  const list = rules({ conventions: CONVENTIONS, providers: ['github', 'linear', 'jira', 'azure-boards'] })
  for (const c of [
    'git push',
    'git push -u origin feat/x',
    'gh pr create',
    'skitterspec spec-env main allow',
    'pnpm exec skitterspec spec-env main allow',
    'skitterspec spec-env project allow other',
    'skitterspec settings',
    'pnpm exec skitterspec settings permissions --install',
    'skitterspec-github spec-sync credentials',
    'pnpm exec skitterspec-github spec-sync credentials set',
    'skitterspec spec-env integrate feat-x --push',
    'skitterspec spec-env down feat-x',
    'skitterspec spec-env prune',
    'skitterspec spec-env hotfix land',
    'skitterspec spec-env live on',
    'git merge main',
    'git reset --hard',
    'git checkout -- .',
    'cat .env',
    'rm -rf x',
  ]) {
    assert.ok(!allows(list, c), `must not allow: ${c}`)
  }
  assert.ok(!list.some((r) => /^Bash\((pnpm exec )?skitterspec(-[a-z-]+)?:\*\)$/.test(r)), 'never a bare binary')
})

test('a convention line with a placeholder, a pipe or no command adds nothing', () => {
  assert.deepStrictEqual(perms.conventionCommands('- **Test command:** `make test | tee log` or `run <file>`', 'Test'), [])
  assert.deepStrictEqual(perms.conventionCommands('- **Typecheck command:** none', 'Typecheck'), [])
  assert.deepStrictEqual(perms.conventionCommands(null, 'Test'), [])
  assert.ok(rules({}).length > 0, 'no conventions file still lists the engine and git')
})

// ---- the listing --------------------------------------------------------------------

test('the listing shows what is missing and writes nothing', () => {
  const p = project({ permissions: { allow: ['Bash(pnpm test:*)'] } })
  try {
    const before = fs.readFileSync(perms.settingsFile(p.dir), 'utf8')
    const r = p.run([])
    assert.strictEqual(r.code, 0)
    assert.match(r.text, /^settings permissions: \d+ routine commands, 1 already allowed/)
    assert.match(r.text, /✓ Bash\(pnpm test:\*\)/)
    assert.match(r.text, /\+ Bash\(pnpm build:\*\)/)
    assert.strictEqual(fs.readFileSync(perms.settingsFile(p.dir), 'utf8'), before)
  } finally {
    p.cleanup()
  }
})

// ---- the install --------------------------------------------------------------------

test('install merges the list and keeps every existing entry, hand-written ones included', () => {
  const p = project({ model: 'x', permissions: { allow: ['Bash(my-own-tool:*)', 'Bash(pnpm test:*)'], deny: ['Bash(curl:*)'], additionalDirectories: ['/wt'] } })
  try {
    const r = p.run(['--install'])
    assert.strictEqual(r.code, 0)
    assert.match(r.text, /installed \d+ entries/)
    const s = p.read()
    assert.strictEqual(s.model, 'x')
    assert.deepStrictEqual(s.permissions.allow.slice(0, 2), ['Bash(my-own-tool:*)', 'Bash(pnpm test:*)'])
    assert.deepStrictEqual(s.permissions.deny, ['Bash(curl:*)'])
    assert.deepStrictEqual(s.permissions.additionalDirectories, ['/wt'])
    assert.strictEqual(s.permissions.allow.filter((x) => x === 'Bash(pnpm test:*)').length, 1)
    assert.ok(s.permissions.allow.includes('Bash(git commit:*)'))
    const again = p.run(['--install'])
    assert.match(again.text, /nothing to install/)
  } finally {
    p.cleanup()
  }
})

test('install creates the file where there is none', () => {
  const p = project()
  try {
    assert.strictEqual(p.run(['--install']).code, 0)
    assert.ok(p.read().permissions.allow.length > 10)
  } finally {
    p.cleanup()
  }
})

test('install refuses when no person is at the terminal, and writes nothing', () => {
  const p = project({ permissions: { allow: [] } })
  try {
    const before = fs.readFileSync(perms.settingsFile(p.dir), 'utf8')
    const r = p.run(['--install'], () => false)
    assert.strictEqual(r.code, 1)
    assert.match(r.text, /refused — .* only a person installs it/)
    assert.strictEqual(fs.readFileSync(perms.settingsFile(p.dir), 'utf8'), before)
  } finally {
    p.cleanup()
  }
})

test('a person at a terminal: never inside a Claude session, never without a TTY', () => {
  const tty = { isTTY: true }
  assert.strictEqual(perms.personAtTerminal({ env: {}, stdin: tty, stdout: tty }), true)
  assert.strictEqual(perms.personAtTerminal({ env: { CLAUDECODE: '1' }, stdin: tty, stdout: tty }), false)
  assert.strictEqual(perms.personAtTerminal({ env: { CLAUDE_CODE_ENTRYPOINT: 'cli' }, stdin: tty, stdout: tty }), false)
  assert.strictEqual(perms.personAtTerminal({ env: {}, stdin: { isTTY: false }, stdout: tty }), false)
  assert.strictEqual(perms.personAtTerminal({ env: {}, stdin: tty, stdout: {} }), false)
})

test('a settings file that is not JSON is left alone, by the listing and the install', () => {
  const p = project('{ not json')
  try {
    for (const argv of [[], ['--install']]) {
      const r = p.run(argv)
      assert.strictEqual(r.code, 1)
      assert.match(r.text, /not readable JSON/)
    }
    assert.strictEqual(fs.readFileSync(perms.settingsFile(p.dir), 'utf8'), '{ not json')
  } finally {
    p.cleanup()
  }
})

// ---- the guard ------------------------------------------------------------------------

test('the secret guard refuses the install from Claude, and lets the listing through', () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'perms-guard-')))
  try {
    const ask = (command) => judge({ tool_name: 'Bash', tool_input: { command }, cwd: dir }, { projectDir: dir, home: dir, env: {} })
    const refused = (r) => Boolean(r && (r.reason || r.decision === 'block' || typeof r === 'string'))
    assert.ok(refused(ask('pnpm exec skitterspec settings permissions --install')), 'the install is refused')
    assert.ok(refused(ask('skitterspec settings permissions --json --install')), 'whatever the flag order')
    assert.ok(!refused(ask('pnpm exec skitterspec settings permissions')), 'the listing passes')
    assert.ok(!refused(ask('skitterspec settings permissions --json')), 'and as JSON')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
