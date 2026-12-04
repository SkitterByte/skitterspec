'use strict'

/**
 * The disk half of an epic's answer, shared by the CLI (`skitterspec epic
 * status`) and the review server's epic page (spec feat-epic-next, Decision 5),
 * so a page and a terminal opened side by side cannot read the same epic two
 * ways.
 *
 * Waits are read off the BASE BRANCH by git, never off whatever the primary
 * checkout has checked out; each member's progress and review state off its
 * OWN worktree, where they are true (`env/epic.js`).
 */

const fs = require('node:fs')
const path = require('node:path')

const { isEpic } = require('./resolve.js')
const { epicStatus, epicHeaders, indexSpecTree } = require('./epic.js')
const { epicRows, epicPlan, readNextInputs } = require('./nextaction.js')
const { reviewOutPath } = require('./review.js')
const { localDay } = require('../tada/window.js')
const { IMPLICIT_ROOT, rootsAtRef, specRoots, rootDirs } = require('../products.js')

/**
 * The base branch's spec tree: `{ index, readFile, candidates }`, or null when
 * the branch cannot be read — cannot-tell, never an empty plan.
 */
function epicTree(git, base) {
  // Every product's specs folder on that branch, so an epic's members may sit
  // in different products. A malformed products.json there is cannot-tell.
  const roots = rootsAtRef(git, base)
  if (roots === null) return null
  const dirs = rootDirs(roots)
  const listing = git(['ls-tree', '-r', '--name-only', base, '--', ...dirs])
  if (listing === null) return null
  // `git grep` exits 1 on no match, which the reader returns as null. The tree
  // above was readable, so here null is "no spec names an epic".
  const grep = git(['grep', '-l', '-E', '^>[[:space:]]*\\*\\*Epic:\\*\\*', base, '--', ...dirs])
  const candidates = (grep || '')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(base.length + 1))
  return { index: indexSpecTree(listing, roots), readFile: (p) => git(['show', `${base}:${p}`]), candidates, roots }
}

/**
 * The same shape as `epicTree`, read off a WORKING TREE on disk — uncommitted
 * edits included. It is what `epic status --here` reads members and headers
 * from, so a conversion can be checked in the worktree it is made in before it
 * lands. Waits are still met only on the base branch: that is the caller's
 * `waitIndex`, never this.
 *
 * WHAT WOULD FOOL THIS: a file git would ignore is read like any other. Under
 * `specs/` there is nothing ignored by design, so the cost is a stray editor
 * backup named `*.md`, read as one more phase file.
 */
function workingTree(root) {
  let roots
  try {
    roots = specRoots(root)
  } catch {
    roots = [IMPLICIT_ROOT]
  }
  const files = []
  const seen = new Set()
  const walk = (rel) => {
    let entries
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = `${rel}/${e.name}`
      if (e.isDirectory()) walk(p)
      else if (e.isFile() && !seen.has(p)) {
        seen.add(p)
        files.push(p)
      }
    }
  }
  for (const dir of rootDirs(roots)) walk(dir)
  const readFile = (p) => {
    try {
      return fs.readFileSync(path.join(root, p), 'utf8')
    } catch {
      return null
    }
  }
  const candidates = files.filter((p) => p.endsWith('/00-overview.md') && /^>\s*\*\*Epic:\*\*/m.test(readFile(p) || ''))
  return { index: indexSpecTree(files.join('\n'), roots), readFile, candidates, roots }
}

// A provisioned spec's own overview and bucket, read in its worktree — the
// copy where an in-flight spec's bucket and headers are true. null when the
// worktree holds no readable copy.
function worktreeOverview(root, folder) {
  let roots
  try {
    roots = specRoots(root)
  } catch {
    roots = [IMPLICIT_ROOT]
  }
  for (const { dir: specsDir } of roots)
  for (const bucket of ['in-progress', 'backlog', 'complete', 'cancelled']) {
    const dir = path.join(root, ...specsDir.split('/'), bucket, folder)
    let overview
    try {
      overview = fs.readFileSync(path.join(dir, '00-overview.md'), 'utf8')
    } catch {
      continue
    }
    const phases = fs
      .readdirSync(dir)
      .filter((f) => /^\d\d-.+\.md$/.test(f) && f !== '00-overview.md')
      .map((f) => {
        let text = null
        try {
          text = fs.readFileSync(path.join(dir, f), 'utf8')
        } catch {
          // unreadable: a phase with nothing to say
        }
        return { n: Number(f.slice(0, 2)), text }
      })
    return { folder, bucket, overview, phases, root, specsDir }
  }
  return null
}

