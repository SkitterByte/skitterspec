'use strict'

/**
 * `skitterspec hub <start|stop|status|url|rotate>` (feat-hub-page, phase 2),
 * and `hub tailnet <on|off|status>` (feat-hub-address, phase 4).
 *
 * The pidfile in the state directory is the single source of truth for
 * whether the hub is running, as it is for the review server: `status` cannot
 * claim a server that died, and `stop` cannot kill something it did not start.
 *
 * Everything the outside world supplies is injected — the stream, the
 * machine's addresses, the state directory — so a test drives the real
 * command against a temp directory and a free port.
 */

const path = require('node:path')

const { startProcess, stopProcess, readPid, isAlive } = require('../env/supervise.js')
const { portsInUseOn, waitListening } = require('../env/ports.js')
const { hubStateDir, readHubSettings, ensureHubSettings, rotateHubToken, hubTiers, formatTiers, phoneLink } = require('./server.js')

const SERVER_SCRIPT = path.join(__dirname, 'server.js')
const USAGE =
  'Usage: skitterspec hub <start|stop|status|url|rotate> [--port <n>] [--host <address>] [--state-dir <path>] [--json] [--qr]\n' +
  '       skitterspec hub tailnet <on|off|status> [--https-port <n>]   (a person runs this; it changes Tailscale)\n' +
  '       skitterspec hub relay <status|pair> [--json]\n' +
  '       skitterspec hub password [--clear]   (a person runs this, in their own terminal)\n'

function procFor(stateDir, env = {}) {
  return {
    name: 'hub',
    // node itself, no shell: a Windows session may have no `sh` on PATH.
    argv: [process.execPath, SERVER_SCRIPT, stateDir],
    command: `node ${SERVER_SCRIPT} ${stateDir}`,
    env,
    logFile: 'hub.log',
    pidFile: 'hub.pid',
  }
}

function parseArgs(args) {
  const flags = { port: null, host: null, stateDir: null, json: false, qr: false, httpsPort: null, clear: false }
  const rest = []
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]
    if (a === '--json') flags.json = true
    else if (a === '--qr') flags.qr = true
    else if (a === '--clear') flags.clear = true
    else if (a === '--port') flags.port = args[(i += 1)]
    else if (a === '--host') flags.host = args[(i += 1)]
    else if (a === '--https-port') flags.httpsPort = args[(i += 1)]
    else if (a === '--state-dir') flags.stateDir = args[(i += 1)]
    else rest.push(a)
  }
  return { sub: rest[0] || null, extra: rest.slice(1), flags }
}

/**
 * `hub password [--clear]` (feat-hub-easy-access): the password a LAN device
 * logs in with. Asked twice with no echo, never taken as an argument, and
 * never printed. Setting or clearing it logs every device out.
 *
 * A PERSON RUNS THIS. With no terminal to ask on (Claude's Bash tool, a
 * pipe), it refuses rather than read a password from somewhere it could be
 * logged. `ask` is the prompt, injected by tests.
 */
async function passwordCommand(flags, { say, ask, stateDir }) {
  const access = require('./access.js')
  if (flags.clear) {
    const r = access.clearPassword(stateDir)
    say(r.cleared ? 'skitterspec hub: password cleared — the LAN is out again, and every login has ended\n' : 'skitterspec hub: no password was set\n')
    return 0
  }
  const prompt = ask || (process.stdin.isTTY ? hiddenPrompt : null)
  if (!prompt) {
    say('skitterspec hub password: run this in your own terminal — it asks for the password with no echo, and will not read one from a pipe\n')
    return 1
  }
  const first = await prompt('New hub password: ')
  const again = await prompt('Again: ')
  if (first !== again) {
    say('skitterspec hub password: the two did not match — nothing changed\n')
    return 1
  }
  const r = access.setPassword(stateDir, first)
  if (!r.ok) {
    say(`skitterspec hub password: ${r.why} — nothing changed\n`)
    return 1
  }
  say('skitterspec hub: password set — a LAN device logs in with it once; every earlier login has ended\n')
  return 0
}

/** Read one line from the terminal without echoing it. */
function hiddenPrompt(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin
    process.stdout.write(question)
    let line = ''
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.removeListener('data', onData)
          process.stdout.write('\n')
          return resolve(line)
        }
        if (c === '\u0003') {
          stdin.setRawMode(false)
          process.stdout.write('\n')
          process.exit(130)
        }
        if (c === '\u007f' || c === '\b') line = line.slice(0, -1)
        else line += c
      }
    }
    stdin.on('data', onData)
  })
}

