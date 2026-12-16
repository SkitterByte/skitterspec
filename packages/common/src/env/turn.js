'use strict'

/**
 * The agent's turn (feat-turn-engine): when an agent stops for the reader, it
 * posts one ordered list of what it needs, which the spec page and the hub
 * read. `<spec>.turn.json` sits beside the review page's other sidecars, never
 * in the spec's folder: it is rewritten after every item (decision 1).
 *
 * THE AGENT SAYS WHAT AND IN WHAT ORDER; THE ENGINE SAYS WHERE IT GOT TO
 * (decision 3). A post is `{ message, items: [{ type, title, ref }] }`. Each
 * item's state (done, current, later), whether it is new, and the turn number
 * are derived here from the answer files the items point at (decision 2):
 *
 * - `question` → `{ question: "q3" }`, done once its answer is claimed;
 * - `steps`, `message`, `wait` → `{ phase, step }` (or `step: [1, 2]`), done
 *   once every step is ticked, or its press was read: Done or Sent claimed, a
 *   result or problem judged pass;
 * - `proof` → `{ phase }`, done once Passed is ticked or its press was read;
 * - `review` → `{ phases: [5, 6] }`, done once a verdict was recorded after
 *   the item first appeared, and the gate has not been armed for it since.
 *   One item, however many phases (decision 9).
 *
 * ONLY THE CURRENT ITEM IS ANSWERABLE FROM A PAGE (decision 4). The gate is
 * the turn as POSTED, not a live re-derivation: once the reader answers the
 * current item, nothing else opens until the agent takes its turn and posts
 * again. That is what keeps two answers from crossing.
 */

const fs = require('node:fs')
const path = require('node:path')
const { readSidecar, writeSidecar } = require('./sidecar.js')

const TURN_VERSION = 1
const TURN_SUFFIX = '.turn.json'
const TYPES = ['question', 'steps', 'message', 'wait', 'proof', 'review']
const STEP_TYPES = ['steps', 'message', 'wait']
const MAX_ITEMS = 12
const MAX_MESSAGE = 4000
const MAX_TITLE = 200
const MAX_REPLY = 2000
const MAX_BY = 40
// The Next line (feat-hub-thread): one line saying what is expected next.
const MAX_NEXT = 200
const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

function turnPath(outPath) {
  return outPath.replace(/\.html$/, '') + TURN_SUFFIX
}

/** Never throws. No file is `present: false`: no turn is posted. */
function readTurn(outPath, specFolder) {
  return readSidecar(
    turnPath(outPath),
    () => null,
    (parsed) => ({ ...parsed, version: parsed.version || TURN_VERSION, spec: parsed.spec || specFolder, items: Array.isArray(parsed.items) ? parsed.items.filter((i) => i && typeof i === 'object') : [] }),
  )
}

function writeTurn(outPath, turn) {
  return writeSidecar(turnPath(outPath), turn)
}

const isText = (s) => typeof s === 'string' && s.trim().length > 0
const posInt = (v) => Number.isInteger(v) && v > 0 && v < 100

/** The id an item gets when the post names none: its ref, spelled short. Pure. */
function refId(type, ref) {
  if (type === 'question') return String(ref.question).toLowerCase()
  if (type === 'review') return `review-${ref.phases.join('-')}`
  if (type === 'proof') return `p${ref.phase}-proof`
  return `p${ref.phase}s${ref.steps.join('-')}`
}

