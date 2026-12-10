'use strict'

/**
 * The usage tee (feat-hub-context-usage phase 1). It is the project's
 * statusLine in agent mode, so the half that matters most is the one the user
 * sees: their own statusline prints exactly as before, and a chain that is
 * missing, failing or this script itself prints nothing and exits 0.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, '..', 'assets', 'hooks', 'usage-tee.cjs')
const tee = require(SCRIPT)
const { hubStateDir } = require('../src/hub/server.js')
const { ensureStatusLine, removeHooks, STATUS_LINE_SCRIPT } = require('../src/env/hooks.js')
const { loadEnvConfig } = require('../src/env/config.js')

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-tee-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function projectAt(dir, session) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ project: { name: 'acme' }, ...(session ? { session } : {}) }),
  )
}

// A user-level settings file whose statusline is `command`.
function userSettings(configDir, command) {
  fs.mkdirSync(configDir, { recursive: true })
  fs.writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify(command === undefined ? {} : { statusLine: { type: 'command', command } }))
}

function runTee(payload, { project, hub, configDir }) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: hub, CLAUDE_PROJECT_DIR: project, SKITTERSPEC_HUB_DIR: hub, CLAUDE_CONFIG_DIR: configDir },
  })
}

const PAYLOAD = {
  session_id: 's1',
  cwd: '/w',
  model: { id: 'claude-opus-5-5', display_name: 'Opus' },
  context_window: { context_window_size: 200000, used_percentage: 62, current_usage: { input_tokens: 10, cache_read_input_tokens: 123990 } },
  rate_limits: { five_hour: { used_percentage: 41.4, resets_at: 1797000000 }, seven_day: { used_percentage: 83, resets_at: 1797400000 } },
}

const snapFile = (hub, session) => path.join(hub, 'usage', `${session}.json`)

// ── the shapes ─────────────────────────────────────────────────────────────

test('the tee finds the hub state dir where the hub does', () => {
  assert.strictEqual(tee.stateDirFor({}, '/h'), hubStateDir({ env: {}, home: '/h' }))
  assert.strictEqual(tee.stateDirFor({ SKITTERSPEC_HUB_DIR: '/x' }, '/h'), hubStateDir({ env: { SKITTERSPEC_HUB_DIR: '/x' }, home: '/h' }))
})

test('the snapshot carries the context fill and both limit windows', () => {
  const now = new Date('2026-12-09T10:00:00Z')
  const snap = tee.snapshotFor(PAYLOAD, { project: 'acme', now })
  assert.deepStrictEqual(snap, {
    session: 's1',
    project: 'acme',
    cwd: '/w',
    model: 'claude-opus-5-5',
    context: { pct: 62, size: 200000, tokens: 124000 },
    limits: {
      fiveHour: { pct: 41, resetsAt: new Date(1797000000 * 1000).toISOString() },
      sevenDay: { pct: 83, resetsAt: new Date(1797400000 * 1000).toISOString() },
    },
    at: now.toISOString(),
  })
})

test('a 0% with tokens behind it is worked out from the tokens; a bare 0 is cannot-tell, never an empty ring', () => {
  assert.deepStrictEqual(tee.contextOf({ context_window_size: 1000, used_percentage: 0, current_usage: { input_tokens: 250 } }), { pct: 25, size: 1000, tokens: 250 })
  assert.deepStrictEqual(tee.contextOf({ context_window_size: 1000, used_percentage: 0 }), { pct: null, size: 1000, tokens: null })
  assert.strictEqual(tee.contextOf(undefined), null)
})

test('a payload with no limits keeps the context, and one with neither is no snapshot', () => {
  const snap = tee.snapshotFor({ session_id: 's', context_window: { context_window_size: 10, used_percentage: 50 } })
  assert.strictEqual(snap.limits, null)
  assert.strictEqual(snap.context.pct, 50)
  assert.strictEqual(tee.snapshotFor({ session_id: 's' }), null)
  assert.strictEqual(tee.snapshotFor({ session_id: '../x', context_window: { used_percentage: 5, context_window_size: 9 } }), null)
})

test('the chain is the user statusline, never this script itself', () => {
  assert.strictEqual(tee.chainOf({ statusLine: { command: 'node hud.js' } }), 'node hud.js')
  assert.strictEqual(tee.chainOf({ statusLine: { command: `node "\${CLAUDE_PROJECT_DIR}/${STATUS_LINE_SCRIPT}"` } }), null)
  assert.strictEqual(tee.chainOf({ statusLine: { command: '  ' } }), null)
  assert.strictEqual(tee.chainOf({}), null)
  assert.strictEqual(tee.chainOf(null), null)
})

// ── the process ────────────────────────────────────────────────────────────

test('it writes the snapshot and passes the chained statusline through unchanged, stdin included', () => {
  const s = scratch()
  try {
    const project = path.join(s.dir, 'p')
    const hub = path.join(s.dir, 'hub')
    const configDir = path.join(s.dir, 'claude')
    projectAt(project, { title: 'agent' })
    // The chain echoes its stdin's session id back, so the test proves both
    // that its output is relayed and that it got the same stdin.
    const chained = path.join(s.dir, 'hud.js')
    fs.writeFileSync(chained, "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>process.stdout.write('HUD '+JSON.parse(d).session_id+'\\n'))")
    userSettings(configDir, `"${process.execPath}" "${chained}"`)
    const r = runTee(PAYLOAD, { project, hub, configDir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, 'HUD s1\n')
    const snap = JSON.parse(fs.readFileSync(snapFile(hub, 's1'), 'utf8'))
    assert.strictEqual(snap.context.pct, 62)
    assert.strictEqual(snap.limits.sevenDay.pct, 83)
    assert.strictEqual(snap.project, 'acme')
  } finally {
    s.cleanup()
  }
})

test('with no chain, a failing chain, or a chain naming itself, it prints nothing and exits 0', () => {
  const s = scratch()
  try {
    const project = path.join(s.dir, 'p')
    const hub = path.join(s.dir, 'hub')
    projectAt(project, { title: 'agent' })
    for (const command of [undefined, 'exit 3', `node "${project}/${STATUS_LINE_SCRIPT}"`]) {
      const configDir = path.join(s.dir, `c-${Math.random()}`)
      userSettings(configDir, command)
      const r = runTee(PAYLOAD, { project, hub, configDir })
      assert.strictEqual(r.status, 0, String(command))
      assert.strictEqual(r.stdout, '', String(command))
    }
    // No settings file at all is no chain too.
    const r = runTee(PAYLOAD, { project, hub, configDir: path.join(s.dir, 'missing') })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
  } finally {
    s.cleanup()
  }
})

test('outside agent mode it writes nothing, and still prints the chain', () => {
  const s = scratch()
  try {
    const project = path.join(s.dir, 'p')
    const hub = path.join(s.dir, 'hub')
    const configDir = path.join(s.dir, 'claude')
    projectAt(project, { title: true })
    userSettings(configDir, 'echo hud')
    const r = runTee(PAYLOAD, { project, hub, configDir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout.trim(), 'hud')
    assert.strictEqual(fs.existsSync(path.join(hub, 'usage')), false)
  } finally {
    s.cleanup()
  }
})

test('a state dir it cannot write, or a payload it cannot read, still prints the chain', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const s = scratch()
  try {
    const project = path.join(s.dir, 'p')
    const hub = path.join(s.dir, 'hub')
    const configDir = path.join(s.dir, 'claude')
    projectAt(project, { title: 'agent' })
    userSettings(configDir, 'echo hud')
    fs.mkdirSync(hub)
    fs.chmodSync(hub, 0o500)
    const r = runTee(PAYLOAD, { project, hub, configDir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout.trim(), 'hud')
    fs.chmodSync(hub, 0o700)
    const bad = runTee('not json', { project, hub, configDir })
    assert.strictEqual(bad.status, 0)
    assert.strictEqual(bad.stdout.trim(), 'hud')
    assert.strictEqual(fs.existsSync(path.join(hub, 'usage')), false)
  } finally {
    s.cleanup()
  }
})

// ── registration ───────────────────────────────────────────────────────────

const read = (dir, local = false) => JSON.parse(fs.readFileSync(path.join(dir, '.claude', local ? 'settings.local.json' : 'settings.json'), 'utf8'))

test('it becomes the statusLine in agent mode only, and is idempotent', () => {
  const s = scratch()
  try {
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: { session: { title: true } } }), { changed: false, reason: 'off' })
    assert.strictEqual(fs.existsSync(path.join(s.dir, '.claude')), false)
    const agent = { session: { title: 'agent' } }
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: agent }), { changed: true, reason: 'created' })
    assert.ok(read(s.dir).statusLine.command.includes(STATUS_LINE_SCRIPT))
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: agent }), { changed: false, reason: 'present' })
  } finally {
    s.cleanup()
  }
})

test('a statusLine the project already set is kept, never replaced', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.join(s.dir, '.claude'))
    const mine = { hooks: {}, statusLine: { type: 'command', command: 'my-line' } }
    fs.writeFileSync(path.join(s.dir, '.claude', 'settings.json'), JSON.stringify(mine))
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: { session: { title: 'agent' } } }), { changed: false, reason: 'foreign' })
    assert.deepStrictEqual(read(s.dir), mine)
  } finally {
    s.cleanup()
  }
})

test('an existing settings file keeps its keys; a malformed one is untouched', () => {
  const s = scratch()
  try {
    fs.mkdirSync(path.join(s.dir, '.claude'))
    const file = path.join(s.dir, '.claude', 'settings.json')
    fs.writeFileSync(file, JSON.stringify({ env: { A: '1' } }))
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: { session: { title: 'agent' } } }), { changed: true, reason: 'added' })
    assert.deepStrictEqual(read(s.dir).env, { A: '1' })
    fs.writeFileSync(file, '{ nope')
    assert.deepStrictEqual(ensureStatusLine(s.dir, { config: { session: { title: 'agent' } } }), { changed: false, reason: 'malformed' })
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ nope')
  } finally {
    s.cleanup()
  }
})

test('removing the hooks takes our statusLine and leaves anyone else’s', () => {
  const s = scratch()
  try {
    ensureStatusLine(s.dir, { local: true, config: { session: { title: 'agent' } } })
    const file = path.join(s.dir, '.claude', 'settings.local.json')
    const withKey = { ...JSON.parse(fs.readFileSync(file, 'utf8')), env: { A: '1' } }
    fs.writeFileSync(file, JSON.stringify(withKey))
    assert.deepStrictEqual(removeHooks(s.dir, { local: true }), { removed: 1, emptied: false, reason: 'removed' })
    assert.deepStrictEqual(read(s.dir, true), { env: { A: '1' } })
    fs.writeFileSync(file, JSON.stringify({ statusLine: { type: 'command', command: 'my-line' } }))
    assert.strictEqual(removeHooks(s.dir, { local: true }).reason, 'none')
    assert.strictEqual(read(s.dir, true).statusLine.command, 'my-line')
  } finally {
    s.cleanup()
  }
})

test('hub.usageWarnAt defaults to 80 and takes a whole percentage only', () => {
  const s = scratch()
  try {
    const cfg = (hub) => {
      fs.mkdirSync(path.join(s.dir, 'specs', '.core'), { recursive: true })
      fs.writeFileSync(path.join(s.dir, 'specs', '.core', 'env.config.json'), JSON.stringify(hub === undefined ? {} : { hub }))
      return loadEnvConfig(s.dir).config.hub.usageWarnAt
    }
    assert.strictEqual(cfg(undefined), 80)
    assert.strictEqual(cfg({ usageWarnAt: 90 }), 90)
    assert.strictEqual(cfg({ usageWarnAt: 0 }), 80)
    assert.strictEqual(cfg({ usageWarnAt: 101 }), 80)
    assert.strictEqual(cfg({ usageWarnAt: '90' }), 80)
  } finally {
    s.cleanup()
  }
})
