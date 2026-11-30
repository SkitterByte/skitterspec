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
 *   1. `.spec-env/local.json` `colour`   this person, this project
 *   2. a hash of the project's name      everyone, with nothing set up
 *
 * PINNED ON FIRST USE (decision 13). A project with nothing set takes its
 * name's square, or the next one free after it, skipping the squares the
 * other skitterspec projects on this machine already hold, and writes it to
 * `local.json` so it never moves when another project appears. Only once all
 * eight are taken does a square repeat.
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
 * The square a project should take: its name's square, or the next free one
 * after it in `SQUARES`, given the squares other projects hold. When none is
 * free it keeps its name's square. Pure.
 */
function pickColour(name, taken = []) {
  const own = autoColour(name)
  if (!own) return null
  const busy = new Set(taken)
  const start = SQUARES.indexOf(own)
  for (let i = 0; i < SQUARES.length; i++) {
    const q = SQUARES[(start + i) % SQUARES.length]
    if (!busy.has(q)) return q
  }
  return own
}

/**
 * This project's square, pinning one on first use. `others()` lists the other
 * projects on this machine as `{ name, colour }`; it is called only when
 * nothing is pinned, so a prompt in a pinned project pays nothing for it.
 *
 * CANNOT TELL ROUTES TO THE AUTOMATIC SQUARE. A lookup that throws counts as no
 * other projects, and a `local.json` that cannot be read is never written:
 * the square is then the name's, as before this existed.
 */
function ensureColour(rootDir, config, project, others = () => []) {
  const local = readLocal(rootDir, config)
  if (local.ok && SQUARES.includes(local.data.colour)) return local.data.colour
  if (!local.ok) return autoColour(project)
  let taken = []
  try {
    taken = (others() || []).map((o) => o && o.colour).filter((q) => SQUARES.includes(q))
  } catch {
    taken = []
  }
  const pick = pickColour(project, taken)
  if (pick) writeColour(rootDir, config, pick)
  return pick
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

module.exports = { SQUARES, autoColour, colourFor, pickColour, ensureColour, writeColour, colourCommand }