// Epics with a member, or themselves, in flight on this machine — what a bare
// `epic status` offers when it cannot tell which one was meant, and what the
// review server's index lists.
function epicsInFlight(worktrees) {
  const open = worktrees.filter((w) => w.bucket !== 'complete' && w.bucket !== 'cancelled')
  const names = open.map((w) => (isEpic(w.folder) ? w.folder : epicHeaders(w.overview).epic)).filter(Boolean)
  return [...new Set(names)].sort()
}

/**
 * The callbacks `epicRows` reads each member through: its own worktree, the
 * review sidecars beside its page in the primary checkout, and a link to that
 * page from `linkFor` — absolute for a terminal, relative for the served page.
 */
function memberReaders({ dir, config, worktrees, linkFor = () => null, git }) {
  const own = new Map(worktrees.map((w) => [w.folder, w]))
  return {
    inputsFor: (spec) => {
      const w = own.get(spec)
      if (!w) return null
      return readNextInputs({
        folder: spec,
        bucket: w.bucket,
        worktree: w.root,
        outPath: reviewOutPath(dir, spec),
        required: config ? config.review.required : true,
        git: git(w.root),
        // Run records sit in the primary checkout's state folder, beside the
        // registry; with no config there is no run to read.
        stateDir: config && config.registry ? path.join(dir, path.posix.dirname(config.registry) || '.spec-env') : null,
        today: localDay(new Date()),
      })
    },
    tabFor: (spec) => (own.has(spec) ? path.relative(path.dirname(dir), own.get(spec).root) : null),
    linkFor,
  }
}

/**
 * The epic of the last member landed and torn down on this checkout
 * (bug-epic-next-after-complete). `/spec-complete` removes the member's
 * worktree — the one thing a bare `epic status` resolved from — and then hands
 * off to `/spec-epic-next`, so `spec-env down` leaves this behind for a bare
 * status to fall back to. Beside `last-live.json`, and read the same way.
 *
 * WHAT WOULD FOOL THIS: the record is machine-local and gitignored, so a member
 * completed on another machine, or in another clone, leaves nothing here and a
 * bare status still names no epic. That is the old answer, not a wrong one.
 */
function lastCompletedMemberPath(rootDir, config) {
  return path.resolve(rootDir, path.dirname(config.registry), 'last-completed-member.json')
}

function readLastCompletedMember(rootDir, config) {
  try {
    const record = JSON.parse(fs.readFileSync(lastCompletedMemberPath(rootDir, config), 'utf-8'))
    return record && typeof record.epic === 'string' && record.epic ? record : null
  } catch {
    return null
  }
}

function writeLastCompletedMember(rootDir, config, fields) {
  const file = lastCompletedMemberPath(rootDir, config)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(fields, null, 2) + '\n')
}

/**
 * Is this epic still worth offering: on the base branch, in neither `complete/`
 * nor `cancelled/`, with a member that is neither? Anything this cannot read
 * answers false — the caller then names no epic, as it did before the record.
 */
function epicStillOpen(epic, inputs) {
  const entry = inputs.index.get(epic)
  if (!entry || entry.bucket === 'complete' || entry.bucket === 'cancelled') return false
  const { members } = epicStatus({ epic, ...inputs })
  return members.some((m) => m.bucket && m.bucket !== 'complete' && m.bucket !== 'cancelled')
}

/** The whole answer for one epic: `epicStatus` plus a row per member. */
function epicAnswer(epic, inputs, readers) {
  const status = epicStatus({ epic, ...inputs })
  const { rows, next } = epicRows(status, readers)
  return { ...status, rows, next, ...epicPlan(status, { rows, next }) }
}

module.exports = {
  epicTree,
  workingTree,
  worktreeOverview,
  epicsInFlight,
  memberReaders,
  epicAnswer,
  readLastCompletedMember,
  writeLastCompletedMember,
  epicStillOpen,
}
