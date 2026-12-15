'use strict'

/**
 * Agent names (feat-agent-names phase 1): with `session.title: "agent"` a
 * session is `<code> <number>` for its whole life.
 *
 * Retitling overwrites a name, so most of this file is the half that proves
 * it stays quiet (`.claude/rules/negative-checks.md` rule 3): a corrupt
 * record, a record another writer holds, a hand title, the setting unset.
 */

const { test } = require('node:test')

// The code lookup reads every project Claude Code has run in on this
// machine. Point it at an empty transcripts root so no test reads the real one.
process.env.CLAUDE_CONFIG_DIR = require('node:fs').mkdtempSync(
  require('node:path').join(require('node:os').tmpdir(), 'skitterspec-code-cfg-'),
)
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { run } = require('../src/cli.js')
const { makeRepo } = require('./helpers/repo.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { allocate, numberIn, isLive, agentName, readAgents, agentsPath, RELEASE_MS } = require('../src/env/agents.js')

const NOW = new Date()
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-agents-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── the allocator ──────────────────────────────────────────────────────────

test('allocate: the lowest number no live session of that code holds', () => {
  const sessions = {
    a: { code: 'SKS', number: 1, at: ago(1000) },
    b: { code: 'SKS', number: 3, at: ago(1000) },
    c: { code: 'ERQ', number: 2, at: ago(1000) },
  }
  assert.strictEqual(allocate(sessions, { code: 'SKS', sessionId: 'd', now: NOW }).entry.number, 2)
  assert.strictEqual(allocate(sessions, { code: 'ERQ', sessionId: 'd', now: NOW }).entry.number, 1)
})

test('allocate: an ended session, or one a day old, gives its number back', () => {
  const sessions = {
    a: { code: 'SKS', number: 1, at: ago(1000), ended: true },
    b: { code: 'SKS', number: 2, at: ago(RELEASE_MS + 1000) },
  }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'c', now: NOW })
  assert.strictEqual(out.entry.number, 1)
  assert.deepStrictEqual(Object.keys(out.sessions), ['c'], 'entries that hold nothing are dropped')
})

test('allocate: a session keeps its number, seen again now', () => {
  const sessions = { a: { code: 'SKS', number: 4, at: ago(60_000) } }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'a', now: NOW })
  assert.strictEqual(out.entry.number, 4)
  assert.strictEqual(out.entry.at, NOW.toISOString())
})

test('allocate: a new id carrying a held name takes it over (a /clear)', () => {
  const sessions = { old: { code: 'SKS', number: 2, at: ago(1000) }, other: { code: 'SKS', number: 1, at: ago(1000) } }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'new', current: 'SKS 2', now: NOW })
  assert.strictEqual(out.entry.number, 2)
  assert.strictEqual(out.sessions.old, undefined)
  assert.strictEqual(out.sessions.other.number, 1)
})

test('allocate stays silent about a carried title it does not hold: a fresh number, nothing taken', () => {
  const sessions = { a: { code: 'SKS', number: 1, at: ago(1000) } }
  for (const current of ['SKS 7', 'ERQ 1', 'SKS 1 notes', 'my own name']) {
    const out = allocate(sessions, { code: 'SKS', sessionId: 'b', current, now: NOW })
    assert.strictEqual(out.entry.number, 2, current)
    assert.strictEqual(out.sessions.a.number, 1, current)
  }
})

// bug-agent-name-shared: two tabs both called `SKS 1`. A session waiting
// three days in `agent wait` lost its number to the age rule while its tab
// still showed it; a new tab took `SKS 1`, and the first tab's next prompt
// took it back by its title, so both tabs read `SKS 1`.
const running = (beat) => (beat && beat.pid ? 'yes' : 'unknown')

test('allocate: a session idle for days whose process still runs keeps its number', () => {
  const old = ago(3 * RELEASE_MS)
  const sessions = { a: { code: 'SKS', number: 1, at: old } }
  const beats = { a: { state: 'waiting', at: old, pid: 100 } }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'b', now: NOW, beats, alive: running })
  assert.strictEqual(out.entry.number, 2)
  assert.strictEqual(out.sessions.a.number, 1)
})

