'use strict'

// feat-review-link-pairs phase 1: a review link carries a code, and the
// browser that opens it may answer THAT spec's review from another device
// without being paired at the machine. Nothing else is granted.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const grant = require('../src/env/grant.js')
const pairing = require('../src/host/pairing.js')
const { createReviewServer, startReviewServer } = require('../src/env/serve.js')

const PAGE = 'a'.repeat(12) // a made-up review page path segment
const PHONE = '100.64.0.7' // a tailnet address: not this machine
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'review-grant-'))
const outOf = (dir, spec) => path.join(dir, 'reviews', `${spec}.html`)

function request(port, { method = 'GET', url, body = '', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { 'content-length': Buffer.byteLength(body), ...headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

// A server whose grant hook is the real module over a scratch folder, as
// `serverHooks` wires it. Every request arrives from `from`.
async function server(dir, from = PHONE) {
  const got = []
  const s = createReviewServer({
    token: PAGE,
    pairsDir: path.join(dir, 'hub'),
    addressOf: () => from,
    resolveEntries: () => [{ name: 'feat-x' }, { name: 'feat-y' }],
    render: () => '<html>page</html>',
    receive: (spec, pass) => (got.push(['verdict', spec, pass]), { code: '123456' }),
    answer: (spec, body) => (got.push(['answer', spec, body]), { code: '654321', id: 'q1' }),
    step: (spec, body) => (got.push(['step', spec, body]), { phase: 1, step: 1 }),
    reply: (spec, body) => (got.push(['reply', spec, body]), { code: '777777' }),
    runMode: (spec, body) => (got.push(['runmode', spec, body]), { ok: true }),
    grant: {
      redeem: (spec, code) => {
        const r = grant.redeemGrant(outOf(dir, spec), spec, code)
        return r.ok ? r.token : null
      },
      allows: (spec, cookie) => grant.grantAllows(outOf(dir, spec), spec, cookie),
    },
  })
  const { port } = await startReviewServer(s, { port: 0, host: '127.0.0.1' })
  return { s, port, got }
}

const cookieOf = (res) => String((res.headers['set-cookie'] || [])[0] || '').split(';')[0]
const json = { 'content-type': 'application/json' }

/* ---- the store ----------------------------------------------------------- */

test('grant: one live code per spec, reused until it lapses or is revoked', () => {
  const dir = tmp()
  try {
    const out = outOf(dir, 'feat-x')
    const a = grant.ensureGrant(out, 'feat-x', 1000)
    assert.strictEqual(a.minted, true)
    assert.match(a.code, /^[0-9a-f]{32}$/)
    assert.deepStrictEqual(grant.ensureGrant(out, 'feat-x', 2000), { code: a.code, minted: false })
    // Windows has no POSIX modes to assert.
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(grant.grantPath(out)).mode & 0o777, 0o600)
    // Lapsed: a new one.
    const b = grant.ensureGrant(out, 'feat-x', 1000 + grant.GRANT_TTL_MS + 1)
    assert.strictEqual(b.minted, true)
    assert.notStrictEqual(b.code, a.code)
    assert.strictEqual(grant.revokeGrant(out), true)
    assert.strictEqual(grant.revokeGrant(out), false, 'nothing left to revoke')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('grant: the device token is stored hashed, never as sent', () => {
  const dir = tmp()
  try {
    const out = outOf(dir, 'feat-x')
    const { code } = grant.ensureGrant(out, 'feat-x')
    const { token } = grant.redeemGrant(out, 'feat-x', code)
    assert.ok(!fs.readFileSync(grant.grantPath(out), 'utf8').includes(token))
    assert.strictEqual(grant.grantAllows(out, 'feat-x', grant.grantCookie('feat-x', token).split(';')[0]), true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: a wrong code, a lapsed grant, another spec’s cookie and a corrupt store grant nothing', () => {
  const dir = tmp()
  try {
    const out = outOf(dir, 'feat-x')
    const { code } = grant.ensureGrant(out, 'feat-x', 1000)
    assert.deepStrictEqual(grant.redeemGrant(out, 'feat-x', 'f'.repeat(32), 2000), { ok: false })
    assert.deepStrictEqual(grant.redeemGrant(out, 'feat-x', undefined, 2000), { ok: false })
    assert.deepStrictEqual(grant.redeemGrant(out, 'feat-x', code, 1000 + grant.GRANT_TTL_MS), { ok: false }, 'lapsed')
    const { token } = grant.redeemGrant(out, 'feat-x', code, 2000)
    const cookie = grant.grantCookie('feat-x', token).split(';')[0]
    assert.strictEqual(grant.grantAllows(out, 'feat-x', cookie, 1000 + grant.GRANT_TTL_MS), false, 'lapsed')
    // The same token under another spec's name, and against another spec's store.
    assert.strictEqual(grant.grantAllows(outOf(dir, 'feat-y'), 'feat-y', cookie, 2000), false)
    assert.strictEqual(grant.grantAllows(out, 'feat-y', `${grant.cookieName('feat-y')}=${token}`, 2000), false)
    fs.writeFileSync(grant.grantPath(out), '{ not json')
    assert.deepStrictEqual(grant.readGrant(out), { grant: null, corrupt: true })
    assert.strictEqual(grant.grantAllows(out, 'feat-x', cookie, 2000), false)
    assert.deepStrictEqual(grant.redeemGrant(out, 'feat-x', code, 2000), { ok: false })
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('links: only the tiers that leave the machine carry the code', () => {
  const tiers = [
    { tier: 'local', url: 'http://127.0.0.1:7760/t/feat-x' },
    { tier: 'network', url: 'http://192.168.0.2:7760/t/feat-x', alternates: [{ url: 'http://10.0.0.2:7760/t/feat-x' }] },
    { tier: 'remote', url: 'http://100.64.0.1:7760/t/feat-x?branch=1', label: 'tailnet' },
    { tier: 'remote', unavailable: true, note: 'no tailnet address on this machine' },
  ]
  const out = grant.tiersWithCode(tiers, 'c0de')
  assert.strictEqual(out[0].url, tiers[0].url)
  assert.strictEqual(out[1].url, 'http://192.168.0.2:7760/t/feat-x?pair=c0de')
  assert.strictEqual(out[1].alternates[0].url, 'http://10.0.0.2:7760/t/feat-x?pair=c0de')
  assert.strictEqual(out[2].url, 'http://100.64.0.1:7760/t/feat-x?branch=1&pair=c0de')
  assert.deepStrictEqual(out[3], tiers[3])
  assert.strictEqual(grant.tiersWithCode(tiers, null), tiers, 'no code, no change')
})

/* ---- the server ---------------------------------------------------------- */

test('a granted browser answers its own spec and no other', async () => {
  const dir = tmp()
  const { s, port, got } = await server(dir)
  try {
    const { code } = grant.ensureGrant(outOf(dir, 'feat-x'), 'feat-x')
    // Before opening the link: refused, as any unpaired device is.
    const before = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{}', headers: json })
    assert.strictEqual(before.status, 403)
    assert.strictEqual(before.body, pairing.NOT_PAIRED)

    const open = await request(port, { url: `/${PAGE}/feat-x?pair=${code}` })
    assert.strictEqual(open.status, 303)
    const cookie = cookieOf(open)
    assert.match(String(open.headers['set-cookie'][0]), /HttpOnly; SameSite=Lax$/)

    for (const [url, kind] of [[`/${PAGE}/feat-x`, 'verdict'], [`/${PAGE}/feat-x/answer`, 'answer'], [`/${PAGE}/feat-x/step`, 'step'], [`/${PAGE}/feat-x/reply`, 'reply']]) {
      const r = await request(port, { method: 'POST', url, body: '{}', headers: { ...json, cookie } })
      assert.strictEqual(r.status, 200, kind)
    }
    assert.deepStrictEqual(got.map((g) => g.slice(0, 2)), [['verdict', 'feat-x'], ['answer', 'feat-x'], ['step', 'feat-x'], ['reply', 'feat-x']])

    const other = await request(port, { method: 'POST', url: `/${PAGE}/feat-y`, body: '{}', headers: { ...json, cookie } })
    assert.strictEqual(other.status, 403)
    assert.strictEqual(got.length, 4, 'nothing reached feat-y')
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the grant never switches a run’s mode', async () => {
  const dir = tmp()
  const { s, port, got } = await server(dir)
  try {
    const { code } = grant.ensureGrant(outOf(dir, 'feat-x'), 'feat-x')
    const cookie = cookieOf(await request(port, { url: `/${PAGE}/feat-x?pair=${code}` }))
    const r = await request(port, { method: 'POST', url: `/${PAGE}/feat-x/run/mode`, body: '{"mode":"auto"}', headers: { ...json, cookie } })
    assert.strictEqual(r.status, 403)
    assert.deepStrictEqual(got, [])
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('the code leaves the address bar, and the rest of the query stays', async () => {
  const dir = tmp()
  const { s, port } = await server(dir)
  try {
    const { code } = grant.ensureGrant(outOf(dir, 'feat-x'), 'feat-x')
    const a = await request(port, { url: `/${PAGE}/feat-x?pair=${code}` })
    assert.strictEqual(a.headers.location, `/${PAGE}/feat-x`)
    const b = await request(port, { url: `/${PAGE}/feat-x?branch=1&pair=${code}` })
    assert.strictEqual(b.headers.location, `/${PAGE}/feat-x?branch=1`)
    // Two browsers may open one link: each gets its own token.
    assert.notStrictEqual(cookieOf(a), cookieOf(b))
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: a wrong code still opens the page to read, with no cookie and no word about why', async () => {
  const dir = tmp()
  const { s, port } = await server(dir)
  try {
    grant.ensureGrant(outOf(dir, 'feat-x'), 'feat-x')
    for (const url of [`/${PAGE}/feat-x?pair=${'0'.repeat(32)}`, `/${PAGE}/feat-y?pair=${'0'.repeat(32)}`, `/${PAGE}/feat-x?pair=`]) {
      const r = await request(port, { url })
      assert.strictEqual(r.status, 303, url)
      assert.strictEqual(r.headers['set-cookie'], undefined, url)
      assert.strictEqual(r.body, '')
      const page = await request(port, { url: r.headers.location })
      assert.strictEqual(page.status, 200)
    }
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a revoked grant stops admitting the browser it paired', async () => {
  const dir = tmp()
  const { s, port, got } = await server(dir)
  try {
    const out = outOf(dir, 'feat-x')
    const { code } = grant.ensureGrant(out, 'feat-x')
    const cookie = cookieOf(await request(port, { url: `/${PAGE}/feat-x?pair=${code}` }))
    grant.revokeGrant(out)
    const r = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{}', headers: { ...json, cookie } })
    assert.strictEqual(r.status, 403)
    // A new grant for the same spec does not revive the old browser.
    grant.ensureGrant(out, 'feat-x')
    const again = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{}', headers: { ...json, cookie } })
    assert.strictEqual(again.status, 403)
    assert.deepStrictEqual(got, [])
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: this machine and a paired device write as before, with no grant anywhere', async () => {
  const dir = tmp()
  const local = await server(dir, '127.0.0.1')
  const remote = await server(dir, PHONE)
  try {
    const a = await request(local.port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{}', headers: json })
    assert.strictEqual(a.status, 200)
    const m = pairing.mintPairing(path.join(dir, 'hub'), 'phone')
    const device = pairing.redeem(path.join(dir, 'hub'), m.code).token
    const b = await request(remote.port, { method: 'POST', url: `/${PAGE}/feat-x/run/mode`, body: '{"mode":"auto"}', headers: { ...json, cookie: `${pairing.COOKIE}=${device}` } })
    assert.notStrictEqual(b.status, 403, 'a paired device still reaches the run-mode route')
  } finally {
    local.s.close()
    remote.s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('STAYS SILENT: a server built without the hook redirects, grants nothing, and refuses as before', async () => {
  const dir = tmp()
  const s = createReviewServer({ token: PAGE, pairsDir: dir, addressOf: () => PHONE, resolveEntries: () => [{ name: 'feat-x' }], render: () => '<html>page</html>', receive: () => ({ code: '1' }) })
  const { port } = await startReviewServer(s, { port: 0, host: '127.0.0.1' })
  try {
    const open = await request(port, { url: `/${PAGE}/feat-x?pair=abc` })
    assert.strictEqual(open.status, 303)
    assert.strictEqual(open.headers['set-cookie'], undefined)
    const r = await request(port, { method: 'POST', url: `/${PAGE}/feat-x`, body: '{}', headers: json })
    assert.strictEqual(r.status, 403)
  } finally {
    s.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
