'use strict'

const crypto = require('node:crypto')

/**
 * Disposition enumeration for `spec-env disposition` — the input to
 * /spec-complete's PR-mode guard.
 *
 * Once a PR is ready, anyone can merge from the host's UI and the tracker
 * closes the ticket, so readying it is the last moment skitterspec is
 * guaranteed to be standing there. Before that happens, every loose end is
 * ENUMERATED here and DISPOSED by the operator in the skill (tick with
 * evidence · spin off as a linked ticket · drop with a recorded reason).
 * Enumeration is automatic; deciding is human — the same split the review
 * marks use, and like them this is information: nothing here refuses, counts
 * toward a gate, or exits non-zero.
 *
 * Pure: the caller reads the files and hands them over, so every shape is
 * unit-testable with no filesystem.
 *
 * REVIEWER FINDINGS (feat-review-stopgap). When the caller ran the project's
 * reviewers over the branch and hands their result over as `reviewers`, an
 * open `flag` check (severity ERROR) is a loose end like an unticked task: it
 * keeps the PR from going ready until the operator disposes it. This is the
 * one place a finding asks for an answer — not a commit gate, which
 * `judgeVerdict` still never makes of one, but the last seam before anyone can
 * merge. `confirm` checks are listed as notes and ask for nothing.
 *
 * A reviewer that FAILED, TIMED OUT or went MISSING is a loose end too: the
 * operator configured a judge and did not get one, so silence here would read
 * as a clean review. No reviewers configured is the opposite case — a project
 * that never opted in — and adds nothing (`.claude/rules/negative-checks.md`).
 *
 * WHAT WOULD FOOL THIS: a finding is matched to its `Finding disposed:` line by
 * an id hashed from source, file and message. A reviewer that rewords the same
 * finding on a re-run mints a new id, so a disposed finding can come back.
 * That direction asks the operator again, which is the harmless one.
 *
 * @param {object} input { overview, phases: [{ file, content }], reviewers? }
 *   reviewers — { checks: [{ level, file, line, note, source }], outcomes:
 *               [{ name, state, detail }] }, or null when none ran
 * @returns {object} { tasks, phases, followUps, findings, notes,
 *   reviewerProblems, clean }
 *   tasks     — unticked `- [ ]` items, per phase file, with line numbers
 *   phases    — phase-index rows whose status is not ✅ or ➖
 *   followUps — Changelog `Follow-up surfaced:` lines (all of them: whether a
 *               spec was later written for one is not knowable from this file,
 *               so the operator reads the list rather than trusting a guess)
 *   clean     — nothing enumerated; the guard has nothing to ask about
 */
function collectDisposition(input) {
  const overview = (input && input.overview) || ''
  const phaseFiles = (input && Array.isArray(input.phases)) ? input.phases : []

  const tasks = []
  for (const { file, content } of phaseFiles) {
    const lines = String(content || '').split('\n')
    lines.forEach((line, i) => {
      const m = line.match(/^\s*- \[ \] (.+)$/)
      if (m) tasks.push({ file, line: i + 1, text: m[1].trim() })
    })
  }

  // Phase-index rows: | <n> | <title> | <status> | [<file>](<file>) | — only
  // rows whose status cell is not ✅. The index is the overview's summary of
  // the phase files, so a row here and no unticked tasks usually means the
  // index lagged; both are listed and the operator reconciles.
  const phases = []
  for (const line of overview.split('\n')) {
    const m = line.match(/^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*([^|]+?)\s*\|\s*\[([^\]]+)\]/)
    // A ➖ row was cancelled on purpose — a disposition already made.
    if (m && !m[3].includes('✅') && !m[3].includes('➖')) {
      phases.push({ n: Number(m[1]), title: m[2], status: m[3].trim(), file: m[4] })
    }
  }

  const followUps = []
  for (const line of overview.split('\n')) {
    const m = line.match(/Follow-up surfaced:\s*(.+)$/)
    if (m) followUps.push({ text: m[1].trim() })
  }

  const disposed = new Set()
  for (const line of overview.split('\n')) {
    const m = line.match(/Finding disposed:\s*([0-9a-f]{8})\b/)
    if (m) disposed.add(m[1])
  }

  const reviewers = input && input.reviewers
  const findings = []
  const notes = []
  const reviewerProblems = []
  if (reviewers) {
    for (const c of reviewers.checks || []) {
      const item = { id: findingId(c), source: c.source || null, file: c.file || null, line: c.line == null ? null : c.line, note: c.note || '' }
      if (c.level === 'flag') {
        if (!disposed.has(item.id)) findings.push(item)
      } else {
        notes.push(item)
      }
    }
    for (const o of reviewers.outcomes || []) {
      if (PROBLEM_STATES.includes(o.state)) reviewerProblems.push({ name: o.name || null, state: o.state, detail: o.detail || null })
    }
  }

  const clean = !tasks.length && !phases.length && !followUps.length && !findings.length && !reviewerProblems.length
  return { tasks, phases, followUps, findings, notes, reviewerProblems, clean }
}

// The outcomes that mean "no review happened", as opposed to `findings`,
// `clean` and `cached`, which all mean one did.
const PROBLEM_STATES = ['failed', 'timeout', 'missing']

/**
 * A finding's id: eight hex characters from its source, file and message.
 * Pure. Line numbers are left out deliberately — they move with every edit
 * above the finding, and an id that changed on each re-run could never be
 * disposed.
 */
function findingId(check) {
  const h = crypto.createHash('sha256')
  h.update(String((check && check.source) || ''))
  h.update('\0')
  h.update(String((check && check.file) || ''))
  h.update('\0')
  h.update(String((check && check.note) || '').trim())
  return h.digest('hex').slice(0, 8)
}

module.exports = { collectDisposition, findingId, PROBLEM_STATES }
