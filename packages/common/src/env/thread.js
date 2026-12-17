'use strict'

/**
 * A spec's thread (feat-hub-thread): one append-only log of what was said on
 * it, read top to bottom like the CLI. `<spec>.thread.jsonl` sits beside the
 * review page's other sidecars, one JSON object per line.
 *
 * TWO KINDS OF LINE, and the log holds only what no other store keeps:
 *
 * - `turn`  the agent stopped for the reader: its message, its reply to the
 *           last answer, what it asked for, and one line of what comes next.
 *           `turn.json` is rewritten on every post, so without this line an
 *           earlier turn would be gone (decision 2).
 * - `reply` the reader sent something from the page: the item it answered,
 *           the chip picked, the note typed. The answer itself still lands in
 *           its own store (a question's answer, a step's press, a verdict
 *           pass); this line is the thread's copy of what was said.
 *
 * THE TURN STAYS THE GATE. `turn.json` decides what is current and what may be
 * answered (feat-turn-engine decision 4); the log only remembers.
 *
 * A LINE THAT WILL NOT PARSE IS COUNTED, NEVER DROPPED IN SILENCE. The page
 * says "1 entry could not be read", so a torn write reads as a gap someone can
 * see rather than a thread that quietly skips a turn
 * (`.claude/rules/negative-checks.md` rule 4).
 *
 * EVERY VALUE IS UNTRUSTED. A reply's note arrived through a browser; the log
 * bounds it here and the page escapes it wherever it is drawn.
 */

const fs = require('node:fs')
const path = require('node:path')

const THREAD_SUFFIX = '.thread.jsonl'
const KINDS = ['turn', 'reply']
const MAX_NOTE = 4000
// What the thread keeps of pasted output; the attachment keeps it whole.
const MAX_OUTPUT = 8000
const MAX_LINE = 64 * 1024
// A log is read whole on every page view; past this the oldest lines are not
// read, and the page says how many were left out.
const MAX_LINES = 2000
// The most entries a thread shows open when no verdict has closed a phase.
const KEEP_OPEN = 40

function threadPath(outPath) {
  return outPath.replace(/\.html$/, '') + THREAD_SUFFIX
}

const text = (s, max) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, max) : null)

/**
 * Shape one line before it is written, or null when it is not one. Pure.
 * Only the fields the page draws are kept, each bounded.
 */
function shapeEntry(entry) {
  if (!entry || typeof entry !== 'object' || !KINDS.includes(entry.kind)) return null
  const at = text(entry.at, 40) || new Date().toISOString()
  if (entry.kind === 'turn') {
    return {
      kind: 'turn',
      at,
      turn: Number.isInteger(entry.turn) ? entry.turn : null,
      by: text(entry.by, 40),
      message: text(entry.message, 4000),
      reply: entry.reply && text(entry.reply.text, 2000) ? { text: text(entry.reply.text, 2000), changed: Boolean(entry.reply.changed) } : null,
      next: text(entry.next, 200),
      items: Array.isArray(entry.items)
        ? entry.items.slice(0, 12).map((i) => ({ id: text(i && i.id, 32), type: text(i && i.type, 16), title: text(i && i.title, 200) }))
        : [],
    }
  }
  const item = entry.item && typeof entry.item === 'object' ? { id: text(entry.item.id, 32), type: text(entry.item.type, 16), title: text(entry.item.title, 200) } : null
  return {
    kind: 'reply',
    at,
    item,
    chip: text(entry.chip, 200),
    note: text(entry.note, MAX_NOTE),
    via: entry.via === 'tab' ? 'tab' : 'page',
    code: text(entry.code == null ? null : String(entry.code), 64),
    // A message queued to an agent's inbox (phase 2): the session it went to,
    // which is where its delivery mark is read.
    queued: Boolean(entry.queued),
    session: text(entry.session, 200),
    // A run control pressed in the reply box (feat-hub-run-controls): its
    // name, from the fixed four, so the page derives its receipt.
    control: ['pause', 'stop', 'resume', 'resume-auto'].includes(entry.control) ? entry.control : null,
    // A screenshot sent with it (phase 5): the stored id, and only one of the
    // shape attach.js names, so the page never links to a name a client chose.
    image: typeof entry.image === 'string' && /^img-[0-9a-f]{16}\.(png|jpg|webp)$/.test(entry.image) ? entry.image : null,
    // Pasted output (phase 4): its size, the first of it, and the file that
    // holds it whole under `<spec>.attachments/`.
    output:
      entry.output && typeof entry.output === 'object' && text(entry.output.text, MAX_OUTPUT)
        ? { lines: Number.isInteger(entry.output.lines) && entry.output.lines > 0 ? entry.output.lines : 1, text: text(entry.output.text, MAX_OUTPUT), file: text(entry.output.file, 80) }
        : null,
  }
}

/**
 * Append one line. Never throws: the log is the thread's memory, and a write
 * that failed must not fail the answer it records. Returns whether it wrote.
 */
function appendThread(outPath, entry, { fsImpl = fs } = {}) {
  const shaped = shapeEntry(entry)
  if (!shaped) return false
  try {
    const file = threadPath(outPath)
    fsImpl.mkdirSync(path.dirname(file), { recursive: true })
    fsImpl.appendFileSync(file, JSON.stringify(shaped) + '\n')
    return true
  } catch {
    return false
  }
}

