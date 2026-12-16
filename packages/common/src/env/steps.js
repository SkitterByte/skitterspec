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
const KINDS = ['result', 'done', 'passed', 'problem', 'sent']
const MAX_WHY = 600

// "Something went wrong" (decision 24): what the reader picks, by the step's
// shape. A script step's three, and a person's for a message or a wait.
const PROBLEM_REASONS = {
  error: 'It gave an error',
  cannot: 'I could not run it',
  off: 'It ran, but something looks off',
  no: 'They said no',
  different: 'They did something different',
  changed: 'The plan has changed',
  other: 'Something else',
  // Skip for now (feat-hub-thread phase 4): the step stays open and unticked,
  // and the agent reads why, so it can reorder the steps.
  skip: 'Skipped for now',
}
const VERDICTS = ['pass', 'fail', 'problem']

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
  let b = input && typeof input === 'object' ? input : {}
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
  // A repeat is a press of the same step AS WORDED NOW (feat-agent-feed): an
  // unapplied press left over from a step list rewritten since must not
  // swallow a press of the new step at its number.
  const same = (e) => e.phase === phase && e.step === step && !e.appliedAt && (e.stepText === undefined || e.stepText === stepText)

  if (kind === 'problem') {
    if (!Object.hasOwn(PROBLEM_REASONS, String(b.reason))) return { ok: false, reason: `say what went wrong: one of ${Object.keys(PROBLEM_REASONS).join(', ')}` }
    if (b.text !== undefined && b.text !== null && typeof b.text !== 'string') return { ok: false, reason: 'what happened is text' }
    if (typeof b.text === 'string' && b.text.length > MAX_RESULT) return { ok: false, reason: `what happened is at most ${MAX_RESULT} characters` }
    if (t.kind === 'step' && script !== 0 && !t.step.scripts[script - 1]) return { ok: false, reason: `step ${step} has no script ${script}` }
  } else if (kind === 'sent') {
    if (t.kind !== 'step' || !t.step.message) return { ok: false, reason: `step ${step} has no message to send` }
    // With script off the page posts each blank as `blank:<Name>`; fill them here.
    if (typeof b.text !== 'string' || !b.text.trim()) {
      b = { ...b, text: t.step.message.body.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (all, name) => (typeof b[`blank:${name}`] === 'string' && b[`blank:${name}`].trim() ? b[`blank:${name}`].trim() : all)) }
    }
    if (typeof b.text !== 'string' || !b.text.trim()) return { ok: false, reason: 'say what was sent' }
    if (b.text.length > MAX_RESULT) return { ok: false, reason: `a message is at most ${MAX_RESULT} characters` }
    if (/\{\{[^{}]+\}\}/.test(b.text)) return { ok: false, reason: 'fill every blank before sending' }
    const prior = entries.find((e) => same(e) && e.kind === 'sent')
    if (prior) return { ok: true, store, entry: prior, repeat: true }
  } else if (kind === 'result') {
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
    script: kind === 'result' || kind === 'problem' ? script : 0,
    kind,
    ...(kind === 'problem' ? { reason: String(b.reason) } : {}),
    ...(typeof b.text === 'string' && b.text.trim() && kind !== 'done' && kind !== 'passed' ? { text: b.text.replace(/\r\n?/g, '\n') } : {}),
    stepText,
    at,
    appliedAt: null,
  }
  return { ok: true, store: { ...store, entries: [...entries, entry] }, entry }
}

// ── the wait (phase 7) ───────────────────────────────────────────────────────
//
// A run stopped at its steps waits on this store as it waits on a review
// (decision 15). Every press is held until the agent claims it; claiming is
// what the page shows as "read". The window decides which presses are this
// wait's: one sent before it began is never claimed by it.

/** Presses not yet claimed, as the window reads them (`code` is the id). Pure. */
function heldEntries(store) {
  return ((store && store.entries) || []).filter((e) => !e.claimedAt).map((e) => ({ code: e.id, at: e.at }))
}

/**
 * Claim the presses with these ids. Pure. Unlike a verdict, several presses in
 * one window choose nothing between them: each is a different step's, or a
 * later attempt at the same one, and all of them are read.
 */
