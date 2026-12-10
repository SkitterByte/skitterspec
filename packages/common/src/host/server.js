'use strict'

/**
 * The host daemon for one project (feat-hub-hosted-agents decision 2): a
 * loopback control server that runs the person's own `claude` CLI, one
 * session per spec, and keeps the list.
 *
 *   node server.js <stateDir>
 *
 * Bound to 127.0.0.1 only, and every request carries the control secret from
 * the state directory, so only someone who can read this person's files can
 * drive it. The hub reaches it in phase 4 through paired device tokens; this
 * server never faces the network.
 *
 * The state directory holds `host.json` (project, engine entry, port, control
 * secret, written by `host start`) and `sessions.json`, the list a restart
 * reads back (phase 3).
 */

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const crypto = require('node:crypto')

const { parseRun, promptFor, VERBS } = require('./verbs.js')
const { runSession } = require('./session.js')
const bridge = require('./bridge.js')

const MAX_BODY = 4096

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}

/** Constant-time compare of the control secret. */
function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''))
  const y = Buffer.from(String(b || ''))
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y)
}

/**
 * Where a verb's session stands. `{ ok, cwd, worktree }` or `{ ok: false, why }`.
 * `resolved` is `spec-env resolve <spec> --json` (null for an idea). Pure.
 *
 * WHAT WOULD FOOL THIS: a worktree left behind by a declined teardown still
 * resolves, so a finished spec could be started again here. The verbs it
 * would run (`/spec-start`, `/spec-next`) refuse a completed spec themselves.
 */
function placeFor(verb, project, resolved) {
  const where = VERBS[verb].where
  if (where === 'primary') return { ok: true, cwd: project, worktree: null }
  if (!resolved || !resolved.ok) return { ok: false, why: 'the engine cannot find that spec here' }
  if (resolved.worktree) return { ok: true, cwd: resolved.worktree, worktree: resolved.worktree }
  if (where === 'either') return { ok: true, cwd: project, worktree: null }
  return { ok: false, why: `it has no worktree, and ${verb} would build in the primary checkout` }
}

function createHost(stateDir, { runSessionImpl = runSession, exec, now = () => new Date() } = {}) {
  const cfg = readJson(path.join(stateDir, 'host.json'), null)
  if (!cfg || !cfg.project || !cfg.control) throw new Error(`${stateDir}/host.json is missing or unreadable — start the host with skitterspec host start`)
  const run = exec || ((args) => bridge.runEngine(args, { cwd: cfg.project, entry: cfg.engine }))
  const sessionsFile = path.join(stateDir, 'sessions.json')
  const sessions = new Map(Object.entries(readJson(sessionsFile, {})))
  // A record read back is not a running session: this process starts with none.
  for (const [k, s] of sessions) if (s.state === 'working') sessions.set(k, { ...s, state: 'interrupted' })
  const live = new Map()
  const save = () => writeJson(sessionsFile, Object.fromEntries(sessions))

  async function start(target, verb) {
    const p = parseRun(target, verb)
    if (!p.ok) return { status: 400, body: { error: p.why } }
    if (live.has(p.target)) return { status: 409, body: { error: `${p.target} already has a hosted session` } }
    let resolved = null
    if (VERBS[p.verb].target === 'spec') {
      const out = await run(['spec-env', 'resolve', p.target, '--json'])
      try {
        resolved = JSON.parse(out.stdout)
      } catch {
        resolved = null
      }
    }
    const place = placeFor(p.verb, cfg.project, resolved)
    if (!place.ok) return { status: 404, body: { error: place.why } }
    const prev = sessions.get(p.target)
    const record = { target: p.target, verb: p.verb, cwd: place.cwd, sessionId: prev ? prev.sessionId || null : null, state: 'working', startedAt: now().toISOString() }
    sessions.set(p.target, record)
    save()
    const promise = runSessionImpl({
      claude: cfg.claude || 'claude',
      cwd: place.cwd,
      prompt: promptFor(p.verb, p.target),
      stateDir,
      spec: p.target,
      transcript: path.join(cfg.project, '.spec-env', 'host', `${p.target}.jsonl`),
      approveConfig: { spec: p.target, verb: p.verb, worktree: place.worktree, project: cfg.project, engine: cfg.engine, permissions: cfg.permissions || {}, log: path.join(cfg.project, '.spec-env', 'host', `${p.target}.jsonl`) },
      onEvent: (m) => {
        if (m.type === 'system' && m.subtype === 'init' && m.session_id && sessions.get(p.target).sessionId !== m.session_id) {
          sessions.set(p.target, { ...sessions.get(p.target), sessionId: m.session_id })
          save()
        }
        if (m.type === 'result') {
          sessions.set(p.target, { ...sessions.get(p.target), lastResult: m.subtype, costUsd: m.total_cost_usd })
          save()
        }
      },
      // Phase 2 ends the session when its turn ends; phase 3 waits here.
      onResult: async () => null,
    })
    live.set(p.target, promise)
    promise.then((r) => {
      live.delete(p.target)
      sessions.set(p.target, { ...sessions.get(p.target), state: r.error ? 'failed' : 'ended', endedAt: now().toISOString(), ...(r.error ? { error: r.error } : {}) })
      save()
    })
    return { status: 202, body: { target: p.target, verb: p.verb, cwd: place.cwd } }
  }

  const list = () => [...sessions.values()].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))

  function handler(req, res) {
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body) + '\n')
    }
    if (!sameSecret(req.headers['x-skitterspec-host'], cfg.control)) return reply(403, { error: 'forbidden' })
    let body = ''
    req.on('data', (d) => {
      body += d
      if (body.length > MAX_BODY) req.destroy()
    })
    req.on('end', async () => {
      if (req.method === 'GET' && req.url === '/sessions') return reply(200, { project: cfg.project, sessions: list() })
      if (req.method === 'POST' && req.url === '/run') {
        let b
        try {
          b = JSON.parse(body || '{}')
        } catch {
          return reply(400, { error: 'not JSON' })
        }
        const keys = Object.keys(b)
        if (keys.some((k) => k !== 'target' && k !== 'verb')) return reply(400, { error: 'target and verb only — no free text reaches a session' })
        const r = await start(b.target, b.verb)
        return reply(r.status, r.body)
      }
      return reply(404, { error: 'not found' })
    })
  }

  return { handler, start, list, live }
}

module.exports = { createHost, placeFor, sameSecret }

if (require.main === module) {
  const stateDir = path.resolve(process.argv[2])
  const host = createHost(stateDir)
  const cfg = readJson(path.join(stateDir, 'host.json'), {})
  http.createServer(host.handler).listen(cfg.port, '127.0.0.1', () => {
    process.stdout.write(`skitterspec host: listening on 127.0.0.1:${cfg.port}\n`)
  })
}
