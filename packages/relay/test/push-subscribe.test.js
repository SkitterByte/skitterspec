'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { startRelay, modelWith, putSnapshot, pairCookie } = require('./helpers.js')
const { allowedEndpoint, subscriptionOf, MAX_PER_DEVICE } = require('../src/push.js')
const { renderRelayPage } = require('../src/render.js')

/** A browser's `PushSubscription.toJSON()` on Google's push service. */
function browserSub(n = 1) {
  const ua = crypto.createECDH('prime256v1')
  ua.generateKeys()
  return { endpoint: `https://fcm.googleapis.com/fcm/send/device-${n}`, expirationTime: null, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } }
}

const post = (base, p, body, { cookie, origin = base } = {}) =>
  fetch(`${base}${p}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('the endpoint allowlist: https on the four push services only', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/x',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://web.push.apple.com/QH-x',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ]) assert.deepEqual(allowedEndpoint(ok), { ok: true }, ok)
  for (const [bad, why] of [
    ['http://fcm.googleapis.com/fcm/send/x', /not https/],
    ['https://fcm.googleapis.com:8443/x', /port/],
    ['https://user:pw@fcm.googleapis.com/x', /credentials/],
    ['https://evil.example/fcm.googleapis.com', /not a push service/],
    ['https://fcm.googleapis.com.evil.example/x', /not a push service/],
    ['https://notfcm.googleapis.com/x', /not a push service/],
    ['https://127.0.0.1/x', /not a push service/],
    ['not a url', /not a URL/],
  ]) {
    const r = allowedEndpoint(bad)
    assert.equal(r.ok, false, bad)
    assert.match(r.reason, why, bad)
  }
})

test('subscriptionOf keeps only the endpoint and keys, and checks the keys', () => {
  const s = browserSub()
  const r = subscriptionOf({ ...s, extra: 'dropped' })
  assert.deepEqual(r, { ok: true, sub: { endpoint: s.endpoint, keys: s.keys } })
  assert.match(subscriptionOf({ ...s, keys: { ...s.keys, p256dh: 'AAAA' } }).reason, /p256dh/)
  assert.match(subscriptionOf({ ...s, keys: { ...s.keys, auth: 'AAAA' } }).reason, /auth/)
  assert.match(subscriptionOf({ ...s, keys: null }).reason, /p256dh/)
  assert.match(subscriptionOf({ ...s, endpoint: `https://fcm.googleapis.com/${'x'.repeat(3000)}` }).reason, /too long/)
  assert.match(subscriptionOf(null).reason, /no subscription/)
})

test('an unpaired browser is refused at every push route, and nothing is stored', async (t) => {
  const { base, dataDir } = await startRelay(t)
  assert.equal((await fetch(`${base}/push/key`)).status, 403)
  const sub = await post(base, '/push/subscribe', browserSub())
  assert.equal(sub.status, 403)
  assert.deepEqual(await sub.json(), { ok: false, reason: 'this device is not paired' })
  assert.equal((await post(base, '/push/unsubscribe', { endpoint: 'x' })).status, 403)
  assert.equal((await post(base, '/push/subscribe', browserSub(), { cookie: 'relay=' + 'a'.repeat(64) })).status, 403)
  assert.equal(fs.existsSync(path.join(dataDir, 'subscriptions.json')), false)
  assert.equal(fs.existsSync(path.join(dataDir, 'vapid.json')), false, 'an unpaired browser mints no key')
})

test('a paired device gets the key, subscribes, and unsubscribes', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  const key = await (await fetch(`${base}/push/key`, { headers: { cookie } })).json()
  assert.equal(key.ok, true)
  assert.equal(Buffer.from(key.key, 'base64url').length, 65)
  const again = await (await fetch(`${base}/push/key`, { headers: { cookie } })).json()
  assert.equal(again.key, key.key, 'one key pair, kept')

  const s = browserSub()
  const r = await post(base, '/push/subscribe', s, { cookie })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, dropped: 0 })
  const held = relay.subs.all().subs
  assert.equal(held.length, 1)
  assert.equal(held[0].endpoint, s.endpoint)
  assert.deepEqual(held[0].keys, s.keys)
  assert.equal(held[0].device, require('../src/queue.js').sha(cookie.split('=')[1]))

  // The same endpoint again is the same subscription, not a second one.
  await post(base, '/push/subscribe', s, { cookie })
  assert.equal(relay.subs.all().subs.length, 1)

  const u = await post(base, '/push/unsubscribe', { endpoint: s.endpoint }, { cookie })
  assert.deepEqual(await u.json(), { ok: true, removed: 1 })
  assert.equal(relay.subs.all().subs.length, 0)
})

