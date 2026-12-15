'use strict'

/**
 * A sandbox host for live drills (feat-run-self-checks).
 *
 * A self-check that has to start, kill or restart a host and its sessions
 * must never do it to the operator's own. `spec-env sandbox up <spec>` starts
 * `host/server.js` FROM THE CODE THAT IS RUNNING THIS COMMAND (the spec's
 * worktree, when run from it) with its own state dir, its own hub dir and a
 * free port, all under `<state>/sandbox/<spec>/`.
 *
 * A KILL SIGNALS ONLY WHAT THE SANDBOX STARTED, AND ONLY WHILE IT IS STILL
 * THAT PROCESS. A pid is recorded together with the process's start time, and
 * both must still match before a signal is sent. A pid the OS has reused has
 * a different start time, so it is left alone.
 *
 * WHAT WOULD FOOL THIS: the start time comes from `ps`, to the second. A pid
 * reused within the same second as the process it replaced would match. Where
 * `ps` cannot answer (Windows, or a process already gone), that is
 * cannot-tell, and cannot-tell never signals
 * (`.claude/rules/negative-checks.md` rule 4).
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

/** When `pid` started, as `ps` prints it, or null when nobody can say. */
function procStart(pid, { run = spawnSync, platform = process.platform } = {}) {
  if (!Number.isInteger(pid) || pid <= 0 || platform === 'win32') return null
  try {
    const r = run('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' })
    const out = r && r.status === 0 ? String(r.stdout || '').trim() : ''
    return out || null
  } catch {
    return null
  }
}

/**
 * May `pid` be signalled as the process recorded with `start`? Pure over
 * `now`, the start time read this moment.
 * @returns {{ ok: boolean, reason: string }}
 */
function sameProcess({ pid, start }, now) {
  if (!Number.isInteger(pid) || pid <= 0) return { ok: false, reason: 'no pid was recorded' }
  if (!start) return { ok: false, reason: 'no start time was recorded with the pid' }
  if (!now) return { ok: false, reason: 'the process is gone, or its start time cannot be read' }
  if (now !== start) return { ok: false, reason: 'the pid now belongs to a different process' }
  return { ok: true, reason: 'the recorded process' }
}

const SPEC_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

