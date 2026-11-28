#!/usr/bin/env node
'use strict'

// SPIKE — feat-session-titles phase 1. Not shipped and not wired into anything.
// It answers what Claude Code does with a title a hook sets, by being that
// hook: registered by hand under `UserPromptSubmit`, it appends every payload
// it is given to a log and answers with a title carrying a counter.
//
//   node scripts/spikes/session-title-hook.cjs            (as the hook: stdin → stdout)
//   node scripts/spikes/session-title-hook.cjs summary    (print what was logged)
//   node scripts/spikes/session-title-hook.cjs clean      (delete the log)
//
// The log holds prompts, so it lives in the OS temp dir (or SPIKE_TITLE_LOG)
// and never in the repo.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const LOG = process.env.SPIKE_TITLE_LOG || path.join(os.tmpdir(), 'skitterspec-title-spike.jsonl')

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

/** The title this spike answers with: a counter, so a replaced title is visible. */
function spikeTitle(payload, n) {
  const where = path.basename(typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd())
  return `spike ${n} · ${where}`
}

function buildOutput(payload, n) {
  return {
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: spikeTitle(payload, n) },
  }
}

// The real hook will ask the engine once per prompt, so time exactly that.
function timeEngine(cwd) {
  const started = process.hrtime.bigint()
  let spec = null
  try {
    const { engineCommand } = require('../../packages/common/assets/hooks/run-compact.cjs')
    const engine = engineCommand(cwd)
    const r = spawnSync(engine.file, [...engine.args, 'spec-env', 'resolve', '--json'], {
      cwd,
      encoding: 'utf8',
      timeout: 8000,
    })
    spec = JSON.parse(r.stdout || '{}').spec || null
  } catch {
    spec = null
  }
  return { ms: Number((process.hrtime.bigint() - started) / 1000000n), spec }
}

function entryFor(payload, n, engine) {
  return {
    at: new Date().toISOString(),
    n,
    session: payload.session_id || null,
    cwd: payload.cwd || null,
    // Present-but-empty and absent are different answers, so keep both.
    hasSessionTitle: Object.prototype.hasOwnProperty.call(payload, 'session_title'),
    sessionTitle: payload.session_title === undefined ? null : payload.session_title,
    answered: spikeTitle(payload, n),
    engineMs: engine.ms,
    engineSpec: engine.spec,
    keys: Object.keys(payload).sort(),
    prompt: typeof payload.prompt === 'string' ? payload.prompt.slice(0, 80) : null,
  }
}

function summary(entries) {
  if (!entries.length) return 'nothing logged yet'
  const rows = entries.map(
    (e) =>
      `${String(e.n).padStart(2)}  ${String(e.session).slice(0, 8)}  cwd=${e.cwd}  ` +
      `session_title=${e.hasSessionTitle ? JSON.stringify(e.sessionTitle) : '(absent)'}  ` +
      `engine=${e.engineMs}ms spec=${e.engineSpec}  prompt=${JSON.stringify(e.prompt)}`,
  )
  return [...rows, '', `payload keys: ${entries[entries.length - 1].keys.join(', ')}`].join('\n')
}

function main() {
  const arg = process.argv[2]
  if (arg === 'summary') return void console.log(summary(readLog()))
  if (arg === 'clean') return void fs.rmSync(LOG, { force: true })
  const payload = JSON.parse(fs.readFileSync(0, 'utf8'))
  if (payload.hook_event_name && payload.hook_event_name !== 'UserPromptSubmit') return
  const n = readLog().filter((e) => e.session === (payload.session_id || null)).length + 1
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
  fs.appendFileSync(LOG, `${JSON.stringify(entryFor(payload, n, timeEngine(cwd)))}\n`)
  process.stdout.write(JSON.stringify(buildOutput(payload, n)))
}

if (require.main === module) {
  // A spike must never break the session it is watching.
  try {
    main()
  } catch {
    process.exit(0)
  }
}

module.exports = { buildOutput, entryFor, spikeTitle, summary, readLog }
