'use strict'

/**
 * The hold (feat-hub-run-controls phase 1): a session the operator stopped
 * runs no tool and is asked for no wait; only a person lifts it; and a
 * session with no hold, or a project with agent mode off, is never refused.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const hold = require('../src/env/hold.js')
const SCRIPT = path.join(__dirname, '..', 'assets', 'hooks', 'agent-inbox.cjs')
const hook = require(SCRIPT)
const { HOOKS, hooksFor } = require('../src/env/hooks.js')
const { agentCommand } = require('../src/agentcmd.js')
const { bind } = require('../src/env/binding.js')
const { stalledOf } = require('../src/env/needs.js')

const SESSION = '0b6c2d7e-1111-4222-8333-444455556666'
const OTHER = '9f9f9f9f-1111-4222-8333-444455556666'
const AT = new Date('2026-12-17T10:00:00.000Z')

function scratch({ agent = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hold-'))
  const project = path.join(dir, 'project')
  const hub = path.join(dir, 'hub')
  fs.mkdirSync(path.join(project, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(project, 'specs', '.core', 'env.config.json'), JSON.stringify({ session: { code: 'SKS', title: agent ? 'agent' : 'spec' } }))
  fs.mkdirSync(hub, { recursive: true })
  return { dir, project, hub, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

function runHook(payload, { project, hub, extra = {} }) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: hub, CLAUDE_PROJECT_DIR: project, SKITTERSPEC_HUB_DIR: hub, ...extra },
  })
}

const pre = (session = SESSION, command = 'ls') => ({ hook_event_name: 'PreToolUse', session_id: session, tool_name: 'Bash', tool_input: { command } })
const stop = (session = SESSION) => ({ hook_event_name: 'Stop', session_id: session, stop_hook_active: false })

function captured() {
  let text = ''
  return { out: (s) => (text += s), text: () => text }
}

// ── the store ──────────────────────────────────────────────────────────────

test('store: set, read and clear a hold, naming who, when and why', () => {
  const s = scratch()
  try {
    assert.strictEqual(hold.readHold(s.hub, SESSION), null)
    const r = hold.setHold(s.hub, { session: SESSION, spec: 'feat-x', project: s.project, by: 'hub', note: '  wrong branch  ', now: AT })
    assert.strictEqual(r.ok, true)
    const h = hold.readHold(s.hub, SESSION)
    assert.deepStrictEqual(h, { session: SESSION, spec: 'feat-x', project: s.project, by: 'hub', at: AT.toISOString(), note: 'wrong branch' })
    assert.ok(hold.isHeld(s.hub, SESSION))
    assert.deepStrictEqual(hold.clearHold(s.hub, SESSION), { ok: true, cleared: true })
    assert.deepStrictEqual(hold.clearHold(s.hub, SESSION), { ok: true, cleared: false })
    assert.strictEqual(hold.readHold(s.hub, SESSION), null)
    // Written by rename: no temp file is left beside it.
    hold.setHold(s.hub, { session: SESSION, now: AT })
    assert.deepStrictEqual(fs.readdirSync(hold.holdsDir(s.hub)), [`${SESSION}.json`])
  } finally {
    s.cleanup()
  }
})

test('store: an unreadable hold reads as held (the harmless branch is not running)', () => {
  const s = scratch()
  try {
    fs.mkdirSync(hold.holdsDir(s.hub), { recursive: true })
    fs.writeFileSync(hold.holdPath(s.hub, SESSION), '{not json')
    assert.deepStrictEqual(hold.readHold(s.hub, SESSION), { session: SESSION, unreadable: true })
    assert.deepStrictEqual(hook.readHold(s.hub, SESSION), { session: SESSION, unreadable: true })
  } finally {
    s.cleanup()
  }
})

test('store: a session id that is not a file name holds nothing', () => {
  const s = scratch()
  try {
    assert.strictEqual(hold.setHold(s.hub, { session: '../x' }).ok, false)
    assert.strictEqual(hold.readHold(s.hub, '..'), null)
  } finally {
    s.cleanup()
  }
})

test('store: the holds on a spec are those naming it and those on its sessions', () => {
  const s = scratch()
  try {
    hold.setHold(s.hub, { session: SESSION, spec: 'feat-x', project: s.project, now: AT })
    hold.setHold(s.hub, { session: OTHER, spec: 'feat-y', project: s.project, now: AT })
    assert.deepStrictEqual(hold.holdsForSpec(s.hub, { project: s.project, spec: 'feat-x' }).map((h) => h.session), [SESSION])
    assert.deepStrictEqual(hold.holdsForSpec(s.hub, { project: s.project, spec: 'feat-z', sessions: [OTHER] }).map((h) => h.session), [OTHER])
    assert.deepStrictEqual(hold.holdsForSpec(s.hub, { project: path.join(s.dir, 'elsewhere'), spec: 'feat-x' }), [])
  } finally {
    s.cleanup()
  }
})

test('the hook keeps the engine’s folder, stop text and release pattern', () => {
  assert.strictEqual(hook.HOLDS_DIR, hold.HOLDS_DIR)
  assert.strictEqual(String(hook.RELEASE_RE), String(hold.RELEASE_RE))
  for (const h of [{ at: AT.toISOString(), note: 'n' }, { at: null, note: null }, { unreadable: true }]) assert.strictEqual(hook.stopText(h), hold.stopText(h))
})

// ── the hook ───────────────────────────────────────────────────────────────

test('hook: a held session is refused every tool call, with the stop text and the note', () => {
  const s = scratch()
  try {
    hold.setHold(s.hub, { session: SESSION, by: 'hub', note: 'stop, wrong spec', now: AT })
    for (const payload of [pre(), { hook_event_name: 'PreToolUse', session_id: SESSION, tool_name: 'Edit', tool_input: { file_path: '/x' } }]) {
      const r = runHook(payload, s)
      assert.strictEqual(r.status, 0)
      const out = JSON.parse(r.stdout).hookSpecificOutput
      assert.strictEqual(out.hookEventName, 'PreToolUse')
      assert.strictEqual(out.permissionDecision, 'deny')
      assert.match(out.permissionDecisionReason, /The operator stopped this session/)
      assert.match(out.permissionDecisionReason, /end your turn now/)
      assert.match(out.permissionDecisionReason, /stop, wrong spec/)
    }
  } finally {
    s.cleanup()
  }
})

test('hook: a held session stops, handed no message and asked for no wait', () => {
  const s = scratch()
  try {
    hold.setHold(s.hub, { session: SESSION, now: AT })
    // A message waiting would otherwise block the stop and carry it on.
    const dir = path.join(s.hub, 'inbox', SESSION)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '1765965600000-0a0b0c0d.json'), JSON.stringify({ text: 'go on' }))
    const r = runHook(stop(), { ...s, extra: { CLAUDE_CODE_ENTRYPOINT: 'cli' } })
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stdout, '', 'the stop goes through')
    assert.ok(!fs.existsSync(path.join(dir, '1765965600000-0a0b0c0d.delivered')), 'the message is left for the resume')
  } finally {
    s.cleanup()
  }
})

test('hook: no session may run agent release, held or not (decision 5)', () => {
  const s = scratch()
  try {
    for (const command of ['skitterspec agent release feat-x', 'pnpm exec skitterspec agent release s', 'node "/x/cli.js" agent release feat-x', 'cd /x && skitterspec agent release a', 'X=1 /usr/local/bin/skitterspec agent release a']) {
      const out = JSON.parse(runHook(pre(OTHER, command), s).stdout).hookSpecificOutput
      assert.strictEqual(out.permissionDecision, 'deny', command)
      assert.match(out.permissionDecisionReason, /only a person may lift it/)
    }
    // Words, not the verb: a grep, an echo or a commit message naming them runs.
    for (const command of ['grep -n "agent release" src/cli.js', 'echo skitterspec agent release', 'git commit -m "a person runs skitterspec agent release"']) {
      assert.strictEqual(runHook(pre(OTHER, command), s).stdout, '', command)
    }
  } finally {
    s.cleanup()
  }
})

test('hook stays silent: no hold file, another session’s hold, agent mode off', () => {
  const s = scratch()
  try {
    assert.strictEqual(runHook(pre(), s).stdout, '', 'no hold')
    hold.setHold(s.hub, { session: OTHER, now: AT })
    assert.strictEqual(runHook(pre(), s).stdout, '', 'another session is held')
    assert.strictEqual(runHook(stop(), s).stdout, '', 'a stop with no hold and no cli entrypoint')
  } finally {
    s.cleanup()
  }
  const off = scratch({ agent: false })
  try {
    hold.setHold(off.hub, { session: SESSION, now: AT })
    assert.strictEqual(runHook(pre(), off).stdout, '', 'agent mode off is never refused')
    assert.strictEqual(runHook(pre(SESSION, 'skitterspec agent release x'), off).stdout, '')
  } finally {
    off.cleanup()
  }
})

test('the hook is registered on PreToolUse, in agent mode only', () => {
  const entry = HOOKS.find((h) => h.key === 'agent-inbox-PreToolUse')
  assert.ok(entry)
  assert.strictEqual(entry.event, 'PreToolUse')
  assert.strictEqual(entry.script, '.claude/hooks/agent-inbox.cjs')
  assert.ok(hooksFor({ session: { title: 'agent' } }).includes(entry))
  assert.ok(!hooksFor({ session: { title: 'spec' } }).includes(entry))
})

// ── the command ────────────────────────────────────────────────────────────

test('agent hold <spec> holds every session bound to it, and the hosted one', () => {
  const s = scratch()
  try {
    bind(s.hub, { session: SESSION, project: s.project, spec: 'feat-x', now: AT, alive: () => false })
    const c = captured()
    const code = agentCommand(['hold', 'feat-x', '--note', 'later'], { project: s.project, stateDir: s.hub, env: {}, out: c.out, now: AT, hostedSession: () => 'hosted-1' })
    assert.strictEqual(code, 0)
    assert.match(c.text(), /held 2 sessions on feat-x/)
    assert.strictEqual(hold.readHold(s.hub, SESSION).note, 'later')
    assert.strictEqual(hold.readHold(s.hub, 'hosted-1').spec, 'feat-x')
    assert.strictEqual(hold.readHold(s.hub, SESSION).by, 'terminal')
  } finally {
    s.cleanup()
  }
})

test('agent hold <session> holds that session; nothing to hold is refused', () => {
  const s = scratch()
  try {
    bind(s.hub, { session: SESSION, project: s.project, spec: 'feat-x', now: AT, alive: () => false })
    const ok = captured()
    assert.strictEqual(agentCommand(['hold', SESSION], { project: s.project, stateDir: s.hub, env: {}, out: ok.out, now: AT, hostedSession: () => null }), 0)
    assert.strictEqual(hold.readHold(s.hub, SESSION).spec, 'feat-x')
    const none = captured()
    assert.strictEqual(agentCommand(['hold', 'feat-nobody'], { project: s.project, stateDir: s.hub, env: {}, out: none.out, now: AT, hostedSession: () => null }), 1)
    assert.match(none.text(), /no session works feat-nobody/)
  } finally {
    s.cleanup()
  }
})

test('agent release lifts a hold from a terminal, and is refused inside a Claude session', () => {
  const s = scratch()
  try {
    hold.setHold(s.hub, { session: SESSION, spec: 'feat-x', project: s.project, now: AT })
    for (const env of [{ CLAUDECODE: '1' }, { CLAUDE_CODE_SESSION_ID: OTHER }, { CLAUDE_CODE_ENTRYPOINT: 'cli' }]) {
      const c = captured()
      assert.strictEqual(agentCommand(['release', 'feat-x'], { project: s.project, stateDir: s.hub, env, out: c.out, hostedSession: () => null }), 1)
      assert.match(c.text(), /refused inside a Claude session/)
      assert.ok(hold.isHeld(s.hub, SESSION), 'still held')
    }
    const c = captured()
    assert.strictEqual(agentCommand(['release', 'feat-x'], { project: s.project, stateDir: s.hub, env: {}, out: c.out, hostedSession: () => null }), 0)
    assert.match(c.text(), /released/)
    assert.ok(!hold.isHeld(s.hub, SESSION))
  } finally {
    s.cleanup()
  }
})

// ── the stall watchdog (decision 7) ────────────────────────────────────────

test('a held spec is stopped on purpose: no stall need, hosted or tab', () => {
  const run = { active: true, stops: [] }
  const idle = [{ state: 'idle', ageMs: 10 * 60 * 1000, session: SESSION }]
  assert.ok(stalledOf({ run, agents: idle }), 'unheld: a stall')
  assert.strictEqual(stalledOf({ run, agents: idle, held: true }), null)
  assert.strictEqual(stalledOf({ hosted: { state: 'stalled', stall: {} }, held: true }), null)
})
