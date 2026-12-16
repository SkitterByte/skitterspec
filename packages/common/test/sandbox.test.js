'use strict'

// feat-run-self-checks phase 3: a sandbox host for live drills. A kill signals
// only a process the sandbox recorded, and only while it is still that process.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const sandbox = require('../src/env/sandbox.js')

function fixture({ starts = {} } = {}) {
  const stateRoot = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-')))
  const p = sandbox.pathsFor(stateRoot, 'feat-x')
  const killed = []
  const hostCalls = []
  const live = { ...starts }
  let nextPid = 500
  const io = {
    now: () => 'T0',
    start: (pid) => live[pid] || null,
    kill: (pid, sig) => {
      killed.push([pid, sig])
      delete live[pid]
    },
    hostPid: () => nextPid,
    http: async (cfg, method, route) => {
      if (route === '/sessions') return { status: 200, json: { sessions: io.sessions || [] } }
      return io.needsFor ? io.needsFor(route) : { status: 200, json: { needs: [] } }
    },
    host: async (args, opts = {}) => {
      hostCalls.push({ args, opts })
      if (args[0] === 'start') {
        fs.mkdirSync(p.host, { recursive: true })
        fs.writeFileSync(path.join(p.host, 'host.json'), JSON.stringify({ port: 4321, control: 'c', project: '/proj' }))
        live[nextPid] = 'Mon Dec 14 10:00:00 2026'
        return { code: 0, out: 'skitterspec host: started\n' }
      }
      if (args[0] === 'stop') delete live[nextPid]
      return { code: 0, out: `skitterspec host: ${args[0]} ok\n` }
    },
  }
  let text = ''
  const run = (action, extra = {}) => {
    text = ''
    return sandbox.sandboxCommand(action, { spec: 'feat-x', stateRoot, project: '/proj', io, out: { write: (s) => (text += s) }, ...extra }).then((code) => ({ code, text }))
  }
  const sessions = (obj) => fs.writeFileSync(path.join(p.host, 'sessions.json'), JSON.stringify(obj))
  return { stateRoot, p, io, live, killed, hostCalls, run, sessions, cleanup: () => fs.rmSync(stateRoot, { recursive: true, force: true }) }
}

// ---- the rule -----------------------------------------------------------------

test('sameProcess: only a recorded pid whose start time still matches', () => {
  assert.strictEqual(sandbox.sameProcess({ pid: 10, start: 'A' }, 'A').ok, true)
  assert.match(sandbox.sameProcess({ pid: 10, start: 'A' }, 'B').reason, /different process/)
  assert.match(sandbox.sameProcess({ pid: 10, start: 'A' }, null).reason, /gone, or its start time cannot be read/)
  assert.match(sandbox.sameProcess({ pid: 10, start: null }, 'A').reason, /no start time was recorded/)
  assert.match(sandbox.sameProcess({ pid: undefined, start: 'A' }, 'A').reason, /no pid was recorded/)
})

test('procStart: a pid nobody can read, and Windows, are null', () => {
  assert.strictEqual(sandbox.procStart(123, { run: () => ({ status: 1, stdout: '' }) }), null)
  assert.strictEqual(sandbox.procStart(123, { platform: 'win32', run: () => ({ status: 0, stdout: 'x' }) }), null)
  assert.strictEqual(sandbox.procStart(0), null)
  assert.strictEqual(sandbox.procStart(123, { platform: 'linux', run: () => ({ status: 0, stdout: ' Mon Dec 14 10:00:00 2026\n' }) }), 'Mon Dec 14 10:00:00 2026')
  // A real start time exists only off Windows, where procStart answers null by design.
  if (process.platform !== 'win32') assert.ok(sandbox.procStart(process.pid), 'this process has a start time')
})


test('up --claude: the sandbox runs that CLI, resolved; without it the project\'s', async () => {
  const f = fixture()
  try {
    await f.run('up', { claude: 'stub.cjs' })
    assert.strictEqual(f.hostCalls[0].opts.claude, path.resolve('stub.cjs'))
  } finally {
    f.cleanup()
  }
  const g = fixture()
  try {
    await g.run('up')
    assert.strictEqual(g.hostCalls[0].opts.claude, null, 'no flag leaves host.claude to the config')
  } finally {
    g.cleanup()
  }
})

