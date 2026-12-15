'use strict'

/**
 * Agent names (feat-agent-names): with `session.title: "agent"`, a session is
 * called `<code> <number>` — `SKS 1` — for its whole life. The title never
 * names the spec, so a `/clear`, a tidy-up or a spec switch cannot leave it
 * stale. The hub shows which spec each number is on.
 *
 * THE RECORD is `<hub state dir>/agents.json`: one entry per session id,
 * holding its code, its number and when it was last seen. A number is the
 * lowest one free for that code, and a number is free when no LIVE session
 * holds it: one that ended, or was not seen for a day, holds nothing.
 *
 * WHAT SURVIVES A `/clear` IS THE TITLE, NOT THE ID. Measured
 * (feat-session-title-clear phase 1): `/clear` starts a new `session_id` and
 * carries the title over, and the first prompt after it hands that title to
 * the hook. `/compact` keeps the id (every compact boundary in this machine's
 * transcripts sits under one id). So a session with no entry whose current
 * title is `<code> <n>`, for a number the record holds, takes that number
 * over: the entry moves to the new id. A resumed session that comes back
 * under a new id is healed the same way.
 *
 * WHAT WOULD FOOL THIS: a session renamed by hand to exactly `SKS 2` while
 * another holds `SKS 2` takes the number from it. That needs a hand rename to
 * a name the hook owns, and the cost is one tab renumbered on its next prompt.
 *
 * EVERY CANNOT-TELL IS `null` (`.claude/rules/negative-checks.md` rule 4): an
 * unreadable record, a record another session holds locked, no id, no code.
 * `null` leaves the title as it is, and the record is never written over.
 */

const fs = require('node:fs')
const path = require('node:path')

const AGENTS_FILE = 'agents.json'
// A session not seen for a day gives its number back (decision 3). The
// heartbeat (phase 2) and every prompt keep a live one fresh.
const RELEASE_MS = 24 * 60 * 60 * 1000
// How long a lock is waited for, and when one is taken to be a crashed
// writer's. A prompt must never be held up for long, so a lock still held
// after the wait allocates nothing this prompt.
const LOCK_WAIT_MS = 500
const LOCK_STALE_MS = 5000
const LOCK_STEP_MS = 10

const agentsPath = (stateDir) => path.join(stateDir, AGENTS_FILE)

/**
 * `{ ok: true, sessions }`, or `{ ok: false, why }` for a file that is there
 * but unreadable. Three states, never two: a missing file is an empty record.
 */
