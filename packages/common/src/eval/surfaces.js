'use strict'

/**
 * Where the workflow sent the reader, and whether those pages agreed
 * (feat-run-evals, decision 4). Three counts:
 *
 *   - `offHub`        a review-server link handed out in place of the hub's
 *   - `doubleVerdict` a spec whose open review is offered COMMITTING buttons
 *                     on more than one surface: the thread's reply box (its
 *                     turn holds a review item, and the engine's thread offers
 *                     a committing chip) AND the review page's verdict bar.
 *                     Request changes on the thread is not a second Commit
 *                     (feat-hub-is-the-door, decision 6)
 *   - `staleWaiting`  a pass the decision log names as claimed while the
 *                     holding area still holds it, so the engine answers the
 *                     page's poll with `waiting`
 *
 * EACH COUNT RESTS ON SOMETHING PRESENT (`.claude/rules/negative-checks.md`
 * rule 1). A link is off-hub only when it has the review server's shape, a
 * 12-hex token as its first segment; a link of any other shape (GitHub, the
 * docs) is not counted either way. A store that cannot be read counts nothing.
 *
 * WHAT WOULD FOOL THESE:
 *   - `doubleVerdict` reads the CURRENT turn and the LAST rendered page, so it
 *     counts open reviews now, not every review there has been. It asks the
 *     engine's own `threadVerdicts` which chips the thread offers, for every
 *     button set, so it sees what the thread would draw, never a stored copy.
 *   - `staleWaiting` asks the engine, which is right whenever the store is.
 *     A page whose own script never stops asking (the 2026-12-15 spinner
 *     under "Commit & Land") is a bug in the page, not the store, and this
 *     does not see it.
 */

const fs = require('node:fs')
const path = require('node:path')

const REVIEW_TOKEN_RE = /^\/[0-9a-f]{12}\//
const HUB_TOKEN_RE = /^\/[0-9a-f]{32}\//
// The review page's verdict bar, as `assets/review/page.html` renders it.
const VERDICT_BAR_RE = /class="verdict-title"/

/** `hub`, `review` or `other`, from a link's shape. Pure. */
function linkKind(url) {
  let p
  try {
    p = new URL(url).pathname
  } catch {
    return 'other'
  }
  if (HUB_TOKEN_RE.test(p)) return 'hub'
  if (REVIEW_TOKEN_RE.test(p)) return 'review'
  return 'other'
}

/** Links handed out at stops, counted by kind. Pure. */
function linkCounts(stops) {
  const out = { hub: 0, review: 0, other: 0 }
  for (const s of stops) for (const l of s.links || []) out[linkKind(l)]++
  return out
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function specsIn(reviewsDir) {
  try {
    return fs
      .readdirSync(reviewsDir)
      .filter((f) => f.endsWith('.notes.json') || f.endsWith('.turn.json'))
      .map((f) => f.replace(/\.(notes|turn)\.json$/, ''))
      .filter((s, i, a) => a.indexOf(s) === i)
      .sort()
  } catch {
    return []
  }
}

/** Specs whose open review is offered verdict buttons in two places. */
function doubleVerdicts(reviewsDir, { threadVerdicts = require('../env/specpage.js').threadVerdicts } = {}) {
  // Does the thread offer a committing chip under ANY button set? Read once:
  // it is the engine's rule, the same for every spec.
  const offers = ['committing', 'authoring', 'nospec', 'refresh', 'fix', 'manual', 'midrun', 'final']
  const committingOnThread = offers.some((set) => threadVerdicts(set).some((v) => v !== 'changes' && v !== 'discuss'))
  if (!committingOnThread) return []
  const hits = []
  for (const spec of specsIn(reviewsDir)) {
    const turn = readJson(path.join(reviewsDir, `${spec}.turn.json`))
    const openReview = turn && Array.isArray(turn.items) && turn.items.some((i) => i && i.type === 'review' && i.state !== 'done')
    if (!openReview) continue
    let html = ''
    try {
      html = fs.readFileSync(path.join(reviewsDir, `${spec}.html`), 'utf8')
    } catch {
      continue
    }
    if (VERDICT_BAR_RE.test(html)) hits.push(spec)
  }
  return hits
}

/** Claimed passes the engine still answers `waiting` for. */
function staleWaits(reviewsDir, { passState = require('../env/review.js').passState } = {}) {
  const hits = []
  for (const spec of specsIn(reviewsDir)) {
    const notes = readJson(path.join(reviewsDir, `${spec}.notes.json`))
    const decisions = notes && Array.isArray(notes.decisions) ? notes.decisions : []
    for (const d of decisions) {
      if (!d || typeof d.code !== 'string') continue
      const r = passState(path.join(reviewsDir, `${spec}.html`), spec, d.code)
      if (r && r.state === 'waiting') hits.push({ spec, code: d.code })
    }
  }
  return hits
}

/**
 * All three, for a scorecard.
 * @returns {{ offHub: number, hubLinks: number, doubleVerdict: number, staleWaiting: number, specs: object }}
 */
function surfaces(stops, { reviewsDir = null, passState, threadVerdicts } = {}) {
  const links = linkCounts(stops)
  const doubles = reviewsDir ? doubleVerdicts(reviewsDir, threadVerdicts ? { threadVerdicts } : {}) : []
  const stale = reviewsDir ? staleWaits(reviewsDir, passState ? { passState } : {}) : []
  return {
    offHub: links.review,
    hubLinks: links.hub,
    doubleVerdict: doubles.length,
    staleWaiting: stale.length,
    specs: { doubleVerdict: doubles, staleWaiting: stale.map((s) => s.spec) },
  }
}

module.exports = { linkKind, linkCounts, doubleVerdicts, staleWaits, surfaces }
