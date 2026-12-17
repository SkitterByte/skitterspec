'use strict'

/**
 * Assign a spec to an idle agent from the hub (feat-hub-assign phase 1).
 *
 * An ASSIGNMENT IS A MESSAGE (decision 3): the verb is queued in the agent's
 * inbox (`hub/inbox.js`), where its `agent wait` wakes on it, so a CLI tab and
 * a hosted agent take it the same way and the terminal shows what it ran.
 *
 *   backlog, or no worktree    /spec-start <spec> --auto --then pause
 *   in flight                  /spec-resume <spec>
 *
 * IDLE IS PROVEN, NEVER ASSUMED (decision 1). An agent is offered only when
 * all of these hold: its beat says waiting and is live, it is bound to no
 * spec and stands in no spec's worktree, an `agent wait` is armed for it
 * (so the message wakes it rather than sitting until its next prompt), and
 * no assignment to it is still pending. Anything the hub cannot tell leaves
 * the agent off the list: a missing offer costs one terminal tab, a wrong one
 * puts two specs on one session (`.claude/rules/negative-checks.md` rule 4).
 *
 * THE BINDING IS CONFIRMED, NOT ASSUMED (decision 4). The assignment is
 * recorded beside the message:
 *
 *   <hub state dir>/assignments/<session>.json   { session, name, project, spec, verb, at }
 *
 * and read against the agent's beat: `assigning` until the beat carries the
 * spec, `bound` once it does (the record is then dropped), and `didnt-take`
 * after 60 seconds without it. A record that did not take is kept until the
 * spec is assigned again or the agent is released, so the page can say so.
 *
 * WHAT WOULD FOOL THIS: a wait whose process died without removing its lock
 * file, with its pid reused, reads as armed (`agentwait.js`). The message is
 * then queued for a session that is not listening; it is kept, and the hub
 * says `didnt-take` after a minute rather than claiming it ran.
 */

const fs = require('node:fs')
const path = require('node:path')

const ASSIGN_DIR = 'assignments'
const TAKE_MS = 60_000
const LIVE = new Set(['working', 'waiting'])
const SAFE = (s) => typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[/\\]|^\.\.?$/.test(s)

const recordPath = (stateDir, session) => path.join(stateDir, ASSIGN_DIR, `${session}.json`)

/** Every pending assignment on this machine. A file that will not read is skipped. */
function readAssignments(stateDir, { fsImpl = fs } = {}) {
  if (!stateDir) return []
  let names
  try {
    names = fsImpl.readdirSync(path.join(stateDir, ASSIGN_DIR))
  } catch {
    return []
  }
  const out = []
  for (const n of names) {
    if (!n.endsWith('.json')) continue
    try {
      const r = JSON.parse(fsImpl.readFileSync(path.join(stateDir, ASSIGN_DIR, n), 'utf8'))
      if (r && SAFE(r.session) && typeof r.spec === 'string' && r.spec && Number.isFinite(Date.parse(r.at))) out.push(r)
    } catch {
      // half-written or hand-edited: skipped
    }
  }
  return out
}

function writeAssignment(stateDir, rec) {
  const file = recordPath(stateDir, rec.session)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + '\n')
  fs.renameSync(tmp, file)
}

function dropAssignment(stateDir, session) {
  if (!SAFE(session)) return
  try {
    fs.unlinkSync(recordPath(stateDir, session))
  } catch {
    // none recorded
  }
}

/**
 * Where an assignment has got to, read against the agent the hub sees now.
 * `bound`, `assigning` or `didnt-take`. Pure.
 */
function assignmentState(rec, agent, now = new Date()) {
  if (agent && agent.bound === rec.spec) return 'bound'
  return now.getTime() - Date.parse(rec.at) < TAKE_MS ? 'assigning' : 'didnt-take'
}

/** The verb an assignment sends for a row, or null for a row that takes none. Pure. */
function verbFor(row) {
  if (!row || row.group === 'done') return null
  if (row.group === 'backlog' || !row.worktree) return `/spec-start ${row.spec} --auto --then pause`
  return `/spec-resume ${row.spec}`
}

/** The project a hub agent belongs to, as the board names it. Pure. */
function projectOf(a, rows) {
  if (a.row && a.row.project) return a.row.project
  if (a.repo) {
    const hit = rows.find((r) => r.repo && path.resolve(r.repo) === path.resolve(a.repo))
    if (hit) return hit.project
  }
  return a.project || null
}

/**
 * Why `agent` cannot take a spec, or null when it is idle. Pure over
 * `waitArmed` and the pending records.
 */
function notIdle(agent, { waitArmed = () => false, pending = [], now = new Date() } = {}) {
  if (!agent) return 'no such agent'
  if (agent.state === 'gone') return `${agent.name || 'it'} is gone`
  if (agent.state !== 'waiting') return `${agent.name || 'it'} is busy`
  if (agent.bound || agent.spec) return `${agent.name || 'it'} is on ${agent.bound || agent.spec}`
  const mine = pending.find((p) => p.session === agent.session)
  if (mine && assignmentState(mine, agent, now) === 'assigning') return `${agent.name || 'it'} is being assigned ${mine.spec}`
  if (!waitArmed(agent.session)) return `${agent.name || 'it'} is not listening — no agent wait is armed`
  return null
}

/**
 * Who holds `row`'s spec: a live agent on it, or an assignment still
 * pending for it. Null when nobody does. Pure.
 */
