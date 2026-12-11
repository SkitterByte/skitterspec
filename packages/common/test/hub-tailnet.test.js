'use strict'

/**
 * feat-hub-address, phase 4: `hub tailnet on|off|status` serves the hub at
 * the tailnet's HTTPS address through `tailscale serve`, and `hub url` leads
 * with that link once it is proven on. Every test drives a FAKE CLI: no test
 * touches this machine's real Tailscale.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { serveHandlers, isDoor, serveStatus, serveOn, serveOff } = require('../src/hub/tailnet.js')
const { hubCommand } = require('../src/hub/command.js')
const { ensureHubSettings, hubTiers, phoneLink } = require('../src/hub/server.js')

const NAME = 'mac.tail0.ts.net'
const DOOR = 7791

/** A serve config as `tailscale serve status --json` prints it. */
function config(handlers) {
  const TCP = {}
  const Web = {}
  for (const h of handlers) {
    TCP[String(h.port)] = { HTTPS: true }
    const key = `${NAME}:${h.port}`
    Web[key] = Web[key] || { Handlers: {} }
    Web[key].Handlers[h.path] = { Proxy: h.proxy }
  }
  return handlers.length ? { TCP, Web } : {}
}

/**
 * A fake CLI holding a serve config. `serve --bg --https=P <target>` sets
 * P's `/`; `serve --https=P off` drops port P; `--set-path=/ off` drops only
 * `/`. `refuse` makes every change fail with those words.
 */
function fakeCli(initial = [], { refuse = null, status = null } = {}) {
  let handlers = initial.slice()
  const calls = []
  const run = async (file, args) => {
    calls.push(args)
    if (args[0] === 'serve' && args[1] === 'status') {
      if (status) return status
      return { ok: true, stdout: JSON.stringify(config(handlers)), stderr: '' }
    }
    if (refuse) return { ok: false, stdout: '', stderr: refuse }
    const port = Number((args.find((a) => a.startsWith('--https=')) || '').slice(8))
    if (args[args.length - 1] === 'off') {
      handlers = args.includes('--set-path=/') ? handlers.filter((h) => !(h.port === port && h.path === '/')) : handlers.filter((h) => h.port !== port)
    } else {
      handlers = handlers.filter((h) => !(h.port === port && h.path === '/')).concat({ port, path: '/', proxy: args[args.length - 1] })
    }
    return { ok: true, stdout: '', stderr: '' }
  }
  return { cli: '/fake/tailscale', run, calls, handlers: () => handlers }
}

const changes = (fake) => fake.calls.filter((a) => a[1] !== 'status')

