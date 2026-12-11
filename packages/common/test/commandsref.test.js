'use strict'

/**
 * `skitterspec commands` (feat-spec-settings phase 6): every shipped command
 * and skill appears, the CLI verbs come from the engine's own help, a filter
 * narrows, and a credentials verb carries no runnable form.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { commandsCommand, gather, frontmatter, cliEntries, OUTSIDE } = require('../src/commandsref.js')
const { HELP } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')

const ASSETS = path.join(__dirname, '..', 'assets')

function install(repo) {
  // The shipped commands and skills, as an install puts them (the {{exec}}
  // token is irrelevant to the listing).
  const cmdDir = path.join(repo.dir, '.claude', 'commands')
  fs.mkdirSync(cmdDir, { recursive: true })
  for (const n of fs.readdirSync(path.join(ASSETS, 'commands'))) fs.copyFileSync(path.join(ASSETS, 'commands', n), path.join(cmdDir, n))
  for (const d of fs.readdirSync(path.join(ASSETS, 'skills'))) {
    const src = path.join(ASSETS, 'skills', d, 'SKILL.md')
    if (!fs.existsSync(src)) continue
    fs.mkdirSync(path.join(repo.dir, '.claude', 'skills', d), { recursive: true })
    fs.copyFileSync(src, path.join(repo.dir, '.claude', 'skills', d, 'SKILL.md'))
  }
}

function run(argv, dir) {
  let out = ''
  const code = commandsCommand(argv, { cwd: dir, out: { write: (s) => (out += s) }, exec: 'pnpm exec' })
  return { code, out }
}

test('every shipped command and skill appears, with who may run it', () => {
  const repo = makeRepo({ prefix: '' })
  install(repo)
  const entries = gather(repo.dir, { exec: 'pnpm exec' })
  for (const n of fs.readdirSync(path.join(ASSETS, 'commands'))) {
    const e = entries.find((x) => x.kind === 'command' && x.name === `/${n.replace(/\.md$/, '')}`)
    assert.ok(e, n)
    const userOnly = /^disable-model-invocation:\s*true$/m.test(fs.readFileSync(path.join(ASSETS, 'commands', n), 'utf8'))
    assert.strictEqual(e.who, userOnly ? 'you only' : 'you or Claude', n)
  }
  for (const d of fs.readdirSync(path.join(ASSETS, 'skills'))) {
    if (!fs.existsSync(path.join(ASSETS, 'skills', d, 'SKILL.md'))) continue
    assert.ok(entries.some((x) => x.kind === 'skill' && x.name === `/${d}`), d)
  }
  assert.strictEqual(entries.find((x) => x.name === '/spec-commands').who, 'you or Claude')
  assert.strictEqual(entries.find((x) => x.name === '/spec-settings').who, 'you only')
})

test('every top-level verb in the help is listed, in this project\'s run form', () => {
  const rows = cliEntries(HELP, 'pnpm exec skitterspec')
  for (const verb of ['init', 'update', 'settings', 'commands', 'products', 'project']) {
    assert.ok(rows.some((r) => r.name === `skitterspec ${verb}` && r.run.startsWith(`pnpm exec skitterspec ${verb}`)), verb)
  }
  assert.ok(rows.some((r) => r.name === 'skitterspec spec-env up'), 'spec-env subcommands one by one')
  assert.ok(!rows.some((r) => r.name === 'skitterspec spec-env' && r.run.endsWith('<cmd>')), 'not the umbrella line')
})

test('hub tailnet is listed as a person\'s to run; the rest of hub is not', () => {
  const rows = cliEntries(HELP, 'pnpm exec skitterspec')
  const tailnet = rows.find((r) => r.name === 'skitterspec hub tailnet')
  assert.ok(tailnet, 'listed')
  assert.strictEqual(tailnet.who, 'you only')
  assert.strictEqual(rows.find((r) => r.name === 'skitterspec hub').who, 'you or Claude')
})

test('a verb without a description is listed with —, not dropped', () => {
  const rows = cliEntries('Usage:\n  skitterspec bare\n\n  skitterspec full    Does a thing.\n', 'x skitterspec')
  assert.deepStrictEqual(rows.map((r) => [r.name, r.description]), [['skitterspec bare', '—'], ['skitterspec full', 'Does a thing.']])
})

test('a filter narrows to matching names and descriptions', () => {
  const repo = makeRepo({ prefix: '' })
  install(repo)
  const { code, out } = run(['settings'], repo.dir)
  assert.strictEqual(code, 0)
  assert.match(out, /matching "settings"/)
  assert.match(out, /\/spec-settings/)
  assert.ok(!out.includes('/spec-bug'))
  assert.match(run(['zzzz-nothing'], repo.dir).out, /nothing matches/)
})

test('--json carries every entry', () => {
  const repo = makeRepo({ prefix: '' })
  install(repo)
  const j = JSON.parse(run(['--json'], repo.dir).out)
  assert.strictEqual(j.ok, true)
  assert.ok(j.commands.length > 40)
  for (const e of j.commands) for (const k of ['kind', 'name', 'run', 'who', 'description']) assert.ok(e[k], `${e.name} ${k}`)
})

test('a configured provider\'s credentials verb is marked and has no runnable form', () => {
  const repo = makeRepo({ prefix: '', files: { 'specs/.core/github.config.json': '{"github":{"owner":"acme","repo":"app","project":1}}\n' } })
  install(repo)
  const entries = gather(repo.dir, { exec: 'pnpm exec' })
  const provider = entries.filter((e) => e.kind === 'provider')
  if (!provider.length) return // the provider bin is not resolvable from a temp repo on this machine: nothing to judge
  const cred = provider.find((e) => /credentials$/.test(e.name))
  assert.ok(cred, 'credentials listed')
  assert.strictEqual(cred.outside, true)
  assert.ok(cred.run.includes(OUTSIDE))
  assert.ok(!cred.run.startsWith('pnpm exec'), 'no runnable form')
  assert.strictEqual(cred.who, 'you, outside Claude')
})

test('frontmatter reads quoted values and unescapes quotes', () => {
  assert.deepStrictEqual(frontmatter('---\nname: x\nargument-hint: "\\"<reason>\\""\ndisable-model-invocation: true\n---\nbody'), {
    name: 'x',
    'argument-hint': '"<reason>"',
    'disable-model-invocation': 'true',
  })
  assert.deepStrictEqual(frontmatter('no frontmatter'), {})
})

test('the footer says secrets are never set through Claude', () => {
  const repo = makeRepo({ prefix: '' })
  assert.match(run([], repo.dir).out, /Secrets are never set through Claude/)
})
