'use strict'

// feat-one-command-up phase 4: `relay up --local` and `relay down`, with docker
// and tailscale replaced by a recording stub.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { relayUpLocal, relayDown, relaySource } = require('../src/relaycmd.js')

// A fixed test value, not a credential.
const VALUE = 'local-relay-test-value-0123'

/** A stub for `run`: answers by command, and records every call with the env it got. */
function stub(answers = {}) {
  const calls = []
  const run = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, env: opts.env || null })
    const key = `${path.basename(cmd)} ${args[0]}`
    const a = answers[key]
    if (typeof a === 'function') return a(args)
    return a || { code: 0, stdout: '', stderr: '' }
  }
  return { run, calls }
}
const sink = () => {
  const out = []
  return { say: (s) => out.push(s), text: () => out.join('') }
}
const keys = () => {
  const k = {}
  return { k, writeKey: (name, v) => (k[name] = v) }
}
const SOURCE = { context: '/pkg', dockerfile: 'src/relay/Dockerfile' }
const TS = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

test('up --local builds, runs, opens Funnel, points the hub at it and prints the phone address', async () => {
  const s = stub({ 'Tailscale status': { code: 0, stdout: JSON.stringify({ Self: { DNSName: 'mac.tail1.ts.net.' } }) } })
  const o = sink()
  const kv = keys()
  const code = await relayUpLocal({ say: o.say, run: s.run, tailscale: TS, source: SOURCE, writeKey: kv.writeKey, resolveSecret: () => ({ value: VALUE, from: 'store' }), env: {} })
  assert.equal(code, 0, o.text())
  const lines = s.calls.map((c) => `${path.basename(c.cmd)} ${c.args.join(' ')}`)
  assert.ok(lines.includes('docker build -q -f src/relay/Dockerfile -t skitterspec-relay /pkg'))
  assert.ok(lines.includes('docker run -d --restart unless-stopped --name skitterspec-relay -p 127.0.0.1:7792:7792 -v skitterspec-relay:/data -e SKITTERSPEC_RELAY_SECRET skitterspec-relay'))
  assert.ok(lines.includes('Tailscale funnel --bg --https=8443 http://127.0.0.1:7792'))
  assert.deepEqual(kv.k, { url: 'http://127.0.0.1:7792', publicUrl: 'https://mac.tail1.ts.net:8443' })
  assert.match(o.text(), /phone: {9}https:\/\/mac\.tail1\.ts\.net:8443/)
})

test('the secret rides in the environment, never in an argument or the output', async () => {
  const s = stub()
  const o = sink()
  await relayUpLocal({ say: o.say, run: s.run, tailscale: TS, source: SOURCE, writeKey: () => {}, resolveSecret: () => ({ value: VALUE, from: 'env' }), env: {} })
  const runCall = s.calls.find((c) => c.args[0] === 'run')
  assert.equal(runCall.env.SKITTERSPEC_RELAY_SECRET, VALUE)
  for (const c of s.calls) assert.ok(!c.args.join(' ').includes(VALUE), `the value is in the arguments of ${c.cmd}`)
  assert.ok(!o.text().includes(VALUE))
})

test('no secret, no Docker, no Docker daemon, no Tailscale: each says what to do and changes nothing', async () => {
  const cases = [
    { name: 'secret', opts: { resolveSecret: () => ({ value: null }) }, said: /relay secret set in your own terminal first/ },
    { name: 'docker', opts: { run: stub({ 'docker version': { code: null, missing: true } }).run }, said: /Docker is not installed/ },
    { name: 'daemon', opts: { run: stub({ 'docker version': { code: 1, stderr: 'Cannot connect' } }).run }, said: /Docker is not running — start Docker/ },
    { name: 'tailscale', opts: { tailscale: null }, said: /Tailscale is not installed/ },
  ]
  for (const c of cases) {
    const s = stub()
    const o = sink()
    const kv = keys()
    const code = await relayUpLocal({ say: o.say, run: s.run, tailscale: TS, source: SOURCE, writeKey: kv.writeKey, resolveSecret: () => ({ value: VALUE }), env: {}, ...c.opts })
    assert.equal(code, 1, c.name)
    assert.match(o.text(), c.said, c.name)
    assert.match(o.text(), /nothing changed/, c.name)
    assert.deepEqual(kv.k, {}, `${c.name}: relay.url was written`)
    const all = c.opts.run ? [] : s.calls
    assert.ok(!all.some((x) => x.args[0] === 'run' || x.args[0] === 'funnel'), `${c.name}: something was started`)
  }
})

