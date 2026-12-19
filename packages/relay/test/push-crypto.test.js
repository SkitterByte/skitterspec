'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { encrypt, send, vapidAuthorization, publicKeyOf, MAX_PAYLOAD } = require('../src/push.js')
const { createStore } = require('../src/store.js')

// RFC 8291 Appendix A. Published test values, not credentials.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}
const u = (s) => Buffer.from(s, 'base64url')
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest()

/** The browser's half, written from RFC 8291 §3.4 independently of push.js. */
function decrypt(message, uaPrivate, auth) {
  const salt = message.subarray(0, 16)
  const rs = message.readUInt32BE(16)
  const idlen = message[20]
  const asPublic = message.subarray(21, 21 + idlen)
  const record = message.subarray(21 + idlen)
  assert.ok(record.length <= rs)
  const ecdh = crypto.createECDH('prime256v1')
  ecdh.setPrivateKey(uaPrivate)
  const uaPublic = ecdh.getPublicKey()
  const ikm = hmac(hmac(auth, ecdh.computeSecret(asPublic)), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]))
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce)
  d.setAuthTag(record.subarray(record.length - 16))
  const padded = Buffer.concat([d.update(record.subarray(0, record.length - 16)), d.final()])
  let end = padded.length - 1
  while (end >= 0 && padded[end] === 0) end--
  assert.equal(padded[end], 2, 'the last record ends in the 0x02 delimiter')
  return padded.subarray(0, end).toString()
}

test('the RFC 8291 appendix vector: encrypting with its keys and salt gives its body', () => {
  const asEcdh = crypto.createECDH('prime256v1')
  asEcdh.setPrivateKey(u(RFC.asPrivate))
  assert.equal(asEcdh.getPublicKey().toString('base64url'), RFC.asPublic)
  const out = encrypt(RFC.plaintext, { p256dh: RFC.uaPublic, auth: RFC.auth }, { salt: u(RFC.salt), local: { privateKey: u(RFC.asPrivate) } })
  assert.equal(out.toString('base64url'), RFC.body)
})

test('the RFC 8291 appendix body decrypts to its plaintext', () => {
  assert.equal(decrypt(u(RFC.body), u(RFC.uaPrivate), u(RFC.auth)), RFC.plaintext)
})

test('a fresh message (random salt and ephemeral key) round-trips', () => {
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  const auth = crypto.randomBytes(16)
  const sub = { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') }
  const a = encrypt('{"kind":"question"}', sub)
  const b = encrypt('{"kind":"question"}', sub)
  assert.notEqual(a.toString('hex'), b.toString('hex'), 'two messages never share a salt or key')
  assert.equal(decrypt(a, ua.getPrivateKey(), auth), '{"kind":"question"}')
})

test('a payload over one record, or a malformed subscription key, refuses', () => {
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  const sub = { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
  assert.ok(encrypt('x'.repeat(MAX_PAYLOAD), sub).length <= 4096)
  assert.throws(() => encrypt('x'.repeat(MAX_PAYLOAD + 1), sub), /at most/)
  assert.throws(() => encrypt('hi', { ...sub, p256dh: 'AAAA' }), /p256dh/)
  assert.throws(() => encrypt('hi', { ...sub, auth: 'AAAA' }), /auth/)
})

function tmpStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-push-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return { dir, store: createStore(dir) }
}

test('the VAPID JWT verifies with the public key the browser is given', (t) => {
  const { store } = tmpStore(t)
  const { keys } = store.vapidKeys()
  const now = new Date('2026-12-19T10:00:00Z')
  const h = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, { subject: 'mailto:ops@example.invalid', now: () => now })
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)
  assert.ok(m, h)
  const [, head, claims, sig, k] = m
  assert.equal(k, publicKeyOf(keys))
  assert.deepEqual(JSON.parse(u(head)), { typ: 'JWT', alg: 'ES256' })
  const c = JSON.parse(u(claims))
  assert.equal(c.aud, 'https://fcm.googleapis.com')
  assert.equal(c.sub, 'mailto:ops@example.invalid')
  assert.equal(c.exp, now.getTime() / 1000 + 12 * 3600)
  const raw = u(k)
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' })
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: 'ieee-p1363' }, u(sig)))
})

