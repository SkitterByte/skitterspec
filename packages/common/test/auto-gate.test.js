'use strict'

/**
 * The auto review gate (feat-auto-review-gate phase 2): in an autonomous run,
 * `git commit` in the spec's worktree is refused while the reviewers' reading
 * of the current diff holds a blocking finding, or was not made for that diff.
 *
 * Two halves, as every gate suite here. The pure half carries the states and
 * the offer. The CLI half drives the real engine and the real hook against a
 * scratch repo with a bring-your-own reviewer whose output the test controls.
 *
 * MOST OF THE CLI HALF IS STAYS-SILENT, on purpose: a refused commit is an
 * accusation (`.claude/rules/negative-checks.md` rule 3), so every healthy
 * configuration — no reviewers, a supervised run, the gate off, no run record,
 * an unreadable one — has a case asserting the commit goes through.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const { run } = require('../src/cli.js')
const ag = require('../src/env/autogate.js')
const { HOOK_SCRIPT } = require('../src/env/hooks.js')

const HOOK = path.join(__dirname, '..', 'assets', 'hooks', path.basename(HOOK_SCRIPT))
const ENGINE = path.join(__dirname, '..', 'bin', 'skitterspec.js')
const posix = process.platform !== 'win32'

/* ==========================================================================
 * The pure half
 * ========================================================================== */

const withReviewer = { review: { reviewers: [{ name: 'r', command: 'x' }] }, auto: { gate: 'blocking' } }
const autoRun = (over = {}) => ({ spec: 'feat-x', active: true, mode: 'auto', gate: 'blocking', startPhase: 1, phases: [], ...over })
const reading = (over = {}) => ({ diffHash: 'H1', blocking: [], ran: true, outcomes: [{ name: 'r', state: 'clean', detail: null }], ...over })
const judge = (over = {}) => ag.autoGateState({ config: withReviewer, record: autoRun(), gate: reading(), currentHash: 'H1', spec: 'feat-x', ...over })

test('gateFrom: flags are blocking, ran needs every reviewer to have read it', () => {
  const g = ag.gateFrom({
    diffHash: 'H',
    checks: [
      { level: 'flag', file: 'a.js', line: 3, note: 'bug', source: 'r' },
      { level: 'confirm', file: 'b.js', line: null, note: 'maybe', source: 'r' },
    ],
    outcomes: [{ name: 'r', state: 'findings', count: 2 }],
  })
  assert.deepStrictEqual(g.blocking, [{ file: 'a.js', line: 3, note: 'bug', source: 'r' }])
  assert.strictEqual(g.ran, true)
  assert.strictEqual(ag.gateFrom({ diffHash: 'H', checks: [], outcomes: [{ name: 'r', state: 'cached' }] }).ran, true)
  for (const state of ['failed', 'timeout', 'missing']) {
    assert.strictEqual(ag.gateFrom({ diffHash: 'H', checks: [], outcomes: [{ name: 'r', state: 'clean' }, { name: 's', state }] }).ran, false, state)
  }
  assert.strictEqual(ag.gateFrom({ diffHash: 'H', checks: [], outcomes: [] }).ran, false, 'no outcome is no review')
})

test('each state', () => {
  assert.strictEqual(judge().state, 'clear')
  const b = judge({ gate: reading({ blocking: [{ file: 'a.js', line: 1, note: 'n', source: 'r' }] }) })
  assert.strictEqual(b.state, 'blocking')
  assert.strictEqual(b.blocking.length, 1)
  assert.strictEqual(judge({ gate: null }).state, 'not-run')
  assert.strictEqual(judge({ gate: reading({ ran: false, outcomes: [{ name: 'r', state: 'timeout' }] }) }).state, 'not-run')
  assert.match(judge({ gate: reading({ ran: false, outcomes: [{ name: 'r', state: 'timeout' }] }) }).reason, /reviewer did not run.*r: timeout/)
  assert.strictEqual(judge({ currentHash: 'H2' }).state, 'stale')
  assert.strictEqual(judge({ currentHash: null }).state, 'stale', 'an unreadable tree is never matched to a review')
  for (const s of ['blocking', 'not-run', 'stale']) assert.ok(ag.REFUSING.includes(s))
  assert.ok(!ag.refuses(judge()))
})

