'use strict'

/**
 * Hosted delivery and the message box (feat-agent-inbox phase 3). A hosted
 * session's messages are queued under its claude session id: a live one gets
 * them on its stream-json input when its turn ends, a waiting one is woken by
 * them, and one with no process gets them in the prompt that resumes it. The
 * agent page offers a box to a paired device and lists each message as queued,
 * then delivered.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createHost, messagesPrompt } = require('../src/host/server.js')
const inbox = require('../src/hub/inbox.js')
const { messagesHtml, renderAgentPage } = require('../src/hub/agentpage.js')

const tick = () => new Promise((r) => setTimeout(r, 15))
const SID = 'c0ffee00-1111-4222-8333-444455556666'

function fixture({ sessionsJson = null } = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-inbox-'))
  const hubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-inbox-hub-'))
  fs.writeFileSync(path.join(stateDir, 'host.json'), JSON.stringify({ project: stateDir, control: 'c', engine: '/e.js', maxSessions: 3 }))
  if (sessionsJson) fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify(sessionsJson))
  const runs = []
  const waits = []
  const answers = { resolve: { ok: true, worktree: '/wt/x' }, gate: { state: 'armed', armedAt: '2026-01-01T00:00:00.000Z' }, turn: { turn: null }, ask: { questions: [] } }
  const host = createHost(stateDir, {
    existsImpl: () => true, // the resolved worktrees are fakes
    hubDir,
    exec: async (args) => {
      const key = args[1] === 'review' && args[2] === 'gate' ? 'gate' : args[1] === 'turn' ? 'turn' : args[1] === 'ask' ? 'ask' : 'resolve'
      return { stdout: JSON.stringify(answers[key]) }
    },
    runSessionImpl: (o) => {
      let end
      const p = new Promise((r) => (end = r))
      p.stop = () => end({ sessionId: o.resume, code: null })
      runs.push({ ...o, end: (r = {}) => end({ sessionId: o.resume || SID, code: 0, ...r }) })
      return p
    },
    waitImpl: (args) => {
      let fire
      const w = { args, done: new Promise((r) => (fire = r)), cancelled: false }
      w.cancel = () => {
        w.cancelled = true
        fire(false)
      }
      waits.push(w)
      return w
    },
  })
  const cleanup = () => {
    fs.rmSync(stateDir, { recursive: true, force: true })
    fs.rmSync(hubDir, { recursive: true, force: true })
  }
  return { host, runs, waits, hubDir, cleanup }
}

const send = (hubDir, text, at = new Date()) => inbox.queueMessage(hubDir, { session: SID, text, from: 'phone', now: at }).message

test('prompt: one or several messages, each with when and who, oldest first', () => {
  const one = messagesPrompt([{ at: 'T1', from: 'phone', text: 'skip the docs' }])
  assert.match(one, /^A message from the operator, sent through the skitterspec hub:/)
  assert.match(one, /\(sent T1, from phone\)\nskip the docs/)
  const two = messagesPrompt([{ at: 'T1', text: 'a' }, { at: 'T2', text: 'b' }])
  assert.match(two, /^2 messages/)
  assert.ok(two.indexOf('\na') < two.indexOf('\nb'))
})

test('live: a message sent during the turn goes in on its input when the turn ends', async () => {
  const f = fixture()
  try {
    await f.host.start('feat-x', 'next')
    await tick()
    const run = f.runs[0]
    // The session announced its id.
    run.onEvent({ type: 'system', subtype: 'init', session_id: SID })
    assert.strictEqual(await run.onResult({ type: 'result' }), null, 'nothing queued: the process ends as before')
    send(f.hubDir, 'use the existing helper')
    const next = await run.onResult({ type: 'result' })
    assert.match(next, /use the existing helper/)
    assert.notStrictEqual(inbox.listMessages(f.hubDir, SID)[0].deliveredAt, null, 'marked delivered as it is written')
    assert.strictEqual(await run.onResult({ type: 'result' }), null, 'handed over once')
  } finally {
    f.cleanup()
  }
})

test('waiting: a message wakes the session, stops its wait and resumes it with the message', async () => {
  const f = fixture()
  try {
    await f.host.start('feat-x', 'next')
    await tick()
    f.runs[0].onEvent({ type: 'system', subtype: 'init', session_id: SID })
    f.runs[0].end()
    await tick()
    assert.strictEqual(f.host.list()[0].state, 'waiting')
    assert.deepStrictEqual(f.host.checkInbox(), [], 'an empty inbox wakes nothing')
    send(f.hubDir, 'stop after this phase')
    assert.deepStrictEqual(f.host.checkInbox(), ['feat-x'])
    await tick()
    assert.strictEqual(f.waits[0].cancelled, true)
    const resumed = f.runs[1]
    assert.strictEqual(resumed.resume, SID)
    assert.match(resumed.prompt, /A message has arrived for you through the hub/)
    assert.match(resumed.prompt, /stop after this phase/)
    assert.notStrictEqual(inbox.listMessages(f.hubDir, SID)[0].deliveredAt, null)
    assert.deepStrictEqual(f.host.checkInbox(), [], 'a working session is not woken again')
  } finally {
    f.cleanup()
  }
})

test('no process: a resumed session gets what was queued in its resume prompt', async () => {
  const f = fixture({ sessionsJson: { 'feat-x': { target: 'feat-x', verb: 'next', cwd: '/wt/x', worktree: '/wt/x', sessionId: SID, state: 'interrupted', startedAt: '2026-01-01T00:00:00Z' } } })
  try {
    send(f.hubDir, 'the deploy is out')
    assert.deepStrictEqual(f.host.checkInbox(), [], 'an interrupted session is not woken by a message')
    await f.host.start('feat-x', 'resume')
    await tick()
    assert.strictEqual(f.runs[0].resume, SID)
    assert.match(f.runs[0].prompt, /the deploy is out/)
  } finally {
    f.cleanup()
  }
})

// ── the agent page ─────────────────────────────────────────────────────────

const agent = { name: 'SKS 2', session: SID, state: 'working', at: new Date().toISOString(), ageMs: 1 }

test('page: a paired device gets the box; an unpaired one is told how to pair', () => {
  const paired = messagesHtml({ agent, paired: true, action: './SKS%202/message' })
  // The thread's own reply box, in queue mode (feat-hub-thread decision 9).
  assert.match(paired, /<form class="rbox q" method="post" action="\.\/SKS%202\/message" data-reply>/)
  assert.match(paired, /<textarea[^>]*name="note"/)
  const unpaired = messagesHtml({ agent, paired: false })
  assert.doesNotMatch(unpaired, /<form/)
  assert.match(unpaired, /skitterspec host pair/)
})

test('page: each message reads queued until taken, then delivered, newest first', () => {
  const now = new Date('2026-01-02T03:10:00Z')
  const html = messagesHtml({
    agent,
    paired: true,
    now,
    messages: [
      { id: '1', at: '2026-01-02T03:00:00Z', text: 'first <b>', from: 'phone', deliveredAt: '2026-01-02T03:01:00Z' },
      { id: '2', at: '2026-01-02T03:05:00Z', text: 'second', from: 'phone', deliveredAt: null },
    ],
  })
  assert.ok(html.indexOf('second') < html.indexOf('first'))
  // Each message carries the thread's receipt: queued, then picked up.
  assert.match(html, /data-message-id="2".*Queued, not interrupting/s)
  assert.match(html, /data-message-id="1".*Picked up/s)
  assert.match(html, /first &lt;b&gt;/, 'the text is escaped')
})

test('page: a gone agent has no box; the receipt says queued', () => {
  assert.strictEqual(messagesHtml({ agent: { ...agent, state: 'gone' }, paired: true }), '')
  assert.match(messagesHtml({ agent, paired: true, sentMessage: true }), /Queued\. It reads it after its next tool call/)
  const page = renderAgentPage({ project: 'acme', name: 'SKS 2', agent: { ...agent, project: 'acme', machine: null, proven: 'yes' }, paired: true, messageAction: './SKS%202/message' })
  assert.match(page, /<h2 class="t-head">Messages<\/h2>/)
  assert.ok(page.indexOf('data-live="agent-body"') < page.indexOf('Messages</h2>'), 'the box is outside the live body')
})
