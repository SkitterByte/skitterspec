'use strict'

/**
 * What is in flight here — the rows behind `skitterspec status`, and the detail
 * `spec-env status` prints beside each provisioned spec.
 *
 * Each spec is read in ITS OWN worktree (`readSpecState`), where the bucket and
 * the phase files are truthful, and again in the checkout the command was run
 * from, so the output can say when the two disagree. Offline by construction:
 * nothing here asks a tracker — the board's view is `spec-sync list` and
 * `spec-sync board` (Decision 7).
 *
 * Pure but for the injected reader, so the command layer is testable without a
 * worktree.
 */

const path = require('node:path')

const { readSpecState } = require('./specstate.js')
const { progressText } = require('./phases.js')
const { actionText } = require('./nextaction.js')

/**
 * @param {object} a
 *   - `dir`          the checkout the command was run from
 *   - `provisioned`  `[{ folder, wt, project, specless }]`, from the worktree
 *                    list — `project` is the project folder inside `wt`, the
 *                    same path unless the project sits in a subfolder
 *   - `read`         `readSpecState`, injectable
 */
function collectInFlight({ dir, provisioned, read = readSpecState }) {
  return provisioned.map(({ folder, wt, project, specless }) => {
    const at = project || wt
    // A `/no-spec` record has a branch and no document BY DESIGN (Decision 6).
    // It is listed, and never read, so it can never be called unknown.
    if (specless) return { spec: folder, worktree: at, specless: true }
    const there = read(at, folder)
    const here = read(dir, folder)
    return {
      spec: folder,
      worktree: at,
      specless: false,
      ...there,
      // Where this checkout files it: a bucket, or null when it is not on this
      // branch at all (a spec authored and started without landing here).
      here: here.found ? here.bucket : null,
    }
  })
}

// The one-line detail for a row. Every part is optional except the bucket: a
// `pull`-era spec carries no Status or Developer, and that is the normal shape.
function detailOf(row) {
  if (row.specless) return '(no spec)'
  if (!row.found) return `status unknown — ${row.reason}`
  const parts = [row.bucket]
  if (row.phasesTotal !== null) {
    parts.push(progressText({ done: row.phasesDone, total: row.phasesTotal, current: row.currentPhase, cancelled: row.phasesCancelled }))
  }
  if (row.status) parts.push(row.status)
  if (row.developer) parts.push(row.developer)
  if (row.productMismatch) parts.push(`Product: header says ${row.productMismatch}, folder says ${row.product}`)
  return parts.join(' · ')
}

// Rows whose bucket here differs from the bucket in their own worktree — the
// confusion the closing line explains. A positive signal: both reads found the
// spec and named different buckets, or the worktree found it and this checkout
// does not have it at all. An unreadable worktree copy is never counted.
function disagreeing(rows) {
  return rows.filter((r) => !r.specless && r.found && r.here !== r.bucket)
}

// A worktree outlives its spec when a teardown was declined, so a provisioned
// spec is not necessarily in flight. Finished is the positive signal — the
// worktree's own copy sits in `complete/` or `cancelled/` — and everything else,
// an unreadable copy included, is counted as in flight and still listed.
const FINISHED = new Set(['complete', 'cancelled'])
const isInFlight = (r) => !r.specless && !(r.found && FINISHED.has(r.bucket))

function formatInFlight(rows, { dir }) {
  if (!rows.length) return 'no specs in flight\n'
  // A product's code leads each row only when the rows span two or more
  // products; a single-product (or unconfigured) project prints as before.
  const codes = new Set(rows.map((r) => r.code).filter(Boolean))
  const tag = (r) => (codes.size > 1 ? `${(r.code || '---').padEnd(3)}  ` : '')
  const width = Math.max(...rows.map((r) => r.spec.length))
  const live = rows.filter(isInFlight).length
  const out = [live ? `${live} spec${live === 1 ? '' : 's'} in flight` : 'no specs in flight']
  const row = (r, indent) => {
    out.push(`${indent}${tag(r)}${r.spec.padEnd(width)}  ${detailOf(r)}`)
    out.push(`${indent}  ${path.relative(dir, r.worktree) || r.worktree}`)
    if (r.next) out.push(`${indent}  next: ${actionText(r.next)}`)
  }
  // Members are listed under their epic, read off each spec's own copy; a spec
  // in no epic — the common case — prints exactly as it always has.
  const byProduct = (a, b) => (codes.size > 1 ? String(a.code || '~').localeCompare(String(b.code || '~')) : 0)
  for (const r of rows.filter((x) => !x.epic).sort(byProduct)) row(r, '  ')
  const epics = [...new Set(rows.map((r) => r.epic).filter(Boolean))].sort()
  for (const epic of epics) {
    out.push(`  ${epic}`)
    for (const r of rows.filter((x) => x.epic === epic)) row(r, '    ')
  }
  // SAID ONLY WHEN TRUE. On an idle repo, or one whose worktrees all agree with
  // this checkout, the line would explain a discrepancy that is not there.
  const off = disagreeing(rows)
  if (off.length) {
    const n = off.length
    out.push('', `On this branch ${n} of these ${n === 1 ? 'reads' : 'read'} differently — a spec's bucket moves on its own branch.`)
  }
  return out.join('\n') + '\n'
}