test('the offer is present only on not-run, and only until it is spent', () => {
  assert.ok(judge({ gate: null }).offer, 'not-run declares it')
  assert.strictEqual(judge({ gate: null }).offer.kind, 'bypass')
  assert.match(judge({ gate: null }).offer.command, /spec-env run unreviewed feat-x/)
  for (const over of [{}, { currentHash: 'H2' }, { gate: reading({ blocking: [{ file: 'a', note: 'n' }] }) }]) {
    assert.ok(!judge(over).offer, `${judge(over).state} declares none`)
  }
  const spent = ag.markOffered(autoRun(), { phase: 1 })
  assert.strictEqual(spent.marked, true)
  assert.ok(!judge({ gate: null, record: spent.record }).offer, 'once per phase')
  assert.strictEqual(ag.markOffered(spent.record, { phase: 1 }).marked, false)
  // The next phase is a new obligation, with its own one offer.
  const next = { ...spent.record, phases: [{ n: 1 }] }
  assert.ok(judge({ gate: null, record: next }).offer)
})

test('a bypass is taken only past an unrun review, and binds to that diff', () => {
  const notRun = judge({ gate: null })
  const taken = ag.recordBypass(autoRun(), { judged: notRun, currentHash: 'H1', at: 'T' })
  assert.strictEqual(taken.ok, true)
  assert.strictEqual(judge({ gate: null, record: taken.record }).state, 'bypassed')
  assert.strictEqual(judge({ gate: null, record: taken.record, currentHash: 'H9' }).state, 'not-run', 'another diff is not covered')
  assert.strictEqual(ag.recordBypass(autoRun(), { judged: judge({ gate: reading({ blocking: [{ file: 'a', note: 'n' }] }) }), currentHash: 'H1', at: 'T' }).ok, false)
  assert.strictEqual(ag.recordBypass(autoRun(), { judged: judge({ currentHash: 'H2' }), currentHash: 'H2', at: 'T' }).ok, false)
})

test('stays silent: no reviewers, supervised, gate off, no record, an ended one, an unreadable one', () => {
  const cases = [
    { config: { review: { reviewers: [] } } },
    { record: autoRun({ mode: 'supervised' }) },
    { config: { ...withReviewer, auto: { gate: 'off' } }, record: autoRun({ gate: undefined }) },
    { record: autoRun({ gate: 'off' }) },
    { record: null },
    { record: autoRun({ active: false }) },
    { record: null, corrupt: true },
  ]
  for (const over of cases) {
    const j = judge({ gate: null, ...over })
    assert.strictEqual(j.state, 'off', JSON.stringify(over))
    assert.ok(!ag.refuses(j))
    assert.ok(!j.offer)
  }
})

test('phaseReview: outcome and rounds, judged without the tree', () => {
  const base = { config: withReviewer, record: autoRun(), phase: 1 }
  assert.deepStrictEqual(ag.phaseReview({ ...base, gate: reading() }), { outcome: 'clean', rounds: 1 })
  assert.deepStrictEqual(ag.phaseReview({ ...base, gate: reading(), rounds: '3' }), { outcome: 'clean', rounds: 3 })
  assert.deepStrictEqual(ag.phaseReview({ ...base, gate: null }), { outcome: 'not-run', rounds: 0 })
  assert.deepStrictEqual(ag.phaseReview({ ...base, config: { review: { reviewers: [] } } }), { outcome: 'unreviewed', rounds: 0 })
  const taken = ag.recordBypass(autoRun(), { judged: judge({ gate: null }), currentHash: 'H1', at: 'T' }).record
  assert.strictEqual(ag.phaseReview({ ...base, record: taken, gate: null }).outcome, 'bypassed')
})

/* ==========================================================================
 * The CLI half — the real engine, the real hook
 * ========================================================================== */

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

// A repo with one spec in a worktree, uncommitted work in it, and (unless
// `reviewers: false`) one reviewer that prints whatever `answer` holds.
function scaffold({ reviewers = true, auto = {} } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-autogate-')))
  const answer = path.join(os.tmpdir(), `${path.basename(dir)}-answer.jsonl`)
  fs.writeFileSync(answer, '')
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  const review = { reader: 'local', serve: 'never', ...(reviewers ? { reviewers: [{ name: 'stub', command: `cat '${answer}'`, timeout: 10 }] } : {}) }
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, review, auto }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  fs.writeFileSync(path.join(dir, 'app.js'), 'one\ntwo\n')
  const specDir = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(specDir, { recursive: true })
  fs.writeFileSync(path.join(specDir, '00-overview.md'), '# X\n\n> **Stack:** worktree\n')
  fs.writeFileSync(path.join(specDir, '01-one.md'), '# Phase 1 — One 🔄\n\n- [ ] Do it\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  fs.writeFileSync(path.join(wt, 'app.js'), 'one\nTWO\n')
  return { dir, wt, answer }
}

