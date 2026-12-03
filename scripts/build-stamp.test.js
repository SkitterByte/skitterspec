'use strict'

/** build-dist.js stamps each distribution with the commit it was built from. */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { buildStamp, writeStamp } = require('./build-dist.js')

const fakeGit = (answers) => (_cwd, args) => answers[args[0]] === undefined ? null : answers[args[0]]

test('a clean tree stamps the commit, not dirty', () => {
  assert.deepStrictEqual(buildStamp('/x', fakeGit({ 'rev-parse': 'abc123def456', status: '' })), { commit: 'abc123def456', dirty: false })
})

test('uncommitted changes stamp dirty', () => {
  assert.deepStrictEqual(buildStamp('/x', fakeGit({ 'rev-parse': 'abc123def456', status: ' M src/a.js' })), { commit: 'abc123def456', dirty: true })
})

test('stays silent: no git writes no stamp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-stamp-'))
  const stamp = buildStamp('/x', fakeGit({}))
  assert.strictEqual(stamp, null)
  writeStamp(dir, stamp)
  assert.ok(!fs.existsSync(path.join(dir, 'build-info.json')))
})

test('a stamp is written as build-info.json in src', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-stamp-'))
  writeStamp(dir, { commit: 'abc123def456', dirty: false })
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'build-info.json'), 'utf8')), { commit: 'abc123def456', dirty: false })
})

test('a real build carries a stamp its CLI reads', () => {
  const { execFileSync } = require('node:child_process')
  const root = path.join(__dirname, '..')
  const cli = path.join(root, 'packages', 'skitterspec', 'bin', 'skitterspec.js')
  if (!fs.existsSync(path.join(root, 'packages', 'skitterspec', 'src', 'build-info.json'))) return // unbuilt checkout: nothing to read
  const out = execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim()
  assert.match(out, /^\d+\.\d+\.\d+\S* \([0-9a-f]{12}(\+dirty)?\)$/)
})
