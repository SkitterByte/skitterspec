'use strict'

/**
 * The Tailscale CLI, found and run (feat-hub-address).
 *
 * Phase 1 needs this machine's MagicDNS name from it. Phase 4 adds `tailscale
 * serve`: the hub at `https://<machine>.<tailnet>.ts.net/`, proxied to the
 * hub's tailnet door (decision 10). Everything here takes an injected `run`,
 * so a test uses a fake CLI and no test ever touches the machine's real
 * Tailscale.
 *
 * A SERVE CONFIG IS SHARED. The person may already serve other things on the
 * same HTTPS port (a dev server at `/`, a file at `/apk`). So `on` takes a
 * port's `/` only when nothing else holds it, and `off` removes only the
 * hub's own handler, and only when it points at the hub (decision 11).
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

// The App Store and standalone macOS installs put the CLI inside the app and
// not on PATH, which is the case on the Mac this was written on.
const MAC_APP_CLI = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

/**
 * Run a program with a timeout: `{ ok, stdout, stderr }`, never a throw. A
 * missing program, a non-zero exit and a timeout are all `ok: false`.
 */
function runFile(file, args, { timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || ''), error: error ? error.message : null })
    })
  })
}

/**
 * Where the CLI is: on PATH, else inside the macOS app, else null.
 *
 * WHAT WOULD FOOL THIS: a `tailscale` on PATH that is some other program of
 * the same name. Everything that uses the CLI parses its JSON and treats
 * anything unparseable as cannot-tell, so a wrong binary costs a name, never
 * a wrong one.
 */
function findCli({ env = process.env, platform = process.platform, exists = fs.existsSync } = {}) {
  const names = platform === 'win32' ? ['tailscale.exe'] : ['tailscale']
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const n of names) {
      const p = path.join(dir, n)
      if (exists(p)) return p
    }
  }
  if (platform === 'darwin' && exists(MAC_APP_CLI)) return MAC_APP_CLI
  return null
}

/**
 * This machine's MagicDNS name and tailnet addresses from `tailscale status
 * --json`, or null when the CLI is absent, fails, or says something
 * unreadable.
 */
async function selfFromCli({ cli = findCli(), run = runFile } = {}) {
  if (!cli) return null
  const res = await run(cli, ['status', '--json'])
  if (!res.ok) return null
  let parsed
  try {
    parsed = JSON.parse(res.stdout)
  } catch {
    return null
  }
  const self = parsed && parsed.Self
  if (!self || typeof self.DNSName !== 'string' || !self.DNSName) return null
  const name = self.DNSName.replace(/\.$/, '')
  const ips = Array.isArray(self.TailscaleIPs) ? self.TailscaleIPs.map(String) : []
  return { name, ips }
}

// Where a person turns HTTPS certificates on for their tailnet.
const CERTS_ADMIN_URL = 'https://login.tailscale.com/admin/dns'
// `serve --bg` can wait for the person to approve Serve in a browser; give it
// time to say so before it is cut off.
const SERVE_TIMEOUT_MS = 30_000

/**
 * Every web handler in a `tailscale serve status --json` answer, flat:
 * `[{ host, port, path, proxy, https }]`. Null when the text is not a serve
 * config. `{}` (nothing served) is an empty list, not null.
 */
function serveHandlers(text) {
  let parsed
  try {
    parsed = JSON.parse(String(text || '').trim() || '{}')
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const tcp = parsed.TCP && typeof parsed.TCP === 'object' ? parsed.TCP : {}
  const web = parsed.Web && typeof parsed.Web === 'object' ? parsed.Web : {}
  const out = []
  for (const [hostPort, site] of Object.entries(web)) {
    const m = /^(.+):(\d+)$/.exec(hostPort)
    if (!m || !site || typeof site.Handlers !== 'object' || !site.Handlers) continue
    const port = Number(m[2])
    const https = Boolean(tcp[String(port)] && tcp[String(port)].HTTPS)
    for (const [p, h] of Object.entries(site.Handlers)) {
      out.push({ host: m[1], port, path: p, proxy: h && typeof h.Proxy === 'string' ? h.Proxy : null, https })
    }
  }
  return out
}

/** Whether a serve proxy target is the hub's tailnet door. */
function isDoor(proxy, tailnetPort) {
  const m = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]):(\d+)\/?$/.exec(String(proxy || ''))
  return Boolean(m && Number(m[2]) === tailnetPort)
}

const linkFor = (host, port) => `https://${host}${port === 443 ? '' : `:${port}`}/`

