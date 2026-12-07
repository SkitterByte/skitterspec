#!/usr/bin/env node
'use strict'

// SPIKE — feat-agent-names phase 2 (decision 10). Not shipped and not wired
// into anything. It answers one question: does a hook's environment change
// when Remote Control is switched on or off part-way through a session? It is
// registered by hand on UserPromptSubmit and Stop, logs whether the bridge
// variable is set on each, and prints nothing.
//
//   node scripts/spikes/session-bridge-hook.cjs            (as the hook: stdin → nothing)
//   node scripts/spikes/session-bridge-hook.cjs summary    (what was logged, per session)
//   node scripts/spikes/session-bridge-hook.cjs clean      (delete the log)
//
// Only a yes/no is logged, never the variable's value, and the log lives in
// the OS temp dir (or SPIKE_BRIDGE_LOG), never in the repo.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BRIDGE_ENV = 'CLAUDE_CODE_BRIDGE_SESSION_ID'
const LOG = process.env.SPIKE_BRIDGE_LOG || path.join(os.tmpdir(), 'skitterspec-bridge-spike.jsonl')

function entryFor(payload, env = process.env, now = new Date()) {
  return {
    at: now.toISOString(),
    event: payload.hook_event_name || null,
    session: payload.session_id || null,
    bridge: Boolean(env[BRIDGE_ENV]),
  }
}

function readLog(file = LOG) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}

/** Per session, the run of bridge flags in order, and whether it ever changed. Pure. */
function summary(entries) {
  const by = {}
  for (const e of entries) (by[e.session] = by[e.session] || []).push(e)
  return Object.entries(by).map(([session, list]) => ({
    session,
    beats: list.map((e) => `${e.event}:${e.bridge ? 'on' : 'off'}`),
    changed: new Set(list.map((e) => e.bridge)).size > 1,
  }))
}

function main(argv) {
  if (argv[0] === 'summary') {
    const rows = summary(readLog())
    if (!rows.length) return void process.stdout.write(`nothing logged at ${LOG}\n`)
    for (const r of rows) process.stdout.write(`${r.session}  changed mid-session: ${r.changed ? 'YES' : 'no'}\n  ${r.beats.join(' → ')}\n`)
    return
  }
  if (argv[0] === 'clean') return void fs.rmSync(LOG, { force: true })
  let payload = {}
  try {
    payload = JSON.parse(fs.readFileSync(0, 'utf8')) || {}
  } catch {}
  try {
    fs.appendFileSync(LOG, JSON.stringify(entryFor(payload)) + '\n')
  } catch {}
}

if (require.main === module) {
  try {
    main(process.argv.slice(2))
  } catch {}
  process.exit(0)
}

module.exports = { BRIDGE_ENV, entryFor, summary }