function cleanup({ dir, answer }) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
  fs.rmSync(answer, { force: true })
}

async function cli(argv) {
  const orig = process.stdout.write
  const origCode = process.exitCode
  let out = ''
  // Strings only: under `node --test` the runner reports through this same
  // stdout as serialized Buffers, and one flushed mid-call would corrupt the
  // JSON a case parses. The engine writes strings.
  process.stdout.write = (chunk, ...rest) => {
    if (typeof chunk !== 'string') return orig.call(process.stdout, chunk, ...rest)
    out += chunk
    return true
  }
  process.exitCode = 0
  let code
  try {
    await run(argv)
  } finally {
    code = process.exitCode
    process.stdout.write = orig
    process.exitCode = origCode
  }
  return { out, code }
}

const startAuto = (s) => cli(['spec-env', 'run', 'resolve', 'feat-alpha', '--auto', '--dir', s.dir, '--json'])
const render = (s) => cli(['spec-env', 'review', 'feat-alpha', '--run-reviewers', '--phase', '1', '--dir', s.dir, '--json'])
const check = (s, ...extra) => cli(['spec-env', 'review', 'gate', 'feat-alpha', '--check', '--for-command', 'git commit -m "phase 1"', '--dir', s.wt, ...extra])
const gateJson = async (s) => JSON.parse((await cli(['spec-env', 'review', 'gate', 'feat-alpha', '--dir', s.wt, '--json'])).out)

const FLAG = JSON.stringify({ path: 'app.js', line: 2, severity: 'ERROR', message: 'TWO should be two' }) + '\n'

function runHook(cwd) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ session_id: 's', cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m "phase 1"' } }),
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SKITTERSPEC_BIN: ENGINE },
  })
  try {
    return JSON.parse(res.stdout).hookSpecificOutput
  } catch {
    return null
  }
}

test('a blocking finding refuses the commit, through the engine and the hook', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    fs.writeFileSync(s.answer, FLAG)
    const page = JSON.parse((await render(s)).out)
    assert.strictEqual(page.gate.blocking.length, 1, 'review --json prints the gate')
    assert.strictEqual(page.gate.ran, true)
    const got = await check(s)
    assert.strictEqual(got.code, 1)
    assert.match(got.out, /auto review gate: blocking/)
    assert.match(got.out, /app\.js:2 — TWO should be two/)
    assert.doesNotMatch(got.out, /offer:/, 'a finding is never offered past')
    const hook = runHook(s.wt)
    assert.strictEqual(hook && hook.permissionDecision, 'deny')
    assert.match(hook.permissionDecisionReason, /autonomous run's review gate/)
    assert.doesNotMatch(hook.permissionDecisionReason, /press a verdict/)
  } finally {
    cleanup(s)
  }
})

test('a clean review lets the commit through; changing the diff makes it stale', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    await render(s)
    assert.strictEqual((await check(s)).code, 0, 'reviewed, nothing blocking')
    assert.strictEqual(runHook(s.wt), null)
    fs.writeFileSync(path.join(s.wt, 'app.js'), 'one\nTHREE\n')
    const got = await check(s)
    assert.strictEqual(got.code, 1)
    assert.match(got.out, /auto review gate: stale/)
    assert.strictEqual((await gateJson(s)).auto.state, 'stale')
  } finally {
    cleanup(s)
  }
})

test('no render at all is not-run, with the offer once; taking it lets this diff through', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    const first = await gateJson(s)
    assert.strictEqual(first.auto.state, 'not-run')
    assert.ok(first.auto.offer, 'declared')
    assert.strictEqual(first.state, 'clear', 'the verdict gate is untouched')
    // Raising it spends it.
    await cli(['spec-env', 'review', 'gate', 'feat-alpha', '--dir', s.wt, '--json', '--offered'])
    assert.ok(!(await gateJson(s)).auto.offer, 'once per phase')
    assert.strictEqual((await check(s)).code, 1, 'the guard still refuses')
    const taken = await cli(['spec-env', 'run', 'unreviewed', 'feat-alpha', '--dir', s.dir])
    assert.strictEqual(taken.code, 0, taken.out)
    assert.strictEqual((await check(s)).code, 0, 'the operator chose it, on the record')
    const status = JSON.parse((await cli(['spec-env', 'run', 'status', 'feat-alpha', '--dir', s.dir, '--json'])).out)
    assert.strictEqual(status.record.review.bypasses.length, 1)
    assert.strictEqual(status.record.gate, 'blocking', 'run status prints the gate')
  } finally {
    cleanup(s)
  }
})