test('allocate: a tab titled with a number another running tab holds does not take it', () => {
  const sessions = { a: { code: 'SKS', number: 1, at: ago(1000) } }
  const beats = { a: { state: 'working', at: ago(1000), pid: 100 }, b: { state: 'working', at: ago(10), pid: 200 } }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'b', current: 'SKS 1', now: NOW, beats, alive: running })
  assert.strictEqual(out.entry.number, 2)
  assert.strictEqual(out.sessions.a.number, 1)
})

test('allocate stays silent on a /clear in the same process: the new id still takes the name over', () => {
  const sessions = { old: { code: 'SKS', number: 2, at: ago(1000) } }
  const beats = { old: { state: 'waiting', at: ago(1000), pid: 100 }, new: { state: 'working', at: ago(10), pid: 100 } }
  const out = allocate(sessions, { code: 'SKS', sessionId: 'new', current: 'SKS 2', now: NOW, beats, alive: running })
  assert.strictEqual(out.entry.number, 2)
  assert.strictEqual(out.sessions.old, undefined)
})

test('numberIn and isLive: only the exact shape, and an undated entry is live', () => {
  assert.strictEqual(numberIn('SKS 12', 'SKS'), 12)
  assert.strictEqual(numberIn('SKS 0', 'SKS'), null)
  assert.strictEqual(numberIn('SKS · 1', 'SKS'), null)
  assert.strictEqual(isLive({ code: 'SKS', number: 1 }, NOW), true)
  assert.strictEqual(isLive({ code: 'SKS', number: 'x' }, NOW), false)
})

// ── the record ─────────────────────────────────────────────────────────────

test('agentName: two sessions never share a number, and each keeps its own', () => {
  const s = scratch()
  try {
    const name = (sessionId, current) => agentName({ stateDir: s.dir, code: 'SKS', sessionId, current })
    assert.strictEqual(name('a'), 'SKS 1')
    assert.strictEqual(name('b'), 'SKS 2')
    assert.strictEqual(name('a', 'SKS 1'), 'SKS 1')
    assert.strictEqual(name('b', 'SKS 2'), 'SKS 2')
    assert.strictEqual(readAgents(s.dir).sessions.b.number, 2)
  } finally {
    s.cleanup()
  }
})

test('agentName stays silent on a corrupt record, and never writes over it', () => {
  const s = scratch()
  try {
    fs.writeFileSync(agentsPath(s.dir), '{ half')
    assert.strictEqual(agentName({ stateDir: s.dir, code: 'SKS', sessionId: 'a' }), null)
    assert.strictEqual(fs.readFileSync(agentsPath(s.dir), 'utf8'), '{ half')
  } finally {
    s.cleanup()
  }
})

test('agentName stays silent while another writer holds the record', () => {
  const s = scratch()
  try {
    fs.writeFileSync(`${agentsPath(s.dir)}.lock`, '')
    assert.strictEqual(agentName({ stateDir: s.dir, code: 'SKS', sessionId: 'a', waitMs: 30 }), null)
    assert.strictEqual(fs.existsSync(agentsPath(s.dir)), false)
  } finally {
    s.cleanup()
  }
})

test('agentName takes over a lock a crashed writer left', () => {
  const s = scratch()
  try {
    const lock = `${agentsPath(s.dir)}.lock`
    fs.writeFileSync(lock, '')
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(lock, old, old)
    assert.strictEqual(agentName({ stateDir: s.dir, code: 'SKS', sessionId: 'a' }), 'SKS 1')
    assert.strictEqual(fs.existsSync(lock), false)
  } finally {
    s.cleanup()
  }
})

// ── the setting ────────────────────────────────────────────────────────────

test('config: session.title reads agent, spec and booleans; anything else keeps the default', () => {
  const s = scratch()
  try {
    const read = (title) => {
      fs.mkdirSync(path.join(s.dir, 'specs/.core'), { recursive: true })
      fs.writeFileSync(path.join(s.dir, 'specs/.core/env.config.json'), JSON.stringify({ session: { title } }))
      return loadEnvConfig(s.dir).config.session.title
    }
    assert.strictEqual(read('agent'), 'agent')
    assert.strictEqual(read('spec'), true)
    assert.strictEqual(read(false), false)
    assert.strictEqual(read('agnet'), true)
  } finally {
    s.cleanup()
  }
})

