'use strict'

/**
 * The JSON sidecars beside a review page (`.spec-env/reviews/<spec>.*.json`):
 * one reader and one writer, shared by the pending store and the question
 * store (feat-spec-page-questions phase 1).
 *
 * THREE STATES, NOT TWO. A file that is not there is an empty store; a file
 * that will not parse is `corrupt`, and never empty: it holds somebody's
 * passes or answers that cannot be seen, and a caller that read it as empty
 * would claim or overwrite them (`.claude/rules/negative-checks.md` rule 4).
 */

const fs = require('node:fs')
const path = require('node:path')

/**
 * @param {string} file
 * @param {() => object} empty  the store a missing or corrupt file reads as
 * @param {(parsed: object) => object} normalise  shape a parsed file
 * @returns {{ store: object, corrupt: boolean, present: boolean }}
 */
function readSidecar(file, empty, normalise) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch {
    return { store: empty(), corrupt: false, present: false }
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
    return { store: normalise(parsed), corrupt: false, present: true }
  } catch {
    return { store: empty(), corrupt: true, present: true }
  }
}

function writeSidecar(file, store) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(store, null, 2) + '\n')
  return file
}

module.exports = { readSidecar, writeSidecar }
