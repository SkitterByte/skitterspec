'use strict'

/**
 * The canary on the hub, in the release plan, and on a schedule
 * (feat-run-canary phase 3).
 *
 *   canaryView(hubDir)          the last result, as the page and the plan read it
 *   canaryLine(view, version)   one line saying it, for a terminal
 *   canaryEvery(repos)          the interval `hub.canary.every` asks for, or null
 *   createCanaryScheduler(...)  what the hub daemon ticks: runs one canary when
 *                               the last one is older than the interval
 *
 * ADVISORY EVERYWHERE (decision 5). Nothing here refuses, blocks or changes an
 * exit code. A result file that cannot be read is the same as none: the line
 * says no canary has run, never that one failed.
 *
 * NOTHING RUNS UNASKED (decision 6). With no project setting
 * `hub.canary.every`, `canaryEvery` is null and the scheduler does nothing at
 * all, because every run spends a real session's tokens.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

const { lastResult } = require('../canary.js')

const UNITS = { m: 60_000, h: 3_600_000, d: 86_400_000 }
// Shorter than this is a typo, not a schedule: a run takes minutes and spends
// tokens each time.
const MIN_EVERY_MS = 60 * 60_000

/** `"24h"`, `"90m"`, `"7d"` as ms; anything else (or under an hour) is null. Pure. */
function parseEvery(v) {
  const m = typeof v === 'string' ? /^\s*(\d+)\s*([mhd])\s*$/.exec(v) : null
  if (!m) return null
  const ms = Number(m[1]) * UNITS[m[2]]
  return ms >= MIN_EVERY_MS ? ms : null
}

/**
 * The interval the projects on this machine ask for: the shortest
 * `hub.canary.every` any of them sets. The canary is the machine's, not a
 * project's (it runs this engine in a scratch project), so one interval
 * covers them all, and the most eager one wins.
 *
 * A config that will not parse, or a value that is not an interval, asks for
 * nothing: on a cannot-tell the harmless branch is not to spend tokens.
 */
function canaryEvery(repos, { fsImpl = fs } = {}) {
  let best = null
  for (const repo of repos || []) {
    let cfg
    try {
      cfg = JSON.parse(fsImpl.readFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), 'utf-8'))
    } catch {
      continue
    }
    const ms = parseEvery(cfg && cfg.hub && cfg.hub.canary && cfg.hub.canary.every)
    if (ms && (best === null || ms < best)) best = ms
  }
  return best
}

/**
 * The last result, for the page and the plan, or null when none can be read.
 * `need` is true only for a scheduled run that failed: a run a person started
 * failed in front of them, so the hub does not ask them about it again.
 */
function canaryView(hubDir, { now = new Date(), read = lastResult } = {}) {
  let last = null
  try {
    last = hubDir ? read(hubDir) : null
  } catch {
    last = null
  }
  if (!last || !last.result) return null
  const r = last.result
  const at = r.endedAt || r.startedAt || null
  const t = at ? new Date(at).getTime() : NaN
  return {
    ok: r.ok === true,
    at,
    ageMs: Number.isNaN(t) ? null : Math.max(0, now.getTime() - t),
    version: r.engineVersion || null,
    drill: r.drill || null,
    stub: r.stub === true,
    scheduled: r.scheduled === true,
    failure: r.failure ? { expected: String(r.failure.expected || ''), why: String(r.failure.why || '') } : null,
    need: r.ok !== true && r.scheduled === true,
  }
}

/** `3h`, `2d`, `5m`, `just now`. Pure. */
function ageWords(ms) {
  if (ms === null || ms === undefined) return 'at an unknown time'
  if (ms < 60_000) return 'just now'
  if (ms < UNITS.h) return `${Math.floor(ms / UNITS.m)}m ago`
  if (ms < UNITS.d) return `${Math.floor(ms / UNITS.h)}h ago`
  return `${Math.floor(ms / UNITS.d)}d ago`
}

