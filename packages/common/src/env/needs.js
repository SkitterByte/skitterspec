'use strict'

/**
 * What a spec needs from a person right now (feat-agent-feed phase 1): its
 * open questions, a review waiting on a verdict, and the manual steps it has
 * stopped at, as one list, oldest first.
 *
 * NEEDS ARE READ, NEVER COPIED (decision 2). Each comes from the store the
 * spec page already reads and answers into: the question store, the review
 * gate and the steps store. The agent page draws them and posts its answers
 * to the same routes, so a terminal and a page never disagree.
 *
 * WHAT WOULD FOOL THIS: a store that will not parse. It is reported in
 * `unreadable`, by name, and contributes nothing, so a broken store reads as
 * "cannot tell", never as "nothing is needed" (`.claude/rules/negative-checks.md`
 * rule 4). A spec whose phase files cannot be read is reported the same way.
 */

const KINDS = Object.freeze(['question', 'review', 'step'])
const oneLine = (t) => String(t ?? '').replace(/\s+/g, ' ').trim()

/**
 * The steps a person owes now: the open steps (and open proof) of each phase
 * that is in progress and has built every task. Steps in a later phase are
 * listed on the spec page but are not this agent's need yet. Pure.
 */
function stepsOwed(guide) {
  return (guide || []).filter((p) => p.inProgress && p.tasksOpen === 0 && (p.steps.length || p.proof))
}

/** When the turn says the steps were first owed, or null. Pure. */
function stepsSince(turn) {
  const items = turn && Array.isArray(turn.items) ? turn.items : []
  const at = items.filter((i) => i && i.type === 'steps' && typeof i.since === 'string').map((i) => i.since).sort()
  return at[0] || null
}

/**
 * The needs, oldest first. Pure over what was read:
 *
 *   questions  `{ store, corrupt }` from `ask.readQuestions`
 *   gate       `gateState(...)`: `{ state, gate }`
 *   record     `readRenderRecord(...)`: the diff's counts at the last render
 *   guide      `manual.guide(specDir)`, or null when it could not be read
 *   steps      `{ store, corrupt }` from `steps.readSteps`
 *   turn       the posted turn, or null
 *
 * Each need has a stable `id` (`q:<id>`, `review`, `step:<phase>.<step>`) so a
 * page can keep one need's fragment while another is answered.
 */
function needsOf({ spec, questions = null, gate = null, record = null, guide = null, steps = null, turn = null }) {
  const { entriesFor } = require('./steps.js')
  const needs = []
  const unreadable = []

  if (questions && questions.corrupt) unreadable.push('questions')
  else if (questions && questions.store) {
    for (const q of questions.store.questions || []) {
      if (q.answer) continue
      needs.push({ kind: 'question', id: `q:${q.id}`, since: q.askedAt || null, question: q })
    }
  }

  if (gate && gate.state === 'armed' && gate.gate) {
    needs.push({
      kind: 'review',
      id: 'review',
      since: gate.gate.armedAt || null,
      phase: gate.gate.phase === undefined ? null : gate.gate.phase,
      totals: (record && record.totals) || null,
    })
  } else if (gate && gate.state === 'unknown' && /not readable/.test(String(gate.reason || ''))) {
    unreadable.push('review gate')
  }

  if (guide === null) unreadable.push('phase files')
  else {
    const since = stepsSince(turn)
    const corrupt = Boolean(steps && steps.corrupt)
    if (corrupt) unreadable.push('steps')
    for (const p of stepsOwed(guide)) {
      const phase = { n: p.n, title: p.title, file: p.file }
      const list = [...p.steps.map((s) => ({ n: s.n, s })), ...(p.proof ? [{ n: 0, proof: p.proof }] : [])]
      for (const x of list) {
        // A PRESS BELONGS TO THE WORDS IT WAS SENT AGAINST. Presses are
        // keyed by phase and step number, so a step list rewritten under them
        // would inherit an old Done and hide its buttons. `steps --apply`
        // already refuses a press whose step has changed; this reads the
        // same way. A press with no recorded words cannot be matched, and is
        // left out: the harmless way to be wrong is a button shown again.
        const words = x.proof ? oneLine(x.proof.hypothesis || 'Proof') : x.s.text
        const entries = corrupt || !steps ? [] : entriesFor(steps.store, p.n, x.n).filter((e) => e.stepText === words)
        needs.push({
          kind: 'step',
          id: `step:${p.n}.${x.n === 0 ? 'P' : x.n}`,
          since,
          phase,
          step: x.s || null,
          proof: x.proof || null,
          entries,
          done: entries.some((e) => e.kind === 'done' || e.kind === 'passed'),
        })
      }
    }
  }

  // Oldest first; a need with no time goes last, in the order it was read,
  // so the steps of one phase keep their numbering.
  const order = needs.map((n, i) => ({ n, i }))
  order.sort((a, b) => {
    if (a.n.since && b.n.since) return a.n.since.localeCompare(b.n.since) || a.i - b.i
    if (a.n.since) return -1
    if (b.n.since) return 1
    return a.i - b.i
  })
  return { spec, needs: order.map((x) => x.n), unreadable }
}

