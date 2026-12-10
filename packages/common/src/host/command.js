'use strict'

/**
 * `skitterspec host <start|stop|status|run>` (feat-hub-hosted-agents phase 2).
 *
 *   host start                 start this project's host (one per project)
 *   host stop [<spec>]         stop the host (its sessions end with it), or
 *                              one session
 *   host status [--json]       the host and its sessions
 *   host run <target> <verb>   start a session: a spec and start|next|resume|
 *                              complete|pr, or idea:<id> and spec
 *
 * The pidfile is the single source of truth for whether it runs, as for the
 * hub. Everything from outside is injected so a test drives the real command
 * against a temp directory.
 */

const fs = require('node:fs')
const os = require('node:os')
const net = require('node:net')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')

const { startProcess, stopProcess, readPid, isAlive } = require('../env/supervise.js')
const { waitListening } = require('../env/ports.js')

const SERVER_SCRIPT = path.join(__dirname, 'server.js')
const USAGE = 'Usage: skitterspec host <start|stop [spec]|status|run <target> <verb>|pair [name]|revoke <name>|pairs> [--state-dir <path>] [--json]\n'

/** One directory per project, named so a person can tell which is which. */
function hostStateDir(project, { override = null, env = process.env, home = os.homedir() } = {}) {
  if (override) return path.resolve(override)
  if (env.SKITTERSPEC_HOST_DIR) return path.resolve(env.SKITTERSPEC_HOST_DIR)
  const id = crypto.createHash('sha256').update(path.resolve(project)).digest('hex').slice(0, 10)
  const name = path.basename(path.resolve(project)).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || 'project'
  return path.join(home, '.skitterspec', 'host', `${name}-${id}`)
}

function procFor(stateDir) {
  return {
    name: 'host',
    argv: [process.execPath, SERVER_SCRIPT, stateDir],
    command: `node ${SERVER_SCRIPT} ${stateDir}`,
    env: {},
    logFile: 'host.log',
    pidFile: 'host.pid',
  }
}

function runningPid(stateDir) {
  const pid = readPid(path.resolve(stateDir, procFor(stateDir).pidFile))
  return pid && isAlive(pid) ? pid : null
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

function readHost(stateDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDir, 'host.json'), 'utf8'))
  } catch {
    return null
  }
}

function call(cfg, method, route, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : ''
    const req = http.request(
      { host: '127.0.0.1', port: cfg.port, method, path: route, headers: { 'x-skitterspec-host': cfg.control, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } },
      (res) => {
        let text = ''
        res.on('data', (d) => (text += d))
        res.on('end', () => {
          let json = null
          try {
            json = JSON.parse(text)
          } catch {}
          resolve({ status: res.statusCode, json })
        })
      },
    )
    req.on('error', (e) => resolve({ status: null, json: { error: e.message } }))
    req.end(data)
  })
}

