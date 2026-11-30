'use strict'

/**
 * A project's code: the three letters a session title leads with in place of
 * the project's name (feat-product-colours), `SKS 🔄 2/4 feat-x`.
 *
 * The phone's session list shows about 27 characters of a title, so the part
 * that never changes gets three of them. A code replaced the coloured square
 * of `feat-session-title-idle`: a square means something only to someone who
 * remembers the mapping, and a code reads like the product codes `status` and
 * `tada` already print.
 *
 * Where it comes from, most specific first:
 *
 *   1. the spec's product's `code` (products.json)   committed, per product
 *   2. `session.code` in env.config.json             committed, per project
 *   3. `.spec-env/local.json` `code`                 pinned on this machine
 *   4. derived from the project's name               picked on first use
 *
 * PINNED ON FIRST USE. A project with nothing set takes the first candidate
 * from its name that no other skitterspec project on this machine holds (a
 * name sharing a prefix with another, like `skitterspec` and `skitterload`,
 * leads with the letters after it: SKS, SKL), and
 * writes it to `local.json` so it never moves when another project appears.
 * Only once every candidate is held does a code repeat.
 */

const fs = require('node:fs')
const path = require('node:path')
const { readLocal } = require('./ide.js')

const CODE_RE = /^[a-z]{3}$/i
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u'])

/** A three-letter code, upper-cased, or null for anything else. Pure. */
function normaliseCode(value) {
  return typeof value === 'string' && CODE_RE.test(value.trim()) ? value.trim().toUpperCase() : null
}

const lettersOf = (name) => (typeof name === 'string' ? name.toLowerCase().replace(/[^a-z]+/g, '') : '')

/**
 * The prefix (three letters or more) `name` shares with its siblings, as a
 * letter count, or 0. The SHORTEST one wins: it is the family's prefix, so
 * `skitterspec` beside `skitterload` and `skittership` reads `skitter` +
 * `s`, not `skitters` + `p`. A sibling equal to the name, or one that is a
 * prefix of it, leaves nothing after the prefix to tell them apart. Pure.
 */
function sharedPrefix(name, siblings = []) {
  const mine = lettersOf(name)
  let best = 0
  for (const other of siblings) {
    const theirs = lettersOf(other)
    if (!theirs || theirs === mine) continue
    let n = 0
    while (n < mine.length && n < theirs.length && mine[n] === theirs[n]) n++
    if (n >= 3 && n < mine.length && (!best || n < best)) best = n
  }
  return best
}

/**
 * The codes a name could take, best first, de-duplicated. Pure.
 *
 *   a prefix shared with a sibling (`skitterspec`, `skitterload`)
 *                                  its first two letters + each letter after
 *                                  the shared prefix: SKS, SKL
 *   several words (`jira-smoke`)   their initials, padded from the last word: JSM
 *   then, for any name             first letter + each later pair of consonants
 *                                  in name order (ereqs → ERQ, tendering → TND)
 *   then                           first letter + each later pair of letters
 *
 * Letters only: digits and punctuation split words and are otherwise dropped.
 * A name with no letters has no candidates.
 */
function deriveCandidates(name, siblings = []) {
  if (typeof name !== 'string') return []
  const words = name.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  if (!words.length) return []
  const out = []
  const add = (s) => {
    const c = s.toUpperCase()
    if (CODE_RE.test(c) && !out.includes(c)) out.push(c)
  }
  // The letters that tell a family of names apart come after what they share.
  const shared = sharedPrefix(name, siblings)
  if (shared) {
    const all = lettersOf(name)
    for (const ch of all.slice(shared)) add(all.slice(0, 2) + ch)
  }
  if (words.length > 1) {
    let initials = words.map((w) => w[0]).join('').slice(0, 3)
    const last = words[words.length - 1]
    for (let i = 1; initials.length < 3 && i < last.length; i++) initials += last[i]
    add(initials)
  }
  const letters = words.join('')
  const first = letters[0]
  const rest = letters.slice(1).split('')
  const consonants = rest.filter((ch) => !VOWELS.has(ch))
  for (const set of [consonants, rest]) {
    for (let i = 0; i < set.length; i++) {
      for (let j = i + 1; j < set.length; j++) add(first + set[i] + set[j])
    }
  }
  // A name too short for any pair still gets a code: its letters, padded.
  if (!out.length) add((letters + letters[letters.length - 1].repeat(3)).slice(0, 3))
  return out
}

/**
 * The code a project should take: its first candidate no other project holds.
 * When every one is held it keeps its first. Pure.
 */
function pickCode(name, taken = [], siblings = []) {
  const candidates = deriveCandidates(name, siblings)
  if (!candidates.length) return null
  const busy = new Set(taken.map(normaliseCode).filter(Boolean))
  return candidates.find((c) => !busy.has(c)) || candidates[0]
}

/**
 * A project's code as another session would read it without writing anything:
 * the committed one, else the pinned one, else its first candidate. `null` when
 * codes are off for it.
 */
function codeFor(rootDir, config, project, siblings = []) {
  const set = config && config.session ? config.session.code : null
  if (set === false) return null
  const committed = normaliseCode(set)
  if (committed) return committed
  const local = readLocal(rootDir, config)
  const pinned = local.ok ? normaliseCode(local.data.code) : null
  if (pinned) return pinned
  return deriveCandidates(project, siblings)[0] || null
}

/**
 * This project's code, pinning one on first use. `others()` lists the other
 * projects (and products) on this machine as `{ name, code }`; it is called
 * only when nothing is committed or pinned, so a prompt in a settled project
 * pays nothing for it.
 *
 * CANNOT TELL ROUTES TO THE FIRST CANDIDATE. A lookup that throws counts as no
 * other projects, and a `local.json` that cannot be read is never written.
 */
function ensureCode(rootDir, config, project, others = () => []) {
  const set = config && config.session ? config.session.code : null
  if (set === false) return null
  const committed = normaliseCode(set)
  if (committed) return committed
  const local = readLocal(rootDir, config)
  if (local.ok) {
    const pinned = normaliseCode(local.data.code)
    if (pinned) return pinned
  } else {
    return deriveCandidates(project)[0] || null
  }
  let list = []
  try {
    list = (others() || []).filter(Boolean)
  } catch {
    list = []
  }
  const taken = list.map((o) => o.code).filter(Boolean)
  // A product is listed as `<project>/<key>`; its project's name is the sibling.
  const siblings = list.map((o) => (typeof o.name === 'string' ? o.name.split('/')[0] : null)).filter(Boolean)
  const pick = pickCode(project, taken, siblings)
  if (pick) writePinned(local, pick)
  return pick
}

// Keeps every other key in `local.json` (`ide`, a retired `colour`).
function writePinned(local, code) {
  try {
    fs.mkdirSync(path.dirname(local.file), { recursive: true })
    fs.writeFileSync(local.file, JSON.stringify({ ...local.data, code }, null, 2) + '\n')
  } catch {
    // Unpinned, it is derived again next prompt; the same answer while nothing moved.
  }
}

module.exports = { CODE_RE, normaliseCode, sharedPrefix, deriveCandidates, pickCode, codeFor, ensureCode }