/** The pid the pidfile names, only while that process is alive. */
function runningPid(stateDir) {
  const pid = readPid(path.resolve(stateDir, procFor(stateDir).pidFile))
  return pid && isAlive(pid) ? pid : null
}

async function startHub(stateDir, settings, procEnv = {}) {
  const proc = procFor(stateDir, procEnv)
  const loopback = settings.host === '127.0.0.1' || settings.host === 'localhost'
  const busy = await portsInUseOn(settings.port, [settings.host, '127.0.0.1'])
  if (busy.length) return { error: `port ${settings.port} is in use — pick another with --port <n>` }
  const res = startProcess(proc, { cwd: stateDir, rootDir: stateDir })
  if (res.error) return { error: `could not start the hub (${res.error})` }
  const up = await waitListening([settings.port], { host: loopback ? settings.host : '127.0.0.1' })
  // A port answering is not proof OUR process is answering it: the process we
  // spawned still being alive is the specific evidence (see `cli.js`, the
  // review server's start).
  if (!up || !isAlive(res.pid)) {
    await stopProcess(proc, { rootDir: stateDir })
    return { error: `the hub did not come up — see ${path.join(stateDir, proc.logFile)}` }
  }
  return { pid: res.pid }
}

/**
 * Run one `hub` verb. Returns the exit code; writes to `out`.
 *
 * `addresses` is this machine's offerable addresses, best first, and
 * `isTailnet` tells a tailnet address from a LAN one — both supplied by the
 * CLI, which already ranks them for the review server. `resolveNames` returns
 * `{ lan, tailnet }`, the proven names (`names.js`). `procEnv` is added to
 * the server process's environment.
 */
