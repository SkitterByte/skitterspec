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

const KINDS = Object.freeze(['question', 'review', 'step', 'stalled'])
// How long a tab bound to a spec may sit idle, its run still active and
// nothing owed, before that is called a stall (feat-run-stall-watchdog).
const STALL_IDLE_MS = 2 * 60 * 1000
const HOSTED_BUSY = new Set(['working', 'queued', 'waiting'])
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
 * Has this spec's run stopped early (feat-run-stall-watchdog)? The need, or
 * null. Pure.
 *
 *   hosted  the host's record of this spec's session, or null
 *   run     the run record (`readRun(...).record`), or null
 *   agents  the roster's entries holding this spec
 *   owed    whether anything else is waiting on the person
 *   held    whether the operator stopped it (feat-hub-run-controls)
 *
 * A HELD SPEC IS STOPPED ON PURPOSE (decision 7): it raises no need and no
 * automatic resume, whatever else reads as a stall.
 *
 * A HOSTED SESSION IS THE HOST'S WORD. `stalled` is what `afterTurn` recorded
 * once its one resume was spent (or is on its way); `failed` is a session
 * that could not start. Both are needs whatever else is owed.
 *
 * A CLI TAB IS NEVER RESUMED BY ANYONE BUT ITS PERSON (decision 4), so its
 * stall is a positive read of three things together: the run record is
 * active and has not handed back, nothing is owed, and a proven-live agent
 * bound to the spec has been idle for `STALL_IDLE_MS`.
 *
 * WHAT WOULD FOOL THIS: an agent whose process cannot be proven
 * (`cannot-tell`), an unreadable run record and a spec with no record all
 * read as no stall. A second tab working the same spec also reads as no
 * stall: somebody is on it.
 */
function stalledOf({ hosted = null, run = null, agents = [], owed = false, held = false }) {
  if (held) return null
  if (hosted && hosted.state === 'stalled') {
    return { source: 'hosted', since: (hosted.stall && hosted.stall.at) || null, reason: oneLine((hosted.stall && hosted.stall.reason) || 'the turn ended with phases left'), resuming: Boolean(hosted.stall && hosted.stall.resumed && !hosted.endedAt) }
  }
  if (hosted && hosted.state === 'failed') {
    return { source: 'hosted', since: hosted.endedAt || null, reason: oneLine(hosted.error || 'the session could not start'), failed: true }
  }
  if (hosted && HOSTED_BUSY.has(hosted.state)) return null
  if (owed) return null
  if (!run || run.active !== true) return null
  const { handedBack } = require('./run.js')
  if (handedBack(run)) return null
  const holders = (agents || []).filter((a) => a && a.state !== 'gone')
  if (holders.some((a) => a.state === 'working' || a.state === 'needs-you')) return null
  const idle = holders.find((a) => a.state === 'idle' && Number.isFinite(a.ageMs) && a.ageMs >= STALL_IDLE_MS)
  if (!idle) return null
  return { source: 'tab', since: idle.at || null, reason: 'the session went idle with phases left', session: idle.session, name: idle.name || null }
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
function needsOf({ spec, questions = null, gate = null, record = null, guide = null, steps = null, turn = null, stall = null }) {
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

  // `stall` is `{ hosted, run, agents }`, read by the caller. Whether
  // anything else is owed is known only here, so the rule is applied here.
  if (stall) {
    const stalled = stalledOf({ ...stall, owed: needs.some((n) => !n.done) })
    if (stalled) needs.push({ kind: 'stalled', id: 'stalled', ...stalled })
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
function readNeeds(dir, config, spec, { stall = undefined, hostState = null } = {}) {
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
    stall: stall === undefined ? readStall(dir, config, spec, { hostState }) : stall,
  })
  return { ...result, phase: spec.path ? currentPhase(spec.path) : null }
}

/**
 * What `stalledOf` reads, from disk: the host's record of the spec's session,
 * the run record, and the agents holding the spec. The roster costs a process
 * lookup, so it is read only when the run is active. Every read that fails
 * contributes nothing (rule 4): null is "no stall", never "stalled".
 *
 * `hostState` is the state dir of the host asking. A sandbox host keeps its
 * sessions under its own dir, so its `/needs` names it; without one this
 * reads the project's own host.
 */
function readStall(dir, config, spec, { hostState = null } = {}) {
  const fs = require('node:fs')
  const path = require('node:path')
  let hosted = null
  try {
    const { hostStateDir } = require('../host/command.js')
    const rec = JSON.parse(fs.readFileSync(path.join(hostState || hostStateDir(dir), 'sessions.json'), 'utf8'))
    hosted = rec && typeof rec === 'object' && rec[spec.folder] && typeof rec[spec.folder] === 'object' ? rec[spec.folder] : null
  } catch {
    hosted = null
  }
  let run = null
  try {
    const { readRun } = require('./run.js')
    const label = (config && config.registry && path.posix.dirname(config.registry)) || '.spec-env'
    const read = readRun(path.join(dir, label), spec.folder)
    run = read.corrupt ? null : read.record
  } catch {
    run = null
  }
  let agents = []
  if (run && run.active === true) {
    try {
      const roster = require('../host/roster.js').readRoster({ hubDir: require('../hub/server.js').hubStateDir(), project: dir })
      agents = roster.ok ? roster.agents.filter((a) => a.spec === spec.folder) : []
    } catch {
      agents = []
    }
  }
  // The operator's stop (feat-hub-run-controls): a hold on the hosted
  // session, on a tab holding the spec, or naming the spec. A hold that
  // cannot be read counts as held, which here is the quiet branch.
  let held = false
  try {
    const sessions = [hosted && hosted.sessionId, ...agents.map((a) => a && a.session)].filter(Boolean)
    held = require('./hold.js').holdsForSpec(require('../hub/server.js').hubStateDir(), { project: dir, spec: spec.folder, sessions }).length > 0
  } catch {
    held = false
  }
  return { hosted, run, agents, held }
}

/** The text a terminal reads. Pure. */
function formatNeeds(result) {
  const lines = []
  if (!result.needs.length) lines.push(`${result.spec} — nothing is waiting on you`)
  else lines.push(`${result.spec} — ${result.needs.length} waiting on you, oldest first`)
  for (const n of result.needs) {
    if (n.kind === 'question') lines.push(`  question  ${n.question.id}  ${n.question.text}`)
    else if (n.kind === 'stalled') lines.push(`  stopped early  ${n.reason}${n.source === 'tab' ? `  (${n.name || n.session})` : ''}`)
    else if (n.kind === 'review') lines.push(`  review    phase ${n.phase ?? '?'}${n.totals ? `  ${n.totals.files} files, +${n.totals.additions} −${n.totals.deletions}` : ''}`)
    else lines.push(`  step      ${n.id.slice(5)}  ${n.proof ? n.proof.hypothesis || 'Proof' : n.step.text}${n.done ? '  (marked done)' : ''}`)
  }
  for (const u of result.unreadable) lines.push(`  cannot tell: the ${u} could not be read`)
  return lines.join('\n')
}

module.exports = { KINDS, STALL_IDLE_MS, stalledOf, readStall, needsOf, readNeeds, formatNeeds, stepsOwed, stepsSince, currentPhase }
