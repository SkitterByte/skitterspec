'use strict'

/**
 * The hold (feat-hub-run-controls phase 1): a session the operator stopped.
 *
 *   <hub state dir>/holds/<session id>.json   { session, spec, project, by, at, note }
 *
 * While the file is there, the `agent-inbox` hook refuses every tool call
 * the session makes and lets it stop without asking for a wait, and the host
 * launches nothing for it. Lifting it is a person's: the hub's Resume from a
 * paired device, or `skitterspec agent release` typed in a terminal. A Claude
 * session running the release is refused (decision 5), by the hook and by the
 * command itself.
 *
 * THE UNREADABLE CASE READS AS HELD. A hold is a stop, and the harmless
 * branch is the one where nothing runs (`.claude/rules/negative-checks.md`
 * rule 4): a file that is there but will not parse still stops the session.
 * Only a missing file is "not held".
 *
 * WRITTEN BY RENAME, so a hook reading mid-write sees the old file or the
 * new one, never half of one. The hook (`assets/hooks/agent-inbox.cjs`) is
 * copied into the project and keeps its own copy of the folder name and the
 * stop text; tests keep the two equal.
 */

const fs = require('node:fs')
const path = require('node:path')

const HOLDS_DIR = 'holds'
const NOTE_MAX = 500

/** A session id that is safe as a file name. Pure. */
function safeSession(s) {
  return typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[/\\]|^\.\.?$/.test(s)
}

const holdsDir = (stateDir) => path.join(stateDir, HOLDS_DIR)
const holdPath = (stateDir, session) => path.join(holdsDir(stateDir), `${session}.json`)

/**
 * Hold `session`. `{ ok: true, hold }`, or `{ ok: false, why }` for a session
 * id that cannot be a file name. Overwrites an earlier hold: the latest stop
 * is the one that says who and why.
 */
function setHold(stateDir, { session, spec = null, project = null, by = 'terminal', note = null, now = new Date(), fsImpl = fs } = {}) {
  if (!safeSession(session)) return { ok: false, why: 'no usable session id' }
  const text = typeof note === 'string' && note.trim() ? note.trim().slice(0, NOTE_MAX) : null
  const hold = { session, spec: spec || null, project: project || null, by: String(by || 'terminal'), at: now.toISOString(), note: text }
  const file = holdPath(stateDir, session)
  fsImpl.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fsImpl.writeFileSync(tmp, JSON.stringify(hold, null, 2) + '\n')
  fsImpl.renameSync(tmp, file)
  return { ok: true, hold }
}

/**
 * The hold on `session`, or null when there is none. A file that is there
 * but will not read is `{ session, unreadable: true }`: held (rule 4).
 */
function readHold(stateDir, session, { fsImpl = fs } = {}) {
  if (!safeSession(session)) return null
  let text
  try {
    text = fsImpl.readFileSync(holdPath(stateDir, session), 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    return { session, unreadable: true }
  }
  try {
    const h = JSON.parse(text)
    if (!h || typeof h !== 'object' || Array.isArray(h)) return { session, unreadable: true }
    return { session, spec: h.spec || null, project: h.project || null, by: h.by || null, at: h.at || null, note: typeof h.note === 'string' ? h.note : null }
  } catch {
    return { session, unreadable: true }
  }
}

/** Is `session` held? Pure but for the read. */
function isHeld(stateDir, session, opts) {
  return readHold(stateDir, session, opts) !== null
}

/** Lift the hold on `session`. `{ ok, cleared }`; a missing hold clears nothing. */
function clearHold(stateDir, session, { fsImpl = fs } = {}) {
  if (!safeSession(session)) return { ok: false, cleared: false, why: 'no usable session id' }
  try {
    fsImpl.rmSync(holdPath(stateDir, session))
    return { ok: true, cleared: true }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, cleared: false }
    return { ok: false, cleared: false, why: error.message }
  }
}

/**
 * Every hold, readable or not. A folder that is not there is no holds.
 */
function readHolds(stateDir, { fsImpl = fs } = {}) {
  let names
  try {
    names = fsImpl.readdirSync(holdsDir(stateDir))
  } catch {
    return []
  }
  return names
    .filter((n) => n.endsWith('.json'))
    .map((n) => readHold(stateDir, n.slice(0, -'.json'.length), { fsImpl }))
    .filter(Boolean)
}

/**
 * The holds on `spec` in `project`: those naming it, and those on any of
 * `sessions` (the sessions known to work it). An unreadable hold on one of
 * `sessions` counts; one on another session names no spec and does not.
 */
function holdsForSpec(stateDir, { project, spec, sessions = [], fsImpl = fs } = {}) {
  const mine = new Set((sessions || []).filter(Boolean))
  const same = (a, b) => Boolean(a && b) && path.resolve(a) === path.resolve(b)
  return readHolds(stateDir, { fsImpl }).filter((h) => mine.has(h.session) || (h.spec === spec && (!h.project || !project || same(h.project, project))))
}

/** The fixed text a held session is refused with. Pure. */
function stopText(hold) {
  const when = hold && hold.at ? ` (${hold.at})` : ''
  const note = hold && hold.note ? `\n\nThe operator's note: ${hold.note}` : ''
  return (
    `The operator stopped this session from the skitterspec hub${when}. Run no more tools: end your turn now, saying in one line that you have stopped. ` +
    'Do not start a wait. Nothing is discarded, and the operator resumes the run from the hub.' +
    note
  )
}

// A Bash command that lifts a hold (decision 5): the engine's `agent release`
// verb, reached through `skitterspec` (bare, `pnpm exec`, `npx`) or
// `node …/cli.js`. Only the verb being RUN matches: it must start a command
// (the line's start, or after `;`, `&&`, `|`, `(`, a backtick or `$(`,
// past any `VAR=x` and a path), so a grep for the words, an `echo` of them
// or a commit message naming them is not refused. WHAT WOULD FOOL THIS: the
// verb run as `bash -c '…'` or `xargs`, the hold file removed by hand
// (`rm`), or the engine reached by another path; the CLI refuses inside a
// Claude session as well, and the hook does not read intent into every
// command.
const RELEASE_RE = /(?:^|[;&|(`]|\$\()\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:(?:pnpm|npx|yarn|bunx)\s+(?:exec\s+)?|node\s+)?(?:"[^"]*"|'[^']*'|\S*?)(?:skitterspec|cli\.js|skitterspec\.js)["']?\s+agent\s+release\b/m

/** Is this the environment of a Claude Code session? Pure. */
function inClaudeSession(env = process.env) {
  return env.CLAUDECODE === '1' || Boolean(env.CLAUDE_CODE_SESSION_ID) || Boolean(env.CLAUDE_CODE_ENTRYPOINT)
}

module.exports = { HOLDS_DIR, NOTE_MAX, RELEASE_RE, safeSession, holdsDir, holdPath, setHold, readHold, isHeld, clearHold, readHolds, holdsForSpec, stopText, inClaudeSession }
