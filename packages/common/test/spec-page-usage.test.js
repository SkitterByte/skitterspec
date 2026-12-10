'use strict'

/**
 * Context and limits on a spec's page (feat-hub-context-usage phase 3). The
 * spec's own agents always show their context; a plan window shows only once
 * it reaches `hub.usageWarnAt` (decision 6). The half that matters is the one
 * that says less: 79% draws no limit, and no agent or no snapshot draws
 * nothing at all.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { specAgents, specUsageHtml, limitsFrom } = require('../src/hub/usage.js')

const NOW = new Date('2026-12-07T10:42:00')
const MIN = 60_000
const HOUR = 60 * MIN
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const ahead = (ms) => new Date(NOW.getTime() + ms).toISOString()

const WT = path.join(os.tmpdir(), 'acme-wt', 'alpha')
const beat = (session, extra) => ({ session, name: 'SKS 1', project: 'acme', cwd: WT, state: 'working', remote: 'unknown', at: ago(MIN), ...extra })
const snap = (session, five, seven, extra) => ({
  session,
  context: { pct: 34, size: 1_000_000, tokens: 340_000 },
  limits: { fiveHour: { pct: five, resetsAt: ahead(HOUR) }, sevenDay: { pct: seven, resetsAt: ahead(48 * HOUR) } },
  at: ago(2 * MIN),
  ...extra,
})

function html(beats, snaps, { warnAt = 80 } = {}) {
  const usage = { ok: true, snaps }
  return specUsageHtml({ agents: specAgents(WT, { ok: true, beats }, usage, NOW), limits: limitsFrom(usage, NOW), warnAt, now: NOW })
}

test('an agent on the spec shows its context; limits under the warn level show nothing', () => {
  const out = html([beat('s1')], [snap('s1', 79, 30)])
  assert.match(out, /aria-label="Context 34% of 1M"/)
  assert.match(out, /SKS 1/)
  assert.doesNotMatch(out, /[57][hd] limit/)
})

test('a window at the warn level shows that window only, with its reset', () => {
  const out = html([beat('s1')], [snap('s1', 80, 30)])
  assert.match(out, /5h limit <strong>80%<\/strong>/)
  assert.match(out, /resets 11:42/)
  assert.doesNotMatch(out, /7d limit/)
  assert.match(out, /class="donut red"/)
})

test('the project\'s warn level is the one used', () => {
  assert.doesNotMatch(html([], [snap('x', 60, 30)], { warnAt: 70 }), /[57][hd] limit/)
  assert.match(html([], [snap('x', 70, 30)], { warnAt: 70 }), /5h limit <strong>70%<\/strong>/)
})

test('a limit near its end shows even with no agent on the spec', () => {
  const out = html([], [snap('elsewhere', 30, 92)])
  assert.match(out, /7d limit <strong>92%<\/strong>/)
  assert.doesNotMatch(out, /Context \d/)
})

test('no agent and no snapshot draws nothing', () => {
  assert.strictEqual(html([], []), '')
  assert.strictEqual(specUsageHtml(), '')
})

test('an agent with no snapshot draws nothing', () => {
  assert.strictEqual(html([beat('s1')], []), '')
})

test('a session elsewhere, or gone, is not the spec\'s agent', () => {
  const other = beat('s2', { cwd: path.join(os.tmpdir(), 'acme-wt', 'beta') })
  const gone = beat('s3', { at: ago(3 * HOUR) })
  assert.strictEqual(html([other, gone], [snap('s2', 10, 10), snap('s3', 10, 10)]), '')
})

test('a stale or reset limit draws nothing here, however high it was', () => {
  assert.strictEqual(html([], [snap('x', 95, 95, { at: ago(3 * HOUR) })]), '')
  const reset = snap('x', 95, 10)
  reset.limits.fiveHour.resetsAt = ago(MIN)
  assert.strictEqual(html([], [reset]), '')
})

test('unreadable beats draw no agent; unreadable usage draws nothing', () => {
  assert.deepStrictEqual(specAgents(WT, { ok: false, why: 'EACCES' }, { ok: true, snaps: [] }, NOW), [])
  const agents = specAgents(WT, { ok: true, beats: [beat('s1')] }, { ok: false, why: 'EACCES' }, NOW)
  assert.strictEqual(agents[0].context, null)
  assert.strictEqual(specUsageHtml({ agents, limits: limitsFrom({ ok: false, why: 'EACCES' }, NOW), now: NOW }), '')
})

// ── served ───────────────────────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

test('the served page carries the spec agent\'s ring, on the review tab and the others', async () => {
  const { serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
  const { loadEnvConfig } = require('../src/env/config.js')
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-specusage-')))
  const hub = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-specusage-hub-'))
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  const before = process.env.SKITTERSPEC_HUB_DIR
  process.env.SKITTERSPEC_HUB_DIR = hub
  let server
  try {
    git(dir, 'init', '-q')
    git(dir, 'config', 'user.email', 'test@example.com')
    git(dir, 'config', 'user.name', 'Test')
    fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'specs', '.core', 'env.config.json'),
      JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }),
    )
    fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
    fs.writeFileSync(path.join(dir, 'app.js'), 'one\n')
    const sd = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
    fs.mkdirSync(sd, { recursive: true })
    fs.writeFileSync(path.join(sd, '00-overview.md'), '# feat-alpha\n\n> **Type:** Feature\n')
    fs.writeFileSync(path.join(sd, '01-engine.md'), '# Phase 1 — The engine 🔄\n\n> **Status:** In progress\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'init')
    git(dir, 'branch', '-M', 'main')
    git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
    fs.writeFileSync(path.join(wt, 'app.js'), 'one\ntwo\n')

    const now = new Date()
    fs.mkdirSync(path.join(hub, 'agents'))
    fs.mkdirSync(path.join(hub, 'usage'))
    fs.writeFileSync(path.join(hub, 'agents', 's1.json'), JSON.stringify({ session: 's1', name: 'SKS 1', project: 'acme', cwd: wt, state: 'working', at: now.toISOString() }))
    fs.writeFileSync(
      path.join(hub, 'usage', 's1.json'),
      JSON.stringify({ session: 's1', context: { pct: 41, size: 200_000 }, limits: { fiveHour: { pct: 12, resetsAt: new Date(now.getTime() + HOUR).toISOString() }, sevenDay: null }, at: now.toISOString() }),
    )

    const { config } = loadEnvConfig(dir)
    server = createReviewServer({ ...serverHooks(dir, config), token: 'tok' })
    const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
    const base = `http://127.0.0.1:${addr.port}/tok/`
    for (const tab of ['review', 'summary']) {
      const page = await (await fetch(`${base}feat-alpha?tab=${tab}`)).text()
      assert.match(page, /aria-label="Context 41% of 200k"/, tab)
      assert.doesNotMatch(page, /5h limit/, tab)
    }
  } finally {
    if (server) await new Promise((r) => server.close(r))
    if (before === undefined) delete process.env.SKITTERSPEC_HUB_DIR
    else process.env.SKITTERSPEC_HUB_DIR = before
    try {
      git(dir, 'worktree', 'prune')
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(path.dirname(wt), { recursive: true, force: true })
    fs.rmSync(hub, { recursive: true, force: true })
  }
})
