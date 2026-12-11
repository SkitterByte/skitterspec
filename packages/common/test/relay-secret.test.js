'use strict'

// feat-one-command-up phase 3: the relay secret, stored once by a person.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')

const { readSecret, writeSecret, clearSecret, resolveSecret, relaySecretCommand } = require('../src/relay-secret.js')
const { startRelayClient, readRelayStatus } = require('../src/hub/relay-client.js')
const { writeRelayKey } = require('../src/hub/relay-config.js')

// Fixed test values, not credentials.
const STORED = 'stored-test-value-0123456789'
const EXPORTED = 'exported-test-value-0123456789'

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-secret-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  return d
}
const sink = () => {
  const out = []
  return { say: (s) => out.push(s), text: () => out.join('') }
}

test('set with no terminal stores nothing', async (t) => {
  const file = path.join(tmp(t), 'relay-secret')
  const o = sink()
  const code = await relaySecretCommand('set', { say: o.say, file, prompt: async () => ({ ok: false, why: 'no terminal to read it from: run this yourself, in your own terminal' }) })
  assert.equal(code, 1)
  assert.equal(fs.existsSync(file), false)
  assert.match(o.text(), /nothing stored — no terminal/)
})

test('set stores it owner-only; status says stored and never prints it', async (t) => {
  const file = path.join(tmp(t), 'sub', 'relay-secret')
  const o = sink()
  assert.equal(await relaySecretCommand('set', { say: o.say, file, prompt: async () => ({ ok: true, value: STORED }) }), 0)
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  const s = sink()
  await relaySecretCommand('status', { say: s.say, file, env: {} })
  assert.match(s.text(), /stored \(the value is never shown\)/)
  assert.ok(!(o.text() + s.text()).includes(STORED), 'the value was printed')
})

test('a short value is refused and nothing is stored', (t) => {
  const file = path.join(tmp(t), 'relay-secret')
  assert.equal(writeSecret('short', { file }).ok, false)
  assert.equal(fs.existsSync(file), false)
})

test('a stored secret other users can read is refused, not used', { skip: process.platform === 'win32' }, (t) => {
  const file = path.join(tmp(t), 'relay-secret')
  fs.writeFileSync(file, `${STORED}\n`, { mode: 0o644 })
  fs.chmodSync(file, 0o644)
  const r = readSecret({ file })
  assert.equal(r.value, null)
  assert.match(r.why, /readable by other users — run: chmod 600/)
  assert.ok(!r.why.includes(STORED))
})

test('the exported variable wins over the stored secret; the store fills in without it', (t) => {
  const file = path.join(tmp(t), 'relay-secret')
  writeSecret(STORED, { file })
  const read = () => readSecret({ file })
  assert.deepEqual(resolveSecret('MY_VAR', { env: { MY_VAR: EXPORTED }, read }), { value: EXPORTED, from: 'env' })
  assert.deepEqual(resolveSecret('MY_VAR', { env: {}, read }), { value: STORED, from: 'store' })
  clearSecret({ file })
  assert.equal(resolveSecret('MY_VAR', { env: {}, read }).value, null)
})

test('the hub pushes with only the stored secret, and records where it came from, not the value', async (t) => {
  const dir = tmp(t)
  const file = path.join(dir, 'relay-secret')
  writeSecret(STORED, { file })
  const got = []
  const server = http.createServer((req, res) => {
    got.push(req.headers.authorization)
    req.resume()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  writeRelayKey(dir, 'url', `http://127.0.0.1:${server.address().port}`)
  const out = startRelayClient({
    stateDir: dir,
    env: {},
    readStored: () => readSecret({ file }),
    getModel: async () => ({ ok: false }),
    machineOf: () => ({ id: 'mac-1' }),
    heartbeatMs: 60_000,
  })
  t.after(() => out.client && out.client.stop())
  assert.ok(out.client, `did not start: ${out.why}`)
  const until = Date.now() + 2000
  while (!got.length && Date.now() < until) await new Promise((r) => setTimeout(r, 10))
  assert.equal(got[0], `Bearer ${STORED}`)
  let st = null
  while (Date.now() < until) {
    st = readRelayStatus(dir).status
    if (st && st.state === 'ok') break
    await new Promise((r) => setTimeout(r, 10))
  }
  assert.equal(st.secretFrom, 'store')
  assert.ok(!fs.readFileSync(path.join(dir, 'relay-status.json'), 'utf8').includes(STORED), 'the status file holds the value')
})

test('with neither, the hub starts no client and names both places it looked', (t) => {
  const dir = tmp(t)
  writeRelayKey(dir, 'url', 'https://relay.example.com')
  const lines = []
  const out = startRelayClient({ stateDir: dir, env: {}, readStored: () => ({ value: null }), getModel: async () => ({}), log: (l) => lines.push(l), machineOf: () => ({ id: 'm' }) })
  assert.equal(out.client, null)
  assert.match(out.why, /SKITTERSPEC_RELAY_SECRET is not set .* none is stored \(skitterspec relay secret set\)/)
})

test('the secret guard refuses set and clear to Claude, and lets status through', () => {
  const guard = require('../assets/hooks/secret-guard.cjs')
  const judge = guard.judge || guard.judgeBash
  const ask = (command) => judge({ tool_name: 'Bash', tool_input: { command }, cwd: os.tmpdir() })
  const refused = (r) => Boolean(r && (r.why || r.reason || typeof r === 'string'))
  assert.ok(refused(ask('skitterspec relay secret set')))
  assert.ok(refused(ask('node bin/skitterspec.js relay secret clear')))
  assert.ok(!refused(ask('skitterspec relay secret status')))
})
