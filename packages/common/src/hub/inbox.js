'use strict'

/**
 * An agent's inbox (feat-agent-inbox phase 1): messages typed for one session
 * from its page, kept on that session's machine until the session reads them.
 *
 *   <hub state dir>/inbox/<session id>/<id>.json        the message
 *   <hub state dir>/inbox/<session id>/<id>.delivered   its delivery mark
 *
 * One file per message, written to a temp name and renamed into place, so a
 * reader never sees half a message (decision 5).
 *
 * DELIVERY IS A MARK BESIDE THE MESSAGE, never a rewrite of it, and never a
 * delete. The mark is created exclusively (`wx`), so two hooks firing at once
 * (parallel tool calls) cannot both claim one message: the one whose create
 * succeeds delivers it, the other skips it. The message stays for the page to
 * show as delivered.
 *
 * THE HOOK READS THIS FORMAT WITHOUT REQUIRING THIS FILE. `agent-inbox.cjs` is
 * copied into each project and can require nothing of the engine's, so it
 * carries its own copy of the folder name, the suffixes and the claim. Tests
 * keep the two equal.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const INBOX_DIR = 'inbox'
const MESSAGE_SUFFIX = '.json'
const DELIVERED_SUFFIX = '.delivered'
const MAX_TEXT = 4000
// A session id is a file name here: no separators, no dot names.
const SAFE_SESSION = (s) => typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[/\\]|^\.\.?$/.test(s)
const SAFE_ID = /^[0-9]{13}-[0-9a-f]{8}$/

const sessionDir = (stateDir, session) => path.join(stateDir, INBOX_DIR, session)

/** The text as it will be queued, or `{ why }` when it cannot be. Pure. */
function cleanText(text) {
  const t = typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : ''
  if (!t) return { why: 'the message is empty' }
  if (t.length > MAX_TEXT) return { why: `the message is over ${MAX_TEXT} characters` }
  return { text: t }
}

/**
 * Queue one message for `session`. `{ ok: true, message }` or
 * `{ ok: false, why }`. Writes nothing on a refusal.
 */
function queueMessage(stateDir, { session, text, from = null, name = null, project = null, now = new Date(), mint = () => crypto.randomBytes(4).toString('hex') } = {}) {
  if (!stateDir) return { ok: false, why: 'there is no hub state directory' }
  if (!SAFE_SESSION(session)) return { ok: false, why: 'no session to send to' }
  const c = cleanText(text)
  if (c.why) return { ok: false, why: c.why }
  const id = `${String(now.getTime()).padStart(13, '0')}-${mint()}`
  const message = { id, session, name, project, from, text: c.text, at: now.toISOString() }
  const dir = sessionDir(stateDir, session)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, id + MESSAGE_SUFFIX)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(message, null, 2) + '\n')
  fs.renameSync(tmp, file)
  return { ok: true, message }
}

/**
 * Every message for `session`, oldest first, each with `deliveredAt` (null
 * while queued). A message that will not parse is skipped, never the list.
 * No folder is an empty inbox.
 */
function listMessages(stateDir, session, { fsImpl = fs } = {}) {
  if (!stateDir || !SAFE_SESSION(session)) return []
  const dir = sessionDir(stateDir, session)
  let names
  try {
    names = fsImpl.readdirSync(dir)
  } catch {
    return []
  }
  const marks = new Set(names.filter((n) => n.endsWith(DELIVERED_SUFFIX)).map((n) => n.slice(0, -DELIVERED_SUFFIX.length)))
  const out = []
  for (const n of names.filter((x) => x.endsWith(MESSAGE_SUFFIX)).sort()) {
    const id = n.slice(0, -MESSAGE_SUFFIX.length)
    if (!SAFE_ID.test(id)) continue
    try {
      const m = JSON.parse(fsImpl.readFileSync(path.join(dir, n), 'utf8'))
      if (!m || typeof m.text !== 'string') continue
      let deliveredAt = null
      if (marks.has(id)) {
        try {
          deliveredAt = JSON.parse(fsImpl.readFileSync(path.join(dir, id + DELIVERED_SUFFIX), 'utf8')).deliveredAt || 'unknown'
        } catch {
          // A mark whose body will not read still means delivered.
          deliveredAt = 'unknown'
        }
      }
      out.push({ ...m, id, deliveredAt })
    } catch {
      // half-written or hand-edited: skipped
    }
  }
  return out
}

/**
 * Claim one message as delivered. True when THIS call claimed it; false when
 * it was already claimed or the mark could not be written.
 */
function markDelivered(stateDir, session, id, now = new Date()) {
  if (!SAFE_SESSION(session) || !SAFE_ID.test(String(id))) return false
  try {
    fs.writeFileSync(path.join(sessionDir(stateDir, session), id + DELIVERED_SUFFIX), JSON.stringify({ deliveredAt: now.toISOString() }) + '\n', { flag: 'wx' })
    return true
  } catch {
    return false
  }
}

/**
 * Queue a message for the agent called `name`, judged from the heartbeats.
 * Refuses an agent that is gone or cannot be found, and a name two live
 * sessions answer to unless `project` tells them apart.
 *
 * WHAT WOULD FOOL THIS: a session that crashed without an `ended` beat reads
 * as live until its beat ages out (`hub/agents.js`), so a message can be
 * queued for a tab nobody will open again. It is kept, never lost, and the
 * page says queued rather than delivered.
 */
function sendToAgent(stateDir, { name, project = null, text, from = null, now = new Date(), proof = null } = {}) {
  const { readBeats, agentOf, proofFor } = require('./agents.js')
  const read = readBeats(stateDir)
  if (!read.ok) return { ok: false, why: `the heartbeats cannot be read (${read.why})` }
  // A session is named at start, before a beat carries it: the record has it.
  const rec = require('../env/agents.js').readAgents(stateDir)
  const names = new Map()
  if (rec.ok) for (const [s, e] of Object.entries(rec.sessions)) if (e && typeof e.code === 'string' && Number.isInteger(e.number)) names.set(s, `${e.code} ${e.number}`)
  const judge = { proof: proof || proofFor(stateDir), names }
  const shown = read.beats.map((b) => agentOf(b, now, judge)).filter((a) => a && a.name === name && (!project || a.project === project))
  if (!shown.length) return { ok: false, why: `no agent called ${name}${project ? ` in ${project}` : ''}` }
  const live = shown.filter((a) => a.state !== 'gone')
  if (!live.length) return { ok: false, why: `${name} is gone — not seen since ${shown[0].at}` }
  if (live.length > 1) return { ok: false, why: `${live.length} live sessions answer to ${name} — name the project with --project` }
  const a = live[0]
  return queueMessage(stateDir, { session: a.session, text, from, name: a.name, project: a.project, now })
}

module.exports = { INBOX_DIR, MESSAGE_SUFFIX, DELIVERED_SUFFIX, MAX_TEXT, cleanText, queueMessage, listMessages, markDelivered, sendToAgent, sessionDir }
