'use strict'

/**
 * Manual steps worked from the spec's page (feat-spec-page-questions phase 5).
 *
 * `<spec>.steps.json` sits beside the review page's other sidecars. The page
 * writes it and nothing else (decision 12): a press of Done, a result sent
 * under a script, or Passed on a proof. The agent's next run applies what is
 * waiting with `spec-env steps <spec> --apply`, which ticks the step, writes
 * the result under its `Result:` line (a proof's `Actual` and `evidence/`),
 * and leaves the commit to the skill, which says the tick was the reader's.
 *
 * A RESULT IS UNTRUSTED AND MAY BE SENSITIVE (decision 13). It is bounded,
 * stored as text, escaped wherever it is shown and never run. The page says a
 * sent result is committed with the spec.
 *
 * THREE STATES, NOT TWO, as for every sidecar: a store that will not parse
 * holds somebody's results, so it is reported, nothing is taken into it and
 * nothing is applied from it (`.claude/rules/negative-checks.md` rule 4).
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { readSidecar, writeSidecar } = require('./sidecar.js')

const STEPS_VERSION = 1
const STEPS_SUFFIX = '.steps.json'
const MAX_RESULT = 20000
const MAX_ENTRIES = 500
const KINDS = ['result', 'done', 'passed']

function stepsPath(outPath) {
  return outPath.replace(/\.html$/, '') + STEPS_SUFFIX
}

function emptySteps(specFolder) {
  return { version: STEPS_VERSION, spec: specFolder, entries: [] }
}

/** Never throws. `corrupt` is reported, never read as empty. */
function readSteps(outPath, specFolder) {
  return readSidecar(
    stepsPath(outPath),
    () => emptySteps(specFolder),
    (parsed) => ({
      version: parsed.version || STEPS_VERSION,
      spec: parsed.spec || specFolder,
      entries: Array.isArray(parsed.entries) ? parsed.entries.filter((e) => e && typeof e === 'object' && KINDS.includes(e.kind)) : [],
    }),
  )
}

function writeSteps(outPath, store) {
  return writeSidecar(stepsPath(outPath), store)
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const int = (v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,4}$/.test(v) ? Number(v) : NaN)

// The step a press names, in the guide as it reads now: `{ phase, step, kind }`
// where `kind` is 'step' or 'proof', or null when the guide has no such open
// step. A step closed since the page was drawn is not there to press.
function targetOf(guide, phase, step) {
  const p = (guide || []).find((x) => x.n === phase)
  if (!p) return null
  if (step === 0) return p.proof ? { phase: p, kind: 'proof', proof: p.proof } : null
  const s = p.steps.find((x) => x.n === step)
  return s ? { phase: p, kind: 'step', step: s } : null
}

/**
 * Take one press or result from the page into the store. Pure.
 * `input` is `{ phase, step, script, kind, text }`, every field as it arrived;
 * step 0 is the phase's proof, script 0 the step itself.
 * @returns {{ ok: true, store: object, entry: object, repeat?: boolean } | { ok: false, reason: string }}
 */
