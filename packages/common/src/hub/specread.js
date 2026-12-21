'use strict'

/**
 * What the hub's one-spec page (feat-hub-control-surface phase 4) reads of a
 * spec that the board does not carry: its kind, epic and one-line summary,
 * its phases with their tasks and manual steps, the phase snapshots kept for
 * it, its branch, and the mode it builds in and how its run ends.
 *
 * READ AS THE ENGINE READS IT, read-only, for one spec per request. The phase
 * files come from the spec's own worktree (where `/spec-next` ticks them), as
 * `manual.js`'s `stepsForRow` reads them; the snapshots, run record and user
 * default from the project's checkout, where its review server keeps them;
 * the mode is `resolveRun`'s answer, exactly as the run index shows it. A
 * handful of small files, so nothing is cached: a task ticked a moment ago is
 * ticked here.
 *
 * NEVER THROWS, AND AN ABSENCE IS NOT AN ANSWER. Null as a whole when the
 * spec's folder cannot be found or read (the page then says cannot tell);
 * null per field when that field cannot be read. A folder with no phase files
 * is `phases: null` (a legacy inline layout this cannot see), never "no
 * phases", except for an epic, whose prefix says positively it has none.
 *
 * WHAT WOULD FOOL THIS: a phase file whose status was never updated reads as
 * not started; a worktree on a detached HEAD has no branch (null, not drawn).
 * Commit counts are not read: they need git and the project's base branch,
 * and the board carries neither, so the page never claims one.
 */

const fs = require('node:fs')
const path = require('node:path')

const MANUAL_RE = /^##\s+Manual steps\s*$/i

/** A `> **Name:** value` header line's value, backticks stripped, or null. Pure. */
function headerOf(text, name) {
  const m = new RegExp(`^>\\s*\\*\\*${name}:\\*\\*\\s*(.+?)\\s*$`, 'm').exec(String(text || ''))
  if (!m) return null
  const v = m[1].replace(/^`(.*)`$/, '$1').trim()
  return v || null
}

/**
 * The overview's `## Summary`, its first sentence, as one line. Null with no
 * such section. Pure.
 */
function summaryOf(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const at = lines.findIndex((l) => /^##\s+Summary\s*$/i.test(l))
  if (at < 0) return null
  const para = []
  for (const l of lines.slice(at + 1)) {
    if (/^#{1,6}\s/.test(l)) break
    if (!l.trim()) {
      if (para.length) break
      continue
    }
    para.push(l.trim())
  }
  if (!para.length) return null
  const all = para.join(' ')
  const m = /^(.+?[.!?])(\s|$)/.exec(all)
  return (m ? m[1] : all).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*]+)\*/g, '$1').replace(/`([^`]+)`/g, '$1')
}

/** One phase file as the page draws it. Pure. */
function phaseOf(text, name) {
  const { parsePhase, phaseIsDone, phaseIsCancelled } = require('../env/resolve.js')
  const parsed = parsePhase(text, name)
  const status = phaseIsDone(text)
    ? 'done'
    : phaseIsCancelled(text)
      ? 'cancelled'
      : /^#\s.*🔄\s*$/mu.test(text) || /^>.*\*\*Status:\*\*\s*in progress/im.test(text)
        ? 'in-progress'
        : 'not-started'
  const lines = text.split('\n')
  const hasManual = lines.some((l) => MANUAL_RE.test(l))
  let manual = 0
  if (hasManual) {
    const { parseManualSteps } = require('../env/manual.js')
    manual = parseManualSteps(lines).filter((s) => !s.done).length
  }
  // The tasks are the phase's own `## Tasks`, which parsePhase reads as the
  // first checkbox list in the file.
  const tasks = parsed ? parsed.tasks : []
  return {
    n: Number(name.slice(0, 2)),
    title: parsed ? parsed.title : name,
    status,
    tasksTotal: tasks.length,
    tasksDone: tasks.filter((t) => t.done).length,
    manual,
  }
}

/** The branch a worktree is on, from its HEAD file, or null. Never throws. */
function branchOf(worktree) {
  if (!worktree) return null
  try {
    const dotGit = path.join(worktree, '.git')
    let gitDir = dotGit
    if (fs.statSync(dotGit).isFile()) {
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'))
      if (!m) return null
      gitDir = path.resolve(worktree, m[1])
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8')
    const ref = /^ref:\s*refs\/heads\/(.+?)\s*$/m.exec(head)
    return ref ? ref[1] : null
  } catch {
    return null
  }
}

/**
 * The mode the spec builds in now and how its run ends, with where each came
 * from, as the run index's toggle shows it (`serve.js` `effectiveMode`).
 * Null on any cannot-tell.
 */
function effectiveOf(repo, folder, overview) {
  if (!repo) return null
  try {
    const { readRun, readUserDefault, resolveRun, parseRunHeader } = require('../env/run.js')
    const { reviewOutPath } = require('../env/review.js')
    const { stateDirOf } = require('../env/runpage.js')
    const { loadEnvConfig } = require('../env/config.js')
    const stateDir = stateDirOf(reviewOutPath(repo, folder, null))
    const run = readRun(stateDir, folder)
    if (run.corrupt) return null
    const { config } = loadEnvConfig(repo)
    const r = resolveRun({ header: parseRunHeader(overview || ''), config, active: run.record, user: readUserDefault(stateDir).value })
    if (!r || !r.ok) return null
    return { mode: r.mode, modeFrom: r.modeFrom, then: r.then, thenFrom: r.thenFrom, active: Boolean(run.record && run.record.active) }
  } catch {
    return null
  }
}

/** The phases with a snapshot kept, ascending; [] when none can be seen. */
function snapshotsOf(repo, folder) {
  if (!repo) return []
  try {
    const { reviewOutPath } = require('../env/review.js')
    return require('../env/runpage.js').snapshotPhases(reviewOutPath(repo, folder, null))
  } catch {
    return []
  }
}

/**
 * A board row's spec, read for its page. Null when its folder cannot be
 * found or read. Never throws.
 */
function readSpecDetail(r) {
  if (!r || !r.spec) return null
  const where = r.worktree || r.repo
  if (!where) return null
  try {
    const { findSpecFolder, isEpic } = require('../env/resolve.js')
    const hit = findSpecFolder(r.spec, where, r.worktree && r.repo ? [r.repo] : [])
    if (!hit) return null
    let overview = null
    try {
      overview = fs.readFileSync(path.join(hit.path, '00-overview.md'), 'utf8').replace(/\r\n?/g, '\n')
    } catch {
      return null
    }
    let names = []
    try {
      names = fs.readdirSync(hit.path).filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md').sort()
    } catch {
      return null
    }
    let phases = []
    for (const name of names) {
      try {
        phases.push(phaseOf(fs.readFileSync(path.join(hit.path, name), 'utf8').replace(/\r\n?/g, '\n'), name))
      } catch {
        // One unreadable phase is a gap, not a list without it.
        phases = null
        break
      }
    }
    if (phases && !phases.length && !isEpic(hit.path)) phases = null
    const folder = path.basename(hit.path)
    return {
      folder,
      bucket: hit.bucket || null,
      kind: headerOf(overview, 'Type'),
      epic: headerOf(overview, 'Epic'),
      summary: summaryOf(overview),
      phases,
      snapshots: snapshotsOf(r.repo, folder),
      branch: branchOf(r.worktree),
      effective: effectiveOf(r.repo, folder, overview),
    }
  } catch {
    return null
  }
}

module.exports = { readSpecDetail, headerOf, summaryOf, phaseOf, branchOf }