async function hubCommand(args, { out = process.stdout, addresses = [], isTailnet = () => false, env = process.env, procEnv = {}, resolveNames = null, resolveServe = null, tailscale = null, ask = null } = {}) {
  const { sub, extra, flags } = parseArgs(args)
  const say = (s) => out.write(s)
  if (sub === 'password') return passwordCommand(flags, { say, ask, stateDir: hubStateDir({ override: flags.stateDir, env }) })
  if (sub === 'relay') return relayCommand(extra[0] || null, flags, { say, env, stateDir: hubStateDir({ override: flags.stateDir, env }) })
  if (sub === 'tailnet') return tailnetCommand(extra[0] || null, flags, { say, env, tailscale, stateDir: hubStateDir({ override: flags.stateDir, env }) })
  if (!sub || !['start', 'stop', 'status', 'url', 'rotate'].includes(sub)) {
    say(USAGE)
    return sub ? 1 : 0
  }
  let port = null
  if (flags.port !== null) {
    port = Number(flags.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      say(`skitterspec hub: --port wants a number from 1 to 65535, got ${JSON.stringify(flags.port)}\n`)
      return 1
    }
  }
  const stateDir = hubStateDir({ override: flags.stateDir, env })
  const proc = procFor(stateDir)
  // Names to type in place of the IPs (feat-hub-address), looked up once per
  // run and only for a verb that prints links. No resolver means no names,
  // which is what every test that does not ask for them gets.
  let names = null
  if (sub !== 'stop' && resolveNames) {
    try {
      names = await resolveNames()
    } catch {
      names = null
    }
  }
  // Whether `tailscale serve` leads the tailnet HTTPS address to the hub
  // (phase 4). No resolver, or one that cannot tell, adds no link.
  let tailnetHttps = null
  if (sub !== 'stop' && resolveServe) {
    const read = readHubSettings(stateDir)
    try {
      tailnetHttps = read.settings ? await resolveServe(read.settings) : null
    } catch {
      tailnetHttps = null
    }
  }
  const tiersOf = (settings) => hubTiers({ settings, addresses, isTailnet, names, tailnetHttps })
  const report = (head, settings, extra = {}) => {
    // Which copy of skitterspec the running hub is (feat-one-command-up).
    const eng = extra.pid ? require('./server.js').hubEngineLine(stateDir, extra.pid) : null
    if (flags.json) {
      say(JSON.stringify({ ...extra, stateDir, engine: eng && eng.text ? eng : null, tiers: settings ? tiersOf(settings) : [] }, null, 2) + '\n')
      return
    }
    say(`skitterspec hub: ${head}\n`)
    if (eng && eng.text) say(`  engine:   ${eng.text}\n`)
    if (settings) say(formatTiers(tiersOf(settings)).join('\n') + '\n')
    // The QR code (feat-hub-address, phase 3): the best link a phone can
    // reach, for a camera to open. No phone link means no code, said so.
    if (settings && flags.qr) {
      const link = phoneLink(tiersOf(settings))
      if (!link) say('\n  no QR code: the hub is on this machine only (start it with --host 0.0.0.0)\n')
      else {
        const { encode, toTerminal } = require('./qr.js')
        say(`\n  scan to open ${link}\n\n${toTerminal(encode(link))}\n`)
      }
    }
  }

  if (sub === 'stop') {
    const res = await stopProcess(proc, { rootDir: stateDir })
    say(`skitterspec hub: ${res.stopped ? `stopped (pid ${res.pid})` : 'not running'}\n`)
    return 0
  }

  if (sub === 'status' || sub === 'url') {
    const read = readHubSettings(stateDir)
    if (read.corrupt) {
      say(`skitterspec hub: ${read.file} cannot be read (${read.why})\n`)
      return 1
    }
    const pid = runningPid(stateDir)
    if (!read.settings) {
      report('not started yet — skitterspec hub start', null, { running: false })
      return 0
    }
    report(pid ? `running (pid ${pid})` : 'not running — skitterspec hub start', read.settings, { running: Boolean(pid), pid })
    return 0
  }

  if (sub === 'rotate') {
    const wasRunning = runningPid(stateDir)
    const rotated = rotateHubToken(stateDir)
    if (!rotated.ok) {
      say(`skitterspec hub: ${rotated.reason}\n`)
      return 1
    }
    if (wasRunning) {
      await stopProcess(proc, { rootDir: stateDir })
      const started = await startHub(stateDir, rotated.settings, procEnv)
      if (started.error) {
        say(`skitterspec hub: token rotated, but ${started.error}\n`)
        return 1
      }
      report(`token rotated; restarted (pid ${started.pid}). Old links no longer open.`, rotated.settings, { running: true, pid: started.pid, rotated: true })
      return 0
    }
    report('token rotated. Old links no longer open.', rotated.settings, { running: false, rotated: true })
    return 0
  }

  // start
  const already = runningPid(stateDir)
  if (already) {
    const read = readHubSettings(stateDir)
    if (!read.settings) {
      say(`skitterspec hub: running (pid ${already}), but ${read.file} cannot be read\n`)
      return 1
    }
    const asked = (port && port !== read.settings.port) || (flags.host && flags.host !== read.settings.host)
    report(
      `already running (pid ${already})${asked ? ' — stop it first to change its port or host' : ''}`,
      read.settings,
      { running: true, pid: already, started: false },
    )
    return 0
  }
  const ensured = ensureHubSettings(stateDir, { port, host: flags.host })
  if (!ensured.ok) {
    say(`skitterspec hub: ${ensured.reason}\n`)
    return 1
  }
  const started = await startHub(stateDir, ensured.settings, procEnv)
  if (started.error) {
    say(`skitterspec hub: ${started.error}\n`)
    return 1
  }
  report(`started (pid ${started.pid})`, ensured.settings, { running: true, pid: started.pid, started: true })
  return 0
}

/**
 * `hub tailnet <on|off|status>`: the hub at the tailnet's HTTPS address
 * (decisions 7, 10 and 11). It changes this machine's Tailscale config, so a
 * person runs it; Claude never does. Without the CLI it says how to get it
 * and changes nothing.
 */
