'use strict'

/** `skitterspec --version` names the commit a build came from (feat-review-stopgap). */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { readBuildStamp, versionLine } = require('../src/cli.js')

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-stamp-'))

test('a clean stamped build prints the version and its commit', () => {
  assert.strictEqual(versionLine('25.4.2', { commit: 'abc123def456', dirty: false }), '25.4.2 (abc123def456)')
})

test('a build from an unclean tree says so', () => {
  assert.strictEqual(versionLine('25.4.2', { commit: 'abc123def456', dirty: true }), '25.4.2 (abc123def456+dirty)')
})

test('stays silent: no stamp prints the bare version', () => {
  assert.strictEqual(versionLine('25.4.2', null), '25.4.2')
  assert.strictEqual(readBuildStamp(tmp()), null)
})

test('an unreadable or implausible stamp is no stamp, never a guess', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'build-info.json'), '{ not json')
  assert.strictEqual(readBuildStamp(dir), null)
  fs.writeFileSync(path.join(dir, 'build-info.json'), JSON.stringify({ commit: 'not a sha', dirty: false }))
  assert.strictEqual(readBuildStamp(dir), null)
  fs.writeFileSync(path.join(dir, 'build-info.json'), JSON.stringify({ commit: 'abc123def456', dirty: true }))
  assert.deepStrictEqual(readBuildStamp(dir), { commit: 'abc123def456', dirty: true })
})