/* --------------------------------------------------------------------------
 * The board (feat-spec-board): every row in exactly one of five groups
 * ------------------------------------------------------------------------ */

const GROUPS = Object.freeze([
  { key: 'needsYou', heading: 'Needs you' },
  { key: 'running', heading: 'Running' },
  { key: 'parked', heading: 'Parked' },
  { key: 'done', heading: 'Done today' },
  { key: 'backlog', heading: 'Backlog' },
])

const NEEDS_YOU = new Set(['claim', 'verdict', 'complete', 'next', 'ask', 'due', 'idle', 'cannot-tell', 'stalled'])
const RUNNING = new Set(['building', 'reading'])
const PARKED = new Set(['held', 'parked'])
const BACKLOG = new Set(['start', 'blocked'])

/**
 * Which group a row belongs to (Decision 4; regrouped in feat-hub-restyle,
 * decision 5). Pure, and total: every row lands in exactly one.
 *
 * ANYTHING UNRECOGNISED IS "NEEDS YOU". A row whose copy could not be read, or
 * whose verb this table does not know, is listed where a person looks first —
 * leaving it out would read as "nothing there" (Decision 5). A `/no-spec`
 * worktree has no document to read by design, and is work under way.
 */
function groupOf(row) {
  if (row.specless) return 'running'
  if (row.found && FINISHED.has(row.bucket)) return 'done'
  const verb = row.next && row.next.verb
  if (verb === 'done') return 'done'
  if (RUNNING.has(verb)) return 'running'
  if (PARKED.has(verb)) return 'parked'
  if (BACKLOG.has(verb)) return 'backlog'
  return 'needsYou'
}

/**
 * The action types (feat-hub-restyle, decision 5): what a Needs you row asks
 * of the reader, so a page draws it without mapping verbs itself. `question`
 * and `steps` are reserved for verbs that do not exist yet
 * (feat-spec-page-questions). `ask` is the engine's "has this wait ended?",
 * a Check, never a Question.
 */
const ACTION_TYPES = Object.freeze(['question', 'review', 'steps', 'pickup', 'continue', 'complete', 'check', 'look'])
const TYPE_OF = Object.freeze({ answer: 'question', steps: 'steps', verdict: 'review', claim: 'pickup', next: 'continue', complete: 'complete', due: 'check', ask: 'check' })

/**
 * A Needs you row's action type; null for a row in any other group.
 * Anything this table does not name, an unreadable copy included, is `look`:
 * skitterspec could not say what it wants, so a person should look.
 */
function actionTypeOf(row) {
  if (groupOf(row) !== 'needsYou') return null
  const verb = row.next && row.next.verb
  return TYPE_OF[verb] || 'look'
}

