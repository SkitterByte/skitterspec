'use strict'

/**
 * The hub's own state (feat-hub-restyle, decision 6): what the reader said
 * on a Check, kept in `<hub state dir>/checks.json`.
 *
 * A Check is a parked spec whose wait has come due. The engine's way to
 * answer one (`spec-env wait check`, `/spec-resume`) writes the spec and
 * commits, and needs a session; from a phone there is neither. So the hub
 * keeps the answer only to decide what the page draws:
 *
 *   - `yes`    it has happened: the card becomes Continue, with the start line
 *   - `later`  ask again on `until`: out of Needs you until that day
 *   - `stop`   stop asking: kept in Parked, with no reminder
 *
 * The spec itself changes when `/spec-resume` hears it, never here. An
 * answer for a spec that is no longer due is left alone and ignored.
 *
 * THREE STATES, NEVER TWO: absent (no answers yet), readable, and corrupt. A
 * corrupt file is cannot-tell: it is reported, and never written over, so a
 * hand edit or a half-written file is not lost to the next press.
 */

const fs = require('node:fs')
const path = require('node:path')

const CHECKS_FILE = 'checks.json'
const ANSWERS = new Set(['yes', 'later', 'stop'])
const DATE = /^\d{4}-\d{2}-\d{2}$/

const checksFile = (stateDir) => path.join(stateDir, CHECKS_FILE)

/** `{ ok: true, checks }`, or `{ ok: false, why }` for a file that cannot be read. */
function readChecks(stateDir, { fsImpl = fs } = {}) {
  let text
  try {
    text = fsImpl.readFileSync(checksFile(stateDir), 'utf-8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, checks: {} }
    return { ok: false, why: error.message }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { ok: false, why: `not JSON (${error.message})` }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.checks !== 'object' || !parsed.checks) {
    return { ok: false, why: 'it has no checks object' }
  }
  // Entries this version does not understand are dropped from the reading,
  // never from the file: a newer hub may have written them.
  const checks = {}
  for (const [key, v] of Object.entries(parsed.checks)) {
    if (v && ANSWERS.has(v.answer) && (v.answer !== 'later' || DATE.test(v.until))) checks[key] = v
  }
  return { ok: true, checks, raw: parsed }
}

/** A real calendar date, `YYYY-MM-DD`, or null. */
function validDate(s) {
  if (!DATE.test(String(s || ''))) return null
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null
}

/**
 * Record an answer for `key` (`<project>/<spec>`), or remove it with
 * `undo`. Refuses, writing nothing, on a corrupt file or a bad answer.
 *
 * @returns {{ ok: true } | { ok: false, status, why }}
 */
function writeCheck(stateDir, key, { answer, until = null }, { fsImpl = fs, now = new Date() } = {}) {
  if (answer !== 'undo' && !ANSWERS.has(answer)) return { ok: false, status: 400, why: 'the answer must be yes, later, stop or undo' }
  let date = null
  if (answer === 'later') {
    date = validDate(until)
    if (!date) return { ok: false, status: 400, why: 'ask later needs a date, as YYYY-MM-DD' }
    if (date <= localDate(now)) return { ok: false, status: 400, why: 'ask later needs a day after today' }
  }
  const read = readChecks(stateDir, { fsImpl })
  if (!read.ok) return { ok: false, status: 409, why: `${CHECKS_FILE} cannot be read (${read.why}); it is kept as it is` }
  const raw = read.raw && typeof read.raw === 'object' ? read.raw : { checks: {} }
  const checks = { ...(raw.checks || {}) }
  if (answer === 'undo') delete checks[key]
  else checks[key] = { answer, ...(date ? { until: date } : {}), at: now.toISOString() }
  fsImpl.mkdirSync(stateDir, { recursive: true })
  const file = checksFile(stateDir)
  const tmp = `${file}.${process.pid}.tmp`
  fsImpl.writeFileSync(tmp, JSON.stringify({ ...raw, checks }, null, 2) + '\n')
  fsImpl.renameSync(tmp, file)
  return { ok: true }
}

/** Today on this machine, `YYYY-MM-DD`: a Check is asked by the reader's day. */
function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** `days` after `d`, as `YYYY-MM-DD`. */
function addDays(d, days) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
  return localDate(x)
}

/** The next Monday after `d` (a week on, when `d` is a Monday). */
function nextMonday(d) {
  const ahead = ((8 - d.getDay()) % 7) || 7
  return addDays(d, ahead)
}

module.exports = { readChecks, writeCheck, localDate, addDays, nextMonday, validDate, CHECKS_FILE }
