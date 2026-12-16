'use strict'

/**
 * The auto review gate (feat-auto-review-gate): in an AUTONOMOUS run, a phase
 * is not committed over a blocking reviewer finding, or over a review that did
 * not run for the diff being committed.
 *
 * A supervised phase has a person as its gate (the verdict gate in review.js),
 * and nothing here touches it. An auto run has nobody reading each phase, so
 * an independent reviewer is the one thing standing between a phase and its
 * commit — and a skill instruction alone is a request. `review-gate.cjs` asks
 * `spec-env review gate --for-command`, which asks this.
 *
 * TWO RECORDS, kept apart on purpose:
 *
 *   - `gate` beside the checks (`.spec-env/reviews/<spec>.checks.json`): what
 *     the reviewers said about ONE diff, keyed by its hash. Rewritten on every
 *     reviewer run, which is right — it describes a diff, and a new diff is a
 *     new description.
 *   - `review` on the run record (`.spec-env/runs/<spec>.json`): the offers
 *     made and the bypasses taken, per phase. History, and it must outlive a
 *     re-render, so it cannot live in a file every render rewrites.
 *
 * Pure. `cli.js` reads and writes.
 */

const GATE_MODES = Object.freeze(['blocking', 'off'])
const DEFAULT_GATE = 'blocking'

// The states `autoGateState` answers. Only the three REFUSING states stop a
// commit; every other one lets it through.
const REFUSING = Object.freeze(['blocking', 'not-run', 'stale'])

// Reviewer outcomes that mean the diff was read. `cached` is a read of this
// same diff, reused. Anything else — failed, timeout, missing — is a review
// that did not happen, and here that is never a pass.
const RAN_STATES = Object.freeze(['findings', 'clean', 'cached'])

const UNREVIEWED_REASON = 'committed unreviewed — the reviewer did not run'

/**
 * The bypass for an unrun review, declared once per phase
 * (`.claude/rules/offered-unblocks.md`). It never covers a blocking finding:
 * a finding is a reviewer that DID read the diff and objected, and stepping
 * past that is a decision for the final page, not a button.
 */
function unreviewedOffer(spec) {
  return Object.freeze({
    kind: 'bypass',
    label: 'Commit this phase unreviewed',
    command: `skitterspec spec-env run unreviewed ${spec}`,
  })
}

/**
 * `auto.gate` as configured. Only a literal `"off"` turns it off: a typo
 * leaves the guard on rather than quietly disabling it. Pure.
 */
function gateModeOf(config) {
  const v = config && config.auto && config.auto.gate
  return v === 'off' ? 'off' : DEFAULT_GATE
}

/** Is any reviewer configured? A project with none has nothing to gate on. */
function hasReviewers(config) {
  return Boolean(config && config.review && Array.isArray(config.review.reviewers) && config.review.reviewers.length)
}

/**
 * What the reviewers said about one diff, as the gate reads it. Pure.
 *
 * `ran` is true only when EVERY configured reviewer read it. One that did not
 * run leaves the diff partly unreviewed, and a partial review is not the
 * review the gate asks for.
 */
function gateFrom({ diffHash, checks, outcomes }) {
  const list = Array.isArray(outcomes) ? outcomes : []
  const blocking = (Array.isArray(checks) ? checks : [])
    .filter((c) => c && c.level === 'flag')
    .map((c) => ({ file: c.file || null, line: c.line == null ? null : c.line, note: c.note || '', source: c.source || null }))
  return {
    diffHash: diffHash || null,
    blocking,
    ran: list.length > 0 && list.every((o) => o && RAN_STATES.includes(o.state)),
    outcomes: list.map((o) => ({ name: o.name, state: o.state, detail: o.detail == null ? null : o.detail })),
  }
}

/**
 * Does the auto gate apply to this spec right now? Pure. Returns a reason
 * when it does not, else null.
 *
 * Every "no" is SILENT and lets the commit through: these are the healthy
 * configurations (`.claude/rules/negative-checks.md`), and a refusal from any
 * of them would accuse a repo that is doing exactly what it chose.
 */
function inapplicable({ config, record, corrupt = false }) {
  if (!hasReviewers(config)) return 'no reviewers configured (review.reviewers)'
  if (corrupt) return 'the run record is not readable JSON'
  if (!record) return 'no run recorded'
  if (!record.active) return 'the run has ended'
  if (record.mode !== 'auto') return 'the run is supervised'
  const mode = GATE_MODES.includes(record.gate) ? record.gate : gateModeOf(config)
  if (mode === 'off') return 'auto.gate is off'
  return null
}

/** The phase being built: one past the last committed, or the start. Pure. */
function phaseOf(record) {
  const done = ((record && record.phases) || []).map((p) => p.n).filter(Number.isInteger)
  return done.length ? Math.max(...done) + 1 : (record && record.startPhase) || 1
}

function reviewOf(record) {
  const r = record && record.review && typeof record.review === 'object' ? record.review : {}
  return {
    offered: Array.isArray(r.offered) ? r.offered : [],
    bypasses: Array.isArray(r.bypasses) ? r.bypasses : [],
  }
}

