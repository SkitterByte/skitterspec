'use strict'

// feat-agent-feed phase 2: the spec page and the agent page lead to each
// other, and the agent page stays current through the live client.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { agentLinkHtml } = require('../src/env/specpage.js')
const { specAgentFor, specAgentLinkFor, serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const ap = require('../src/hub/agentpage.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()
const HUB_TOKEN = 'c'.repeat(32)

function hubDir(beats = [], { settings = true } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hubdir-')))
  fs.mkdirSync(path.join(dir, 'agents'))
  beats.forEach((b, i) => fs.writeFileSync(path.join(dir, 'agents', `s${i}.json`), JSON.stringify(b)))
  if (settings) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ token: HUB_TOKEN, port: 7790, host: '0.0.0.0' }))
  return dir
}

const beat = (over = {}) => ({ session: 'sess-1', name: 'SKS 2', state: 'working', at: iso(-5000), repo: '/repo', cwd: '/repo-wt/alpha', spec: 'feat-alpha', ...over })
const spec = { folder: 'feat-alpha', worktreePath: '/repo-wt/alpha' }

// ── the line itself ─────────────────────────────────────────────────────────

test('link: an agent reads "Agent: <name> →" and links to its page', () => {
  const html = agentLinkHtml({ name: 'SKS 2' }, 'http://h:7790/t/agent/proj/SKS%202')
  assert.match(html, /<a class="small" href="http:\/\/h:7790\/t\/agent\/proj\/SKS%202" data-agent-link>Agent: SKS 2 →<\/a>/)
  assert.match(html, /data-live="spec-agent"/)
})

test('link: no agent reads "No agent"; cannot tell draws nothing', () => {
  assert.match(agentLinkHtml(null), />No agent</)
  assert.strictEqual(agentLinkHtml(undefined), '')
  assert.match(agentLinkHtml({ name: 'SKS 2' }, null), /<span class="small">Agent: SKS 2<\/span>/)
})

// ── which agent ─────────────────────────────────────────────────────────────

