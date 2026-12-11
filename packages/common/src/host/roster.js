'use strict'

/**
 * The roster and the spec index (feat-agent-liveness phase 2): what the
 * project's host knows for certain about its agents and its specs.
 *
 * AN AGENT IS A BEAT WITH A PROVEN PROCESS. Each heartbeat (`agent-beat.cjs`)
 * names the `claude` process that wrote it and when that process started. On
 * this machine the host checks that the pid is running and still started
 * then, so a closed tab reads `gone` on the next check, not two hours later:
 *
 *   working     the process runs and its last beat was a prompt or a tool
 *   idle        the process runs and its last beat was a stop
 *   needs-you   the process runs, and it is on a permission prompt (not an
 *               idle notice), or its
 *               spec has an open question, an armed review or open steps
 *   gone        the process has exited, or its pid now belongs to another
 *   cannot-tell no pid to check: a beat from another machine, from before
 *               this spec, or the first seconds of a Windows session
 *
 * `cannot-tell` is never drawn as working (`.claude/rules/negative-checks.md`
 * rule 4): it carries the beat's age and says nothing about whether it runs.
 *
 * A SPEC IS RUNNING ONLY WHILE A PROVEN AGENT HOLDS IT. Bound by `agent
 * bind`, held by an agent whose process runs. An in-progress spec with no such
 * agent is `no-agent`; one held only by a `cannot-tell` agent is
 * `unconfirmed`. The folder bucket never says running on its own.
 *
 * WHAT WOULD FOOL THIS: a beat whose `repo` is missing (a hook from before
 * this phase) is matched to the project by its binding, then by its working
 * directory lying under the project. A session started from a worktree with
 * neither reads as on no project, and is left out: an agent missing from a
 * list, never one drawn on the wrong project.
 */

const fs = require('node:fs')
const path = require('node:path')

const { readBeats } = require('../hub/agents.js')
const { readBindings, pidAlive } = require('../env/binding.js')
const { readAgents } = require('../env/agents.js')
const beatHook = require('../../assets/hooks/agent-beat.cjs')

// A gone agent stays on the list this long, so a tab that closed is seen to
// have closed; then it is dropped. The beat file itself is never touched.
const GONE_LIST_MS = 60 * 60 * 1000
// A beat with no pid to check is listed for a day, with its age.
const UNKNOWN_LIST_MS = 24 * 60 * 60 * 1000

const same = (a, b, platform = process.platform) =>
  typeof a === 'string' && typeof b === 'string' && (platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b))

