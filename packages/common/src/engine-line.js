'use strict'

/**
 * Which skitterspec a running daemon is executing (feat-one-command-up phase 1).
 *
 * A hub or review server is a long-lived process started from one copy of the
 * engine: the global install, a project's node_modules, or a worktree. The
 * phone check on feat-hosted-hub-relay-reach-the lost an hour to a hub on the
 * old installed engine, and then to one running from a worktree that had been
 * deleted. So every status line says, for each daemon:
 *
 *   <version> · <package root>                  the ordinary case
 *   … — gone: its code was deleted              restart it
 *   … — differs from this skitterspec (<root>)  restart it to run this one
 *
 * THREE STATES, NOT TWO, for the comparison. A daemon that recorded no script
 * (started before this existed) is `unknown` and is said as nothing: absence is
 * not evidence of a stale server (`negative-checks.md` rule 4).
 */

const fs = require('node:fs')
const path = require('node:path')

/** The package root a script belongs to: the nearest folder up with a package.json. */
function packageRootOf(script, { fsImpl = fs } = {}) {
  let dir = path.dirname(path.resolve(script))
  for (;;) {
    if (fsImpl.existsSync(path.join(dir, 'package.json'))) return dir
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/** `{ root, version }` for a script, or nulls where they cannot be read. A dev checkout's 0.0.0 says `dev`. */
function engineOf(script, { fsImpl = fs } = {}) {
  if (typeof script !== 'string' || !script) return { root: null, version: null }
  const root = packageRootOf(script, { fsImpl })
  if (!root) return { root: null, version: null }
  let version = null
  try {
    const v = JSON.parse(fsImpl.readFileSync(path.join(root, 'package.json'), 'utf-8')).version
    version = typeof v === 'string' ? (v === '0.0.0' ? 'dev' : v) : null
  } catch {
    version = null
  }
  return { root, version }
}

/**
 * The engine line for a daemon that recorded `script` at start, against the
 * script this skitterspec would start (`current`).
 *
 * Returns `{ state, text }`: `state` is `current`, `gone`, `differs` or
 * `unknown`; `text` is the line's value, empty for `unknown`.
 */
function engineLine({ script, current, root = null, version = null, fsImpl = fs } = {}) {
  if (typeof script !== 'string' || !script) return { state: 'unknown', text: '' }
  const exists = fsImpl.existsSync(script)
  // A deleted script cannot be read for its version, so the recorded one is used.
  const read = exists ? engineOf(script, { fsImpl }) : { root, version }
  const where = read.root || root || path.dirname(script)
  const label = `${read.version || version || 'unknown version'} · ${where}`
  if (!exists) return { state: 'gone', text: `${label} — gone: its code was deleted; restart it` }
  const mine = current ? packageRootOf(current, { fsImpl }) : null
  if (mine && read.root && path.resolve(mine) !== path.resolve(read.root)) {
    return { state: 'differs', text: `${label} — differs from this skitterspec (${mine}); restart it to run this one` }
  }
  return { state: 'current', text: label }
}

module.exports = { engineOf, engineLine, packageRootOf }
