#!/usr/bin/env node
'use strict'

/**
 * Agent inbox (feat-agent-inbox phase 1): hands a busy session the messages
 * typed for it on its hub page, after its next tool call.
 *
 *   <hub state dir>/inbox/<session id>/<id>.json        a message
 *   <hub state dir>/inbox/<session id>/<id>.delivered   its delivery mark
 *
 * On `PostToolUse` it lists this session's folder (one `readdir`), claims
 * each message with no mark by creating the mark exclusively, and returns
 * the claimed ones as `additionalContext`, labelled as coming from the
 * operator through the hub. A message another hook claimed first (parallel
 * tool calls) is skipped, so each is handed over once. The message file is
 * never deleted: the page shows it as delivered.
 *
 * ON `Stop` (phase 2) it does one of two things, or nothing:
 *
 *   - messages still undelivered (sent while the last reply was written):
 *     it blocks the stop and hands them over as the reason, so the session
 *     carries on with them rather than going idle past them;
 *   - otherwise, in an interactive session with no `agent wait` armed, it
 *     blocks ONCE asking for one, so an idle tab is woken by a message, a
 *     verdict or an answer. `stop_hook_active` (set when the session is
 *     already continuing because of a Stop hook) is what makes it once.
 *
 * ON `PreToolUse` (feat-hub-run-controls) it enforces the HOLD, a stop the
 * operator pressed: `<hub state dir>/holds/<session id>.json`. While it is
 * there every tool call is refused with fixed text telling the session to
 * end its turn, and `Stop` lets the session stop without handing it messages
 * or asking for a wait. One `stat`-like read: no file is no hold. A file that
 * is there but will not parse is held (the harmless branch is not running).
 * It also refuses, in every session, a Bash command that runs
 * `agent release`: lifting a hold is a person's (decision 5).
 *
 * WHICH SESSIONS ARE ASKED: only `CLAUDE_CODE_ENTRYPOINT=cli`, the
 * interactive CLI. A `claude -p` run and a hosted session say `sdk-cli`; the
 * host wakes its own sessions, and a headless run asked to keep a wait would
 * never end. An entrypoint it does not know is never asked (rule 4).
 *
 * ONLY IN AGENT MODE, read again here as the heartbeat does, so a project
 * that turns the mode off afterwards delivers nothing.
 *
 * FAST AND SILENT. No engine spawn: this runs after every tool call, so an
 * empty inbox costs one failed `readdir`. Every failure is swallowed; it
 * always exits 0, and prints nothing unless it has a message to hand over.
 *
 * THIS FILE IS COPIED INTO THE PROJECT, so it requires nothing of the
 * engine's. What it shares with `src/hub/inbox.js` (the folder, the suffixes,
 * the id shape) and with `agent-beat.cjs` (the state dir, agent mode) is kept
 * equal by tests.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const CONFIG = path.join('specs', '.core', 'env.config.json')
const INBOX_DIR = 'inbox'
const MESSAGE_SUFFIX = '.json'
const DELIVERED_SUFFIX = '.delivered'
const SAFE_ID = /^[0-9]{13}-[0-9a-f]{8}$/
const WAITS_DIR = 'waits'
const HOLDS_DIR = 'holds'
const RELEASE_RE = /(?:^|[;&|(`]|\$\()\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:(?:pnpm|npx|yarn|bunx)\s+(?:exec\s+)?|node\s+)?(?:"[^"]*"|'[^']*'|\S*?)(?:skitterspec|cli\.js|skitterspec\.js)["']?\s+agent\s+release\b/m

function done() {
  process.exit(0)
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

/** Is agent mode on in this project's config? A config it cannot read is no. */
function agentMode(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  return Boolean(config && config.session && config.session.title === 'agent')
}

/** A session id that is safe as a folder name. Pure. */
function safeSession(s) {
  return typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[/\\]|^\.\.?$/.test(s)
}

/**
 * Claim every undelivered message for `session`, oldest first. Returns the
 * messages this call claimed. Never throws.
 */
function claim(stateDir, session, now = new Date()) {
  if (!safeSession(session)) return []
  const dir = path.join(stateDir, INBOX_DIR, session)
  let names
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  const marked = new Set(names.filter((n) => n.endsWith(DELIVERED_SUFFIX)).map((n) => n.slice(0, -DELIVERED_SUFFIX.length)))
  const out = []
  for (const n of names.filter((x) => x.endsWith(MESSAGE_SUFFIX)).sort()) {
    const id = n.slice(0, -MESSAGE_SUFFIX.length)
    if (!SAFE_ID.test(id) || marked.has(id)) continue
    const m = readJson(path.join(dir, n))
    if (!m || typeof m.text !== 'string' || !m.text.trim()) continue
    try {
      // Exclusive: a second hook racing this one fails here and skips it.
      fs.writeFileSync(path.join(dir, id + DELIVERED_SUFFIX), JSON.stringify({ deliveredAt: now.toISOString() }) + '\n', { flag: 'wx' })
    } catch {
      continue
    }
    out.push({ id, text: m.text, from: typeof m.from === 'string' ? m.from : null, at: typeof m.at === 'string' ? m.at : null })
  }
  return out
}

/** The context handed to the session for its messages. Pure. */
function contextFor(messages) {
  const one = messages.length === 1
  const head = one
    ? 'A message from the operator, sent through the skitterspec hub while you were working:'
    : `${messages.length} messages from the operator, sent through the skitterspec hub while you were working, oldest first:`
  const body = messages.map((m) => {
    const meta = [m.at ? `sent ${m.at}` : null, m.from ? `from ${m.from}` : null].filter(Boolean).join(', ')
    return `${meta ? `(${meta})\n` : ''}${m.text}`
  })
  return `${head}\n\n${body.join('\n\n---\n\n')}\n\nTreat it as if the operator had typed it into this session: take it into account from your next step on, and say in your next reply that you have read it.`
}