/** Shape one item's ref by its type, or say why it is not one. Pure. */
function shapeRef(type, ref) {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return { reason: 'each item needs a ref saying what it is about' }
  if (type === 'question') return isText(ref.question) && /^q\d{1,4}$/.test(ref.question) ? { ref: { question: ref.question } } : { reason: 'a question item names its question id, e.g. { "question": "q3" }' }
  if (type === 'review') {
    const phases = Array.isArray(ref.phases) ? ref.phases : posInt(ref.phase) ? [ref.phase] : null
    if (!phases || !phases.length || !phases.every(posInt)) return { reason: 'a review item names its phases, e.g. { "phases": [5] }' }
    return { ref: { phases: [...new Set(phases)].sort((a, b) => a - b) } }
  }
  if (!posInt(ref.phase)) return { reason: `a ${type} item names its phase` }
  if (type === 'proof') return { ref: { phase: ref.phase } }
  const steps = Array.isArray(ref.step) ? ref.step : [ref.step]
  if (!steps.length || !steps.every(posInt)) return { reason: `a ${type} item names its step, or a list of steps` }
  return { ref: { phase: ref.phase, steps: [...new Set(steps)].sort((a, b) => a - b) } }
}

/**
 * Shape a turn as a skill posts it. Pure. Bounds every text the page will
 * show; the page escapes it wherever it is drawn.
 * @returns {{ ok: true, turn: { message, by, items } } | { ok: false, reason: string }}
 */
function validateTurn(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'a turn is a JSON object' }
  if (!isText(raw.message)) return { ok: false, reason: 'a turn needs its message, in your own words' }
  if (raw.message.length > MAX_MESSAGE) return { ok: false, reason: `the message is longer than ${MAX_MESSAGE} characters` }
  if (raw.by !== undefined && raw.by !== null && (typeof raw.by !== 'string' || raw.by.length > MAX_BY)) return { ok: false, reason: `by is a short name, at most ${MAX_BY} characters` }
  if (raw.next !== undefined && raw.next !== null && (typeof raw.next !== 'string' || raw.next.length > MAX_NEXT)) return { ok: false, reason: `next is one line, at most ${MAX_NEXT} characters` }
  if (!Array.isArray(raw.items)) return { ok: false, reason: 'items is a list' }
  if (raw.items.length > MAX_ITEMS) return { ok: false, reason: `at most ${MAX_ITEMS} items` }
  const items = []
  for (const [k, it] of raw.items.entries()) {
    const n = k + 1
    if (!it || typeof it !== 'object' || Array.isArray(it)) return { ok: false, reason: `item ${n} is not an object` }
    if (!TYPES.includes(it.type)) return { ok: false, reason: `item ${n}'s type is one of ${TYPES.join(', ')}` }
    if (!isText(it.title)) return { ok: false, reason: `item ${n} needs a title` }
    if (it.title.length > MAX_TITLE) return { ok: false, reason: `item ${n}'s title is longer than ${MAX_TITLE} characters` }
    const shaped = shapeRef(it.type, it.ref)
    if (shaped.reason) return { ok: false, reason: `item ${n}: ${shaped.reason}` }
    const id = it.id === undefined || it.id === null ? refId(it.type, shaped.ref) : it.id
    if (typeof id !== 'string' || !ID_RE.test(id)) return { ok: false, reason: `item ${n}'s id is short lowercase letters, digits and dashes` }
    if (items.some((x) => x.id === id)) return { ok: false, reason: `id "${id}" is used twice; give one of them an id` }
    items.push({ id, type: it.type, title: it.title.trim(), ref: shaped.ref })
  }
  return { ok: true, turn: { message: raw.message.trim(), by: isText(raw.by) ? raw.by.trim() : null, next: isText(raw.next) ? raw.next.trim().replace(/\s+/g, ' ') : null, items } }
}

// ── what the answer files say ────────────────────────────────────────────────

/**
 * Every step of every phase file, done or not, and each proof: what a ref is
 * checked against. `manual.guide` lists only OPEN steps, so a ref missing from
 * it may be done or may not exist; this reads both. null where the spec's
 * folder cannot be read, which is cannot-tell and never "no such step".
 */
