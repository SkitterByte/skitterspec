#!/usr/bin/env node
'use strict'

// SPIKE — bug-title-stale-after-spec phase 1. Not shipped and not wired into
// anything. It answers whether a `PostToolUse` hook can change what a tab is
// called in the middle of a turn, by being registered by hand on two events:
//
//   PostToolUse       logs the payload and answers by SPIKE_TOOL_MODE, counted
//                     per session:
//                       osc   (default) a `terminalSequence` setting the
//                             terminal's own title to `spike osc <n>`
//                       name  a `sessionTitle` of `spike name <n>`, which the
//                             hooks reference does not list for this event
//                       status  a `terminalSequence` of `spike tool <n>`
//   Stop, Notification  log the payload. In `status` mode only, they answer a
//                     `terminalSequence` of `spike stop <n>` or `spike notify
//                     <n>`: can a tab say "waiting on you" when a turn ends or
//                     a question is raised? Silent in the other modes, so an
//                     `osc` title is seen to survive the end of a turn or not
//   UserPromptSubmit  logs the payload and answers NOTHING: the next prompt's
//                     `session_title` is the proof a `name` answer was applied
//
//   node scripts/spikes/session-tool-hook.cjs            (as the hook: stdin → stdout)
//   node scripts/spikes/session-tool-hook.cjs summary    (print what was logged)
//   node scripts/spikes/session-tool-hook.cjs clean      (delete the log)
//
// WHAT THE LOG CANNOT SAY: whether the terminal showed an `osc` title. That is
// read by eye, from the tab.
//
// The log holds prompts, so it lives in the OS temp dir (or SPIKE_TOOL_LOG)
// and never in the repo.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const LOG = process.env.SPIKE_TOOL_LOG || path.join(os.tmpdir(), 'skitterspec-tool-spike.jsonl')
const MODES = ['osc', 'name', 'status']
// What each event is called in a title, in `status` mode.
const STATUS = { PostToolUse: 'tool', Stop: 'stop', Notification: 'notify' }
const EVENTS = [...Object.keys(STATUS), 'UserPromptSubmit']

function modeOf(env = process.env) {
  return MODES.includes(env.SPIKE_TOOL_MODE) ? env.SPIKE_TOOL_MODE : 'osc'
}

/** OSC 0: the window and icon title, ended by BEL. Pure. */
function oscTitle(title) {
  return `\u001b]0;${title}\u0007`
}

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

/** The title a payload is answered with (`n` = this event's count), or null. Pure. */
function titleFor(payload, n = 1, mode = 'osc') {
  const event = payload.hook_event_name
  if (mode === 'status') return STATUS[event] ? `spike ${STATUS[event]} ${n}` : null
  return event === 'PostToolUse' ? `spike ${mode} ${n}` : null
}

/** What the hook prints for a payload, or null. Pure. */
function outputFor(payload, n = 1, mode = 'osc') {
  const title = titleFor(payload, n, mode)
  if (!title) return null
  if (mode === 'name') return { hookSpecificOutput: { hookEventName: 'PostToolUse', sessionTitle: title } }
  return { terminalSequence: oscTitle(title) }
}

function entryFor(payload, n = 1, mode = 'osc') {
  return {
    at: new Date().toISOString(),
    event: payload.hook_event_name || null,
    folder: folderOf(payload),
    session: payload.session_id || null,
    cwd: payload.cwd || null,
    // Present-but-empty and absent are different answers, so keep both.
    hasSessionTitle: Object.prototype.hasOwnProperty.call(payload, 'session_title'),
    sessionTitle: payload.session_title === undefined ? null : payload.session_title,
    tool: payload.tool_name || null,
    mode: STATUS[payload.hook_event_name] ? mode : null,
    answered: titleFor(payload, n, mode),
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
      `${e.at.slice(11, 19)}  ${String(e.event).padEnd(16)} ${String(e.tool || '').padEnd(7)} ` +
      `session#${ids.indexOf(e.session) + 1} ${String(e.session).slice(0, 8)}  ` +
      `cwd=${e.folder}  session_title=${e.hasSessionTitle ? JSON.stringify(e.sessionTitle) : '(absent)'}  ` +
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
  if (!EVENTS.includes(payload.hook_event_name)) return
  const mode = modeOf()
  const n = readLog().filter((e) => e.event === payload.hook_event_name && e.session === (payload.session_id || null)).length + 1
  fs.appendFileSync(LOG, `${JSON.stringify(entryFor(payload, n, mode))}\n`)
  const out = outputFor(payload, n, mode)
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

module.exports = { modeOf, oscTitle, outputFor, entryFor, summary, readLog }
