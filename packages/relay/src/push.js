'use strict'

/**
 * Web Push, sent by the relay (feat-needs-push D1, D2): RFC 8292 VAPID
 * signing and RFC 8291 `aes128gcm` payload encryption on `node:crypto`, and a
 * sender that posts one message to one subscription. No dependency.
 *
 * The push service sees ciphertext only (D5): the payload is encrypted to
 * the browser's own key, and the relay's VAPID key signs who sent it.
 *
 * Keys travel as base64url, the encoding a browser's `PushSubscription`
 * hands over (`keys.p256dh`, `keys.auth`) and `applicationServerKey` takes.
 */

const crypto = require('node:crypto')

/** A JWT lasts 12h; RFC 8292 caps it at 24h. */
const JWT_TTL_S = 12 * 60 * 60
/** How long a push service may hold a message for a sleeping device. */
const DEFAULT_TTL_S = 24 * 60 * 60
const SEND_TIMEOUT_MS = 10_000
/** One record of up to 4096 bytes: a notification payload is far smaller. */
const RECORD_SIZE = 4096
/** Every byte after the 0x02 delimiter and the 16-byte tag must fit one record. */
const MAX_PAYLOAD = RECORD_SIZE - 16 - 1 - 86
const DEFAULT_SUBJECT = 'https://github.com/SkitterByte/skitterspec'

const b64u = (buf) => Buffer.from(buf).toString('base64url')
const unb64u = (s) => Buffer.from(String(s), 'base64url')

/** The uncompressed P-256 point (65 bytes, 0x04 || x || y) of a stored key pair. */
const rawPublic = (keys) => Buffer.concat([Buffer.from([4]), unb64u(keys.x), unb64u(keys.y)])

/** The base64url public key a browser passes as `applicationServerKey`. */
const publicKeyOf = (keys) => b64u(rawPublic(keys))

const privateKeyObject = (keys) => crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: keys.x, y: keys.y, d: keys.d }, format: 'jwk' })

/**
 * RFC 8292 §3: the `Authorization` header for one push service. The JWT's
 * `aud` is the endpoint's origin, so one signature serves every subscription
 * on that service until it expires.
 */
function vapidAuthorization(endpoint, keys, { subject = DEFAULT_SUBJECT, now = () => new Date() } = {}) {
  const aud = new URL(endpoint).origin
  const exp = Math.floor(now().getTime() / 1000) + JWT_TTL_S
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const claims = b64u(JSON.stringify({ aud, exp, sub: subject }))
  const input = `${header}.${claims}`
  const sig = crypto.sign('sha256', Buffer.from(input), { key: privateKeyObject(keys), dsaEncoding: 'ieee-p1363' })
  return `vapid t=${input}.${b64u(sig)}, k=${publicKeyOf(keys)}`
}

const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest()

/**
 * RFC 8291 §3.4 and RFC 8188: encrypt `plaintext` to a browser's
 * subscription keys as one `aes128gcm` record. `salt` and `local` (an
 * ephemeral ECDH key, `{ privateKey, publicKey }` as raw bytes) are fresh per
 * message; they are parameters only so the RFC's own vector can be replayed.
 */