/**
 * The phase a spec is on: the first marked in progress, else the first not
 * done, as `{ n, title }`; null when nothing can be read or all are done.
 */
function currentPhase(specDir) {
  const fs = require('node:fs')
  const path = require('node:path')
  const { parsePhase, phaseIsDone, phaseIsCancelled } = require('./resolve.js')
  let names
  try {
    names = fs.readdirSync(specDir).filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md').sort()
  } catch {
    return null
  }
  let first = null
  for (const name of names) {
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      return null
    }
    if (phaseIsDone(text) || phaseIsCancelled(text)) continue
    const parsed = parsePhase(text, name)
    const phase = { n: Number(name.slice(0, 2)), title: parsed ? parsed.title : '' }
    if (/^#\s.*🔄\s*$/mu.test(text) || /^>.*\*\*Status:\*\*\s*in progress/im.test(text)) return phase
    if (!first) first = phase
  }
  return first
}

/**
 * Read a resolved spec's needs from disk. `dir` is the primary checkout,
 * `spec` as `resolveSpecWithWorktree` gives it, `config` the env config.
 */
function readNeeds(dir, config, spec) {
  const review = require('./review.js')
  const ask = require('./ask.js')
  const stepsMod = require('./steps.js')
  const manual = require('./manual.js')
  const { readTurn } = require('./turn.js')
  const out = review.reviewOutPath(dir, spec.folder, null)
  const required = !(config && config.review && config.review.required === false)
  const g = review.readGate(out, spec.folder)
  const t = readTurn(out, spec.folder)
  const result = needsOf({
    spec: spec.folder,
    questions: ask.readQuestions(out, spec.folder),
    gate: review.gateState({ ...g, required }),
    record: review.readRenderRecord(out, spec.folder),
    guide: spec.path ? manual.guide(spec.path) : null,
    steps: stepsMod.readSteps(out, spec.folder),
    turn: t.corrupt ? null : t.store,
  })
  return { ...result, phase: spec.path ? currentPhase(spec.path) : null }
}

/** The text a terminal reads. Pure. */
function formatNeeds(result) {
  const lines = []
  if (!result.needs.length) lines.push(`${result.spec} — nothing is waiting on you`)
  else lines.push(`${result.spec} — ${result.needs.length} waiting on you, oldest first`)
  for (const n of result.needs) {
    if (n.kind === 'question') lines.push(`  question  ${n.question.id}  ${n.question.text}`)
    else if (n.kind === 'review') lines.push(`  review    phase ${n.phase ?? '?'}${n.totals ? `  ${n.totals.files} files, +${n.totals.additions} −${n.totals.deletions}` : ''}`)
    else lines.push(`  step      ${n.id.slice(5)}  ${n.proof ? n.proof.hypothesis || 'Proof' : n.step.text}${n.done ? '  (marked done)' : ''}`)
  }
  for (const u of result.unreadable) lines.push(`  cannot tell: the ${u} could not be read`)
  return lines.join('\n')
}

module.exports = { KINDS, needsOf, readNeeds, formatNeeds, stepsOwed, stepsSince, currentPhase }