test('Funnel not enabled for the tailnet: Tailscale is quoted and relay.url is left alone', async () => {
  const s = stub({ 'Tailscale funnel': { code: 1, stdout: 'Funnel is not enabled on your tailnet.\nTo enable, visit:\n  https://login.tailscale.com/f/funnel?node=abc' } })
  const o = sink()
  const kv = keys()
  const code = await relayUpLocal({ say: o.say, run: s.run, tailscale: TS, source: SOURCE, writeKey: kv.writeKey, resolveSecret: () => ({ value: VALUE }), env: {} })
  assert.equal(code, 1)
  assert.match(o.text(), /Funnel did not open — Tailscale said:\n {2}Funnel is not enabled/)
  assert.match(o.text(), /login\.tailscale\.com\/f\/funnel/)
  assert.deepEqual(kv.k, {})
})

test('down removes the container, closes Funnel and unsets the address, keeping the volume', async () => {
  const s = stub()
  const o = sink()
  const kv = keys()
  assert.equal(await relayDown({ say: o.say, run: s.run, tailscale: TS, writeKey: kv.writeKey }), 0)
  const lines = s.calls.map((c) => `${path.basename(c.cmd)} ${c.args.join(' ')}`)
  assert.deepEqual(lines, ['docker rm -f skitterspec-relay', 'Tailscale funnel --https=8443 off'])
  assert.ok(!lines.some((l) => /volume rm/.test(l)), 'the volume, and the phone pairing in it, must be kept')
  assert.deepEqual(kv.k, { url: null, publicUrl: null })
  assert.match(o.text(), /its volume and pairings are kept/)
})

test('the relay source is the installed package, else this monorepo, else none', () => {
  // Resolved, as relaySource resolves it: on Windows `/i` gains a drive.
  const pkg = path.resolve('/i', 'node_modules', 'skitterspec')
  const installed = relaySource(path.join(pkg, 'src'), { exists: (p) => p === path.join(pkg, 'src', 'relay', 'Dockerfile') })
  assert.deepEqual(installed, { context: pkg, dockerfile: path.join('src', 'relay', 'Dockerfile') })
  assert.equal(relaySource('/nowhere/src', { exists: () => false }), null)
  // This repo: packages/common/src → the repo root and packages/relay.
  const here = relaySource(path.join(__dirname, '..', 'src'))
  assert.ok(here && fs.existsSync(path.join(here.context, here.dockerfile)))
})

test('every distribution ships the relay, and it loads from there', () => {
  const { DISTS } = require('../../../scripts/build-dist.js')
  const root = path.join(__dirname, '..', '..')
  for (const name of Object.keys(DISTS)) {
    const dir = path.join(root, name, 'src', 'relay')
    if (!fs.existsSync(path.join(root, name, 'src'))) continue // not built in this checkout
    for (const f of ['Dockerfile', 'bin/relay.js', 'src/server.js', 'src/render.js', 'src/store.js', 'src/queue.js']) {
      assert.ok(fs.existsSync(path.join(dir, f)), `${name} lacks src/relay/${f}`)
    }
    const df = fs.readFileSync(path.join(dir, 'Dockerfile'), 'utf8')
    assert.match(df, /^USER node$/m)
    assert.doesNotMatch(df.replace(/^#.*$/gm, ''), /SECRET\s*=/)
  }
})