function encrypt(plaintext, { p256dh, auth }, { salt = crypto.randomBytes(16), local = null } = {}) {
  const body = Buffer.from(plaintext)
  if (body.length > MAX_PAYLOAD) throw new Error(`push payload is ${body.length} bytes; at most ${MAX_PAYLOAD}`)
  const uaPublic = unb64u(p256dh)
  const authSecret = unb64u(auth)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('subscription p256dh is not an uncompressed P-256 key')
  if (authSecret.length !== 16) throw new Error('subscription auth secret is not 16 bytes')

  const ecdh = crypto.createECDH('prime256v1')
  if (local) ecdh.setPrivateKey(local.privateKey)
  else ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const shared = ecdh.computeSecret(uaPublic)

  // §3.4: the input keying material, bound to both public keys.
  const prkKey = hmac(authSecret, shared)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])])
  const ikm = hmac(prkKey, keyInfo)
  // RFC 8188 §2.2–2.3: the content key and nonce, from the salt.
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)

  // One record, so it is the last: the plaintext and the 0x02 delimiter.
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce)
  const sealed = Buffer.concat([cipher.update(Buffer.concat([body, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])

  const head = Buffer.alloc(21)
  salt.copy(head, 0)
  head.writeUInt32BE(RECORD_SIZE, 16)
  head[20] = asPublic.length
  return Buffer.concat([head, asPublic, sealed])
}

/**
 * Send one message to one subscription. Resolves, never rejects:
 *   { outcome: 'sent',   status }   the push service took it (2xx)
 *   { outcome: 'gone',   status }   404 or 410: the subscription is dead
 *   { outcome: 'failed', status, reason }   anything else, a timeout included
 *
 * ONLY 404 AND 410 MEAN GONE. Everything else (a 429, a 5xx, a timeout, a
 * refused connection) says nothing about whether the browser still listens,
 * so it is `failed` and a caller keeps the subscription.
 */
async function send(subscription, payload, { keys, subject, now, ttl = DEFAULT_TTL_S, fetchImpl = fetch, timeoutMs = SEND_TIMEOUT_MS } = {}) {
  let body
  let authorization
  try {
    body = encrypt(typeof payload === 'string' ? payload : JSON.stringify(payload), subscription.keys || {})
    authorization = vapidAuthorization(subscription.endpoint, keys, { subject, now })
  } catch (e) {
    return { outcome: 'failed', status: null, reason: e.message }
  }
  let res
  try {
    res = await fetchImpl(subscription.endpoint, {
      method: 'POST',
      headers: {
        authorization,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(ttl),
        urgency: 'high',
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    const reason = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? `no answer in ${timeoutMs}ms` : `could not reach the push service (${(e && (e.cause?.code || e.message)) || 'error'})`
    return { outcome: 'failed', status: null, reason }
  }
  // Drain it: an unread body holds the connection open.
  await res.arrayBuffer().catch(() => {})
  if (res.status >= 200 && res.status < 300) return { outcome: 'sent', status: res.status }
  if (res.status === 404 || res.status === 410) return { outcome: 'gone', status: res.status }
  return { outcome: 'failed', status: res.status, reason: `push service answered ${res.status}` }
}

/*
 * WHERE THE RELAY WILL POST (D6). A subscription's endpoint is a URL a
 * browser supplied, and the relay posts to it, so an open endpoint would make
 * the relay a request-forger for anyone with a paired cookie. Only https, on
 * the default port, on the push services of Apple, Google, Mozilla and
 * Microsoft, is accepted. A service outside this list is refused at
 * subscribe time, never discovered later.
 * WHAT WOULD FOOL THIS: a push service that moves to a new domain is refused
 * until it is added here; that costs a notification, never a stray request.
 */
const PUSH_SERVICES = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']

/** `{ ok: true }`, or `{ ok: false, reason }` naming what is wrong without echoing the URL. */
function allowedEndpoint(endpoint) {
  let u
  try {
    u = new URL(String(endpoint))
  } catch {
    return { ok: false, reason: 'the endpoint is not a URL' }
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'the endpoint is not https' }
  if (u.username || u.password || u.port) return { ok: false, reason: 'the endpoint carries a port or credentials' }
  const host = u.hostname.toLowerCase()
  if (!PUSH_SERVICES.some((d) => host === d || host.endsWith(`.${d}`))) return { ok: false, reason: `${host} is not a push service this relay sends to` }
  return { ok: true }
}

/** At most this many subscriptions per paired device: a phone, a tablet's browser, one spare. */
const MAX_PER_DEVICE = 3
const MAX_ENDPOINT = 2048

/**
 * A browser's `PushSubscription.toJSON()`, checked: `{ ok, sub }` with only
 * the fields the relay keeps, or `{ ok: false, reason }`.
 */
function subscriptionOf(body, { allow = allowedEndpoint } = {}) {
  if (!body || typeof body !== 'object') return { ok: false, reason: 'no subscription' }
  const { endpoint, keys } = body
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > MAX_ENDPOINT) return { ok: false, reason: 'the endpoint is missing or too long' }
  const a = allow(endpoint)
  if (!a.ok) return a
  const p256dh = keys && typeof keys.p256dh === 'string' ? keys.p256dh : ''
  const auth = keys && typeof keys.auth === 'string' ? keys.auth : ''
  const pk = unb64u(p256dh)
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) || pk.length !== 65 || pk[0] !== 4) return { ok: false, reason: 'keys.p256dh is not a P-256 public key' }
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(auth) || unb64u(auth).length !== 16) return { ok: false, reason: 'keys.auth is not 16 bytes' }
  return { ok: true, sub: { endpoint, keys: { p256dh, auth } } }
}

/**
 * Subscriptions, per device, in `subscriptions.json`:
 *   { subs: [{ device, endpoint, keys: { p256dh, auth }, at }] }
 * `device` is the device cookie's hash, as `devices.json` holds it. An
 * endpoint belongs to one device: subscribing it again moves it.
 */
function createSubscriptions(store, { now = () => new Date() } = {}) {
  const list = (v) => (Array.isArray(v && v.subs) ? v.subs.filter((x) => x && typeof x.endpoint === 'string') : [])

  /** Keep `sub` for `device`. Over the cap, the device's oldest is dropped and named. */
  function add(device, sub) {
    const r = store.update('subscriptions', { subs: [] }, (v) => {
      const subs = list(v).filter((x) => x.endpoint !== sub.endpoint)
      subs.push({ device, endpoint: sub.endpoint, keys: sub.keys, at: now().toISOString() })
      const mine = subs.filter((x) => x.device === device)
      const dropped = mine.slice(0, Math.max(0, mine.length - MAX_PER_DEVICE))
      return { value: { subs: subs.filter((x) => !dropped.includes(x)) }, result: dropped.length }
    })
    return r.ok ? { ok: true, dropped: r.result } : r
  }

  /** Forget one endpoint. With `device`, only that device's. */
  function remove(endpoint, device = null) {
    const r = store.update('subscriptions', { subs: [] }, (v) => {
      const subs = list(v)
      const keep = subs.filter((x) => !(x.endpoint === endpoint && (device === null || x.device === device)))
      return { value: keep.length === subs.length ? undefined : { subs: keep }, result: subs.length - keep.length }
    })
    return r.ok ? { ok: true, removed: r.result } : r
  }

  /** Forget every subscription of a device: it was unpaired. */
  function removeDevice(device) {
    const r = store.update('subscriptions', { subs: [] }, (v) => {
      const subs = list(v)
      const keep = subs.filter((x) => x.device !== device)
      return { value: keep.length === subs.length ? undefined : { subs: keep }, result: subs.length - keep.length }
    })
    return r.ok ? { ok: true, removed: r.result } : r
  }

  /** `{ ok, subs }`: every subscription, or the reason the file cannot be read. */
  function all() {
    const got = store.readRecord('subscriptions', { subs: [] })
    return got.ok ? { ok: true, subs: list(got.value) } : { ok: false, reason: got.reason, subs: [] }
  }

  return { add, remove, removeDevice, all }
}

module.exports = { encrypt, send, vapidAuthorization, publicKeyOf, rawPublic, allowedEndpoint, subscriptionOf, createSubscriptions, PUSH_SERVICES, MAX_PER_DEVICE, MAX_PAYLOAD, JWT_TTL_S, DEFAULT_SUBJECT }