function readAgents(stateDir, { fsImpl = fs } = {}) {
  let text
  try {
    text = fsImpl.readFileSync(agentsPath(stateDir), 'utf-8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, sessions: {} }
    return { ok: false, why: error.message }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { ok: false, why: `not JSON (${error.message})` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, why: 'not an object' }
  const sessions = parsed.sessions
  if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return { ok: false, why: 'it has no sessions object' }
  return { ok: true, sessions }
}

function writeAgents(stateDir, sessions, { fsImpl = fs } = {}) {
  fsImpl.mkdirSync(stateDir, { recursive: true })
  const file = agentsPath(stateDir)
  const tmp = `${file}.${process.pid}.tmp`
  fsImpl.writeFileSync(tmp, JSON.stringify({ version: 1, sessions }, null, 2) + '\n')
  fsImpl.renameSync(tmp, file)
}

/** A well-formed entry: a code and a positive whole number. Pure. */
function isEntry(e) {
  return Boolean(e) && typeof e === 'object' && typeof e.code === 'string' && Number.isInteger(e.number) && e.number > 0
}

/**
 * Does this entry still hold its number? Pure over `alive`. Ended, or not seen
 * for a day, it does not. An entry with no readable time holds it: an absence
 * of a date is not evidence the session is gone.
 *
 * A PROCESS PROVEN RUNNING HOLDS IT however long it has been idle
 * (bug-agent-name-shared): a session waiting days in `agent wait` prompts
 * nothing and beats nothing, but its tab still shows its name. The day rule
 * is for when that cannot be told. `alive(beat)` answers `yes`, `no` or
 * `unknown`, as the binding module's `liveness` does.
 */
function isLive(entry, now, beat = null, alive = null) {
  if (!isEntry(entry) || entry.ended) return false
  // The heartbeat (phase 2) is the fresher word: `ended` gives the number
  // back at once, and its time keeps a session that prompts rarely but
  // stops and waits often alive.
  if (beat && beat.state === 'ended') return false
  if (beat && alive && alive(beat) === 'yes') return true
  const times = [Date.parse(entry.at), beat ? Date.parse(beat.at) : NaN].filter(Number.isFinite)
  return !times.length || now.getTime() - Math.max(...times) < RELEASE_MS
}

/**
 * The heartbeat files, by session id: `<stateDir>/agents/<id>.json`, written
 * by the `agent-beat` hook. A file that cannot be read is no beat, so the
 * entry is judged on its own time, which is the way it was before beats.
 */
function readBeats(stateDir, ids, { fsImpl = fs } = {}) {
  const out = {}
  for (const id of ids) {
    if (/[/\\]|^\.\.?$/.test(id)) continue
    try {
      const beat = JSON.parse(fsImpl.readFileSync(path.join(stateDir, 'agents', `${id}.json`), 'utf-8'))
      if (beat && typeof beat === 'object' && !Array.isArray(beat)) out[id] = beat
    } catch {
      // no beat
    }
  }
  return out
}

/** `SKS 1`. Pure. */
function agentTitle(code, number) {
  return `${code} ${number}`
}

/**
 * The lowest number no live session other than `sessionId` holds for `code`.
 * Pure.
 */
function lowestFree(sessions, code, sessionId, now, beats = {}, alive = null) {
  const held = new Set()
  for (const [id, e] of Object.entries(sessions || {})) {
    if (id !== sessionId && isLive(e, now, beats[id], alive) && e.code === code) held.add(e.number)
  }
  let n = 1
  while (held.has(n)) n++
  return n
}

/**
 * The number a title names for `code`, or null. Pure. Only the exact shape
 * this module gives counts: `SKS 2`, not `SKS 2 notes`.
 */
function numberIn(title, code) {
  if (typeof title !== 'string') return null
  const m = title.trim().match(/^(.+) (\d+)$/)
  if (!m || m[1] !== code) return null
  const n = Number(m[2])
  return Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Decide this session's name. Pure.
 *
 * Returns `{ sessions, entry }`: the record to write back and this session's
 * entry. Three ways in, in this order:
 *
 *   1. the session has a live entry: it keeps it, seen now
 *   2. its current title names a number this code's record holds (a `/clear`
 *      or a resume under a new id): the entry moves to this id
 *   3. otherwise: the lowest number free
 *
 * Entries that hold nothing any more are dropped from the record.
 */
function allocate(sessions, { code, sessionId, current = null, now = new Date(), beats = {}, alive = null }) {
  const at = now.toISOString()
  const out = {}
  // This session's own entry stays whatever its beat says: it is asking, so
  // it is alive (a resumed session whose last beat was `ended`).
  for (const [id, e] of Object.entries(sessions || {})) if (isLive(e, now, id === sessionId ? null : beats[id], alive)) out[id] = e
  const own = out[sessionId]
  if (own) {
    const entry = { ...own, at }
    return { sessions: { ...out, [sessionId]: entry }, entry }
  }
  const carried = numberIn(current, code)
  if (carried !== null) {
    const from = Object.keys(out).find((id) => out[id].code === code && out[id].number === carried)
    // A title is not a claim on a number another running tab holds
    // (bug-agent-name-shared): taking it leaves both tabs showing it. A
    // `/clear` is the same process under a new id, so it still carries.
    const holder = from ? beats[from] : null
    const mine = beats[sessionId]
    const sameProcess = Boolean(holder && mine && Number.isInteger(holder.pid) && holder.pid === mine.pid)
    const running = Boolean(holder && alive && alive(holder) === 'yes')
    if (from && (sameProcess || !running)) {
      const entry = { ...out[from], at }
      delete out[from]
      return { sessions: { ...out, [sessionId]: entry }, entry }
    }
  }
  const entry = { code, number: lowestFree(out, code, sessionId, now, beats, alive), at }
  return { sessions: { ...out, [sessionId]: entry }, entry }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Run `fn` holding `<file>.lock`, or answer null when it cannot be had in
 * time. Two sessions starting together would otherwise both read the record
 * free and both take `1`.
 *
 * WHAT WOULD FOOL THIS: a writer that crashed holding the lock leaves it
 * behind. One older than five seconds is taken to be that and removed; a
 * live writer is done in milliseconds.
 */
function withLock(stateDir, fn, { fsImpl = fs, waitMs = LOCK_WAIT_MS } = {}) {
  fsImpl.mkdirSync(stateDir, { recursive: true })
  const lock = `${agentsPath(stateDir)}.lock`
  const deadline = Date.now() + waitMs
  let fd = null
  for (;;) {
    try {
      fd = fsImpl.openSync(lock, 'wx')
      break
    } catch (error) {
      if (!error || error.code !== 'EEXIST') return null
      try {
        const age = Date.now() - fsImpl.statSync(lock).mtimeMs
        if (age > LOCK_STALE_MS) {
          fsImpl.rmSync(lock, { force: true })
          continue
        }
      } catch {
        continue
      }
      if (Date.now() >= deadline) return null
      sleep(LOCK_STEP_MS)
    }
  }
  try {
    return fn()
  } finally {
    try {
      fsImpl.closeSync(fd)
    } catch {}
    try {
      fsImpl.rmSync(lock, { force: true })
    } catch {}
  }
}

/**
 * This session's agent name, `SKS 1`, allocating one on its first ask; or
 * null on any cannot-tell. Writes the record.
 *
 * ctx: { stateDir, code, sessionId, current, now }
 */
function agentName({ stateDir, code, sessionId, current = null, now = new Date(), fsImpl = fs, waitMs, alive = (beat) => require('./binding.js').liveness(beat) } = {}) {
  if (typeof stateDir !== 'string' || !stateDir) return null
  if (typeof code !== 'string' || !code.trim()) return null
  if (typeof sessionId !== 'string' || !sessionId.trim()) return null
  try {
    return withLock(
      stateDir,
      () => {
        const read = readAgents(stateDir, { fsImpl })
        if (!read.ok) return null
        // This session's own beat too: its process tells a /clear from a tab
        // in another process.
        const beats = readBeats(stateDir, [...new Set([...Object.keys(read.sessions), sessionId])], { fsImpl })
        const decided = allocate(read.sessions, { code: code.trim(), sessionId, current, now, beats, alive })
        writeAgents(stateDir, decided.sessions, { fsImpl })
        return agentTitle(decided.entry.code, decided.entry.number)
      },
      { fsImpl, waitMs },
    )
  } catch {
    return null
  }
}

module.exports = {
  AGENTS_FILE,
  RELEASE_MS,
  agentsPath,
  readAgents,
  writeAgents,
  isLive,
  readBeats,
  agentTitle,
  lowestFree,
  numberIn,
  allocate,
  withLock,
  agentName,
}
