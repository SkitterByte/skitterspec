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
  const out = outputFor(claim(stateDirFor(), payload.session_id))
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

module.exports = { INBOX_DIR, MESSAGE_SUFFIX, DELIVERED_SUFFIX, SAFE_ID, stateDirFor, agentMode, safeSession, claim, contextFor, outputFor }
