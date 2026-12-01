'use strict'

/**
 * Provider settings in /spec-settings (feat-spec-settings phase 5): each
 * provider's config keys are listed and settable with local validation, and
 * its credential row says set / not set — never the value, and never by
 * running a keyCommand.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { settingsCommand } = require('../src/settings/command.js')
const { ENTRIES } = require('../src/settings/registry.js')
const { credentialPresent } = require('../../provider-kit/src/settings.js')
const { makeRepo } = require('./helpers/repo.js')

const PROVIDERS = {
  github: { mod: require('../../github/src/settings.js'), file: 'github.config.json', base: { github: { owner: 'acme', repo: 'app', project: 3 } }, prefix: 'github', tokenEnv: 'github.auth.tokenEnv' },
  'azure-boards': { mod: require('../../azure-boards/src/settings.js'), file: 'azure-boards.config.json', base: { azure: { orgUrl: 'https://dev.azure.com/acme', project: 'App' } }, prefix: 'azure', tokenEnv: 'azure.auth.tokenEnv' },
  linear: { mod: require('../../linear/src/settings.js'), file: 'linear.config.json', base: { linear: { teamKey: 'ENG' } }, prefix: 'linear', tokenEnv: 'linear.auth.keyEnv' },
  jira: { mod: require('../../jira/src/settings.js'), file: 'jira.config.json', base: { jira: { siteUrl: 'https://acme.atlassian.net', projectKey: 'ENG' } }, prefix: 'jira', tokenEnv: 'jira.auth.tokenEnv' },
}

const TOKEN = 'ghp' + '_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'

function setup(name, extra = {}) {
  const p = PROVIDERS[name]
  const repo = makeRepo({ prefix: '', files: { [`specs/.core/${p.file}`]: JSON.stringify({ ...p.base, ...extra }, null, 2) + '\n' } })
  const entries = ENTRIES.concat(p.mod.settingsEntries())
  const run = (argv) => {
    let out = ''
    const code = settingsCommand(argv, { cwd: repo.dir, out: { write: (s) => (out += s) }, entries })
    return { code, out }
  }
  return { repo, run, p, file: path.join(repo.dir, 'specs', '.core', p.file) }
}

for (const name of Object.keys(PROVIDERS)) {
  test(`${name}: every entry is well-formed, in one group, with one secret row`, () => {
    const entries = PROVIDERS[name].mod.settingsEntries()
    const groups = new Set(entries.map((e) => e.group))
    assert.strictEqual(groups.size, 1)
    const secrets = entries.filter((e) => e.class === 'secret')
    assert.strictEqual(secrets.length, 1)
    assert.strictEqual(secrets[0].name, `${PROVIDERS[name].prefix}.credential`)
    for (const e of entries) {
      assert.ok(e.name.startsWith(`${PROVIDERS[name].prefix}.`), e.name)
      for (const k of ['help', 'detail', 'values']) assert.ok(e[k], `${e.name} ${k}`)
    }
    assert.ok(entries.some((e) => e.name === PROVIDERS[name].tokenEnv), 'the env var name is a plain setting')
  })

  test(`${name}: a key is listed, set in place, and read back`, () => {
    const { run, file, p } = setup(name)
    const listing = run([]).out
    assert.match(listing, new RegExp(`${p.prefix}\\.mapping\\.phases\\s+subissue\\s+team · default`))
    const r = run([`${p.prefix}.mapping.description`, 'summary'])
    assert.strictEqual(r.code, 0, r.out)
    assert.match(r.out, /spec-sync doctor/)
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mapping.description, 'summary')
    assert.strictEqual(run([`${p.prefix}.mapping.description`, 'everything']).code, 1)
  })

  test(`${name}: a token pasted into the env var name is refused and not echoed`, () => {
    const { run, file, p } = setup(name)
    const before = fs.readFileSync(file, 'utf8')
    const r = run([p.tokenEnv, TOKEN])
    assert.strictEqual(r.code, 1)
    assert.ok(!r.out.includes(TOKEN))
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before)
    assert.strictEqual(run([p.tokenEnv, 'MY_TOKEN_VAR']).code, 0, 'a name is fine')
  })

  test(`${name}: the credential row can be read but never set`, () => {
    const { run, p } = setup(name)
    const set = run([`${p.prefix}.credential`, 'anything'])
    assert.strictEqual(set.code, 1)
    assert.match(set.out, /is a secret/)
    assert.match(set.out, /🔒/)
    const show = run([`${p.prefix}.credential`])
    assert.strictEqual(show.code, 0)
    assert.match(show.out, /value:\s+(set|not set|—)/)
  })
}

// ── credentialPresent ──────────────────────────────────────────────────────

function store(xdg, provider, scope, entry) {
  const dir = path.join(xdg, 'skitterspec')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'credentials.json')
  fs.writeFileSync(file, JSON.stringify({ version: 2, providers: { [provider]: { teams: { [scope]: entry } } } }), { mode: 0o600 })
  fs.chmodSync(file, 0o600)
}

const { resolveCredential } = require('../../github/src/credentials.js')
const ghConfig = { github: { owner: 'acme' }, auth: { tokenEnv: 'GITHUB_TOKEN' } }

test('credentialPresent: an env var reports set, naming the var, never the value', () => {
  const r = credentialPresent(resolveCredential, ghConfig, { GITHUB_TOKEN: TOKEN, XDG_CONFIG_HOME: '/nonexistent' })
  assert.deepStrictEqual(r, { present: true, via: 'env GITHUB_TOKEN' })
  assert.ok(!JSON.stringify(r).includes(TOKEN))
})

test('credentialPresent: a store entry reports set, never the value', () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-present-'))
  store(xdg, 'github', 'github.com/acme', { key: TOKEN })
  const r = credentialPresent(resolveCredential, ghConfig, { XDG_CONFIG_HOME: xdg })
  assert.deepStrictEqual(r, { present: true, via: 'credentials store' })
  assert.ok(!JSON.stringify(r).includes(TOKEN))
})

test('credentialPresent: a keyCommand is reported and NOT run', () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-present-'))
  const marker = path.join(xdg, 'ran')
  store(xdg, 'github', 'github.com/acme', { keyCommand: `node -e "require('fs').writeFileSync(${JSON.stringify(marker)}, 'x')"` })
  const r = credentialPresent(resolveCredential, ghConfig, { XDG_CONFIG_HOME: xdg })
  assert.deepStrictEqual(r, { present: true, via: 'keyCommand, not run' })
  assert.ok(!fs.existsSync(marker), 'the command ran')
})

test('credentialPresent: nothing anywhere reports not set', () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-present-'))
  assert.deepStrictEqual(credentialPresent(resolveCredential, ghConfig, { XDG_CONFIG_HOME: xdg }), { present: false, via: null })
})

test('credentialPresent: an unreadable store is cannot tell, not "not set"', () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-present-'))
  store(xdg, 'github', 'github.com/acme', { key: TOKEN })
  fs.chmodSync(path.join(xdg, 'skitterspec', 'credentials.json'), 0o644)
  const r = credentialPresent(resolveCredential, ghConfig, { XDG_CONFIG_HOME: xdg })
  if (process.platform !== 'win32') assert.strictEqual(r.present, null)
  assert.ok(!JSON.stringify(r).includes(TOKEN))
})

test('the listing with a provider never prints a stored token', () => {
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-present-'))
  store(xdg, 'github', 'github.com/acme', { key: TOKEN })
  const prev = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = xdg
  try {
    const { run } = setup('github')
    const out = run([]).out + run(['--json']).out + run(['github.credential']).out
    assert.ok(!out.includes(TOKEN))
    assert.match(run([]).out, /github\.credential\s+set\s+you · credentials store/)
  } finally {
    if (prev === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = prev
  }
})