async function hostCommand(args, { out = process.stdout, project, config = {}, engine = process.argv[1], env = process.env, addresses = [], isTailnet = () => false, hubDir = null } = {}) {
  const say = (s) => out.write(s)
  const flags = { json: false, stateDir: null }
  const rest = []
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--json') flags.json = true
    else if (args[i] === '--state-dir') flags.stateDir = args[(i += 1)]
    else rest.push(args[i])
  }
  const sub = rest[0]
  if (sub === 'pair' || sub === 'revoke' || sub === 'pairs') return pairCommand(sub, rest.slice(1), { say, flags, env, addresses, isTailnet, hubDir })
  if (!['start', 'stop', 'status', 'run'].includes(sub)) {
    say(USAGE)
    return sub ? 1 : 0
  }
  const stateDir = hostStateDir(project, { override: flags.stateDir, env })
  const proc = procFor(stateDir)

  if (sub === 'stop' && rest[1]) {
    // One session, not the host: `host stop <spec>`.
    const cfg = readHost(stateDir)
    if (!runningPid(stateDir) || !cfg) {
      say('skitterspec host: not running\n')
      return 1
    }
    const r = await call(cfg, 'POST', '/stop', { target: rest[1] })
    say(r.status === 200 ? `skitterspec host: stopped ${rest[1]}\n` : `skitterspec host: refused — ${(r.json && r.json.error) || `status ${r.status}`}\n`)
    return r.status === 200 ? 0 : 1
  }

  if (sub === 'stop') {
    const res = await stopProcess(proc, { rootDir: stateDir })
    say(`skitterspec host: ${res.stopped ? `stopped (pid ${res.pid}); its sessions ended with it` : 'not running'}\n`)
    return 0
  }

  if (sub === 'start') {
    const pid = runningPid(stateDir)
    if (pid) {
      say(`skitterspec host: already running for ${project} (pid ${pid})\n`)
      return 0
    }
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 })
    const prev = readHost(stateDir) || {}
    const hostCfg = {
      project: path.resolve(project),
      engine,
      port: await freePort(),
      control: crypto.randomBytes(16).toString('hex'),
      claude: (config.host && config.host.claude) || null,
      permissions: (config.host && config.host.permissions) || {},
      maxSessions: (config.host && config.host.maxSessions) || 3,
      ...(prev.pairs ? { pairs: prev.pairs } : {}),
    }
    fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify(hostCfg, null, 2), { mode: 0o600 })
    const res = startProcess(proc, { cwd: stateDir, rootDir: stateDir })
    if (res.error) {
      say(`skitterspec host: could not start (${res.error})\n`)
      return 1
    }
    const up = await waitListening([hostCfg.port], { host: '127.0.0.1' })
    if (!up || !isAlive(res.pid)) {
      await stopProcess(proc, { rootDir: stateDir })
      say(`skitterspec host: did not come up — see ${path.join(stateDir, proc.logFile)}\n`)
      return 1
    }
    say(`skitterspec host: started for ${project} (pid ${res.pid})\n`)
    return 0
  }

  const pid = runningPid(stateDir)
  const cfg = readHost(stateDir)
  if (!pid || !cfg) {
    if (flags.json) say(JSON.stringify({ running: false, sessions: [] }, null, 2) + '\n')
    else say('skitterspec host: not running — skitterspec host start\n')
    return sub === 'status' ? 0 : 1
  }

  if (sub === 'status') {
    const r = await call(cfg, 'GET', '/sessions')
    const sessions = (r.json && r.json.sessions) || []
    if (flags.json) {
      say(JSON.stringify({ running: true, pid, project: cfg.project, sessions }, null, 2) + '\n')
      return 0
    }
    say(`skitterspec host: running for ${cfg.project} (pid ${pid})\n`)
    if (!sessions.length) say('  no sessions yet\n')
    for (const s of sessions) say(`  ${s.target}  ${s.verb}  ${s.state}${s.wait ? ` (${s.wait.kind} since ${s.wait.since})` : ''}${s.sessionId ? `  ${s.sessionId.slice(0, 8)}` : ''}\n`)
    return 0
  }

  // run
  const [, target, verb] = rest
  if (!target || !verb || rest.length > 3) {
    say('skitterspec host run <target> <verb> — a spec or idea:<id>, and one verb; nothing else\n')
    return 1
  }
  const r = await call(cfg, 'POST', '/run', { target, verb })
  if (r.status !== 202) {
    say(`skitterspec host: refused — ${(r.json && r.json.error) || `status ${r.status}`}\n`)
    return 1
  }
  say(`skitterspec host: ${verb} ${target} started in ${r.json.cwd}\n`)
  return 0
}

/**
 * Pairing a device to drive from the hub (phase 4): machine-level, kept in
 * the hub's state directory. `pair` prints the hub's links with a one-time
 * code that expires in ten minutes; opening one on the phone pairs it.
 */
function pairCommand(sub, rest, { say, flags, env, addresses, isTailnet, hubDir }) {
  const pairing = require('./pairing.js')
  const { hubStateDir, readHubSettings, hubTiers } = require('../hub/server.js')
  const dir = hubDir || hubStateDir({ env })
  if (sub === 'pairs') {
    const devices = pairing.list(dir)
    if (flags.json) say(JSON.stringify({ devices }, null, 2) + '\n')
    else if (!devices.length) say('skitterspec host: no device is paired — skitterspec host pair [name]\n')
    else for (const d of devices) say(`  ${d.name}  paired ${d.pairedAt}\n`)
    return 0
  }
  if (sub === 'revoke') {
    if (!rest[0]) {
      say('skitterspec host revoke <name> — skitterspec host pairs lists them\n')
      return 1
    }
    say(pairing.revoke(dir, rest[0]) ? `skitterspec host: ${rest[0]} can no longer drive the hub\n` : `skitterspec host: no device named ${rest[0]}\n`)
    return 0
  }
  const read = readHubSettings(dir)
  if (!read.settings) {
    say('skitterspec host: start the hub first (skitterspec hub start) — pairing links point at it\n')
    return 1
  }
  const name = rest.join(' ') || 'phone'
  const minted = pairing.mintPairing(dir, name)
  if (!minted.ok) {
    say(`skitterspec host: ${minted.why}\n`)
    return 1
  }
  say(`skitterspec host: open one of these on ${name} within 10 minutes to pair it. Each works once.\n`)
  for (const tier of hubTiers({ settings: read.settings, addresses, isTailnet })) {
    if (tier.url) say(`  ${(tier.tier + ':').padEnd(9)}${tier.url}_pair?code=${minted.code}\n`)
  }
  return 0
}

module.exports = { hostCommand, hostStateDir, USAGE }