/**
 * The auto gate's answer for a commit of the current diff. Pure.
 *
 *   off       — the gate does not apply (see `inapplicable`); allows
 *   clear     — reviewed, nothing blocking; allows
 *   bypassed  — the operator took the unreviewed offer for this diff; allows
 *   blocking  — a reviewer read this diff and raised an `error`; refuses
 *   not-run   — no review of this diff, or a reviewer that did not run; refuses
 *   stale     — the reviewed diff is not the diff being committed; refuses
 *
 * `currentHash` null is cannot-tell about the tree, and the gate cannot match
 * a review to an unknown diff — so it is `not-run`, the stop-and-ask branch.
 * Here the harmless direction is the one that does NOT commit (decision 7).
 */
function autoGateState({ config, record, corrupt = false, gate = null, currentHash = null, spec = null }) {
  const why = inapplicable({ config, record, corrupt })
  if (why) return { state: 'off', reason: why }
  const phase = phaseOf(record)
  const review = reviewOf(record)
  const offer = review.offered.includes(phase) ? null : unreviewedOffer(spec || record.spec || '<spec>')

  if (currentHash && review.bypasses.some((b) => b && b.phase === phase && b.diffHash === currentHash)) {
    return { state: 'bypassed', reason: `phase ${phase} was committed unreviewed, by the operator's choice`, phase }
  }
  if (!gate || !gate.diffHash) {
    return { state: 'not-run', reason: 'the reviewers have not run on this diff', phase, ...(offer ? { offer } : {}) }
  }
  if (!currentHash || gate.diffHash !== currentHash) {
    return {
      state: 'stale',
      reason: currentHash ? 'the diff has changed since it was reviewed — render it again' : 'cannot read the diff being committed',
      phase,
    }
  }
  if (!gate.ran) {
    const down = (gate.outcomes || []).filter((o) => !RAN_STATES.includes(o.state)).map((o) => `${o.name}: ${o.state}${o.detail ? ` — ${o.detail}` : ''}`)
    return { state: 'not-run', reason: `reviewer did not run (${down.join('; ') || 'no outcome'})`, phase, ...(offer ? { offer } : {}) }
  }
  if (gate.blocking.length) {
    return { state: 'blocking', reason: `${gate.blocking.length} blocking finding(s) on this diff`, phase, blocking: gate.blocking }
  }
  return { state: 'clear', reason: 'reviewed, nothing blocking', phase }
}

const refuses = (judged) => Boolean(judged && REFUSING.includes(judged.state))

/** Spend the offer for this phase (`--offered`). Pure; idempotent. */
function markOffered(record, { phase }) {
  const review = reviewOf(record)
  if (review.offered.includes(phase)) return { record, marked: false }
  return { record: { ...record, review: { ...review, offered: [...review.offered, phase] } }, marked: true }
}

/**
 * Take the bypass: record that this phase's diff is committed unreviewed.
 * Pure. Refuses unless the gate's own answer is `not-run` — it is the way past
 * an absent review, never past a finding or a stale one.
 */
function recordBypass(record, { judged, currentHash, at, reason = UNREVIEWED_REASON }) {
  if (!judged || judged.state !== 'not-run') {
    return { ok: false, reason: `the gate is ${judged ? judged.state : 'unknown'} — only an unrun review can be committed unreviewed` }
  }
  if (!currentHash) return { ok: false, reason: 'cannot read the diff being committed, so nothing can be bound to it' }
  const review = reviewOf(record)
  const phase = judged.phase
  const offered = review.offered.includes(phase) ? review.offered : [...review.offered, phase]
  const bypasses = review.bypasses.filter((b) => b.phase !== phase).concat({ phase, diffHash: currentHash, at, reason })
  return { ok: true, record: { ...record, review: { ...review, offered, bypasses } } }
}

/**
 * The `review` a committed phase records on the run: `{ outcome, rounds }`.
 * Pure.
 *
 * Judged from the reviewers' last reading and the bypasses, NOT from the tree:
 * it is asked after the commit, when the working diff is empty and a hash
 * comparison would call every phase stale.
 *
 *   unreviewed — the gate did not apply (no reviewer, gate off, no auto run)
 *   bypassed   — committed past an unrun review, by the operator
 *   clean      — reviewed, nothing blocking
 *   flagged    — a blocking finding was standing (reachable only past a
 *                cannot-tell commit the gate let through)
 *   not-run    — no reviewer reading for this phase
 *
 * `rounds` is how many reviews the phase took, counted by the loop; absent,
 * a reviewed phase took one and an unreviewed one none.
 */
function phaseReview({ config, record, corrupt = false, gate = null, phase, rounds = null }) {
  let outcome
  if (inapplicable({ config, record, corrupt })) outcome = 'unreviewed'
  else if (reviewOf(record).bypasses.some((b) => b && b.phase === phase)) outcome = 'bypassed'
  else if (!gate || !gate.diffHash || !gate.ran) outcome = 'not-run'
  else if ((gate.blocking || []).length) outcome = 'flagged'
  else outcome = 'clean'
  const n = Number(rounds)
  const given = rounds !== null && rounds !== undefined && rounds !== '' && Number.isInteger(n) && n >= 0
  const r = given ? n : outcome === 'unreviewed' || outcome === 'bypassed' || outcome === 'not-run' ? 0 : 1
  return { outcome, rounds: r }
}

module.exports = {
  GATE_MODES,
  DEFAULT_GATE,
  REFUSING,
  RAN_STATES,
  UNREVIEWED_REASON,
  unreviewedOffer,
  gateModeOf,
  hasReviewers,
  gateFrom,
  inapplicable,
  phaseOf,
  autoGateState,
  refuses,
  markOffered,
  recordBypass,
  phaseReview,
}
