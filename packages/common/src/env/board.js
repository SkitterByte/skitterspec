'use strict'

/**
 * The board across projects (feat-spec-board, phase 2): every spec in flight
 * in each project in scope, each row led by its project, plus the specs
 * finished today. Pure — the CLI discovers the projects (the tada digest's
 * discovery, so the two cannot disagree about which exist) and reads each
 * one's rows; this file only assembles and words them.
 */

const { boardGroups, boardText, formatBoard, isInFlight } = require('./inflight.js')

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
 * cannot take; the action stays, as words.
 *
 * AN UNREADABLE PROJECT IS NAMED, NEVER EMPTY. A checkout or config that
 * cannot be read says nothing about whether specs are in flight there, so it
 * is listed under `cannotTell` and contributes no rows (Decision 5).
 */
function assembleBoard({ projects }) {
  const ordered = [...projects].sort((a, b) => Number(Boolean(b.here)) - Number(Boolean(a.here)) || a.name.localeCompare(b.name))
  const rows = []
  const cannotTell = []
  for (const p of ordered) {
    const project = p.here ? '(here)' : p.name
    if (!p.rows) {
      cannotTell.push({ project: p.name, reason: p.reason || 'its checkout could not be read' })
      continue
    }
    const live = p.rows.filter((r) => isInFlight(r) || r.specless)
    for (const r of live) {
      const next = r.next && !p.here ? { ...r.next, command: null } : r.next
      rows.push({ ...r, next, project, repo: p.repo })
    }
    // Done today: finished by a move recorded today. A spec still listed in
    // flight is not also listed done — a row sits in exactly one group.
    const flying = new Set(live.map((r) => r.spec))
    for (const spec of [...new Set(p.done || [])]) {
      if (flying.has(spec)) continue
      rows.push({ spec, specless: false, found: true, bucket: 'complete', next: { verb: 'done', state: 'done today', command: null, link: null, why: null }, project, repo: p.repo })
    }
  }
  return { rows, cannotTell }
}

/** The board as text: the grouped rows, then one line per unreadable project. */
function formatProjectsBoard({ rows, cannotTell }) {
  const out = rows.length || !cannotTell.length ? formatBoard(rows, { prefixOf: (r) => r.project }) : ''
  return out + cannotTell.map((c) => `cannot tell: ${c.project} — ${c.reason}\n`).join('')
}

/** The board as data, for `--json`. */
function boardJson({ rows, cannotTell }) {
  const groups = boardGroups(rows)
  return {
    groups: Object.fromEntries(
      // `repo` is the project's primary checkout: what a reader of this JSON needs
      // to find that project's own pages (feat-hub-page). Null where unknown.
      Object.entries(groups).map(([k, list]) => [k, list.map((r) => ({ project: r.project, repo: r.repo || null, spec: r.spec, verb: r.next ? r.next.verb : null, command: r.next ? r.next.command : null, text: boardText(r) }))]),
    ),
    cannotTell,
  }
}

module.exports = { assembleBoard, formatProjectsBoard, boardJson }
