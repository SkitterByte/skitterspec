#!/usr/bin/env node
'use strict'

// SPIKE — feat-session-title-clear phase 1. Not shipped and not wired into
// anything. It answers what `/clear` does to a session's id and title, by
// being registered by hand on two events:
//
//   SessionStart (matcher `clear`)  logs the payload and answers with
//                                   `spike clear · <folder>`, to see whether a
//                                   SessionStart hook can set the title at all
//   UserPromptSubmit                logs the payload and answers NOTHING, so the
//                                   real session-title hook keeps the title and
//                                   its behaviour after a clear is what is seen
//
//   node scripts/spikes/session-clear-hook.cjs            (as the hook: stdin → stdout)
//   node scripts/spikes/session-clear-hook.cjs summary    (print what was logged)
//   node scripts/spikes/session-clear-hook.cjs clean      (delete the log)
//
// The log holds prompts, so it lives in the OS temp dir (or SPIKE_CLEAR_LOG)
// and never in the repo.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const LOG = process.env.SPIKE_CLEAR_LOG || path.join(os.tmpdir(), 'skitterspec-clear-spike.jsonl')

function readLog(file = LOG) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

function folderOf(payload) {
  return path.basename(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd())
}

/** What the hook prints for a payload, or null for nothing. Pure. */
function outputFor(payload) {
  if (payload.hook_event_name !== 'SessionStart' || payload.source !== 'clear') return null
  return { hookSpecificOutput: { hookEventName: 'SessionStart', sessionTitle: `spike clear · ${folderOf(payload)}` } }
}

function entryFor(payload) {
  const out = outputFor(payload)
  return {
    at: new Date().toISOString(),
    event: payload.hook_event_name || null,
    source: payload.source === undefined ? null : payload.source,
    session: payload.session_id || null,
    cwd: payload.cwd || null,
    // Present-but-empty and absent are different answers, so keep both.
    hasSessionTitle: Object.prototype.hasOwnProperty.call(payload, 'session_title'),
    sessionTitle: payload.session_title === undefined ? null : payload.session_title,
    answered: out ? out.hookSpecificOutput.sessionTitle : null,
    keys: Object.keys(payload).sort(),
    prompt: typeof payload.prompt === 'string' ? payload.prompt.slice(0, 80) : null,
  }
}

function summary(entries) {
  if (!entries.length) return 'nothing logged yet'
  const ids = []
  const rows = entries.map((e) => {
    if (!ids.includes(e.session)) ids.push(e.session)
    return (
      `${e.at.slice(11, 19)}  ${String(e.event).padEnd(16)} ${String(e.source || '').padEnd(7)} ` +
      `session#${ids.indexOf(e.session) + 1} ${String(e.session).slice(0, 8)}  ` +
      `session_title=${e.hasSessionTitle ? JSON.stringify(e.sessionTitle) : '(absent)'}  ` +
      `answered=${e.answered ? JSON.stringify(e.answered) : '-'}  prompt=${JSON.stringify(e.prompt)}`
    )
  })
  const keys = [...new Set(entries.map((e) => `${e.event}: ${e.keys.join(', ')}`))]
  return [...rows, '', `distinct session ids: ${ids.length}`, ...keys].join('\n')
}

function main() {
  const arg = process.argv[2]
  if (arg === 'summary') return void console.log(summary(readLog()))
  if (arg === 'clean') return void fs.rmSync(LOG, { force: true })
  const payload = JSON.parse(fs.readFileSync(0, 'utf8'))
  if (!payload || typeof payload !== 'object') return
  if (payload.hook_event_name !== 'SessionStart' && payload.hook_event_name !== 'UserPromptSubmit') return
  fs.appendFileSync(LOG, `${JSON.stringify(entryFor(payload))}\n`)
  const out = outputFor(payload)
  if (out) process.stdout.write(JSON.stringify(out))
}

if (require.main === module) {
  // A spike must never break the session it is watching.
  try {
    main()
  } catch {
    process.exit(0)
  }
}

module.exports = { outputFor, entryFor, summary, readLog }
