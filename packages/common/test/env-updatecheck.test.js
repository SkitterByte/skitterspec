'use strict'

// feat-update-detect, phase 1: the manifest records the version that wrote
// it, and a pure check says whether the CLI the project would run is newer.
// Every cannot-tell must come back `unknown`, because the hook built on this
// says nothing on `unknown` (.claude/rules/negative-checks.md).

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { installedVersion, compareInstall, binFor } = require('../src/env/updatecheck.js')
const { readManifest, writeManifest, distributionVersion } = require('../src/init.js')

const DIST = '@skitterbyte/skitterspec'

function tmp(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
}
function writePkg(dir, name, version) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }))
}

// --- compareInstall ------------------------------------------------------

test('compareInstall: newer, older, same', () => {
  assert.strictEqual(compareInstall({ recorded: '25.0.0', installed: '26.1.0' }), 'newer')
  assert.strictEqual(compareInstall({ recorded: '25.2.0', installed: '25.10.0' }), 'newer')
  assert.strictEqual(compareInstall({ recorded: '26.0.0', installed: '25.9.9' }), 'older')
  assert.strictEqual(compareInstall({ recorded: '25.0.0', installed: '25.0.0' }), 'same')
})

test('compareInstall: prereleases rank below their release, numerically', () => {
  assert.strictEqual(compareInstall({ recorded: '26.0.0-rc.2', installed: '26.0.0' }), 'newer')
  assert.strictEqual(compareInstall({ recorded: '26.0.0-rc.2', installed: '26.0.0-rc.10' }), 'newer')
  assert.strictEqual(compareInstall({ recorded: '26.0.0', installed: '26.0.0-rc.1' }), 'older')
})

test('stays silent: nothing recorded, nothing installed, or unparseable is unknown', () => {
  assert.strictEqual(compareInstall({ recorded: null, installed: '26.0.0' }), 'unknown')
  assert.strictEqual(compareInstall({ recorded: '25.0.0', installed: null }), 'unknown')
  assert.strictEqual(compareInstall({ recorded: '25.0.0', installed: 'latest' }), 'unknown')
})

// --- installedVersion ----------------------------------------------------

test('a node_modules copy at or above the project wins over PATH', () => {
  const root = tmp('skitterspec-ud-nm-')
  writePkg(path.join(root, 'node_modules', DIST), DIST, '26.2.0')
  const project = path.join(root, 'apps', 'web')
  fs.mkdirSync(project, { recursive: true })
  const binDir = tmp('skitterspec-ud-bin-')
  writePkg(path.join(binDir, 'node_modules', DIST), DIST, '99.0.0')
  fs.writeFileSync(path.join(binDir, 'skitterspec'), '')
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env: { PATH: binDir } }), '26.2.0')
})

test('a symlinked global bin is followed to its package', { skip: process.platform === 'win32' }, () => {
  const prefix = tmp('skitterspec-ud-global-')
  const pkgDir = path.join(prefix, 'lib', 'node_modules', DIST)
  writePkg(pkgDir, DIST, '26.1.0')
  fs.mkdirSync(path.join(pkgDir, 'bin'))
  fs.writeFileSync(path.join(pkgDir, 'bin', 'skitterspec.js'), '')
  fs.mkdirSync(path.join(prefix, 'bin'))
  fs.symlinkSync(path.join(pkgDir, 'bin', 'skitterspec.js'), path.join(prefix, 'bin', 'skitterspec'))
  const project = tmp('skitterspec-ud-proj-')
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env: { PATH: path.join(prefix, 'bin') } }), '26.1.0')
})

test('a Windows .cmd shim is read through the node_modules beside it', () => {
  const prefix = tmp('skitterspec-ud-win-')
  writePkg(path.join(prefix, 'node_modules', DIST), DIST, '26.3.0')
  fs.writeFileSync(path.join(prefix, 'skitterspec.cmd'), '')
  const project = tmp('skitterspec-ud-proj-')
  const env = { PATH: prefix, PATHEXT: '.CMD;.EXE' }
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env, platform: 'win32' }), '26.3.0')
})

// bug-updatecheck-cmd-case: PATHEXT says `.CMD` and npm writes `x.cmd`. Windows
// matches them whatever the case, but the test above ran this branch on a
// case-sensitive Linux filesystem and found nothing. A filesystem that matches
// names exactly shows it on any machine.
test('a lower-case .cmd shim is found when PATHEXT names it in upper case, on a case-sensitive filesystem', () => {
  const prefix = path.join(path.sep, 'prefix')
  const files = new Map([
    [path.join(prefix, 'skitterspec.cmd'), ''],
    [path.join(prefix, 'node_modules', DIST, 'package.json'), JSON.stringify({ name: DIST, version: '26.4.0' })],
  ])
  const exact = {
    statSync(p) {
      if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return { isFile: () => true }
    },
    realpathSync: (p) => p,
    readFileSync(p) {
      if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return files.get(p)
    },
  }
  const env = { PATH: prefix, PATHEXT: '.CMD;.EXE' }
  const project = path.join(path.sep, 'nowhere', 'project')
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env, platform: 'win32', fs: exact }), '26.4.0')
})

test('stays silent: a bin whose package cannot be reached, or no bin at all, is null', () => {
  const binDir = tmp('skitterspec-ud-shim-')
  fs.writeFileSync(path.join(binDir, 'skitterspec'), '#!/bin/sh\n')
  const project = tmp('skitterspec-ud-proj-')
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env: { PATH: binDir } }), null)
  assert.strictEqual(installedVersion({ projectDir: project, distribution: DIST, env: { PATH: '' } }), null)
  assert.strictEqual(installedVersion({ projectDir: project, distribution: null, env: {} }), null)
})

test('a package.json of another name is never taken for the distribution', () => {
  const root = tmp('skitterspec-ud-other-')
  writePkg(path.join(root, 'node_modules', DIST), '@someone/else', '99.0.0')
  assert.strictEqual(installedVersion({ projectDir: root, distribution: DIST, env: { PATH: '' } }), null)
})

test('binFor: each distribution\'s bin is its bare package name', () => {
  assert.strictEqual(binFor('@skitterbyte/skitterspec-github'), 'skitterspec-github')
})

// --- the manifest records the version ------------------------------------

test('readManifest returns installedVersion, and null for a manifest written before it', () => {
  const dir = tmp('skitterspec-ud-man-')
  const file = path.join(dir, 'specs', '.core', '.skitterspec-manifest.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ version: 1, distribution: DIST, installedVersion: '25.0.0', files: { a: 'x' } }))
  assert.strictEqual(readManifest(dir).installedVersion, '25.0.0')
  fs.writeFileSync(file, JSON.stringify({ version: 1, files: { a: 'x' } }))
  assert.strictEqual(readManifest(dir).installedVersion, null)
})

test('stays silent: the private workspace package stamps no version (0.0.0 is not a release)', () => {
  assert.strictEqual(distributionVersion(), null)
  const dir = tmp('skitterspec-ud-write-')
  writeManifest(dir, { a: 'x' })
  const body = JSON.parse(fs.readFileSync(path.join(dir, 'specs', '.core', '.skitterspec-manifest.json'), 'utf8'))
  assert.ok(!('installedVersion' in body))
})

test('a published distribution stamps its version', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'skitterspec', 'package.json'), 'utf8'))
  const built = path.join(__dirname, '..', '..', 'skitterspec', 'src', 'init.js')
  if (!fs.existsSync(built)) return // asset tests read the build; `pnpm build` first
  assert.strictEqual(require(built).distributionVersion(), pkg.version)
})
