'use strict'

/**
 * feat-hub-is-the-door phase 2: the pages other than a spec's review — an
 * epic's page, its members' links, the day's recap and the re-shown banner —
 * hand out hub addresses from the same resolver, and fall back with a reason.
 *
 * A "running hub" here is a real hub state folder whose pid file names this
 * test's own process, so `upDeps().hub` reads it as running and asks its
 * settings for the tiers. Nothing is started.
 */

const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const cli = require('../src/cli.js')
const { ensureHubSettings } = require('../src/hub/server.js')

const HUB = 'c'.repeat(32)
let stateDir
const saved = {}

beforeEach(() => {
  stateDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-pages-')))
  for (const k of ['SKITTERSPEC_HUB_DIR', 'SKITTERSPEC_HUB_LINKS']) saved[k] = process.env[k]
  process.env.SKITTERSPEC_HUB_DIR = stateDir
  process.env.SKITTERSPEC_HUB_LINKS = '1'
})

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
  fs.rmSync(stateDir, { recursive: true, force: true })
})

/** A hub on loopback at 7790 that reads as running: this process holds its pid. */
function runningHub() {
  const r = ensureHubSettings(stateDir, { port: 7790, host: '127.0.0.1', mint: () => HUB })
  assert.ok(r.ok !== false, JSON.stringify(r))
  fs.writeFileSync(path.join(stateDir, 'hub.pid'), String(process.pid))
}

const CONFIG = { project: { name: 'alpha' }, review: { allowNetwork: true, pairByLink: true, viaHub: true } }
const UP = { port: 7760, token: 'abcdef123456', loopback: true }

test('an epic page opens through the hub\'s proxy', async () => {
  runningHub()
  const page = await cli.epicPageTiers({ config: CONFIG, dir: process.cwd() }, UP, 'epic-orders')
  assert.strictEqual(page.tiers[0].url, `http://127.0.0.1:7790/${HUB}/p/alpha/epic-orders`)
  assert.ok(page.direct, 'the review server\'s tiers are kept')
  assert.strictEqual(page.direct[0].url, 'http://127.0.0.1:7760/abcdef123456/epic-orders')
})

test('STAYS SILENT: a stopped hub is not started by an epic page, which keeps the review server\'s links and says why', async () => {
  ensureHubSettings(stateDir, { port: 7790, host: '127.0.0.1', mint: () => HUB })
  const page = await cli.epicPageTiers({ config: CONFIG, dir: process.cwd() }, UP, 'epic-orders')
  assert.strictEqual(page.tiers[0].url, 'http://127.0.0.1:7760/abcdef123456/epic-orders')
  assert.match(page.hub, /the hub is not running — these links open the review server/)
  assert.ok(!fs.existsSync(path.join(stateDir, 'hub.log')), 'nothing was started')
})

test('an epic member\'s link opens the hub on that member', async () => {
  runningHub()
  const raw = await cli.hubTiersIfRunning(CONFIG)
  assert.ok(raw, 'the running hub answered')
  assert.strictEqual(cli.hubMemberLink(raw, 'alpha', 'feat-x'), `http://127.0.0.1:7790/${HUB}/?row=alpha%2Ffeat-x`)
})

test('STAYS SILENT: a project with viaHub off, or a hub that is down, gives the members no hub link', async () => {
  runningHub()
  assert.strictEqual(await cli.hubTiersIfRunning({ review: { viaHub: false } }), null)
  fs.rmSync(path.join(stateDir, 'hub.pid'))
  assert.strictEqual(await cli.hubTiersIfRunning(CONFIG), null)
})

test('the day\'s recap opens through the hub\'s proxy, its query kept', async () => {
  runningHub()
  const served = { loopbackUrl: 'http://127.0.0.1:7760/abcdef123456/_tada?on=2026-12-17' }
  const direct = [{ tier: 'local', url: served.loopbackUrl }]
  const r = await cli.hubStackFor(process.cwd(), CONFIG, '_tada', { served, directTiers: direct, path: '_tada?on=2026-12-17' })
  assert.strictEqual(r.tiers[0].url, `http://127.0.0.1:7790/${HUB}/p/alpha/_tada?on=2026-12-17`)
})

test('a re-show repeats the hub stack and never starts the hub', async () => {
  const served = { loopbackUrl: 'http://127.0.0.1:7760/abcdef123456/feat-x' }
  const direct = [{ tier: 'local', url: served.loopbackUrl }]
  let started = 0
  const hub = { status: () => ({ running: false }), start: async () => (started++, { ok: true }), tiers: async () => [] }
  const r = await cli.hubStackFor(process.cwd(), CONFIG, 'feat-x', { served, directTiers: direct, start: false, hub })
  assert.strictEqual(started, 0)
  assert.match(r.why, /the hub is not running/)
  runningHub()
  const shown = await cli.hubStackFor(process.cwd(), CONFIG, 'feat-x', { served, directTiers: direct, start: false })
  assert.strictEqual(shown.tiers[0].url, `http://127.0.0.1:7790/${HUB}/?row=alpha%2Ffeat-x`)
})
