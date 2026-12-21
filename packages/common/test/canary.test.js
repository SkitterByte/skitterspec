'use strict'

// `skitterspec canary` (feat-run-canary phases 1 and 2). The sequence follower is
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

test('follow: each state is told as it is reached, in order', async () => {
  const s = scripted(HAPPY)
  const told = []
  const r = await canary.follow({ ...s, pollMs: 100, onState: (st) => told.push(st.id) })
  assert.strictEqual(r.ok, true)
  assert.deepStrictEqual(told, r.states.map((x) => x.id))
})

test('follow: a question the session asked fails at once, quoting it', async () => {
  const q = { id: 'q1', text: 'Allow Read?', detail: '/x/00-overview.md', answer: null }
  const s = scripted([{ session: { state: 'working' }, phases: [], bucket: 'backlog', question: q }])
  const r = await canary.follow({ ...s, pollMs: 1000 })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.failure.expected, 'phase 1 committed')
  assert.match(r.failure.seen, /asked "Allow Read\?" \(\/x\/00-overview\.md\)/)
  assert.match(r.failure.why, /nobody answers/)
  assert.ok(s.now() < 5000, 'no limit was waited out')
})

test('openQuestion: an unanswered question is found; an answered one, or none, says nothing', () => {
  const dir = tmp()
  assert.strictEqual(canary.openQuestion(dir), null, 'no questions file')
  const file = path.join(dir, '.spec-env', 'reviews', `${canary.TOY}.questions.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ questions: [{ id: 'q1', text: 'A?', answer: { option: 'a' } }] }))
  assert.strictEqual(canary.openQuestion(dir), null, 'answered')
  fs.writeFileSync(file, JSON.stringify({ questions: [{ id: 'q1', text: 'A?', answer: { option: 'a' } }, { id: 'q2', text: 'B?', answer: null }] }))
  assert.strictEqual(canary.openQuestion(dir).id, 'q2')
})

test('allowBuild: merges the allow list and the worktree folder into what init wrote', () => {
  const root = tmp()
  const scratch = { project: path.join(root, 'project'), worktrees: path.join(root, 'project-wt') }
  const file = path.join(scratch.project, '.claude', 'settings.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [] }, permissions: { allow: ['Read', 'Bash(make:*)'] } }))
  canary.allowBuild(scratch)
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.deepStrictEqual(cfg.hooks, { PreToolUse: [] }, 'the hooks init wrote are kept')
  assert.ok(cfg.permissions.allow.includes('Bash(make:*)'), 'an existing entry is kept')
  for (const a of canary.ALLOW) assert.ok(cfg.permissions.allow.includes(a), a)
  assert.strictEqual(cfg.permissions.allow.filter((a) => a === 'Read').length, 1, 'no duplicates')
  assert.deepStrictEqual(cfg.permissions.additionalDirectories, [fs.realpathSync(scratch.worktrees)])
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
  const code = await canary.canaryCommand(['run', '--fast'], { out: { write: (s) => out.push(s) }, hubDir: tmp() })
  assert.strictEqual(code, 1)
  assert.match(out.join(''), /unknown argument --fast/)
})

test('command: --drill takes stall or host, and nothing else', async () => {
  for (const args of [['run', '--drill', 'bogus'], ['run', '--drill']]) {
    const out = []
    assert.strictEqual(await canary.canaryCommand(args, { out: { write: (s) => out.push(s) }, hubDir: tmp() }), 1)
    assert.match(out.join(''), /--drill takes stall or host/)
  }
})

/* --- the drills, driven with fake observations (phase 2) --- */

const markLog = () => {
  const marks = []
  return { marks, mark: (id) => marks.push(id) }
}

test('stall drill: ends the turn after its first tool call, then sees one resume', async () => {
  const killed = []
  let t = 1000
  const d = canary.stallDrill({ toolCalled: async () => true, kill: (s) => (killed.push(s.pid), { ok: true }), now: () => t })
  const { marks, mark } = markLog()
  assert.strictEqual(await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, mark), null)
  assert.deepStrictEqual(killed, [42])
  t = 2000
  // The host stamps the stall after the kill and keeps it on the resumed turn.
  assert.strictEqual(await d.tick({ session: { state: 'working', pid: 43, stall: { at: new Date(2000).toISOString(), resumed: true } }, phases: [] }, mark), null)
  assert.deepStrictEqual(marks, ['drill: session ended', 'drill: stalled, resumed once'])
  assert.strictEqual(d.finish({ session: { state: 'ended' }, phases: [1, 2] }), null)
  assert.deepStrictEqual(killed, [42], 'ended once')
})

test('stall drill: waits for a tool call, and fails when phase 1 lands first', async () => {
  let called = false
  const d = canary.stallDrill({ toolCalled: async () => called, kill: () => assert.fail('nothing to end yet') })
  const { mark } = markLog()
  assert.strictEqual(await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, mark), null)
  assert.strictEqual(await d.tick({ session: { state: 'queued' }, phases: [] }, mark), null)
  called = true
  const f = await d.tick({ session: { state: 'working', pid: 42 }, phases: [1], runActive: true }, mark)
  assert.strictEqual(f.expected, 'a tool call before phase 1 was committed')
  assert.match(f.seen, /1 phase committed/)
})

test('stall drill: a run that ended without the resume fails, naming both', async () => {
  const d = canary.stallDrill({ toolCalled: async () => true, kill: () => ({ ok: true }), now: () => 5000 })
  const { mark } = markLog()
  await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, mark)
  const f = await d.tick({ session: { state: 'ended' }, phases: [] }, mark)
  assert.strictEqual(f.expected, 'one automatic resume after the kill')
  assert.match(f.seen, /session ended/)
  assert.match(f.why, /did not recover through the watchdog/)
})

test('stall drill: a stall from before the kill is not the resume', async () => {
  const d = canary.stallDrill({ toolCalled: async () => true, kill: () => ({ ok: true }), now: () => 5000 })
  const { marks, mark } = markLog()
  await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, mark)
  await d.tick({ session: { state: 'working', pid: 43, stall: { at: new Date(1000).toISOString(), resumed: true } }, phases: [] }, mark)
  assert.deepStrictEqual(marks, ['drill: session ended'])
  assert.strictEqual(d.finish({ session: { state: 'ended' }, phases: [1, 2] }).why, 'the run recovered another way')
})

test('stall drill: one that never fired, or could not end the session, fails', async () => {
  assert.match(canary.stallDrill({ toolCalled: async () => false, kill: () => ({ ok: true }) }).finish({ session: { state: 'ended' }, phases: [1, 2] }).why, /finished before the drill/)
  const d = canary.stallDrill({ toolCalled: async () => true, kill: () => ({ ok: false, why: 'the pid now belongs to a different process' }) })
  const f = await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, () => {})
  assert.strictEqual(f.seen, 'the pid now belongs to a different process')
})

test('stall drill: waits for the run to be on record before ending the turn', async () => {
  const killed = []
  const d = canary.stallDrill({ toolCalled: async () => true, kill: (s) => (killed.push(s.pid), { ok: true }) })
  const { mark } = markLog()
  // A real session calls tools before it records the run, and the watchdog
  // resumes only a run it knows: a kill then would test nothing.
  assert.strictEqual(await d.tick({ session: { state: 'working', pid: 42 }, phases: [] }, mark), null)
  assert.deepStrictEqual(killed, [])
  await d.tick({ session: { state: 'working', pid: 42 }, phases: [], runActive: true }, mark)
  assert.deepStrictEqual(killed, [42])
})

test('host drill: restarts, waits for the wait to come back, then lets the press go', async () => {
  const seen = [{ state: 'interrupted' }, null, { state: 'waiting', wait: { kind: 'review' } }]
  let restarts = 0
  const d = canary.hostDrill({ restart: async () => (restarts++, { ok: true }), session: async () => seen.shift(), sleep: async () => {}, now: () => 0 })
  // interrupted is a dead state, so a host that reads back interrupted fails.
  const { mark } = markLog()
  await assert.rejects(d.beforePress(mark), (e) => e instanceof canary.DrillFailure && e.failure.expected === 'the wait restored after the restart' && /dropped it/.test(e.failure.why))
  const ok = canary.hostDrill({ restart: async () => (restarts++, { ok: true }), session: async () => seen.shift() || { state: 'waiting' }, sleep: async () => {}, now: () => 0 })
  const log = markLog()
  await ok.beforePress(log.mark)
  assert.deepStrictEqual(log.marks, ['drill: host restarted', 'drill: wait restored'])
  assert.strictEqual(ok.finish({}), null)
  assert.strictEqual(restarts, 2)
})

test('host drill: a wait that does not come back fails at its limit; a failed restart fails at once', async () => {
  let t = 0
  const d = canary.hostDrill({ restart: async () => ({ ok: true }), session: async () => ({ state: 'queued' }), sleep: async () => (t += 1000), now: () => t, restoreMs: 3000 })
  await assert.rejects(d.beforePress(() => {}), (e) => e.failure.why === 'not within 3s' && e.failure.seen === 'session queued')
  const down = canary.hostDrill({ restart: async () => ({ ok: false, why: 'host start: port busy' }), session: async () => assert.fail('no host to ask') })
  await assert.rejects(down.beforePress(() => {}), (e) => e.failure.expected === 'the host started again' && e.failure.seen === 'host start: port busy')
  assert.match(canary.hostDrill({ restart: async () => ({ ok: true }), session: async () => null }).finish({}).why, /never reached the final wait/)
})

test('follow: a drill failure raised from a press ends the run with that failure', async () => {
  const obs = [{ session: { state: 'waiting', wait: { kind: 'review' } }, phases: [1, 2], pressed: false, bucket: 'backlog' }]
  const r = await canary.follow({
    observe: async () => obs[0],
    onReach: async (step) => {
      if (step.id === 'waiting on the final review') throw new canary.DrillFailure({ expected: 'the wait restored after the restart', seen: 'no session', why: 'not within 60s' })
    },
    sleep: async () => {},
  })
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.failure.expected, 'the wait restored after the restart')
  assert.strictEqual(r.states.at(-1).id, 'waiting on the final review')
})

test('killSession: signals only the process the host recorded', () => {
  const sent = []
  const signal = (pid) => sent.push(pid)
  assert.deepStrictEqual(canary.killSession({ pid: 42, pidStart: 'Mon 10:00' }, { start: () => 'Mon 10:00', signal }), { ok: true, why: null })
  // Stays silent: a reused pid, a missing start time, a gone process.
  assert.strictEqual(canary.killSession({ pid: 42, pidStart: 'Mon 10:00' }, { start: () => 'Tue 09:00', signal }).ok, false)
  assert.strictEqual(canary.killSession({ pid: 42 }, { start: () => 'Mon 10:00', signal }).ok, false)
  assert.strictEqual(canary.killSession({ pid: 42, pidStart: 'Mon 10:00' }, { start: () => null, signal }).ok, false)
  assert.deepStrictEqual(sent, [42])
})

test('transcriptHasToolCall: an assistant tool_use line, and nothing else', () => {
  const dir = tmp()
  const f = path.join(dir, 't.jsonl')
  assert.strictEqual(canary.transcriptHasToolCall(f), false, 'no transcript yet')
  fs.writeFileSync(f, JSON.stringify({ at: 'x', message: { type: 'system', subtype: 'init', note: 'tool_use' } }) + '\nnot json tool_use\n')
  assert.strictEqual(canary.transcriptHasToolCall(f), false)
  fs.appendFileSync(f, JSON.stringify({ at: 'x', message: { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } } }) + '\n')
  assert.strictEqual(canary.transcriptHasToolCall(f), true)
})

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

/**
 * One real run: a temp HOME and temp dir of its own, so anything written
 * outside the scratch project shows up as a file where none belongs.
 */
async function realRun({ stub = '', drill = null, limits = {} } = {}) {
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
  const code = await canary.canaryCommand(['run', '--claude', STUB, ...(drill ? ['--drill', drill] : []), '--json'], { out: { write: (s) => out.push(s) }, engine: ENGINE, hubDir: hub, env, tmpRoot: scratchRoot, version: 'test', limits, pollMs: 100 })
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

/* --- the drills, for real (phase 2) --- */

const ids = (r) => r.result.states.map((x) => x.id)

// bug-windows-canary-eval-red: the stall drill ends a session only when the
// pid still has the start time the host recorded, and Windows has no start
// time to read (`env/sandbox.js` procStart). So there the drill is refused up
// front, by name, instead of building a project and failing at the kill.
test('run --drill stall on Windows is refused before anything is built, saying why', async () => {
  const root = tmp()
  const out = []
  const code = await canary.canaryCommand(['run', '--claude', STUB, '--drill', 'stall'], { out: { write: (s) => out.push(s) }, engine: ENGINE, hubDir: path.join(root, 'hub'), tmpRoot: path.join(root, 'tmp'), platform: 'win32' })
  assert.strictEqual(code, 1)
  assert.match(out.join(''), /the stall drill cannot run on Windows/)
  assert.match(out.join(''), /--drill host/)
  assert.strictEqual(fs.existsSync(path.join(root, 'hub')), false, 'no result was written')
  assert.strictEqual(fs.existsSync(path.join(root, 'tmp')), false, 'no scratch project was built')
})

// Stays silent: the host drill needs no start time, and the stall drill is
// fine wherever `ps` answers.
test('only the stall drill, and only on Windows, is refused', () => {
  assert.strictEqual(canary.drillRefusal('host', 'win32'), null)
  assert.strictEqual(canary.drillRefusal(null, 'win32'), null)
  assert.strictEqual(canary.drillRefusal('stall', 'darwin'), null)
  assert.strictEqual(canary.drillRefusal('stall', 'linux'), null)
  assert.match(canary.drillRefusal('stall', 'win32'), /Windows/)
})

const NO_STALL_DRILL = process.platform === 'win32' && 'the stall drill cannot run on Windows: no process start time to check the pid against'

test('run --drill stall: the session is ended mid-turn, resumed once, and the run completes', { timeout: 120_000, skip: NO_STALL_DRILL }, async () => {
  const r = await realRun({ drill: 'stall' })
  assert.strictEqual(r.code, 0, JSON.stringify(r.result.failure))
  assert.strictEqual(r.result.drill, 'stall')
  assert.deepStrictEqual(ids(r), ['queued', 'working', 'drill: session ended', 'drill: stalled, resumed once', ...canary.STEPS.slice(2).map((x) => x.id)])
  assert.deepStrictEqual(walk(r.scratchRoot), [])
  assert.deepStrictEqual(walk(r.home), [])
})

// The stub's SIGTERM handler runs only once its pause is over, so it builds
// both phases in the same process and then records a stop: the run
// completes, with no resume. That is a recovery by another path.
test('run --drill stall: a run that completes with no resume fails the drill, naming both', { timeout: 120_000, skip: NO_STALL_DRILL }, async () => {
  const r = await realRun({ stub: 'stop-on-term', drill: 'stall' })
  assert.strictEqual(r.code, 1)
  assert.strictEqual(r.result.failure.expected, 'one automatic resume after the kill')
  assert.match(r.result.failure.why, /recovered another way|did not recover through the watchdog/)
  assert.match(r.result.failure.seen, /^session /)
  assert.ok(ids(r).includes('drill: session ended'))
  assert.deepStrictEqual(walk(r.scratchRoot), [])
})

test('run --drill host: the host restarts at the final wait, the wait is restored, and the press wakes it', { timeout: 120_000 }, async () => {
  const r = await realRun({ drill: 'host' })
  assert.strictEqual(r.code, 0, JSON.stringify(r.result.failure))
  assert.deepStrictEqual(ids(r), [...canary.STEPS.slice(0, 5).map((x) => x.id), 'drill: host restarted', 'drill: wait restored', ...canary.STEPS.slice(5).map((x) => x.id)])
  assert.deepStrictEqual(walk(r.scratchRoot), [], 'the restarted host was stopped and the scratch removed')
  assert.deepStrictEqual(walk(r.home), [])
})

test('run --drill host: a wake that never claims the verdict fails at its limit', { timeout: 120_000 }, async () => {
  const r = await realRun({ stub: 'deaf', drill: 'host', limits: { 'verdict claimed': 2000 } })
  assert.strictEqual(r.code, 1)
  assert.strictEqual(r.result.failure.expected, 'verdict claimed')
  assert.match(r.result.failure.why, /not within 2s/)
  assert.ok(ids(r).includes('drill: wait restored'))
  assert.deepStrictEqual(walk(r.scratchRoot), [])
})