/**
 * Every line, oldest first: `{ entries, unreadable, skipped, present }`.
 * `unreadable` counts lines that would not parse or are not a known kind;
 * `skipped` counts the oldest lines past `MAX_LINES`. A missing file is an
 * empty thread. Never throws.
 */
function readThread(outPath, { fsImpl = fs } = {}) {
  let raw
  try {
    raw = fsImpl.readFileSync(threadPath(outPath), 'utf8')
  } catch {
    return { entries: [], unreadable: 0, skipped: 0, present: false }
  }
  let lines = raw.split('\n').filter((l) => l.trim())
  const skipped = Math.max(0, lines.length - MAX_LINES)
  if (skipped) lines = lines.slice(skipped)
  const entries = []
  let unreadable = 0
  for (const line of lines) {
    if (line.length > MAX_LINE) {
      unreadable++
      continue
    }
    try {
      const shaped = shapeEntry(JSON.parse(line))
      if (shaped) entries.push(shaped)
      else unreadable++
    } catch {
      unreadable++
    }
  }
  return { entries, unreadable, skipped, present: true }
}

/**
 * Split a thread into what folds and what shows. Pure.
 *
 * THE THREAD GROWS; IT NEVER RE-LAYS OUT (decision 11). Only what a finished
 * phase closed folds: everything up to and including the latest verdict sent
 * on a review. Every turn since stays open, so a new message is added below
 * what the reader has already read instead of folding it away. A thread with
 * no verdict in it folds nothing, except that past `keep` entries the oldest
 * fold, so a long run without a review still opens near its end.
 *
 * WHAT COULD MAKE THIS FOLD TOO LITTLE: a verdict sent from the tab, not the
 * page, leaves no reply line, so the phase it closed is not seen as closed.
 * That errs toward showing more, never toward hiding the turn being read.
 *
 * @returns {{ earlier: object[], recent: object[], earlierTurns: number }}
 */
function foldThread(entries, { keep = KEEP_OPEN } = {}) {
  const list = Array.isArray(entries) ? entries : []
  let cut = 0
  list.forEach((e, k) => {
    if (e && e.kind === 'reply' && e.item && e.item.type === 'review') cut = k + 1
  })
  // A verdict that is the newest line closes a phase the agent has not yet
  // answered: keep the turn it answered open until the agent replies.
  if (cut === list.length) {
    let t = -1
    list.forEach((e, k) => {
      if (e && e.kind === 'turn' && k < cut) t = k
    })
    cut = Math.max(0, t)
  }
  if (list.length - cut > keep) cut = list.length - keep
  const earlier = list.slice(0, cut)
  return { earlier, recent: list.slice(cut), earlierTurns: earlier.filter((e) => e.kind === 'turn').length }
}

// ── receipts (phase 2) ───────────────────────────────────────────────────────
//
// EVERY SENT MESSAGE GETS A RECEIPT, AND EVERY WORD OF IT IS DERIVED (decision
// 4). Sent is the reply's own time. Picked up is when the store that holds the
// answer says it was claimed: a question's `claimedAt`, a step entry's, the
// verdict decision carrying the pass's code, a wait that woke on the code, an
// inbox message's delivery mark. Replying is picked up with the agent still on
// it. Replied is a newer turn from the agent in the log.
//
// WHAT COULD MAKE A RECEIPT LIE: a store that cannot be read gives no pick-up
// time, so the receipt stays at Sent and, after two minutes, says so. That
// errs toward "not picked up", which costs the reader a look in the tab; it
// never claims an answer was read when nobody can tell
// (`.claude/rules/negative-checks.md` rule 4).

const STALL_MS = 2 * 60 * 1000

/**
 * Where one reply has got to. Pure.
 *
 * @param reply  a `reply` line
 * @param ctx    `{ picked: Map<code, at>, entries, agent, now }`: `entries` is
 *               the whole thread (a later turn means replied), `agent` the
 *               bound agent or null/undefined.
 * @returns {{ state, sentAt, pickedAt, stallAt }} where state is `replied`,
 *          `replying`, `picked-up`, `queued`, `waiting` or `stalled`.
 */
function receiptOf(reply, { picked = new Map(), entries = [], agent = undefined, now = Date.now() } = {}) {
  const sentAt = reply.at
  const stallAt = new Date(Date.parse(sentAt) + STALL_MS).toISOString()
  const base = { sentAt, pickedAt: null, stallAt }
  if ((entries || []).some((e) => e && e.kind === 'turn' && String(e.at) > String(sentAt))) return { ...base, state: 'replied' }
  const at = reply.code ? picked.get(String(reply.code)) : undefined
  if (at) {
    const pickedAt = at === 'unknown' ? null : at
    // A gone agent picked it up and stopped: the receipt says picked up, and
    // never that it is still replying.
    const gone = agent && agent.state === 'gone'
    return { ...base, pickedAt, state: gone ? 'picked-up' : 'replying' }
  }
  if (Number.isFinite(Date.parse(sentAt)) && now - Date.parse(sentAt) >= STALL_MS) return { ...base, state: 'stalled' }
  return { ...base, state: reply.queued ? 'queued' : 'waiting' }
}

module.exports = { THREAD_SUFFIX, MAX_NOTE, MAX_LINES, KEEP_OPEN, STALL_MS, threadPath, shapeEntry, appendThread, readThread, foldThread, receiptOf }
