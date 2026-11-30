'use strict'

// feat-spec-ide: `spec-env ide` opens a spec's worktree in the reader's IDE.
// The IDE is chosen from five places, most specific first — these tests pin
// that each one wins over everything after it, and that the unusual-but-healthy
// inputs (a local reader, an unset key) say nothing.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')

const ide = require('../src/env/ide.js')
const { collectUnknownKeys, loadEnvConfig } = require('../src/env/config.js')
const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')

const T = '/work/my wt'
const all = {
  target: T,
  flag: 'zed',
  local: 'cursor',
  env: { SKITTERSPEC_IDE: 'idea', TERM_PROGRAM: 'vscode' },
  config: { ide: 'webstorm' },
  onPath: () => true,
}

test('precedence: --with beats every other setting', () => {
  assert.deepStrictEqual(ide.pickIde(all), { argv: ['zed', T], command: 'zed', source: '--with' })
})

test('precedence: the per-project local file beats the env var, config and detection', () => {
  assert.strictEqual(ide.pickIde({ ...all, flag: null }).source, '.spec-env/local.json')
})

test('precedence: SKITTERSPEC_IDE beats the project config and detection', () => {
  const r = ide.pickIde({ ...all, flag: null, local: null })
  assert.deepStrictEqual([r.command, r.source], ['idea', 'SKITTERSPEC_IDE'])
})

test('precedence: the project config beats detection', () => {
  const r = ide.pickIde({ ...all, flag: null, local: null, env: { TERM_PROGRAM: 'vscode' } })
  assert.deepStrictEqual([r.command, r.source], ['webstorm', 'env.config.json'])
})

test('precedence: the terminal beats the PATH probe', () => {
  const r = ide.pickIde({ target: T, env: { TERM_PROGRAM: 'vscode' }, onPath: (n) => n === 'zed' })
  assert.deepStrictEqual(r.argv, ['code', T])
  assert.match(r.source, /VS Code terminal/)
})

test('a blank setting is skipped, not taken', () => {
  const r = ide.pickIde({ target: T, flag: '  ', local: '', env: { SKITTERSPEC_IDE: '' }, config: { ide: '' }, onPath: (n) => n === 'cursor' })
  assert.deepStrictEqual(r.argv, ['cursor', T])
})

test('Cursor is detected ahead of TERM_PROGRAM=vscode, which it also sets', () => {
  assert.strictEqual(ide.detectFromEnv({ TERM_PROGRAM: 'vscode', CURSOR_TRACE_ID: 'x' }).command, 'cursor')
  assert.strictEqual(
    ide.detectFromEnv({ TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: '/Applications/Cursor.app/x' }).command,
    'cursor',
  )
  assert.strictEqual(ide.detectFromEnv({ TERM_PROGRAM: 'vscode' }).command, 'code')
})

test('JetBrains is detected, by bundle where it names one', () => {
  assert.strictEqual(ide.detectFromEnv({ TERMINAL_EMULATOR: 'JetBrains-JediTerm' }).command, 'idea')
  assert.strictEqual(
    ide.detectFromEnv({ TERMINAL_EMULATOR: 'JetBrains-JediTerm', __CFBundleIdentifier: 'com.jetbrains.WebStorm' }).command,
    'webstorm',
  )
  assert.strictEqual(ide.detectFromEnv({ TERM_PROGRAM: 'zed' }).command, 'zed')
})

test('the PATH probe takes the first launcher found, in order', () => {
  const r = ide.pickIde({ target: T, onPath: (n) => n === 'zed' || n === 'idea' })
  assert.deepStrictEqual(r.argv, ['zed', T])
})

test('nothing set or found refuses, naming every scope a setting can go in', () => {
  const r = ide.pickIde({ target: T, env: {}, onPath: () => false })
  assert.ok(r.refused)
  for (const s of ['--with', '--set', 'SKITTERSPEC_IDE', 'env.config.json']) assert.ok(r.refused.includes(s), s)
})

