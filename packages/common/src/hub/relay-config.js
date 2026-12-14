'use strict'

/**
 * Where the hub's relay settings live, and which projects may be sent
 * (feat-hosted-hub-relay-reach-the phase 2).
 *
 *   ~/.skitterspec/hub/relay.json   { url, secretEnv }   this machine only
 *   <repo>/specs/.core/env.config.json  hub.relay: true   per project, committed
 *
 * Its own file, not a key in the hub's `settings.json`: that file is rewritten
 * whole by `hub rotate` and `ensureHubSettings`, which would drop it.
 *
 * THE SECRET'S VALUE IS NEVER STORED HERE. `secretEnv` is the NAME of the
 * environment variable that holds it (`tokenEnv`-style), which the operator
 * sets in their own terminal. Only the client reads the value, to send it.
 */

const fs = require('node:fs')
const path = require('node:path')

const RELAY_FILE = 'relay.json'
const DEFAULT_SECRET_ENV = 'SKITTERSPEC_RELAY_SECRET'
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Three states, never two: `absent`, readable, `corrupt`. A file that will not
 * parse is corrupt and the client does not start; it is never read as absent
 * and never written over by `set`.
 */
function readRelayConfig(stateDir, { fsImpl = fs } = {}) {
  const file = path.join(stateDir, RELAY_FILE)
  let raw
  try {
    raw = fsImpl.readFileSync(file, 'utf-8')
  } catch (e) {
    if (e && e.code === 'ENOENT') return { present: false, corrupt: false, config: null, file }
    return { present: true, corrupt: true, config: null, file, why: e.message }
  }
  let v
  try {
    v = JSON.parse(raw)
  } catch (e) {
    return { present: true, corrupt: true, config: null, file, why: `not JSON (${e.message})` }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { present: true, corrupt: true, config: null, file, why: 'not an object' }
  const url = typeof v.url === 'string' && v.url ? v.url : null
  const secretEnv = typeof v.secretEnv === 'string' && ENV_NAME.test(v.secretEnv) ? v.secretEnv : DEFAULT_SECRET_ENV
  // `publicUrl`: the phone's address of a relay `relay up --local` runs here.
  const publicUrl = typeof v.publicUrl === 'string' && v.publicUrl ? v.publicUrl : null
  return { present: true, corrupt: false, config: { url, secretEnv, secretEnvSet: typeof v.secretEnv === 'string', publicUrl }, file }
}

/** Is `raw` a relay address the client will send to? https, or http to loopback only. */
function checkUrl(raw) {
  // An address typed without a scheme gets the one it would need: http for
  // this machine, https for anything else.
  let text = String(raw).trim()
  if (text && !/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `${/^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(text) ? 'http' : 'https'}://${text}`
  let u
  try {
    u = new URL(text)
  } catch {
    return { ok: false, reason: 'expects a URL, e.g. https://relay.example.com' }
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol === 'https:' || (u.protocol === 'http:' && loopback)) return { ok: true, value: u.toString().replace(/\/$/, '') }
  return { ok: false, reason: 'expects https (http only to localhost): the hub secret travels with every request' }
}

const checkEnvName = (raw) => {
  const s = String(raw).trim()
  return ENV_NAME.test(s) ? { ok: true, value: s } : { ok: false, reason: 'expects an environment variable NAME, never its value' }
}

/** Set or unset one key (`url`, `secretEnv`). Refuses over a corrupt file. */
function writeRelayKey(stateDir, key, value, { fsImpl = fs } = {}) {
  const read = readRelayConfig(stateDir, { fsImpl })
  if (read.corrupt) return { ok: false, reason: `${read.file} cannot be read (${read.why}) — fix or move it; it was not written over` }
  let cur = {}
  if (read.present) cur = JSON.parse(fsImpl.readFileSync(read.file, 'utf-8'))
  if (value === undefined || value === null) delete cur[key]
  else cur[key] = value
  fsImpl.mkdirSync(stateDir, { recursive: true })
  fsImpl.writeFileSync(read.file, `${JSON.stringify(cur, null, 2)}\n`)
  return { ok: true, file: read.file }
}

/**
 * Has this checkout opted in? Only `hub.relay === true` in its committed
 * `env.config.json` says yes. Anything else — no file, a file that will not
 * parse, the key absent, a truthy string — is no, so a project is never sent
 * on a cannot-tell (`negative-checks.md` rule 4: the harmless branch here is
 * to keep it on the machine).
 */
function optedIn(repo, { fsImpl = fs } = {}) {
  if (typeof repo !== 'string' || !repo) return false
  try {
    const cfg = JSON.parse(fsImpl.readFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), 'utf-8'))
    return Boolean(cfg && cfg.hub && cfg.hub.relay === true)
  } catch {
    return false
  }
}

module.exports = { RELAY_FILE, DEFAULT_SECRET_ENV, readRelayConfig, writeRelayKey, checkUrl, checkEnvName, optedIn }