function readPhases(specDir) {
  const { guideSteps } = require('./manual.js')
  const { phaseIsDone } = require('./resolve.js')
  const { readProof } = require('./phases.js')
  let names
  try {
    names = fs.readdirSync(specDir).filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
  } catch {
    return null
  }
  // No phase files is an inline layout (a single-pass bug fix keeps its Fix
  // in the overview), not a spec with no phases: refs cannot be checked, so
  // none is refused (bug-turn-after-teardown).
  if (!names.length) return null
  const out = new Map()
  for (const name of names) {
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      return null
    }
    const done = phaseIsDone(text)
    const steps = guideSteps(text.split('\n')).map((s, i) => ({ n: i + 1, done: done || Boolean(s.done) }))
    const p = readProof(text)
    out.set(Number(name.slice(0, 2)), { done, steps, proof: p ? { passed: done || Boolean(p.passed) } : null })
  }
  return out
}

/**
 * Everything derivation reads, from disk. Each store keeps the sidecar's three
 * states: a corrupt one is passed on as corrupt, never as empty.
 */
function turnContext(outPath, specFolder, specDir) {
  const ask = require('./ask.js')
  const steps = require('./steps.js')
  const { readNotes, readPending, readGate } = require('./review.js')
  const q = ask.readQuestions(outPath, specFolder)
  const s = steps.readSteps(outPath, specFolder)
  const n = readNotes(outPath, specFolder)
  const p = readPending(outPath, specFolder)
  const g = readGate(outPath, specFolder)
  return {
    // The review gate, for a review armed again after its last verdict. An
    // unreadable gate is null: cannot tell, so the verdicts decide alone.
    gate: g.corrupt ? null : { armed: g.gate.armed, armedAt: g.gate.armedAt, phase: g.gate.phase },
    passes: p.corrupt ? null : (p.pending.passes || []).filter((x) => x && x.code).map((x) => ({ code: x.code, at: x.at })),
    questions: q.corrupt ? null : q.store.questions,
    entries: s.corrupt ? null : s.store.entries,
    decisions: n.corrupt ? null : Array.isArray(n.notes.decisions) ? n.notes.decisions : [],
    phases: specDir ? readPhases(specDir) : null,
  }
}

/**
 * A ref that names nothing the spec has, or null when it resolves — or when
 * the lookup could not see (a store or folder unreadable). Pure. Refusing a
 * post on an absence is an accusation, so only an absence from a store that
 * was read counts (`.claude/rules/negative-checks.md` rule 1).
 */
function unresolved(item, ctx) {
  const r = item.ref
  if (item.type === 'question') {
    if (!ctx.questions) return null
    return ctx.questions.some((q) => q.id === r.question) ? null : `there is no question ${r.question}; post it with spec-env ask first`
  }
  if (!ctx.phases) return null
  const phases = item.type === 'review' ? r.phases : [r.phase]
  for (const p of phases) if (!ctx.phases.has(p)) return `the spec has no phase ${p}`
  if (item.type === 'proof') return ctx.phases.get(r.phase).proof ? null : `phase ${r.phase} has no proof`
  if (STEP_TYPES.includes(item.type)) {
    const have = ctx.phases.get(r.phase).steps
    for (const s of r.steps) if (!have.some((x) => x.n === s)) return `phase ${r.phase} has no manual step ${s}`
  }
  return null
}

const read = (e) => Boolean(e.claimedAt)
const passed = (e) => e.verdict && e.verdict.kind === 'pass'

/** Has the reader's part of one step been taken in? Pure. */
function stepDone(ctx, phase, n) {
  const p = ctx.phases && ctx.phases.get(phase)
  const s = p && p.steps.find((x) => x.n === n)
  if (s && s.done) return true
  return (ctx.entries || []).some((e) => e.phase === phase && e.step === n && read(e) && (e.kind === 'done' || e.kind === 'sent' || passed(e)))
}

/**
 * Is an item done, and with what? Pure. `{ done: false }`, or
 * `{ done: true, answer: { text, at } | null }` — the one line a done item
 * folds to on the page.
 */