function claimEntries(store, ids, { at }) {
  const want = new Set(ids)
  const claimed = []
  const entries = ((store && store.entries) || []).map((e) => {
    if (!want.has(e.id) || e.claimedAt) return e
    const c = { ...e, claimedAt: at }
    claimed.push(c)
    return c
  })
  return { store: { ...store, entries }, claimed }
}

/**
 * Record the agent's judgement of one press (decision 24): pass, fail or
 * problem, with one line of why, shown under it on the page. Pure.
 */
function judgeEntry(store, id, { verdict, why, at }) {
  const entries = (store && store.entries) || []
  const i = entries.findIndex((e) => e.id === id)
  if (i === -1) return { ok: false, reason: `no press has id ${id}` }
  if (!['result', 'problem', 'sent'].includes(entries[i].kind)) return { ok: false, reason: `a ${entries[i].kind} press is not judged` }
  if (!VERDICTS.includes(verdict)) return { ok: false, reason: `a verdict is one of ${VERDICTS.join(', ')}` }
  if (typeof why !== 'string' || !why.trim()) return { ok: false, reason: 'say why, in one line' }
  const next = entries.slice()
  next[i] = { ...entries[i], claimedAt: entries[i].claimedAt || at, verdict: { kind: verdict, why: oneLine(why).slice(0, MAX_WHY), at } }
  return { ok: true, store: { ...store, entries: next }, entry: next[i] }
}

/**
 * What a press is judged against: the good result its step or script names,
 * and the script that produced it. Null fields where the guide has none (the
 * step may have been done since). Pure.
 */
function expectedFor(guide, e) {
  const t = targetOf(guide, e.phase, e.step)
  if (!t) return { result: null, script: null }
  if (t.kind === 'proof') return { result: t.proof.expected || null, script: t.proof.command || null }
  const sc = e.script ? t.step.scripts[e.script - 1] : null
  return { result: sc ? sc.result : t.step.result, script: sc ? sc.body : null, waitingOn: t.step.waitingOn || null }
}

