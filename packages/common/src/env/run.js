'use strict'

/**
 * Autonomous runs (feat-autonomous-run): the engine behind
 * `skitterspec spec-env run <resolve|mode|phase|stop|compacted|end|status>`.
 *
 * A run is a spec built from one phase to the last without stopping for a
 * verdict at each one. This module answers two questions and keeps one record:
 *
 *   - is this run autonomous or supervised, and how does it end?
 *     (`resolveRun`: flag > an active run > the spec's `Run:` header > the
 *     person's own default (`auto.json`) > config > supervised)
 *   - what happened during it? (`.spec-env/runs/<spec>.json`: the phases it
 *     committed, the stops, the compactions, how it ended)
 *
 * The record is HISTORY plus one piece of state — whether this spec has a run
 * OVERRIDE — and that one piece is what lets a run stopped on a red phase
 * resume in its own mode and ending when `Commit & Continue` is pressed, and
 * what lets `/spec-auto off` (feat-spec-auto-command) hold a spec supervised
 * over a `Run: auto` header. An active record can therefore say `supervised`:
 * "active" means "this spec's mode is the record's", not "autonomy is on".
 * Nothing here refuses a commit, arms a gate or decides a verdict; the skills
 * do that.
 *
 * Pure apart from `readRun` / `writeRun` / `readUserDefault` /
 * `writeUserDefault`. `cli.js` does the resolving.
 */

const fs = require('node:fs')
const path = require('node:path')

const MODES = Object.freeze(['auto', 'supervised'])
const ENDINGS = Object.freeze(['pause', 'push', 'pr'])
const RUN_VERSION = 1
// Where a mode switch came from: `/spec-auto` (or the engine verb), the run
// index page's toggle, or a `--auto`/`--supervised` flag on resolve.
const SWITCH_VIA = Object.freeze(['command', 'page', 'flag'])

// The header block only (`resume.js`), so a `> **Run:** auto` quoted in a
// spec's body never makes a run autonomous (bug-header-block-readers).
const { headerValue } = require('./resume.js')

/**
 * The spec's own opt in/out: `> **Run:** auto` or `> **Run:** supervised`.
 *
 * Anything else — a typo, a trailing remark, an empty value — is cannot-tell
 * and answers null, so the config decides. A typo must never make a run
 * autonomous, and it must not make one supervised that the project configured
 * otherwise either: neither reading is safe to act on, so neither is taken.
 */
function parseRunHeader(text) {
  const v = headerValue(text, 'Run')
  if (!v) return null
  const word = v.toLowerCase()
  return MODES.includes(word) ? word : null
}

/**
 * Which mode and ending this run takes, and where each came from.
 *
 * Precedence, per half: a flag on the command; else the ACTIVE run's own
 * choice (a stopped run resumes as it started, a switched one as switched);
 * else, for the mode, the spec's header; else the person's own default
 * (`--always`); else config; else supervised / pause.
 *
 * The header beats the person's default because the spec's author chose it
 * for this work (supervised for an auth change, say). The person's default
 * beats config because it is a deliberate personal override of a team one.
 *
 * Flags are the one input that refuses rather than falls back, because a
 * person typed them: `--auto --supervised` together, or `--then` with a word
 * that is not an ending, is a mistake to say out loud, not one to guess past.
 *
 * @param {{ flags?: {auto?: boolean, supervised?: boolean, then?: string|null},
 *           header?: string|null, config?: object, active?: object|null }} input
 */