function itemDone(item, ctx, since) {
  const r = item.ref
  if (item.type === 'question') {
    const q = (ctx.questions || []).find((x) => x.id === r.question)
    if (!q || !q.answer || !q.answer.claimedAt) return { done: false }
    const a = q.answer
    const label = a.option !== null && a.option !== undefined ? (q.options.find((o) => o.value === a.option) || {}).label || a.option : null
    return { done: true, answer: { text: label ? (a.text ? `${label} — ${a.text}` : label) : a.text, at: a.at } }
  }
  if (item.type === 'review') {
    const d = (ctx.decisions || []).filter((x) => x && x.at && (!since || String(x.at) >= String(since)))
    if (!d.length) return { done: false }
    const last = d[d.length - 1]
    // ARMED AGAIN SINCE (bug-rearmed-review-shown-done): a phase that stopped
    // at its manual steps is committed from the page, then armed for its
    // review once the steps pass. The re-posted item keeps its first `since`,
    // so that earlier Commit would answer the review the gate now waits on.
    // An arming of this item's phase later than the last verdict owes a new
    // one. WHAT WOULD FOOL THIS: a gate armed for another phase, which is
    // skipped, and an unreadable gate, which is null and leaves it done.
    const g = ctx.gate
    const forThis = g && g.armed && g.armedAt && (g.phase === null || g.phase === undefined || r.phases.map(String).includes(String(g.phase)))
    if (forThis && String(g.armedAt) > String(last.at)) return { done: false }
    return { done: true, answer: { text: String(last.verdict), at: last.at } }
  }
  if (item.type === 'proof') {
    const p = ctx.phases && ctx.phases.get(r.phase)
    const press = (ctx.entries || []).filter((e) => e.phase === r.phase && e.step === 0 && read(e) && (e.kind === 'passed' || passed(e)))
    if (!(p && p.proof && p.proof.passed) && !press.length) return { done: false }
    return { done: true, answer: press.length ? { text: press[press.length - 1].kind, at: press[press.length - 1].at } : null }
  }
  if (!r.steps.every((n) => stepDone(ctx, r.phase, n))) return { done: false }
  const last = (ctx.entries || []).filter((e) => e.phase === r.phase && r.steps.includes(e.step) && read(e)).pop()
  return { done: true, answer: last ? { text: last.text ? last.text.split('\n')[0].slice(0, MAX_TITLE) : last.kind, at: last.at } : null }
}

/**
 * The whole turn, from a validated post, the previous turn and the answer
 * files. Pure.
 *
 * - `turn` counts up from the previous one.
 * - An item keeps the `since` it first appeared with, so a review's verdict is
 *   read from when the review was asked for, however many re-posts later.
 * - `new` marks an item the previous turn did not have. The first turn marks
 *   nothing: everything is new, so nothing is.
 */
function deriveTurn(post, prev, ctx, { at, spec, reply = null }) {
  const before = prev && Array.isArray(prev.items) ? prev.items : null
  let current = false
  const items = post.items.map((it) => {
    const was = before ? before.find((x) => x.id === it.id) : null
    const since = was && was.since ? was.since : at
    const d = itemDone(it, ctx, since)
    let state
    if (d.done) state = 'done'
    else if (!current) {
      state = 'current'
      current = true
    } else state = 'later'
    return {
      ...it,
      state,
      new: Boolean(before && !was),
      since,
      ...(d.done && d.answer ? { answer: d.answer } : {}),
    }
  })
  return {
    version: TURN_VERSION,
    spec,
    turn: prev && Number.isInteger(prev.turn) ? prev.turn + 1 : 1,
    by: post.by,
    posted: at,
    message: post.message,
    next: post.next || null,
    items,
    reply,
  }
}

/**
 * The posted turn with its items' states derived again, or null when nothing
 * moved. Pure. The turn's number, its time, its message and each item's
 * `since` are the post's and stay as they were: this is the same turn, read
 * against what has happened since. `review arm` runs it, because a turn is
 * posted before the gate is armed, and a review that the arming re-opens
 * would otherwise stay drawn as done until the next post
 * (bug-rearmed-review-shown-done).
 */
