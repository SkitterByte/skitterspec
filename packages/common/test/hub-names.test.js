'use strict'

/**
 * feat-hub-address, phase 1: `hub url` leads with a name a person can type,
 * and only once that name is proven to point at this machine.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { machineNames, localLabel } = require('../src/hub/names.js')
const { findCli, selfFromCli, MAC_APP_CLI } = require('../src/hub/tailnet.js')
const { hubTiers, formatTiers } = require('../src/hub/server.js')
const { hubCommand } = require('../src/hub/command.js')

const TOKEN = 'a'.repeat(32)
const SETTINGS = { token: TOKEN, port: 7790, host: '0.0.0.0' }
const LAN = '192.168.0.9'
const TAIL = '100.100.1.1'
const isTailnet = (a) => a.startsWith('100.')
const OWN = new Set(['127.0.0.1', LAN, TAIL])

// A fake machine: `scutil` answers with a label, `lookup` with a table, the
// CLI with a status, and reverse DNS with whatever it is given.
function fake({ label = 'Studio', table = {}, cli = null, reversed = null, platform = 'darwin' } = {}) {
  return {
    addresses: [LAN, TAIL],
    isTailnet,
    platform,
    own: OWN,
    hostname: () => 'studio.example.lan',
    run: async (file) => (file === 'scutil' ? { ok: label !== null, stdout: `${label}\n` } : { ok: false, stdout: '' }),
    lookup: async (name) => table[name] || null,
    cliSelf: async () => cli,
    reverse: async () => reversed,
    timeoutMs: 500,
  }
}

test('a proven .local name and MagicDNS name both come back', async () => {
  const names = await machineNames(
    fake({ table: { 'Studio.local': [LAN, 'fe80::1'], 'studio.tail1.ts.net': [TAIL] }, cli: { name: 'studio.tail1.ts.net', ips: [TAIL] } }),
  )
  assert.deepStrictEqual(names, { lan: 'Studio.local', tailnet: 'studio.tail1.ts.net' })
})

test('a name that does not resolve stays silent', async () => {
  const names = await machineNames(fake({ table: {} , cli: { name: 'studio.tail1.ts.net', ips: [TAIL] } }))
  assert.deepStrictEqual(names, { lan: null, tailnet: null })
})

test('a .local name answered by another machine is refused', async () => {
  const names = await machineNames(fake({ table: { 'Studio.local': ['192.168.0.77'] } }))
  assert.strictEqual(names.lan, null)
})

test('a MagicDNS name that looks up to another address is refused', async () => {
  const names = await machineNames(fake({ table: { 'studio.tail1.ts.net': ['100.100.9.9'] }, cli: { name: 'studio.tail1.ts.net', ips: [TAIL] } }))
  assert.strictEqual(names.tailnet, null)
})

test('without the CLI, the reverse lookup through MagicDNS supplies the name', async () => {
  const names = await machineNames(fake({ table: { 'studio.tail1.ts.net': [TAIL] }, reversed: ['studio.tail1.ts.net.'] }))
  assert.strictEqual(names.tailnet, 'studio.tail1.ts.net')
})

test('no tailnet address means no tailnet name, and nothing is asked', async () => {
  let asked = false
  const f = fake({ cli: { name: 'x.ts.net', ips: [] } })
  f.addresses = [LAN]
  f.cliSelf = async () => {
    asked = true
    return null
  }
  const names = await machineNames(f)
  assert.strictEqual(names.tailnet, null)
  assert.strictEqual(asked, false)
})

test('a lookup that never answers is cannot-tell, and resolves to no name', async () => {
  const f = fake()
  f.lookup = () => new Promise(() => {})
  f.timeoutMs = 50
  const names = await machineNames(f)
  assert.deepStrictEqual(names, { lan: null, tailnet: null })
})

test('off macOS the label is the hostname\'s first part', async () => {
  assert.strictEqual(await localLabel({ platform: 'linux', run: async () => ({ ok: false }), hostname: () => 'box.example.lan' }), 'box')
  assert.strictEqual(await localLabel({ platform: 'linux', run: async () => ({ ok: false }), hostname: () => 'not a label' }), null)
})

test('hubTiers leads the tailnet with its name, and the network with its IP', () => {
  const tiers = hubTiers({ settings: SETTINGS, addresses: [LAN, TAIL], isTailnet, names: { lan: 'Studio.local', tailnet: 'studio.tail1.ts.net' } })
  // Chrome on Android cannot resolve `.local`, so it never leads.
  assert.strictEqual(tiers[1].url, `http://${LAN}:7790/${TOKEN}/`)
  assert.deepStrictEqual(tiers[1].alternates, [{ url: `http://Studio.local:7790/${TOKEN}/`, label: 'Apple devices' }])
  assert.strictEqual(tiers[2].url, `http://studio.tail1.ts.net:7790/${TOKEN}/`)
  assert.deepStrictEqual(tiers[2].alternates, [{ url: `http://${TAIL}:7790/${TOKEN}/`, label: 'tailnet' }])
  const lines = formatTiers(tiers)
  assert.strictEqual(lines.length, 5)
  assert.match(lines[2], /^ {4}also: {2}http:\/\/Studio\.local:7790\/.*\(Apple devices\)$/)
  assert.match(lines[4], /\(tailnet\)$/)
})

test('with no names the tiers are what they always were', () => {
  const plain = hubTiers({ settings: SETTINGS, addresses: [LAN, TAIL], isTailnet })
  const none = hubTiers({ settings: SETTINGS, addresses: [LAN, TAIL], isTailnet, names: { lan: null, tailnet: null } })
  assert.deepStrictEqual(none, plain)
  assert.ok(plain.every((t) => !t.alternates))
})

test('hub url --json carries the names and their alternates', async () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-names-'))
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(SETTINGS))
  let text = ''
  const out = { write: (s) => (text += s) }
  const code = await hubCommand(['url', '--json', '--state-dir', dir], {
    out,
    addresses: [LAN, TAIL],
    isTailnet,
    env: {},
    resolveNames: async () => ({ lan: 'Studio.local', tailnet: null }),
  })
  assert.strictEqual(code, 0)
  const tiers = JSON.parse(text).tiers
  assert.strictEqual(tiers[1].url, `http://${LAN}:7790/${TOKEN}/`)
  assert.strictEqual(tiers[1].alternates[0].url, `http://Studio.local:7790/${TOKEN}/`)
  assert.strictEqual(tiers[2].url, `http://${TAIL}:7790/${TOKEN}/`)
})

test('a resolver that throws costs the names, never the command', async () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-names-'))
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(SETTINGS))
  let text = ''
  const code = await hubCommand(['url', '--state-dir', dir], {
    out: { write: (s) => (text += s) },
    addresses: [LAN],
    isTailnet,
    env: {},
    resolveNames: async () => {
      throw new Error('boom')
    },
  })
  assert.strictEqual(code, 0)
  assert.match(text, /network: http:\/\/192\.168\.0\.9:7790\//)
})

test('the CLI is found on PATH, else inside the macOS app, else not at all', () => {
  const path = require('node:path')
  const onPath = path.join('/opt/bin', 'tailscale')
  assert.strictEqual(findCli({ env: { PATH: '/opt/bin' }, platform: 'darwin', exists: (p) => p === onPath }), onPath)
  assert.strictEqual(findCli({ env: { PATH: '/opt/bin' }, platform: 'darwin', exists: (p) => p === MAC_APP_CLI }), MAC_APP_CLI)
  assert.strictEqual(findCli({ env: { PATH: '/opt/bin' }, platform: 'linux', exists: (p) => p === MAC_APP_CLI }), null)
})

test('a CLI that says something unreadable gives no name', async () => {
  assert.strictEqual(await selfFromCli({ cli: '/x', run: async () => ({ ok: true, stdout: 'not json' }) }), null)
  assert.strictEqual(await selfFromCli({ cli: '/x', run: async () => ({ ok: true, stdout: '{"Self":{}}' }) }), null)
  assert.deepStrictEqual(
    await selfFromCli({ cli: '/x', run: async () => ({ ok: true, stdout: '{"Self":{"DNSName":"a.b.ts.net.","TailscaleIPs":["100.1.2.3"]}}' }) }),
    { name: 'a.b.ts.net', ips: ['100.1.2.3'] },
  )
  assert.strictEqual(await selfFromCli({ cli: null }), null)
})
