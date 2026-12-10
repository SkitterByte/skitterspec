'use strict'

/**
 * Context and plan limits on the hub (feat-hub-context-usage phase 2). A
 * reading is a claim with an age (decision 5), so the half that matters is
 * the one that says less: a stale or missing reading says "cannot tell" in
 * words and draws no ring, and an agent with no snapshot draws no donut.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const { joinAgents } = require('../src/hub/agents.js')
const { readUsage, limitsFrom, joinUsage, levelOf, donutSvg, contextDonut, tokensWords, STALE_MS } = require('../src/hub/usage.js')

const NOW = new Date('2026-12-07T10:42:00')
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const ahead = (ms) => new Date(NOW.getTime() + ms).toISOString()
const MIN = 60_000
const HOUR = 60 * MIN

const WT = path.join(os.tmpdir(), 'acme-wt')

function board(rows) {
  const groups = { needsYou: [], running: [], parked: [], done: [], backlog: [] }
  for (const r of rows) groups[r.group].push({ project: 'acme', repo: '/repo/acme', verb: null, type: null, text: '', sentence: 'A sentence.', ...r })
  return { ok: true, data: { groups, cannotTell: [] } }
}

const ROWS = [{ group: 'running', spec: 'feat-beta', worktree: path.join(WT, 'beta') }]
const beat = (session, extra) => ({ session, name: 'SKS 1', project: 'acme', cwd: path.join(WT, 'beta'), state: 'working', remote: 'unknown', at: ago(MIN), ...extra })
const snap = (session, extra) => ({
  session,
  context: { pct: 34, size: 1_000_000, tokens: 340_000 },
  limits: { fiveHour: { pct: 42, resetsAt: ahead(2 * HOUR) }, sevenDay: { pct: 30, resetsAt: ahead(3 * 24 * HOUR) } },
  at: ago(5 * MIN),
  ...extra,
})

function model(beats, usage) {
  const m = buildModel({ board: board(ROWS), now: NOW })
  joinAgents(m, { ok: true, beats }, NOW)
  joinUsage(m, usage, NOW)
  return m
}

test('a fresh reading gives both windows and the agent its context', () => {
  const m = model([beat('s1')], { ok: true, snaps: [snap('s1')] })
  assert.strictEqual(m.limits.state, 'ok')
  assert.deepStrictEqual(m.limits.fiveHour, { state: 'ok', pct: 42, resetsAt: ahead(2 * HOUR) })
  assert.strictEqual(m.limits.sevenDay.pct, 30)
  assert.strictEqual(m.agents[0].context.pct, 34)
  // The spec row's agent is the same object, so its card draws the ring too.
  assert.strictEqual(m.groups.running[0].agent.context.pct, 34)
  const html = renderHubPage(m, { view: 'now', now: NOW })
  assert.match(html, /aria-label="Plan limits"/)
  assert.match(html, /5h <strong>42%<\/strong>/)
  assert.match(html, /7d <strong>30%<\/strong>/)
  assert.match(html, /aria-label="Context 34% of 1M"/)
})

test('the freshest snapshot with limits is the one read', () => {
  const old = snap('s1', { at: ago(40 * MIN), limits: { fiveHour: { pct: 10, resetsAt: ahead(HOUR) }, sevenDay: null } })
  const fresh = snap('s2', { at: ago(2 * MIN) })
  const noLimits = snap('s3', { at: ago(MIN), limits: null })
  assert.strictEqual(limitsFrom({ ok: true, snaps: [old, noLimits, fresh] }, NOW).fiveHour.pct, 42)
})

test('a stale reading is cannot-tell, in words, with no ring', () => {
  const m = model([beat('s1')], { ok: true, snaps: [snap('s1', { at: ago(STALE_MS + MIN) })] })
  assert.strictEqual(m.limits.state, 'stale')
  const html = renderHubPage(m, { view: 'now', now: NOW })
  assert.match(html, /Plan limits: cannot tell — the last reading is over 2 hours old\./)
  assert.doesNotMatch(html, /limit \d+% used/)
})

test('a window whose reset has passed says so, and the other still shows', () => {
  const s = snap('s1', { limits: { fiveHour: { pct: 95, resetsAt: ago(MIN) }, sevenDay: { pct: 30, resetsAt: ahead(HOUR) } } })
  const m = model([], { ok: true, snaps: [s] })
  assert.strictEqual(m.limits.fiveHour.state, 'reset')
  const html = renderHubPage(m, { view: 'now', now: NOW })
  assert.match(html, /5h: cannot tell — reset at 10:41, no reading since/)
  assert.doesNotMatch(html, /95%/)
  assert.match(html, /7d <strong>30%<\/strong>/)
})

test('no snapshot is cannot-tell, and an agent with none draws no donut', () => {
  const m = model([beat('s1')], { ok: true, snaps: [] })
  assert.strictEqual(m.limits.state, 'none')
  assert.strictEqual(m.agents[0].context, null)
  const html = renderHubPage(m, { view: 'now', now: NOW })
  assert.match(html, /cannot tell — no session in agent mode has reported its limits yet/)
  assert.doesNotMatch(html, /class="donut/)
})

test('an unreadable folder is cannot-tell with its reason, and joins no context', () => {
  const m = model([beat('s1')], { ok: false, why: 'EACCES' })
  assert.strictEqual(m.limits.state, 'unreadable')
  assert.strictEqual(m.agents[0].context, null)
  assert.match(renderHubPage(m, { view: 'agents', now: NOW }), /the usage folder could not be read \(EACCES\)/)
})

test('a 0% or missing context percentage draws nothing', () => {
  assert.strictEqual(contextDonut(null), '')
  assert.strictEqual(contextDonut({ pct: null }), '')
  assert.strictEqual(donutSvg(null), '')
  // 0 is a real reading from the tee (it never writes an untrusted 0): a track, no arc.
  assert.doesNotMatch(donutSvg(0), /stroke-dasharray/)
})

test('a page drawn with no usage joined is the page it always was', () => {
  const m = buildModel({ board: board(ROWS), now: NOW })
  joinAgents(m, { ok: true, beats: [beat('s1')] }, NOW)
  const html = renderHubPage(m, { view: 'now', now: NOW })
  assert.doesNotMatch(html, /Plan limits|class="donut/)
})

test('colour steps: neutral, amber at 60, red at the warn level', () => {
  assert.strictEqual(levelOf(59), 'neutral')
  assert.strictEqual(levelOf(60), 'amber')
  assert.strictEqual(levelOf(79), 'amber')
  assert.strictEqual(levelOf(80), 'red')
  assert.strictEqual(levelOf(50, 50), 'red')
  assert.match(donutSvg(85), /class="donut red"/)
  assert.match(donutSvg(85), /var\(--fail-ink, /)
})

test('readUsage: no folder is none, junk files are skipped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-usage-'))
  try {
    assert.deepStrictEqual(readUsage(dir), { ok: true, snaps: [] })
    fs.mkdirSync(path.join(dir, 'usage'))
    fs.writeFileSync(path.join(dir, 'usage', 'a.json'), JSON.stringify(snap('a')))
    fs.writeFileSync(path.join(dir, 'usage', 'b.json'), '{half')
    fs.writeFileSync(path.join(dir, 'usage', 'c.json.123.tmp'), '{}')
    fs.writeFileSync(path.join(dir, 'usage', 'd.json'), JSON.stringify({ session: 'd' }))
    const read = readUsage(dir)
    assert.strictEqual(read.ok, true)
    assert.deepStrictEqual(read.snaps.map((s) => s.session), ['a'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('readUsage: a folder that cannot be listed is named', () => {
  const fsImpl = { readdirSync: () => { const e = new Error('EACCES: denied'); e.code = 'EACCES'; throw e } }
  assert.deepStrictEqual(readUsage('/x', { fsImpl }), { ok: false, why: 'EACCES: denied' })
})

test('tokensWords', () => {
  assert.strictEqual(tokensWords(1_000_000), '1M')
  assert.strictEqual(tokensWords(200_000), '200k')
  assert.strictEqual(tokensWords(null), '')
})