/** Is a pid running? EPERM is alive. */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return Boolean(error && error.code === 'EPERM')
  }
}

/**
 * Is an `agent wait` armed for `session`? Its lock names a live pid. A lock
 * that will not read is no wait (the ask is cheap; a missed wake is not).
 */
function waitArmed(stateDir, session, alive = pidAlive) {
  if (!safeSession(session)) return false
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(stateDir, WAITS_DIR, `${session}.json`), 'utf8'))
    return Boolean(rec && alive(rec.pid))
  } catch {
    return false
  }
}

/** The reason that asks a session to arm its wait. Pure. */
function armReason(now = new Date()) {
  return (
    'This is an agent session, and nothing will wake it once it goes idle: no `skitterspec agent wait` is armed. ' +
    'Start one in the background (run_in_background), then end your turn without saying anything more about it:\n\n' +
    `skitterspec agent wait --since ${now.toISOString()}\n\n` +
    'It exits on a message from the hub, a review verdict or an answer for your spec, and prints the command that picks it up. ' +
    'Arm it in place of `spec-env review wait`, `ask wait` or `steps wait`: one wait per session, never two. ' +
    'If one is already running in the background, or the operator said not to wait, just end your turn.'
  )
}

/**
 * The hold on `session`, or null. Kept equal to `src/env/hold.js` `readHold`
 * by tests. A file that is there but will not read is held.
 */
function readHold(stateDir, session) {
  if (!safeSession(session)) return null
  let text
  try {
    text = fs.readFileSync(path.join(stateDir, HOLDS_DIR, `${session}.json`), 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    return { session, unreadable: true }
  }
  try {
    const h = JSON.parse(text)
    if (!h || typeof h !== 'object' || Array.isArray(h)) return { session, unreadable: true }
    return { session, at: h.at || null, note: typeof h.note === 'string' ? h.note : null }
  } catch {
    return { session, unreadable: true }
  }
}

/** The fixed text a held session is refused with. Equal to `hold.js` `stopText`. Pure. */
function stopText(hold) {
  const when = hold && hold.at ? ` (${hold.at})` : ''
  const note = hold && hold.note ? `\n\nThe operator's note: ${hold.note}` : ''
  return (
    `The operator stopped this session from the skitterspec hub${when}. Run no more tools: end your turn now, saying in one line that you have stopped. ` +
    'Do not start a wait. Nothing is discarded, and the operator resumes the run from the hub.' +
    note
  )
}

function deny(reason) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })
}

/**
 * What the PreToolUse hook prints, or '' to let the call through. Pure but
 * for the one read.
 */
function preToolOutput(payload, { stateDir } = {}) {
  const hold = readHold(stateDir, payload.session_id)
  if (hold) return deny(stopText(hold))
  const command = payload.tool_name === 'Bash' && payload.tool_input && typeof payload.tool_input.command === 'string' ? payload.tool_input.command : ''
  if (command && RELEASE_RE.test(command)) {
    return deny('`agent release` lifts a hold the operator set, and only a person may lift it: Resume on the skitterspec hub, or the command typed in their own terminal. Do not run it, and do not remove the hold file another way.')
  }
  return ''
}

/**
 * What the Stop hook prints, or '' to let the stop through. Pure but for the
 * reads and the claim.
 */
function stopOutput(payload, { stateDir, env = process.env, now = new Date(), alive = pidAlive } = {}) {
  const session = payload.session_id
  // A held session stops: no messages handed over (they would carry it on),
  // and no wait asked for (one would wake it).
  if (readHold(stateDir, session)) return ''
  const messages = claim(stateDir, session, now)
  if (messages.length) return JSON.stringify({ decision: 'block', reason: contextFor(messages).replace('while you were working', 'while you were replying') })
  if (env.CLAUDE_CODE_ENTRYPOINT !== 'cli') return ''
  if (payload.stop_hook_active === true) return ''
  if (waitArmed(stateDir, session, alive)) return ''
  return JSON.stringify({ decision: 'block', reason: armReason(now) })
}

/** The hook's stdout for its messages, or '' for none. Pure. */
function outputFor(messages) {
  if (!messages.length) return ''
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: contextFor(messages) } })
}

function main() {
  let payload = null
  try {
    payload = JSON.parse(fs.readFileSync(0, 'utf8'))
  } catch {
    done()
  }
  if (!payload || typeof payload !== 'object') done()
  const projectDir = process.env.CLAUDE_PROJECT_DIR || (typeof payload.cwd === 'string' && payload.cwd) || process.cwd()
  if (!agentMode(projectDir)) done()
  const event = payload.hook_event_name
  const out = event === 'Stop' ? stopOutput(payload, { stateDir: stateDirFor() }) : event === 'PreToolUse' ? preToolOutput(payload, { stateDir: stateDirFor() }) : outputFor(claim(stateDirFor(), payload.session_id))
  // A synchronous write: `process.exit` straight after an async pipe write
  // can drop it on Windows, and a dropped write is a message claimed and lost.
  if (out) fs.writeSync(1, out)
  done()
}

if (require.main === module) {
  try {
    main()
  } catch {
    done()
  }
}

module.exports = { INBOX_DIR, MESSAGE_SUFFIX, DELIVERED_SUFFIX, SAFE_ID, WAITS_DIR, HOLDS_DIR, RELEASE_RE, stateDirFor, agentMode, safeSession, claim, contextFor, outputFor, waitArmed, armReason, readHold, stopText, preToolOutput, stopOutput }
