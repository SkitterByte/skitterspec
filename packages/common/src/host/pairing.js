'use strict'

/**
 * Paired devices: what lets a phone START things from the hub
 * (feat-hub-hosted-agents decision 6). The hub's link only reads; a drive
 * route also needs a device token, which only a person at the machine can
 * mint (`skitterspec host pair`). Machine-level, kept in the hub's state
 * directory beside its settings.
 *
 * Pairing is a two-step handshake so the long-lived token never appears in a
 * terminal, a link or a log: `host pair` mints a short-lived ONE-TIME code
 * and prints a link carrying it; opening that link on the phone trades the
 * code for a device token, set as an HttpOnly cookie and never shown. Only
 * hashes of either are stored, so the file alone drives nothing.
 *
 * WHAT WOULD FOOL THIS: a pairs file that will not parse reads as no devices
 * at all, which refuses every drive (fails closed), never as "anyone may".
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const CODE_TTL_MS = 10 * 60_000
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/

const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const file = (stateDir) => path.join(stateDir, 'pairs.json')

function read(stateDir) {
  try {
    const d = JSON.parse(fs.readFileSync(file(stateDir), 'utf8'))
    return { pending: Array.isArray(d.pending) ? d.pending : [], devices: Array.isArray(d.devices) ? d.devices : [] }
  } catch {
    return { pending: [], devices: [] }
  }
}

function write(stateDir, d) {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  const tmp = `${file(stateDir)}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file(stateDir))
}

/** `{ ok, code }` or `{ ok: false, why }`. The code is shown once and kept only hashed. */
function mintPairing(stateDir, name, now = Date.now()) {
  if (!NAME.test(String(name || ''))) return { ok: false, why: 'name the device: letters, digits, spaces, . _ - (up to 40)' }
  const d = read(stateDir)
  if (d.devices.some((x) => x.name === name)) return { ok: false, why: `${name} is already paired — skitterspec host revoke "${name}" first` }
  const code = crypto.randomBytes(16).toString('hex')
  d.pending = d.pending.filter((p) => p.expires > now && p.name !== name)
  d.pending.push({ name, codeHash: hash(code), expires: now + CODE_TTL_MS })
  write(stateDir, d)
  return { ok: true, code }
}

/** Trades a one-time code for a device token. `{ ok, token, name }` or `{ ok: false, why }`. */
function redeem(stateDir, code, now = Date.now()) {
  const d = read(stateDir)
  const h = hash(code || '')
  const i = d.pending.findIndex((p) => p.codeHash === h)
  if (i === -1 || d.pending[i].expires <= now) {
    if (i !== -1) {
      d.pending.splice(i, 1)
      write(stateDir, d)
    }
    return { ok: false, why: 'that pairing link is used or expired — run skitterspec host pair at the machine for a new one' }
  }
  const { name } = d.pending[i]
  d.pending.splice(i, 1)
  const token = crypto.randomBytes(32).toString('hex')
  d.devices.push({ name, tokenHash: hash(token), pairedAt: new Date(now).toISOString() })
  write(stateDir, d)
  return { ok: true, token, name }
}

/** The paired device a token belongs to, or null. */
function verify(stateDir, token) {
  if (!token || typeof token !== 'string') return null
  const h = Buffer.from(hash(token))
  for (const dev of read(stateDir).devices) {
    const x = Buffer.from(String(dev.tokenHash || ''))
    if (x.length === h.length && crypto.timingSafeEqual(x, h)) return { name: dev.name, pairedAt: dev.pairedAt }
  }
  return null
}

function revoke(stateDir, name) {
  const d = read(stateDir)
  const before = d.devices.length
  d.devices = d.devices.filter((x) => x.name !== name)
  d.pending = d.pending.filter((p) => p.name !== name)
  write(stateDir, d)
  return before !== d.devices.length
}

const list = (stateDir) => read(stateDir).devices.map((x) => ({ name: x.name, pairedAt: x.pairedAt }))

/** The device cookie's value from a Cookie header, or null. Pure. */
function tokenFromCookie(header) {
  for (const part of String(header || '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === COOKIE) return v.join('=') || null
  }
  return null
}

const COOKIE = 'ss_drive'

// WRITES FROM OFF THE MACHINE (feat-hub-followups phase 3). An answer, a
// verdict or a step result sent from another device needs that device to be
// paired; one sent from this machine does not, since this machine is already
// trusted with everything the page could do. WHAT WOULD FOOL THIS: a reverse
// proxy on this machine (`tailscale serve`, nginx) makes every request look
// like loopback. The servers bind the tailnet and LAN addresses themselves,
// and the hub's one proxied entrance, `tailscale serve`, reaches it through a
// listener of its own that reports itself as off the machine (the hub's
// tailnet door, feat-hub-address decision 10), never as loopback.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const isLoopback = (address) => LOOPBACK.has(String(address || ''))
const NOT_PAIRED = 'This browser is not paired, so it cannot send answers or verdicts. Open the review link the session sent you in this browser, or open the spec from the hub: either pairs it for that review. Or, at the machine, run `skitterspec host pair` and open the link it prints here. Then send again.'

/**
 * Whether a write may go ahead: `{ ok: true, via }` from loopback or a paired
 * device, else `{ ok: false, why }`. A pairings store that cannot be read
 * pairs nobody, so off the machine it refuses (a refused write is retried;
 * a stranger's is not undone).
 */
function writeAllowed({ address, cookie }, stateDir) {
  if (isLoopback(address)) return { ok: true, via: 'loopback' }
  let device = null
  try {
    device = stateDir ? verify(stateDir, tokenFromCookie(cookie)) : null
  } catch {
    device = null
  }
  return device ? { ok: true, via: 'paired', device: device.name } : { ok: false, why: NOT_PAIRED }
}

/**
 * The device cookie, scoped to the whole host so a review page on another
 * port sends it too. LAX, NOT STRICT (phase 5's phone check): a hub link
 * opened from another app is a cross-site navigation, and a Strict cookie is
 * not sent on it, so a paired phone saw an unpaired page until it tapped
 * within the hub. Lax sends it on that top-level GET and still never on a
 * cross-site POST, which is the only kind of request that writes.
 */
const deviceCookie = (value) => COOKIE + '=' + value + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax'

module.exports = { mintPairing, redeem, verify, revoke, list, tokenFromCookie, COOKIE, CODE_TTL_MS, isLoopback, writeAllowed, deviceCookie, NOT_PAIRED }
