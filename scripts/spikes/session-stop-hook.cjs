#!/usr/bin/env node
'use strict'

// SPIKE — feat-session-title-idle phase 1. Not shipped and not wired into
// anything. It answers whether a `Stop` hook can set a session's title, by
// being registered by hand on two events:
//
//   Stop              logs the payload and answers `spike stop <n>`, counted
//                     per session, so an applied title is visible on the phone
//                     the moment a turn ends
//   UserPromptSubmit  logs the payload and answers NOTHING: the next prompt's
//                     `session_title` is the proof the Stop title was applied
//
//   node scripts/spikes/session-stop-hook.cjs            (as the hook: stdin → stdout)
//   node scripts/spikes/session-stop-hook.cjs summary    (print what was logged)
//   node scripts/spikes/session-stop-hook.cjs clean      (delete the log)
//
// The log holds prompts, so it lives in the OS temp dir (or SPIKE_STOP_LOG)
// and never in the repo.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const LOG = process.env.SPIKE_STOP_LOG || path.join(os.tmpdir(), 'skitterspec-stop-spike.jsonl')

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

/** What the hook prints for a payload (`n` = this Stop's count), or null. Pure. */
function outputFor(payload, n = 1) {
  if (payload.hook_event_name !== 'Stop') return null
  return { hookSpecificOutput: { hookEventName: 'Stop', sessionTitle: `spike stop ${n}` } }
}

function entryFor(payload, n = 1) {
  const out = outputFor(payload, n)
  return {
    at: new Date().toISOString(),
    event: payload.hook_event_name || null,
    source: payload.source === undefined ? null : payload.source,
    folder: folderOf(payload),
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
  if (payload.hook_event_name !== 'Stop' && payload.hook_event_name !== 'UserPromptSubmit') return
  const n = readLog().filter((e) => e.event === 'Stop' && e.session === (payload.session_id || null)).length + 1
  fs.appendFileSync(LOG, `${JSON.stringify(entryFor(payload, n))}\n`)
  const out = outputFor(payload, n)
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
