'use strict'

/**
 * The board across projects (feat-spec-board, phase 2): every spec in flight
 * in each project in scope, each row led by its project, plus the specs
 * finished today. Pure — the CLI discovers the projects (the tada digest's
 * discovery, so the two cannot disagree about which exist) and reads each
 * one's rows; this file only assembles and words them.
 */

const { boardGroups, boardText, formatBoard, isInFlight, actionTypeOf, startLine, sentenceOf } = require('./inflight.js')

/**
 * @param {object} a
 *   - `projects` `[{ name, repo, here, rows | null, reason, done }]` — `rows`
 *                are that project's `inFlightRows`, null when they could not
 *                be read (with `reason`); `done` names the specs completed
 *                or cancelled there today
 * @returns {{ rows, cannotTell: [{ project, reason }] }}
 *
 * OTHER PROJECTS' ROWS CARRY NO COMMAND (Decision 7). A session acts on its own
 * project, so a `/spec-next` printed for another one would be advice this tab
 * cannot take; the action stays, as words. Its `start` line is kept, because
 * that opens a new session IN that project, which any tab can do
 * (feat-hub-restyle, phase 3).
 *
 * AN UNREADABLE PROJECT IS NAMED, NEVER EMPTY. A checkout or config that
 * cannot be read says nothing about whether specs are in flight there, so it
 * is listed under `cannotTell` and contributes no rows (Decision 5).
 */
function assembleBoard({ projects }) {
  const ordered = [...projects].sort((a, b) => Number(Boolean(b.here)) - Number(Boolean(a.here)) || a.name.localeCompare(b.name))
  const rows = []
  const cannotTell = []
  // Every project that was read, in board order, rows or none
  // (feat-hub-agents-home): a project with nothing in flight is still a
  // project, and the hub lists it rather than leaving it out.
  const listed = []
  for (const p of ordered) {
    // Named by its own name, here or not (feat-hub-easy-access): "(here)" said
    // nothing on a phone. The one you run from still sorts first.
    const project = p.name
    if (!p.rows) {
      cannotTell.push({ project: p.name, reason: p.reason || 'its checkout could not be read' })
      continue
    }
    listed.push({ name: project, repo: p.repo || null })
    const live = p.rows.filter((r) => isInFlight(r) || r.specless)
    for (const r of live) {
      const start = startLine(r, { repo: p.repo || null, command: r.next ? r.next.command : null })
      const next = r.next && !p.here ? { ...r.next, command: null } : r.next
      rows.push({ ...r, next, project, repo: p.repo, start })
    }
    // Done today: finished by a move recorded today. A spec still listed in
    // flight is not also listed done — a row sits in exactly one group.
    const flying = new Set(live.map((r) => r.spec))
    for (const spec of [...new Set(p.done || [])]) {
      if (flying.has(spec)) continue
      rows.push({ spec, specless: false, found: true, bucket: 'complete', next: { verb: 'done', state: 'done today', command: null, link: null, why: null }, project, repo: p.repo, start: null })
    }
  }
  return { rows, cannotTell, projects: listed }
}

/** The board as text: the grouped rows, then one line per unreadable project. */
function formatProjectsBoard({ rows, cannotTell }) {
  const out = rows.length || !cannotTell.length ? formatBoard(rows, { prefixOf: (r) => r.project }) : ''
  return out + cannotTell.map((c) => `cannot tell: ${c.project} — ${c.reason}\n`).join('')
}

/**
 * The board as data, for `--json`. Each row carries what a page draws without
 * mapping verbs itself (feat-hub-restyle, decision 5): `type`, the action type
 * of a Needs you row (null elsewhere); `start`, the whole line that starts an
 * agent on it; `sentence`, the row in plain words; and `product`, where the
 * project declares products. `text` stays the terminal board's shorthand.
 */
function boardJson({ rows, cannotTell, projects = null }) {
  const groups = boardGroups(rows)
  return {
    groups: Object.fromEntries(
      // `repo` is the project's primary checkout: what a reader of this JSON needs
      // to find that project's own pages (feat-hub-page). Null where unknown.
      Object.entries(groups).map(([k, list]) => [k, list.map((r) => ({
          project: r.project,
          repo: r.repo || null,
          spec: r.spec,
          verb: r.next ? r.next.verb : null,
          type: actionTypeOf(r),
          command: r.next ? r.next.command : null,
          start: r.start === undefined ? null : r.start,
          // The spec's worktree, where it has one: what the hub matches a
          // session's working directory against (feat-agent-names).
          worktree: r.worktree || null,
          text: boardText(r),
          sentence: sentenceOf(r),
          // The product a spec's folder puts it in, in a project with
          // products.json; null in one without, and for a Done today row,
          // which is named by the digest and never read.
          product: r.product || null,
          // The day a parked or due wait turns, `YYYY-MM-DD`; null without one.
          on: (r.next && r.next.on) || null,
          // Its open questions, `[{ id, text }]` (feat-spec-page-questions);
          // `questionsUnreadable` where the store could not be read.
          questions: Array.isArray(r.questions) ? r.questions : [],
          questionsUnreadable: r.questions === null,
          // The verdicts the hub may send for it, `{ verdicts, phase }`
          // (feat-hub-verdicts); null where the page needs opening.
          review: r.review || null,
          // The agent's turn (feat-turn-engine): `{ turn, current: { id, type,
          // title }, more, status }`, or null where none is posted.
          turn: r.turn || null,
        }))]),
    ),
    cannotTell,
    // Every project read, rows or none, `[{ name, repo }]`; absent from an
    // older engine, where the hub falls back to the projects its rows name.
    ...(Array.isArray(projects) ? { projects } : {}),
  }
}

module.exports = { assembleBoard, formatProjectsBoard, boardJson }
