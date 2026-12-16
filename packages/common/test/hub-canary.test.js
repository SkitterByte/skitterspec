'use strict'

// The canary on the hub, in the release plan and on a schedule
// (feat-run-canary phase 3). The scheduler runs on a fake clock; nothing
// here starts a real canary.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const hc = require('../src/hub/canary.js')
const { canaryHtml } = require('../src/hub/page.js')
const { writeResult } = require('../src/canary.js')
const { loadEnvConfig, collectUnknownKeys } = require('../src/env/config.js')

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hub-canary-')))
const H = 3_600_000
const NOW = new Date('2026-06-01T12:00:00.000Z')
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()

function project(every) {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  if (every !== undefined) fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), typeof every === 'string' && every.startsWith('{') ? every : JSON.stringify({ hub: { canary: { every } } }))
  return dir
}

const result = (over = {}) => ({ version: 1, ok: true, engineVersion: '5.9.0', stub: false, drill: null, scheduled: false, startedAt: ago(3 * H + 60_000), endedAt: ago(3 * H), durationMs: 60_000, states: [], failure: null, ...over })

test('parseEvery: minutes, hours and days, an hour at least', () => {
  assert.strictEqual(hc.parseEvery('24h'), 24 * H)
  assert.strictEqual(hc.parseEvery('90m'), 90 * 60_000)
  assert.strictEqual(hc.parseEvery(' 7d '), 7 * 24 * H)
  for (const bad of ['30m', '0h', '1w', '24', 'h', '', null, 24, '1.5h']) assert.strictEqual(hc.parseEvery(bad), null, String(bad))
})

test('canaryEvery: the shortest interval any project sets wins', () => {
  assert.strictEqual(hc.canaryEvery([project('24h'), project('6h'), project('7d')]), 6 * H)
})

test('canaryEvery stays silent: no key, no config, a bad value, a broken file', () => {
  assert.strictEqual(hc.canaryEvery([]), null)
  assert.strictEqual(hc.canaryEvery([project(), project('{"hub": {"relay": true}}'), project('5m'), project('{not json'), '/nowhere/at/all']), null)
})

test('canaryView: none, an unreadable store, a pass, and which failures are needs', () => {
  const hub = tmp()
  assert.strictEqual(hc.canaryView(hub, { now: NOW }), null)
  assert.strictEqual(hc.canaryView(hub, { now: NOW, read: () => { throw new Error('EACCES') } }), null)
  writeResult(hub, result())
  const v = hc.canaryView(hub, { now: NOW })
  assert.deepStrictEqual([v.ok, v.ageMs, v.version, v.need], [true, 3 * H, '5.9.0', false])
  const fail = { ok: false, failure: { expected: 'phase 2 committed', seen: 'session failed', why: 'the session cannot reach it now' } }
  assert.strictEqual(hc.canaryView(hub, { now: NOW, read: () => ({ result: result({ ...fail, scheduled: true }) }) }).need, true)
  // A run a person started failed in front of them: not asked about again.
  assert.strictEqual(hc.canaryView(hub, { now: NOW, read: () => ({ result: result(fail) }) }).need, false)
})

test('canaryLine: none, a pass, a failure, another version, a stand-in and a drill', () => {
  assert.match(hc.canaryLine(null), /not run on this machine/)
  const v = { ok: true, ageMs: 3 * H, version: '5.9.0' }
  assert.strictEqual(hc.canaryLine(v), 'canary: canary passed 3h ago on 5.9.0')
  assert.strictEqual(hc.canaryLine(v, { version: '5.9.0' }), 'canary: canary passed 3h ago on 5.9.0')
  assert.strictEqual(hc.canaryLine(v, { version: '5.10.0' }), 'canary: not run on 5.10.0 — the last pass was on 5.9.0 3h ago')
  assert.strictEqual(hc.canaryLine({ ...v, ok: false, failure: { expected: 'verdict claimed', why: 'not within 300s' } }), 'canary: canary FAILED 3h ago on 5.9.0: expected verdict claimed (not within 300s)')
  assert.match(hc.canaryLine({ ...v, stub: true }), /canary \(stand-in claude\) passed/)
  assert.match(hc.canaryLine({ ...v, drill: 'host', ageMs: 30_000 }), /the host drill passed just now/)
})

test('scheduler: unset runs nothing, ever', () => {
  let runs = 0
  const s = hc.createCanaryScheduler({ every: () => null, last: () => null, run: async () => runs++ })
  for (let i = 0; i < 5; i++) assert.deepStrictEqual(s.tick(), { ran: false, why: 'no interval is set' })
  assert.strictEqual(runs, 0)
})

test('scheduler: runs when the last result is as old as the interval, and never two at once', async () => {
  let t = NOW.getTime()
  let lastAt = null
  let finish
  let runs = 0
  const s = hc.createCanaryScheduler({
    every: () => 24 * H,
    last: () => (lastAt ? { at: lastAt } : null),
    run: () => (runs++, new Promise((r) => (finish = r))),
    now: () => t,
  })
  assert.strictEqual(s.tick().ran, true, 'no result yet: run')
  assert.deepStrictEqual(s.tick(), { ran: false, why: 'a canary is already running' })
  await new Promise(setImmediate)
  finish()
  await s.settled()
  lastAt = new Date(t).toISOString()
  t += 23 * H
  assert.deepStrictEqual(s.tick(), { ran: false, why: 'the last canary is recent' })
  t += H
  assert.strictEqual(s.tick().ran, true)
  await new Promise(setImmediate)
  finish()
  await s.settled()
  assert.strictEqual(runs, 2)
})

test('scheduler: a run that cannot start is logged and the next tick may try again', async () => {
  const log = []
  const s = hc.createCanaryScheduler({ every: () => H, last: () => null, run: async () => { throw new Error('ENOENT') }, log: (l) => log.push(l) })
  s.tick()
  await s.settled()
  assert.ok(log.some((l) => /could not start: ENOENT/.test(l)))
  assert.strictEqual(s.running(), false)
  assert.strictEqual(s.tick().ran, true)
})

test('page: the canary line; a scheduled failure is drawn as a need and links nothing', () => {
  assert.strictEqual(canaryHtml(null), '')
  assert.match(canaryHtml({ ok: true, ageMs: 3 * H, version: '5.9.0' }), /Canary: canary passed 3h ago on 5\.9\.0/)
  const need = canaryHtml({ ok: false, ageMs: H, version: '5.9.0', need: true, failure: { expected: 'phase 1 committed', why: 'not within 900s' } })
  assert.match(need, /Canary failed\./)
  assert.match(need, /expected phase 1 committed/)
  assert.doesNotMatch(need, /href=/)
  assert.doesNotMatch(canaryHtml({ ok: false, ageMs: H, need: false, failure: { expected: 'x', why: 'y' } }), /Canary failed\./)
})

test('env config: hub.canary.every is read, a bad value is dropped, and neither is an unknown key', () => {
  const good = project('12h')
  assert.strictEqual(loadEnvConfig(good).config.hub.canary.every, '12h')
  const bad = project('5m')
  assert.strictEqual(loadEnvConfig(bad).config.hub.canary.every, null)
  assert.deepStrictEqual(collectUnknownKeys({ hub: { canary: { every: '12h' } } }), [])
  assert.strictEqual(loadEnvConfig(project()).config.hub.canary.every, null)
})