test('host start: a claude option wins over host.claude, and stays out of the config', async () => {
  const command = require('../src/host/command.js')
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-cfg-')))
  const config = { host: { claude: '/usr/bin/claude' } }
  try {
    // Start fails fast (no engine to run), but host.json is written first.
    await command.hostCommand(['start', '--state-dir', dir], { out: { write: () => {} }, project: dir, config, engine: '/nonexistent', claude: '/stub' })
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'host.json'), 'utf8')).claude, '/stub')
    assert.strictEqual(config.host.claude, '/usr/bin/claude')
  } finally {
    try { await command.hostCommand(['stop', '--state-dir', dir], { out: { write: () => {} }, project: dir, config }) } catch {}
    // Windows holds the folder briefly after the failed start exits (EPERM).
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

// ---- up, status, down -----------------------------------------------------------

test('up starts a host on its own state and hub dirs, and records what it started', async () => {
  const f = fixture()
  try {
    const r = await f.run('up')
    assert.strictEqual(r.code, 0)
    assert.match(r.text, /^sandbox: up for feat-x \(pid 500, port 4321\)/)
    assert.deepStrictEqual(f.hostCalls[0].args, ['start', '--state-dir', f.p.host])
    assert.strictEqual(f.hostCalls[0].opts.hubDir, f.p.hub)
    assert.ok(f.p.host.startsWith(path.join(f.stateRoot, 'sandbox', 'feat-x')))
    const rec = JSON.parse(fs.readFileSync(f.p.record, 'utf8'))
    assert.deepStrictEqual([rec.hostPid, rec.hostStart, rec.port], [500, 'Mon Dec 14 10:00:00 2026', 4321])
    const again = await f.run('up')
    assert.match(again.text, /already/)
    assert.strictEqual(f.hostCalls.length, 1, 'a second up starts nothing')
  } finally {
    f.cleanup()
  }
})

test('status counts needs by kind, and needs that cannot be read are null, not zero', async () => {
  const f = fixture()
  try {
    await f.run('up')
    f.io.sessions = [{ target: 'chore-toy', state: 'working', pid: 900 }]
    f.io.needsFor = () => ({ status: 200, json: { needs: [{ kind: 'permission' }, { kind: 'stalled' }] } })
    let body = JSON.parse((await f.run('status', { json: true })).text)
    assert.deepStrictEqual(body.needs, { total: 2, permission: 1, stalled: 1 })
    assert.strictEqual(body.sessionCount, 1)
    f.io.needsFor = () => ({ status: 502, json: { error: 'x' } })
    body = JSON.parse((await f.run('status', { json: true })).text)
    assert.strictEqual(body.needs, null)
  } finally {
    f.cleanup()
  }
})

test('down stops the host and removes the state; with nothing up it says so and exits 0', async () => {
  const f = fixture()
  try {
    const none = await f.run('down')
    assert.strictEqual(none.code, 0)
    assert.match(none.text, /sandbox: down for feat-x \(nothing was up\)/)
    await f.run('up')
    const r = await f.run('down')
    assert.strictEqual(r.code, 0)
    assert.match(r.text, /^sandbox: down for feat-x\n$/)
    assert.deepStrictEqual(f.hostCalls.at(-1).args, ['stop', '--state-dir', f.p.host])
    assert.ok(!fs.existsSync(f.p.root))
  } finally {
    f.cleanup()
  }
})

// ---- kill -----------------------------------------------------------------------

test('kill: a session the sandbox recorded, still the same process, is signalled', async () => {
  const f = fixture({ starts: { 900: 'S1' } })
  try {
    await f.run('up')
    f.sessions({ 'chore-toy': { target: 'chore-toy', pid: 900, pidStart: 'S1' } })
    const r = await f.run('kill', { target: 'chore-toy' })
    assert.strictEqual(r.code, 0)
    assert.match(r.text, /sandbox: killed session chore-toy \(pid 900\)/)
    assert.deepStrictEqual(f.killed, [[900, 'SIGKILL']])
  } finally {
    f.cleanup()
  }
})

test('kill never signals a pid it did not record', async () => {
  const f = fixture({ starts: { 900: 'S1', 901: 'S9' } })
  try {
    await f.run('up')
    f.sessions({ 'chore-toy': { target: 'chore-toy', pid: 900, pidStart: 'S1' } })
    for (const target of ['901', 'other-spec', '', null]) {
      const r = await f.run('kill', { target })
      assert.strictEqual(r.code, 1, String(target))
      assert.match(r.text, /nothing signalled/)
    }
    assert.deepStrictEqual(f.killed, [])
  } finally {
    f.cleanup()
  }
})

test('kill never signals a recorded pid whose start time changed, or that has none', async () => {
  const f = fixture({ starts: { 900: 'REUSED', 902: 'S2' } })
  try {
    await f.run('up')
    f.sessions({ a: { target: 'a', pid: 900, pidStart: 'S1' }, b: { target: 'b', pid: 902 }, c: { target: 'c', pid: 903, pidStart: 'S3' }, d: { target: 'd' } })
    for (const [target, why] of [['a', /different process/], ['b', /no start time was recorded/], ['c', /is gone, or its start time cannot be read/], ['d', /no pid was recorded/]]) {
      const r = await f.run('kill', { target })
      assert.strictEqual(r.code, 1)
      assert.match(r.text, /^sandbox: left alone/)
      assert.match(r.text, why)
    }
    assert.deepStrictEqual(f.killed, [])
  } finally {
    f.cleanup()
  }
})

test('kill host signals the sandbox host and no other; with nothing started it signals nothing', async () => {
  const f = fixture()
  try {
    const none = await f.run('kill', { target: 'host' })
    assert.strictEqual(none.code, 1)
    assert.match(none.text, /nothing was started/)
    await f.run('up')
    const r = await f.run('kill', { target: 'host' })
    assert.strictEqual(r.code, 0)
    assert.deepStrictEqual(f.killed, [[500, 'SIGKILL']])
    const after = await f.run('status')
    assert.match(after.text, /^sandbox: down for feat-x/)
  } finally {
    f.cleanup()
  }
})

// ---- teardown's sweep -------------------------------------------------------------

test('sweep stops a host that is still the recorded process, and removes the state', () => {
  const f = fixture()
  try {
    fs.mkdirSync(f.p.root, { recursive: true })
    fs.writeFileSync(f.p.record, JSON.stringify({ hostPid: 700, hostStart: 'H1' }))
    const signalled = []
    const r = sandbox.sweep(f.stateRoot, 'feat-x', { start: () => 'H1', signal: (pid, sig) => signalled.push([pid, sig]) })
    assert.deepStrictEqual(r, { was: true, stopped: true })
    assert.deepStrictEqual(signalled, [[700, 'SIGTERM']])
    assert.ok(!fs.existsSync(f.p.root))
  } finally {
    f.cleanup()
  }
})

test('sweep stays silent: no sandbox, and a recorded pid that is now another process', () => {
  const f = fixture()
  try {
    const signalled = []
    const signal = (pid, sig) => signalled.push([pid, sig])
    assert.deepStrictEqual(sandbox.sweep(f.stateRoot, 'feat-x', { start: () => 'H1', signal }), { was: false, stopped: false })
    fs.mkdirSync(f.p.root, { recursive: true })
    fs.writeFileSync(f.p.record, JSON.stringify({ hostPid: 700, hostStart: 'H1' }))
    assert.deepStrictEqual(sandbox.sweep(f.stateRoot, 'feat-x', { start: () => 'OTHER', signal }), { was: true, stopped: false })
    assert.deepStrictEqual(signalled, [], 'nothing was signalled')
  } finally {
    f.cleanup()
  }
})

// ---- the host records which process a session is ------------------------------------

test('the host records a session pid with its start time, and nothing when there is none', async () => {
  const { createHost } = require('../src/host/server.js')
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-host-'))
  try {
    fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: 3 }))
    let pid = process.pid
    const host = createHost(stateDir, {
      hubDir: path.join(stateDir, 'hub'),
      exec: async (args) => ({ stdout: JSON.stringify(args[1] === 'resolve' ? { ok: true, worktree: '/wt/x' } : {}) }),
      runSessionImpl: () => {
        const p = new Promise(() => {})
        if (pid) p.pid = pid
        p.stop = () => {}
        return p
      },
      waitImpl: () => ({ done: new Promise(() => {}), cancel: () => {} }),
    })
    await host.start('feat-a', 'start')
    const a = host.list().find((s) => s.target === 'feat-a')
    assert.strictEqual(a.pid, process.pid)
    assert.strictEqual(a.pidStart, sandbox.procStart(process.pid))
    pid = null
    await host.start('feat-b', 'start')
    const b = host.list().find((s) => s.target === 'feat-b')
    assert.strictEqual('pid' in b, false)
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true })
  }
})
