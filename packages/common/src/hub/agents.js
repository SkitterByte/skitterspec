'use strict'

/**
 * The agents on the hub (feat-agent-names phase 3): every session's
 * heartbeat, read from `<hub state dir>/agents/<session>.json` (written by the
 * `agent-beat` hook), joined to the board rows it is working on.
 *
 * A HEARTBEAT IS A CLAIM WITH AN AGE, NEVER A FACT (decision 7). A session
 * that crashed, or whose tab was closed, wrote no `ended`, so every beat is
 * judged by its age as well as its word:
 *
 *   working, beat under 2 hours old    working
 *   waiting, beat under a day old      waiting
 *   either, older than that            gone: "not seen since <time>"
 *   ended                              not listed
 *
 * A working session beats on every prompt and every stop, so two hours with
 * neither is not a session still working. A waiting one beats nothing while
 * it waits, so it is given the day its number is held for (`env/agents.js`).
 * A gone session is listed for a week, then dropped from the page: by then
 * nothing about it is news. The file itself is never touched here.
 *
 * THE SPEC IS FOUND FROM THE WORKING DIRECTORY (decision 6): a session
 * standing in, or under, a board row's worktree is on that spec.
 *
 * WHAT WOULD FOOL THIS: a session in the primary checkout, building a spec in
 * `checkout` mode or with `--worktree`, reads as on no spec. That is the
 * quiet way to be wrong: an agent listed on its own, and its spec saying no
 * agent is on it, never an agent drawn on a spec it is not working.
 */

const fs = require('node:fs')
const path = require('node:path')

const WORKING_LIMIT_MS = 2 * 60 * 60 * 1000
const WAITING_LIMIT_MS = 24 * 60 * 60 * 1000
const GONE_LIST_MS = 7 * 24 * 60 * 60 * 1000

/**
 * `{ ok: true, beats }`, or `{ ok: false, why }` when the folder is there but
 * cannot be listed. No folder is no agents: a hub nobody runs agent mode on.
 * A single file that cannot be read is skipped, never the whole list.
 */
function readBeats(stateDir, { fsImpl = fs } = {}) {
  if (!stateDir) return { ok: true, beats: [] }
  const dir = path.join(stateDir, 'agents')
  let names
  try {
    names = fsImpl.readdirSync(dir)
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, beats: [] }
    return { ok: false, why: error.message }
  }
  const beats = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    try {
      const beat = JSON.parse(fsImpl.readFileSync(path.join(dir, name), 'utf-8'))
      if (beat && typeof beat === 'object' && typeof beat.session === 'string' && Number.isFinite(Date.parse(beat.at))) beats.push(beat)
    } catch {
      // half-written or hand-edited: skipped
    }
  }
  return { ok: true, beats }
}

/** A beat's `machine` as `{ id, label }`, or null when it has none it can read. Pure. */
function machineFrom(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !m.id) return null
  return { id: m.id, label: typeof m.label === 'string' && m.label ? m.label : null }
}

/**
 * One beat as the page shows it, or null when it is not shown (ended, a
 * state this version does not know, or gone for over a week). Pure.
 */
function agentOf(beat, now = new Date()) {
  if (!beat || beat.state === 'ended') return null
  if (beat.state !== 'working' && beat.state !== 'waiting') return null
  const at = Date.parse(beat.at)
  if (!Number.isFinite(at)) return null
  const age = Math.max(0, now.getTime() - at)
  const limit = beat.state === 'working' ? WORKING_LIMIT_MS : WAITING_LIMIT_MS
  const state = age < limit ? beat.state : 'gone'
  if (state === 'gone' && age > GONE_LIST_MS) return null
  return {
    session: beat.session,
    name: typeof beat.name === 'string' && beat.name ? beat.name : null,
    project: typeof beat.project === 'string' ? beat.project : null,
    cwd: typeof beat.cwd === 'string' && beat.cwd ? beat.cwd : null,
    state,
    at: new Date(at).toISOString(),
    ageMs: age,
    // The instant this was judged at, so a page drawn from it says "since
    // 08:37" against the same clock that called it gone, not today's.
    asOf: now.toISOString(),
    // `on` is the only word that draws anything (decision 9): `unknown`
    // proves nothing, and nothing is ever said for it.
    remote: beat.remote === 'on',
    // Which machine (feat-hub-relay-ready): carried, never drawn. A local hub
    // sees one machine, so only a relay has a use for it. A beat written
    // before it existed, or one whose record could not be read, has none.
    machine: machineFrom(beat.machine),
    spec: null,
    row: null,
  }
}

