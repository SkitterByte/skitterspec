'use strict'

// `skitterspec canary` (feat-run-canary phase 1). The sequence follower is
// driven with fake observations and a fake clock; the run itself is driven
// end to end against the built distribution, with a stub `claude` that does
// what a session would through the real engine, a real host and a real
// review server (decision 7). Run `pnpm build` first.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const canary = require('../src/canary.js')

const ENGINE = path.join(__dirname, '..', '..', 'skitterspec', 'bin', 'skitterspec.js')
const STUB = path.join(__dirname, '..', 'assets', 'canary', 'stub-claude.js')

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'canary-test-')))

/** Every file under `dir`, relative to it. */
function walk(dir) {
  const out = []
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) go(p)
      else out.push(path.relative(dir, p))
    }
  }
  if (fs.existsSync(dir)) go(dir)
  return out.sort()
}

/** A fake clock and a script of observations, one per poll. */
function scripted(observations) {
  let t = 0
  let i = 0
  return {
    now: () => t,
    sleep: async (ms) => {
      t += ms
    },
    observe: async () => observations[Math.min(i++, observations.length - 1)],
  }
}

const HAPPY = [
  { session: { state: 'queued' }, phases: [], bucket: 'backlog' },
  { session: { state: 'working' }, phases: [1], bucket: 'backlog' },
  { session: { state: 'working' }, phases: [1, 2], bucket: 'backlog' },
  { session: { state: 'waiting', wait: { kind: 'review' } }, phases: [1, 2], bucket: 'backlog' },
  { session: { state: 'working' }, phases: [1, 2], pressed: true, passState: 'claimed', bucket: 'backlog' },
  { session: { state: 'working' }, phases: [1, 2], pressed: true, passState: 'claimed', bucket: 'complete' },
  { session: { state: 'ended' }, phases: [1, 2], pressed: true, passState: 'claimed', bucket: 'complete' },
]

test('follow: the happy sequence reaches every state, in order, and presses once', async () => {
  const s = scripted(HAPPY)
  const pressed = []
  const r = await canary.follow({ ...s, pollMs: 100, onReach: async (step) => pressed.push(step.id) })
  assert.strictEqual(r.ok, true)
  assert.deepStrictEqual(
    r.states.map((x) => x.id),
    canary.STEPS.map((x) => x.id),
  )
  assert.deepStrictEqual(pressed, canary.STEPS.map((x) => x.id))
  assert.ok(r.states.every((x) => Number.isFinite(x.ms) && x.ms >= 0))
})

test('follow: a state skipped between two polls still counts once the later one shows', async () => {
  // queued and working both proven by the first read: a phase is already committed.
  const s = scripted([{ session: { state: 'working' }, phases: [1], bucket: 'backlog' }, ...HAPPY.slice(2)])
  const r = await canary.follow({ ...s, pollMs: 100 })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.states[0].id, 'queued')
})

test('follow: a state that never arrives fails at its limit, naming what was expected and seen', async () => {
  const stuck = { session: { state: 'working' }, phases: [1], bucket: 'backlog' }
  const s = scripted([stuck])
  const r = await canary.follow({ ...s, pollMs: 1000, limits: { 'phase 2 committed': 5000 } })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.failure.expected, 'phase 2 committed')
  assert.match(r.failure.seen, /session working, 1 phase committed, spec in backlog/)
  assert.match(r.failure.why, /not within 5s/)
  assert.deepStrictEqual(
    r.states.map((x) => x.id),
    ['queued', 'working', 'phase 1 committed'],
  )
})

test('follow: a session that died fails at once rather than waiting out the limit', async () => {
  const s = scripted([{ session: { state: 'failed', error: 'cannot run claude' }, phases: [], bucket: 'backlog' }])
  const r = await canary.follow({ ...s, pollMs: 1000 })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.failure.expected, 'working')
  assert.match(r.failure.seen, /session failed \(cannot run claude\)/)
  assert.ok(s.now() < 5000, 'no limit was waited out')
})

test('follow: a session that ended early fails at once', async () => {
  const s = scripted([{ session: { state: 'ended' }, phases: [1], bucket: 'backlog' }])
  const r = await canary.follow({ ...s, pollMs: 1000 })
  assert.strictEqual(r.failure.expected, 'phase 2 committed')
  assert.match(r.failure.why, /cannot reach it/)
})

test('results: the last 30 are kept, transcripts with them, and status reads the newest', () => {
  const hub = tmp()
  for (let i = 0; i < 32; i++) {
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
    const transcript = path.join(hub, `t${i}.jsonl`)
    fs.writeFileSync(transcript, '{}\n')
    canary.writeResult(hub, { ok: i % 2 === 0, startedAt: at, states: [], failure: i % 2 ? { expected: 'x', seen: 'y' } : null }, { transcript: i % 2 ? transcript : null })
  }
  const kept = canary.listResults(hub)
  assert.strictEqual(kept.length, 30)
  assert.strictEqual(kept[0], '20260101T000002Z.json')
  const transcripts = fs.readdirSync(path.join(hub, 'canary')).filter((f) => f.endsWith('.transcript.jsonl'))
  assert.strictEqual(transcripts.length, 15, 'a pruned result takes its transcript with it')
  const last = canary.lastResult(hub)
  assert.strictEqual(last.result.startedAt, '2026-01-01T00:00:31.000Z')
  assert.match(last.result.failure.transcript, /20260101T000031Z\.transcript\.jsonl$/)
})