function resolveRun({ flags = {}, header = null, config = {}, active = null, user = null } = {}) {
  if (flags.auto && flags.supervised) {
    return { ok: false, reason: '--auto and --supervised contradict each other — pass one' }
  }
  if (flags.then != null && !ENDINGS.includes(flags.then)) {
    return { ok: false, reason: `--then ${flags.then} is not an ending — use ${ENDINGS.join(', ')}` }
  }
  const auto = (config && config.auto) || {}
  const live = active && active.active ? active : null
  const mine = user && typeof user === 'object' ? user : {}

  let mode
  let modeFrom
  if (flags.auto) [mode, modeFrom] = ['auto', 'flag']
  else if (flags.supervised) [mode, modeFrom] = ['supervised', 'flag']
  else if (live) [mode, modeFrom] = [live.mode, 'run']
  else if (header) [mode, modeFrom] = [header, 'header']
  else if (MODES.includes(mine.mode)) [mode, modeFrom] = [mine.mode, 'user']
  else if (MODES.includes(auto.default) && auto.default !== DEFAULT_AUTO.default) [mode, modeFrom] = [auto.default, 'config']
  else [mode, modeFrom] = ['supervised', 'default']

  let then
  let thenFrom
  if (flags.then) [then, thenFrom] = [flags.then, 'flag']
  else if (live && ENDINGS.includes(live.then)) [then, thenFrom] = [live.then, 'run']
  else if (ENDINGS.includes(mine.then)) [then, thenFrom] = [mine.then, 'user']
  else if (ENDINGS.includes(auto.then) && auto.then !== DEFAULT_AUTO.then) [then, thenFrom] = [auto.then, 'config']
  else [then, thenFrom] = ['pause', 'default']

  const n = Number(auto.maxFixAttempts)
  const maxFixAttempts = Number.isInteger(n) && n >= 0 ? n : DEFAULT_AUTO.maxFixAttempts
  // The auto review gate (feat-auto-review-gate). Only a literal "off" turns
  // it off; whether it has anything to gate on is the reviewers' question,
  // asked where the commit is checked.
  const gate = auto.gate === 'off' ? 'off' : DEFAULT_AUTO.gate
  return { ok: true, mode, modeFrom, then, thenFrom, maxFixAttempts, gate }
}

// What `env.config.json` → `auto` means when unset. Supervised is today's
// behaviour, so a project that never heard of autonomous runs sees none.
const DEFAULT_AUTO = Object.freeze({ default: 'supervised', then: 'pause', maxFixAttempts: 3, gate: 'blocking' })

/* --------------------------------------------------------------------------
 * The run record
 * ------------------------------------------------------------------------ */

function runPath(stateDir, spec) {
  return path.join(stateDir, 'runs', `${spec}.json`)
}

/**
 * Read the record. Never throws. Three states, as every sidecar here:
 * absent (`record: null`), readable, or `corrupt` — which callers treat as
 * cannot-tell: no run is resumed from it and nothing is written over it.
 */
function readRun(stateDir, spec) {
  let raw
  try {
    raw = fs.readFileSync(runPath(stateDir, spec), 'utf8')
  } catch {
    return { record: null, corrupt: false }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { record: null, corrupt: true }
    return { record: parsed, corrupt: false }
  } catch {
    return { record: null, corrupt: true }
  }
}

function writeRun(stateDir, spec, record) {
  const p = runPath(stateDir, spec)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(record, null, 2) + '\n')
  return p
}

/**
 * Open a run, or keep the one already open. Pure.
 *
 * An active run is KEPT, not restarted: resolve runs again when a stopped run
 * resumes, and restarting would lose the phases, stops and compactions it has
 * already recorded. A flag given on the resume does replace the mode or
 * ending, because a person asked for it.
 */
function openRun(record, resolved, { spec, at, startPhase = null }) {
  const gate = resolved.gate === 'off' ? 'off' : DEFAULT_AUTO.gate
  if (record && record.active) {
    // `resumedAt` is when the run was last picked up again: a stop recorded
    // before it is history, one recorded after it is where the run stands
    // (`handedBack`, feat-run-stall-watchdog).
    return { ...record, mode: resolved.mode, then: resolved.then, maxFixAttempts: resolved.maxFixAttempts, gate, resumedAt: at }
  }
  const start = Number(startPhase)
  return {
    version: RUN_VERSION,
    spec,
    active: true,
    startedAt: at,
    endedAt: null,
    mode: resolved.mode,
    then: resolved.then,
    maxFixAttempts: resolved.maxFixAttempts,
    gate,
    startPhase: Number.isInteger(start) && start > 0 ? start : 1,
    phases: [],
    stops: [],
    compactions: [],
    outcome: null,
    // The record of the PREVIOUS run, if any, is history and is not carried:
    // a run is one start-to-end, and a second run on the same spec is its own.
  }
}

