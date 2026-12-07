'use strict'

/**
 * Find a spec named by another spec's header (`> **Epic:**`, `> **Incident:**`)
 * and the tracker identifier stamped on it (bug-epic-parent-unseen).
 *
 * Buckets are branch-local truth. Under `land.specDocs: "branch"` an epic's
 * folder, and the stamp its linking push wrote, live on the epic's own branch
 * — or only, uncommitted, in its worktree — until that branch lands. A member
 * pushed from its own worktree saw none of it, called the epic "not linked
 * yet", and was minted with no parent. So the lookup widens in three steps,
 * stopping at the first copy that carries a stamp:
 *
 *   1. the member's own tree (every specs root, every bucket) — as before;
 *   2. every live git worktree of the same repo, read off disk, so an
 *      uncommitted stamp counts;
 *   3. every local, then remote-tracking, branch, read with one
 *      `git cat-file --batch` — never fetched.
 *
 * A stamp is a positive signal: any copy that carries one names the issue.
 * A copy without one only says the spec exists (`found: true`).
 *
 * WHAT WOULD FOOL THIS: a remote never fetched (its copy is absent — an extra
 * miss, never a wrong parent); a worktree of a different clone (not listed);
 * a spec renamed on one branch but not another (each name resolves alone).
 * Every git failure reads as nothing found, so a folder that is not a repo
 * behaves exactly as step 1 alone did.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { siblingRoots } = require('./specroots.js')

const BUCKETS = ['in-progress', 'backlog', 'complete', 'cancelled']

function git(cwd, args, input) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      input,
      stdio: ['pipe', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch {
    return null
  }
}

function real(p) {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

// `git cat-file --batch` output, one entry per input line: the blob's text,
// or null for a `missing` / `ambiguous` object.
function parseBatch(buf, count) {
  const out = []
  let at = 0
  for (let i = 0; i < count && at < buf.length; i++) {
    const nl = buf.indexOf(0x0a, at)
    if (nl < 0) break
    const header = buf.slice(at, nl).toString('utf-8')
    at = nl + 1
    const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header)
    if (!m) {
      out.push(null)
      continue
    }
    const size = Number(m[2])
    out.push(m[1] === 'blob' ? buf.slice(at, at + size).toString('utf-8') : null)
    at += size + 1
  }
  return out
}

/**
 * `{ name, identifier, found }` for the spec `name`, looked for beside
 * `snapshotDir`. `idOf(text)` reads the identifier off an overview's text, or
 * returns null. Never throws.
 */
function findSiblingSpec(snapshotDir, name, overviewFile, idOf) {
  let found = false
  const roots = siblingRoots(snapshotDir)

  // 1. This tree.
  for (const root of roots)
    for (const bucket of BUCKETS) {
      const file = path.join(root, bucket, name, overviewFile)
      if (!fs.existsSync(file)) continue
      found = true
      const identifier = idOf(fs.readFileSync(file, 'utf-8'))
      if (identifier) return { name, identifier, found: true }
    }

  const topOut = git(snapshotDir, ['rev-parse', '--show-toplevel'])
  if (!topOut) return { name, identifier: null, found }
  const top = real(topOut.toString('utf-8').trim())
  // Each specs root as a repo-relative path: every worktree and branch holds
  // the project at the same place.
  const rels = []
  for (const root of roots) {
    const rel = path.relative(top, real(root))
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue
    for (const bucket of BUCKETS) rels.push(path.join(rel, bucket, name, overviewFile))
  }
  if (!rels.length) return { name, identifier: null, found }

  // 2. Every other live worktree, off disk — an uncommitted stamp counts.
  const list = git(snapshotDir, ['worktree', 'list', '--porcelain'])
  const trees = list
    ? list
        .toString('utf-8')
        .split('\n')
        .filter((l) => l.startsWith('worktree '))
        .map((l) => real(l.slice('worktree '.length)))
        .filter((t) => t !== top)
    : []
  for (const tree of trees)
    for (const rel of rels) {
      const file = path.join(tree, rel)
      let text
      try {
        text = fs.readFileSync(file, 'utf-8')
      } catch {
        continue
      }
      found = true
      const identifier = idOf(text)
      if (identifier) return { name, identifier, found: true }
    }

  // 3. Every branch, local before remote-tracking, never fetched.
  const refsOut = git(snapshotDir, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'])
  const refs = refsOut
    ? refsOut
        .toString('utf-8')
        .split('\n')
        .map((r) => r.trim())
        .filter((r) => r && !r.endsWith('/HEAD'))
    : []
  const queries = []
  for (const ref of refs) for (const rel of rels) queries.push(`${ref}:${rel.split(path.sep).join('/')}`)
  if (queries.length) {
    const batch = git(snapshotDir, ['cat-file', '--batch'], `${queries.join('\n')}\n`)
    for (const text of batch ? parseBatch(batch, queries.length) : []) {
      if (text == null) continue
      found = true
      const identifier = idOf(text)
      if (identifier) return { name, identifier, found: true }
    }
  }

  return { name, identifier: null, found }
}

module.exports = { findSiblingSpec, parseBatch }
