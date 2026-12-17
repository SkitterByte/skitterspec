'use strict'

/**
 * `skitterspec agent wait --since <t>` (feat-agent-inbox phase 2): the ONE
 * background wait an idle agent session keeps armed. It exits, and so wakes
 * the session, on whichever arrives first:
 *
 *   message   a message typed for this session on its hub page (any not yet
 *             delivered, whenever it was queued)
 *   review    a review verdict for any spec it watches, sent since <t>
 *   ask       an answer to one of those specs' questions, sent since <t>
 *   steps     a press on one of those specs' Steps tabs (a result, Done, a
 *             problem), sent since <t>
 *
 * WHICH SPECS (bug-agent-wait-one-spec): every one the session owes an
 * answer on, not one of them. There is one wait per session, so a spec it
 * leaves out is a page that can never wake it.
 *
 * It replaces the bare `spec-env review wait` for an agent session rather
 * than running beside it (decision 3), so there is one wait per session,
 * never two. A second `agent wait` for the same session is refused while the
 * first one's process lives.
 *
 * THE LOCK: `<hub state dir>/waits/<session>.json`, `{ pid, since, at }`.
 * The Stop hook reads it to tell whether a wait is armed, so its shape is
 * shared with `assets/hooks/agent-inbox.cjs` and kept equal by tests.
 *
 * WHAT WOULD FOOL THE LOCK: a pid reused by an unrelated process after the
 * wait died without removing its file. The lock then reads as held, a second
 * wait is refused, and the Stop hook does not ask for one. The cost is a
 * session that is not woken until its next prompt, never two waits; and
 * `--force` takes a lock over by hand.
 *
 * It claims nothing. It names what arrived and the command that claims it,
 * exactly as the review and ask waits do.
 */

const fs = require('node:fs')
const path = require('node:path')

const WAITS_DIR = 'waits'
const POLL_MS = 400
const HEARTBEAT_MS = 5 * 60_000

const lockFile = (stateDir, session) => path.join(stateDir, WAITS_DIR, `${session}.json`)

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: it exists, but is not ours to signal.
    return Boolean(error && error.code === 'EPERM')
  }
}

/** The wait armed for `session`, `{ pid, since, at }`, or null. */
function armedWait(stateDir, session, { alive = pidAlive } = {}) {
  try {
    const rec = JSON.parse(fs.readFileSync(lockFile(stateDir, session), 'utf8'))
    return rec && alive(rec.pid) ? rec : null
  } catch {
    return null
  }
}

/**
 * Take the lock for this process. `{ ok: true }` or `{ ok: false, holder }`
 * when a live wait already holds it. A dead holder's lock is taken over.
 */
function takeLock(stateDir, session, { since, pid = process.pid, now = new Date(), alive = pidAlive, force = false } = {}) {
  const file = lockFile(stateDir, session)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const rec = JSON.stringify({ pid, since, at: now.toISOString() }) + '\n'
  try {
    fs.writeFileSync(file, rec, { flag: 'wx' })
    return { ok: true }
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw error
  }
  const holder = armedWait(stateDir, session, { alive })
  if (holder && holder.pid !== pid && !force) return { ok: false, holder }
  const tmp = `${file}.${pid}.tmp`
  fs.writeFileSync(tmp, rec)
  fs.renameSync(tmp, file)
  return { ok: true }
}

/** Drop the lock, only when this process still holds it. */
function releaseLock(stateDir, session, pid = process.pid) {
  const file = lockFile(stateDir, session)
  try {
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (rec && rec.pid === pid) fs.unlinkSync(file)
  } catch {
    // already gone, or not ours
  }
}

/**
 * What has arrived, earliest first: `[{ kind, code, at }]`. Pure but for the
 * reads. A store that will not parse contributes nothing, never an arrival.
 */