const under = (child, parent) => {
  if (typeof child !== 'string' || typeof parent !== 'string') return false
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** This machine's id, as the hook minted it, or null. */
function machineIdOf(hubDir, { fsImpl = fs } = {}) {
  try {
    const m = JSON.parse(fsImpl.readFileSync(path.join(hubDir, beatHook.MACHINE_FILE), 'utf8'))
    return m && typeof m.id === 'string' && m.id ? m.id : null
  } catch {
    return null
  }
}

/**
 * A start-time reader over one `ps -A` read, so a check of N agents costs one
 * process, not N. Null on Windows, where the pid alone answers: the hook's
 * Windows start time comes from a different source and is not compared.
 */
function startReader({ platform = process.platform, read = beatHook.readProcs } = {}) {
  if (platform === 'win32') return () => null
  const procs = read(process.pid, { platform })
  return (pid) => {
    const p = procs.get(pid)
    return p ? p.start : null
  }
}

/**
 * Is a beat's process proven? `yes`, `no` or `unknown`. Pure over `alive`
 * and `startOf`.
 */
function proven(beat, { local, alive = pidAlive, startOf = () => null }) {
  if (!local || !Number.isInteger(beat.pid)) return 'unknown'
  if (!alive(beat.pid)) return 'no'
  const now = startOf(beat.pid)
  if (typeof beat.pidStart === 'string' && beat.pidStart && typeof now === 'string' && now && now !== beat.pidStart) return 'no'
  return 'yes'
}

/**
 * The agents of one project, as the hub draws them. Pure over its inputs:
 * `beats` and `bindings` as read, `needs` a map of spec → need, `machineId`
 * this machine's.
 */
/**
 * The names the record holds, session → `SKS 3` (feat-agent-names-at-start).
 * A session is named at start, before any beat carries the name. An
 * unreadable record is no names: the id is shown, never a wrong name.
 */
function namesOf(hubDir, { read = readAgents } = {}) {
  const out = new Map()
  const r = read(hubDir)
  if (!r || !r.ok) return out
  for (const [session, e] of Object.entries(r.sessions || {})) {
    if (e && typeof e.code === 'string' && Number.isInteger(e.number)) out.set(session, `${e.code} ${e.number}`)
  }
  return out
}

function rosterOf({ beats, bindings = [], project, machineId = null, needs = new Map(), names = new Map(), now = new Date(), alive = pidAlive, startOf = () => null, platform = process.platform }) {
  const bound = new Map(bindings.map((b) => [b.session, b]))
  const out = []
  for (const beat of beats) {
    if (!beat || beat.state === 'ended') continue
    const binding = bound.get(beat.session) || null
    const mine = beat.repo ? same(beat.repo, project, platform) : binding ? same(binding.project, project, platform) : under(beat.cwd, project)
    if (!mine) continue
    const at = Date.parse(beat.at)
    const age = Number.isFinite(at) ? now.getTime() - at : Infinity
    const local = Boolean(machineId && beat.machine && beat.machine.id === machineId)
    const p = proven(beat, { local, alive, startOf })
    const spec = (binding && same(binding.project, project, platform) && binding.spec) || beat.spec || null
    let state
    let need = null
    if (p === 'no') state = 'gone'
    else if (p === 'unknown') state = 'cannot-tell'
    else {
      need = spec ? needs.get(spec) || null : null
      // Only a permission prompt needs the person. An idle notice, or one
      // this version cannot read (no `notice`), is a session at rest.
      if (beat.event === 'Notification' && beat.notice === 'permission') need = need || { kind: 'permission', since: beat.at }
      state = need ? 'needs-you' : beat.state === 'working' ? 'working' : 'idle'
    }
    if (state === 'gone' && age > GONE_LIST_MS) continue
    if (state === 'cannot-tell' && age > UNKNOWN_LIST_MS) continue
    out.push({
      session: beat.session,
      name: typeof beat.name === 'string' && beat.name ? beat.name : names.get(beat.session) || null,
      state,
      spec,
      need,
      tool: beat.tool && typeof beat.tool === 'object' ? beat.tool : null,
      at: beat.at,
      ageMs: Number.isFinite(age) ? age : null,
      pid: Number.isInteger(beat.pid) ? beat.pid : null,
      machine: beat.machine || null,
      cwd: beat.cwd || null,
      remote: beat.remote || null,
    })
  }
  const order = { 'needs-you': 0, working: 1, idle: 2, 'cannot-tell': 3, gone: 4 }
  return out.sort((a, b) => order[a.state] - order[b.state] || String(b.at).localeCompare(String(a.at)))
}

/** The spec's group on the board, from its bucket and the agents holding it. Pure. */
function groupOf(bucket, holders) {
  if (bucket === 'complete') return 'done'
  if (bucket === 'cancelled') return 'cancelled'
  if (holders.some((a) => a.state === 'working' || a.state === 'idle' || a.state === 'needs-you')) return 'running'
  if (holders.some((a) => a.state === 'cannot-tell')) return 'unconfirmed'
  if (bucket === 'in-progress') return 'no-agent'
  return 'backlog'
}

/**
 * Every spec of the project, with its group. `folders` is the disk scan
 * (`listSpecFolders`), `branches` the spec-branch copies (`specBranchDocs`),
 * and a branch copy replaces the disk entry of the same name. Pure.
 *
 * A spec held by a live agent while its folder still reads backlog is
 * running: the agent's word is newer than the folder, which only moves at
 * the next commit.
 */
function specIndexOf({ folders = [], branches = [], roster = [] }) {
  const byName = new Map()
  for (const f of folders) byName.set(f.folder, { name: f.folder, bucket: f.bucket, product: f.product || null, source: 'disk' })
  for (const b of branches) byName.set(b.folder, { name: b.folder, bucket: b.bucket, product: null, source: 'branch', ref: b.ref })
  const out = []
  for (const s of byName.values()) {
    const holders = roster.filter((a) => a.spec === s.name && a.state !== 'gone')
    out.push({ ...s, group: groupOf(s.bucket, holders), agents: holders.map((a) => ({ session: a.session, name: a.name, state: a.state })) })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** Read the beats and bindings and build the roster. `needs` as `rosterOf`. */
function readRoster({ hubDir, project, needs = new Map(), now = new Date(), alive = pidAlive, startOf = null }) {
  const read = readBeats(hubDir)
  if (!read.ok) return { ok: false, why: read.why, agents: [] }
  const agents = rosterOf({
    beats: read.beats,
    bindings: readBindings(hubDir),
    project,
    machineId: machineIdOf(hubDir),
    needs,
    names: namesOf(hubDir),
    now,
    alive,
    startOf: startOf || startReader(),
  })
  return { ok: true, agents }
}

module.exports = { GONE_LIST_MS, UNKNOWN_LIST_MS, namesOf, machineIdOf, startReader, proven, rosterOf, groupOf, specIndexOf, readRoster }
