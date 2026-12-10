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
  assert.strictEqual(beat.stateOf('PreToolUse'), 'working')
  assert.strictEqual(beat.stateOf('PostToolUse'), null)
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
    repo: null,
    pid: null,
    pidStart: null,
    spec: null,
    notice: null,
    tool: null,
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

test('the heartbeat is registered on its six events only in agent mode', () => {
  const beats = HOOKS.filter((h) => h.stem === '.claude/hooks/agent-beat')
  assert.deepStrictEqual(beats.map((h) => h.event).sort(), ['Notification', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop', 'UserPromptSubmit'])
  assert.strictEqual(hooksFor(null).some((h) => h.stem === '.claude/hooks/agent-beat'), false)
  assert.strictEqual(hooksFor({ session: { title: true } }).some((h) => h.stem === '.claude/hooks/agent-beat'), false)
  assert.strictEqual(hooksFor({ session: { title: 'agent' } }).filter((h) => h.stem === '.claude/hooks/agent-beat').length, 6)
})

test('ensureHooks writes the heartbeat for an agent-mode project, and not otherwise', () => {
  const a = scratch()
  const b = scratch()
  try {
    ensureHooks(a.dir, { config: { session: { title: 'agent' } } })
    ensureHooks(b.dir)
    const text = (d) => fs.readFileSync(path.join(d, '.claude', 'settings.json'), 'utf8')
    const parsed = JSON.parse(text(a.dir))
    for (const event of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop', 'Notification', 'SessionEnd']) {
      assert.ok(JSON.stringify(parsed.hooks[event] || []).includes('agent-beat.cjs'), event)
    }
    assert.ok(!text(b.dir).includes('agent-beat'))
    assert.strictEqual(ensureHooks(a.dir, { config: { session: { title: 'agent' } } }).reason, 'present')
  } finally {
    a.cleanup()
    b.cleanup()
  }
})


// ── which process, what it is doing, which spec (feat-agent-liveness) ───────

test('parsePs reads pid, parent, start and name under the C locale', () => {
  const procs = beat.parsePs(['  300     1 Fri Dec  4 09:46:22 2026     claude', '  400   300 Thu Dec 10 15:11:01 2026     /bin/zsh', 'garbage'].join('\n'))
  assert.deepStrictEqual(procs.get(300), { ppid: 1, start: 'Fri Dec 4 09:46:22 2026', comm: 'claude' })
  assert.deepStrictEqual(procs.get(400), { ppid: 300, start: 'Thu Dec 10 15:11:01 2026', comm: '/bin/zsh' })
  assert.strictEqual(procs.size, 2)
})

test('parseWin reads the PowerShell walk', () => {
  const procs = beat.parseWin('500|400|2026-12-10T15:00:00.0000000Z|node.exe\r\n400|300|2026-12-10T14:00:00.0000000Z|claude.exe\r\n')
  assert.strictEqual(procs.get(400).comm, 'claude.exe')
  assert.strictEqual(procs.get(500).ppid, 400)
})

test('claudeOf skips shells and takes the first process that is not one', () => {
  const procs = new Map([
    [10, { ppid: 9, start: 's10', comm: '/bin/sh' }],
    [9, { ppid: 8, start: 's9', comm: '-zsh' }],
    [8, { ppid: 7, start: 's8', comm: 'claude' }],
    [7, { ppid: 1, start: 's7', comm: 'Warp' }],
  ])
  assert.deepStrictEqual(beat.claudeOf(10, procs), { pid: 8, start: 's8' })
  assert.deepStrictEqual(beat.claudeOf(8, procs), { pid: 8, start: 's8' })
  // Claude Code under node, with no shell between: node is it.
  assert.deepStrictEqual(beat.claudeOf(5, new Map([[5, { ppid: 1, start: 'x', comm: 'node' }]])), { pid: 5, start: 'x' })
  assert.deepStrictEqual(beat.claudeOf(20, new Map([[20, { ppid: 21, start: 'a', comm: 'powershell.exe' }], [21, { ppid: 1, start: 'b', comm: 'claude.exe' }]])), { pid: 21, start: 'b' })
})

test('claudeOf gives null when the chain cannot be read: cannot-tell, never a guess', () => {
  assert.strictEqual(beat.claudeOf(10, new Map()), null)
  assert.strictEqual(beat.claudeOf(10, new Map([[10, { ppid: 11, start: 'a', comm: 'bash' }]])), null)
})

test('readProcs on this machine finds a process above this one', () => {
  const procs = beat.readProcs(process.pid)
  if (procs.size === 0) return // no ps here: nothing to assert, and nothing claimed
  const found = beat.claudeOf(process.ppid, procs)
  assert.ok(found === null || (Number.isInteger(found.pid) && typeof found.start === 'string'))
})

test('processFor reuses a live pid, and looks again on a start or a dead pid', () => {
  let looked = 0
  const lookup = () => (looked++, { pid: 99, start: 'new' })
  const prev = { pid: 42, pidStart: 'old' }
  assert.deepStrictEqual(beat.processFor('PreToolUse', prev, { lookup, alive: () => true }), { pid: 42, start: 'old' })
  assert.strictEqual(looked, 0)
  assert.deepStrictEqual(beat.processFor('PreToolUse', prev, { lookup, alive: () => false }), { pid: 99, start: 'new' })
  assert.deepStrictEqual(beat.processFor('SessionStart', prev, { lookup, alive: () => true }), { pid: 99, start: 'new' })
  assert.deepStrictEqual(beat.processFor('Stop', null, { lookup }), { pid: 99, start: 'new' })
  assert.strictEqual(beat.processFor('Stop', null, { lookup: () => null }), null)
})

test('shouldWrite throttles PreToolUse to one beat a second, and nothing else', () => {
  const now = new Date('2026-12-10T10:00:01.500Z')
  const recent = { state: 'working', at: '2026-12-10T10:00:01.000Z' }
  const older = { state: 'working', at: '2026-12-10T10:00:00.000Z' }
  assert.strictEqual(beat.shouldWrite('PreToolUse', recent, now), false)
  assert.strictEqual(beat.shouldWrite('PreToolUse', older, now), true)
  assert.strictEqual(beat.shouldWrite('PreToolUse', { state: 'waiting', at: recent.at }, now), true)
  assert.strictEqual(beat.shouldWrite('Stop', recent, now), true)
  assert.strictEqual(beat.shouldWrite('PreToolUse', null, now), true)
})

test('activityOf shows a Bash call by its description, never its command', () => {
  const a = beat.activityOf({ tool_name: 'Bash', tool_input: { command: 'curl -H "Authorization: x" …', description: 'Fetch the board' } })
  assert.deepStrictEqual(a, { name: 'Bash', target: 'Fetch the board' })
  assert.deepStrictEqual(beat.activityOf({ tool_name: 'Bash', tool_input: { command: 'secret-ish' } }), { name: 'Bash', target: null })
})

test('activityOf names a file relative to the session, and one outside by its name', () => {
  assert.deepStrictEqual(beat.activityOf({ tool_name: 'Edit', cwd: '/w', tool_input: { file_path: '/w/src/hub/page.js' } }), { name: 'Edit', target: 'src/hub/page.js' })
  assert.deepStrictEqual(beat.activityOf({ tool_name: 'Read', cwd: '/w', tool_input: { file_path: '/etc/hosts' } }), { name: 'Read', target: 'hosts' })
  assert.strictEqual(beat.activityOf({ tool_name: 'Grep', tool_input: { pattern: 'x'.repeat(200) } }).target.length, 80)
  assert.strictEqual(beat.activityOf({}), null)
})

test('a PreToolUse beat carries the tool; later beats keep it as the last activity', () => {
  const now = new Date('2026-12-10T10:00:00Z')
  const pre = beat.beatFor({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Edit', cwd: '/w', tool_input: { file_path: '/w/a.js' } }, { project: 'p', now })
  assert.deepStrictEqual(pre.tool, { name: 'Edit', target: 'a.js', at: now.toISOString() })
  assert.strictEqual(pre.state, 'working')
  const stop = beat.beatFor({ hook_event_name: 'Stop', session_id: 's1' }, { project: 'p', now, prev: pre })
  assert.deepStrictEqual(stop.tool, pre.tool)
})

test('agent-beat writes the binding’s spec and the pid into the beat', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    fs.mkdirSync(path.join(hub.dir, 'bindings'), { recursive: true })
    fs.writeFileSync(path.join(hub.dir, 'bindings', 's1.json'), JSON.stringify({ session: 's1', project: p.dir, spec: 'feat-x' }))
    const r = runHook({ hook_event_name: 'SessionStart', session_id: 's1', cwd: p.dir }, { project: p.dir, hub: hub.dir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    const written = JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8'))
    assert.strictEqual(written.spec, 'feat-x')
    // ps may be missing in a sandbox: then the pid is null, never a guess.
    assert.ok(written.pid === null || Number.isInteger(written.pid))
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('agent-beat skips a PreToolUse beat inside the throttle window, silently', () => {
  const p = scratch()
  const hub = scratch()
  try {
    projectAt(p.dir, { title: 'agent' })
    fs.mkdirSync(path.join(hub.dir, 'agents'), { recursive: true })
    const prev = { session: 's1', state: 'working', at: new Date().toISOString(), event: 'UserPromptSubmit', pid: process.pid, pidStart: 'x' }
    fs.writeFileSync(beatFile(hub.dir, 's1'), JSON.stringify(prev))
    const r = runHook({ hook_event_name: 'PreToolUse', session_id: 's1', cwd: p.dir, tool_name: 'Read', tool_input: { file_path: '/x' } }, { project: p.dir, hub: hub.dir })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    assert.strictEqual(JSON.parse(fs.readFileSync(beatFile(hub.dir, 's1'), 'utf8')).event, 'UserPromptSubmit')
  } finally {
    p.cleanup()
    hub.cleanup()
  }
})

test('on Windows the lookup reads the helper’s answer while that process runs, else starts the helper', () => {
  const hub = scratch()
  try {
    const started = []
    const start = (...a) => started.push(a)
    const look = beat.lookupFor(hub.dir, 's1', { platform: 'win32', from: 77, alive: () => true, start })
    assert.strictEqual(look(), null)
    assert.deepStrictEqual(started, [[hub.dir, 's1', 77]])
    fs.mkdirSync(path.join(hub.dir, 'agents'), { recursive: true })
    fs.writeFileSync(path.join(hub.dir, 'agents', 's1.proc.json'), JSON.stringify({ pid: 500, start: 'w' }))
    assert.deepStrictEqual(look(), { pid: 500, start: 'w' })
    assert.strictEqual(started.length, 1)
    const gone = beat.lookupFor(hub.dir, 's1', { platform: 'win32', from: 77, alive: () => false, start })
    assert.strictEqual(gone(), null)
    assert.strictEqual(started.length, 2)
  } finally {
    hub.cleanup()
  }
})

test('the helper writes the process it found, and nothing for an id that would leave the folder', { skip: process.platform === 'win32' }, () => {
  const hub = scratch()
  try {
    beat.procMain(hub.dir, '../x', process.pid)
    assert.strictEqual(fs.existsSync(path.join(hub.dir, 'agents')), false)
    beat.procMain(hub.dir, 's1', process.pid)
    const file = path.join(hub.dir, 'agents', 's1.proc.json')
    if (!fs.existsSync(file)) return // no ps here: nothing found, nothing written
    const found = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.ok(Number.isInteger(found.pid))
  } finally {
    hub.cleanup()
  }
})

test('the hub never reads a helper’s answer as a beat', () => {
  const hub = scratch()
  try {
    fs.mkdirSync(path.join(hub.dir, 'agents'), { recursive: true })
    fs.writeFileSync(path.join(hub.dir, 'agents', 's1.proc.json'), JSON.stringify({ pid: 500, start: 'w' }))
    const { readBeats } = require('../src/hub/agents.js')
    assert.deepStrictEqual(readBeats(hub.dir), { ok: true, beats: [] })
  } finally {
    hub.cleanup()
  }
})

test('repoOf finds the primary checkout from the checkout, a subfolder, and a worktree', () => {
  const s = scratch()
  try {
    const main = path.join(s.dir, 'acme')
    fs.mkdirSync(path.join(main, '.git', 'worktrees', 'feat-x'), { recursive: true })
    fs.mkdirSync(path.join(main, 'src'), { recursive: true })
    const wt = path.join(s.dir, 'acme-wt', 'feat-x')
    fs.mkdirSync(path.join(wt, 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'feat-x')}\n`)
    assert.strictEqual(beat.repoOf(main), main)
    assert.strictEqual(beat.repoOf(path.join(main, 'src')), main)
    assert.strictEqual(beat.repoOf(path.join(wt, 'pkg')), main)
  } finally {
    s.cleanup()
  }
})

test('noticeOf tells a permission prompt from an idle notice, by type or by words', () => {
  const n = (over) => beat.noticeOf({ hook_event_name: 'Notification', ...over })
  assert.strictEqual(n({ notification_type: 'permission_prompt' }), 'permission')
  assert.strictEqual(n({ notification_type: 'idle_prompt' }), 'idle')
  assert.strictEqual(n({ message: 'Claude needs your permission to use Bash' }), 'permission')
  assert.strictEqual(n({ message: 'Claude is waiting for your input' }), 'idle')
  assert.strictEqual(n({ message: 'something new' }), null)
  assert.strictEqual(beat.noticeOf({ hook_event_name: 'Stop', message: 'permission' }), null)
})