test('a device cannot unsubscribe another device\'s endpoint', async (t) => {
  const { relay, base } = await startRelay(t)
  const a = await pairCookie(relay, base, 'CODEAAAA')
  const b = await pairCookie(relay, base, 'CODEBBBB')
  const s = browserSub()
  await post(base, '/push/subscribe', s, { cookie: a })
  const r = await post(base, '/push/unsubscribe', { endpoint: s.endpoint }, { cookie: b })
  assert.deepEqual(await r.json(), { ok: true, removed: 0 })
  assert.equal(relay.subs.all().subs.length, 1)
})

test('an endpoint off the allowlist is refused with 400 and the reason, and not stored', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://169.254.169.254/latest']) {
    const r = await post(base, '/push/subscribe', { ...browserSub(), endpoint }, { cookie })
    assert.equal(r.status, 400, endpoint)
    const j = await r.json()
    assert.equal(j.ok, false)
    assert.match(j.reason, /not https|not a push service/)
  }
  assert.equal(relay.subs.all().subs.length, 0)
})

test('anything echoed in a refusal is a parsed hostname, never the raw input', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  for (const endpoint of ['https://<script>alert(1)</script>/x', 'javascript:alert(1)//<img src=x>', 'https://a.example/<img src=x onerror=alert(1)>']) {
    const r = await post(base, '/push/subscribe', { ...browserSub(), endpoint }, { cookie })
    assert.equal(r.status, 400)
    assert.match(r.headers.get('content-type'), /application\/json/)
    const text = await r.text()
    assert.doesNotMatch(text, /<script|<img|onerror|alert/, text)
  }
})

test('a write from another origin, a body that is not JSON or too large, is refused', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  assert.equal((await post(base, '/push/subscribe', browserSub(), { cookie, origin: 'https://evil.example' })).status, 403)
  assert.equal((await post(base, '/push/subscribe', '{nope', { cookie })).status, 400)
  assert.equal((await post(base, '/push/subscribe', JSON.stringify({ pad: 'x'.repeat(5000) }), { cookie })).status, 413)
  assert.equal(relay.subs.all().subs.length, 0)
})

test(`a device holds at most ${MAX_PER_DEVICE} subscriptions: a fourth drops its oldest`, async (t) => {
  const { relay, base, clock } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  const other = await pairCookie(relay, base, 'OTHERDEV')
  await post(base, '/push/subscribe', browserSub(99), { cookie: other })
  for (let n = 1; n <= MAX_PER_DEVICE; n++) {
    clock.at = new Date(clock.at.getTime() + 1000)
    assert.deepEqual(await (await post(base, '/push/subscribe', browserSub(n), { cookie })).json(), { ok: true, dropped: 0 })
  }
  const r = await post(base, '/push/subscribe', browserSub(4), { cookie })
  assert.deepEqual(await r.json(), { ok: true, dropped: 1 })
  const ends = relay.subs.all().subs.map((s) => s.endpoint.split('-').pop()).sort()
  assert.deepEqual(ends, ['2', '3', '4', '99'], 'the oldest of this device went; the other device kept its own')
})

