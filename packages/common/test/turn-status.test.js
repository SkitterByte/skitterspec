'use strict'

/**
 * Where the reader's answer has got to (feat-turn-engine phase 2): the wait's
 * stamp, the four states, the board's verbs for them, and the words for an
 * answer nobody picked up.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: testing "not picked up" on
 * its own. The accusation is the costly answer, so each way of reaching it has
 * a stays-silent pair: a running wait keeps an unclaimed answer "sent", an
 * answer seconds old is not yet accused, a stamp that cannot be read waits two
 * minutes, and an answer from before the turn was posted counts for nothing.
 * Timestamps are computed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const turn = require('../src/env/turn.js')
const ask = require('../src/env/ask.js')
const { nextAction } = require('../src/env/nextaction.js')
const { groupOf, sentenceOf, actionTypeOf } = require('../src/env/inflight.js')
const { run } = require('../src/cli.js')
const { reviewOutPath } = require('../src/env/review.js')

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const at = (ms) => new Date(NOW + ms).toISOString()

const posted = (items, postedAt = at(-60000)) => ({
  turn: 3,
  posted: postedAt,
  items: items.map((it, k) => ({ ...it, state: k === 0 ? 'current' : 'later' })),
})
const QI = { id: 'q1', type: 'question', title: 'Which group?', ref: { question: 'q1' } }
const SI = { id: 'p2s1', type: 'steps', title: 'Check the API', ref: { phase: 2, steps: [1] } }
const RI = { id: 'review-2', type: 'review', title: 'Phase 2', ref: { phases: [2] } }

const qctx = (answer) => ({ questions: [{ id: 'q1', options: [], answer }], entries: [], decisions: [], passes: [] })
const waits = (over = {}) => ({ running: false, cannotTell: false, woke: new Map(), ...over })

// ── the four states ─────────────────────────────────────────────────────────

test('status: nothing to say without a turn, past its end, or before an answer', () => {
  assert.strictEqual(turn.turnStatus(null, qctx(null), waits(), { now: NOW }), null)
  assert.strictEqual(turn.turnStatus(posted([QI]), qctx(null), waits(), { now: NOW }), null)
  const over = { ...posted([QI]), items: [{ ...QI, state: 'done' }] }
  assert.strictEqual(turn.turnStatus(over, qctx({ code: '1', at: at(-1000), claimedAt: null }), waits(), { now: NOW }), null)
})

test('status: sent while a wait runs, picked up once it woke, replying once claimed', () => {
  const a = { code: '123456', at: at(-30000), claimedAt: null }
  assert.strictEqual(turn.turnStatus(posted([QI]), qctx(a), waits({ running: true }), { now: NOW }).state, 'sent')
  const woke = turn.turnStatus(posted([QI]), qctx(a), waits({ woke: new Map([['123456', at(-29000)]]) }), { now: NOW })
  assert.deepStrictEqual([woke.state, woke.since], ['picked-up', at(-29000)])
  const claimed = turn.turnStatus(posted([QI]), qctx({ ...a, claimedAt: at(-20000) }), waits(), { now: NOW })
  assert.deepStrictEqual([claimed.state, claimed.since, claimed.item.type], ['replying', at(-20000), 'question'])
})

test('status: not picked up at once when no wait runs, but never inside the first seconds', () => {
  const old = turn.turnStatus(posted([QI]), qctx({ code: '1', at: at(-10000), claimedAt: null }), waits(), { now: NOW })
  assert.deepStrictEqual([old.state, old.because], ['not-picked-up', 'no-wait'])
  const fresh = turn.turnStatus(posted([QI]), qctx({ code: '1', at: at(-2000), claimedAt: null }), waits(), { now: NOW })
  assert.strictEqual(fresh.state, 'sent', 'an answer two seconds old may simply not have been noticed yet')
})

test('status: a stamp that cannot be read waits two minutes before accusing', () => {
  const blind = waits({ cannotTell: true })
  assert.strictEqual(turn.turnStatus(posted([QI], at(-300000)), qctx({ code: '1', at: at(-90000), claimedAt: null }), blind, { now: NOW }).state, 'sent')
  const late = turn.turnStatus(posted([QI], at(-300000)), qctx({ code: '1', at: at(-130000), claimedAt: null }), blind, { now: NOW })
  assert.deepStrictEqual([late.state, late.because], ['not-picked-up', 'cannot-tell'])
})

test('status: an answer from before the turn was posted belongs to an earlier turn', () => {
  assert.strictEqual(turn.turnStatus(posted([QI], at(-5000)), qctx({ code: '1', at: at(-9000), claimedAt: null }), waits(), { now: NOW }), null)
})

test('status: steps and reviews are read from their own stores', () => {
  const step = { questions: [], decisions: [], passes: [], entries: [{ id: 'abc', phase: 2, step: 1, kind: 'done', at: at(-10000) }] }
  assert.strictEqual(turn.turnStatus(posted([SI]), step, waits({ running: true }), { now: NOW }).state, 'sent')
  const held = { questions: [], entries: [], decisions: [], passes: [{ code: '654321', at: at(-10000) }] }
  assert.strictEqual(turn.turnStatus(posted([RI]), held, waits(), { now: NOW }).state, 'not-picked-up')
  const decided = { questions: [], entries: [], passes: [], decisions: [{ verdict: 'commit', code: '654321', at: at(-5000) }] }
  assert.strictEqual(turn.turnStatus(posted([RI]), decided, waits(), { now: NOW }).state, 'replying')
})

test('summary: the current item, how many follow, and the status', () => {
  const t = posted([QI, SI, RI])
  assert.deepStrictEqual(turn.turnSummary(t, null), { turn: 3, posted: '2026-12-09T11:59:00.000Z', current: { id: 'q1', type: 'question', title: 'Which group?' }, more: 2, status: null })
  assert.strictEqual(turn.turnSummary(null, null), null)
})

// ── the stamp ───────────────────────────────────────────────────────────────

test('stamp: running while its pid lives, not once ended or once the pid is gone; the code it woke on is kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-wait-'))
  try {
    const out = path.join(dir, 'feat-x.html')
    assert.deepStrictEqual(turn.readWaits(out), { running: false, cannotTell: false, woke: new Map() }, 'no stamp: no wait')
    turn.startWaitStamp(out, 'ask', { since: at(0) })
    assert.strictEqual(turn.readWaits(out).running, true, 'this process is alive')
    assert.strictEqual(turn.readWaits(out, { alive: () => false }).running, false, 'a killed wait leaves its stamp; the pid says it is gone')
    assert.strictEqual(turn.readWaits(out, { alive: () => null }).cannotTell, true)
    turn.endWaitStamp(out, 'ask', { code: '123456' })
    const ended = turn.readWaits(out)
    assert.strictEqual(ended.running, false)
    assert.ok(ended.woke.has('123456'))
    fs.writeFileSync(turn.waitStampPath(out, 'review'), '{')
    assert.strictEqual(turn.readWaits(out).cannotTell, true, 'a stamp that will not parse is cannot-tell, never "no wait"')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('pidAlive: this process is alive, a pid that cannot be a process is not a yes', () => {
  assert.strictEqual(turn.pidAlive(process.pid), true)
  assert.strictEqual(turn.pidAlive(0), null)
  assert.strictEqual(turn.pidAlive('12'), null)
})

// ── the board ───────────────────────────────────────────────────────────────

const inputs = (status) => ({ spec: 'feat-x', bucket: 'in-progress', phases: [{ n: 1, done: false }], passes: [], questions: [], gate: 'clear', dirty: 0, blocker: undefined, turn: { turn: 1, current: { id: 'q1', type: 'question', title: 'Which?' }, more: 2, status } })

test('board: an answer in flight is Running, reading it; one not picked up is Needs you, Look', () => {
  for (const state of ['sent', 'picked-up', 'replying']) {
    const n = nextAction(inputs({ state }))
    const row = { found: true, bucket: 'in-progress', next: n }
    assert.deepStrictEqual([n.verb, groupOf(row), sentenceOf(row)], ['reading', 'running', 'Reading your answer.'], state)
  }
  const n = nextAction(inputs({ state: 'not-picked-up', because: 'no-wait' }))
  const row = { found: true, bucket: 'in-progress', next: n }
  assert.deepStrictEqual([n.verb, groupOf(row), actionTypeOf(row), sentenceOf(row), n.command], ['unread', 'needsYou', 'look', 'Answer not picked up.', '/spec-resume feat-x'])
})

test('board stays silent: a turn waiting on the reader changes nothing', () => {
  const plain = nextAction({ ...inputs(null), turn: null })
  assert.strictEqual(nextAction(inputs(null)).verb, plain.verb)
})

// ── the words ───────────────────────────────────────────────────────────────

test('words: busy, stuck, no agent, cannot tell', () => {
  assert.deepStrictEqual(turn.unreadWords({ name: 'LSC 1', state: 'working' }, 'feat-x').because, 'busy')
  const stuck = turn.unreadWords({ name: 'LSC 1', state: 'waiting' }, 'feat-x')
  assert.strictEqual(stuck.because, 'stuck')
  assert.match(stuck.text, /LSC 1 may be stopped at a prompt.*\/spec-resume feat-x/)
  assert.strictEqual(turn.unreadWords({ name: null, state: 'gone' }, 'feat-x').because, 'stuck')
  assert.strictEqual(turn.unreadWords(null, 'feat-x').because, 'no-agent')
  assert.strictEqual(turn.unreadWords(undefined, 'feat-x').because, 'cannot-tell')
  for (const a of [{ state: 'working' }, { state: 'waiting' }, null, undefined]) assert.match(turn.unreadWords(a, 'feat-x').text, /answer is saved/)
})

// ── a real wait ─────────────────────────────────────────────────────────────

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

test('cli: ask wait leaves a stamp that ends with the code it woke on', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-wait-cli-')))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 'test@example.com')
    git(dir, 'config', 'user.name', 'Test')
    fs.mkdirSync(path.join(dir, 'specs/.core'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'specs/in-progress/feat-x'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'specs/.core/env.config.json'), JSON.stringify({ baseBranch: 'main', guards: { baseIsLandingZone: true } }))
    fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
    fs.writeFileSync(path.join(dir, 'specs/in-progress/feat-x/00-overview.md'), '# X\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'init')
    const out = reviewOutPath(dir, 'feat-x', null)
    const since = new Date(Date.now() - 1000).toISOString()
    let store = ask.addQuestion(ask.emptyQuestions('feat-x'), { text: 'Which?', options: [{ value: 'a', label: 'A' }], free: false }, { at: since }).store
    const answered = ask.answerQuestion(store, { id: 'q1', option: 'a', at: new Date().toISOString(), via: 'page' })
    ask.writeQuestions(out, answered.store)
    const r = await cli(['spec-env', 'ask', 'wait', 'feat-x', '--since', since, '--json', '--dir', dir])
    assert.strictEqual(JSON.parse(r.out).state, 'arrived', r.out)
    const w = turn.readWaits(out)
    assert.strictEqual(w.running, false, 'the wait ended')
    assert.ok(w.woke.has(answered.code), 'and kept the code it woke on')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
