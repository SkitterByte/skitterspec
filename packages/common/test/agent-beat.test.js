'use strict'

/**
 * The agent heartbeat hook (feat-agent-names phase 2). It runs on every
 * prompt and stop, so the half that matters most is the silent one: a project
 * not in agent mode, a state dir it cannot write, a payload it cannot read —
 * each writes nothing, prints nothing and exits 0.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const SCRIPT = path.join(__dirname, '..', 'assets', 'hooks', 'agent-beat.cjs')
const beat = require(SCRIPT)
const { BRIDGE_ENV } = require('../src/env/review.js')
const { hubStateDir } = require('../src/hub/server.js')
const { HOOKS, hooksFor, ensureHooks } = require('../src/env/hooks.js')
const { allocate, isLive, agentName, readAgents } = require('../src/env/agents.js')

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-beat-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function projectAt(dir, session) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ project: { name: 'acme' }, ...(session ? { session } : {}) }),
  )
}

function runHook(payload, { project, hub, env = {} }) {
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: hub, CLAUDE_PROJECT_DIR: project, SKITTERSPEC_HUB_DIR: hub, ...env },
  })
  return r
}

const beatFile = (hub, session) => path.join(hub, 'agents', `${session}.json`)

// ── the shapes ─────────────────────────────────────────────────────────────

test('each event means one state, and others mean none', () => {
  assert.strictEqual(beat.stateOf('SessionStart'), 'working')
  assert.strictEqual(beat.stateOf('UserPromptSubmit'), 'working')
  assert.strictEqual(beat.stateOf('Stop'), 'waiting')
  assert.strictEqual(beat.stateOf('Notification'), 'waiting')
  assert.strictEqual(beat.stateOf('SessionEnd'), 'ended')
  assert.strictEqual(beat.stateOf('PreToolUse'), null)
})

test('remote is on with the bridge variable, and unknown without it — never off', () => {
  assert.strictEqual(beat.remoteOf({ [BRIDGE_ENV]: 'x' }), 'on')
  assert.strictEqual(beat.remoteOf({}), 'unknown')
})

test('the hook reads the same Remote Control signal detectReader does', () => {
  assert.strictEqual(beat.BRIDGE_ENV, BRIDGE_ENV)
  const { detectReader } = require('../src/env/review.js')
  assert.strictEqual(detectReader({ [beat.BRIDGE_ENV]: 'x' }).why, 'bridge session')
})

test('the hook finds the hub state dir where the hub does', () => {
  assert.strictEqual(beat.stateDirFor({}, '/h'), hubStateDir({ env: {}, home: '/h' }))
  assert.strictEqual(beat.stateDirFor({ SKITTERSPEC_HUB_DIR: '/x' }, '/h'), hubStateDir({ env: { SKITTERSPEC_HUB_DIR: '/x' }, home: '/h' }))
})

test('beatFor carries the name the record holds, and a null name before one is allocated', () => {
  const now = new Date('2026-12-07T10:00:00Z')
  const payload = { hook_event_name: 'Stop', session_id: 's1', cwd: '/w' }
  const named = beat.beatFor(payload, { project: 'acme', agents: { s1: { code: 'SKS', number: 2 } }, env: {}, now })
  assert.deepStrictEqual(named, {
    session: 's1',
    name: 'SKS 2',
    code: 'SKS',
    number: 2,
    project: 'acme',
    cwd: '/w',
    state: 'waiting',
    remote: 'unknown',
    machine: null,
    event: 'Stop',
    at: now.toISOString(),
  })
  assert.strictEqual(beat.beatFor(payload, { project: 'acme', agents: null, env: {}, now }).name, null)
  const m = beat.beatFor(payload, { project: 'acme', machine: { id: 'id-1', label: 'mbp' }, env: {}, now })
  assert.deepStrictEqual(m.machine, { id: 'id-1', label: 'mbp' })
})

test('beatFor stays silent on an id that would leave the agents folder', () => {
  for (const id of ['../x', 'a/b', '..', '', null]) {
    assert.strictEqual(beat.beatFor({ hook_event_name: 'Stop', session_id: id }, { project: 'p' }), null, String(id))
  }
})

// ── the script ─────────────────────────────────────────────────────────────

test('agent-beat writes each event’s state for the session, silently', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    const cases = [
      ['SessionStart', 'working'],
      ['UserPromptSubmit', 'working'],
      ['Stop', 'waiting'],
      ['Notification', 'waiting'],
      ['SessionEnd', 'ended'],
    ]
    for (const [event, state] of cases) {
      const r = runHook({ hook_event_name: event, session_id: 's1', cwd: p.dir }, { project: p.dir, hub: hub.dir })
      assert.strictEqual(r.status, 0, event)
      assert.strictEqual(r.stdout, '', event)
      const written = JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8'))
      assert.strictEqual(written.state, state, event)
      assert.strictEqual(written.project, 'acme', event)
    }
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('agent-beat marks a bridged session remote: on', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    runHook({ hook_event_name: 'Stop', session_id: 's1' }, { project: p.dir, hub: hub.dir, env: { [BRIDGE_ENV]: 'b' } })
    assert.strictEqual(JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8')).remote, 'on')
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('agent-beat stays silent outside agent mode: nothing written', () => {
  const p = scratch()
  const hub = scratch()
  try {
    for (const session of [null, { title: true }, { title: false }]) {
      projectAt(p.dir, session)
      const r = runHook({ hook_event_name: 'Stop', session_id: 's1' }, { project: p.dir, hub: hub.dir })
      assert.strictEqual(r.status, 0)
      assert.strictEqual(r.stdout, '')
      assert.strictEqual(fs.existsSync(path.join(hub.dir, 'agents')), false, JSON.stringify(session))
    }
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('agent-beat stays silent on a read-only state dir and on a payload it cannot read', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    fs.chmodSync(hub.dir, 0o500)
    const r = runHook({ hook_event_name: 'Stop', session_id: 's1' }, { project: p.dir, hub: hub.dir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    assert.strictEqual(r.stderr, '')
    fs.chmodSync(hub.dir, 0o700)
    const bad = runHook('{ not json', { project: p.dir, hub: hub.dir })
    assert.strictEqual(bad.status, 0)
    assert.strictEqual(bad.stdout + bad.stderr, '')
  } finally {
    fs.chmodSync(hub.dir, 0o700)
    p.cleanup()
    hub.cleanup()
  }
})

// ── which machine (feat-hub-relay-ready phase 1) ───────────────────────────

const machineFile = (hub) => path.join(hub, beat.MACHINE_FILE)

test('the machine is minted once, labelled by the short host name, and reused', () => {
  const hub = scratch()
  try {
    let n = 0
    const mint = () => `id-${++n}`
    const first = beat.machineIdentity(hub.dir, { hostname: 'mbp.local', mint })
    assert.deepStrictEqual(first, { id: 'id-1', label: 'mbp' })
    assert.deepStrictEqual(beat.machineIdentity(hub.dir, { hostname: 'other', mint }), first, 'read back, not minted again')
    assert.strictEqual(n, 1)
  } finally {
    hub.cleanup()
  }
})

test('a label edited by hand is the label', () => {
  const hub = scratch()
  try {
    fs.writeFileSync(machineFile(hub.dir), JSON.stringify({ id: 'id-9', label: 'Studio Mac' }))
    assert.deepStrictEqual(beat.machineIdentity(hub.dir, { mint: () => 'never' }), { id: 'id-9', label: 'Studio Mac' })
  } finally {
    hub.cleanup()
  }
})

test('a machine file it cannot read is kept, never minted over, and gives no machine', () => {
  const hub = scratch()
  try {
    fs.writeFileSync(machineFile(hub.dir), '{ half written')
    assert.strictEqual(beat.machineIdentity(hub.dir, { mint: () => 'new' }), null)
    assert.strictEqual(fs.readFileSync(machineFile(hub.dir), 'utf8'), '{ half written')
  } finally {
    hub.cleanup()
  }
})

test('two beats minting at once agree: the first record written wins', () => {
  const hub = scratch()
  try {
    // The loser's link finds the winner's file already there.
    const racing = {
      ...fs,
      linkSync(from, to) {
        fs.writeFileSync(to, JSON.stringify({ id: 'winner', label: 'mbp' }))
        return fs.linkSync(from, to)
      },
    }
    assert.deepStrictEqual(beat.machineIdentity(hub.dir, { fsImpl: racing, mint: () => 'loser' }), { id: 'winner', label: 'mbp' })
    assert.deepStrictEqual(fs.readdirSync(hub.dir), [beat.MACHINE_FILE], 'no temp file left behind')
  } finally {
    hub.cleanup()
  }
})

test('every beat the hook writes carries the same machine', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    runHook({ hook_event_name: 'SessionStart', session_id: 's1', cwd: p.dir }, { project: p.dir, hub: hub.dir })
    runHook({ hook_event_name: 'SessionStart', session_id: 's2', cwd: p.dir }, { project: p.dir, hub: hub.dir })
    const one = JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8')).machine
    const two = JSON.parse(fs.readFileSync(beatFile(hub.dir, 's2'), 'utf8')).machine
    assert.ok(one && typeof one.id === 'string' && one.id.length > 0)
    assert.deepStrictEqual(two, one)
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(machineFile(hub.dir), 'utf8')).id, one.id)
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('a beat still goes out when the machine file cannot be read', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    fs.writeFileSync(machineFile(hub.dir), 'not json')
    const r = runHook({ hook_event_name: 'Stop', session_id: 's1', cwd: p.dir }, { project: p.dir, hub: hub.dir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    const written = JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8'))
    assert.strictEqual(written.state, 'waiting')
    assert.strictEqual(written.machine, null)
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

// ── the pool ───────────────────────────────────────────────────────────────

test('an ended beat gives the number back; a fresh beat keeps an old entry live', () => {
  const now = new Date('2026-12-07T10:00:00Z')
  const old = { code: 'SKS', number: 1, at: '2026-12-05T10:00:00Z' }
  assert.strictEqual(isLive(old, now), false, 'two days unseen')
  assert.strictEqual(isLive(old, now, { state: 'waiting', at: '2026-12-07T09:00:00Z' }), true)
  const fresh = { code: 'SKS', number: 1, at: '2026-12-07T09:59:00Z' }
  assert.strictEqual(isLive(fresh, now, { state: 'ended', at: '2026-12-07T09:59:30Z' }), false)
  const out = allocate({ a: fresh }, { code: 'SKS', sessionId: 'b', now, beats: { a: { state: 'ended', at: now.toISOString() } } })
  assert.strictEqual(out.entry.number, 1)
})

test('agentName reads the beats: a session that ended frees its number for the next', () => {
  const hub = scratch()
  try {
    assert.strictEqual(agentName({ stateDir: hub.dir, code: 'SKS', sessionId: 'a' }), 'SKS 1')
    fs.mkdirSync(path.join(hub.dir, 'agents'), { recursive: true })
    fs.writeFileSync(beatFile(hub.dir, 'a'), JSON.stringify({ state: 'ended', at: new Date().toISOString() }))
    assert.strictEqual(agentName({ stateDir: hub.dir, code: 'SKS', sessionId: 'b' }), 'SKS 1')
    assert.strictEqual(readAgents(hub.dir).sessions.a, undefined)
  } finally {
    hub.cleanup()
  }
})

// ── registration ───────────────────────────────────────────────────────────

test('the heartbeat is registered on its five events only in agent mode', () => {
  const beats = HOOKS.filter((h) => h.stem === '.claude/hooks/agent-beat')
  assert.deepStrictEqual(beats.map((h) => h.event).sort(), ['Notification', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit'])
  assert.strictEqual(hooksFor(null).some((h) => h.stem === '.claude/hooks/agent-beat'), false)
  assert.strictEqual(hooksFor({ session: { title: true } }).some((h) => h.stem === '.claude/hooks/agent-beat'), false)
  assert.strictEqual(hooksFor({ session: { title: 'agent' } }).filter((h) => h.stem === '.claude/hooks/agent-beat').length, 5)
})

test('ensureHooks writes the heartbeat for an agent-mode project, and not otherwise', () => {
  const a = scratch()
  const b = scratch()
  try {
    ensureHooks(a.dir, { config: { session: { title: 'agent' } } })
    ensureHooks(b.dir)
    const text = (d) => fs.readFileSync(path.join(d, '.claude', 'settings.json'), 'utf8')
    const parsed = JSON.parse(text(a.dir))
    for (const event of ['SessionStart', 'UserPromptSubmit', 'Stop', 'Notification', 'SessionEnd']) {
      assert.ok(JSON.stringify(parsed.hooks[event] || []).includes('agent-beat.cjs'), event)
    }
    assert.ok(!text(b.dir).includes('agent-beat'))
    assert.strictEqual(ensureHooks(a.dir, { config: { session: { title: 'agent' } } }).reason, 'present')
  } finally {
    a.cleanup()
    b.cleanup()
  }
})