/**
 * One line for a terminal. With `version`, a pass on another version says so
 * (decision 5): the line a release plan prints. Pure.
 *
 * A STUB RUN IS NOT A PASS OF THE LOOP. It proves the plumbing with no real
 * session, so it is named as one and never reads as "canary passed".
 */
function canaryLine(view, { version = null } = {}) {
  if (!view) return 'canary: not run on this machine — skitterspec canary run'
  const what = `${view.drill ? `the ${view.drill} drill` : 'canary'}${view.stub ? ' (stand-in claude)' : ''}`
  const on = view.version ? ` on ${view.version}` : ''
  if (!view.ok) {
    const f = view.failure ? `: expected ${view.failure.expected}${view.failure.why ? ` (${view.failure.why})` : ''}` : ''
    return `canary: ${what} FAILED ${ageWords(view.ageMs)}${on}${f}`
  }
  if (version && view.version !== version) return `canary: not run on ${version} — the last pass was${on} ${ageWords(view.ageMs)}`
  return `canary: ${what} passed ${ageWords(view.ageMs)}${on}`
}

/**
 * What the hub daemon ticks. `tick()` runs one canary when an interval is
 * asked for and the last result is at least that old; it never starts a
 * second while one is in flight. `run()` resolves when the canary process
 * ends. Everything is injected, so a test drives it with a fake clock.
 */
function createCanaryScheduler({ every, last, run, now = () => Date.now(), log = () => {} }) {
  let running = null
  const start = (what) => {
    log(`canary: starting the ${what} run`)
    running = Promise.resolve()
      .then(run)
      .catch((e) => log(`canary: the ${what} run could not start: ${e.message}`))
      .finally(() => {
        running = null
      })
    return { ran: true, why: null }
  }
  const tick = () => {
    if (running) return { ran: false, why: 'a canary is already running' }
    const ms = every()
    if (!ms) return { ran: false, why: 'no interval is set' }
    const view = last()
    const t = view && view.at ? new Date(view.at).getTime() : NaN
    if (!Number.isNaN(t) && now() - t < ms) return { ran: false, why: 'the last canary is recent' }
    return start('scheduled')
  }
  // Run the self-test again, from System (feat-hub-control-surface phase 7):
  // a person asked, so the age of the last one does not matter, but it is
  // still offered only where a project schedules the canary, and still one
  // at a time.
  const runNow = () => {
    if (running) return { ran: false, why: 'a canary is already running' }
    if (!every()) return { ran: false, why: 'no project sets hub.canary.every, so this hub runs no canary' }
    return start('asked-for')
  }
  return { tick, runNow, every, running: () => Boolean(running), settled: () => running || Promise.resolve() }
}

/**
 * The kept results, newest first, as `{ ok, at }`, at most `limit` of them;
 * null when the store cannot be listed. A file that cannot be read is
 * skipped, never counted as a pass or a failure.
 */
function canaryHistory(hubDir, { limit = 5, list = require('../canary.js').listResults, readFile = (f) => JSON.parse(fs.readFileSync(f, 'utf-8')) } = {}) {
  if (!hubDir) return null
  let names
  try {
    names = list(hubDir)
  } catch {
    return null
  }
  const out = []
  for (const name of [...names].reverse()) {
    if (out.length >= limit) break
    let r
    try {
      r = readFile(path.join(hubDir, 'canary', name))
    } catch {
      continue
    }
    if (!r || typeof r !== 'object') continue
    out.push({ ok: r.ok === true, at: r.endedAt || r.startedAt || null })
  }
  return out
}

/**
 * Run the canary as its own process, so the hub keeps answering while it
 * runs. It inherits the hub's environment, so its result lands in the hub's
 * own state dir.
 */
function spawnCanary(engine, { env = process.env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [engine, 'canary', 'run', '--scheduled', '--json'], { env, stdio: 'ignore', windowsHide: true })
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code))
  })
}

module.exports = { parseEvery, canaryEvery, canaryView, canaryHistory, canaryLine, ageWords, createCanaryScheduler, spawnCanary, MIN_EVERY_MS }