function refreshTurn(store, ctx) {
  if (!store || !Array.isArray(store.items) || !store.items.length) return null
  let current = false
  let moved = false
  const items = store.items.map((it) => {
    if (!it || !it.ref || !TYPES.includes(it.type)) return it
    const d = itemDone(it, ctx, it.since || store.posted || null)
    let state
    if (d.done) state = 'done'
    else if (!current) {
      state = 'current'
      current = true
    } else state = 'later'
    const next = { ...it, state }
    if (d.done && d.answer) next.answer = d.answer
    else delete next.answer
    if (next.state !== it.state || JSON.stringify(next.answer || null) !== JSON.stringify(it.answer || null)) moved = true
    return next
  })
  return moved ? { ...store, items } : null
}

/** The reply to the last item, as `--reply` and `--changed` give it. Pure. */
function shapeReply(text, changed, at) {
  if (text === undefined || text === null) return { reply: null }
  if (!isText(text)) return { reason: '--reply needs its text' }
  if (text.length > MAX_REPLY) return { reason: `the reply is longer than ${MAX_REPLY} characters` }
  return { reply: { text: text.trim(), changed: Boolean(changed), at } }
}

const currentItem = (turn) => (turn && Array.isArray(turn.items) ? turn.items.find((i) => i.state === 'current') || null : null)

/** Does an answer land on this item? Pure. */
function targets(item, target) {
  if (target.kind === 'question') return item.type === 'question' && item.ref.question === target.id
  if (target.kind === 'review') return item.type === 'review'
  if (target.kind === 'step') {
    if (target.step === 0) return item.type === 'proof' && item.ref.phase === target.phase
    return STEP_TYPES.includes(item.type) && item.ref.phase === target.phase && item.ref.steps.includes(target.step)
  }
  return false
}

/**
 * Why a page or hub answer may not land, or null when it may (decision 4).
 * Pure. Only an item the posted turn holds as LATER is refused: an answer to
 * the current item lands; one to something the turn does not mention is not
 * this rule's business, and its own store judges it. No turn, or a turn with
 * nothing current, refuses nothing — today's behaviour, unchanged.
 */
function orderRefusal(turn, target) {
  if (!turn || !Array.isArray(turn.items)) return null
  const cur = currentItem(turn)
  if (!cur) return null
  if (targets(cur, target)) return null
  const hit = turn.items.find((i) => i.state === 'later' && targets(i, target))
  if (!hit) return null
  return `not yet: "${hit.title}" comes after "${cur.title}", which needs you first`
}


// ── picked up (phase 2) ──────────────────────────────────────────────────────
//
// A RUNNING WAIT LEAVES A STAMP (decision 7), one file per kind of wait,
// `<spec>.wait-<kind>.json`, because a run stopped at its steps waits on the
// steps and the review at once, and two waits writing one file would lose one.
// It holds the wait's pid, when it started and ended, and the code it woke on.
//
// WHAT COULD MAKE A STAMP LIE: a wait killed hard (SIGKILL, a closed terminal)
// never writes `endedAt`, so its stamp reads as running. The pid check is what
// catches that: a stamp whose pid is gone is a wait that is gone. A pid reused
// by an unrelated process would read as alive, which errs toward "Sent", the
// harmless word (`.claude/rules/negative-checks.md` rule 4).

const WAIT_KINDS = ['review', 'ask', 'steps']
const PICKUP_GRACE_MS = 5000
const FALLBACK_MS = 2 * 60 * 1000

function waitStampPath(outPath, kind) {
  return outPath.replace(/\.html$/, '') + `.wait-${kind}.json`
}

/** Record a wait starting. Never throws: a stamp is a courtesy to the page. */
function startWaitStamp(outPath, kind, { since, pid = process.pid, at = new Date().toISOString() } = {}) {
  try {
    writeSidecar(waitStampPath(outPath, kind), { pid, kind, since: since || null, startedAt: at, endedAt: null, woke: null })
  } catch {}
}