// ── the verb ───────────────────────────────────────────────────────────────

async function title(argv) {
  const orig = process.stdout.write
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(['spec-env', 'title', ...argv, '--json'])
  } finally {
    process.stdout.write = orig
  }
  return JSON.parse(out).title
}

const phase = (mark) => `# Phase — a thing ${mark}\n`

function project(session) {
  return makeRepo({
    name: 'skitterspec-agents-',
    config: { baseBranch: 'main', project: { name: 'acme' }, ...(session ? { session } : {}) },
    files: {
      'specs/in-progress/feat-alpha/00-overview.md': '# Alpha\n',
      'specs/in-progress/feat-alpha/01-one.md': phase('🔄'),
      'specs/in-progress/feat-beta/00-overview.md': '# Beta\n',
      'specs/in-progress/feat-beta/01-one.md': phase('⬜'),
    },
  })
}

test('spec-env title, agent mode: one name from the first prompt, the same after a spec switch and a /clear', async () => {
  const repo = project({ title: 'agent' })
  const hub = scratch()
  try {
    const alpha = repo.addWorktree('feat-alpha')
    const beta = repo.addWorktree('feat-beta')
    const t = (dir, session, ...rest) => title(['--dir', dir, '--session', session, '--state-dir', hub.dir, ...rest])
    assert.strictEqual(await t(repo.dir, 's1', '--prompt', 'hello'), 'ACM 1')
    assert.strictEqual(await t(alpha, 's1', '--current', 'ACM 1'), null, 'a spec does not move it')
    assert.strictEqual(await t(beta, 's1', '--current', 'ACM 1'), null, 'nor does a switch')
    // A /clear: a new id, the title carried over.
    assert.strictEqual(await title(['--dir', beta, '--session', 's1b', '--cleared']), null)
    assert.strictEqual(await t(beta, 's1b', '--current', 'ACM 1', '--prompt', 'again'), null)
    assert.strictEqual(readAgents(hub.dir).sessions.s1b.number, 1)
    // A second session takes the next number, and never ACM 1.
    assert.strictEqual(await t(alpha, 's2', '--prompt', 'go'), 'ACM 2')
  } finally {
    hub.cleanup()
    repo.cleanup()
  }
})

test('spec-env title, agent mode: a hand title wins, and a hand-back returns the name', async () => {
  const repo = project({ title: 'agent' })
  const hub = scratch()
  try {
    const t = (session, ...rest) => title(['--dir', repo.dir, '--session', session, '--state-dir', hub.dir, ...rest])
    assert.strictEqual(await t('s1', '--prompt', 'hello'), 'ACM 1')
    assert.strictEqual(await t('s1', '--current', 'ACM · release prep'), null, 'a hand title is left')
    assert.strictEqual(await t('s1', '--current', 'ACM · release prep', '--prompt', '/spec-tab'), 'ACM 1')
  } finally {
    hub.cleanup()
    repo.cleanup()
  }
})

test('spec-env title, agent mode, stays silent on a corrupt record: no spec title in its place', async () => {
  const repo = project({ title: 'agent' })
  const hub = scratch()
  try {
    const alpha = repo.addWorktree('feat-alpha')
    fs.writeFileSync(agentsPath(hub.dir), 'nope')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's1', '--state-dir', hub.dir, '--prompt', 'go']), null)
  } finally {
    hub.cleanup()
    repo.cleanup()
  }
})

test('spec-env title, setting unset: titles follow the spec and no agent record is written', async () => {
  const repo = project(null)
  const hub = scratch()
  try {
    const alpha = repo.addWorktree('feat-alpha')
    assert.strictEqual(await title(['--dir', alpha, '--session', 's1', '--state-dir', hub.dir]), 'ACM 🔄 0/1 feat-alpha')
    assert.strictEqual(fs.existsSync(agentsPath(hub.dir)), false)
  } finally {
    hub.cleanup()
    repo.cleanup()
  }
})
