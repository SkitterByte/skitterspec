'use strict'

/**
 * Pairing and the write queue (feat-hosted-hub-relay-reach-the phase 3), over
 * the store's records. Hashes only: a pairing code and a device cookie are
 * never kept as they were sent.
 *
 *   codes.json    { codes: [{ hash, expiresAt }] }             5 minutes, single use
 *   devices.json  { devices: [{ hash, pairedAt }] }
 *   writes.json   { writes: [{ writeId, machine, project, spec, kind, payload,
 *                              passId, phase, at, leasedAt, outcome, outcomeAt }] }
 *
 * DELIVERY IS AT LEAST ONCE (D7). A write leaves the queue only once the hub
 * has posted what the project's server said about it. A write handed to a hub
 * is leased for a minute, so a second poll does not take it too, and handed
 * out again once the lease runs out with no outcome: a hub that died
 * mid-delivery is retried, and the verdict's `passId` makes the repeat mint
 * nothing.
 */

const crypto = require('node:crypto')

const CODE_TTL_MS = 5 * 60_000
const LEASE_MS = 60_000
/** How long an outcome stays on its row once the hub has reported it. */
const OUTCOME_TTL_MS = 15 * 60_000
const MAX_PENDING = 200

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const HASH = /^[0-9a-f]{64}$/

/** A pairing code as typed: case and spaces do not matter. */
const normalCode = (code) => String(code || '').replace(/[\s-]/g, '').toUpperCase()