function pathsFor(stateRoot, spec) {
  const root = path.join(stateRoot, 'sandbox', spec)
  return { root, host: path.join(root, 'host'), hub: path.join(root, 'hub'), record: path.join(root, 'sandbox.json') }
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

/**
 * The verb. Every effect goes through `io`, so the tests drive it with fakes:
 * `host(args)` runs `hostCommand` against the sandbox's state dir and returns
 * `{ code, out }`; `http(cfg, method, route, body)` calls the sandbox host;
 * `start(pid)` reads a start time; `kill(pid, signal)` signals.
 */
async function sandboxCommand(action, { spec, stateRoot, project, target = null, verb = null, claude = null, json = false, io, out = process.stdout }) {
  const say = (obj, text) => out.write(json ? JSON.stringify(obj, null, 2) + '\n' : text + '\n')
  if (!SPEC_RE.test(String(spec || ''))) {
    say({ ok: false, reason: 'no spec named' }, 'sandbox: name a spec — spec-env sandbox <up|status|run|kill|down> <spec>')
    return 1
  }
  const p = pathsFor(stateRoot, spec)
  const rec = readJson(p.record)
  const hostCfg = () => readJson(path.join(p.host, 'host.json'))
  const hostAlive = () => Boolean(rec) && sameProcess({ pid: rec.hostPid, start: rec.hostStart }, io.start(rec.hostPid)).ok

  if (action === 'up') {
    if (rec && hostAlive()) {
      say({ ok: true, up: true, already: true, spec, pid: rec.hostPid, port: rec.port, stateDir: p.host, hubDir: p.hub }, `sandbox: up for ${spec} already (pid ${rec.hostPid}, port ${rec.port})`)
      return 0
    }
    fs.mkdirSync(p.hub, { recursive: true, mode: 0o700 })
    // `--claude <path>`: the CLI this sandbox's sessions run, in place of the
    // project's `host.claude`. A drill can then run a stub that spends nothing
    // and touches no worktree (feat-run-stall-watchdog). It is the sandbox's
    // own setting, never written to env.config.json.
    const started = await io.host(['start', '--state-dir', p.host], { hubDir: p.hub, claude: claude ? path.resolve(claude) : null })
    const cfg = hostCfg()
    const pid = io.hostPid(p.host)
    if (started.code !== 0 || !cfg || !pid) {
      say({ ok: false, reason: started.out.trim() || 'the host did not start' }, `sandbox: could not start — ${started.out.trim() || 'the host did not start'}`)
      return 1
    }
    const record = { spec, project, hostPid: pid, hostStart: io.start(pid), port: cfg.port, startedAt: io.now() }
    fs.writeFileSync(p.record, JSON.stringify(record, null, 2) + '\n')
    say({ ok: true, up: true, already: false, spec, pid, port: cfg.port, stateDir: p.host, hubDir: p.hub }, `sandbox: up for ${spec} (pid ${pid}, port ${cfg.port})\n  state: ${p.root}\n  the operator's own host is not touched`)
    return 0
  }

  if (action === 'status') {
    const up = hostAlive()
    const cfg = up ? hostCfg() : null
    let sessions = []
    const needs = { total: 0, permission: 0 }
    let needsRead = up
    if (up && cfg) {
      const r = await io.http(cfg, 'GET', '/sessions')
      sessions = r.status === 200 && r.json && Array.isArray(r.json.sessions) ? r.json.sessions : []
      for (const s of sessions) {
        const n = await io.http(cfg, 'GET', `/needs?spec=${encodeURIComponent(s.target)}`)
        if (n.status !== 200 || !n.json || !Array.isArray(n.json.needs)) {
          needsRead = false
          continue
        }
        for (const need of n.json.needs) {
          needs.total += 1
          needs[need.kind] = (needs[need.kind] || 0) + 1
        }
      }
    }
    const body = {
      ok: true,
      spec,
      up,
      pid: rec ? rec.hostPid : null,
      port: rec ? rec.port : null,
      sessions: sessions.map((s) => ({ target: s.target, state: s.state, pid: s.pid || null, sessionId: s.sessionId || null, stall: s.stall || null })),
      sessionCount: sessions.length,
      // Null when a session's needs could not be read: not "none".
      needs: needsRead ? needs : null,
    }
    const lines = [up ? `sandbox: up for ${spec} (pid ${rec.hostPid}, port ${rec.port})` : `sandbox: down for ${spec}`]
    for (const s of body.sessions) lines.push(`  ${s.target}  ${s.state}${s.pid ? `  pid ${s.pid}` : ''}`)
    if (up) lines.push(needsRead ? `  needs: ${needs.total}` : '  needs: could not be read')
    say(body, lines.join('\n'))
    return 0
  }

  if (action === 'run') {
    if (!hostAlive()) {
      say({ ok: false, reason: 'not up' }, `sandbox: not up for ${spec} — spec-env sandbox up ${spec}`)
      return 1
    }
    const r = await io.host(['run', String(target || ''), String(verb || ''), '--state-dir', p.host])
    say({ ok: r.code === 0, out: r.out.trim() }, `sandbox: ${r.out.trim().replace(/^skitterspec host:\s*/, '')}`)
    return r.code
  }

  if (action === 'kill') {
    if (!rec) {
      say({ ok: false, killed: false, reason: 'nothing was started' }, `sandbox: nothing was started for ${spec} — nothing signalled`)
      return 1
    }
    let victim
    if (target === 'host') victim = { what: 'the sandbox host', pid: rec.hostPid, start: rec.hostStart }
    else {
      const s = (readJson(path.join(p.host, 'sessions.json'), {}) || {})[String(target || '')]
      if (!s) {
        say({ ok: false, killed: false, reason: `no session ${target}` }, `sandbox: no session "${target}" in this sandbox — nothing signalled (name a session's spec, or host)`)
        return 1
      }
      victim = { what: `session ${target}`, pid: s.pid, start: s.pidStart }
    }
    const check = sameProcess(victim, io.start(victim.pid))
    if (!check.ok) {
      say({ ok: false, killed: false, pid: victim.pid || null, reason: check.reason }, `sandbox: left alone — ${victim.what}: ${check.reason}`)
      return 1
    }
    io.kill(victim.pid, 'SIGKILL')
    say({ ok: true, killed: true, pid: victim.pid, what: victim.what }, `sandbox: killed ${victim.what} (pid ${victim.pid})`)
    return 0
  }

  if (action === 'down') {
    if (!rec && !fs.existsSync(p.root)) {
      say({ ok: true, up: false, was: false }, `sandbox: down for ${spec} (nothing was up)`)
      return 0
    }
    // The host's own stop reads its pid file and ends its sessions with it. A
    // pid file whose process is gone stops nothing, which is the right answer.
    if (hostAlive()) await io.host(['stop', '--state-dir', p.host])
    fs.rmSync(p.root, { recursive: true, force: true })
    say({ ok: true, up: false, was: true }, `sandbox: down for ${spec}`)
    return 0
  }

  say({ ok: false, reason: `unknown action ${action}` }, 'sandbox: spec-env sandbox <up|status|run <target> <verb>|kill <session|host>|down> <spec>')
  return 1
}

/**
 * Teardown's sweep: stop the sandbox host if it is still the recorded
 * process, and remove the sandbox's state. Synchronous and never throws.
 */
function sweep(stateRoot, spec, { start = procStart, signal = require('./supervise.js').signalGroup } = {}) {
  const p = pathsFor(stateRoot, spec)
  if (!fs.existsSync(p.root)) return { was: false, stopped: false }
  const rec = readJson(p.record)
  let stopped = false
  if (rec && sameProcess({ pid: rec.hostPid, start: rec.hostStart }, start(rec.hostPid)).ok) {
    try {
      signal(rec.hostPid, 'SIGTERM')
      stopped = true
    } catch {}
  }
  try {
    fs.rmSync(p.root, { recursive: true, force: true })
  } catch {}
  return { was: true, stopped }
}

/** The real effects: the host command in-process, HTTP to the sandbox, ps, kill. */
function realIo({ project, engine, config }) {
  const command = require('../host/command.js')
  return {
    now: () => new Date().toISOString(),
    start: (pid) => procStart(pid),
    kill: (pid, signal) => process.kill(pid, signal),
    hostPid: (stateDir) => command._runningPid(stateDir),
    http: (cfg, method, route, body) => command._call(cfg, method, route, body),
    host: async (args, { hubDir = null, claude = null } = {}) => {
      let text = ''
      const code = await command.hostCommand(args, { out: { write: (s) => (text += s) }, project, config, engine, hubDir, claude })
      return { code, out: text }
    },
  }
}

module.exports = { procStart, sameProcess, pathsFor, sandboxCommand, sweep, realIo }