/** Is `dir` the worktree, or inside it? Pure. */
function within(dir, root) {
  if (!dir || !root) return false
  const rel = path.relative(path.resolve(root), path.resolve(dir))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

const ORDER = { waiting: 0, working: 1, gone: 2 }

/**
 * Join the agents to the model's rows. Mutates `model`: each row gains
 * `agent` (the freshest session on it, null for none, undefined for cannot
 * tell), and `model.agents` lists
 * every agent shown, waiting first, then working, then gone, each oldest
 * first within its state so the longest wait leads.
 *
 * A beats folder that cannot be read is said once (`agentsUnreadable`) and
 * joins nothing: every spec then reads as having no agent it can name.
 */
/**
 * An answer nobody picked up (feat-turn-engine decision 8): the agent on the
 * spec says why, in words. Run on every way out of `joinAgents`, so a hub
 * that could read no heartbeats still says the answer is saved.
 */
function withUnread(rows, model) {
  const { unreadWords } = require('../env/turn.js')
  for (const r of rows) {
    delete r.unread
    if (r.turn && r.turn.status && r.turn.status.state === 'not-picked-up') r.unread = unreadWords(r.agent, r.spec)
  }
  return model
}

function joinAgents(model, beatsRead, now = new Date()) {
  model.agents = []
  model.agentsUnreadable = null
  const rows = Object.values(model.groups || {}).flat()
  // `agent` is left UNDEFINED where nothing can be said: no beats read, or a
  // project none of whose sessions has ever beaten (it does not run agent
  // mode). Null is the positive "no agent is on this spec", said only for a
  // project whose sessions do beat (`.claude/rules/negative-checks.md` rule 1).
  for (const r of rows) delete r.agent
  if (!beatsRead) return withUnread(rows, model)
  if (!beatsRead.ok) {
    model.agentsUnreadable = beatsRead.why || 'they could not be read'
    return withUnread(rows, model)
  }
  const beating = new Set()
  for (const b of beatsRead.beats) {
    const cwd = typeof b.cwd === 'string' ? b.cwd : null
    for (const r of rows) if (r.repo && (within(cwd, r.repo) || (r.worktree && within(cwd, r.worktree)))) beating.add(r.repo)
  }
  for (const r of rows) if (r.repo && beating.has(r.repo)) r.agent = null
  const agents = beatsRead.beats.map((b) => agentOf(b, now)).filter(Boolean)
  for (const a of agents) {
    // The deepest worktree wins, so a worktree inside another names its own.
    const hit = rows
      .filter((r) => r.worktree && within(a.cwd, r.worktree))
      .sort((x, y) => y.worktree.length - x.worktree.length)[0]
    if (!hit) continue
    a.spec = hit.spec
    a.row = hit
    // The live session wins over a gone one; then the fresher beat.
    if (!hit.agent || ORDER[a.state] < ORDER[hit.agent.state] || (a.state === hit.agent.state && a.ageMs < hit.agent.ageMs)) {
      hit.agent = a
    }
  }
  model.agents = agents.sort((x, y) => ORDER[x.state] - ORDER[y.state] || y.ageMs - x.ageMs)
  return withUnread(rows, model)
}

/** An age as the chips say it: `just now`, `6m`, `3h`, `2d`. Pure. */
function ageWords(ms) {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

module.exports = { WORKING_LIMIT_MS, WAITING_LIMIT_MS, GONE_LIST_MS, readBeats, agentOf, joinAgents, ageWords, within }
