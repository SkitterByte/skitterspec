'use strict'

/**
 * The hub's side of hosted sessions (feat-hub-hosted-agents phase 4): read a
 * project's sessions for the page, and drive its host — starting the host on
 * first use. The hub never talks to `claude`; it asks the project's host,
 * over loopback, with the control secret from that host's state directory.
 */

const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { spawn } = require('node:child_process')

const { hostStateDir } = require('./command.js')
const { readPid, isAlive } = require('../env/supervise.js')
const { parseRun } = require('./verbs.js')

const BIN = path.join(__dirname, '..', '..', 'bin', 'skitterspec.js')

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}

/** The host for `repo`: its config while its pid is alive, else null. */
function runningHost(repo, { stateDirFor = hostStateDir } = {}) {
  const dir = stateDirFor(repo)
  const pid = readPid(path.join(dir, 'host.pid'))
  const cfg = readJson(path.join(dir, 'host.json'))
  return pid && isAlive(pid) && cfg && cfg.port && cfg.control ? cfg : null
}

/**
 * A project's hosted sessions, by spec, read from its host's record. A host
 * that is not running still has its record: waiting sessions show as waiting
 * (they wake once it is back), working ones as interrupted. Pure but for
 * reading the files.
 */
function sessionsFor(repo, opts = {}) {
  if (!repo) return { running: false, sessions: {} }
  const dir = (opts.stateDirFor || hostStateDir)(repo)
  const rec = readJson(path.join(dir, 'sessions.json')) || {}
  const cfg = runningHost(repo, opts)
  const running = Boolean(cfg)
  const sessions = {}
  for (const [k, s] of Object.entries(rec)) {
    if (!s || typeof s !== 'object') continue
    const state = !running && (s.state === 'working' || s.state === 'queued') ? 'interrupted' : s.state
    sessions[k] = { target: k, verb: s.verb, state, wait: s.wait || null, sessionId: s.sessionId || null }
    // How a run that stopped early stopped (feat-hub-control-surface phase 3):
    // the host's one-line reason, a failed start's error, when it ended, and
    // its cause in kinds. A record written before the cause existed has it
    // sorted here from the same fields, so an older stall still says why.
    if (state === 'stalled' || state === 'failed') {
      if (s.stall && typeof s.stall === 'object') sessions[k].stall = { reason: s.stall.reason || null, at: s.stall.at || null, resumed: Boolean(s.stall.resumed) }
      if (s.error) sessions[k].error = String(s.error)
      const c = s.cause && typeof s.cause === 'object' && typeof s.cause.kind === 'string' ? s.cause : require('./server.js').stopCause({ ...s, state })
      sessions[k].cause = { kind: c.kind, text: String(c.text || '') }
    }
    if (s.endedAt) sessions[k].endedAt = s.endedAt
  }
  // The slots a running host allows (feat-hub-control-surface phase 2), read
  // as the host reads them (`host/server.js`: its record's number, else 3);
  // null where no host runs.
  const maxSessions = cfg ? (Number.isInteger(cfg.maxSessions) && cfg.maxSessions > 0 ? cfg.maxSessions : 3) : null
  return { running, sessions, maxSessions }
}

function call(cfg, method, route, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : ''
    const req = http.request({ host: '127.0.0.1', port: cfg.port, method, path: route, headers: { 'x-skitterspec-host': cfg.control, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => {
        let json = null
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, json })
      })
    })
    req.setTimeout(30_000, () => req.destroy(new Error('the host did not answer')))
    req.on('error', (e) => resolve({ status: null, json: { error: e.message } }))
    req.end(data)
  })
}

function startHostFor(repo) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, 'host', 'start'], { cwd: repo, windowsHide: true, stdio: 'ignore' })
    child.on('error', () => resolve(false))
    child.on('close', (code) => resolve(code === 0))
  })
}

/**
 * `drive({ project, target, verb })` or `drive({ project, target, stop: true })`.
 * `{ ok, status, why }`. The verb is checked here AND by the host: the hub
 * forwards nothing the host would not accept.
 */
function createDriver({ repoOf, runningHostImpl = runningHost, startHost = startHostFor, callImpl = call }) {
  return async function drive({ project, target, verb = null, stop = false }) {
    if (!stop) {
      const p = parseRun(target, verb)
      if (!p.ok) return { ok: false, status: 400, why: p.why }
    }
    const repo = await repoOf(project)
    if (!repo) return { ok: false, status: 404, why: `${project} is not a project the hub knows` }
    let cfg = runningHostImpl(repo)
    if (!cfg && !stop) {
      if (!(await startHost(repo))) return { ok: false, status: 502, why: `could not start ${project}'s host — run skitterspec host start in it` }
      cfg = runningHostImpl(repo)
    }
    if (!cfg) return { ok: false, status: 409, why: `${project}'s host is not running` }
    const r = stop ? await callImpl(cfg, 'POST', '/stop', { target }) : await callImpl(cfg, 'POST', '/run', { target, verb })
    const okStatus = stop ? 200 : 202
    if (r.status === okStatus) return { ok: true, status: 200, state: r.json && r.json.state, target: (r.json && r.json.target) || target }
    return { ok: false, status: r.status || 502, why: (r.json && r.json.error) || `${project}'s host answered ${r.status}` }
  }
}

module.exports = { runningHost, sessionsFor, createDriver }