// One argument for a POSIX shell: as it is when it is plainly safe, else in
// single quotes with any single quote closed, escaped and reopened.
function shellArg(s) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`
}

/**
 * The whole line that starts an agent on this row (feat-hub-restyle, phase
 * 3): the folder, `claude`, and the slash command as its first prompt.
 *
 * `command` is the row's own slash command, read BEFORE the board strips
 * another project's (board.js, Decision 7): this line opens a new session in
 * that project, so it is advice any tab can take.
 *
 * It starts in the spec's worktree where there is one, because a bare
 * `/spec-next` there resolves to that spec; in the primary checkout it would
 * refuse as soon as two specs are provisioned. A backlog spec has no
 * worktree yet and starts from the project.
 *
 * Null where there is nothing to start: a finished spec, a backlog spec that
 * is blocked, or no folder known to start in.
 */
function startLine(row, { repo = null, command = null } = {}) {
  const verb = row.next && row.next.verb
  if (verb === 'done' || verb === 'blocked') return null
  if (row.found && FINISHED.has(row.bucket)) return null
  const dir = verb === 'start' ? repo || null : row.worktree || repo
  if (!dir) return null
  let slash = command
  if (verb === 'due' || verb === 'ask') slash = `/spec-resume ${row.spec} <what happened>`
  else if (!slash && !row.specless) slash = verb === 'start' ? `/spec-start ${row.spec}` : `/spec-resume ${row.spec}`
  return `cd ${shellArg(dir)} && claude${slash ? ` ${shellArg(slash)}` : ''}`
}

const sentenceCase = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const ending = (s) => (/[.?!]$/.test(s) ? s : `${s}.`)

/**
 * The row in plain words (feat-hub-restyle, decision 9): a sentence a card
 * carries in place of the board's shorthand ("7 of 7 ✅ · clean"). The
 * terminal board keeps `boardText`; this is for a page.
 */
function sentenceOf(row) {
  if (row.specless) return 'Work with no spec, in its own worktree.'
  if (row.found && FINISHED.has(row.bucket)) return row.bucket === 'cancelled' ? 'Cancelled today.' : 'Finished today.'
  const n = row.next
  if (!n) return ending(`Cannot tell: ${row.reason || 'its copy could not be read'}`)
  const m = /phase (\d+) of (\d+)/.exec(n.state || '')
  const phase = m ? `Phase ${m[1]} of ${m[2]}` : /^one pass/.test(n.state || '') ? 'The work' : 'The phase'
  const why = n.why ? ` ${ending(sentenceCase(n.why))}` : ''
  switch (n.verb) {
    case 'answer':
      return /^asked: /.test(n.why || '') ? ending(`A question waits for you: ${n.why.replace(/^asked: /, '')}`) : ending(sentenceCase(n.why || 'Questions wait for you'))
    case 'verdict':
      return `${phase} is built and waits for your verdict.`
    case 'steps':
      return `${phase} waits on steps only you can do.`
    case 'claim':
      return /passes waiting/.test(n.state || '') ? 'Verdicts are waiting to be picked up.' : 'A verdict is waiting to be picked up.'
    case 'complete':
      return 'Every phase is done.'
    case 'next':
      return `${phase} is ready to build.${n.why && /cannot tell/.test(n.why) ? why : ''}`
    case 'due':
      return ending(`Its wait should be over: ${n.why.replace(/^due: /, '')}`)
    case 'ask':
      return ending(sentenceCase(n.why.replace(/^ask: /, '')))
    case 'idle':
      return 'It has no phases to build yet.'
    case 'reading':
      return 'Reading your answer.'
    case 'unread':
      return 'Answer not picked up.'
    case 'stalled':
      return ending(`Its run stopped early: ${n.why || 'no reason recorded'}`)
    case 'building':
      return n.why === 'autonomous run in progress' ? `${phase} is being built by an autonomous run.` : `${phase} is being built.`
    case 'held':
    case 'parked':
    case 'blocked':
      return ending(sentenceCase(n.why || 'Waiting'))
    case 'start':
      return `Ready to start.${why}`
    case 'done':
      return 'Finished today.'
    case 'cannot-tell':
      return ending(`Cannot tell: ${n.why || 'skitterspec could not read it'}`)
    default:
      return ending(`Skitterspec does not know "${n.verb}"; look at it`)
  }
}

// What a board row says after its name: the state, then the action in words.
function boardText(row) {
  if (row.specless) return '(no spec)'
  if (!row.next) return row.found ? row.bucket : `cannot tell — ${row.reason || 'its copy could not be read'}`
  const words = actionText(row.next)
  const state = row.next.verb === 'cannot-tell' ? null : row.next.state
  return [state, words === '—' ? null : words].filter(Boolean).join(' · ')
}

/** The rows split into the five groups, in board order, as data. */
function boardGroups(rows) {
  const groups = Object.fromEntries(GROUPS.map((g) => [g.key, []]))
  for (const r of rows) groups[groupOf(r)].push(r)
  return groups
}

/**
 * The board as text: a heading per group that has rows, empty ones omitted.
 * Under Needs you, the rows that cannot be told sit beneath their own
 * sub-line, so a reader can tell "act on this" from "look at this".
 * `prefixOf(row)` leads each row when given — the project, across projects.
 */
function formatBoard(rows, { prefixOf = null } = {}) {
  if (!rows.length) return 'no specs in flight\n'
  const groups = boardGroups(rows)
  const prefix = (r) => (prefixOf ? `${prefixOf(r)}  ` : '')
  const pw = prefixOf ? Math.max(...rows.map((r) => prefix(r).length)) : 0
  const width = Math.max(...rows.map((r) => r.spec.length))
  const line = (r, indent) => `${indent}${prefix(r).padEnd(pw)}${r.spec.padEnd(width)}  ${boardText(r)}`
  const out = []
  for (const g of GROUPS) {
    const list = groups[g.key]
    if (!list.length) continue
    out.push(g.heading)
    const unknown = (r) => !r.specless && (!r.next || r.next.verb === 'cannot-tell') && !(r.found && FINISHED.has(r.bucket))
    const sure = g.key === 'needsYou' ? list.filter((r) => !unknown(r)) : list
    for (const r of sure) out.push(line(r, '  '))
    if (g.key === 'needsYou') {
      const told = list.filter(unknown)
      if (told.length) {
        out.push('  cannot tell')
        for (const r of told) out.push(line(r, '    '))
      }
    }
  }
  return out.join('\n') + '\n'
}

module.exports = { collectInFlight, detailOf, disagreeing, formatInFlight, isInFlight, groupOf, actionTypeOf, startLine, sentenceOf, shellArg, boardGroups, boardText, formatBoard, GROUPS, ACTION_TYPES }
