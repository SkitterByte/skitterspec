'use strict'

/**
 * The relay's store (feat-hosted-hub-relay-reach-the): JSON files on one data
 * directory, one per machine, under `snapshots/<id>.json`.
 *
 * Each write goes to a temporary file and is renamed over the old one, so a
 * reader never sees half a snapshot and a crash mid-write leaves the last
 * good one in place.
 *
 * AN UNREADABLE FILE IS KEPT, NEVER OVERWRITTEN (`negative-checks.md` rule 4).
 * A file that will not parse is cannot-tell: it may be a newer format, or a
 * disk fault an operator wants to look at. The read reports it and the write
 * refuses to replace it, so the evidence survives until a person moves it.
 * WHAT WOULD FOOL THIS: a file truncated to valid JSON of the wrong shape
 * parses, so it is checked for the shape a snapshot has, not just for JSON.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const ID = /^[A-Za-z0-9_-]{1,64}$/

/** Is `id` a machine id the store will name a file after? */
const validId = (id) => typeof id === 'string' && ID.test(id)

const isSnapshot = (v) => Boolean(v && typeof v === 'object' && v.model && typeof v.model === 'object' && v.machine && typeof v.machine.id === 'string')

function createStore(dataDir, { fsImpl = fs } = {}) {
  const dir = path.join(dataDir, 'snapshots')
  const fileOf = (id) => path.join(dir, `${id}.json`)

  /** One machine's file: `{ ok: true, snapshot }`, `{ ok: false, missing: true }` or `{ ok: false, reason }`. */
  function readOne(id) {
    let raw
    try {
      raw = fsImpl.readFileSync(fileOf(id), 'utf-8')
    } catch (e) {
      if (e && e.code === 'ENOENT') return { ok: false, missing: true }
      return { ok: false, reason: `cannot read ${id}.json (${e && e.code ? e.code : 'error'})` }
    }
    try {
      const v = JSON.parse(raw)
      if (isSnapshot(v)) return { ok: true, snapshot: v }
      return { ok: false, reason: `${id}.json is not a snapshot this relay knows` }
    } catch {
      return { ok: false, reason: `${id}.json does not parse` }
    }
  }

  /**
   * Store one machine's snapshot. Refuses, writing nothing, when the file
   * already there cannot be read: that file is kept for a person to look at.
   */
  function putSnapshot(id, snapshot) {
    if (!validId(id)) return { ok: false, reason: 'bad machine id' }
    const was = readOne(id)
    if (!was.ok && !was.missing) return { ok: false, reason: `${was.reason}; kept, not overwritten` }
    fsImpl.mkdirSync(dir, { recursive: true })
    const tmp = path.join(dir, `.${id}.${crypto.randomBytes(6).toString('hex')}.tmp`)
    fsImpl.writeFileSync(tmp, JSON.stringify(snapshot))
    fsImpl.renameSync(tmp, fileOf(id))
    return { ok: true }
  }

  /** Every machine: `{ snapshots: [...], unreadable: [{ id, reason }] }`. */
  function list() {
    let names = []
    try {
      names = fsImpl.readdirSync(dir)
    } catch (e) {
      // No directory yet is the healthy empty store; anything else is said.
      if (!(e && e.code === 'ENOENT')) return { snapshots: [], unreadable: [{ id: '*', reason: `cannot list the store (${e && e.code ? e.code : 'error'})` }] }
    }
    const snapshots = []
    const unreadable = []
    for (const name of names.sort()) {
      if (name.startsWith('.') || !name.endsWith('.json')) continue
      const id = name.slice(0, -'.json'.length)
      if (!validId(id)) continue
      const got = readOne(id)
      if (got.ok) snapshots.push(got.snapshot)
      else if (!got.missing) unreadable.push({ id, reason: got.reason })
    }
    return { snapshots, unreadable }
  }

  /*
   * THE OTHER RECORDS (phase 3): one JSON file each on the data dir, read and
   * written whole. `devices.json` holds paired devices (hashes only),
   * `codes.json` pairing codes (hashes only, with an expiry) and `writes.json`
   * the queued verdicts and answers with their outcomes. Same rule as a
   * snapshot: a file that will not parse is kept, and every change to it is
   * refused until a person moves it, never written over.
   */
  const recordFile = (name) => path.join(dataDir, `${name}.json`)

  /** `{ ok: true, value }` (the fallback when absent) or `{ ok: false, reason }`. */
  function readRecord(name, fallback) {
    let raw
    try {
      raw = fsImpl.readFileSync(recordFile(name), 'utf-8')
    } catch (e) {
      if (e && e.code === 'ENOENT') return { ok: true, value: fallback }
      return { ok: false, reason: `cannot read ${name}.json (${e && e.code ? e.code : 'error'})` }
    }
    try {
      const v = JSON.parse(raw)
      if (v && typeof v === 'object' && !Array.isArray(v)) return { ok: true, value: v }
    } catch {
      // fall through
    }
    return { ok: false, reason: `${name}.json does not parse; kept, not overwritten` }
  }

  function writeRecord(name, value) {
    fsImpl.mkdirSync(dataDir, { recursive: true })
    const tmp = path.join(dataDir, `.${name}.${crypto.randomBytes(6).toString('hex')}.tmp`)
    fsImpl.writeFileSync(tmp, JSON.stringify(value))
    fsImpl.renameSync(tmp, recordFile(name))
  }

  /**
   * Read, change and write one record in a single step. `change(value)`
   * returns `{ value, result }`; an unreadable file changes nothing and its
   * reason comes back. Node runs this without a yield, so two requests never
   * interleave inside it.
   */
  function update(name, fallback, change) {
    const got = readRecord(name, fallback)
    if (!got.ok) return { ok: false, reason: got.reason }
    const out = change(got.value)
    if (out.value !== undefined) writeRecord(name, out.value)
    return { ok: true, result: out.result }
  }

  /*
   * THE VAPID KEY PAIR (feat-needs-push D7): one P-256 pair in `vapid.json`,
   * minted the first time anything asks and kept on the data volume, so every
   * subscription a browser made against its public key stays valid across
   * restarts. It is not a secret a person sets.
   *
   * A FILE THAT IS THERE BUT WILL NOT READ IS CANNOT-TELL, NEVER A MINT.
   * Minting over it would silently orphan every subscription made against the
   * old public key, and nothing would say so until no push arrived. So only a
   * file that is ABSENT mints; one that does not parse, or parses to the
   * wrong shape, refuses and is kept for a person to look at.
   * WHAT WOULD FOOL THIS: a file of the right shape holding a key that is not
   * on the curve passes here; `push.js` fails on it when it signs, and says so.
   */
  function vapidKeys() {
    const got = readRecord('vapid', null)
    if (!got.ok) return { ok: false, reason: `${got.reason}; refusing to push` }
    if (got.value === null) {
      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
      const { x, y, d } = privateKey.export({ format: 'jwk' })
      const keys = { x, y, d, minted: new Date().toISOString() }
      writeRecord('vapid', keys)
      return { ok: true, keys, minted: true }
    }
    if (!isVapid(got.value)) return { ok: false, reason: 'vapid.json is not a key pair this relay knows; kept, not overwritten; refusing to push' }
    return { ok: true, keys: got.value, minted: false }
  }

  return { putSnapshot, list, readOne, readRecord, update, vapidKeys, dir }
}

/** A P-256 JWK's x, y and d are each 32 bytes: 43 base64url characters. */
const B64_32 = /^[A-Za-z0-9_-]{43}$/
const isVapid = (v) => Boolean(v && B64_32.test(v.x) && B64_32.test(v.y) && B64_32.test(v.d))

module.exports = { createStore, validId }