test('unpairing a device removes its subscriptions and its cookie, and no other device\'s', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  const other = await pairCookie(relay, base, 'OTHERDEV')
  await post(base, '/push/subscribe', browserSub(1), { cookie })
  await post(base, '/push/subscribe', browserSub(2), { cookie })
  await post(base, '/push/subscribe', browserSub(3), { cookie: other })

  const r = await fetch(`${base}/unpair`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: base } })
  assert.equal(r.status, 303)
  assert.equal(r.headers.get('location'), './pair')
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/)
  assert.deepEqual(relay.subs.all().subs.map((s) => s.endpoint), ['https://fcm.googleapis.com/fcm/send/device-3'])
  assert.equal((await fetch(`${base}/push/key`, { headers: { cookie } })).status, 403, 'the cookie no longer pairs')
  assert.equal((await fetch(`${base}/push/key`, { headers: { cookie: other } })).status, 200)
})

test('an unpair from another origin is refused and changes nothing', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  await post(base, '/push/subscribe', browserSub(1), { cookie })
  const r = await fetch(`${base}/unpair`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: 'https://evil.example' } })
  assert.equal(r.status, 403)
  assert.equal(relay.subs.all().subs.length, 1)
  assert.equal((await fetch(`${base}/push/key`, { headers: { cookie } })).status, 200)
})

test('a key file that will not read refuses a subscription rather than storing one that could never send', async (t) => {
  const { relay, base, dataDir } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  fs.writeFileSync(path.join(dataDir, 'vapid.json'), '{broken')
  const k = await fetch(`${base}/push/key`, { headers: { cookie } })
  assert.equal(k.status, 503)
  assert.match((await k.json()).reason, /refusing to push/)
  assert.equal((await post(base, '/push/subscribe', browserSub(), { cookie })).status, 503)
  assert.equal(relay.subs.all().subs.length, 0)
  assert.equal(fs.readFileSync(path.join(dataDir, 'vapid.json'), 'utf-8'), '{broken')
})

test('the service worker and manifest are served open; the worker shows and opens', async (t) => {
  const { base } = await startRelay(t)
  const sw = await fetch(`${base}/sw.js`)
  assert.equal(sw.status, 200)
  assert.match(sw.headers.get('content-type'), /javascript/)
  const js = await sw.text()
  assert.match(js, /addEventListener\('push'/)
  assert.match(js, /showNotification/)
  assert.match(js, /addEventListener\('notificationclick'/)
  assert.match(js, /openWindow/)
  assert.match(js, /\.focus\(\)/)
  assert.match(js, /u\.origin === self\.location\.origin/, 'a tap opens only this relay')
  assert.equal((await fetch(`${base}/manifest.webmanifest`)).status, 200)
})

test('the relay page carries the toggle in the sidebar and under the phone\'s Now list, and asks nothing on load', async (t) => {
  const { relay, base } = await startRelay(t)
  const cookie = await pairCookie(relay, base)
  await putSnapshot(base, 'mac-1', { model: modelWith([{ spec: 'feat-a', group: 'needsYou', sentence: 'Phase 2 waits' }]), machine: { id: 'mac-1', label: 'Laptop' } })
  const html = await (await fetch(`${base}/`, { headers: { cookie } })).text()
  assert.equal((html.match(/data-push hidden/g) || []).length, 2)
  assert.match(html, /<div class="push" data-push hidden[^]*<\/nav>/)
  assert.match(html, /<div class="only-narrow"><div class="push" data-push/)
  assert.match(html, /action="\.\/unpair"/)
  assert.match(html, /register\('\.\/sw\.js'/)
  assert.match(html, /add this page to your Home Screen/)
  // Permission is asked inside the click handler and nowhere else.
  const script = html.slice(html.indexOf("var blocks = [].slice"))
  const ask = script.indexOf('requestPermission')
  assert.ok(ask > script.indexOf("addEventListener('click'"), 'requestPermission sits inside the press handler')
  assert.equal(script.split('requestPermission').length, 2, 'asked in one place only')
})

test('the toggle script parses as JavaScript', () => {
  const html = renderRelayPage({ snapshots: [{ model: modelWith([{ spec: 'feat-a', group: 'running', sentence: 'x' }]), machine: { id: 'm', label: 'M' }, receivedAt: new Date().toISOString() }] })
  const m = html.match(/<script>(\(function \(\) \{\n {2}var blocks[^]*?)<\/script>/)
  assert.ok(m, 'the push script is on the page')
  assert.doesNotThrow(() => new Function(m[1]))
})
