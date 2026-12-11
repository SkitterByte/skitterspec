'use strict'

// feat-hosted-hub-relay-reach-the phase 3: `skitterspec hub relay pair`.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { relayPair, routeFor } = { ...require('../src/hub/command.js'), ...require('../src/hub/server.js') }
const { writeRelayKey } = require('../src/hub/relay-config.js')
const { CODE_ALPHABET } = require('../src/hub/relay-client.js')

// A fixed test value, not a credential.
const HUB_KEY = 'pair-test-key-0123456789'

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-relay-pair-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}
const sink = () => {
  const out = []
  return { say: (s) => out.push(s), text: () => out.join('') }
}

test('pair with no secret, exported or stored, mints nothing, names both, and points at the hub page', async (t) => {
  const dir = tmp(t)
  writeRelayKey(dir, 'url', 'https://relay.example.com')
  let fetched = 0
  const o = sink()
  const code = await relayPair({ say: o.say, stateDir: dir, env: {}, readStored: () => ({ value: null }), fetchImpl: async () => { fetched += 1 } })
  assert.equal(code, 1)
  assert.equal(fetched, 0)
  assert.match(o.text(), /\$SKITTERSPEC_RELAY_SECRET unset, none stored/)
  assert.match(o.text(), /_relay-pair/)
})

test('pair sends only a hash and prints the code', async (t) => {
  const dir = tmp(t)
  writeRelayKey(dir, 'url', 'https://relay.example.com')
  const sent = []
  const o = sink()
  const fetchImpl = async (url, init) => {
    sent.push({ url, init })
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  const code = await relayPair({ say: o.say, stateDir: dir, env: { SKITTERSPEC_RELAY_SECRET: HUB_KEY }, fetchImpl })
  assert.equal(code, 0)
  const printed = o.text().match(/\n {4}([A-Z0-9]{8})\n/)[1]
  for (const ch of printed) assert.ok(CODE_ALPHABET.includes(ch))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].url, 'https://relay.example.com/api/pairing-codes')
  assert.equal(sent[0].init.headers.authorization, `Bearer ${HUB_KEY}`)
  const body = JSON.parse(sent[0].init.body)
  assert.match(body.hash, /^[0-9a-f]{64}$/)
  assert.ok(!sent[0].init.body.includes(printed), 'the code itself was sent')
  assert.match(o.text(), /https:\/\/relay\.example\.com\/pair/)
})

test('pair with no relay configured says so', async (t) => {
  const o = sink()
  assert.equal(await relayPair({ say: o.say, stateDir: tmp(t), env: {}, readStored: () => ({ value: null }) }), 1)
  assert.match(o.text(), /not configured/)
})

test("the hub's relay-pair route is a page on GET and a write on POST only", () => {
  const tok = '0123456789abcdef0123456789abcdef'
  assert.equal(routeFor(`/${tok}/_relay-pair`, { token: tok, method: 'GET' }).kind, 'relay-pair-page')
  assert.equal(routeFor(`/${tok}/_relay-pair`, { token: tok, method: 'POST' }).kind, 'relay-pair')
  assert.equal(routeFor(`/${tok}/_relay-pair`, { token: tok, method: 'PUT' }).kind, 'method')
})
