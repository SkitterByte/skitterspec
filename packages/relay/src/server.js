'use strict'

/**
 * The relay server (feat-hosted-hub-relay-reach-the): `node:http`, no
 * dependencies. It holds what hubs push and what paired browsers send back,
 * and nothing else. It never reads a repo, a worktree, a gate or a heartbeat
 * file (D1).
 *
 * The hub, under its key (`Authorization: Bearer <hub secret>`):
 *   PUT  /api/machines/<id>/snapshot          store a hub's model
 *   GET  /api/machines/<id>/writes?wait=25    long-poll for queued writes
 *   POST /api/writes/<writeId>/outcome        what the project's server said
 *   POST /api/pairing-codes                   hold a pairing code's hash
 *
 * A browser, paired with a device cookie:
 *   GET  /                                    the page; unpaired, the pairing page
 *   POST /_forward/<project>/<spec>           a verdict or answer, queued (the
 *                                             hub page's own form action)
 *   GET  /pair · POST /pair                   spend a code for a device cookie
 *   GET  /_hub.css                            open: the stylesheet
 *   GET  /sw.js                               open: the service worker
 *   GET  /push/key                            the VAPID public key
 *   POST /push/subscribe · /push/unsubscribe  this device's subscription
 *   POST /unpair                              forget this device and its
 *                                             subscriptions
 *
 * The hub key is compared in constant time over a hash of each side, so its
 * length leaks nothing either. A wrong or missing key gets 401 before a byte
 * of the body is read, and nothing is stored.
 */

const http = require('node:http')
const crypto = require('node:crypto')
const { createStore, validId } = require('./store.js')
const { createQueue, outcomeOf } = require('./queue.js')
const { renderRelayPage, pairPage, mergeModels, HEARTBEAT_MS } = require('./render.js')
const { hubCss, hubJs } = require('@skitterbyte/skitterspec-common/src/hub/server.js')
const icons = require('@skitterbyte/skitterspec-common/src/hub/icon.js')
const fs = require('node:fs')
const path = require('node:path')
const { DEFAULT_SUBJECT, createSubscriptions, subscriptionOf, allowedEndpoint, publicKeyOf } = require('./push.js')
const { createNotifier, SILENT_MS } = require('./notify.js')

/** The service worker, read once: it is a file of the package, not of the store. */
const SW_JS = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf-8')
const MAX_SUB_BYTES = 4096

