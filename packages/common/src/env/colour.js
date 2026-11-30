'use strict'

/**
 * A project's colour — the square a session title leads with in place of the
 * project's name (feat-session-title-idle decision 11).
 *
 * The phone's session list shows about 27 characters of a title, and a
 * project name spent a dozen of them on the one part that never changes. A
 * coloured square says the same in two.
 *
 * Two places, most specific first:
 *
 *   1. `.spec-env/local.json` `colour`   this person, this project (`spec-env colour`)
 *   2. a hash of the project's name      everyone, with nothing set up
 *
 * PER MACHINE, NOT COMMITTED. Colours only need to differ between the projects
 * on one machine, and one teammate's set of projects is not another's, so the
 * override sits beside `ide` in the gitignored `local.json` (`env/ide.js`).
 */

const fs = require('node:fs')
const path = require('node:path')
const { readLocal } = require('./ide.js')

// Squares, not circles: a circle reads like a status light. ⬜ is left out
// because the phase index already uses it for "not started".
const SQUARES = Object.freeze(['🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '🟫', '⬛'])

/** The automatic square for a project name: FNV-1a over its characters. Pure. */
function autoColour(name) {
  if (typeof name !== 'string' || !name.trim()) return null
  let h = 0x811c9dc5
  for (const ch of name.trim()) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return SQUARES[h % SQUARES.length]
}

/**
 * This project's square on this machine: the override, else the automatic one.
 * An unreadable `local.json`, or an override that is not one of the squares,
 * reads as unset — the automatic colour, never a guess written back.
 */
function colourFor(rootDir, config, project) {
  const local = readLocal(rootDir, config)
  const set = local.ok ? local.data.colour : null
  if (SQUARES.includes(set)) return set
  return autoColour(project)
}

/**
 * Set (`value` a square) or clear (`value` null) this project's override.
 * Refuses anything but a square, and refuses to write over a `local.json` it
 * cannot read, so a file broken by hand is never replaced with a guess.
 */
function writeColour(rootDir, config, value) {
  if (value != null && !SQUARES.includes(value)) {
    return { ok: false, error: `${value} is not one of ${SQUARES.join(' ')}` }
  }
  const cur = readLocal(rootDir, config)
  if (!cur.ok) return { ok: false, file: cur.file, error: `${cur.file} is not a JSON object — fix or remove it first` }
  const data = { ...cur.data }
  if (value == null) delete data.colour
  else data.colour = value
  fs.mkdirSync(path.dirname(cur.file), { recursive: true })
  fs.writeFileSync(cur.file, JSON.stringify(data, null, 2) + '\n')
  return { ok: true, file: cur.file }
}

/**
 * What a `/spec-colour` prompt asks for: `{ value }` (a square or null to
 * clear), or null when the prompt is not that command. Pure.
 *
 * WHY THE PROMPT, NOT THE COMMAND. A title changes only when a prompt is
 * submitted (feat-session-title-idle phase 1), and the title hook runs before
 * the command does. So the hook applies the change itself, and the title that
 * prompt sets already carries the new square. A `!` shell command is no
 * prompt, which is why `spec-env colour` alone shows only from the next one.
 */
function colourCommand(prompt) {
  if (typeof prompt !== 'string') return null
  const m = prompt.trim().match(/^\/spec-colour(?:\s+(\S+))?\s*$/)
  if (!m) return null
  if (!m[1]) return { look: true }
  if (m[1] === '--unset') return { value: null }
  return { value: m[1] }
}

module.exports = { SQUARES, autoColour, colourFor, writeColour, colourCommand }