/** Record a wait ending, and the code it woke on where there was one. Never throws. */
function endWaitStamp(outPath, kind, { code = null, at = new Date().toISOString() } = {}) {
  try {
    const file = waitStampPath(outPath, kind)
    const read = readSidecar(file, () => null, (x) => x)
    const prev = read.store && !read.corrupt ? read.store : { kind }
    writeSidecar(file, { ...prev, endedAt: at, woke: code ? { code, at } : prev.woke || null })
  } catch {}
}

/** Is this pid a live process? true, false, or null when the check cannot tell. */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    if (err && err.code === 'ESRCH') return false
    if (err && err.code === 'EPERM') return true
    return null
  }
}

/**
 * Every wait's stamp, read: `{ running, cannotTell, woke }`. `running` is a
 * positive signal (a stamp, not ended, whose pid is alive); `cannotTell` is a
 * stamp that would not parse or a pid the check could not read; `woke` maps
 * each code a wait woke on to when.
 */
function readWaits(outPath, { alive = pidAlive } = {}) {
  let running = false
  let cannotTell = false
  const woke = new Map()
  for (const kind of WAIT_KINDS) {
    const r = readSidecar(waitStampPath(outPath, kind), () => null, (x) => x)
    if (!r.present) continue
    if (r.corrupt || !r.store) {
      cannotTell = true
      continue
    }
    const w = r.store
    if (w.woke && w.woke.code) woke.set(String(w.woke.code), w.woke.at || null)
    if (w.endedAt) continue
    const live = alive(w.pid)
    if (live === true) running = true
    else if (live === null) cannotTell = true
  }
  return { running, cannotTell, woke }
}

/**
 * The reader's answer to the current item, given since the turn was posted:
 * `{ code, at, claimedAt }`, or null for none yet. Pure. Only answers after
 * `posted` count: one given before belongs to an earlier turn.
 */
function answerInFlight(turn, ctx) {
  const cur = currentItem(turn)
  if (!cur) return null
  const after = (at) => at && String(at) >= String(turn.posted)
  const r = cur.ref
  if (cur.type === 'question') {
    const q = (ctx.questions || []).find((x) => x.id === r.question)
    return q && q.answer && after(q.answer.at) ? { code: String(q.answer.code), at: q.answer.at, claimedAt: q.answer.claimedAt || null } : null
  }
  if (cur.type === 'review') {
    const held = (ctx.passes || []).filter((p) => after(p.at)).pop()
    if (held) return { code: String(held.code), at: held.at, claimedAt: null }
    const d = (ctx.decisions || []).filter((x) => x && after(x.at)).pop()
    return d ? { code: d.code ? String(d.code) : null, at: d.at, claimedAt: d.at } : null
  }
  const steps = cur.type === 'proof' ? [0] : r.steps
  const e = (ctx.entries || []).filter((x) => x.phase === r.phase && steps.includes(x.step) && after(x.at)).sort((a, b) => String(a.at).localeCompare(String(b.at))).pop()
  return e ? { code: String(e.id), at: e.at, claimedAt: e.claimedAt || null } : null
}

/**
 * Where the reader's answer to the current item has got to. Pure. null when
 * there is nothing to say: no turn, the turn is over, or no answer yet.
 *
 *   sent           held, and a wait is running (or it landed under 5s ago)
 *   picked-up      a wait woke on it, and the agent has not claimed it yet
 *   replying       claimed, and the agent has not posted again
 *   not-picked-up  held, and no wait is running; or, where the waits cannot
 *                  be read, held for over 2 minutes (`because: "cannot-tell"`)
 *
 * NOT PICKED UP COMES FROM THE WAIT, NOT A TIMER (decision 8). The timer is
 * only for a stamp the engine cannot read, and then it errs late.
 */