/**
 * Switch a spec's run mode (`/spec-auto on|off`, the run page's toggle, or a
 * flag on resolve). Pure.
 *
 * With an ACTIVE record the mode (and ending, when given) change in place and
 * the history is kept. With none, a fresh record opens — active, so that it
 * overrides the spec's header: `off` must hold a spec supervised over
 * `Run: auto`, and ending the run instead would let that header switch
 * autonomy straight back on. Every switch is logged in `switches[]`.
 */
function switchMode(record, { mode, then = null, at, via = 'command', spec = null, startPhase = null, maxFixAttempts = DEFAULT_AUTO.maxFixAttempts }) {
  if (!MODES.includes(mode)) return { ok: false, reason: `${mode} is not a mode — use on or off` }
  if (then != null && !ENDINGS.includes(then)) return { ok: false, reason: `--then ${then} is not an ending — use ${ENDINGS.join(', ')}` }
  const live = record && record.active ? record : null
  const base = live || openRun(null, { mode, then: then || DEFAULT_AUTO.then, maxFixAttempts }, { spec: spec || (record && record.spec) || null, at, startPhase })
  const next = { ...base, mode, then: then || base.then }
  const switches = (base.switches || []).concat({ at, mode, phase: currentPhase(next), via: SWITCH_VIA.includes(via) ? via : 'command' })
  return { ok: true, record: { ...next, switches }, opened: !live }
}

/**
 * The first phase still to build, from the phase files: the lowest-numbered
 * `NN-*.md` whose heading is neither ✅ nor ➖. Null when every phase is done
 * or none can be read — cannot-tell, so the caller falls back to phase 1.
 */
