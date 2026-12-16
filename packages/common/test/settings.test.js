'use strict'

/**
 * `skitterspec settings` (feat-spec-settings phase 1): the registry, the
 * secret checks, in-place edits, and the command's list / show / set / unset.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const { isSecretKey, looksLikeSecret } = require('../src/settings/secrets.js')
const { ENTRIES, GROUPS, allowedPaths } = require('../src/settings/registry.js')
const { otherKeys } = require('../src/settings/resolve.js')
const { settingsCommand, commitPath } = require('../src/settings/command.js')
const { setJsonPath } = require('../src/env/projectedit.js')
const { makeRepo } = require('./helpers/repo.js')

// Built from pieces so this file never holds a literal that a secret scanner
// would flag; each is shaped exactly like the real thing.
const FAKE = {
  ghp: 'ghp' + '_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8',
  ghpat: 'github' + '_pat_' + '11ABCDEFG0abcdefghijklmnop_qrstuvwxyz0123456789',
  linear: 'lin' + '_api_' + 'abcdefghijklmnop1234567890',
  atlassian: 'ATATT' + '3xFfGF0abcdefghijklmnopqrstu',
  slack: 'xox' + 'b-1234567890-abcdefghij',
  aws: 'AKIA' + 'ABCDEFGHIJKLMNOP',
  azure: 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst',
  jwt: 'eyJ' + 'hbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4fw',
  entropy: 'Zq8x2LmN7vB4kR9tY3wE6uP1oA5sD0fG',
}

function capture(argv, cwd) {
  let out = ''
  const code = settingsCommand(argv, { cwd, out: { write: (s) => (out += s) } })
  return { code, out }
}

const configText = (repo) => fs.readFileSync(path.join(repo.dir, 'specs', '.core', 'env.config.json'), 'utf8')

// ── the registry ───────────────────────────────────────────────────────────

test('every registry entry is complete and in a known group', () => {
  const names = new Set()
  for (const e of ENTRIES) {
    assert.ok(!names.has(e.name), `duplicate ${e.name}`)
    names.add(e.name)
    assert.ok(GROUPS.includes(e.group), `${e.name} group`)
    assert.ok(['team', 'you'].includes(e.scope), `${e.name} scope`)
    assert.ok(['plain', 'guard', 'secret'].includes(e.class), `${e.name} class`)
    for (const k of ['help', 'detail', 'values']) assert.ok(e[k], `${e.name} ${k}`)
    assert.strictEqual(typeof e.parse, 'function', `${e.name} parse`)
    if (e.store === 'env') assert.ok(Array.isArray(e.path) && e.path.length, `${e.name} path`)
  }
})

test('no registry entry is itself a secret-shaped key', () => {
  for (const e of ENTRIES.filter((x) => x.path)) assert.strictEqual(isSecretKey(e.path), false, e.name)
})

test('each validator accepts its values and refuses others', () => {
  const by = (n) => ENTRIES.find((e) => e.name === n)
  assert.deepStrictEqual(by('land.strategy').parse('pr'), { ok: true, value: 'pr' })
  assert.strictEqual(by('land.strategy').parse('merge').ok, false)
  assert.deepStrictEqual(by('guards.projectBoundary').parse('off'), { ok: true, value: false })
  assert.strictEqual(by('guards.projectBoundary').parse('maybe').ok, false)
  assert.deepStrictEqual(by('session.code').parse('abc'), { ok: true, value: 'ABC' })
  assert.deepStrictEqual(by('session.code').parse('off'), { ok: true, value: false })
  assert.strictEqual(by('session.code').parse('ab').ok, false)
  assert.strictEqual(by('baseBranch').parse('release/2026').ok, true)
  assert.strictEqual(by('baseBranch').parse('two words').ok, false)
  assert.strictEqual(by('my.then').parse('pr').ok, true)
  assert.strictEqual(by('mode').parse('docker').ok, false)
})

// ── the secret checks ──────────────────────────────────────────────────────

test('secret-shaped keys are recognised per word', () => {
  for (const k of ['auth.token', 'apiKey', 'api_key', 'github.tokenEnv', 'password', 'credentials.file', 'privateKey', 'x.pat', 'sync.clientSecret']) {
    assert.strictEqual(isSecretKey(k), true, k)
  }
})

test('ordinary keys are not secret-shaped (stays silent)', () => {
  for (const k of ['worktree.root', 'branch.identifierField', 'spec.companionPaths', 'monkey', 'keyboard', 'session.code', 'land.specDocs', 'patch.mode', 'author']) {
    assert.strictEqual(isSecretKey(k), false, k)
  }
})

test('an allowed path escapes the denylist, and only that exact path', () => {
  assert.strictEqual(isSecretKey('auth.tokenEnv', ['auth.tokenEnv']), false)
  assert.strictEqual(isSecretKey('auth.token', ['auth.tokenEnv']), true)
  assert.ok(Array.isArray(allowedPaths()))
})

test('credential-shaped values are caught, each kind', () => {
  for (const [kind, v] of Object.entries(FAKE)) assert.strictEqual(looksLikeSecret(v), true, kind)
  assert.strictEqual(looksLikeSecret(`token=${FAKE.ghp}`), true, 'embedded')
  assert.strictEqual(looksLikeSecret('-----BEGIN RSA PRIVATE KEY-----'), true, 'pem')
})

test('ordinary values do not look like credentials (stays silent)', () => {
  for (const v of [
    '../{repo}-wt',
    '{type}/{slug}',
    'GITHUB_TOKEN',
    'SKITTERSPEC_LINEAR_API_KEY',
    'pnpm install --frozen-lockfile',
    'feat-spec-settings-and-more-things-here',
    'specs/.core/github-base/{identifier}.base.json',
    'release/2026-12',
    'node scripts/docs-freshness.js impact',
    'SkitterByte/skitterspec',
    true,
    3000,
    null,
  ]) {
    assert.strictEqual(looksLikeSecret(v), false, String(v))
  }
})

test('the read-only listing hides a secret-shaped key or value, never printing it', () => {
  const rows = otherKeys({ worktree: { root: '../x' }, apiToken: FAKE.ghp, note: FAKE.linear })
  assert.deepStrictEqual(rows.find((r) => r.path === 'worktree.root'), { path: 'worktree.root', value: '../x', hidden: false })
  for (const p of ['apiToken', 'note']) {
    const r = rows.find((x) => x.path === p)
    assert.strictEqual(r.hidden, true, p)
    assert.strictEqual(r.value, null, p)
  }
})

// ── in-place edits ─────────────────────────────────────────────────────────

test('setJsonPath replaces, inserts and removes, keeping the rest byte for byte', () => {
  const text = '{\n  "mode": "worktree",\n  "setup": ["a", "b"],\n\n  "land": { "strategy": "ff" }\n}\n'
  const replaced = setJsonPath(text, ['land', 'strategy'], 'pr')
  assert.strictEqual(replaced, text.replace('"ff"', '"pr"'))
  const inserted = setJsonPath(text, ['guards', 'projectBoundary'], false)
  assert.ok(inserted.startsWith('{\n  "mode": "worktree",\n  "setup": ["a", "b"],\n\n  "land"'))
  assert.deepStrictEqual(JSON.parse(inserted).guards, { projectBoundary: false })
  const removed = setJsonPath(text, ['mode'], undefined)
  assert.strictEqual(JSON.parse(removed).mode, undefined)
  assert.ok(removed.includes('"setup": ["a", "b"],\n\n  "land"'))
  assert.strictEqual(setJsonPath(text, ['auto', 'then'], undefined), text, 'removing an absent key is a no-op')
})

test('setJsonPath refuses to descend through a non-object', () => {
  assert.throws(() => setJsonPath('{ "land": "ff" }', ['land', 'strategy'], 'pr'), /not an object/)
})

// ── the command ────────────────────────────────────────────────────────────

test('bare lists every setting, grouped, with the secrets footer', () => {
  const repo = makeRepo({ prefix: '', config: { session: { code: 'ABC' } } })
  const { code, out } = capture([], repo.dir)
  assert.strictEqual(code, 0)
  for (const g of GROUPS) assert.ok(out.includes(`\n${g}\n`), g)
  for (const e of ENTRIES) assert.ok(out.includes(e.name), e.name)
  assert.match(out, /session\.code\s+ABC\s+team · env\.config\.json/)
  assert.match(out, /never shown or set through \/spec-settings/)
  assert.match(out, /not with `!`/)
  assert.strictEqual(capture(['help'], repo.dir).out, out)
})

test('a name shows one setting in full', () => {
  const repo = makeRepo({ prefix: '' })
  const { code, out } = capture(['land.strategy'], repo.dir)
  assert.strictEqual(code, 0)
  assert.match(out, /value:\s+ff\s+\(default\)/)
  assert.match(out, /accepts: ff, pr/)
})

test('a team setting is written in place, keeps the file, and says to commit', () => {
  const repo = makeRepo({ prefix: '', config: { mode: 'worktree', setup: ['pnpm i'] } })
  const before = configText(repo)
  const { code, out } = capture(['land.strategy', 'pr'], repo.dir)
  assert.strictEqual(code, 0)
  assert.match(out, /land\.strategy = pr — commit specs\/\.core\/env\.config\.json to keep it/)
  const after = configText(repo)
  assert.strictEqual(JSON.parse(after).land.strategy, 'pr')
  assert.ok(after.startsWith(before.slice(0, before.lastIndexOf('\n}'))))
  assert.strictEqual(capture(['land.strategy', '--unset'], repo.dir).code, 0)
  assert.strictEqual((JSON.parse(configText(repo)).land || {}).strategy, undefined)
})

test('session.code goes through the same edit as spec-env code, and off is false', () => {
  const repo = makeRepo({ prefix: '' })
  assert.strictEqual(capture(['session.code', 'xyz'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(configText(repo)).session.code, 'XYZ')
  assert.strictEqual(capture(['session.code', 'off'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(configText(repo)).session.code, false)
  assert.strictEqual(capture(['session.code', '--unset'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(configText(repo)).session.code, undefined)
})

test('update.detect is listed with its default, set, and read back (feat-settings-update-detect)', () => {
  const repo = makeRepo({ prefix: '' })
  const shown = capture(['update.detect'], repo.dir)
  assert.strictEqual(shown.code, 0)
  assert.match(shown.out, /value:\s+true\s+\(default\)/)
  assert.match(shown.out, /accepts: true, false/)
  assert.match(capture([], repo.dir).out, /\nProject\n[\s\S]*update\.detect/)
  assert.strictEqual(capture(['update.detect', 'false'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(configText(repo)).update.detect, false)
  assert.match(capture(['update.detect'], repo.dir).out, /value:\s+false\s+\(env\.config\.json\)/)
})

test('update.detect refuses a non-boolean and writes nothing', () => {
  const repo = makeRepo({ prefix: '' })
  const before = configText(repo)
  const { code, out } = capture(['update.detect', 'sometimes'], repo.dir)
  assert.strictEqual(code, 1)
  assert.match(out, /expects true or false\. Nothing changed/)
  assert.strictEqual(configText(repo), before)
})

test('update.detect is not among the read-only uncovered keys', () => {
  const rows = otherKeys({ update: { detect: false }, worktree: { root: '../x' } })
  assert.strictEqual(rows.find((r) => r.path === 'update.detect'), undefined)
  assert.ok(rows.find((r) => r.path === 'worktree.root'))
})

test('an invalid value writes nothing', () => {
  const repo = makeRepo({ prefix: '' })
  const before = configText(repo)
  const { code, out } = capture(['land.strategy', 'merge'], repo.dir)
  assert.strictEqual(code, 1)
  assert.match(out, /expects one of ff, pr\. Nothing changed/)
  assert.strictEqual(configText(repo), before)
})

test('a token-shaped value is refused for any key and never echoed', () => {
  const repo = makeRepo({ prefix: '' })
  const before = configText(repo)
  for (const name of ['baseBranch', 'project.name', 'my.ide']) {
    for (const v of Object.values(FAKE)) {
      const { code, out } = capture([name, v], repo.dir)
      assert.strictEqual(code, 1, name)
      assert.ok(!out.includes(v), `${name} echoed the value`)
      assert.match(out, /looks like a credential/)
      assert.match(out, /🔒/)
    }
    const json = capture([name, FAKE.ghp, '--json'], repo.dir).out
    assert.ok(!json.includes(FAKE.ghp), `${name} --json echoed the value`)
  }
  assert.strictEqual(configText(repo), before)
})

test('a secret-shaped name is refused with the warning, read or write', () => {
  const repo = makeRepo({ prefix: '' })
  for (const argv of [['github.token'], ['auth.apiKey', 'x'], ['password', '--unset']]) {
    const { code, out } = capture(argv, repo.dir)
    assert.strictEqual(code, 1, argv.join(' '))
    assert.match(out, /looks like a secret/)
    assert.match(out, /🔒/)
  }
})

test('an unknown ordinary name is refused without the secrets warning', () => {
  const repo = makeRepo({ prefix: '' })
  const { code, out } = capture(['worktree.root', '../x'], repo.dir)
  assert.strictEqual(code, 1)
  assert.match(out, /no setting named worktree\.root/)
  assert.ok(!out.includes('🔒'))
})

test('my.* settings write per-machine state the owning commands read', () => {
  const repo = makeRepo({ prefix: '' })
  assert.strictEqual(capture(['my.run', 'auto'], repo.dir).code, 0)
  assert.strictEqual(capture(['my.then', 'pr'], repo.dir).code, 0)
  const auto = JSON.parse(fs.readFileSync(path.join(repo.dir, '.spec-env', 'auto.json'), 'utf8'))
  assert.deepStrictEqual(auto, { mode: 'auto', then: 'pr' })
  assert.strictEqual(capture(['my.ide', 'cursor'], repo.dir).code, 0)
  const local = JSON.parse(fs.readFileSync(path.join(repo.dir, '.spec-env', 'local.json'), 'utf8'))
  assert.strictEqual(local.ide, 'cursor')
  assert.match(capture([], repo.dir).out, /my\.run\s+auto\s+you · this machine/)
  assert.strictEqual(capture(['my.ide', '--unset'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(repo.dir, '.spec-env', 'local.json'), 'utf8')).ide, undefined)
})

test('a corrupt per-machine file is reported as cannot tell and never written over', () => {
  const repo = makeRepo({ prefix: '' })
  fs.mkdirSync(path.join(repo.dir, '.spec-env'), { recursive: true })
  fs.writeFileSync(path.join(repo.dir, '.spec-env', 'auto.json'), '{ nope')
  assert.match(capture([], repo.dir).out, /my\.run\s+—\s+you · cannot tell/)
  assert.strictEqual(capture(['my.run', 'auto'], repo.dir).code, 1)
  assert.strictEqual(fs.readFileSync(path.join(repo.dir, '.spec-env', 'auto.json'), 'utf8'), '{ nope')
})

test('the listing works with no env.config.json, and a team write refuses', () => {
  const repo = makeRepo({ prefix: '', config: null })
  const { code, out } = capture([], repo.dir)
  assert.strictEqual(code, 0)
  assert.match(out, /land\.strategy\s+ff\s+team · default/)
  const w = capture(['land.strategy', 'pr'], repo.dir)
  assert.strictEqual(w.code, 1)
  assert.match(w.out, /no specs\/\.core\/env\.config\.json here/)
})

test('the settings module never imports the credentials store', () => {
  const dir = path.join(__dirname, '..', 'src', 'settings')
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8')
    assert.ok(!/require\([^)]*credentials/.test(src), `${f} requires credentials`)
    assert.ok(!/credentials\.json/.test(src), `${f} names the store file`)
  }
})

// ── products and gating (phase 4) ─────────────────────────────────────────

const { editProducts } = require('../src/settings/products.js')
const { loadProducts } = require('../src/products.js')
const productsText = (repo) => fs.readFileSync(path.join(repo.dir, 'specs', '.core', 'products.json'), 'utf8')

test('product adopt on a fresh repo makes specs/ the default product, moving nothing', () => {
  const repo = makeRepo({ prefix: '' })
  const { code, out } = capture(['product', 'adopt', 'app', 'apx'], repo.dir)
  assert.strictEqual(code, 0, out)
  assert.match(out, /commit specs\/\.core\/products\.json/)
  const cfg = loadProducts(repo.dir)
  assert.strictEqual(cfg.defaultProduct, 'app')
  assert.deepStrictEqual(cfg.products.map((p) => [p.key, p.code, p.dir]), [['app', 'APX', 'specs']])
})

test('product adopt is refused when products.json exists', () => {
  const repo = makeRepo({ prefix: '' })
  capture(['product', 'adopt', 'app', 'APX'], repo.dir)
  const before = productsText(repo)
  const { code, out } = capture(['product', 'adopt', 'other', 'OTH'], repo.dir)
  assert.strictEqual(code, 1)
  assert.match(out, /already exists/)
  assert.strictEqual(productsText(repo), before)
})

test('product add, code and default change the file, and products reads each back', () => {
  const repo = makeRepo({ prefix: '' })
  capture(['product', 'adopt', 'app', 'APX'], repo.dir)
  assert.strictEqual(capture(['product', 'add', 'svc', 'SVC', '--specs-dir', 'services/svc/specs'], repo.dir).code, 0)
  assert.strictEqual(capture(['product', 'code', 'svc', 'srv'], repo.dir).code, 0)
  assert.strictEqual(capture(['product', 'default', 'svc'], repo.dir).code, 0)
  const cfg = loadProducts(repo.dir)
  assert.strictEqual(cfg.defaultProduct, 'svc')
  assert.deepStrictEqual(cfg.products.find((p) => p.key === 'svc'), { key: 'svc', code: 'SRV', dir: 'services/svc/specs' })
  assert.match(capture([], repo.dir).out, /product\.svc\s+SRV · services\/svc\/specs\/ \(default\)/)
})

test('an invalid product change is refused whole, naming the problem', () => {
  const repo = makeRepo({ prefix: '' })
  capture(['product', 'adopt', 'app', 'APX'], repo.dir)
  const before = productsText(repo)
  for (const [argv, why] of [
    [['product', 'add', 'svc', 'APX', '--specs-dir', 'svc/specs'], /already used by app/],
    [['product', 'add', 'svc', 'SVC', '--specs-dir', '../elsewhere'], /inside the project/],
    [['product', 'add', 'svc', 'SVC', '--specs-dir', 'specs/.core/x'], /specs\/\.core/],
    [['product', 'add', 'svc', 'SV', '--specs-dir', 'svc/specs'], /three letters/],
    [['product', 'add', 'svc', 'SVC'], /--specs-dir <path>/],
    [['product', 'code', 'nope', 'ABC'], /no product nope/],
    [['product', 'default', 'nope'], /no product nope/],
    [['product', 'remove', 'app'], /orphan its specs/],
    [['product', 'rename', 'app', 'web'], /orphan its specs/],
    [['product', 'explode'], /not one of adopt, add, code, default/],
  ]) {
    const { code, out } = capture(argv, repo.dir)
    assert.strictEqual(code, 1, argv.join(' '))
    assert.match(out, why, argv.join(' '))
  }
  assert.strictEqual(productsText(repo), before)
})

test('product changes before adopt are refused with the way in', () => {
  const repo = makeRepo({ prefix: '' })
  const { code, out } = capture(['product', 'add', 'svc', 'SVC', '--specs-dir', 'svc/specs'], repo.dir)
  assert.strictEqual(code, 1)
  assert.match(out, /product adopt <key> <CODE>/)
})

test('a credential-shaped product argument is refused and not echoed', () => {
  assert.deepStrictEqual(editProducts(null, 'adopt', { key: FAKE.ghp, code: 'ABC' }).ok, false)
  const repo = makeRepo({ prefix: '' })
  const { out } = capture(['product', 'adopt', FAKE.ghp, 'ABC'], repo.dir)
  assert.ok(!out.includes(FAKE.ghp))
  assert.match(out, /🔒/)
})

test('gating settings create the config on first set and read back', () => {
  const repo = makeRepo({ prefix: '' })
  assert.match(capture([], repo.dir).out, /gating\.guidance\s+—\s+team · not configured/)
  assert.strictEqual(capture(['gating.guidance', 'docs/flags.md'], repo.dir).code, 0)
  assert.strictEqual(capture(['gating.default', 'none: not user-facing'], repo.dir).code, 0)
  const file = path.join(repo.dir, 'specs', '.core', 'gating.config.json')
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { guidance: 'docs/flags.md', default: 'none: not user-facing' })
  assert.match(capture([], repo.dir).out, /gating\.default\s+none: not user-facing\s+team · gating\.config\.json/)
  assert.strictEqual(capture(['gating.guidance', '--unset'], repo.dir).code, 0)
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).guidance, undefined)
})

test('STAYS SILENT: unsetting gating with no config writes no file', () => {
  const repo = makeRepo({ prefix: '' })
  assert.strictEqual(capture(['gating.default', '--unset'], repo.dir).code, 0)
  assert.ok(!fs.existsSync(path.join(repo.dir, 'specs', '.core', 'gating.config.json')))
})

// ── the path it says to commit (bug-settings-windows-path) ────────────────

// A path to `git add` is spelled with forward slashes on every platform. On
// Windows `path.relative` answers with backslashes, which the Windows release
// gate caught and nothing on macOS or Linux could.
test('the path to commit is spelled with forward slashes, on Windows too', () => {
  assert.strictEqual(
    commitPath('D:\\a\\repo', 'D:\\a\\repo\\specs\\.core\\env.config.json', path.win32),
    'specs/.core/env.config.json',
  )
  assert.strictEqual(commitPath('/a/repo', '/a/repo/specs/.core/products.json', path.posix), 'specs/.core/products.json')
})

test('stays as given: a file that is the tree itself has no relative spelling to print', () => {
  assert.strictEqual(commitPath('/a/repo', '/a/repo', path.posix), '/a/repo')
})