async function tailnetCommand(verb, flags, { say, tailscale, stateDir }) {
  // `tailscale` is `{ cli, run }`, injected by a test as a fake CLI.
  const { findCli, runFile, serveStatus, serveOn, serveOff } = require('./tailnet.js')
  const opts = { cli: tailscale && 'cli' in tailscale ? tailscale.cli : findCli(), run: (tailscale && tailscale.run) || runFile }
  if (!['on', 'off', 'status'].includes(verb)) {
    say(USAGE)
    return verb ? 1 : 0
  }
  let httpsPort = 443
  if (flags.httpsPort !== null) {
    httpsPort = Number(flags.httpsPort)
    if (!Number.isInteger(httpsPort) || httpsPort < 1 || httpsPort > 65535) {
      say(`skitterspec hub tailnet: --https-port wants a number from 1 to 65535, got ${JSON.stringify(flags.httpsPort)}\n`)
      return 1
    }
  }
  if (!opts.cli) {
    say('skitterspec hub tailnet: Tailscale is not installed, so nothing changed. Get it from https://tailscale.com/download\n')
    return 0
  }
  // `status` writes nothing; `on` and `off` need the tailnet port, so they
  // settle the settings the hub will start with.
  let settings
  if (verb === 'status') {
    const read = readHubSettings(stateDir)
    if (read.corrupt) {
      say(`skitterspec hub tailnet: ${read.file} cannot be read (${read.why})\n`)
      return 1
    }
    if (!read.settings) {
      say('skitterspec hub tailnet: the hub has not been started yet — skitterspec hub start\n')
      return 0
    }
    settings = read.settings
  } else {
    const ensured = ensureHubSettings(stateDir, {})
    if (!ensured.ok) {
      say(`skitterspec hub tailnet: ${ensured.reason}\n`)
      return 1
    }
    settings = ensured.settings
  }
  const link = (url) => `${url}${settings.token}/`
  const running = Boolean(runningPid(stateDir))
  const notRunning = running ? '' : '  the hub is not running — skitterspec hub start\n'

  if (verb === 'status') {
    const st = await serveStatus(settings.tailnetPort, opts)
    if (st.state === 'on') say(`skitterspec hub tailnet: on\n  ${link(st.url)}\n${notRunning}`)
    else if (st.state === 'off') say('skitterspec hub tailnet: off — skitterspec hub tailnet on\n')
    else say(`skitterspec hub tailnet: cannot tell (${st.why})\n`)
    return 0
  }

  if (verb === 'on') {
    const r = await serveOn(settings.tailnetPort, { ...opts, httpsPort })
    if (r.ok) {
      say(`skitterspec hub tailnet: ${r.already ? 'already on' : 'on'}\n  ${link(r.url)}\n${notRunning}`)
      return 0
    }
    if (r.held) {
      const next = r.held.port === 443 ? 8443 : r.held.port + 1
      say(`skitterspec hub tailnet: nothing changed — ${r.why}.\n  Serve the hub on another HTTPS port instead: skitterspec hub tailnet on --https-port ${next}\n`)
      return 1
    }
    say(`skitterspec hub tailnet: ${r.changed ? 'not finished' : 'nothing changed'} — Tailscale said:\n${String(r.why).split('\n').map((l) => `  ${l}`).join('\n')}\n${r.hint ? `  ${r.hint}\n` : ''}`)
    return 1
  }

  const r = await serveOff(settings.tailnetPort, opts)
  if (r.ok && !r.changed) {
    say('skitterspec hub tailnet: already off\n')
    return 0
  }
  if (r.ok) {
    say(`skitterspec hub tailnet: off — ${r.url} no longer leads to the hub${r.kept === false ? '\n  WARNING: another handler on that port is gone too; check tailscale serve status' : ''}\n`)
    return 0
  }
  say(`skitterspec hub tailnet: ${r.changed ? 'not finished' : 'nothing changed'} — ${r.why}\n${r.hint ? `  ${r.hint}\n` : ''}`)
  return 1
}

/**
 * `hub relay status` (feat-hosted-hub-relay-reach-the): what this machine is
 * set to send, and what the running hub last managed to. Reads only.
 *
 * THE SECRET'S VALUE IS NEVER PRINTED. The variable is named, and whether it
 * is set is said only for the hub's own last start (its status file): this
 * shell's environment is not the daemon's, so reading it here would answer a
 * different question.
 */