test('{path} is substituted after the split, so a path with spaces stays one argument', () => {
  assert.deepStrictEqual(ide.toArgv('code -n {path}', T), ['code', '-n', T])
  assert.deepStrictEqual(ide.toArgv('"/Apps/My IDE/bin/ide" --folder={path}', T), ['/Apps/My IDE/bin/ide', `--folder=${T}`])
  assert.deepStrictEqual(ide.toArgv('cursor', T), ['cursor', T])
})

test('the remote note: said for a remote reader, silent for a local or unknown one', () => {
  assert.match(ide.remoteNote({ reader: 'remote', why: 'ssh' }, 'mac-mini'), /opened on mac-mini/)
  assert.strictEqual(ide.remoteNote({ reader: 'local' }), null)
  assert.strictEqual(ide.remoteNote({ reader: 'unknown' }), null)
})

test('an unset ide key raises no unknown-key warning, and a set one is read', () => {
  assert.deepStrictEqual(collectUnknownKeys({ mode: 'worktree', ide: 'cursor' }), [])
  const { dir } = makeRepo({ name: 'skitterspec-ide-cfg-', config: { ide: ' code -n {path} ' } })
  assert.strictEqual(loadEnvConfig(dir).config.ide, 'code -n {path}')
})

test('writeLocal sets and clears ide, keeping every other key', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-ide-local-'))
  const config = { registry: '.spec-env/registry.json' }
  const file = ide.localPath(root, config)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ other: 1 }))
  assert.ok(ide.writeLocal(root, config, 'cursor').ok)
  assert.deepStrictEqual(ide.readLocal(root, config).data, { other: 1, ide: 'cursor' })
  assert.ok(ide.writeLocal(root, config, null).ok)
  assert.deepStrictEqual(ide.readLocal(root, config).data, { other: 1 })
})

test('an unreadable local file reads as unset and is never overwritten', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-ide-bad-'))
  const config = { registry: '.spec-env/registry.json' }
  const file = ide.localPath(root, config)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{ not json')
  assert.deepStrictEqual(ide.readLocal(root, config).data, {})
  assert.strictEqual(ide.writeLocal(root, config, 'zed').ok, false)
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ not json')
})

function fakeSpawn(event, payload) {
  const calls = []
  const fn = (...args) => {
    calls.push(args)
    const child = new EventEmitter()
    child.unref = () => {
      child.unrefed = true
    }
    setImmediate(() => child.emit(event, payload))
    fn.child = child
    return child
  }
  fn.calls = calls
  return fn
}

test('launch: detached, unref\'d, argv passed straight through off Windows', async () => {
  const sp = fakeSpawn('spawn')
  assert.deepStrictEqual(await ide.launch(['code', T], 'darwin', sp), { ok: true })
  assert.deepStrictEqual(sp.calls[0].slice(0, 2), ['code', [T]])
  assert.strictEqual(sp.calls[0][2].detached, true)
  assert.strictEqual(sp.child.unrefed, true)
})

test('launch: through a shell on Windows, with the path quoted', async () => {
  const sp = fakeSpawn('spawn')
  await ide.launch(['code', 'C:\\my wt'], 'win32', sp)
  assert.strictEqual(sp.calls[0][0], 'code "C:\\my wt"')
  assert.strictEqual(sp.calls[0][1].shell, true)
})

test('launch: a missing command is reported, not thrown', async () => {
  const err = Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' })
  assert.deepStrictEqual(await ide.launch(['nope', T], 'darwin', fakeSpawn('error', err)), {
    ok: false,
    error: 'nope: command not found',
  })
})

async function runQuiet(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  return out
}

test('spec-env ide --set / --unset write .spec-env/local.json and open nothing', async () => {
  const { dir } = makeRepo({ name: 'skitterspec-ide-set-', config: { baseBranch: 'main' } })
  const out = await runQuiet(['spec-env', 'ide', '--set', 'cursor', '--dir', dir, '--json'])
  assert.strictEqual(JSON.parse(out).ide, 'cursor')
  const file = path.join(dir, '.spec-env', 'local.json')
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ide: 'cursor' })
  await runQuiet(['spec-env', 'ide', '--unset', '--dir', dir])
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {})
  process.exitCode = 0
})
