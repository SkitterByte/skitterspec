'use strict'

/**
 * The stop cause (feat-hub-control-surface phase 3): a stalled or failed
 * hosted session carries `cause: { kind, text }`, sorted from the inputs
 * `stallReason` reads, and Running says it in words. An ending this does not
 * know stays `turn-ended` with its raw text, never dropped.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHost, stopCause, stallReason } = require('../src/host/server.js')
const { sessionsFor } = require('../src/host/drive.js')
const { causeWords } = require('../src/hub/views/running.js')
const { renderHubPage } = require('../src/hub/page.js')

const tick = () => new Promise((r) => setTimeout(r, 15))

// ---- the sort ----------------------------------------------------------------

test('usage limit: the CLI\'s limit wordings, from a turn\'s error or a failed start', () => {
  for (const text of ['Claude AI usage limit reached|1766336400', '5-hour limit reached ∙ resets 3pm', "You've hit your limit · resets 1:40pm", 'API Error: 429 {"type":"rate_limit_error"}']) {
    const c = stopCause({ lastResult: 'success', lastError: `${text}\nmore` })
    assert.deepStrictEqual(c, { kind: 'usage-limit', text }, text)
  }
  assert.deepStrictEqual(stopCause({ state: 'failed', error: 'usage limit reached' }), { kind: 'usage-limit', text: 'usage limit reached' })
})

test('error: any other error text keeps its first line; an error subtype with none keeps the subtype', () => {
  assert.deepStrictEqual(stopCause({ lastResult: 'error_during_execution', lastError: 'API Error: 500 overloaded\nstack' }), { kind: 'error', text: 'API Error: 500 overloaded' })
  assert.deepStrictEqual(stopCause({ lastResult: 'error_max_turns' }), { kind: 'error', text: 'error_max_turns' })
  assert.deepStrictEqual(stopCause({ state: 'failed', error: 'spawn claude ENOENT', lastError: 'an older turn' }), { kind: 'error', text: 'spawn claude ENOENT' }, 'a failed start is why it failed')
})

test('turn ended: a clean ending, and an unknown result kept raw, never dropped', () => {
  assert.deepStrictEqual(stopCause({ lastResult: 'success' }), { kind: 'turn-ended', text: '' })
  assert.deepStrictEqual(stopCause({}), { kind: 'turn-ended', text: '' })
  assert.deepStrictEqual(stopCause(null), { kind: 'turn-ended', text: '' })
  assert.deepStrictEqual(stopCause({ lastResult: 'paused_by_operator' }), { kind: 'turn-ended', text: 'paused_by_operator' })
  assert.match(causeWords({ kind: 'turn-ended', text: 'paused_by_operator' }), /phases left \(paused_by_operator\)/)
})

test('stays silent: a context or turn limit is not a usage limit', () => {
  assert.strictEqual(stopCause({ lastError: 'Prompt is too long: context limit reached' }).kind, 'error')
  assert.strictEqual(stopCause({ lastError: 'Reached maximum number of turns' }).kind, 'error')
})

test('the reason is unchanged beside it', () => {
  const rec = { lastResult: 'error_during_execution', lastError: 'usage limit reached\nmore' }
  assert.strictEqual(stallReason(rec), 'error_during_execution: usage limit reached')
  assert.strictEqual(stopCause(rec).kind, 'usage-limit')
})

test('in words: a usage limit, an error with its first line, a turn ended with phases left', () => {
  assert.strictEqual(causeWords({ kind: 'usage-limit', text: '' }), 'Cause: usage limit.')
  assert.strictEqual(causeWords({ kind: 'error', text: 'boom' }), 'Cause: an error: boom.')
  assert.strictEqual(causeWords({ kind: 'turn-ended', text: '' }), 'Cause: it ended its turn with phases left.')
  assert.strictEqual(causeWords(null), null)
})

// ---- the host records it -------------------------------------------------------

function host({ run = { ok: true, record: { active: true, startedAt: 'R1', stops: [] } }, sessionsJson = null } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-cause-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: 3 }))
  if (sessionsJson) fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify(sessionsJson))
  const runs = []
  const answers = { resolve: { ok: true, worktree: '/wt/x' }, gate: { state: 'clear' }, turn: { turn: null }, ask: { questions: [] }, run }
  const h = createHost(stateDir, {
    existsImpl: () => true,
    hubDir: path.join(stateDir, 'hub'),
    exec: async (args) => {
      const key = args[1] === 'review' && args[2] === 'gate' ? 'gate' : args[1] === 'turn' ? 'turn' : args[1] === 'ask' ? 'ask' : args[1] === 'run' ? 'run' : 'resolve'
      return { stdout: JSON.stringify(answers[key]) }
    },
    runSessionImpl: (o) => {
      let end
      const p = new Promise((r) => (end = r))
      p.stop = () => end({ sessionId: o.resume, code: null })
      runs.push({ ...o, end: (r = {}) => end({ sessionId: o.resume || 's-new', code: 0, ...r }) })
      return p
    },
    waitImpl: () => ({ done: new Promise(() => {}), cancel: () => {} }),
  })
  return { host: h, runs, stateDir, cleanup: () => fs.rmSync(stateDir, { recursive: true, force: true }) }
}

test('host: a second stall on a usage limit is recorded with its cause, and the reason as before', async () => {
  const f = host()
  try {
    await f.host.start('feat-x', 'start')
    f.runs[0].onEvent({ type: 'system', subtype: 'init', session_id: 's-1' })
    f.runs[0].onEvent({ type: 'result', subtype: 'success' })
    f.runs[0].end()
    await tick()
    // The one automatic resume is working: it carries no cause.
    assert.strictEqual(f.host.list()[0].state, 'working')
    assert.strictEqual(f.host.list()[0].cause, undefined)
    f.runs[1].onEvent({ type: 'result', subtype: 'success', is_error: true, result: 'Claude AI usage limit reached|1766336400' })
    f.runs[1].end()
    await tick()
    const rec = f.host.list()[0]
    assert.strictEqual(rec.state, 'stalled')
    assert.deepStrictEqual(rec.cause, { kind: 'usage-limit', text: 'Claude AI usage limit reached|1766336400' })
    assert.strictEqual(rec.stall.reason, 'the turn ended with phases left: Claude AI usage limit reached|1766336400', 'the reason reads as a clean ending; the cause does not')
    // It is on disk, where the hub reads it.
    const disk = JSON.parse(fs.readFileSync(path.join(f.stateDir, 'sessions.json'), 'utf8'))
    assert.deepStrictEqual(disk['feat-x'].cause, rec.cause)
  } finally {
    f.cleanup()
  }
})

test('host: a failed start records an error cause', async () => {
  const f = host()
  try {
    await f.host.start('feat-x', 'start')
    f.runs[0].end({ error: 'spawn claude ENOENT' })
    await tick()
    const rec = f.host.list()[0]
    assert.strictEqual(rec.state, 'failed')
    assert.deepStrictEqual(rec.cause, { kind: 'error', text: 'spawn claude ENOENT' })
  } finally {
    f.cleanup()
  }
})

test('the hub reads it: sessionsFor passes the cause on, and sorts one an older record lacks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-cause-read-'))
  try {
    fs.writeFileSync(
      path.join(dir, 'sessions.json'),
      JSON.stringify({
        'feat-a': { state: 'stalled', verb: 'start', sessionId: 's1', lastResult: 'success', stall: { reason: 'the turn ended with phases left', at: '2026-12-21T09:02:00Z', resumed: true }, cause: { kind: 'turn-ended', text: '' }, endedAt: '2026-12-21T09:02:00Z' },
        'feat-b': { state: 'stalled', verb: 'start', sessionId: 's2', lastResult: 'error_during_execution', lastError: 'usage limit reached', stall: { reason: 'error_during_execution: usage limit reached' } },
        'feat-c': { state: 'working', verb: 'start', sessionId: 's3' },
      }),
    )
    const got = sessionsFor('/repo', { stateDirFor: () => dir })
    assert.deepStrictEqual(got.sessions['feat-a'].cause, { kind: 'turn-ended', text: '' })
    assert.strictEqual(got.sessions['feat-a'].stall.resumed, true)
    assert.deepStrictEqual(got.sessions['feat-b'].cause, { kind: 'usage-limit', text: 'usage limit reached' })
    // Stays silent: a session that did not stop early has no cause at all.
    assert.strictEqual(got.sessions['feat-c'].cause, undefined)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- Running says it ------------------------------------------------------------

const NOW = new Date(2026, 11, 21, 11, 0)

function modelWith(cause, { limits = null, state = 'stalled' } = {}) {
  const r = { project: 'alpha', repo: '/alpha', spec: 'feat-tax', group: 'inProgress', text: 'phase 2 of 4', sentence: '', type: null, agent: null, drive: { action: '/_drive/alpha' }, hosted: { target: 'feat-tax', state, sessionId: 's', cause, stall: { reason: 'x', resumed: true }, endedAt: new Date(2026, 11, 21, 9, 2).toISOString() } }
  return {
    ok: true,
    readAt: NOW.toISOString(),
    groups: { needsYou: [], running: [], inProgress: [r], parked: [], done: [], backlog: [] },
    projects: [{ name: 'alpha', repo: '/alpha', rows: [r] }],
    cannotTell: [],
    agents: [],
    limits,
  }
}
const nobody = (html) => html.slice(html.indexOf('In progress with nobody on it.'))

test('Running: a usage limit says so, and when the 5h window resets before resuming', () => {
  const limits = { state: 'ok', at: NOW.toISOString(), fiveHour: { state: 'ok', pct: 100, resetsAt: new Date(2026, 11, 21, 13, 40).toISOString() }, sevenDay: { state: 'ok', pct: 61, resetsAt: null } }
  const html = nobody(renderHubPage(modelWith({ kind: 'usage-limit', text: 'Claude AI usage limit reached' }, { limits }), { view: 'running', now: NOW }))
  assert.match(html, /Ended early with work left/)
  assert.match(html, /data-cause="usage-limit">Retried once already\. Cause: usage limit \(Claude AI usage limit reached\)\./)
  assert.match(html, /Wait for the 5h reset \(13:40\) before resuming\./)
  assert.match(html, /<form method="post" action="\/_drive\/alpha" class="ia"><input type="hidden" name="target" value="feat-tax"><input type="hidden" name="verb" value="resume"><button class="b" type="submit">Resume<\/button><\/form>/)
})

test('Running: with no reset time known, it says so rather than guess one', () => {
  const html = nobody(renderHubPage(modelWith({ kind: 'usage-limit', text: '' }), { view: 'running', now: NOW }))
  assert.match(html, /its reset time is not known here/)
  assert.doesNotMatch(html, /Wait for the 5h reset \(/)
})

test('Running: an error says its first line; a clean ending says phases were left', () => {
  assert.match(nobody(renderHubPage(modelWith({ kind: 'error', text: 'API Error: 500' }), { view: 'running', now: NOW })), /Cause: an error: API Error: 500\./)
  const ended = nobody(renderHubPage(modelWith({ kind: 'turn-ended', text: '' }), { view: 'running', now: NOW }))
  assert.match(ended, /Cause: it ended its turn with phases left\./)
  assert.doesNotMatch(ended, /5h reset/, 'stays silent: no limit line for a cause that is not one')
})

test('Running: a failed start is "could not start", with its cause', () => {
  const html = nobody(renderHubPage(modelWith({ kind: 'error', text: 'spawn claude ENOENT' }, { state: 'failed' }), { view: 'running', now: NOW }))
  assert.match(html, /Could not start/)
  assert.match(html, /spawn claude ENOENT/)
})
