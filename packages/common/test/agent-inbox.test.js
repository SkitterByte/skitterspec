'use strict'

/**
 * The agent inbox (feat-agent-inbox phase 1): a message typed for an agent is
 * queued on its machine, handed to the session by the PostToolUse hook after
 * its next tool call, and marked delivered. A paired device sends it; a gone
 * agent is refused; an empty inbox says nothing.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const inbox = require('../src/hub/inbox.js')
const SCRIPT = path.join(__dirname, '..', 'assets', 'hooks', 'agent-inbox.cjs')
const hook = require(SCRIPT)
const beatHook = require('../assets/hooks/agent-beat.cjs')
const pairing = require('../src/host/pairing.js')
const { HOOKS, hooksFor } = require('../src/env/hooks.js')
const { createHubServer, startHubServer, routeFor } = require('../src/hub/server.js')
const { agentCommand } = require('../src/agentcmd.js')

const SESSION = '0b6c2d7e-1111-4222-8333-444455556666'
const T = 'c'.repeat(32)

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-inbox-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function projectAt(dir, agentMode = true) {
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ project: { name: 'acme' }, ...(agentMode ? { session: { title: 'agent' } } : {}) }))
}

function runHook(payload, { project, hub }) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: hub, CLAUDE_PROJECT_DIR: project, SKITTERSPEC_HUB_DIR: hub },
  })
}

const post = (session = SESSION) => ({ hook_event_name: 'PostToolUse', session_id: session, tool_name: 'Bash' })

// ── the store ──────────────────────────────────────────────────────────────

test('store: a queued message lists as queued, then delivered once marked', () => {
  const { dir, cleanup } = scratch()
  try {
    const q = inbox.queueMessage(dir, { session: SESSION, text: '  use the existing helper \r\n', from: 'phone', name: 'SKS 2', project: 'acme' })
    assert.strictEqual(q.ok, true)
    assert.strictEqual(q.message.text, 'use the existing helper')
    let list = inbox.listMessages(dir, SESSION)
    assert.strictEqual(list.length, 1)
    assert.strictEqual(list[0].deliveredAt, null)
    assert.strictEqual(inbox.markDelivered(dir, SESSION, q.message.id), true)
    assert.strictEqual(inbox.markDelivered(dir, SESSION, q.message.id), false, 'a second claim of one message fails')
    list = inbox.listMessages(dir, SESSION)
    assert.match(list[0].deliveredAt, /^\d{4}-/)
    assert.ok(fs.existsSync(path.join(dir, 'inbox', SESSION, `${q.message.id}.json`)), 'delivery never deletes the message')
    const leftovers = fs.readdirSync(path.join(dir, 'inbox', SESSION)).filter((n) => n.endsWith('.tmp'))
    assert.deepStrictEqual(leftovers, [], 'the atomic write leaves no temp file')
  } finally {
    cleanup()
  }
})

test('store: an empty text, an overlong one and an unsafe session write nothing', () => {
  const { dir, cleanup } = scratch()
  try {
    assert.strictEqual(inbox.queueMessage(dir, { session: SESSION, text: '   ' }).ok, false)
    assert.strictEqual(inbox.queueMessage(dir, { session: SESSION, text: 'x'.repeat(inbox.MAX_TEXT + 1) }).ok, false)
    assert.strictEqual(inbox.queueMessage(dir, { session: '../escape', text: 'hi' }).ok, false)
    assert.strictEqual(fs.existsSync(path.join(dir, 'inbox')), false)
    assert.deepStrictEqual(inbox.listMessages(dir, SESSION), [], 'no folder is an empty inbox')
  } finally {
    cleanup()
  }
})

test('store: messages list oldest first, and a half-written one is skipped', () => {
  const { dir, cleanup } = scratch()
  try {
    const base = Date.parse('2026-01-02T03:04:05Z')
    inbox.queueMessage(dir, { session: SESSION, text: 'second', now: new Date(base + 1000) })
    inbox.queueMessage(dir, { session: SESSION, text: 'first', now: new Date(base) })
    fs.writeFileSync(path.join(dir, 'inbox', SESSION, `${base + 500}-deadbeef.json`), '{ half')
    assert.deepStrictEqual(inbox.listMessages(dir, SESSION).map((m) => m.text), ['first', 'second'])
  } finally {
    cleanup()
  }
})

// ── the hook ───────────────────────────────────────────────────────────────

test('hook: queued → delivered, handed over once as labelled PostToolUse context', () => {
  const { dir: project, cleanup: c1 } = scratch()
  const { dir: hub, cleanup: c2 } = scratch()
  try {
    projectAt(project)
    inbox.queueMessage(hub, { session: SESSION, text: 'mention the word pineapple', from: 'phone' })
    const r = runHook(post(), { project, hub })
    assert.strictEqual(r.status, 0)
    const out = JSON.parse(r.stdout)
    assert.strictEqual(out.hookSpecificOutput.hookEventName, 'PostToolUse')
    assert.match(out.hookSpecificOutput.additionalContext, /from the operator, sent through the skitterspec hub/)
    assert.match(out.hookSpecificOutput.additionalContext, /mention the word pineapple/)
    assert.match(out.hookSpecificOutput.additionalContext, /from phone/)
    assert.notStrictEqual(inbox.listMessages(hub, SESSION)[0].deliveredAt, null)
    const again = runHook(post(), { project, hub })
    assert.strictEqual(again.stdout, '', 'a delivered message is not handed over twice')
  } finally {
    c1()
    c2()
  }
})

test('hook: an empty inbox prints nothing and exits 0', () => {
  const { dir: project, cleanup: c1 } = scratch()
  const { dir: hub, cleanup: c2 } = scratch()
  try {
    projectAt(project)
    const r = runHook(post(), { project, hub })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '')
    assert.strictEqual(r.stderr, '')
  } finally {
    c1()
    c2()
  }
})

test('hook: silent and exit 0 outside agent mode, on a bad payload, and on an unsafe session', () => {
  const { dir: project, cleanup: c1 } = scratch()
  const { dir: hub, cleanup: c2 } = scratch()
  try {
    projectAt(project, false)
    inbox.queueMessage(hub, { session: SESSION, text: 'hello' })
    for (const payload of [post(), 'not json', post('../x')]) {
      const r = runHook(payload, { project, hub })
      assert.strictEqual(r.status, 0)
      assert.strictEqual(r.stdout, '')
    }
    assert.strictEqual(inbox.listMessages(hub, SESSION)[0].deliveredAt, null, 'outside agent mode nothing is claimed')
  } finally {
    c1()
    c2()
  }
})

test('hook: two messages go in one context, oldest first; a racing claim skips what it lost', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    const base = Date.parse('2026-01-02T03:04:05Z')
    const a = inbox.queueMessage(hub, { session: SESSION, text: 'one', now: new Date(base) })
    inbox.queueMessage(hub, { session: SESSION, text: 'two', now: new Date(base + 1) })
    inbox.queueMessage(hub, { session: SESSION, text: 'three', now: new Date(base + 2) })
    // Another hook claimed the first a moment ago.
    assert.strictEqual(inbox.markDelivered(hub, SESSION, a.message.id), true)
    const got = hook.claim(hub, SESSION)
    assert.deepStrictEqual(got.map((m) => m.text), ['two', 'three'])
    const ctx = hook.contextFor(got)
    assert.match(ctx, /^2 messages from the operator/)
    assert.ok(ctx.indexOf('two') < ctx.indexOf('three'))
    assert.deepStrictEqual(hook.claim(hub, SESSION), [])
  } finally {
    cleanup()
  }
})

test('hook and store agree on the folder, the suffixes, the id and the state dir', () => {
  assert.strictEqual(hook.INBOX_DIR, inbox.INBOX_DIR)
  assert.strictEqual(hook.MESSAGE_SUFFIX, inbox.MESSAGE_SUFFIX)
  assert.strictEqual(hook.DELIVERED_SUFFIX, inbox.DELIVERED_SUFFIX)
  const { dir, cleanup } = scratch()
  try {
    const q = inbox.queueMessage(dir, { session: SESSION, text: 'x' })
    assert.match(q.message.id, hook.SAFE_ID)
  } finally {
    cleanup()
  }
  const env = { SKITTERSPEC_HUB_DIR: '/tmp/hub-x' }
  assert.strictEqual(hook.stateDirFor(env), beatHook.stateDirFor(env))
  assert.strictEqual(hook.stateDirFor({}, '/home/u'), beatHook.stateDirFor({}, '/home/u'))
})

test('hooks: the inbox hook is registered on PostToolUse, only in agent mode', () => {
  const h = HOOKS.find((x) => x.key === 'agent-inbox')
  assert.ok(h)
  assert.strictEqual(h.event, 'PostToolUse')
  assert.strictEqual(h.script, '.claude/hooks/agent-inbox.cjs')
  assert.ok(hooksFor({ session: { title: 'agent' } }).some((x) => x.key === 'agent-inbox'))
  assert.ok(!hooksFor({}).some((x) => x.key === 'agent-inbox'))
})

// ── sending: by name, refusing a gone agent ────────────────────────────────

function beatAt(hub, { session = SESSION, name = 'SKS 2', state = 'working', at = new Date() } = {}) {
  fs.mkdirSync(path.join(hub, 'agents'), { recursive: true })
  fs.writeFileSync(path.join(hub, 'agents', `${session}.json`), JSON.stringify({ session, name, project: 'acme', cwd: '/x', state, at: at.toISOString() }))
}

test('send: a live agent gets the message; a gone one and an unknown one are refused', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    beatAt(hub)
    const ok = inbox.sendToAgent(hub, { name: 'SKS 2', text: 'hi', proof: () => 'yes' })
    assert.strictEqual(ok.ok, true)
    assert.strictEqual(ok.message.session, SESSION)
    const gone = inbox.sendToAgent(hub, { name: 'SKS 2', text: 'hi', proof: () => 'no' })
    assert.strictEqual(gone.ok, false)
    assert.match(gone.why, /gone/)
    const nobody = inbox.sendToAgent(hub, { name: 'SKS 9', text: 'hi', proof: () => 'yes' })
    assert.match(nobody.why, /no agent called SKS 9/)
    assert.strictEqual(inbox.listMessages(hub, SESSION).length, 1, 'a refusal queues nothing')
  } finally {
    cleanup()
  }
})

test('cli: agent inbox send queues, agent inbox lists it for the session', () => {
  const { dir: hub, cleanup } = scratch()
  try {
    beatAt(hub)
    let text = ''
    const out = (s) => (text += s)
    assert.strictEqual(agentCommand(['inbox', 'send', 'SKS 2', 'use', 'the', 'helper'], { project: '/p', stateDir: hub, env: {}, out, proof: () => 'yes' }), 0)
    assert.match(text, /queued for SKS 2/)
    text = ''
    assert.strictEqual(agentCommand(['inbox', '--json'], { project: '/p', stateDir: hub, env: { CLAUDE_CODE_SESSION_ID: SESSION }, out }), 0)
    const j = JSON.parse(text)
    assert.strictEqual(j.messages[0].text, 'use the helper')
    assert.strictEqual(j.messages[0].deliveredAt, null)
    text = ''
    assert.strictEqual(agentCommand(['inbox', 'send', 'SKS 2', 'x'], { project: '/p', stateDir: hub, env: {}, out, proof: () => 'no' }), 1)
    assert.match(text, /not sent — SKS 2 is gone/)
  } finally {
    cleanup()
  }
})

// ── the hub route: paired only, refusing a gone agent ──────────────────────

test('route: agent/<project>/<name>/message is a POST only', () => {
  assert.deepStrictEqual(routeFor(`/${T}/agent/acme/SKS%202/message`, { token: T, method: 'POST' }), { kind: 'agent-message', project: 'acme', name: 'SKS 2' })
  assert.strictEqual(routeFor(`/${T}/agent/acme/SKS%202/message`, { token: T }).kind, 'method')
})

async function hubWith(pairsDir, message) {
  const server = createHubServer({ token: T, pairsDir, agent: { page: async () => '', send: async () => ({ ok: true }), message }, addressOf: () => '127.0.0.1' })
  const addr = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  return { server, url: `http://127.0.0.1:${addr.port}/${T}/agent/acme/SKS%202/message` }
}

const form = (body, cookie) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body })

test('hub: an unpaired device gets 403 and queues nothing, even from this machine', async () => {
  const { dir, cleanup } = scratch()
  const got = []
  const { server, url } = await hubWith(dir, async (x) => (got.push(x), { ok: true }))
  try {
    const res = await fetch(url, form('text=hello'))
    assert.strictEqual(res.status, 403)
    assert.match(await res.text(), /skitterspec host pair/)
    const forged = await fetch(url, form('text=hello', `${pairing.COOKIE}=forged`))
    assert.strictEqual(forged.status, 403)
    assert.deepStrictEqual(got, [])
  } finally {
    await new Promise((r) => server.close(r))
    cleanup()
  }
})

test('hub: a paired device queues a message and is sent back to the agent page', async () => {
  const { dir, cleanup } = scratch()
  const m = pairing.mintPairing(dir, 'phone')
  const cookie = `${pairing.COOKIE}=${pairing.redeem(dir, m.code).token}`
  const got = []
  const { server, url } = await hubWith(dir, async (x) => (got.push(x), { ok: true }))
  try {
    const res = await fetch(url, form('text=skip+the+docs', cookie))
    assert.strictEqual(res.status, 303)
    assert.strictEqual(res.headers.get('location'), `/${T}/agent/acme/SKS%202?message=queued`)
    assert.deepStrictEqual(got, [{ project: 'acme', name: 'SKS 2', text: 'skip the docs', from: 'phone' }])
    const extra = await fetch(url, form('text=x&verb=next', cookie))
    assert.strictEqual(extra.status, 400, 'a message carries its text and nothing else')
  } finally {
    await new Promise((r) => server.close(r))
    cleanup()
  }
})

test('hub: a gone agent is refused with the reason', async () => {
  const { dir, cleanup } = scratch()
  const m = pairing.mintPairing(dir, 'phone')
  const cookie = `${pairing.COOKIE}=${pairing.redeem(dir, m.code).token}`
  const { server, url } = await hubWith(dir, async () => ({ ok: false, status: 409, why: 'SKS 2 is gone — start it again before sending it a message' }))
  try {
    const res = await fetch(url, form('text=hello', cookie))
    assert.strictEqual(res.status, 409)
    assert.match(await res.text(), /SKS 2 is gone/)
  } finally {
    await new Promise((r) => server.close(r))
    cleanup()
  }
})

test('agentPages.message: queues for a live agent, refuses a gone one', async () => {
  const { agentPages } = require('../src/hub/server.js')
  const { dir, cleanup } = scratch()
  try {
    // findAgent reads model.agents, which joinAgents fills from the beats.
    beatAt(dir)
    const pages = agentPages({ board: { get: async () => ({ value: {}, at: Date.now() }) }, buildModel: () => ({ groups: {} }), reviewServerFor: () => null, forward: null, repoOf: async () => null, exec: async () => ({ ok: false }), stateDir: dir, readNeeds: async () => ({ ok: true, needs: [] }) })
    const out = await pages.message({ project: 'acme', name: 'SKS 2', text: 'hello', from: 'phone' })
    // The board has no rows, so the agent's project is its beat's.
    assert.strictEqual(out.ok, true, out.why)
    assert.strictEqual(inbox.listMessages(dir, SESSION)[0].from, 'phone')
    const unknown = await pages.message({ project: 'acme', name: 'SKS 7', text: 'hello' })
    assert.strictEqual(unknown.status, 404)
  } finally {
    cleanup()
  }
})