test('serveHandlers reads a real-shaped config; `{}` is nothing served, junk is null', () => {
  const list = serveHandlers(JSON.stringify(config([{ port: 443, path: '/', proxy: 'http://127.0.0.1:5173' }, { port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765' }])))
  assert.deepStrictEqual(list, [
    { host: NAME, port: 443, path: '/', proxy: 'http://127.0.0.1:5173', https: true },
    { host: NAME, port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765', https: true },
  ])
  assert.deepStrictEqual(serveHandlers('{}'), [])
  assert.deepStrictEqual(serveHandlers(''), [])
  assert.strictEqual(serveHandlers('not json'), null)
  assert.strictEqual(serveHandlers('[1]'), null)
  assert.strictEqual(isDoor('http://127.0.0.1:7791', DOOR), true)
  assert.strictEqual(isDoor('http://localhost:7791/', DOOR), true)
  assert.strictEqual(isDoor('http://127.0.0.1:7790', DOOR), false, 'the main port is not the door')
  assert.strictEqual(isDoor('http://192.168.0.9:7791', DOOR), false)
})

test('no CLI: nothing runs, and the command says how to get Tailscale and exits 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tailnet-'))
  try {
    const calls = []
    let text = ''
    const code = await hubCommand(['tailnet', 'on', '--state-dir', dir], { out: { write: (s) => (text += s) }, env: {}, tailscale: { cli: null, run: async (...a) => (calls.push(a), { ok: true }) } })
    assert.strictEqual(code, 0)
    assert.match(text, /Tailscale is not installed, so nothing changed/)
    assert.deepStrictEqual(calls, [])
    assert.deepStrictEqual(fs.readdirSync(dir), [], 'not even the settings were written')
    assert.strictEqual((await serveStatus(DOOR, { cli: null })).state, 'cannot-tell')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('on runs the exact argv, aimed at the tailnet door, and proves it took', async () => {
  const fake = fakeCli()
  const r = await serveOn(DOOR, fake)
  assert.deepStrictEqual(changes(fake), [['serve', '--bg', '--https=443', 'http://127.0.0.1:7791']])
  assert.deepStrictEqual(r, { ok: true, changed: true, url: `https://${NAME}/` })
  const again = await serveOn(DOOR, fake)
  assert.strictEqual(again.already, true)
  assert.strictEqual(changes(fake).length, 1, 'already on runs nothing')
})

test('on leaves a port whose / someone else serves alone, and --https-port goes beside it', async () => {
  const mine = [{ port: 443, path: '/', proxy: 'http://127.0.0.1:5173' }, { port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765' }]
  const fake = fakeCli(mine)
  const r = await serveOn(DOOR, fake)
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.changed, false)
  assert.deepStrictEqual(r.held, { port: 443, proxy: 'http://127.0.0.1:5173' })
  assert.deepStrictEqual(changes(fake), [], 'nothing ran')
  const beside = await serveOn(DOOR, { ...fake, httpsPort: 8443 })
  assert.strictEqual(beside.url, `https://${NAME}:8443/`)
  assert.deepStrictEqual(fake.handlers().slice(0, 2), mine, 'the other handlers are untouched')
})

test('on beside a handler at another path takes / and keeps that handler', async () => {
  const fake = fakeCli([{ port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765' }])
  const r = await serveOn(DOOR, fake)
  assert.strictEqual(r.ok, true)
  assert.ok(fake.handlers().some((h) => h.path === '/apk'))
})

test('the certificate refusal is relayed in Tailscale\'s words with the admin link', async () => {
  const words = 'Error: HTTPS certificates are not enabled for this tailnet'
  const fake = fakeCli([], { refuse: words })
  const r = await serveOn(DOOR, fake)
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.why, words)
  assert.match(r.hint, /login\.tailscale\.com\/admin\/dns/)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tailnet-'))
  try {
    let text = ''
    const code = await hubCommand(['tailnet', 'on', '--state-dir', dir], { out: { write: (s) => (text += s) }, env: {}, tailscale: fakeCli([], { refuse: words }) })
    assert.strictEqual(code, 1)
    assert.ok(text.includes(words), text)
    assert.match(text, /admin\/dns/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('status: a serve aimed at another port does not count as on', async () => {
  const fake = fakeCli([{ port: 443, path: '/', proxy: 'http://127.0.0.1:7790' }])
  assert.strictEqual((await serveStatus(DOOR, fake)).state, 'off')
  const atPath = fakeCli([{ port: 443, path: '/hub', proxy: 'http://127.0.0.1:7791' }])
  assert.strictEqual((await serveStatus(DOOR, atPath)).state, 'off', 'only / counts')
})

test('status that cannot tell: a failing CLI and unreadable output are cannot-tell, never off', async () => {
  const failing = fakeCli([], { status: { ok: false, stdout: '', stderr: 'tailscaled is not running' } })
  assert.deepStrictEqual(await serveStatus(DOOR, failing), { state: 'cannot-tell', why: 'tailscaled is not running' })
  const junk = fakeCli([], { status: { ok: true, stdout: '<html>', stderr: '' } })
  assert.strictEqual((await serveStatus(DOOR, junk)).state, 'cannot-tell')
  const r = await serveOn(DOOR, failing)
  assert.strictEqual(r.changed, false)
  assert.deepStrictEqual(changes(failing), [], 'on changes nothing it cannot read')
})

test('off removes only the hub\'s handler; alone on its port, the port goes', async () => {
  const shared = fakeCli([{ port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765' }, { port: 443, path: '/', proxy: 'http://127.0.0.1:7791' }])
  const r = await serveOff(DOOR, shared)
  assert.deepStrictEqual(changes(shared), [['serve', '--https=443', '--set-path=/', 'off']])
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.kept, true)
  assert.deepStrictEqual(shared.handlers(), [{ port: 443, path: '/apk', proxy: 'http://127.0.0.1:8765' }])
  const alone = fakeCli([{ port: 8443, path: '/', proxy: 'http://127.0.0.1:7791' }])
  await serveOff(DOOR, alone)
  assert.deepStrictEqual(changes(alone), [['serve', '--https=8443', 'off']])
})

test('stays silent: off with someone else on / runs nothing', async () => {
  const fake = fakeCli([{ port: 443, path: '/', proxy: 'http://127.0.0.1:5173' }])
  const r = await serveOff(DOOR, fake)
  assert.deepStrictEqual(r, { ok: true, changed: false })
  assert.deepStrictEqual(changes(fake), [])
})

test('hubTiers: tailnet HTTPS leads only when proven on, even with the hub on loopback', () => {
  const settings = { token: 'a'.repeat(32), port: 7790, host: '0.0.0.0', tailnetPort: DOOR }
  const on = { state: 'on', url: `https://${NAME}/` }
  const tiers = hubTiers({ settings, addresses: ['192.168.0.9'], tailnetHttps: on })
  assert.deepStrictEqual(tiers[0], { tier: 'tailnet-https', url: `https://${NAME}/${settings.token}/`, label: 'tailnet HTTPS' })
  assert.strictEqual(phoneLink(tiers), `https://${NAME}/${settings.token}/`)
  const loop = hubTiers({ settings: { ...settings, host: '127.0.0.1' }, tailnetHttps: on })
  assert.strictEqual(loop[0].tier, 'tailnet-https')
  for (const st of [null, { state: 'off' }, { state: 'cannot-tell', why: 'x' }]) {
    const plain = hubTiers({ settings, addresses: ['192.168.0.9'], tailnetHttps: st })
    assert.deepStrictEqual(plain, hubTiers({ settings, addresses: ['192.168.0.9'] }), `${JSON.stringify(st)} leaves the tiers unchanged`)
  }
})

test('hub url: a serve status that cannot tell leaves the output unchanged; on puts the link first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-tailnet-'))
  try {
    ensureHubSettings(dir, {})
    const url = async (resolveServe) => {
      let text = ''
      await hubCommand(['url', '--state-dir', dir], { out: { write: (s) => (text += s) }, addresses: ['192.168.0.9'], env: {}, resolveServe })
      return text
    }
    const plain = await url(null)
    assert.strictEqual(await url(async () => ({ state: 'cannot-tell', why: 'x' })), plain)
    assert.strictEqual(await url(async () => { throw new Error('boom') }), plain)
    const on = await url(async (s) => ({ state: 'on', url: `https://${NAME}/`, seen: s.tailnetPort }))
    assert.match(on.split('\n')[1], new RegExp(`^  tailnet-https: https://${NAME.replace(/\./g, '\\.')}/[0-9a-f]{32}/ \\(tailnet HTTPS\\)$`))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