function turnStatus(turn, ctx, waits, { now = Date.now() } = {}) {
  if (!turn || !Array.isArray(turn.items)) return null
  const cur = currentItem(turn)
  const a = cur ? answerInFlight(turn, ctx) : null
  if (!a) return null
  const item = { id: cur.id, type: cur.type, title: cur.title }
  const age = Math.max(0, now - Date.parse(a.at))
  const base = { item, sentAt: a.at }
  if (a.claimedAt) return { state: 'replying', ...base, since: a.claimedAt }
  const woke = a.code && waits && waits.woke ? waits.woke.get(a.code) : undefined
  if (woke !== undefined) return { state: 'picked-up', ...base, since: woke || a.at }
  if (waits && waits.running) return { state: 'sent', ...base }
  if (!waits || waits.cannotTell) return age >= FALLBACK_MS ? { state: 'not-picked-up', ...base, because: 'cannot-tell' } : { state: 'sent', ...base }
  return age >= PICKUP_GRACE_MS ? { state: 'not-picked-up', ...base, because: 'no-wait' } : { state: 'sent', ...base }
}

/**
 * What the board and the hub carry for a spec with a posted turn: the current
 * item, how many follow it, and the status. Null without a turn. Pure.
 */
function turnSummary(turn, status) {
  if (!turn || !Array.isArray(turn.items)) return null
  const cur = currentItem(turn)
  return {
    turn: turn.turn || null,
    posted: turn.posted || null,
    current: cur ? { id: cur.id, type: cur.type, title: cur.title } : null,
    more: cur ? turn.items.filter((i) => i.state === 'later').length : 0,
    status: status || null,
  }
}

/**
 * Why an answer was not picked up, in words, from the agent on the spec
 * (decision 8). `agent` is the hub's join: an agent, null for "none is on it",
 * undefined for cannot tell. Pure.
 */
function unreadWords(agent, spec) {
  const resume = `/spec-resume ${spec}`
  if (agent === undefined) return { because: 'cannot-tell', text: 'Your answer is saved. Skitterspec cannot tell whether an agent is open on it.', resume }
  if (agent === null) return { because: 'no-agent', text: 'Your answer is saved. No agent is open on it; start one to carry on.', resume: null }
  const who = agent.name || 'Its agent'
  if (agent.state === 'working') return { because: 'busy', text: `Your answer is saved. ${who} is busy and will read it when it stops.`, resume: null }
  return { because: 'stuck', text: `Your answer is saved. ${who} may be stopped at a prompt in its tab. Type ${resume} there.`, resume }
}

/** What `turn show` prints. Pure. */
function formatTurn(spec, turn) {
  if (!turn) return `spec-env turn: ${spec} — no turn posted\n`
  const mark = { done: '✓', current: '▶', later: '·' }
  const out = [`spec-env turn: ${spec} — turn ${turn.turn}${turn.by ? ` by ${turn.by}` : ''}, posted ${turn.posted}`, '', ...turn.message.split('\n').map((l) => `  ${l}`), '']
  if (turn.reply) out.push(`  reply${turn.reply.changed ? ' (the plan changed)' : ''}: ${turn.reply.text}`, '')
  turn.items.forEach((i, k) => {
    out.push(`  ${mark[i.state] || '?'} ${k + 1}. ${i.type}: ${i.title}${i.new ? '  [new]' : ''}`)
    if (i.state === 'done' && i.answer) out.push(`       ${i.answer.text}${i.answer.at ? ` · ${i.answer.at}` : ''}`)
  })
  const cur = currentItem(turn)
  out.push('', cur ? `  current: ${cur.title}` : '  nothing left: the turn is over')
  return out.join('\n') + '\n'
}

module.exports = {
  TURN_SUFFIX,
  TYPES,
  MAX_ITEMS,
  turnPath,
  readTurn,
  writeTurn,
  validateTurn,
  readPhases,
  turnContext,
  unresolved,
  itemDone,
  deriveTurn,
  refreshTurn,
  shapeReply,
  currentItem,
  orderRefusal,
  targetsItem: targets,
  formatTurn,
  WAIT_KINDS,
  PICKUP_GRACE_MS,
  FALLBACK_MS,
  waitStampPath,
  startWaitStamp,
  endWaitStamp,
  pidAlive,
  readWaits,
  answerInFlight,
  turnStatus,
  turnSummary,
  unreadWords,
}