function arrivals({ stateDir, session, since, spec = null, project = null, specs = null }) {
  const out = []
  const inbox = require('./hub/inbox.js')
  for (const m of inbox.listMessages(stateDir, session)) if (!m.deliveredAt) out.push({ kind: 'message', code: m.id, at: m.at })
  for (const on of watchList(specs, { spec, project })) out.push(...specArrivals({ since, ...on }).map((x) => ({ ...x, spec: on.spec })))
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

/**
 * The specs to watch, `[{ spec, project }]`, deduped and with the unusable
 * ones dropped. Pure. Takes a list, a single `{ spec, project }` or nothing.
 */
function watchList(specs, fallback = {}) {
  const list = Array.isArray(specs) ? specs : [specs || fallback]
  const seen = new Set()
  const out = []
  for (const on of list) {
    if (!on || !on.spec || !on.project) continue
    const key = `${on.project}\0${on.spec}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ spec: on.spec, project: on.project })
  }
  return out
}

/** What has arrived on one spec's page since <since>. Pure but for the reads. */
function specArrivals({ since, spec, project }) {
  const out = []
  const review = require('./env/review.js')
  const ask = require('./env/ask.js')
  const page = review.reviewOutPath(project, spec)
  const from = Date.parse(since)
  const inWindow = (at) => Number.isFinite(Date.parse(at)) && Date.parse(at) >= from
  const p = review.readPending(page, spec)
  if (p && !p.corrupt && p.pending) for (const x of p.pending.passes || []) if (inWindow(x.at)) out.push({ kind: 'review', code: x.code, at: x.at })
  const q = ask.readQuestions(page, spec)
  if (q && !q.corrupt && q.store) for (const x of ask.heldAnswers(q.store)) if (inWindow(x.at)) out.push({ kind: 'ask', code: x.code, at: x.at })
  const steps = require('./env/steps.js')
  const st = steps.readSteps(page, spec)
  if (st && !st.corrupt && st.store) for (const x of steps.heldEntries(st.store)) if (inWindow(x.at)) out.push({ kind: 'steps', code: x.code || x.id, at: x.at })
  return out
}

/** The command that picks up what arrived. Pure. */
function claimCommand(hit, { spec, since }) {
  if (hit.kind === 'message') return 'skitterspec agent inbox --claim'
  if (hit.kind === 'review') return `skitterspec spec-env review ${spec} --claim-since ${since}`
  if (hit.kind === 'steps') return `skitterspec spec-env steps ${spec} --claim-since ${since}`
  return `skitterspec spec-env ask ${spec} --claim-since ${since} --all`
}

/**
 * Wait until something arrives. Takes the lock first and always drops it.
 *
 *   { state: 'arrived', kind, code, at }
 *   { state: 'busy', holder }      another wait holds this session
 *   { state: 'unusable' }          --since is not a timestamp
 *   { state: 'timeout' }           only when a timeout was asked for
 */
async function agentWait({ stateDir, session, since, spec = null, project = null, target = null, timeoutMs = null, pollMs = POLL_MS, sleep = null, now = () => Date.now(), onHeartbeat = null, heartbeatMs = HEARTBEAT_MS, alive = pidAlive, force = false, pid = process.pid } = {}) {
  if (!Number.isFinite(Date.parse(since))) return { state: 'unusable' }
  const lock = takeLock(stateDir, session, { since, pid, alive, force })
  if (!lock.ok) return { state: 'busy', holder: lock.holder }
  const nap = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)))
  // THE PAGE'S STAMPS (bug-agent-wait-no-stamp). The spec's page tells "sent"
  // from "nobody is listening" by `<spec>.wait-<kind>.json` beside it, which
  // `spec-env review|ask|steps wait` write. This wait stands in for all
  // three, so it stamps all three on the page of the spec it watches, moves
  // them when that spec changes, and ends them with the code it woke on.
  // Every watched page is stamped, and only the one it woke on carries the
  // code. A wait on no spec stamps nothing. WHAT WOULD FOOL THIS: a kill that
  // cannot be caught leaves a stamp unended; `readWaits` checks its pid.
  const turn = require('./env/turn.js')
  const review = require('./env/review.js')
  const STAMPED = ['review', 'ask', 'steps']
  const stamped = new Map() // page -> spec
  const endStamp = (page, hit = null) => {
    const mine = hit && hit.spec === stamped.get(page)
    for (const kind of STAMPED) turn.endWaitStamp(page, kind, { code: mine && hit.kind === kind ? hit.code : null })
    stamped.delete(page)
  }
  const endStamps = (hit = null) => {
    for (const page of [...stamped.keys()]) endStamp(page, hit)
  }
  const stampFor = (list) => {
    const want = new Map(list.map((on) => [review.reviewOutPath(on.project, on.spec), on.spec]))
    for (const page of [...stamped.keys()]) if (!want.has(page)) endStamp(page)
    for (const [page, s] of want) {
      if (stamped.has(page)) continue
      try {
        fs.mkdirSync(path.dirname(page), { recursive: true })
      } catch {}
      for (const kind of STAMPED) turn.startWaitStamp(page, kind, { since, pid })
      stamped.set(page, s)
    }
  }
  const onSignal = (sig) => {
    endStamps()
    releaseLock(stateDir, session, pid)
    process.exit(sig === 'SIGINT' ? 130 : 143)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  const startedAt = now()
  const deadline = timeoutMs === null ? null : startedAt + timeoutMs
  let beats = 0
  try {
    for (;;) {
      // WHOSE VERDICTS WAKE IT IS ASKED ON EVERY POLL when the caller gave a
      // `target`: a session that finishes one spec and starts the next keeps
      // this one wait, and a verdict for the spec it is on NOW is the one it
      // owes an answer to. Read once at the start, the wait went on listening
      // for the spec it had left, and a Complete sat unclaimed for hours.
      // WHAT WOULD FOOL THIS: a binding that cannot be read answers no spec,
      // so only a message wakes the wait (the harmless branch).
      // `target` answers a list: the session's every spec, re-read each poll.
      const list = watchList(target ? target() : null, { spec, project })
      stampFor(list)
      const hit = arrivals({ stateDir, session, since, specs: list })[0]
      if (hit) {
        endStamps(hit)
        return { state: 'arrived', ...hit }
      }
      if (deadline !== null && now() >= deadline) return { state: 'timeout' }
      if (onHeartbeat && heartbeatMs > 0) {
        const due = Math.floor((now() - startedAt) / heartbeatMs)
        if (due > beats) {
          beats = due
          onHeartbeat({ elapsedMs: now() - startedAt })
        }
      }
      await nap(deadline === null ? pollMs : Math.max(0, Math.min(pollMs, deadline - now())))
    }
  } finally {
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    endStamps()
    releaseLock(stateDir, session, pid)
  }
}

module.exports = { WAITS_DIR, lockFile, pidAlive, armedWait, takeLock, releaseLock, arrivals, watchList, claimCommand, agentWait }
