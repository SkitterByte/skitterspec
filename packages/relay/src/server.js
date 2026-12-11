'use strict'

/**
 * The relay server (feat-hosted-hub-relay-reach-the phase 1): `node:http`, no
 * dependencies. It holds what hubs push and renders it, and nothing else. It
 * never reads a repo, a worktree, a gate or a heartbeat file (D1).
 *
 *   PUT /api/machines/<id>/snapshot   hub secret   store a hub's model
 *   GET /                             hub secret   the page (see below)
 *   GET /_hub.css                     open         the hub's stylesheet
 *
 * THE PAGE'S BEARER GATE IS A STOPGAP for this phase only. Phase 3 puts
 * pairing in front of every page route before anything ships; until then a
 * browser cannot reach the page at all, which is the safe side.
 *
 * The secret is compared in constant time over a hash of each side, so its
 * length leaks nothing either. A wrong or missing secret gets 401 before a
 * byte of the body is read, and nothing is stored.
 */

const http = require('node:http')
const crypto = require('node:crypto')
const { createStore, validId } = require('./store.js')
const { renderRelayPage, HEARTBEAT_MS } = require('./render.js')
const { hubCss } = require('@skitterbyte/skitterspec-common/src/hub/server.js')

const MAX_BYTES = 2 * 1024 * 1024
/** A secret shorter than this is refused at start: it is the relay's only lock. */
const MIN_SECRET = 16

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest()

/** Does the request carry `Authorization: Bearer <secret>`? Constant time. */
function authorised(req, secretDigest) {
  const h = req.headers.authorization
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return false
  return crypto.timingSafeEqual(digest(h.slice('Bearer '.length)), secretDigest)
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra })
  res.end(text)
}

/**
 * Read a body up to `max` bytes. Resolves `{ ok: true, text }`, or
 * `{ ok: false, status: 413 }` the moment it runs over: the rest is drained
 * and dropped, never buffered.
 */
function readBody(req, max) {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > max) {
      req.resume()
      return resolve({ ok: false, status: 413 })
    }
    const chunks = []
    let size = 0
    let over = false
    req.on('data', (c) => {
      if (over) return
      size += c.length
      if (size > max) {
        over = true
        chunks.length = 0
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(over ? { ok: false, status: 413 } : { ok: true, text: Buffer.concat(chunks).toString('utf-8') }))
    req.on('error', () => resolve({ ok: false, status: 400 }))
  })
}

/** What a hub may send as its machine: an id matching the path, and a label. */
function machineOf(body, id) {
  const m = body && body.machine
  const label = m && typeof m.label === 'string' && m.label ? m.label.slice(0, 80) : null
  return { id, label }
}

/**
 * The relay. `secret` is the hub secret's value (never logged); `now` is
 * injectable so a test can move the clock past the heartbeats.
 */
function createRelay({ dataDir, secret, now = () => new Date(), heartbeatMs = HEARTBEAT_MS, maxBytes = MAX_BYTES } = {}) {
  if (!dataDir) throw new Error('relay: no data directory')
  if (typeof secret !== 'string' || secret.length < MIN_SECRET) throw new Error(`relay: the hub secret must be at least ${MIN_SECRET} characters`)
  const secretDigest = digest(secret)
  const store = createStore(dataDir)
  const sheet = hubCss()

  async function handle(req, res) {
    const url = new URL(req.url, 'http://relay.invalid')
    const parts = url.pathname.split('/').filter(Boolean)

    // PUT /api/machines/<id>/snapshot
    if (parts[0] === 'api' && parts[1] === 'machines' && parts[3] === 'snapshot' && parts.length === 4) {
      if (req.method !== 'PUT') return send(res, 405, { ok: false, reason: 'PUT only' }, undefined, { allow: 'PUT' })
      if (!authorised(req, secretDigest)) {
        req.resume()
        return send(res, 401, { ok: false, reason: 'wrong or missing hub secret' })
      }
      const id = decodeURIComponent(parts[2])
      if (!validId(id)) {
        req.resume()
        return send(res, 400, { ok: false, reason: 'bad machine id' })
      }
      const got = await readBody(req, maxBytes)
      if (!got.ok) return send(res, got.status, { ok: false, reason: got.status === 413 ? `snapshot over ${maxBytes} bytes` : 'unreadable body' }, undefined, got.status === 413 ? { connection: 'close' } : {})
      let body
      try {
        body = JSON.parse(got.text)
      } catch {
        return send(res, 400, { ok: false, reason: 'body is not JSON' })
      }
      if (!body || typeof body.model !== 'object' || body.model === null || typeof body.model.ok !== 'boolean') {
        return send(res, 400, { ok: false, reason: 'body has no model' })
      }
      const receivedAt = now().toISOString()
      const snapshot = {
        model: body.model,
        machine: machineOf(body, id),
        readAt: typeof body.model.readAt === 'string' ? body.model.readAt : null,
        receivedAt,
      }
      const put = store.putSnapshot(id, snapshot)
      if (!put.ok) return send(res, 409, { ok: false, reason: put.reason })
      return send(res, 200, { ok: true, receivedAt })
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, reason: 'not here' })

    if (url.pathname === '/_hub.css') {
      return send(res, 200, sheet.text, 'text/css; charset=utf-8', { 'cache-control': 'public, max-age=86400' })
    }

    if (url.pathname === '/') {
      // Stopgap gate (phase 1): pairing replaces it in phase 3. No row text
      // reaches a request without the secret.
      if (!authorised(req, secretDigest)) return send(res, 401, '<!doctype html><title>Hub relay</title><p>Not paired.</p>', 'text/html; charset=utf-8')
      const { snapshots, unreadable } = store.list()
      const q = url.searchParams
      const html = renderRelayPage({
        snapshots,
        unreadable,
        now: now(),
        heartbeatMs,
        cssHref: sheet.href,
        view: q.get('view') || 'now',
        row: q.get('row'),
        project: q.get('project'),
        product: q.get('product'),
      })
      return send(res, 200, html, 'text/html; charset=utf-8')
    }

    return send(res, 404, { ok: false, reason: 'not found' })
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { ok: false, reason: 'relay error' })
      else res.end()
    })
  })
  return { server, store, handle }
}

module.exports = { createRelay, authorised, readBody, MAX_BYTES, MIN_SECRET }