function relayCommand(verb, flags, { say, stateDir, env = process.env, fetchImpl = undefined }) {
  if (verb === 'pair') return relayPair({ say, stateDir, env, fetchImpl })
  if (verb !== 'status') {
    say(USAGE)
    return verb ? 1 : 0
  }
  const { readRelayConfig } = require('./relay-config.js')
  const { readRelayStatus } = require('./relay-client.js')
  const read = readRelayConfig(stateDir)
  const st = readRelayStatus(stateDir)
  const running = Boolean(runningPid(stateDir))
  const s = st.status || {}
  const view = {
    configured: Boolean(read.config && read.config.url),
    url: read.config ? read.config.url : null,
    secretEnv: read.config ? read.config.secretEnv : null,
    file: read.file,
    corrupt: read.corrupt ? read.why : null,
    hubRunning: running,
    state: st.present ? (st.status ? s.state || null : null) : null,
    lastPushAt: s.lastPushAt || null,
    lastError: s.lastError || null,
    projects: Array.isArray(s.projects) ? s.projects : [],
    statusUnreadable: st.present && !st.status ? st.why : null,
  }
  if (flags.json) {
    say(`${JSON.stringify(view, null, 2)}\n`)
    return read.corrupt ? 1 : 0
  }
  if (read.corrupt) {
    say(`skitterspec hub relay: ${read.file} cannot be read (${read.why})\n`)
    return 1
  }
  if (!view.configured) {
    say(`skitterspec hub relay: not configured — skitterspec relay up --local runs one here, or set relay.url with /spec-settings (writes ${read.file})\n`)
    return 0
  }
  const from = s.secretFrom === 'env' ? `$${view.secretEnv}` : s.secretFrom === 'store' ? 'the stored secret (skitterspec relay secret)' : `$${view.secretEnv} or the stored secret`
  const lines = [`skitterspec hub relay: ${view.url}`, `  secret:    from ${from} (its value is never shown)`]
  if (!running) lines.push('  hub:       not running — skitterspec hub start')
  if (view.statusUnreadable) lines.push(`  state:     cannot tell (${view.statusUnreadable})`)
  else if (!view.state) lines.push('  state:     cannot tell — the hub has not reported since it was configured; restart it to pick the relay up')
  else lines.push(`  state:     ${view.state}`)
  lines.push(`  last push: ${view.lastPushAt || 'never'}`)
  if (view.lastError) lines.push(`  error:     ${view.lastError}`)
  lines.push(`  projects:  ${view.projects.length ? view.projects.join(', ') : view.state === 'ok' ? 'none opted in (hub.relay: true in a project\'s env.config.json)' : 'cannot tell'}`)
  say(`${lines.join('\n')}\n`)
  return 0
}

/**
 * `hub relay pair`: mint a one-time code on this machine and hold its hash on
 * the relay, for a phone to type at `<relay>/pair`. The secret is read from
 * THIS shell's environment, by the variable relay.secretEnv names, and only
 * sent; with it unset nothing is minted, and the hub's own page (its
 * `_relay-pair` button, which uses the running hub's) is named instead.
 */
async function relayPair({ say, stateDir, env, fetchImpl, readStored = undefined }) {
  const { readRelayConfig } = require('./relay-config.js')
  const { createRelayClient } = require('./relay-client.js')
  const read = readRelayConfig(stateDir)
  if (read.corrupt) {
    say(`skitterspec hub relay: ${read.file} cannot be read (${read.why})\n`)
    return 1
  }
  if (!read.config || !read.config.url) {
    say(`skitterspec hub relay: not configured — skitterspec relay up --local runs one here, or set relay.url with /spec-settings (writes ${read.file})\n`)
    return 1
  }
  const found = require('../relay-secret.js').resolveSecret(read.config.secretEnv, { env, ...(readStored ? { read: readStored } : {}) })
  const value = found.value
  if (!value) {
    say(`skitterspec hub relay: no relay secret here ($${read.config.secretEnv} unset, none stored${found.why ? `: ${found.why}` : ''}), so no code was minted — store one with skitterspec relay secret set, or press Pair on the hub's page at /<hub token>/_relay-pair\n`)
    return 1
  }
  const client = createRelayClient({ url: read.config.url, secret: value, machine: { id: 'pairing' }, getModel: async () => null, ...(fetchImpl ? { fetchImpl } : {}) })
  const out = await client.pair()
  if (!out.ok) {
    say(`skitterspec hub relay: no code was minted — ${out.why}\n`)
    return 1
  }
  say(`skitterspec hub relay: type this code at ${out.url} within ${out.minutes} minutes (it works once)\n\n    ${out.code}\n`)
  return 0
}

module.exports = { hubCommand, tailnetCommand, relayCommand, relayPair, parseArgs, USAGE }