function addStepEntry(store, guide, input, { at = new Date().toISOString(), id = null } = {}) {
  const b = input && typeof input === 'object' ? input : {}
  const kind = typeof b.kind === 'string' ? b.kind : ''
  if (!KINDS.includes(kind)) return { ok: false, reason: 'a step post is a result, a Done or a Passed' }
  const phase = int(b.phase)
  const step = int(b.step)
  const script = b.script === undefined || b.script === null || b.script === '' ? 0 : int(b.script)
  if (!Number.isInteger(phase) || !Number.isInteger(step) || !Number.isInteger(script)) return { ok: false, reason: 'the step is named by its phase, step and script numbers' }
  const t = targetOf(guide, phase, step)
  if (!t) return { ok: false, reason: `phase ${phase} has no open ${step === 0 ? 'proof' : `step ${step}`}; it may have been done since the page was drawn` }
  const entries = Array.isArray(store.entries) ? store.entries : []
  const stepText = t.kind === 'proof' ? oneLine(t.proof.hypothesis || 'Proof') : t.step.text
  const same = (e) => e.phase === phase && e.step === step && !e.appliedAt

  if (kind === 'result') {
    if (typeof b.text !== 'string' || !b.text.trim()) return { ok: false, reason: 'a result needs its text' }
    if (b.text.length > MAX_RESULT) return { ok: false, reason: `a result is at most ${MAX_RESULT} characters` }
    if (t.kind === 'step') {
      const wants = script === 0 ? t.step.wantsResult : Boolean(t.step.scripts[script - 1] && t.step.scripts[script - 1].result !== null)
      if (!wants) return { ok: false, reason: `step ${step} does not ask for a result${script ? ` from script ${script}` : ''}` }
    } else if (script !== 0) {
      return { ok: false, reason: 'a proof takes one result' }
    }
  } else {
    if (kind === 'done' && t.kind !== 'step') return { ok: false, reason: 'a proof is passed, not done' }
    if (kind === 'passed' && t.kind !== 'proof') return { ok: false, reason: 'only a proof is passed' }
    // PASSED NEEDS A RESULT (decision 12, `PStepProof`): passing says the
    // reader looked at what came back, so there must be something to look at.
    if (kind === 'passed' && !t.proof.actual && !entries.some((e) => e.phase === phase && e.step === 0 && e.kind === 'result')) {
      return { ok: false, reason: 'send the proof\'s result first; Passed says you read it' }
    }
    // A second press is the first one, not a new entry.
    const prior = entries.find((e) => same(e) && e.kind === kind)
    if (prior) return { ok: true, store, entry: prior, repeat: true }
  }
  if (entries.length >= MAX_ENTRIES) return { ok: false, reason: `the steps store is full (${MAX_ENTRIES} entries); apply what is waiting first` }
  const entry = {
    id: id || crypto.randomBytes(6).toString('hex'),
    phase,
    step,
    script: kind === 'result' ? script : 0,
    kind,
    ...(kind === 'result' ? { text: b.text.replace(/\r\n?/g, '\n') } : {}),
    stepText,
    at,
    appliedAt: null,
  }
  return { ok: true, store: { ...store, entries: [...entries, entry] }, entry }
}