test('results: no canary yet is said, not an error', async () => {
  const out = []
  const code = await canary.canaryCommand(['status'], { out: { write: (s) => out.push(s) }, hubDir: tmp() })
  assert.strictEqual(code, 0)
  assert.match(out.join(''), /no canary has run on this machine/)
})

test('report: one line per state with its duration, and the failure spelled out', () => {
  const lines = canary.reportLines({
    ok: false,
    engineVersion: '9.9.9',
    durationMs: 2500,
    states: [{ id: 'queued', ms: 100 }],
    failure: { expected: 'working', seen: 'no session', why: 'not within 60s', transcript: '/t.jsonl' },
  })
  assert.match(lines[0], /FAILED on 9\.9\.9 in 2\.5s/)
  assert.match(lines[1], /queued\s+0\.1s/)
  assert.ok(lines.some((l) => /expected: working \(not within 60s\)/.test(l)))
  assert.ok(lines.some((l) => /transcript: \/t\.jsonl/.test(l)))
})

test('command: an unknown argument is refused with the usage', async () => {
  const out = []
  const code = await canary.canaryCommand(['run', '--drill', 'stall'], { out: { write: (s) => out.push(s) }, hubDir: tmp() })
  assert.strictEqual(code, 1)
  assert.match(out.join(''), /unknown argument --drill/)
})

/**
 * One real run: a temp HOME and temp dir of its own, so anything written
 * outside the scratch project shows up as a file where none belongs.
 */
test('isDead: a stall the host held is dead; one it is resuming is not', () => {
  const at = '2026-01-01T00:00:10.000Z'
  assert.strictEqual(canary.isDead({ state: 'stalled', stall: { at, resumed: true }, endedAt: at }), true)
  // The first stall, between the stamp and the resume: an older endedAt only.
  assert.strictEqual(canary.isDead({ state: 'stalled', stall: { at, resumed: true }, endedAt: '2026-01-01T00:00:01.000Z' }), false)
  assert.strictEqual(canary.isDead({ state: 'stalled', stall: { at, resumed: true } }), false)
  assert.strictEqual(canary.isDead({ state: 'working' }), false)
  assert.strictEqual(canary.isDead({ state: 'interrupted' }), true)
  assert.strictEqual(canary.isDead(null), false)
})

async function realRun({ stub = '', limits = {} } = {}) {
  const root = tmp()
  const home = path.join(root, 'home')
  const scratchRoot = path.join(root, 'tmp')
  const hub = path.join(root, 'hub')
  fs.mkdirSync(home)
  fs.mkdirSync(scratchRoot)
  const env = { ...process.env, HOME: home, USERPROFILE: home, CANARY_STUB: stub }
  delete env.SKITTERSPEC_HUB_DIR
  delete env.SKITTERSPEC_HOST_DIR
  delete env.SKITTERSPEC_PROJECTS_FILE
  delete env.SKITTERSPEC_BIN
  const out = []
  const code = await canary.canaryCommand(['run', '--claude', STUB, '--json'], { out: { write: (s) => out.push(s) }, engine: ENGINE, hubDir: hub, env, tmpRoot: scratchRoot, version: 'test', limits, pollMs: 100 })
  return { code, result: JSON.parse(out.join('')), root, home, scratchRoot, hub }
}

test('run: the toy spec goes start to complete through the real host and review server', { timeout: 120_000 }, async () => {
  const r = await realRun()
  assert.strictEqual(r.code, 0, JSON.stringify(r.result.failure))
  assert.strictEqual(r.result.ok, true)
  assert.deepStrictEqual(
    r.result.states.map((x) => x.id),
    canary.STEPS.map((x) => x.id),
  )
  assert.strictEqual(r.result.stub, true)
  // Every write stayed in the scratch project, which is gone, apart from the
  // one result file: no home-directory state, no registry, no host.
  assert.deepStrictEqual(walk(r.home), [], 'nothing was written under HOME')
  assert.deepStrictEqual(walk(r.scratchRoot), [], 'the scratch project was torn down')
  assert.deepStrictEqual(walk(r.hub), [path.basename(r.result.file)].map((f) => path.join('canary', f)))
  const status = []
  await canary.canaryCommand(['status'], { out: { write: (s) => status.push(s) }, hubDir: r.hub })
  assert.match(status.join(''), /passed on test/)
})

test('run: a phase that never comes fails, keeps the transcript, and still tears down', { timeout: 120_000 }, async () => {
  const r = await realRun({ stub: 'stop-after-1' })
  assert.strictEqual(r.code, 1)
  assert.strictEqual(r.result.failure.expected, 'phase 2 committed')
  // The host resumes the first stall and holds the second (feat-run-stall-watchdog).
  assert.match(r.result.failure.seen, /session stalled.*, 1 phase committed/)
  assert.match(r.result.failure.why, /cannot reach it now/)
  assert.ok(fs.existsSync(r.result.failure.transcript), 'the transcript is kept')
  assert.ok(r.result.failure.transcript.startsWith(path.join(r.hub, 'canary')))
  assert.deepStrictEqual(walk(r.scratchRoot), [], 'the scratch project was torn down')
  assert.deepStrictEqual(walk(r.home), [])
})

test('run: a session stuck mid-turn fails at the limit and is stopped with the host', { timeout: 120_000 }, async () => {
  const r = await realRun({ stub: 'hang-after-1', limits: { 'phase 2 committed': 1500 } })
  assert.strictEqual(r.code, 1)
  assert.strictEqual(r.result.failure.expected, 'phase 2 committed')
  assert.match(r.result.failure.why, /not within 2s/)
  assert.match(r.result.failure.seen, /session working/)
  assert.deepStrictEqual(walk(r.scratchRoot), [])
})