test('a reviewer that did not run is not-run, never a pass', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    fs.writeFileSync(s.answer, 'this is not a diagnostic\n')
    await render(s)
    const got = await check(s)
    assert.strictEqual(got.code, 1)
    assert.match(got.out, /auto review gate: not-run/)
    assert.match(got.out, /reviewer did not run/)
    assert.match(got.out, /offer: Commit this phase unreviewed/)
    // A finding cannot be bypassed.
    const refused = await cli(['spec-env', 'run', 'unreviewed', 'feat-alpha', '--dir', s.dir])
    assert.strictEqual(refused.code, 0, 'not-run CAN be bypassed')
    fs.writeFileSync(path.join(s.wt, 'app.js'), 'one\nFOUR\n')
    fs.writeFileSync(s.answer, FLAG)
    await render(s)
    const blocked = await cli(['spec-env', 'run', 'unreviewed', 'feat-alpha', '--dir', s.dir])
    assert.strictEqual(blocked.code, 1)
    assert.match(blocked.out, /only an unrun review/)
  } finally {
    cleanup(s)
  }
})

test('run phase records the review outcome and rounds', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    await render(s)
    await cli(['spec-env', 'run', 'phase', 'feat-alpha', '1', '--commit', 'abc1234', '--rounds', '2', '--dir', s.dir])
    await cli(['spec-env', 'run', 'stop', 'feat-alpha', '--reason', 'still blocking', '--kind', 'review', '--dir', s.dir])
    const status = JSON.parse((await cli(['spec-env', 'run', 'status', 'feat-alpha', '--dir', s.dir, '--json'])).out)
    assert.deepStrictEqual(status.record.phases[0].review, { outcome: 'clean', rounds: 2 })
    assert.strictEqual(status.record.stops[0].kind, 'review')
  } finally {
    cleanup(s)
  }
})

/* ---- stays silent ------------------------------------------------------- */

test('stays silent with no reviewers configured', { skip: !posix }, async () => {
  const s = scaffold({ reviewers: false })
  try {
    await startAuto(s)
    assert.strictEqual((await check(s)).code, 0)
    assert.strictEqual(runHook(s.wt), null)
    assert.strictEqual((await gateJson(s)).auto.state, 'off')
  } finally {
    cleanup(s)
  }
})

test('stays silent on a supervised run', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await cli(['spec-env', 'run', 'resolve', 'feat-alpha', '--supervised', '--dir', s.dir])
    fs.writeFileSync(s.answer, FLAG)
    await render(s)
    assert.strictEqual((await check(s)).code, 0, 'a person is the gate there; findings stay checks')
  } finally {
    cleanup(s)
  }
})

test('stays silent with auto.gate "off"', { skip: !posix }, async () => {
  const s = scaffold({ auto: { gate: 'off' } })
  try {
    await startAuto(s)
    fs.writeFileSync(s.answer, FLAG)
    await render(s)
    assert.strictEqual((await check(s)).code, 0)
    assert.match((await gateJson(s)).auto.reason, /auto\.gate is off/)
  } finally {
    cleanup(s)
  }
})

test('stays silent on a spec with no run record', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    fs.writeFileSync(s.answer, FLAG)
    await render(s)
    assert.strictEqual((await check(s)).code, 0)
  } finally {
    cleanup(s)
  }
})

test('stays silent on an unreadable run record', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    fs.writeFileSync(path.join(s.dir, '.spec-env', 'runs', 'feat-alpha.json'), '{ not json')
    assert.strictEqual((await check(s)).code, 0)
    assert.match((await gateJson(s)).auto.reason, /not readable/)
  } finally {
    cleanup(s)
  }
})

test('stays silent on a commit outside the spec\'s worktree', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    fs.writeFileSync(s.answer, FLAG)
    await render(s)
    const got = await cli(['spec-env', 'review', 'gate', 'feat-alpha', '--check', '--for-command', 'git commit -m x', '--dir', s.dir])
    assert.strictEqual(got.code, 0, 'the primary checkout is not this spec\'s commit')
  } finally {
    cleanup(s)
  }
})

test('stays silent on a command that is not a commit', { skip: !posix }, async () => {
  const s = scaffold()
  try {
    await startAuto(s)
    const got = await cli(['spec-env', 'review', 'gate', 'feat-alpha', '--check', '--for-command', 'git status', '--dir', s.wt])
    assert.strictEqual(got.code, 0)
    assert.doesNotMatch(got.out, /auto review gate/)
  } finally {
    cleanup(s)
  }
})