/** Entries the agent has not applied yet, oldest first. Pure. */
function waitingEntries(store) {
  return ((store && store.entries) || []).filter((e) => !e.appliedAt).sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

/** What the page shows against one step: its entries, newest last. Pure. */
function entriesFor(store, phase, step) {
  return ((store && store.entries) || []).filter((e) => e.phase === phase && e.step === step).sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

// ── applying ─────────────────────────────────────────────────────────────────

const stamp = (at) => {
  const d = new Date(at)
  return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : String(at)
}

function fenceFor(body) {
  const runs = String(body).match(/`{3,}/g) || []
  return '`'.repeat(runs.reduce((m, r) => Math.max(m, r.length), 2) + 1)
}

// Where a result is written: the end of its script's part of the step, after
// its `Result:` line and any result written before, so attempts stay in order.
// Returns `{ at, indent }` or null when the step or script is not there.
function resultSpot(lines, stepN, script, stepText) {
  const manual = require('./manual.js')
  const { inFence, openers, end } = manual._sectionOpeners(lines)
  const b = openers[stepN - 1]
  if (!b || oneLine(b.text) !== oneLine(stepText)) return null
  const stop = stepN < openers.length ? openers[stepN].start : end
  // The fenced blocks of this step, in order; a ```result block is not a script.
  const scripts = []
  for (let i = b.end; i < stop; ) {
    if (inFence[i] && /^[ \t]*(`{3,}|~{3,})/.test(lines[i])) {
      const { block, next } = manual._fenceAt(lines, i)
      scripts.push({ start: i, after: next, indent: /^[ \t]*/.exec(lines[i])[0], result: String(block.lang).toLowerCase() === 'result' })
      i = next
    } else i++
  }
  const real = scripts.filter((s) => !s.result)
  let from
  let to
  let indent
  if (script === 0) {
    from = b.end
    to = real.length ? real[0].start : stop
    indent = ' '.repeat(b.indent + 2)
  } else {
    const s = real[script - 1]
    if (!s) return null
    from = s.after
    const next = real[script]
    to = next ? next.start : stop
    indent = s.indent || ' '.repeat(b.indent + 2)
  }
  let at = to
  while (at > from && !lines[at - 1].trim()) at--
  return { at, indent }
}

function writeResult(text, entry) {
  const lines = text.split('\n')
  const spot = resultSpot(lines, entry.step, entry.script, entry.stepText)
  if (!spot) return null
  const f = fenceFor(entry.text)
  const block = [
    '',
    `${spot.indent}- Sent from the page, ${stamp(entry.at)}:`,
    '',
    `${spot.indent}${f}result`,
    ...entry.text.replace(/\n+$/, '').split('\n').map((l) => (l ? spot.indent + l : l)),
    `${spot.indent}${f}`,
  ]
  lines.splice(spot.at, 0, ...block)
  return lines.join('\n')
}

function tickStep(text, entry) {
  const manual = require('./manual.js')
  const r = manual.tickSteps(text, [entry.step], { [entry.step]: oneLine(entry.stepText) })
  return r.ticked.length ? r.text : null
}

// The proof's `**Field:**` line set to `value`, inside its section only.
function setProofField(text, label, value) {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^##\s+Proof\s*$/i.test(l))
  if (start === -1) return null
  for (let i = start + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]); i++) {
    if (new RegExp(`^\\*\\*${label}:\\*\\*`, 'i').test(lines[i])) {
      lines[i] = `**${label}:** ${value}`
      return lines.join('\n')
    }
  }
  return null
}

function tickPassed(text) {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^##\s+Proof\s*$/i.test(l))
  if (start === -1) return null
  for (let i = start + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]); i++) {
    if (/^-\s*\[[^\]]\]\s*Passed\b/i.test(lines[i])) {
      lines[i] = lines[i].replace(/\[[^\]]\]/, '[x]')
      return lines.join('\n')
    }
  }
  return null
}

/**
 * Apply every waiting entry to the phase files. Writes the phase files, the
 * proof's evidence, and the store (each entry stamped `appliedAt`, or
 * `skipped` with why). Never commits.
 * @returns {{ applied: object[], skipped: object[], files: string[] }}
 */
function applySteps(specDir, outPath, specFolder, { now = new Date() } = {}) {
  const read = readSteps(outPath, specFolder)
  if (read.corrupt) return { corrupt: true, applied: [], skipped: [], files: [] }
  const store = read.store
  const files = new Set()
  const applied = []
  const skipped = []
  const fileOf = (n) => {
    try {
      return fs.readdirSync(specDir).find((f) => f.startsWith(String(n).padStart(2, '0') + '-') && f.endsWith('.md')) || null
    } catch {
      return null
    }
  }
  for (const e of waitingEntries(store)) {
    const name = fileOf(e.phase)
    const file = name ? path.join(specDir, name) : null
    let text = null
    try {
      text = file ? fs.readFileSync(file, 'utf8') : null
    } catch {}
    let next = null
    let why = null
    if (text === null) why = `phase ${e.phase} has no file`
    else if (e.kind === 'done') next = tickStep(text, e) ?? ((why = 'the step\'s words changed since it was pressed'), null)
    else if (e.kind === 'passed') next = tickPassed(text) ?? ((why = 'the phase has no Passed box'), null)
    else if (e.step === 0) {
      // A PROOF'S RESULT is its evidence: the whole text in `evidence/`, and
      // its first line as `Actual`. Only a person ticks Passed.
      const day = now.toISOString().slice(0, 10)
      const rel = `evidence/phase-${e.phase}-${day}.txt`
      fs.mkdirSync(path.join(specDir, 'evidence'), { recursive: true })
      fs.appendFileSync(path.join(specDir, rel), `--- sent from the page ${e.at} ---\n${e.text.replace(/\n*$/, '\n')}`)
      files.add(path.join(specDir, rel))
      const first = oneLine(e.text.split('\n').find((l) => l.trim()) || '').slice(0, 200)
      const lines = e.text.trim().split('\n').length
      next = setProofField(text, 'Actual', lines > 1 ? `${first} … (${lines} lines, see Evidence)` : first)
      next = next && setProofField(next, 'Evidence', `\`${rel}\``)
      if (!next) why = 'the proof has no Actual or Evidence line'
    } else {
      next = writeResult(text, e) ?? ((why = 'the step or its script is no longer where it was'), null)
    }
    if (next !== null) {
      fs.writeFileSync(file, next)
      files.add(file)
      e.appliedAt = now.toISOString()
      applied.push(e)
    } else {
      e.appliedAt = now.toISOString()
      e.skipped = why
      skipped.push(e)
    }
  }
  if (applied.length || skipped.length) {
    // RE-READ BEFORE WRITING. The page keeps taking presses while this runs,
    // and writing back the store read at the start would drop any press that
    // landed in between. Only the entries applied here are changed.
    const now2 = readSteps(outPath, specFolder)
    const fresh = now2.corrupt ? store : now2.store
    const done = new Map([...applied, ...skipped].map((e) => [e.id, e]))
    fresh.entries = fresh.entries.map((e) => (done.has(e.id) ? { ...e, appliedAt: done.get(e.id).appliedAt, ...(done.get(e.id).skipped ? { skipped: done.get(e.id).skipped } : {}) } : e))
    writeSteps(outPath, fresh)
  }
  return { applied, skipped, files: [...files] }
}

/** What `spec-env steps <spec> [--apply]` prints. Pure. */
function formatSteps(spec, { store, corrupt = false, applied = null } = {}) {
  if (corrupt) return `spec-env steps: ${spec} — the steps store is not readable JSON, so nothing was read or applied\n`
  const what = (e) =>
    e.kind === 'done'
      ? `Done: phase ${e.phase} step ${e.step}`
      : e.kind === 'passed'
        ? `Passed: phase ${e.phase} proof`
        : `Result: phase ${e.phase} ${e.step === 0 ? 'proof' : `step ${e.step}${e.script ? ` script ${e.script}` : ''}`}`
  if (applied) {
    const out = [`spec-env steps: ${spec} — ${applied.applied.length} applied from the page`]
    for (const e of applied.applied) out.push(`  ${what(e)} — ${e.stepText}`)
    for (const e of applied.skipped) out.push(`  not applied, ${e.skipped}: ${what(e)} — ${e.stepText}`)
    if (applied.files.length) out.push('', 'changed:', ...applied.files.map((f) => `  ${f}`))
    return out.join('\n') + '\n'
  }
  const waiting = waitingEntries(store)
  if (!waiting.length) return `spec-env steps: ${spec} — nothing waiting from the page\n`
  return [`spec-env steps: ${spec} — ${waiting.length} waiting from the page`, ...waiting.map((e) => `  ${what(e)} — ${e.stepText} (${stamp(e.at)})`), '', `apply them: skitterspec spec-env steps ${spec} --apply`, ''].join('\n')
}

module.exports = {
  STEPS_VERSION,
  MAX_RESULT,
  MAX_ENTRIES,
  stepsPath,
  readSteps,
  writeSteps,
  addStepEntry,
  waitingEntries,
  entriesFor,
  applySteps,
  formatSteps,
}
