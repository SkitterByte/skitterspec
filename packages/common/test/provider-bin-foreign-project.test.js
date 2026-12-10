'use strict'

/**
 * A provider's own bin run in a project configured for ANOTHER provider
 * (bug-provider-update-foreign-project).
 *
 * `skitterspec-azure-boards update` in a GitHub project used to install the
 * Azure Boards set over it: the GitHub spec-sync skill and rules rewritten,
 * Azure-only skills and specs/.core docs added, nothing said. The base bin
 * already hands install verbs to the configured provider; a provider bin now
 * refuses one aimed at a project that is not its own, naming the bin that is.
 *
 * Built distributions are run, so `pnpm build` first after a source edit.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const { active } = require('../../../scripts/parked.js')

const PKGS = path.join(__dirname, '..', '..')
const PROVIDERS = active(['github', 'linear', 'jira', 'azure-boards'].map((n) => `skitterspec-${n}`)).map((d) =>
  d.replace(/^skitterspec-/, ''),
)
const providerBin = (name) => path.join(PKGS, `skitterspec-${name}`, 'bin', `skitterspec-${name}.js`)

function run(bin, cwd, args) {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', stdin: 'ignore' })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

function fixture() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-foreign-')))
  execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'])
  return dir
}

function configure(dir, provider) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', `${provider}.config.json`), '{}\n')
}

function snapshot(dir) {
  const out = {}
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue
      const p = path.join(at, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) out[path.relative(dir, p).split(path.sep).join('/')] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex')
    }
  }
  walk(dir)
  return out
}

/** A project set up by `owner`'s bin, with `owner` configured. */
function ownedBy(t, owner) {
  const dir = fixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  configure(dir, owner)
  const r = run(providerBin(owner), dir, ['init', '--local', '--yes'])
  assert.strictEqual(r.status, 0, r.stderr)
  return dir
}

for (const owner of PROVIDERS) {
  for (const other of PROVIDERS.filter((p) => p !== owner)) {
    for (const args of [['update'], ['init', '--local', '--yes']]) {
      test(`skitterspec-${other} ${args[0]} in a ${owner} project refuses and writes nothing`, (t) => {
        const dir = ownedBy(t, owner)
        const before = snapshot(dir)
        const r = run(providerBin(other), dir, args)
        assert.notStrictEqual(r.status, 0, `${other} ${args[0]} must refuse a ${owner} project`)
        assert.match(r.stderr, new RegExp(`skitterspec-${owner} ${args[0]}`), r.stderr)
        assert.deepStrictEqual(snapshot(dir), before)
      })
    }
  }

  // Stays silent: the project's own provider updates as it always has.
  test(`skitterspec-${owner} update in its own project says nothing (stays-silent)`, (t) => {
    const dir = ownedBy(t, owner)
    const r = run(providerBin(owner), dir, ['update'])
    assert.strictEqual(r.status, 0, r.stderr)
    assert.doesNotMatch(r.stderr, /refused/)
  })
}

// Stays silent: a project with no provider configured is where a provider's
// init sets one up, so nothing here is foreign.
test('a provider init in a project with no provider configured is not refused (stays-silent)', (t) => {
  const dir = fixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const r = run(providerBin(PROVIDERS[0]), dir, ['init', '--local', '--yes'])
  assert.strictEqual(r.status, 0, r.stderr)
})

// Stays silent: help is never an install.
test('update --help from a foreign provider bin is not refused (stays-silent)', (t) => {
  const [owner, other] = PROVIDERS
  const dir = ownedBy(t, owner)
  const r = run(providerBin(other), dir, ['update', '--help'])
  assert.doesNotMatch(r.stderr, /refused/)
})