/**
 * Whether the tailnet HTTPS address leads to the hub:
 * `{ state: 'on', url, port }` when some HTTPS port's `/` proxies to the
 * tailnet door; `{ state: 'off', handlers }` when Tailscale answered and none
 * does; `{ state: 'cannot-tell', why }` when there is no CLI or its answer
 * could not be read. Only `on` ever adds a link.
 *
 * WHAT WOULD FOOL THIS: it reads Tailscale's config, not the door. A hub
 * whose door failed to bind still reads as on (hub.log says so).
 */
async function serveStatus(tailnetPort, { cli = findCli(), run = runFile } = {}) {
  if (!cli) return { state: 'cannot-tell', why: 'Tailscale is not installed' }
  const res = await run(cli, ['serve', 'status', '--json'])
  if (!res.ok) return { state: 'cannot-tell', why: (res.stderr || res.error || 'tailscale serve status failed').trim() }
  const handlers = serveHandlers(res.stdout)
  if (!handlers) return { state: 'cannot-tell', why: 'tailscale serve status --json said something unreadable' }
  const hub = handlers.find((h) => h.path === '/' && h.https && isDoor(h.proxy, tailnetPort))
  if (hub) return { state: 'on', url: linkFor(hub.host, hub.port), port: hub.port, handlers }
  return { state: 'off', handlers }
}

/** Tailscale's own words, with the admin link when they are about certificates. */
function relayRefusal(res) {
  const words = `${res.stdout || ''}\n${res.stderr || ''}`.trim() || res.error || 'tailscale serve failed'
  const certs = /https|cert/i.test(words)
  return { ok: false, changed: false, why: words, ...(certs ? { hint: `turn on HTTPS Certificates for your tailnet: ${CERTS_ADMIN_URL}` } : {}) }
}

/**
 * Serve the hub at `https://<machine>.<tailnet>.ts.net[:port]/`. Changes
 * nothing when it cannot tell, when it is already on, or when another
 * handler holds `/` on that port.
 */
async function serveOn(tailnetPort, { httpsPort = 443, cli = findCli(), run = runFile } = {}) {
  if (!cli) return { ok: false, changed: false, why: 'Tailscale is not installed', install: true }
  const now = await serveStatus(tailnetPort, { cli, run })
  if (now.state === 'cannot-tell') return { ok: false, changed: false, why: now.why }
  if (now.state === 'on') return { ok: true, changed: false, url: now.url, already: true }
  const holder = now.handlers.find((h) => h.port === httpsPort && h.path === '/')
  if (holder) {
    return {
      ok: false,
      changed: false,
      held: { port: httpsPort, proxy: holder.proxy },
      why: `https port ${httpsPort} already serves / (${holder.proxy || 'something that is not a proxy'})`,
    }
  }
  const res = await run(cli, ['serve', '--bg', `--https=${httpsPort}`, `http://127.0.0.1:${tailnetPort}`], { timeoutMs: SERVE_TIMEOUT_MS })
  if (!res.ok) return relayRefusal(res)
  const after = await serveStatus(tailnetPort, { cli, run })
  return after.state === 'on' ? { ok: true, changed: true, url: after.url } : { ok: false, changed: true, why: `tailscale serve ran, but the hub is not on it yet (${after.why || after.state})` }
}

/**
 * Stop serving the hub. Removes only the hub's own `/` handler, and only
 * where it points at the tailnet door; every other handler stays.
 */
async function serveOff(tailnetPort, { cli = findCli(), run = runFile } = {}) {
  if (!cli) return { ok: true, changed: false, why: 'Tailscale is not installed' }
  const now = await serveStatus(tailnetPort, { cli, run })
  if (now.state === 'cannot-tell') return { ok: false, changed: false, why: now.why }
  if (now.state === 'off') return { ok: true, changed: false }
  const others = now.handlers.filter((h) => h.port === now.port && !(h.path === '/' && isDoor(h.proxy, tailnetPort)))
  // Alone on its port, the whole port goes; beside others, only its path.
  const args = others.length ? ['serve', `--https=${now.port}`, '--set-path=/', 'off'] : ['serve', `--https=${now.port}`, 'off']
  const res = await run(cli, args, { timeoutMs: SERVE_TIMEOUT_MS })
  if (!res.ok) return relayRefusal(res)
  const after = await serveStatus(tailnetPort, { cli, run })
  const kept = after.handlers ? others.every((o) => after.handlers.some((h) => h.port === o.port && h.path === o.path && h.proxy === o.proxy)) : null
  return { ok: after.state === 'off', changed: true, kept, url: now.url }
}

module.exports = { MAC_APP_CLI, CERTS_ADMIN_URL, runFile, findCli, selfFromCli, serveHandlers, isDoor, serveStatus, serveOn, serveOff }
