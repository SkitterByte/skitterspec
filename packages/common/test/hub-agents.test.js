'use strict'

/**
 * Agents on the hub (feat-agent-names phase 3). A heartbeat is a claim with
 * an age (decision 7), so the half that matters is the one that says less:
 * a stale beat is never shown as working, `remote: unknown` draws nothing,
 * no agents at all is a plain line, and an unreadable folder accuses nobody.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const { readBeats, agentOf, joinAgents, ageWords, WORKING_LIMIT_MS, WAITING_LIMIT_MS, GONE_LIST_MS } = require('../src/hub/agents.js')

const NOW = new Date('2026-12-07T10:42:00')
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()
const MIN = 60_000

const WT = path.join(os.tmpdir(), 'acme-wt')

function board(rows) {
  const groups = { needsYou: [], running: [], parked: [], done: [], backlog: [] }
  for (const r of rows) groups[r.group].push({ project: 'acme', repo: '/repo/acme', verb: null, type: null, text: '', sentence: 'A sentence.', ...r })
  return { ok: true, data: { groups, cannotTell: [] } }
}

const ROWS = [
  { group: 'needsYou', spec: 'feat-alpha', type: 'review', verb: 'verdict', worktree: path.join(WT, 'alpha') },
  { group: 'running', spec: 'feat-beta', worktree: path.join(WT, 'beta') },
  { group: 'backlog', spec: 'feat-gamma' },
]

const beat = (session, extra) => ({ session, name: null, project: 'acme', cwd: null, state: 'working', remote: 'unknown', at: ago(MIN), ...extra })

function modelWith(beats) {
  const model = buildModel({ board: board(ROWS), now: NOW })
  return joinAgents(model, { ok: true, beats }, NOW)
}

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-hub-agents-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── states and ages ────────────────────────────────────────────────────────

test('a fresh working beat is working, a fresh waiting beat is waiting', () => {
  assert.strictEqual(agentOf(beat('a', { state: 'working', at: ago(3 * MIN) }), NOW).state, 'working')
  assert.strictEqual(agentOf(beat('a', { state: 'waiting', at: ago(6 * 60 * MIN) }), NOW).state, 'waiting')
})

test('a stale beat is never working: past its limit it is gone', () => {
  assert.strictEqual(agentOf(beat('a', { state: 'working', at: ago(WORKING_LIMIT_MS + MIN) }), NOW).state, 'gone')
  assert.strictEqual(agentOf(beat('a', { state: 'waiting', at: ago(WAITING_LIMIT_MS + MIN) }), NOW).state, 'gone')
})

test('ended, unknown states and week-old beats are not listed', () => {
  assert.strictEqual(agentOf(beat('a', { state: 'ended' }), NOW), null)
  assert.strictEqual(agentOf(beat('a', { state: 'thinking' }), NOW), null)
  assert.strictEqual(agentOf(beat('a', { state: 'working', at: ago(GONE_LIST_MS + MIN) }), NOW), null)
})

test('ageWords: just now, minutes, hours, days', () => {
  assert.deepStrictEqual([ageWords(10_000), ageWords(6 * MIN), ageWords(3 * 60 * MIN), ageWords(3 * 24 * 60 * MIN)], ['just now', '6m', '3h', '3d'])
})

// ── the join ───────────────────────────────────────────────────────────────

test('an agent in a spec worktree, or under it, is on that spec', () => {
  const m = modelWith([
    beat('a', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha', 'packages', 'x'), at: ago(6 * MIN) }),
    beat('b', { name: 'SKS 2', cwd: path.join(WT, 'beta') }),
  ])
  assert.strictEqual(m.groups.needsYou[0].agent.name, 'SKS 1')
  assert.strictEqual(m.groups.running[0].agent.name, 'SKS 2')
  assert.strictEqual(m.agents[0].spec, 'feat-alpha', 'waiting leads')
})

test('a live agent wins a spec over a gone one, and a spec with none has none', () => {
  const m = modelWith([
    beat('old', { name: 'SKS 3', cwd: path.join(WT, 'alpha'), at: ago(WORKING_LIMIT_MS + MIN) }),
    beat('new', { name: 'SKS 1', cwd: path.join(WT, 'alpha'), at: ago(MIN) }),
  ])
  assert.strictEqual(m.groups.needsYou[0].agent.name, 'SKS 1')
  assert.strictEqual(m.groups.running[0].agent, null)
})

test('an agent outside every worktree is listed on its own, with no spec', () => {
  const m = modelWith([beat('a', { name: 'SKS 4', cwd: '/repo/acme' }), beat('b', { cwd: `${path.join(WT, 'alpha')}-other` })])
  assert.deepStrictEqual(m.agents.map((a) => a.spec), [null, null])
  assert.strictEqual(m.groups.needsYou[0].agent, null, 'a sibling folder with the same prefix is not inside')
})

// ── which machine (feat-hub-relay-ready phase 1) ───────────────────────────

test('an agent carries its beat’s machine into the model', () => {
  const m = modelWith([beat('a', { cwd: path.join(WT, 'alpha'), machine: { id: 'm-1', label: 'mbp' } })])
  assert.deepStrictEqual(m.agents[0].machine, { id: 'm-1', label: 'mbp' })
})

test('a beat with no machine, or one it cannot read, is still listed, with none', () => {
  const m = modelWith([
    beat('old', { cwd: path.join(WT, 'alpha') }),
    beat('odd', { cwd: path.join(WT, 'beta'), machine: { label: 'no id' } }),
  ])
  assert.strictEqual(m.agents.length, 2)
  assert.deepStrictEqual(m.agents.map((a) => a.machine), [null, null])
})

test('the machine is carried, never drawn: the page is the same with it or without', () => {
  const at = ago(6 * MIN)
  const without = modelWith([beat('a', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha'), at })])
  const withIt = modelWith([beat('a', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha'), at, machine: { id: 'm-1', label: 'mbp' } })])
  for (const view of ['now', 'agents', 'parked', 'projects']) {
    assert.strictEqual(renderHubPage(withIt, { view, now: NOW }), renderHubPage(without, { view, now: NOW }), view)
  }
})

// ── the page ───────────────────────────────────────────────────────────────

test('a waiting agent is drawn on its card: badge, Waiting with its age', () => {
  const m = modelWith([beat('a', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha'), at: ago(6 * MIN) })])
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<span class="sess">SKS 1<\/span>feat-alpha/)
  // Needs you's row says how long it has waited; its item says who waits.
  assert.match(html, /<span class="kh t-needs">Give a verdict<\/span><span class="mu"> · 6m<\/span>/)
  assert.match(html, /<dt>Agent<\/dt><dd>SKS 1 · Waiting 6m<\/dd>/)
})

test('a fresh working agent reads Working; a stale one reads Not seen since, never Working', () => {
  const fresh = renderHubPage(modelWith([beat('a', { name: 'SKS 2', cwd: path.join(WT, 'beta'), at: ago(3 * MIN) })]), { now: NOW })
  assert.match(fresh, /Working 3m/)
  const stale = renderHubPage(modelWith([beat('a', { name: 'SKS 2', cwd: path.join(WT, 'beta'), at: ago(WORKING_LIMIT_MS + 5 * MIN) })]), { now: NOW })
  assert.doesNotMatch(stale, /Working \d/)
  assert.match(stale, /Not seen since 08:37/)
})

test('a gone agent on the opened item shows when it was seen and the way back', () => {
  const m = modelWith([beat('sess-1', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha'), at: ago(WAITING_LIMIT_MS + 60 * MIN) })])
  const html = renderHubPage(m, { row: 'acme/feat-alpha', now: NOW })
  assert.match(html, /SKS 1 has not been seen since Sun 09:42/)
  assert.match(html, /claude --resume sess-1/)
})

test('remote: on draws the Remote Control marker; unknown draws nothing', () => {
  const on = renderHubPage(modelWith([beat('a', { name: 'SKS 1', remote: 'on', cwd: path.join(WT, 'beta') })]), { now: NOW })
  assert.match(on, /Remote Control/)
  const unknown = renderHubPage(modelWith([beat('a', { name: 'SKS 1', remote: 'unknown', cwd: path.join(WT, 'beta') })]), { now: NOW })
  assert.doesNotMatch(unknown, /Remote Control/)
})

test('the opened item says when no agent is on the spec, in a project whose sessions beat', () => {
  const beating = modelWith([beat('a', { state: 'ended', cwd: path.join(WT, 'alpha') })])
  assert.match(renderHubPage(beating, { row: 'acme/feat-beta', now: NOW }), /No agent on this spec\./)
})

test('stays silent about agents in a project none of whose sessions beat', () => {
  const quiet = modelWith([beat('a', { cwd: '/elsewhere/tool' })])
  assert.doesNotMatch(renderHubPage(quiet, { row: 'acme/feat-beta', now: NOW }), /No agent on this spec/)
})

test('each project lists its agents, each one tap from its feed page; one in no project is listed after them', () => {
  const m = modelWith([
    beat('w', { name: 'SKS 2', cwd: path.join(WT, 'beta') }),
    beat('q', { name: 'SKS 1', state: 'waiting', cwd: path.join(WT, 'alpha'), at: ago(6 * MIN) }),
    beat('g', { name: 'SKS 3', project: null, cwd: '/elsewhere/tool', at: ago(WORKING_LIMIT_MS + MIN) }),
  ])
  // A project's agents are listed on Running now (feat-hub-control-surface).
  const html = renderHubPage(m, { view: 'running', now: NOW })
  const acme = html.split('id="p-acme"')[1].split('<section class="proj"')[0]
  assert.match(acme, /Agents <span class="mu">2<\/span>/)
  assert.match(acme, /<a class="cd hot" href="\.\/agent\/acme\/SKS%201">/, 'a waiting agent opens its feed page')
  assert.match(acme, /<a class="cd" href="\.\/agent\/acme\/SKS%202">/)
  const other = html.split('Other agents')[1]
  assert.ok(other, 'an agent in no project on the board is still listed')
  assert.match(other, /SKS 3/)
  assert.match(other, /Not seen since/)
})

test('Needs you names the agent, the spec and the need, opens the agent page, and lists the oldest first', () => {
  const two = buildModel({
    board: board([
      { group: 'needsYou', spec: 'feat-new', type: 'review', verb: 'verdict', worktree: path.join(WT, 'new') },
      { group: 'needsYou', spec: 'feat-old', type: 'question', verb: 'answer', worktree: path.join(WT, 'old') },
    ]),
    now: NOW,
  })
  joinAgents(two, { ok: true, beats: [beat('n', { name: 'SKS 4', state: 'waiting', cwd: path.join(WT, 'new'), at: ago(2 * MIN) }), beat('o', { name: 'SKS 5', state: 'waiting', cwd: path.join(WT, 'old'), at: ago(20 * MIN) })] }, NOW)
  const page = renderHubPage(two, { now: NOW })
  const strip = /<section class="nl q" aria-label="Needs you">(.*?)<\/section>/s.exec(page)[1]
  assert.ok(strip.indexOf('feat-old') < strip.indexOf('feat-new'), 'waiting longest first, whatever the board\'s order')
  // A row opens its item here (feat-hub-control-surface); the item links the agent's page.
  assert.match(strip, /href="\.\/\?row=acme%2Ffeat-old"[^>]*>.*?<span class="sess">SKS 5<\/span>feat-old/s)
  assert.match(page.slice(page.indexOf('<section class="rd" id="item">')), /<h1>feat-old<\/h1>[^]*?<a href="\.\/agent\/acme\/SKS%205">SKS 5<\/a>/)
})

test('a waiting agent on no spec still needs you, and an entry with no age keeps the board\'s order after the rest', () => {
  const m = modelWith([beat('z', { name: 'SKS 9', state: 'waiting', cwd: '/elsewhere/tool', at: ago(30 * MIN) })])
  const { needsEntries } = require('../src/hub/page.js')
  const entries = needsEntries(m)
  assert.deepStrictEqual(entries.map((e) => (e.row ? e.row.spec : e.agent.name)), ['SKS 9', 'feat-alpha'], 'the aged one first; the row with no waiting agent after it')
  const strip = /<section class="nl q" aria-label="Needs you">(.*?)<\/section>/s.exec(renderHubPage(m, { now: NOW }))[1]
  assert.match(strip, /<span class="sess">SKS 9<\/span><span class="mu">No spec<\/span>/)
})

test('stays silent with no agents at all: no Agents list, no counts, no markers', () => {
  const m = modelWith([])
  // The page's own content: the frame's strip draws chips of its own.
  const html = /<main [^>]*>([\s\S]*?)<\/main>/.exec(renderHubPage(m, { now: NOW }))[1]
  assert.doesNotMatch(html, /Agents <span|Other agents|class="sess"|class="chip /)
})

test('stays silent on a heartbeats folder it cannot read: said once, nobody accused', () => {
  const model = joinAgents(buildModel({ board: board(ROWS), now: NOW }), { ok: false, why: 'EACCES' }, NOW)
  const html = renderHubPage(model, { now: NOW })
  assert.strictEqual((html.match(/The agents' heartbeats could not be read/g) || []).length, 1)
  assert.doesNotMatch(html, /No agent has been seen/)
  assert.doesNotMatch(renderHubPage(model, { row: 'acme/feat-beta', now: NOW }), /No agent on this spec/)
})

// ── the files ──────────────────────────────────────────────────────────────

test('readBeats: no folder is no agents; a broken file is skipped, the rest read', () => {
  const s = scratch()
  try {
    assert.deepStrictEqual(readBeats(s.dir), { ok: true, beats: [] })
    fs.mkdirSync(path.join(s.dir, 'agents'))
    fs.writeFileSync(path.join(s.dir, 'agents', 'a.json'), JSON.stringify(beat('a')))
    fs.writeFileSync(path.join(s.dir, 'agents', 'b.json'), '{ half')
    fs.writeFileSync(path.join(s.dir, 'agents', 'c.json.123.tmp'), '{}')
    assert.deepStrictEqual(readBeats(s.dir).beats.map((b) => b.session), ['a'])
  } finally {
    s.cleanup()
  }
})

// ── the turn (feat-turn-engine phase 2) ─────────────────────────────────────

const TURN_ROWS = [
  { group: 'running', spec: 'feat-read', verb: 'reading', worktree: path.join(WT, 'read'), turn: { turn: 2, current: { id: 'q1', type: 'question', title: 'Which?' }, more: 2, status: { state: 'replying', sentAt: ago(MIN), since: ago(MIN / 2) } } },
  { group: 'needsYou', spec: 'feat-unread', verb: 'unread', type: 'look', worktree: path.join(WT, 'unread'), turn: { turn: 1, current: { id: 'p2s1', type: 'steps', title: 'Check' }, more: 0, status: { state: 'not-picked-up', because: 'no-wait' } } },
  { group: 'needsYou', spec: 'feat-plain', verb: 'answer', type: 'question', worktree: path.join(WT, 'plain') },
]

test('turn: a row carries the current item, how many follow and the status; junk is dropped', () => {
  const model = buildModel({ board: board([...TURN_ROWS, { group: 'needsYou', spec: 'feat-junk', turn: { current: { type: 'poll' }, more: -1, status: { state: 'weird' } } }]), now: NOW })
  const read = model.groups.running.find((r) => r.spec === 'feat-read')
  assert.deepStrictEqual([read.turn.current.type, read.turn.more, read.turn.status.state], ['question', 2, 'replying'])
  const junk = model.groups.needsYou.find((r) => r.spec === 'feat-junk')
  assert.deepStrictEqual(junk.turn, { turn: null, current: null, more: 0, status: null })
  assert.strictEqual(model.groups.needsYou.find((r) => r.spec === 'feat-plain').turn, null)
})

test('turn: an answer not picked up gets words from the agent on it', () => {
  const stuck = joinAgents(buildModel({ board: board(TURN_ROWS), now: NOW }), { ok: true, beats: [beat('s', { name: 'ACME 1', state: 'waiting', cwd: path.join(WT, 'unread') })] }, NOW)
  const row = stuck.groups.needsYou.find((r) => r.spec === 'feat-unread')
  assert.strictEqual(row.unread.because, 'stuck')
  assert.match(row.unread.text, /ACME 1 .*\/spec-resume feat-unread/)
  const busy = joinAgents(buildModel({ board: board(TURN_ROWS), now: NOW }), { ok: true, beats: [beat('s', { name: 'ACME 1', state: 'working', cwd: path.join(WT, 'unread') })] }, NOW)
  assert.strictEqual(busy.groups.needsYou.find((r) => r.spec === 'feat-unread').unread.because, 'busy')
  const none = joinAgents(buildModel({ board: board(TURN_ROWS), now: NOW }), { ok: true, beats: [beat('s', { cwd: '/repo/acme' })] }, NOW)
  assert.strictEqual(none.groups.needsYou.find((r) => r.spec === 'feat-unread').unread.because, 'no-agent')
  const blind = joinAgents(buildModel({ board: board(TURN_ROWS), now: NOW }), null, NOW)
  assert.strictEqual(blind.groups.needsYou.find((r) => r.spec === 'feat-unread').unread.because, 'cannot-tell', 'no heartbeats read is cannot-tell, and the answer is still said to be saved')
})

test('turn stays silent: rows reading an answer, or with no turn, get no words', () => {
  const m = joinAgents(buildModel({ board: board(TURN_ROWS), now: NOW }), { ok: true, beats: [] }, NOW)
  for (const spec of ['feat-read', 'feat-plain']) assert.strictEqual(Object.values(m.groups).flat().find((r) => r.spec === spec).unread, undefined, spec)
})
