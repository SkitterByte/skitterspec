'use strict'

// feat-one-command-up phase 1: which skitterspec a running daemon executes.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { engineOf, engineLine } = require('../src/engine-line.js')
const { hubEngineLine, ENGINE_FILE } = require('../src/hub/server.js')

/** A fake installed engine: a package.json and one script under src/. */
function engine(t, version, name = 'eng') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `engine-${name}-`))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@skitterbyte/skitterspec', version }))
  fs.mkdirSync(path.join(root, 'src', 'hub'), { recursive: true })
  const script = path.join(root, 'src', 'hub', 'server.js')
  fs.writeFileSync(script, '')
  return { root, script }
}

test('a daemon running this skitterspec is named by version and root, and nothing more', (t) => {
  const e = engine(t, '25.7.0')
  const line = engineLine({ script: e.script, current: e.script })
  assert.equal(line.state, 'current')
  assert.equal(line.text, `25.7.0 · ${e.root}`)
})

test('a daemon whose code was deleted reads gone, with the version it recorded', (t) => {
  const e = engine(t, '25.7.0')
  const script = e.script
  fs.rmSync(e.root, { recursive: true, force: true })
  const line = engineLine({ script, current: script, root: e.root, version: '25.7.0' })
  assert.equal(line.state, 'gone')
  assert.match(line.text, /^25\.7\.0 · .* — gone: its code was deleted; restart it$/)
})

test('a daemon on another copy of skitterspec reads differs, naming this one', (t) => {
  const old = engine(t, '25.7.0', 'old')
  const now = engine(t, '25.8.0', 'now')
  const line = engineLine({ script: old.script, current: now.script })
  assert.equal(line.state, 'differs')
  assert.match(line.text, new RegExp(`differs from this skitterspec \\(${now.root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`))
})

test('a daemon that recorded no script says nothing: unknown is not stale', () => {
  assert.deepEqual(engineLine({ script: null, current: '/x/src/hub/server.js' }), { state: 'unknown', text: '' })
})

test('a dev checkout reads dev, not 0.0.0', (t) => {
  const e = engine(t, '0.0.0')
  assert.equal(engineOf(e.script).version, 'dev')
})

test('the hub status line reads the record only for the pid running now', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-engine-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const e = engine(t, '25.7.0')
  fs.writeFileSync(path.join(dir, ENGINE_FILE), JSON.stringify({ pid: 4242, script: e.script, root: e.root, version: '25.7.0' }))
  assert.equal(hubEngineLine(dir, 4242, { current: e.script }).state, 'current')
  // A record left by an earlier hub says nothing about the one running now.
  assert.equal(hubEngineLine(dir, 9999, { current: e.script }), null)
  assert.equal(hubEngineLine(dir, null), null)
  // No record at all: nothing said.
  assert.equal(hubEngineLine(path.join(dir, 'missing'), 4242), null)
})

test('a hub running from a deleted worktree is flagged gone', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-engine-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const e = engine(t, '0.0.0', 'wt')
  fs.writeFileSync(path.join(dir, ENGINE_FILE), JSON.stringify({ pid: 4242, script: e.script, root: e.root, version: 'dev' }))
  fs.rmSync(e.root, { recursive: true, force: true })
  const line = hubEngineLine(dir, 4242)
  assert.equal(line.state, 'gone')
  assert.match(line.text, /^dev · .* — gone/)
})

test('a hub with no record is read from its own command line, and flagged gone', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-engine-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const commandOf = () => '/usr/bin/node /deleted/worktree/packages/common/src/hub/server.js /home/me/.skitterspec/hub'
  const line = hubEngineLine(dir, 4242, { commandOf })
  assert.equal(line.state, 'gone')
  // A command line that names no hub script, or none at all, says nothing.
  assert.equal(hubEngineLine(dir, 4242, { commandOf: () => 'node something-else.js' }), null)
  assert.equal(hubEngineLine(dir, 4242, { commandOf: () => null }), null)
})