/** What `--claim-since` prints: each press, its step, what it is judged against. Pure. */
function formatClaimed(spec, claimed) {
  const out = [`spec-env steps: ${spec} — read ${claimed.length} ${claimed.length === 1 ? 'press' : 'presses'} from the page`]
  for (const e of claimed) {
    const where = e.step === 0 ? `phase ${e.phase} proof` : `phase ${e.phase} step ${e.step}${e.script ? ` script ${e.script}` : ''}`
    out.push('', `  ${e.id} · ${e.kind}${e.kind === 'problem' ? ` (${PROBLEM_REASONS[e.reason] || e.reason})` : ''} · ${where} · ${stamp(e.at)}`, `  step: ${e.stepText}`)
    if (e.expected && e.expected.result) out.push(`  a good result: ${e.expected.result}`)
    if (e.text) out.push('  sent:', ...e.text.split('\n').map((l) => `    ${l}`))
    if (['result', 'problem', 'sent'].includes(e.kind)) out.push(`  judge it: skitterspec spec-env steps ${spec} --judge ${e.id} --verdict pass|fail|problem --why "<one line>"`)
  }
  return out.join('\n') + '\n'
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
      // A ```text block is a message, not a script: the guide does not count it.
      scripts.push({ start: i, after: next, indent: /^[ \t]*/.exec(lines[i])[0], result: ['result', 'text'].includes(String(block.lang).toLowerCase()) })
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

// The record a press leaves under its step: a labelled bullet, the text as a
// ```result block (never a script), and the agent's judgement where there is one.
function writeResult(text, entry) {
  const lines = text.split('\n')
  const spot = resultSpot(lines, entry.step, entry.script, entry.stepText)
  if (!spot) return null
  const label =
    entry.kind === 'problem'
      ? `Problem from the page, ${stamp(entry.at)}: ${PROBLEM_REASONS[entry.reason] || entry.reason}`
      : entry.kind === 'sent'
        ? `Message sent, from the page, ${stamp(entry.at)}:`
        : `Sent from the page, ${stamp(entry.at)}:`
  const block = ['', `${spot.indent}- ${label}`]
  if (entry.text) {
    const f = fenceFor(entry.text)
    block.push('', `${spot.indent}${f}result`, ...entry.text.replace(/\n+$/, '').split('\n').map((l) => (l ? spot.indent + l : l)), `${spot.indent}${f}`)
  }
  if (entry.verdict) block.push('', `${spot.indent}- Judged ${entry.verdict.kind}: ${entry.verdict.why}`)
  lines.splice(spot.at, 0, ...block)
  return lines.join('\n')
}

/**
 * Tick every open step whose asked-for results have all passed. Returns the
 * files it wrote. A step that asks for no result is never ticked here: Done
 * is how a person says it happened.
 */
function tickPassedSteps(specDir, store, fileOf) {
  const manual = require('./manual.js')
  const passes = ((store && store.entries) || []).filter((e) => e.kind === 'result' && e.step > 0 && e.verdict && e.verdict.kind === 'pass')
  const written = []
  for (const phase of [...new Set(passes.map((e) => e.phase))]) {
    const name = fileOf(phase)
    if (!name) continue
    const file = path.join(specDir, name)
    let text
    try {
      text = manual.readPhaseText(file)
    } catch {
      continue
    }
    const steps = manual.guideSteps(text.split('\n'))
    let changed = false
    for (const n of [...new Set(passes.filter((e) => e.phase === phase).map((e) => e.step))]) {
      const s = steps[n - 1]
      if (!s || s.done) continue
      const asks = s.scripts.map((sc, k) => (sc.result !== null && !sc.replaced ? k + 1 : null)).filter((k) => k !== null)
      if (s.wantsResult) asks.push(0)
      if (!asks.length) continue
      const mine = passes.filter((e) => e.phase === phase && e.step === n)
      if (!asks.every((k) => mine.some((e) => e.script === k))) continue
      const last = mine[mine.length - 1]
      const next = tickStep(text, last)
      if (next !== null) {
        text = next
        changed = true
      }
    }
    if (changed) {
      fs.writeFileSync(file, text)
      written.push(file)
    }
  }
  return written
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
      text = file ? require('./manual.js').readPhaseText(file) : null
    } catch {}
    let next = null
    let why = null
    if (text === null) why = `phase ${e.phase} has no file`
    else if (e.kind === 'done') next = tickStep(text, e) ?? ((why = 'the step\'s words changed since it was pressed'), null)
    else if (e.kind === 'passed') next = tickPassed(text) ?? ((why = 'the phase has no Passed box'), null)
    else if (e.step === 0 && e.kind !== 'result') {
      // A PROBLEM WITH A PROOF is kept with its evidence; it sets no field.
      const rel = `evidence/phase-${e.phase}-${now.toISOString().slice(0, 10)}.txt`
      fs.mkdirSync(path.join(specDir, 'evidence'), { recursive: true })
      fs.appendFileSync(path.join(specDir, rel), `--- problem from the page ${e.at}: ${PROBLEM_REASONS[e.reason] || e.reason} ---\n${(e.text || '').replace(/\n*$/, '\n')}`)
      files.add(path.join(specDir, rel))
      next = text
    } else if (e.step === 0) {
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
  // A STEP THAT ASKS FOR A RESULT IS DONE WHEN ITS RESULTS PASS
  // (feat-turn-page). The page offers no Done on such a step, since Done
  // beside Send result was a way to skip the check, so a pass is what ticks
  // it: every script that asks for a result (or the step itself, with none)
  // holding a result the agent judged pass. Read across the whole store, not
  // only this run's entries, because the judgement often lands after the
  // result was written back. A step whose words changed is left unticked.
  const ticked = tickPassedSteps(specDir, store, fileOf)
  for (const f of ticked) files.add(f)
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
      : e.kind === 'problem'
        ? `Problem (${PROBLEM_REASONS[e.reason] || e.reason}): phase ${e.phase} ${e.step === 0 ? 'proof' : `step ${e.step}`}`
      : e.kind === 'sent'
        ? `Message sent: phase ${e.phase} step ${e.step}`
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
  PROBLEM_REASONS,
  VERDICTS,
  addStepEntry,
  heldEntries,
  claimEntries,
  expectedFor,
  formatClaimed,
  judgeEntry,
  waitingEntries,
  entriesFor,
  applySteps,
  formatSteps,
}