/** The relay's "not here" page: what it does not carry, and the way back. */
const notHere = (cssHref) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not on the relay</title><link rel="stylesheet" href="${cssHref}"></head>` +
  '<body class="hub c"><main class="app"><section class="pg"><section class="state" style="max-width:560px"><h2>Not on the relay</h2><p class="mu">The relay carries the hub\'s rows and what you send from them. A spec\'s own page, and anything else that lives on the machine, opens only there.</p><p><a class="b" href="/">Back to Now</a></p></section></section></main></body></html>\n'

const MAX_BYTES = 2 * 1024 * 1024
const MAX_FORM_BYTES = 64 * 1024
/** A secret shorter than this is refused at start: it is the relay's only lock. */
const MIN_SECRET = 16
/** The longest a hub's long-poll is held open, in seconds. */
const MAX_WAIT_S = 30
const COOKIE = 'relay'
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest()

/** Does the request carry `Authorization: Bearer <secret>`? Constant time. */
function authorised(req, secretDigest) {
  const h = req.headers.authorization
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return false
  return crypto.timingSafeEqual(digest(h.slice('Bearer '.length)), secretDigest)
}

function cookieOf(req, name = COOKIE) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

/**
 * A browser write came from this relay's own page. A request with neither
 * Origin nor Referer passes only when it sends no Origin at all (a plain form
 * post from an old browser); one naming another host is refused.
 */
function sameOrigin(req) {
  const from = req.headers.origin || req.headers.referer
  if (!from || from === 'null') return !req.headers.origin
  try {
    return new URL(from).host === req.headers.host
  } catch {
    return false
  }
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

const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null)

/**
 * The relay. `secret` is the hub secret's value (never logged); `now` is
 * injectable so a test can move the clock past the heartbeats.
 * `secureCookie: false` is for tests over plain http only.
 */
function createRelay({ dataDir, secret, now = () => new Date(), heartbeatMs = HEARTBEAT_MS, maxBytes = MAX_BYTES, secureCookie = true, pushSubject = DEFAULT_SUBJECT, allowPushEndpoint = allowedEndpoint, pushSend = undefined, silentMs = SILENT_MS, watch = true, log = () => {} } = {}) {
  if (!dataDir) throw new Error('relay: no data directory')
  if (!/^(mailto:|https:\/\/)\S+$/.test(String(pushSubject))) throw new Error('relay: the push subject must be a mailto: or https: URL')
  if (typeof secret !== 'string' || secret.length < MIN_SECRET) throw new Error(`relay: the hub secret must be at least ${MIN_SECRET} characters`)
  const secretDigest = digest(secret)
  const store = createStore(dataDir)
  const queue = createQueue(store, { now })
  const subs = createSubscriptions(store, { now })
  // A tap opens the need's own row, named as the relay page names it: with
  // several machines connected, a project is `<machine> · <project>`.
  const rowUrl = (machineId, need) => {
    const model = mergeModels(store.list().snapshots, { now: now(), heartbeatMs })
    const row = (model.groups.needsYou || []).find((r) => r.machineId === machineId && r.origProject === need.project && r.spec === need.spec)
    return row ? `./?row=${encodeURIComponent(`${row.project}/${row.spec}`)}` : './'
  }
  const notifier = createNotifier({ store, subs, subject: pushSubject, now, rowUrl, silentMs, log, ...(pushSend ? { sendImpl: pushSend } : {}) })
  if (watch) notifier.start()
  const sheet = hubCss()
  // The hub page's keyboard script (feat-hub-control-surface), served as the hub serves it.
  const keys = hubJs()
  // Hubs holding a long-poll open, by machine id: woken when a write queues.
  const waiters = new Map()
  const wake = (machine) => {
    const set = waiters.get(machine)
    if (!set) return
    waiters.delete(machine)
    for (const fn of set) fn()
  }

  const html = (res, status, body, extra = {}) => send(res, status, body, 'text/html; charset=utf-8', extra)
  const paired = (req) => queue.isDevice(cookieOf(req))

  async function handle(req, res) {
    const url = new URL(req.url, 'http://relay.invalid')
    const parts = url.pathname.split('/').filter(Boolean).map((p) => {
      try {
        return decodeURIComponent(p)
      } catch {
        return null
      }
    })
    if (parts.includes(null)) return send(res, 400, { ok: false, reason: 'bad path' })

    // ---------------------------------------------------------------- hub API
    if (parts[0] === 'api') {
      if (!authorised(req, secretDigest)) {
        req.resume()
        return send(res, 401, { ok: false, reason: 'wrong or missing hub secret' })
      }
      return api(req, res, parts, url)
    }

    // --------------------------------------------------------------- browser
    if (url.pathname === '/_hub.css' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, sheet.text, 'text/css; charset=utf-8', { 'cache-control': 'public, max-age=86400' })
    }

    if (url.pathname === '/_hub.js' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, keys.text, 'text/javascript; charset=utf-8', { 'cache-control': 'public, max-age=86400' })
    }

    if (url.pathname === '/pair') {
      if (req.method === 'GET' || req.method === 'HEAD') return html(res, 200, pairPage({ cssHref: sheet.href }))
      if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'GET or POST' })
      if (!sameOrigin(req)) return html(res, 403, pairPage({ cssHref: sheet.href, error: 'The code must be sent from this relay\'s own page.' }))
      const got = await readBody(req, 1024)
      if (!got.ok) return send(res, got.status, { ok: false, reason: 'too large' })
      const r = queue.redeem(new URLSearchParams(got.text).get('code'))
      if (!r.ok) return html(res, 403, pairPage({ cssHref: sheet.href, error: r.reason }))
      const cookie = `${COOKIE}=${r.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}${secureCookie ? '; Secure' : ''}`
      return send(res, 303, '', 'text/plain; charset=utf-8', { location: './', 'set-cookie': cookie })
    }

    // The service worker is open like the manifest: it carries no row, and
    // a browser fetches it without being asked whether it may.
    if (url.pathname === '/sw.js' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, SW_JS, 'text/javascript; charset=utf-8', { 'cache-control': 'no-cache' })
    }

    // Every page and write below is for a paired device only. An unpaired
    // browser gets the pairing page, and no row text, on any of them.
    if (parts[0] === 'push' && parts.length === 2) return push(req, res, parts[1])

    if (url.pathname === '/unpair' && req.method === 'POST') {
      req.resume()
      if (!sameOrigin(req)) return send(res, 403, 'the write must come from the relay\'s own page\n', 'text/plain; charset=utf-8')
      const gone = queue.unpair(cookieOf(req))
      if (!gone.ok) return send(res, 503, `${gone.reason}\n`, 'text/plain; charset=utf-8')
      if (gone.removed) subs.removeDevice(gone.device)
      const clear = `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? '; Secure' : ''}`
      return send(res, 303, '', 'text/plain; charset=utf-8', { location: './pair', 'set-cookie': clear })
    }
    if (req.method === 'POST' && parts[0] === '_forward' && parts.length === 3) {
      if (!paired(req)) {
        req.resume()
        return html(res, 403, pairPage({ cssHref: sheet.href, error: 'This device is not paired.' }))
      }
      if (!sameOrigin(req)) {
        req.resume()
        return send(res, 403, 'the write must come from the relay\'s own page\n', 'text/plain; charset=utf-8')
      }
      return forward(req, res, parts[1], parts[2])
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, reason: 'not here' })

    // The hub page's own furniture: the app manifest and its icons, open like
    // the stylesheet, since they say nothing about any spec.
    if (url.pathname === '/manifest.webmanifest') {
      return send(res, 200, JSON.stringify(icons.manifest(), null, 2), 'application/manifest+json; charset=utf-8', { 'cache-control': 'public, max-age=86400' })
    }
    const icon = /^\/_icon-(\d+)\.png$/.exec(url.pathname)
    if (icon) {
      const png = icons.iconPng(Number(icon[1]))
      if (png) {
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' })
        return res.end(png)
      }
    }

    // An agent's page lives on the machine, not here: its link goes to the
    // Agents place, which the relay does draw.
    if (parts[0] === 'agent') return send(res, 303, '', 'text/plain; charset=utf-8', { location: '/?view=agents' })

    // The hub page's views (feat-hub-control-surface), drawn here as there:
    // `/running`, `/waiting`, `/day`, `/system`, `/needs`, and a spec's page.
    const VIEWS = ['running', 'waiting', 'day', 'system', 'needs']
    const viewPath = parts.length === 1 && VIEWS.includes(parts[0]) ? parts[0] : parts.length === 3 && parts[0] === 'spec' ? 'spec' : null
    if (url.pathname === '/' || url.pathname === '/_day' || viewPath) {
      if (!paired(req)) return html(res, 200, pairPage({ cssHref: sheet.href }))
      const { snapshots, unreadable } = store.list()
      const q = url.searchParams
      const page = renderRelayPage({
        snapshots,
        unreadable,
        writes: queue.shown().writes,
        now: now(),
        heartbeatMs,
        cssHref: sheet.href,
        view: viewPath && viewPath !== 'needs' ? viewPath : url.pathname === '/_day' ? 'today' : q.get('view') || 'now',
        row: viewPath === 'spec' ? `${parts[1]}/${parts[2]}` : q.get('row'),
        jsHref: keys.href,
        flow: q.get('flow') === '1',
        project: q.get('project'),
        product: q.get('product'),
      })
      return html(res, 200, page)
    }

    // Anything else the hub page links to that the relay does not carry (a
    // spec's own page, the live stream) is said in words, with the way back,
    // never a bare JSON error on a phone.
    return html(res, 404, notHere(sheet.href))
  }

  /**
   * GET /push/key · POST /push/subscribe · POST /push/unsubscribe, for a
   * paired device only. Answers are JSON, and a reason never echoes what the
   * browser sent beyond a parsed hostname.
   */
  async function push(req, res, verb) {
    const device = queue.deviceOf(cookieOf(req))
    if (!device) {
      req.resume()
      return send(res, 403, { ok: false, reason: 'this device is not paired' })
    }
    if (verb === 'key') {
      req.resume()
      if (req.method !== 'GET') return send(res, 405, { ok: false, reason: 'GET only' })
      const k = store.vapidKeys()
      if (!k.ok) return send(res, 503, { ok: false, reason: k.reason })
      return send(res, 200, { ok: true, key: publicKeyOf(k.keys) })
    }
    if (verb !== 'subscribe' && verb !== 'unsubscribe') {
      req.resume()
      return send(res, 404, { ok: false, reason: 'not found' })
    }
    if (req.method !== 'POST') {
      req.resume()
      return send(res, 405, { ok: false, reason: 'POST only' })
    }
    if (!sameOrigin(req)) {
      req.resume()
      return send(res, 403, { ok: false, reason: 'the write must come from the relay\'s own page' })
    }
    const got = await readBody(req, MAX_SUB_BYTES)
    if (!got.ok) return send(res, got.status, { ok: false, reason: 'too large' })
    let body
    try {
      body = JSON.parse(got.text)
    } catch {
      return send(res, 400, { ok: false, reason: 'body is not JSON' })
    }
    if (verb === 'unsubscribe') {
      if (!body || typeof body.endpoint !== 'string') return send(res, 400, { ok: false, reason: 'no endpoint' })
      const r = subs.remove(body.endpoint, device)
      return r.ok ? send(res, 200, { ok: true, removed: r.removed }) : send(res, 503, { ok: false, reason: r.reason })
    }
    const checked = subscriptionOf(body, { allow: allowPushEndpoint })
    if (!checked.ok) return send(res, 400, { ok: false, reason: checked.reason })
    // The key a browser subscribed against must exist: one that will not
    // read refuses here, so no subscription is kept that could never be sent.
    const k = store.vapidKeys()
    if (!k.ok) return send(res, 503, { ok: false, reason: k.reason })
    const r = subs.add(device, checked.sub)
    return r.ok ? send(res, 200, { ok: true, dropped: r.dropped }) : send(res, 503, { ok: false, reason: r.reason })
  }

  /** A press on a row: queued for its machine, then back to the row. */
  async function forward(req, res, project, spec) {
    const got = await readBody(req, MAX_FORM_BYTES)
    if (!got.ok) return send(res, got.status, 'too large\n', 'text/plain; charset=utf-8')
    const form = new URLSearchParams(got.text)
    // The row is looked up on the page it was pressed on: the merged model.
    const model = mergeModels(store.list().snapshots, { now: now(), heartbeatMs })
    const row = Object.values(model.groups).flat().find((r) => r.project === project && r.spec === spec)
    if (!row) return send(res, 404, `${project}/${spec} is not on this relay\n`, 'text/plain; charset=utf-8')
    let write
    if (form.has('id')) {
      write = { kind: 'answer', payload: { id: str(form.get('id'), 200), option: str(form.get('option'), 200), text: typeof form.get('text') === 'string' ? form.get('text').slice(0, 20_000) : null } }
    } else {
      const verdict = form.get('verdict')
      if (!Array.isArray(row.verdicts) || !row.verdicts.includes(verdict)) return send(res, 409, `${spec} is not offering ${verdict} here\n`, 'text/plain; charset=utf-8')
      const passId = /^[A-Za-z0-9._:-]{1,120}$/.test(form.get('passId') || '') ? form.get('passId') : `relay-${crypto.randomBytes(8).toString('hex')}`
      write = { kind: 'verdict', payload: { verdict }, passId, phase: Number.isInteger(row.reviewPhase) ? row.reviewPhase : null }
    }
    const q = queue.enqueue({ machine: row.machineId, project: row.origProject, spec, ...write })
    if (!q.ok) return send(res, 503, `${q.reason}\n`, 'text/plain; charset=utf-8')
    wake(row.machineId)
    return send(res, 303, '', 'text/plain; charset=utf-8', { location: `./?row=${encodeURIComponent(`${project}/${spec}`)}` })
  }

  async function api(req, res, parts, url) {
    // PUT /api/machines/<id>/snapshot
    if (parts[1] === 'machines' && parts[3] === 'snapshot' && parts.length === 4) {
      if (req.method !== 'PUT') return send(res, 405, { ok: false, reason: 'PUT only' }, undefined, { allow: 'PUT' })
      const id = parts[2]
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
      const snapshot = { model: body.model, machine: machineOf(body, id), readAt: typeof body.model.readAt === 'string' ? body.model.readAt : null, receivedAt }
      const put = store.putSnapshot(id, snapshot)
      if (!put.ok) return send(res, 409, { ok: false, reason: put.reason })
      // The pushes go out behind the answer: a slow push service never holds
      // a hub's PUT open.
      notifier.onSnapshot(id, snapshot)
      return send(res, 200, { ok: true, receivedAt })
    }

    // GET /api/machines/<id>/writes?wait=<s>: what is queued now, or the
    // first write to arrive within the wait, or nothing when it runs out.
    if (parts[1] === 'machines' && parts[3] === 'writes' && parts.length === 4) {
      if (req.method !== 'GET') return send(res, 405, { ok: false, reason: 'GET only' })
      const id = parts[2]
      if (!validId(id)) return send(res, 400, { ok: false, reason: 'bad machine id' })
      const wait = Math.max(0, Math.min(MAX_WAIT_S, Number(url.searchParams.get('wait')) || 0))
      const first = queue.take(id)
      if (!first.ok) return send(res, 503, { ok: false, reason: first.reason })
      if (first.writes.length || !wait) return send(res, 200, { ok: true, writes: first.writes })
      return new Promise((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          clearTimeout(timer)
          const set = waiters.get(id)
          if (set) set.delete(finish)
          const next = queue.take(id)
          send(res, next.ok ? 200 : 503, next.ok ? { ok: true, writes: next.writes } : { ok: false, reason: next.reason })
          resolve()
        }
        const timer = setTimeout(finish, wait * 1000)
        if (!waiters.has(id)) waiters.set(id, new Set())
        waiters.get(id).add(finish)
        req.on('close', () => {
          if (done) return
          done = true
          clearTimeout(timer)
          const set = waiters.get(id)
          if (set) set.delete(finish)
          resolve()
        })
      })
    }

    // POST /api/writes/<writeId>/outcome  { machine, outcome }
    if (parts[1] === 'writes' && parts[3] === 'outcome' && parts.length === 4) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' })
      const got = await readBody(req, 16 * 1024)
      if (!got.ok) return send(res, got.status, { ok: false, reason: 'too large' })
      let body
      try {
        body = JSON.parse(got.text)
      } catch {
        return send(res, 400, { ok: false, reason: 'body is not JSON' })
      }
      const outcome = outcomeOf(body && body.outcome)
      if (!outcome || !validId(String(body.machine || ''))) return send(res, 400, { ok: false, reason: 'an outcome and a machine' })
      const r = queue.settle(parts[2], body.machine, outcome)
      if (!r.ok) return send(res, 503, { ok: false, reason: r.reason })
      if (r.result === 'unknown') return send(res, 404, { ok: false, reason: 'no such write' })
      return send(res, 200, { ok: true, result: r.result })
    }

    // POST /api/pairing-codes  { hash }
    if (parts[1] === 'pairing-codes' && parts.length === 2) {
      if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' })
      const got = await readBody(req, 1024)
      if (!got.ok) return send(res, got.status, { ok: false, reason: 'too large' })
      let body
      try {
        body = JSON.parse(got.text)
      } catch {
        return send(res, 400, { ok: false, reason: 'body is not JSON' })
      }
      const r = queue.addCode(body && body.hash)
      if (!r.ok) return send(res, 400, { ok: false, reason: r.reason })
      return send(res, 200, { ok: true, expiresInMs: r.expiresInMs })
    }

    return send(res, 404, { ok: false, reason: 'not found' })
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { ok: false, reason: 'relay error' })
      else res.end()
    })
  })
  const release = () => {
    for (const set of [...waiters.values()]) for (const fn of [...set]) fn()
    waiters.clear()
  }
  /** Answer every long-poll held open, then stop: a stop is not kept waiting on one. */
  const stop = (cb) => {
    release()
    notifier.stop()
    server.close(cb)
  }
  return { server, store, queue, subs, notifier, handle, stop, pushSubject }
}

module.exports = { createRelay, authorised, readBody, sameOrigin, cookieOf, MAX_BYTES, MIN_SECRET, COOKIE }
