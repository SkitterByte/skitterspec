#!/usr/bin/env node
'use strict'

/**
 * Agent heartbeat (feat-agent-names phase 2): each session leaves one small
 * file saying what it is doing, so the hub can show which tab is working and
 * which has stopped and wants the reader.
 *
 *   <hub state dir>/agents/<session id>.json
 *   { session, name, code, number, project, cwd, state, remote, event, at }
 *
 * The states, by the event that fired:
 *
 *   SessionStart, UserPromptSubmit   working
 *   Stop, Notification               waiting
 *   SessionEnd                       ended
 *
 * A HEARTBEAT IS A CLAIM WITH AN AGE, NEVER A FACT (decision 7). A session
 * that crashes writes no `ended`, so the hub reads `at` and never calls a day
 * old file working. The same day returns the session's number to the pool
 * (`env/agents.js`), as `ended` does at once.
 *
 * ONLY IN AGENT MODE. It is registered only where `session.title` is
 * `"agent"`, and it reads that again here, so a project that turns the mode
 * off afterwards writes nothing even with the hook still registered.
 *
 * FAST AND SILENT. No engine spawn: this runs on every prompt and every stop
 * of every session, so it reads two small files and writes one. Every failure
 * is swallowed and it always exits 0, printing nothing.
 *
 * THIS FILE IS COPIED INTO THE PROJECT, so it can require nothing of the
 * engine's. The two things it shares with the engine are kept equal by tests:
 * the hub's state dir (`hubStateDir`, `hub/server.js`) and the Remote Control
 * signal (`BRIDGE_ENV`, `env/review.js`).
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// The variable `detectReader` reads to tell a bridged session. An
// undocumented harness internal: set means on, unset proves nothing.
const BRIDGE_ENV = 'CLAUDE_CODE_BRIDGE_SESSION_ID'
const CONFIG = path.join('specs', '.core', 'env.config.json')

const STATES = {
  SessionStart: 'working',
  UserPromptSubmit: 'working',
  Stop: 'waiting',
  Notification: 'waiting',
  SessionEnd: 'ended',
}

function done() {
  process.exit(0)
}

function readPayload() {
  try {
    const parsed = JSON.parse(fs.readFileSync(0, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function readJson(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** Where the hub keeps its state, as `hubStateDir` answers it. Pure. */
function stateDirFor(env = process.env, home = os.homedir()) {
  if (env.SKITTERSPEC_HUB_DIR) return path.resolve(env.SKITTERSPEC_HUB_DIR)
  return path.join(home, '.skitterspec', 'hub')
}

/** The state an event means, or null for an event this does not beat on. Pure. */
function stateOf(event) {
  return Object.prototype.hasOwnProperty.call(STATES, event) ? STATES[event] : null
}

/**
 * `on` when the bridge variable is set, else `unknown` — never `off`
 * (decision 9): its absence is not evidence. Pure.
 */
function remoteOf(env = process.env) {
  return env[BRIDGE_ENV] ? 'on' : 'unknown'
}

/** Is agent mode on in this project's config? A config it cannot read is no. Pure but for the read. */
function agentMode(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  return Boolean(config && config.session && config.session.title === 'agent')
}

/** The project's name: `project.name`, else its folder. */
function projectNameOf(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  const name = config && config.project && typeof config.project.name === 'string' ? config.project.name.trim() : ''
  return name || path.basename(projectDir)
}

/**
 * The beat for a payload, or null when there is nothing to write. Pure.
 *
 * `agents` is the name record (`agents.json`'s `sessions`), read but never
 * written here: the number is the title hook's to allocate. A session that
 * has none yet (the first prompt's two hooks run side by side) beats with a
 * null name, and the next beat carries it.
 */
function beatFor(payload, { project, agents = null, env = process.env, now = new Date() } = {}) {
  const state = stateOf(payload.hook_event_name)
  if (!state) return null
  const session = payload.session_id
  if (typeof session !== 'string' || !session || /[/\\]|^\.\.?$/.test(session)) return null
  const entry = agents && agents[session]
  const known = entry && typeof entry.code === 'string' && Number.isInteger(entry.number)
  return {
    session,
    name: known ? `${entry.code} ${entry.number}` : null,
    code: known ? entry.code : null,
    number: known ? entry.number : null,
    project,
    cwd: typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : null,
    state,
    remote: remoteOf(env),
    event: payload.hook_event_name,
    at: now.toISOString(),
  }
}

/** Write one beat, atomically. Throws on failure; the caller swallows. */
function writeBeat(stateDir, beat) {
  const dir = path.join(stateDir, 'agents')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${beat.session}.json`)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(beat, null, 2) + '\n')
  fs.renameSync(tmp, file)
}

function main() {
  const payload = readPayload()
  if (!payload) done()
  const projectDir = process.env.CLAUDE_PROJECT_DIR || (typeof payload.cwd === 'string' && payload.cwd) || process.cwd()
  if (!agentMode(projectDir)) done()
  const stateDir = stateDirFor()
  const record = readJson(path.join(stateDir, 'agents.json'))
  const agents = record && record.sessions && typeof record.sessions === 'object' ? record.sessions : null
  const beat = beatFor(payload, { project: projectNameOf(projectDir), agents })
  if (!beat) done()
  try {
    writeBeat(stateDir, beat)
  } catch {
    // A state dir that cannot be written is a hub with nothing to show.
  }
  done()
}

if (require.main === module) {
  try {
    main()
  } catch {
    done()
  }
}

module.exports = { BRIDGE_ENV, STATES, stateDirFor, stateOf, remoteOf, agentMode, projectNameOf, beatFor, writeBeat }