function createQueue(store, { now = () => new Date() } = {}) {
  const t = () => now().getTime()

  /** Hold a code's hash for five minutes. The hub mints the code; the relay never sees it until it is typed. */
  function addCode(hash) {
    if (!HASH.test(String(hash))) return { ok: false, reason: 'not a code hash' }
    const r = store.update('codes', { codes: [] }, (v) => {
      const codes = (Array.isArray(v.codes) ? v.codes : []).filter((c) => c && c.expiresAt > t())
      codes.push({ hash, expiresAt: t() + CODE_TTL_MS })
      return { value: { codes } }
    })
    return r.ok ? { ok: true, expiresInMs: CODE_TTL_MS } : r
  }

  /**
   * Spend a code: on a match, the code is gone and a device token is minted,
   * its hash stored. An expired, unknown or spent code is refused alike, so a
   * guess learns nothing about which.
   */
  function redeem(code) {
    const want = sha(normalCode(code))
    let token = null
    const r = store.update('codes', { codes: [] }, (v) => {
      const live = (Array.isArray(v.codes) ? v.codes : []).filter((c) => c && c.expiresAt > t())
      const hit = live.find((c) => c.hash.length === want.length && crypto.timingSafeEqual(Buffer.from(c.hash), Buffer.from(want)))
      if (!hit) return { value: { codes: live }, result: false }
      return { value: { codes: live.filter((c) => c !== hit) }, result: true }
    })
    if (!r.ok) return { ok: false, reason: r.reason }
    if (!r.result) return { ok: false, reason: 'that code is not valid: it may have expired or been used. Mint a new one at the machine.' }
    token = crypto.randomBytes(32).toString('hex')
    const d = store.update('devices', { devices: [] }, (v) => {
      const devices = Array.isArray(v.devices) ? v.devices : []
      devices.push({ hash: sha(token), pairedAt: now().toISOString() })
      return { value: { devices } }
    })
    if (!d.ok) return { ok: false, reason: d.reason }
    return { ok: true, token }
  }

  /**
   * Is this cookie value a paired device? An unreadable devices file is
   * cannot-tell, and the harmless side of that is no: the reader is asked to
   * pair, and nothing is shown or queued.
   */
  function isDevice(token) {
    if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return false
    const got = store.readRecord('devices', { devices: [] })
    if (!got.ok) return false
    const want = sha(token)
    return (Array.isArray(got.value.devices) ? got.value.devices : []).some((d) => d && d.hash === want)
  }

  /** The stored hash of a paired device's cookie, or null when it is not one. */
  const deviceOf = (token) => (isDevice(token) ? sha(token) : null)

  /** Forget a paired device. Its cookie stops working at once. */
  function unpair(token) {
    if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return { ok: true, removed: false }
    const want = sha(token)
    const r = store.update('devices', { devices: [] }, (v) => {
      const devices = Array.isArray(v.devices) ? v.devices : []
      const keep = devices.filter((d) => !(d && d.hash === want))
      return { value: keep.length === devices.length ? undefined : { devices: keep }, result: keep.length !== devices.length }
    })
    return r.ok ? { ok: true, removed: r.result, device: want } : r
  }

  const prune = (writes) => writes.filter((w) => w && (!w.outcome || t() - Date.parse(w.outcomeAt) < OUTCOME_TTL_MS))

  /**
   * Queue a verdict or answer. A verdict whose `passId` is already queued is
   * the same press again (a double tap): it adds nothing.
   */
  function enqueue({ machine, project, spec, kind, payload, passId = null, phase = null }) {
    const r = store.update('writes', { writes: [] }, (v) => {
      const writes = prune(Array.isArray(v.writes) ? v.writes : [])
      if (passId) {
        const held = writes.find((w) => w.passId === passId && w.machine === machine)
        if (held) return { value: { writes }, result: held }
      }
      if (writes.filter((w) => !w.outcome).length >= MAX_PENDING) return { value: { writes }, result: null }
      const w = { writeId: crypto.randomBytes(12).toString('hex'), machine, project, spec, kind, payload, passId, phase, at: now().toISOString(), leasedAt: null, outcome: null, outcomeAt: null }
      writes.push(w)
      return { value: { writes }, result: w }
    })
    if (!r.ok) return { ok: false, reason: r.reason }
    if (!r.result) return { ok: false, reason: `the relay already holds ${MAX_PENDING} undelivered writes` }
    return { ok: true, write: r.result }
  }

  /** The writes a machine's hub should deliver now, leased to it. */
  function take(machine) {
    const r = store.update('writes', { writes: [] }, (v) => {
      const writes = prune(Array.isArray(v.writes) ? v.writes : [])
      const due = writes.filter((w) => w.machine === machine && !w.outcome && (!w.leasedAt || t() - Date.parse(w.leasedAt) > LEASE_MS))
      if (!due.length) return { value: undefined, result: [] }
      for (const w of due) w.leasedAt = now().toISOString()
      return { value: { writes }, result: due.map((w) => ({ writeId: w.writeId, project: w.project, spec: w.spec, kind: w.kind, payload: w.payload, passId: w.passId, phase: w.phase })) }
    })
    return r.ok ? { ok: true, writes: r.result } : r
  }

  /** Record what the project's server said. Idempotent: a second report is ignored. */
  function settle(writeId, machine, outcome) {
    const r = store.update('writes', { writes: [] }, (v) => {
      const writes = prune(Array.isArray(v.writes) ? v.writes : [])
      const w = writes.find((x) => x.writeId === writeId && x.machine === machine)
      if (!w) return { value: undefined, result: 'unknown' }
      if (w.outcome) return { value: undefined, result: 'already' }
      w.outcome = outcome
      w.outcomeAt = now().toISOString()
      return { value: { writes }, result: 'recorded' }
    })
    return r.ok ? { ok: true, result: r.result } : r
  }

  /** Every write still shown: undelivered, or settled within the last 15 minutes. */
  function shown() {
    const got = store.readRecord('writes', { writes: [] })
    if (!got.ok) return { ok: false, reason: got.reason, writes: [] }
    return { ok: true, writes: prune(Array.isArray(got.value.writes) ? got.value.writes : []) }
  }

  return { addCode, redeem, isDevice, deviceOf, unpair, enqueue, take, settle, shown }
}

/** An outcome as the relay keeps it: only the fields a row shows, each bounded. */
function outcomeOf(o) {
  if (!o || typeof o !== 'object') return null
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null)
  return {
    ok: o.ok === true,
    code: str(o.code, 32),
    state: str(o.state, 32),
    kind: str(o.kind, 32),
    why: str(o.why, 2000),
    stale: o.stale === true,
    status: Number.isInteger(o.status) ? o.status : null,
  }
}

module.exports = { createQueue, outcomeOf, normalCode, sha, CODE_TTL_MS, LEASE_MS, OUTCOME_TTL_MS }
