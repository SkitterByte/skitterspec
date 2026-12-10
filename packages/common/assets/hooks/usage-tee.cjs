#!/usr/bin/env node
'use strict'

/**
 * Usage tee (feat-hub-context-usage phase 1): the project's statusLine
 * command in agent mode. Claude Code hands the statusline, and only the
 * statusline, the session's exact context fill and the account's 5-hour and
 * 7-day limits. This saves them for the hub, then runs the statusline the
 * user already had, with the same stdin, so what they see does not change.
 *
 *   <hub state dir>/usage/<session id>.json
 *   { session, project, cwd, model, context: { pct, size, tokens },
 *     limits: { fiveHour: { pct, resetsAt }, sevenDay: { pct, resetsAt } } | null,
 *     at }
 *
 * THE CHAIN IS THE USER'S OWN STATUSLINE, read at run time from their
 * user-level settings (`$CLAUDE_CONFIG_DIR/settings.json`, else
 * `~/.claude/settings.json`). It is per machine, so it is never written into
 * the project: one teammate's claude-hud path means nothing on another's
 * machine. A command naming this script is never chained to: that would run
 * forever. With no chain it prints nothing, which is what Claude Code shows
 * when there is no statusline.
 *
 * FAST AND SILENT. It runs on every statusline refresh. It requires nothing
 * of the engine (it is copied into the project), always exits 0, and a
 * snapshot it cannot write is skipped: the statusline still prints.
 *
 * WHAT WOULD FOOL THIS: a statusline set in `.claude/settings.local.json`
 * outranks the project's, so this never runs and the hub sees no snapshot.
 * That reads as "cannot tell" on the hub, never as 0%.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CONFIG = path.join('specs', '.core', 'env.config.json')
const SELF_RE = /[.]claude[/\\]hooks[/\\]usage-tee(?:[.][A-Za-z0-9]+)?(?![\w.-])/
// A statusline that takes longer than this is wedged, and a wedged chain must
// not hold this process open forever.
const CHAIN_TIMEOUT_MS = 10000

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

/** The user-level settings file, as Claude Code finds it. Pure. */
function userSettingsPath(env = process.env, home = os.homedir()) {
  const dir = env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(home, '.claude')
  return path.join(dir, 'settings.json')
}

/**
 * The statusline command to chain to, or null. Pure. A command naming this
 * script is no chain: it would call itself.
 */
function chainOf(settings) {
  const line = settings && settings.statusLine
  if (!line || typeof line !== 'object' || typeof line.command !== 'string') return null
  const command = line.command.trim()
  if (!command || SELF_RE.test(command)) return null
  return command
}

function agentMode(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  return Boolean(config && config.session && config.session.title === 'agent')
}

function projectNameOf(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  const name = config && config.project && typeof config.project.name === 'string' ? config.project.name.trim() : ''
  return name || path.basename(projectDir)
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const pctOf = (v) => {
  const n = num(v)
  return n === null ? null : Math.min(100, Math.max(0, Math.round(n)))
}

/**
 * The context fill: Claude Code's own percentage, else the last turn's input
 * tokens over the window. A 0 is not trusted on its own: a fresh session
 * reports 0 before its first answer, so a 0 with no tokens behind it is null,
 * never drawn as an empty ring. Pure.
 */
function contextOf(cw) {
  if (!cw || typeof cw !== 'object') return null
  const size = num(cw.context_window_size)
  const u = cw.current_usage && typeof cw.current_usage === 'object' ? cw.current_usage : null
  const tokens = u
    ? ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].reduce((n, k) => n + (num(u[k]) || 0), 0)
    : null
  let pct = pctOf(cw.used_percentage)
  if (!pct && size && tokens) pct = pctOf((tokens / size) * 100)
  if (!pct) pct = null
  if (pct === null && !size) return null
  return { pct, size: size || null, tokens: tokens || null }
}

/** One limit window: `{ pct, resetsAt }` with an ISO time, or null. Pure. */
function windowOf(w) {
  if (!w || typeof w !== 'object') return null
  const pct = pctOf(w.used_percentage)
  if (pct === null) return null
  const secs = num(w.resets_at)
  return { pct, resetsAt: secs && secs > 0 ? new Date(secs * 1000).toISOString() : null }
}

function limitsOf(rl) {
  if (!rl || typeof rl !== 'object') return null
  const fiveHour = windowOf(rl.five_hour)
  const sevenDay = windowOf(rl.seven_day)
  return fiveHour || sevenDay ? { fiveHour, sevenDay } : null
}

/** The snapshot for a statusline payload, or null when there is none to write. Pure. */
function snapshotFor(payload, { project = null, now = new Date() } = {}) {
  if (!payload || typeof payload !== 'object') return null
  const session = payload.session_id
  if (typeof session !== 'string' || !session || /[/\\]|^\.\.?$/.test(session)) return null
  const context = contextOf(payload.context_window)
  const limits = limitsOf(payload.rate_limits)
  if (!context && !limits) return null
  const model = payload.model && typeof payload.model === 'object' ? payload.model : null
  const ws = payload.workspace && typeof payload.workspace === 'object' ? payload.workspace : null
  const cwd = (ws && typeof ws.current_dir === 'string' && ws.current_dir) || (typeof payload.cwd === 'string' && payload.cwd) || null
  return {
    session,
    project,
    cwd,
    model: model && typeof model.id === 'string' ? model.id : null,
    context,
    limits,
    at: now.toISOString(),
  }
}

/** Write one snapshot, atomically. Throws on failure; the caller swallows. */
function writeSnapshot(stateDir, snap) {
  const dir = path.join(stateDir, 'usage')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${snap.session}.json`)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(snap, null, 2) + '\n')
  fs.renameSync(tmp, file)
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function record(raw, env = process.env) {
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    return
  }
  if (!payload || typeof payload !== 'object') return
  const ws = payload.workspace && typeof payload.workspace === 'object' ? payload.workspace : null
  const projectDir =
    env.CLAUDE_PROJECT_DIR || (ws && typeof ws.project_dir === 'string' && ws.project_dir) || (typeof payload.cwd === 'string' && payload.cwd) || process.cwd()
  if (!agentMode(projectDir)) return
  const snap = snapshotFor(payload, { project: projectNameOf(projectDir) })
  if (!snap) return
  writeSnapshot(stateDirFor(env), snap)
}

function chain(raw, env = process.env) {
  const command = chainOf(readJson(userSettingsPath(env)))
  if (!command) return
  spawnSync(command, {
    shell: true,
    input: raw,
    stdio: ['pipe', 'inherit', 'inherit'],
    env,
    timeout: CHAIN_TIMEOUT_MS,
  })
}

function main() {
  const raw = readStdin()
  try {
    record(raw)
  } catch {
    // A snapshot that cannot be written is a hub with nothing new to show.
  }
  try {
    chain(raw)
  } catch {
    // A chain that cannot run prints nothing, as no statusline would.
  }
  process.exit(0)
}

if (require.main === module) main()

module.exports = { SELF_RE, stateDirFor, userSettingsPath, chainOf, contextOf, windowOf, limitsOf, snapshotFor, writeSnapshot, record }
