'use strict'

/**
 * The agent's turn (feat-turn-engine phase 1): a post validated, each item's
 * state derived from the answer files, new items found against the previous
 * turn, and `spec-env turn post|show` over a real repo.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting only that a turn
 * is written. The weight is in what derivation must NOT do: mark everything
 * new on the first turn, mark anything new on an identical re-post, count a
 * held (unread) answer as done, count a verdict from before the review was
 * asked for, or refuse a post because a store could not be read. Timestamps
 * are computed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const turn = require('../src/env/turn.js')
const { run } = require('../src/cli.js')
const { reviewOutPath } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()

const post = (items, extra = {}) => {
  const v = turn.validateTurn({ message: 'Phase 5 is built, but I need you.', items, ...extra })
  assert.ok(v.ok, v.reason)
  return v.turn
}

const Q = { type: 'question', title: 'Which resource group?', ref: { question: 'q1' } }
const S = { type: 'steps', title: 'Run two checks on Demo', ref: { phase: 2, step: [1, 2] } }
const R = { type: 'review', title: 'Phase 2, 4 files', ref: { phases: [2] } }

const phases = (stepsDone = [false, false]) =>
  new Map([[2, { done: false, steps: stepsDone.map((d, i) => ({ n: i + 1, done: d })), proof: { passed: false } }]])

const ctx = (over = {}) => ({
  questions: [{ id: 'q1', text: 'Which?', options: [{ value: 'a', label: 'Group A' }], answer: null }],
  entries: [],
  decisions: [],
  phases: phases(),
  ...over,
})

const answered = (claimedAt) => [{ id: 'q1', text: 'Which?', options: [{ value: 'a', label: 'Group A' }], answer: { code: '111111', at: iso(-5000), via: 'page', option: 'a', text: null, claimedAt } }]

// ── validation ──────────────────────────────────────────────────────────────

test('validate: a good post is shaped, ids come from refs, steps sort and dedupe', () => {
  const t = post([Q, S, R])
  assert.deepStrictEqual(t.items.map((i) => i.id), ['q1', 'p2s1-2', 'review-2'])
  assert.deepStrictEqual(t.items[1].ref, { phase: 2, steps: [1, 2] })
  const one = post([{ type: 'message', title: 'Ask the CTO', ref: { phase: 2, step: 3 }, id: 'cto' }])
  assert.deepStrictEqual(one.items[0], { id: 'cto', type: 'message', title: 'Ask the CTO', ref: { phase: 2, steps: [3] } })
})

test('validate: each refusal says why', () => {
  const bad = [
    [{}, /message/],
    [{ message: 'x', items: 'no' }, /list/],
    [{ message: 'x', items: [{ type: 'poll', title: 't', ref: {} }] }, /type is one of/],
    [{ message: 'x', items: [{ type: 'question', title: 't', ref: { question: 'nope' } }] }, /question id/],
    [{ message: 'x', items: [{ type: 'steps', title: 't', ref: { phase: 2 } }] }, /step/],
    [{ message: 'x', items: [{ type: 'review', title: 't', ref: { phases: [] } }] }, /phases/],
    [{ message: 'x', items: [{ type: 'question', title: '', ref: { question: 'q1' } }] }, /title/],
    [{ message: 'x', items: [Q, Q] }, /used twice/],
    [{ message: 'x', items: [{ ...Q, id: 'Bad Id' }] }, /id is short/],
    [{ message: 'x', items: Array.from({ length: 13 }, (_, i) => ({ type: 'question', title: 't', ref: { question: `q${i + 1}` } })) }, /at most 12/],
  ]
  for (const [raw, why] of bad) {
    const v = turn.validateTurn(raw)
    assert.strictEqual(v.ok, false, JSON.stringify(raw))
    assert.match(v.reason, why)
  }
})

// ── derivation ──────────────────────────────────────────────────────────────

test('derive: the first not done is current, the rest later; the first turn marks nothing new', () => {
  const t = turn.deriveTurn(post([Q, S, R]), null, ctx(), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(t.turn, 1)
  assert.deepStrictEqual(t.items.map((i) => i.state), ['current', 'later', 'later'])
  assert.deepStrictEqual(t.items.map((i) => i.new), [false, false, false])
  assert.strictEqual(turn.currentItem(t).id, 'q1')
})

test('derive: a held answer is not done; a claimed one is, with what was given', () => {
  const held = turn.deriveTurn(post([Q, S]), null, ctx({ questions: answered(null) }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(held.items[0].state, 'current', 'an answer nobody has read yet is not done')
  const read = turn.deriveTurn(post([Q, S]), null, ctx({ questions: answered(iso(-1000)) }), { at: iso(), spec: 'feat-x' })
  assert.deepStrictEqual(read.items.map((i) => i.state), ['done', 'current'])
  assert.strictEqual(read.items[0].answer.text, 'Group A')
})

test('derive: steps are done when ticked, or every press was read and passed', () => {
  const ticked = turn.deriveTurn(post([S]), null, ctx({ phases: phases([true, true]) }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(ticked.items[0].state, 'done')
  const half = turn.deriveTurn(post([S]), null, ctx({ phases: phases([true, false]) }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(half.items[0].state, 'current')
  const entries = [
    { id: 'a', phase: 2, step: 1, kind: 'done', at: iso(-3000), claimedAt: iso(-2000) },
    { id: 'b', phase: 2, step: 2, kind: 'result', text: 'healthy\nmore', at: iso(-3000), claimedAt: iso(-2000), verdict: { kind: 'pass', why: 'ok' } },
  ]
  const pressed = turn.deriveTurn(post([S]), null, ctx({ entries }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(pressed.items[0].state, 'done')
  assert.strictEqual(pressed.items[0].answer.text, 'healthy')
  const failed = entries.map((e) => (e.id === 'b' ? { ...e, verdict: { kind: 'fail', why: 'no' } } : e))
  assert.strictEqual(turn.deriveTurn(post([S]), null, ctx({ entries: failed }), { at: iso(), spec: 'feat-x' }).items[0].state, 'current', 'a result judged fail leaves the step open')
})

test('derive: a review is done only by a verdict recorded after it was asked for', () => {
  const asked = iso(-10000)
  const first = turn.deriveTurn(post([R]), null, ctx({ decisions: [{ verdict: 'commit', at: iso(-20000) }] }), { at: asked, spec: 'feat-x' })
  assert.strictEqual(first.items[0].state, 'current', 'an older phase\'s verdict does not answer this review')
  const again = turn.deriveTurn(post([R]), first, ctx({ decisions: [{ verdict: 'commit', at: iso(-20000) }, { verdict: 'commit-continue', at: iso(-5000) }] }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(again.items[0].since, asked, 'an item keeps the moment it first appeared')
  assert.strictEqual(again.items[0].state, 'done')
  assert.strictEqual(again.items[0].answer.text, 'commit-continue')
})

// bug-rearmed-review-shown-done: a phase stopped at its manual steps, the
// page's Commit committed its code, the steps passed, and the phase's review
// was armed and posted again. The same id kept the first `since`, so the
// earlier Commit answered the new review, and the page offered no verdict
// while the gate waited for one.
test('derive: a review armed again after its last verdict is asked again, not done', () => {
  const asked = iso(-60000)
  const first = turn.deriveTurn(post([R]), null, ctx(), { at: asked, spec: 'feat-x' })
  const decisions = [{ verdict: 'commit', at: iso(-40000) }]
  const rearmed = turn.deriveTurn(post([R]), first, ctx({ decisions, gate: { armed: true, armedAt: iso(-20000), phase: '2' } }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(rearmed.items[0].state, 'current', 'the gate owes a verdict newer than the last one')
  assert.strictEqual(rearmed.items[0].answer, undefined)
})

test('derive: stays silent: a re-post after the verdict keeps the review done', () => {
  const asked = iso(-60000)
  const first = turn.deriveTurn(post([R]), null, ctx(), { at: asked, spec: 'feat-x' })
  const decisions = [{ verdict: 'commit', at: iso(-20000) }]
  for (const gate of [{ armed: false, armedAt: null }, { armed: true, armedAt: iso(-50000), phase: '2' }, null]) {
    const reply = turn.deriveTurn(post([R]), first, ctx({ decisions, gate }), { at: iso(), spec: 'feat-x' })
    assert.strictEqual(reply.items[0].state, 'done', `gate ${JSON.stringify(gate)}: the verdict answered the arming it came after`)
    assert.strictEqual(reply.items[0].answer.text, 'commit')
  }
})

test('derive: new marks only what the previous turn lacked, and an identical re-post marks nothing', () => {
  const first = turn.deriveTurn(post([Q, S]), null, ctx(), { at: iso(-5000), spec: 'feat-x' })
  const same = turn.deriveTurn(post([Q, S]), first, ctx(), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(same.turn, 2)
  assert.deepStrictEqual(same.items.map((i) => i.new), [false, false])
  const cto = { type: 'message', title: 'Ask the CTO', ref: { phase: 2, step: 3 }, id: 'cto' }
  const changed = turn.deriveTurn(post([Q, cto, S]), same, ctx(), { at: iso(), spec: 'feat-x', reply: { text: 'No Front Door yet', changed: true, at: iso() } })
  assert.deepStrictEqual(changed.items.map((i) => i.new), [false, true, false])
  assert.strictEqual(changed.reply.changed, true)
})

test('unresolved: a ref naming nothing is refused; a store that could not be read refuses nothing', () => {
  const t = post([{ type: 'question', title: 't', ref: { question: 'q9' } }, { type: 'steps', title: 't', ref: { phase: 2, step: 7 } }, { type: 'review', title: 't', ref: { phases: [4] } }, { type: 'proof', title: 't', ref: { phase: 2 } }])
  const c = ctx()
  assert.match(turn.unresolved(t.items[0], c), /no question q9/)
  assert.match(turn.unresolved(t.items[1], c), /no manual step 7/)
  assert.match(turn.unresolved(t.items[2], c), /no phase 4/)
  assert.strictEqual(turn.unresolved(t.items[3], c), null)
  const blind = { questions: null, entries: null, decisions: null, phases: null }
  for (const it of t.items) assert.strictEqual(turn.unresolved(it, blind), null, `${it.id}: cannot tell is not "no such thing"`)
})

test('reply: --changed without words, or words too long, are refused', () => {
  assert.deepStrictEqual(turn.shapeReply(null, false, 'x'), { reply: null })
  assert.match(turn.shapeReply('  ', true, 'x').reason, /needs its text/)
  assert.match(turn.shapeReply('a'.repeat(2001), false, 'x').reason, /longer/)
})

// ── the order rule ──────────────────────────────────────────────────────────

test('order: the current item lands, a later one is refused with both names, the rest are not this rule\'s business', () => {
  const t = turn.deriveTurn(post([Q, S, R]), null, ctx(), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(turn.orderRefusal(t, { kind: 'question', id: 'q1' }), null)
  assert.match(turn.orderRefusal(t, { kind: 'step', phase: 2, step: 2 }), /Run two checks on Demo.*Which resource group/)
  assert.match(turn.orderRefusal(t, { kind: 'review' }), /comes after/)
  assert.strictEqual(turn.orderRefusal(t, { kind: 'question', id: 'q7' }), null, 'a question the turn does not hold')
  assert.strictEqual(turn.orderRefusal(t, { kind: 'step', phase: 3, step: 1 }), null)
})

test('order stays silent: no turn, a finished turn, a malformed one', () => {
  assert.strictEqual(turn.orderRefusal(null, { kind: 'review' }), null)
  const over = turn.deriveTurn(post([Q]), null, ctx({ questions: answered(iso()) }), { at: iso(), spec: 'feat-x' })
  assert.strictEqual(turn.currentItem(over), null)
  assert.strictEqual(turn.orderRefusal(over, { kind: 'review' }), null)
  assert.strictEqual(turn.orderRefusal({ items: 'x' }, { kind: 'review' }), null)
})

// ── the CLI, over a real repo ───────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

async function cli(argv) {
  const orig = process.stdout.write
  const code = process.exitCode
  let out = ''
  process.stdout.write = (chunk) => {
    out += chunk
    return true
  }
  try {
    await run(argv)
  } finally {
    process.stdout.write = orig
  }
  const exit = process.exitCode
  process.exitCode = code
  return { out, exit }
}

const PHASE = '# Phase 2 — Domain 🔄\n\n> **Status:** In progress\n\n## Tasks\n\n- [x] Build\n\n## Manual steps\n\n- [ ] Check the API\n\n  ```sh\n  curl -s x\n  ```\n\n- [ ] Look at the badge\n'

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-turn-cli-')))
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  w('specs/.core/env.config.json', JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, guards: { baseIsLandingZone: true } }))
  w('.gitignore', '/.spec-env/\n')
  w('specs/in-progress/feat-x/00-overview.md', '# X\n\n> **Type:** Feature\n')
  w('specs/in-progress/feat-x/02-domain.md', PHASE)
  w('q.json', JSON.stringify({ text: 'Which way?', options: ['left', 'right'] }))
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  return dir
}

test('cli: post derives and writes beside the page, show reads it back, a re-post counts up', async () => {
  const dir = scaffold()
  try {
    assert.strictEqual((await cli(['spec-env', 'ask', 'feat-x', '--file', path.join(dir, 'q.json'), '--json', '--dir', dir])).exit, undefined)
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'I need two things.', by: 'SKS 1', items: [{ type: 'question', title: 'Which way?', ref: { question: 'q1' } }, { type: 'steps', title: 'Check the API', ref: { phase: 2, step: 1 } }] }))
    const posted = await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--json', '--dir', dir])
    assert.strictEqual(posted.exit, undefined, posted.out)
    const body = JSON.parse(posted.out).turn
    assert.deepStrictEqual(body.items.map((i) => i.state), ['current', 'later'])
    const file = turn.turnPath(reviewOutPath(dir, 'feat-x', null))
    assert.ok(fs.existsSync(file), 'the turn sits beside the page')
    assert.ok(!fs.readdirSync(path.join(dir, 'specs/in-progress/feat-x')).some((n) => n.includes('turn')), 'never in the spec folder')

    const shown = await cli(['spec-env', 'turn', 'show', 'feat-x', '--dir', dir])
    assert.match(shown.out, /turn 1 by SKS 1/)
    assert.match(shown.out, /▶ 1\. question: Which way\?/)

    await cli(['spec-env', 'ask', 'answer', 'feat-x', 'q1', '--option', 'left', '--dir', dir])
    const again = await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--reply', 'Left it is. Nothing changes.', '--json', '--dir', dir])
    const next = JSON.parse(again.out).turn
    assert.strictEqual(next.turn, 2)
    assert.deepStrictEqual(next.items.map((i) => i.state), ['done', 'current'])
    assert.deepStrictEqual(next.reply && [next.reply.text, next.reply.changed], ['Left it is. Nothing changes.', false])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// bug-rearmed-review-shown-done, as the skills run it: the turn is posted,
// THEN the gate is armed. Arming must re-read the posted turn, or a review an
// earlier verdict answered stays drawn as done while the gate waits.
test('cli: arming re-opens a posted review that an earlier verdict had answered', async () => {
  const dir = scaffold()
  try {
    const out = reviewOutPath(dir, 'feat-x', null)
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'Phase 2 waits on its steps.', items: [{ type: 'review', title: 'Phase 2', ref: { phases: [2] } }] }))
    assert.strictEqual((await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--json', '--dir', dir])).exit, undefined)
    // The page's Commit for the code, before the steps were worked.
    fs.writeFileSync(out.replace(/\.html$/, '') + '.notes.json', JSON.stringify({ version: 1, decisions: [{ verdict: 'commit', at: iso(1000), code: '653767' }] }))
    const reposted = await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--json', '--dir', dir])
    const before = JSON.parse(reposted.out).turn
    assert.strictEqual(before.items[0].state, 'done', 'posted before the arming, the earlier Commit still answers it')
    await new Promise((r) => setTimeout(r, 1100))
    const armed = await cli(['spec-env', 'review', 'arm', 'feat-x', '--phase', '2', '--dir', dir])
    assert.match(armed.out, /awaiting a verdict \(phase 2\)/)
    const after = turn.readTurn(out, 'feat-x').store
    assert.strictEqual(after.items[0].state, 'current', 'the arming owes a new verdict, so the page asks for one')
    assert.strictEqual(after.items[0].answer, undefined)
    assert.strictEqual(after.turn, before.turn, 'the same turn, read again, not a new one')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: stays silent: arming with no turn posted writes no turn', async () => {
  const dir = scaffold()
  try {
    await cli(['spec-env', 'review', 'arm', 'feat-x', '--phase', '2', '--dir', dir])
    assert.ok(!fs.existsSync(turn.turnPath(reviewOutPath(dir, 'feat-x', null))), 'nothing was posted, so nothing is drawn')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: a ref to nothing, bad JSON and --changed alone post nothing', async () => {
  const dir = scaffold()
  try {
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'x', items: [{ type: 'question', title: 'Gone', ref: { question: 'q4' } }] }))
    const none = await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--dir', dir])
    assert.strictEqual(none.exit, 1)
    assert.match(none.out, /no question q4.*nothing was posted/)
    fs.writeFileSync(t, '{')
    assert.match((await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--dir', dir])).out, /not readable JSON/)
    fs.writeFileSync(t, JSON.stringify({ message: 'x', items: [{ type: 'steps', title: 'Check', ref: { phase: 2, step: 1 } }] }))
    assert.match((await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--changed', '--dir', dir])).out, /--changed goes with --reply/)
    assert.ok(!fs.existsSync(turn.turnPath(reviewOutPath(dir, 'feat-x', null))), 'nothing was written')
    assert.match((await cli(['spec-env', 'turn', 'show', 'feat-x', '--dir', dir])).out, /no turn posted/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// bug-turn-after-teardown: `/no-spec` lands, then `down` forgets the specless
// record, and the closing reply has nothing to resolve. The page was left
// showing the agent "replying" for good.
test('cli: a torn-down specless branch whose turn is on disk still takes its closing reply', async () => {
  const dir = scaffold()
  try {
    const out = reviewOutPath(dir, 'fix-y', null)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    turn.writeTurn(out, { version: 1, spec: 'fix-y', turn: 1, posted: iso(-60000), message: 'Ready for review.', items: [{ id: 'review-1', type: 'review', title: 'fix-y, 1 file', ref: { phases: [1] }, state: 'current' }] })
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'Ready for review.', items: [{ type: 'review', title: 'fix-y, 1 file', ref: { phases: [1] } }] }))
    const r = await cli(['spec-env', 'turn', 'post', 'fix-y', '--file', t, '--reply', 'Landed on main.', '--json', '--dir', dir])
    assert.strictEqual(r.exit, undefined, r.out)
    const posted = JSON.parse(r.out).turn
    assert.strictEqual(posted.turn, 2)
    assert.strictEqual(posted.reply.text, 'Landed on main.')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stays silent: a name with no spec and no turn, or not a plain name, still refuses and writes nothing', async () => {
  const dir = scaffold()
  try {
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'x', items: [{ type: 'review', title: 'r', ref: { phases: [1] } }] }))
    const none = await cli(['spec-env', 'turn', 'post', 'fix-never', '--file', t, '--dir', dir])
    assert.strictEqual(none.exit, 1)
    assert.match(none.out, /not found/)
    assert.ok(!fs.existsSync(turn.turnPath(reviewOutPath(dir, 'fix-never', null))), 'nothing was written')
    const odd = await cli(['spec-env', 'turn', 'post', '../escape', '--file', t, '--dir', dir])
    assert.strictEqual(odd.exit, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cli: a single-pass spec with no phase files can post its review', async () => {
  const dir = scaffold()
  try {
    fs.mkdirSync(path.join(dir, 'specs/in-progress/bug-z'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'specs/in-progress/bug-z/00-overview.md'), '# Bug: Z\n\n> **Type:** Bug\n\n## Fix\n\n- [x] Fix it\n')
    const t = path.join(dir, 't.json')
    fs.writeFileSync(t, JSON.stringify({ message: 'Fixed.', items: [{ type: 'review', title: 'bug-z, 2 files', ref: { phases: [1] } }] }))
    const r = await cli(['spec-env', 'turn', 'post', 'bug-z', '--file', t, '--dir', dir])
    assert.strictEqual(r.exit, undefined, r.out)
    // A spec that has phase files still refuses a phase it does not have.
    fs.writeFileSync(t, JSON.stringify({ message: 'x', items: [{ type: 'review', title: 'r', ref: { phases: [7] } }] }))
    assert.match((await cli(['spec-env', 'turn', 'post', 'feat-x', '--file', t, '--dir', dir])).out, /no phase 7.*nothing was posted/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// bug-steps-before-their-commit: the turn a stop posts when its steps need the
// commit first. The steps are later, and the page draws only the current item,
// so they are not shown until the Commit lands; then they are current.
test('derive: steps posted after the code\'s review stay later until its verdict', () => {
  const asked = iso(-60000)
  const code = { type: 'review', title: 'Phase 2, the code so far', ref: { phases: [2] } }
  const before = turn.deriveTurn(post([code, S]), null, ctx({ phases: phases() }), { at: asked, spec: 'feat-x' })
  assert.deepStrictEqual(before.items.map((i) => i.state), ['current', 'later'], 'the Commit is asked for; the steps wait behind it')
  const committed = turn.refreshTurn(before, ctx({ phases: phases(), decisions: [{ verdict: 'commit', at: iso(-30000) }] }))
  assert.deepStrictEqual(committed.items.map((i) => i.state), ['done', 'current'], 'after the Commit, the steps are what is asked')
})