function firstUnfinishedPhase(phases) {
  const heading = (c) => (String(c || '').split('\n').find((l) => /^#\s/.test(l)) || '').trim()
  const nums = (phases || [])
    .map((p) => ({ n: Number((/^(\d+)-/.exec(String(p && p.file)) || [])[1]), h: heading(p && p.content) }))
    .filter((p) => Number.isInteger(p.n) && p.n > 0 && !p.h.endsWith('✅') && !p.h.endsWith('➖'))
    .map((p) => p.n)
  return nums.length ? Math.min(...nums) : null
}

/** A spec folder's phase files as `{ file, content }`. [] on any cannot-tell. */
function phaseFilesIn(specDir) {
  try {
    return fs
      .readdirSync(specDir)
      .filter((f) => /^\d+-.*\.md$/.test(f))
      .map((file) => ({ file, content: fs.readFileSync(path.join(specDir, file), 'utf8') }))
  } catch {
    return []
  }
}

/**
 * Read, switch and write a spec's run record in one go — the run index page's
 * toggle (feat-spec-auto-command). A corrupt record is cannot-tell: refused,
 * never written over.
 */
function applyModeSwitch(stateDir, { spec, specDir = null, mode, then = null, via = 'command', at, maxFixAttempts = DEFAULT_AUTO.maxFixAttempts }) {
  const read = readRun(stateDir, spec)
  if (read.corrupt) return { ok: false, corrupt: true, reason: `${runPath(stateDir, spec)} is not readable JSON — move it aside` }
  const result = switchMode(read.record, {
    mode,
    then,
    at,
    via,
    spec,
    startPhase: specDir ? firstUnfinishedPhase(phaseFilesIn(specDir)) : null,
    maxFixAttempts,
  })
  if (!result.ok) return result
  writeRun(stateDir, spec, result.record)
  return result
}

/* --------------------------------------------------------------------------
 * The person's own default (`--always`)
 * ------------------------------------------------------------------------ */

function userDefaultPath(stateDir) {
  return path.join(stateDir, 'auto.json')
}

/**
 * Read `<stateDir>/auto.json`. Never throws. Absent is `{ value: null }`; a
 * file that is not JSON, or holds no recognisable mode or ending, is
 * `corrupt` — cannot-tell, so it sets no default and is never written over.
 */
function readUserDefault(stateDir) {
  let raw
  try {
    raw = fs.readFileSync(userDefaultPath(stateDir), 'utf8')
  } catch {
    return { value: null, corrupt: false }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { value: null, corrupt: true }
    const value = {}
    if (MODES.includes(parsed.mode)) value.mode = parsed.mode
    if (ENDINGS.includes(parsed.then)) value.then = parsed.then
    return { value: Object.keys(value).length ? value : null, corrupt: false }
  } catch {
    return { value: null, corrupt: true }
  }
}

function writeUserDefault(stateDir, value) {
  const p = userDefaultPath(stateDir)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n')
  return p
}

/** The phase being built right now: one past the last committed, or the start. */
function currentPhase(record) {
  const done = (record.phases || []).map((p) => p.n).filter(Number.isInteger)
  return done.length ? Math.max(...done) + 1 : record.startPhase || 1
}

function recordPhase(record, { n, commit = null, snapshot = null, stepsOpen = false, at, review = null }) {
  const num = Number(n)
  if (!Number.isInteger(num) || num < 1) return { record, ok: false, reason: `phase ${n} is not a phase number` }
  const phases = (record.phases || []).filter((p) => p.n !== num)
  // `stepsOpen`: committed with person-only steps deferred to the run's end.
  // `review` (feat-auto-review-gate): `{ outcome, rounds }`, what the auto
  // gate said about this phase's commit. Absent stays absent, so a phase
  // recorded without either reads as it always did.
  phases.push({ n: num, commit: commit || null, snapshot: snapshot || null, ...(stepsOpen ? { stepsOpen: true } : {}), at, ...(review ? { review } : {}) })
  phases.sort((a, b) => a.n - b.n)
  return { record: { ...record, phases }, ok: true }
}

// Why a run stopped, as a word a page can group by. `review` is the auto gate
// handing a phase back after its fix limit (feat-auto-review-gate). Anything
// else is free text in `reason`, and an unknown kind is dropped, not stored.
const STOP_KINDS = Object.freeze(['tests', 'blocker', 'manual', 'proof', 'decision', 'review'])

function recordStop(record, { reason, at, kind = null }) {
  const stop = { phase: currentPhase(record), reason: String(reason || '').trim() || 'stopped', at }
  if (STOP_KINDS.includes(kind)) stop.kind = kind
  const stops = (record.stops || []).concat(stop)
  return { ...record, stops }
}

/**
 * Did the run hand back on purpose, and is it still there? True when its last
 * stop (`run stop`: a blocker, red tests, an open decision) is newer than the
 * last time it was picked up. Pure.
 *
 * WHAT WOULD FOOL THIS: a record from before `resumedAt` existed has none, so
 * any stop it ever recorded reads as standing. That calls an old stalled run
 * "stopped on purpose": a stall missed, never a healthy run accused.
 */
function handedBack(record) {
  const stops = record && Array.isArray(record.stops) ? record.stops : []
  if (!stops.length) return false
  const last = String(stops[stops.length - 1].at || '')
  return last >= String(record.resumedAt || record.startedAt || '')
}

function recordCompaction(record, { at }) {
  const compactions = (record.compactions || []).concat({ phase: currentPhase(record), at })
  return { ...record, compactions }
}

function endRun(record, { at, outcome = null }) {
  return { ...record, active: false, endedAt: at, outcome: outcome || record.then }
}

/**
 * One line a report can carry: `compacted 2×, during phases 3 and 5`.
 * Empty when there were none — a run that never compacted says nothing.
 */
function compactionSummary(record) {
  const list = (record && record.compactions) || []
  if (!list.length) return ''
  const phases = [...new Set(list.map((c) => c.phase))].sort((a, b) => a - b)
  const named = phases.length === 1 ? `phase ${phases[0]}` : `phases ${phases.slice(0, -1).join(', ')} and ${phases[phases.length - 1]}`
  return `compacted ${list.length}×, during ${named}`
}

module.exports = {
  handedBack,
  MODES,
  ENDINGS,
  SWITCH_VIA,
  DEFAULT_AUTO,
  STOP_KINDS,
  parseRunHeader,
  resolveRun,
  runPath,
  readRun,
  writeRun,
  openRun,
  currentPhase,
  recordPhase,
  recordStop,
  recordCompaction,
  endRun,
  compactionSummary,
  switchMode,
  firstUnfinishedPhase,
  phaseFilesIn,
  applyModeSwitch,
  userDefaultPath,
  readUserDefault,
  writeUserDefault,
}