test('the key pair is minted once and kept across store instances', (t) => {
  const { dir, store } = tmpStore(t)
  const first = store.vapidKeys()
  assert.equal(first.minted, true)
  const again = createStore(dir).vapidKeys()
  assert.equal(again.ok, true)
  assert.equal(again.minted, false)
  assert.equal(publicKeyOf(again.keys), publicKeyOf(first.keys))
})

test('a corrupt key file refuses to push and is kept, never minted over', (t) => {
  for (const content of ['{not json', '{"x":"short","y":"short","d":"short"}', '[]']) {
    const { dir, store } = tmpStore(t)
    fs.writeFileSync(path.join(dir, 'vapid.json'), content)
    const got = store.vapidKeys()
    assert.equal(got.ok, false, content)
    assert.match(got.reason, /refusing to push/)
    assert.equal(fs.readFileSync(path.join(dir, 'vapid.json'), 'utf-8'), content, 'the file is untouched')
  }
})

/** A stub push service: answers each POST with the next status, recording what it got. */
async function stubService(t, statuses) {
  const got = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      got.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks) })
      const status = statuses.shift()
      if (status === 'hang') return
      res.writeHead(status)
      res.end()
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { base: `http://127.0.0.1:${server.address().port}`, got }
}

test('send: posts an encrypted, signed message and reads sent, gone and failed', async (t) => {
  const { store } = tmpStore(t)
  const { keys } = store.vapidKeys()
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  const auth = crypto.randomBytes(16)
  const svc = await stubService(t, [201, 410, 404, 429, 500])
  const sub = { endpoint: `${svc.base}/push/1`, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }

  assert.deepEqual(await send(sub, { kind: 'question', text: 'Which port?' }, { keys }), { outcome: 'sent', status: 201 })
  const req = svc.got[0]
  assert.equal(req.url, '/push/1')
  assert.equal(req.headers['content-encoding'], 'aes128gcm')
  assert.equal(req.headers.urgency, 'high')
  assert.ok(Number(req.headers.ttl) > 0)
  assert.match(req.headers.authorization, /^vapid t=.+, k=/)
  assert.deepEqual(JSON.parse(decrypt(req.body, ua.getPrivateKey(), auth)), { kind: 'question', text: 'Which port?' })

  assert.deepEqual(await send(sub, 'x', { keys }), { outcome: 'gone', status: 410 })
  assert.deepEqual(await send(sub, 'x', { keys }), { outcome: 'gone', status: 404 })
  const busy = await send(sub, 'x', { keys })
  assert.equal(busy.outcome, 'failed')
  assert.equal(busy.status, 429)
  assert.equal((await send(sub, 'x', { keys })).outcome, 'failed')
})

test('send: a push service that does not answer in time is failed, not gone', async (t) => {
  const { store } = tmpStore(t)
  const { keys } = store.vapidKeys()
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  const svc = await stubService(t, ['hang'])
  const sub = { endpoint: `${svc.base}/push/2`, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } }
  const r = await send(sub, 'x', { keys, timeoutMs: 100 })
  assert.equal(r.outcome, 'failed')
  assert.equal(r.status, null)
  assert.match(r.reason, /no answer/)
})

test('send: an unreachable service or a malformed subscription is failed and never throws', async (t) => {
  const { store } = tmpStore(t)
  const { keys } = store.vapidKeys()
  const down = await send({ endpoint: 'http://127.0.0.1:1/x', keys: { p256dh: RFC.uaPublic, auth: RFC.auth } }, 'x', { keys })
  assert.equal(down.outcome, 'failed')
  const bad = await send({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'AAAA', auth: RFC.auth } }, 'x', { keys })
  assert.equal(bad.outcome, 'failed')
  assert.match(bad.reason, /p256dh/)
})

test('the relay takes its push subject from config and refuses one push services would reject', () => {
  const { createRelay } = require('../src/server.js')
  const { HUB_KEY } = require('./helpers.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-sub-'))
  try {
    assert.equal(createRelay({ dataDir: dir, secret: HUB_KEY }).pushSubject, 'https://github.com/SkitterByte/skitterspec')
    assert.equal(createRelay({ dataDir: dir, secret: HUB_KEY, pushSubject: 'mailto:ops@example.invalid' }).pushSubject, 'mailto:ops@example.invalid')
    assert.throws(() => createRelay({ dataDir: dir, secret: HUB_KEY, pushSubject: 'ops@example.invalid' }), /push subject/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