test('agent: the session bound to the spec in this project', () => {
  const d = hubDir([beat({ cwd: '/elsewhere' })])
  try {
    assert.deepStrictEqual(specAgentFor('/repo', spec, { stateDir: d }), { name: 'SKS 2' })
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('agent: the session standing in its worktree, the freshest first', () => {
  const d = hubDir([beat({ spec: null, name: 'SKS 1', at: iso(-60000) }), beat({ session: 's2', spec: null, name: 'SKS 3', at: iso(-1000) })])
  try {
    assert.deepStrictEqual(specAgentFor('/repo', spec, { stateDir: d }), { name: 'SKS 3' })
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('agent: a gone session, another spec\'s, or an unnamed one is not this spec\'s agent', () => {
  const d = hubDir([
    beat({ at: iso(-3 * 60 * 60 * 1000) }), // working, unheard for 3h: gone
    beat({ session: 's2', spec: 'feat-beta', cwd: '/repo-wt/beta' }),
    beat({ session: 's3', name: null }),
  ])
  try {
    assert.strictEqual(specAgentFor('/repo', spec, { stateDir: d }), null)
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('agent: stays silent for a project whose sessions never beat', () => {
  const d = hubDir([beat({ repo: '/other', cwd: '/other', spec: 'feat-x' })])
  try {
    assert.strictEqual(specAgentFor('/repo', spec, { stateDir: d }), undefined)
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
})

// ── the address ─────────────────────────────────────────────────────────────

test('address: the hub at the host the reader used, the project and the name', () => {
  const d = hubDir([beat()])
  const was = process.env.SKITTERSPEC_HUB_DIR
  process.env.SKITTERSPEC_HUB_DIR = d
  try {
    const html = specAgentLinkFor('/repo', { project: { name: 'proj' } }, spec, { host: '100.1.2.3' })
    assert.ok(html.includes(`href="http://100.1.2.3:7790/${HUB_TOKEN}/agent/proj/SKS%202"`), html)
  } finally {
    if (was === undefined) delete process.env.SKITTERSPEC_HUB_DIR
    else process.env.SKITTERSPEC_HUB_DIR = was
    fs.rmSync(d, { recursive: true, force: true })
  }
})

test('address: no hub settings draws the name without a link, never a dead one', () => {
  const d = hubDir([beat()], { settings: false })
  const was = process.env.SKITTERSPEC_HUB_DIR
  process.env.SKITTERSPEC_HUB_DIR = d
  try {
    const html = specAgentLinkFor('/repo', { project: { name: 'proj' } }, spec, { host: 'h' })
    assert.match(html, /Agent: SKS 2/)
    assert.doesNotMatch(html, /href=/)
  } finally {
    if (was === undefined) delete process.env.SKITTERSPEC_HUB_DIR
    else process.env.SKITTERSPEC_HUB_DIR = was
    fs.rmSync(d, { recursive: true, force: true })
  }
})

// ── on the served spec page ─────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

test('the served spec page carries the agent line, on every tab', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-alink-')))
  const wtRoot = path.resolve(dir, `../${path.basename(dir)}-wt`)
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  w('specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', branch: { pattern: '{type}/{slug}' }, project: { name: 'proj' }, review: { reader: 'local', serve: 'never' } }))
  w('.gitignore', '/.spec-env/\n')
  w('specs/in-progress/feat-alpha/00-overview.md', '# feat-alpha\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.join(wtRoot, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  const d = hubDir([beat({ repo: dir, cwd: wt })])
  const was = process.env.SKITTERSPEC_HUB_DIR
  process.env.SKITTERSPEC_HUB_DIR = d
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token: 'tok123' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  try {
    for (const tab of ['summary', 'history']) {
      const html = await (await fetch(`http://127.0.0.1:${addr.port}/tok123/feat-alpha?tab=${tab}`)).text()
      assert.ok(html.includes(`href="http://127.0.0.1:7790/${HUB_TOKEN}/agent/proj/SKS%202"`), `${tab} links the agent`)
      assert.match(html, /Agent: SKS 2 →/)
    }
  } finally {
    await new Promise((r) => server.close(r))
    if (was === undefined) delete process.env.SKITTERSPEC_HUB_DIR
    else process.env.SKITTERSPEC_HUB_DIR = was
    try {
      git(dir, 'worktree', 'prune')
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wtRoot, { recursive: true, force: true })
    fs.rmSync(d, { recursive: true, force: true })
  }
})

// ── the agent page is live ──────────────────────────────────────────────────

const agent = (over = {}) => ({ name: 'SKS 2', session: 's', state: 'working', at: iso(-3000), ageMs: 3000, spec: 'feat-alpha', tool: { name: 'Read', target: 'a/b.js' }, ...over })

test('agent page: the header and the activity are live sections, and the live client is on', () => {
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent(), needs: { ok: true, needs: [], unreadable: [] }, specHref: '../../p/proj/feat-alpha' })
  assert.match(html, /data-live="agent-head"/)
  assert.match(html, /data-live="activity"/)
  assert.match(html, /data-live="agent-body" data-live-merge="data-need-id"/)
  assert.match(html, /<span data-live-anchor><\/span><\/main>/)
  assert.match(html, /<script data-events="\.\.\/\.\.\/_events">/)
  // The spec name leads back to the spec's page.
  assert.match(html, /href="\.\.\/\.\.\/p\/proj\/feat-alpha" data-spec-link/)
})

test('agent page: each need is its own live section, keyed for a merge', () => {
  const needs = { ok: true, unreadable: [], needs: [{ kind: 'review', id: 'review', since: iso(-1000), phase: 2, totals: null }] }
  const html = ap.renderAgentPage({ project: 'proj', name: 'SKS 2', agent: agent({ state: 'waiting' }), needs, action: './x' })
  assert.match(html, /data-live="need:review" data-need="review" data-need-id="review"/)
})

// ── the spec page's Copy works on every tier too ────────────────────────────

test('spec page: Copy is shown without a secure context, and falls back to a selection', () => {
  const page = require('../src/env/specpage.js')
  const html = page.renderTabPage({ spec: 'feat-alpha', tab: 'steps', body: '<div class="ex-h"><button class="btn push" type="button" data-copy hidden>Copy</button></div><pre class="sc">echo hi</pre>' })
  // The Copy script, not the first one: a framed page's class script comes
  // before it (feat-turn-page phase 3).
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((t) => t.includes('data-copy')) || ''
  // Shown on every tier: unhiding is no longer behind the clipboard check.
  // At load and after every live swap (bug-live-swap-hides-copy).
  assert.match(script, /root\.querySelectorAll\('\[data-copy\]'\)\.forEach\(function \(b\) \{\n    b\.hidden = false/)
  assert.match(script, /wire\(document\)/)
  assert.match(script, /execCommand\('copy'\)/)
  assert.match(script, /select\(pre\); said\('Copy failed/)
})