function holderOf(row, { agents = [], pending = [], now = new Date() } = {}) {
  if (row.agent && LIVE.has(row.agent.state)) return row.agent.name || 'an agent'
  if (row.hosted && LIVE.has(row.hosted.state)) return 'a hosted session'
  for (const p of pending) {
    if (p.spec !== row.spec || p.project !== row.project) continue
    const a = agents.find((x) => x.session === p.session)
    if (assignmentState(p, a, now) === 'assigning') return p.name || 'an agent'
  }
  return null
}

/**
 * Join assignment to the model: every row the hub may assign gains
 * `assign: { action, verb, agents: [names], pending }`, and every agent with a
 * record gains `assignment: { spec, state }`. Mutates `model`.
 *
 * `action` is null for a hub that cannot write: the row then offers no
 * names it could not send to.
 */
function joinAssign(model, { stateDir, now = new Date(), waitArmed = () => false, action = null } = {}) {
  const rows = Object.values(model.groups || {}).flat()
  const agents = model.agents || []
  const pending = readAssignments(stateDir)
  for (const p of pending) {
    const a = agents.find((x) => x.session === p.session)
    const state = assignmentState(p, a, now)
    // Bound: the beat carries the spec, so the record has done its job.
    if (state === 'bound') {
      dropAssignment(stateDir, p.session)
      continue
    }
    if (a) a.assignment = { spec: p.spec, state }
  }
  const live = pending.filter((p) => {
    const a = agents.find((x) => x.session === p.session)
    return assignmentState(p, a, now) !== 'bound'
  })
  for (const r of rows) {
    delete r.assign
    const verb = verbFor(r)
    if (!verb || !r.repo || r.relayed) continue
    const mine = live.find((p) => p.spec === r.spec && p.project === r.project)
    const pend = mine ? { name: mine.name, state: assignmentState(mine, agents.find((x) => x.session === mine.session), now) } : null
    const held = holderOf(r, { agents, pending: live, now })
    if (held && !pend) continue
    const idle = agents.filter((a) => projectOf(a, rows) === r.project && !notIdle(a, { waitArmed, pending: live, now })).map((a) => a.name).filter(Boolean)
    r.assign = { action: action ? action(r.project) : null, verb, agents: held ? [] : idle, pending: pend }
  }
  return model
}

/**
 * Assign `spec` to the agent called `name` in `project`. Every check is made
 * against the model the hub draws, read fresh for this request.
 *
 *   { ok: true, verb, session }
 *   { ok: false, status, why }      nothing queued, nothing recorded
 */
function assign(stateDir, model, { project, spec, name, from = null, now = new Date(), waitArmed = () => false, queue = null } = {}) {
  if (!stateDir) return { ok: false, status: 405, why: 'this hub keeps no state' }
  const rows = Object.values(model.groups || {}).flat()
  const row = rows.find((r) => r.project === project && r.spec === spec)
  if (!row) return { ok: false, status: 404, why: `${spec} is not on the board in ${project}` }
  const verb = verbFor(row)
  if (!verb) return { ok: false, status: 409, why: `${spec} is finished` }
  const pending = readAssignments(stateDir)
  const agents = model.agents || []
  const held = holderOf(row, { agents, pending, now })
  if (held) return { ok: false, status: 409, why: `${spec} is already held by ${held}` }
  const hits = agents.filter((a) => a.name === name && projectOf(a, rows) === project && a.state !== 'gone')
  if (!hits.length) return { ok: false, status: 404, why: `no live agent called ${name} in ${project}` }
  if (hits.length > 1) return { ok: false, status: 409, why: `${hits.length} live sessions answer to ${name}` }
  const agent = hits[0]
  const why = notIdle(agent, { waitArmed, pending, now })
  if (why) return { ok: false, status: 409, why }
  const send = queue || ((opts) => require('./inbox.js').queueMessage(stateDir, opts))
  const sent = send({ session: agent.session, text: verb, from, name: agent.name, project, now })
  if (!sent.ok) return { ok: false, status: 400, why: sent.why }
  writeAssignment(stateDir, { session: agent.session, name: agent.name, project, spec, verb, at: now.toISOString() })
  return { ok: true, verb, session: agent.session }
}

/**
 * Release the agent called `name` from its spec: its binding is dropped, any
 * pending assignment with it, and the agent is told in its inbox so it stops
 * working the spec. The spec stays where it is — its folder, its branch and
 * its worktree are not touched.
 */
function unassign(stateDir, model, { project, name, from = null, now = new Date(), queue = null } = {}) {
  if (!stateDir) return { ok: false, status: 405, why: 'this hub keeps no state' }
  const rows = Object.values(model.groups || {}).flat()
  const hits = (model.agents || []).filter((a) => a.name === name && projectOf(a, rows) === project && a.state !== 'gone')
  if (!hits.length) return { ok: false, status: 404, why: `no live agent called ${name} in ${project}` }
  if (hits.length > 1) return { ok: false, status: 409, why: `${hits.length} live sessions answer to ${name}` }
  const agent = hits[0]
  const pend = readAssignments(stateDir).find((p) => p.session === agent.session)
  const spec = agent.bound || (pend && pend.spec) || null
  if (!spec) return { ok: false, status: 409, why: `${name} is not assigned a spec` }
  require('../env/binding.js').unbind(stateDir, { session: agent.session })
  dropAssignment(stateDir, agent.session)
  const send = queue || ((opts) => require('./inbox.js').queueMessage(stateDir, opts))
  send({ session: agent.session, text: `You were unassigned from ${spec} on the hub. Stop working on it and leave it where it is; do not run /spec-next for it.`, from, name: agent.name, project, now })
  return { ok: true, spec }
}

module.exports = { ASSIGN_DIR, TAKE_MS, readAssignments, assignmentState, verbFor, notIdle, holderOf, joinAssign, assign, unassign }
