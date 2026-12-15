'use strict'

/**
 * Spec bindings (feat-agent-liveness phase 1): which spec a session is
 * working, in its own words. `/spec-start`, `/spec-next` and `/spec-resume`
 * run `skitterspec agent bind <spec>`, which writes
 *
 *   <hub state dir>/bindings/<session>.json   { session, project, spec, at }
 *
 * and every heartbeat after it carries that `spec`. The folder a session is
 * standing in is a guess; a binding is the session saying so.
 *
 * ONE SESSION PER SPEC. A bind is refused when another session holds the same
 * spec in the same project and its `claude` process is running. A holder is
 * judged by the pid its last beat recorded (`agent-beat.cjs`), and by that
 * pid's start time when this machine can read it.
 *
 * EVERY CANNOT-TELL BINDS (`.claude/rules/negative-checks.md` rule 4). A
 * holder whose beat has no pid (a hook from before this spec), or a beat that
 * cannot be read, is not proof of a live session, and refusing on it would
 * leave a spec nobody can bind to. The bind goes ahead and says who else
 * claims it. The harmless direction is the one that keeps work moving: a
 * second binding is visible on the hub, a refused one is a stuck agent.
 *
 * WHAT WOULD FOOL THIS: a pid reused by another process looks alive. The
 * start time catches it where it was recorded and can be read; where neither
 * holds, the bind is refused against a closed session, and `agent unbind
 * --session <id>` (or that tab's `/clear`) frees it.
 */

const fs = require('node:fs')
const path = require('node:path')

const SAFE_ID = (id) => typeof id === 'string' && id.length > 0 && !/[/\\]|^\.\.?$/.test(id)

const bindingsDir = (stateDir) => path.join(stateDir, 'bindings')
const bindingPath = (stateDir, session) => path.join(bindingsDir(stateDir), `${session}.json`)
const beatPath = (stateDir, session) => path.join(stateDir, 'agents', `${session}.json`)

function readJson(file, fsImpl = fs) {
  try {
    const parsed = JSON.parse(fsImpl.readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * Has the bound spec finished? True only when its folder is found in the
 * project's `specs/complete/` or `specs/cancelled/` (bug-binding-outlives-
 * spec): finishing a spec never unbinds the session that built it, so a
 * binding would otherwise outlive its spec for good.
 *
 * A POSITIVE SIGNAL, NEVER AN ABSENCE (`.claude/rules/negative-checks.md`):
 * a spec found nowhere (on its branch only, or in a product's own specs
 * folder, which this does not look in) and a project that cannot be read
 * both keep the binding, as before.
 */
function specFinished(b, fsImpl = fs) {
  for (const bucket of ['complete', 'cancelled']) {
    try {
      if (fsImpl.statSync(path.join(b.project, 'specs', bucket, b.spec)).isDirectory()) return true
    } catch {}
  }
  return false
}

/** Every binding on this machine, skipping files that cannot be read. */
function readBindings(stateDir, { fsImpl = fs } = {}) {
  let names
  try {
    names = fsImpl.readdirSync(bindingsDir(stateDir))
  } catch {
    return []
  }
  const out = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const b = readJson(path.join(bindingsDir(stateDir), name), fsImpl)
    if (b && SAFE_ID(b.session) && typeof b.spec === 'string' && b.spec && typeof b.project === 'string' && !specFinished(b, fsImpl)) out.push(b)
  }
  return out
}

/** This session's binding, or null. */
function readBinding(stateDir, session, { fsImpl = fs } = {}) {
  if (!SAFE_ID(session)) return null
  const b = readJson(bindingPath(stateDir, session), fsImpl)
  if (!b || typeof b.spec !== 'string' || !b.spec) return null
  return typeof b.project === 'string' && specFinished(b, fsImpl) ? null : b
}

/** Is a pid running? Signal 0 checks without sending; EPERM is alive. */
function pidAlive(pid, { kill = process.kill } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    kill(pid, 0)
    return true
  } catch (error) {
    return Boolean(error && error.code === 'EPERM')
  }
}

/**
 * Is the session behind a beat alive? `yes`, `no`, or `unknown`. Pure over
 * `alive` and `startOf`. A recorded start that differs from the pid's start
 * now is a reused pid: `no`. A start that cannot be read now is not evidence
 * either way, so the pid alone answers.
 */
function liveness(beat, { alive = pidAlive, startOf = () => null } = {}) {
  if (!beat || !Number.isInteger(beat.pid)) return 'unknown'
  if (beat.state === 'ended') return 'no'
  if (!alive(beat.pid)) return 'no'
  if (typeof beat.pidStart === 'string' && beat.pidStart) {
    const now = startOf(beat.pid)
    if (typeof now === 'string' && now && now !== beat.pidStart) return 'no'
  }
  return 'yes'
}

function writeAtomic(file, value, fsImpl = fs) {
  fsImpl.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fsImpl.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  fsImpl.renameSync(tmp, file)
}

/**
 * Bind `session` to `spec` in `project` (the primary checkout's path).
 *
 *   { ok: true, spec, already?, contested? }   bound (contested: holders that
 *                                              could not be proven gone)
 *   { ok: false, reason: 'held', holder }      a live session holds it
 *   { ok: false, reason: 'no-session' }        no session id: nothing written
 */
function bind(stateDir, { session, project, spec, now = new Date(), fsImpl = fs, alive = pidAlive, startOf = () => null } = {}) {
  if (!SAFE_ID(session)) return { ok: false, reason: 'no-session' }
  const mine = readBinding(stateDir, session, { fsImpl })
  const others = readBindings(stateDir, { fsImpl }).filter((b) => b.session !== session && b.project === project && b.spec === spec)
  const contested = []
  for (const other of others) {
    const beat = readJson(beatPath(stateDir, other.session), fsImpl)
    const state = liveness(beat, { alive, startOf })
    const holder = { session: other.session, name: beat && typeof beat.name === 'string' ? beat.name : null }
    if (state === 'yes') return { ok: false, reason: 'held', holder }
    if (state === 'unknown') contested.push(holder)
  }
  if (mine && mine.spec === spec && mine.project === project) return { ok: true, spec, already: true, contested }
  writeAtomic(bindingPath(stateDir, session), { session, project, spec, at: now.toISOString() }, fsImpl)
  return { ok: true, spec, contested }
}

/** Drop this session's binding. `{ ok: true, spec }` with what it held, or spec null. */
function unbind(stateDir, { session, fsImpl = fs } = {}) {
  if (!SAFE_ID(session)) return { ok: false, reason: 'no-session' }
  const mine = readBinding(stateDir, session, { fsImpl })
  try {
    fsImpl.unlinkSync(bindingPath(stateDir, session))
  } catch {
    // nothing bound
  }
  return { ok: true, spec: mine ? mine.spec : null }
}

module.exports = { SAFE_ID, bindingsDir, bindingPath, readBindings, readBinding, pidAlive, liveness, bind, unbind }
