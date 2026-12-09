'use strict'

/**
 * The Tailscale CLI, found and run (feat-hub-address).
 *
 * Phase 1 needs one thing from it: this machine's MagicDNS name. Everything
 * here takes an injected `run`, so a test uses a fake CLI and no test ever
 * touches the machine's real Tailscale.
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

module.exports = { MAC_APP_CLI, runFile, findCli, selfFromCli }
