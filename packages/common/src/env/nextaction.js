'use strict'

/**
 * The one thing to do next for a spec, and where — the cell behind the `next`
 * column of `skitterspec epic status` and `skitterspec status` (spec
 * feat-epic-next, Decision 1).
 *
 * `nextAction` is pure: every input arrives already read, with `null` meaning
 * the reader could not tell. `readNextInputs` is the half that touches disk —
 * the gate, the pending store, the worktree's tree and its phase files — and
 * its io is injectable so the command layer is testable without a worktree.
 *
 * Positive signals only (`.claude/rules/negative-checks.md`). A verb is a
 * claim about the spec, so every input that is unreadable routes to
 * `cannot-tell` and never to a verb: telling someone to `/spec-complete` a spec
 * whose phase files could not be read is the accusation this exists to avoid.
 */

const fs = require('node:fs')
const path = require('node:path')

const { phaseIsDone, phaseIsCancelled } = require('./resolve.js')
const { readGate, readPending, gateState, readNotes, readRenderRecord, phaseNumber } = require('./review.js')
const { dirtyPaths } = require('./classify.js')
const { blockingNext, waitState } = require('./resume.js')
const { readRun } = require('./run.js')

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const tell = (state, why) => ({ verb: 'cannot-tell', state, command: null, link: null, why })

function backlogAction(spec, { waits = [], freeLanes = null, clashWith = [] }) {
  const unmet = waits.filter((w) => w.state === 'unmet')
  if (unmet.length) {
    return { verb: 'blocked', state: 'backlog', command: null, link: null, why: `waits on ${unmet.map((w) => w.raw).join(', ')}` }
  }
  const unknown = waits.filter((w) => w.state !== 'met')
  if (unknown.length) return tell('backlog', `cannot tell whether ${unknown.map((w) => w.raw).join(', ')} has landed`)
  // Both qualifiers advise and never withhold the command: `Lanes:` is a cap
  // the operator chose and `Area:` is declared rather than measured, so the
  // operator may know better (spec feat-epics, Decision 4).
  const held = []
  if (freeLanes === 0) held.push('no free lane')
  if (clashWith.length) held.push(`clashes with ${clashWith.join(', ')}`)
  return {
    verb: 'start',
    state: 'backlog · ready',
    command: `/spec-start ${spec}`,
    link: null,
    why: held.length ? held.join(' · ') : null,
  }
}

/**
 * @param {object} a
 *   - `spec`      the spec's folder name
 *   - `bucket`    where its own copy sits, or null when it could not be read
 *   - `phases`    `[{ n, done, cancelled }]` from its own copy, or null when unreadable
 *   - `gate`      `armed` · `clear` · `off` (the project opted out) ·
 *                 `unreadable`
 *   - `passes`    codes of the passes waiting unclaimed, or null when the
 *                 pending store could not be read
 *   - `dirty`     uncommitted paths in its worktree, or null when git could
 *                 not answer
 *   - `syncWaits` `[{ phase, state, raw }]` — this spec's phase-level waits
 *   - `blocker`   the `Blocked on:` line in front of the next build, with its
 *                 `state` (`waiting` · `ask` · `due`); `false` when none
 *                 stands there; null when the spec could not be read for one.
 *                 Absent (undefined) is a caller that does not read blockers,
 *                 and is treated as none
 *   - `running`   an autonomous run is active and not stopped
 *   - `stalled`   why its run stopped early, or null (`needs.stalledOf`)
 *   - `waits`     its start waits, resolved — a backlog member's only
 *   - `freeLanes` the epic's free lanes, or null with no cap
 *   - `clashWith` in-flight members whose `Area:` meets this one's
 * @returns {{ verb, state, command, link, why }}
 */
function nextAction(a) {
  const { spec, bucket } = a
  if (bucket === 'complete') return { verb: 'done', state: 'complete', command: null, link: null, why: null }
  if (bucket === 'cancelled') return { verb: 'done', state: 'cancelled', command: null, link: null, why: null }
  if (bucket === 'backlog') return backlogAction(spec, a)
  if (bucket !== 'in-progress') return tell('unknown', `${spec}'s own copy could not be read`)

  if (a.phases === null || a.phases === undefined) return tell('in-progress', 'its phase files could not be read')
  // A cancelled phase (➖) has nothing to build and is out of the total, so it
  // is never the next phase and never keeps a spec from completing.
  const phases = a.phases.filter((p) => !p.cancelled)
  const done = phases.filter((p) => p.done).length
  // A spec with no phase files (a single-pass bug fix) has no phase to name:
  // "phase 0 of 0" was printed for one (bug-hub-review-view).
  const progress = phases.length ? `phase ${Math.min(done + 1, phases.length)} of ${phases.length}` : 'one pass'

  // AN ANSWER IN FLIGHT FIRST (feat-turn-engine): the reader has done their
  // part and the agent is reading it, or nobody picked it up. Either way it
  // outranks a held pass, which is the same answer seen from the store.
  const st = a.turn && a.turn.status
  if (st && (st.state === 'sent' || st.state === 'picked-up' || st.state === 'replying')) {
    return { verb: 'reading', state: `${progress} · ${st.state}`, command: null, link: null, why: 'Reading your answer' }
  }
  if (st && st.state === 'not-picked-up') {
    return { verb: 'unread', state: `${progress} · answer not picked up`, command: `/spec-resume ${spec}`, link: null, why: 'Answer not picked up' }
  }

  // A pass first: someone already answered, and only a person in that tab can
  // pick it up (`/spec-reviewed` is user-only by harness enforcement).
  if (a.passes === null || a.passes === undefined) return tell(progress, 'the pending store is not readable')
  if (a.passes.length === 1) {
    return { verb: 'claim', state: `${progress} · pass waiting`, command: `/spec-reviewed ${a.passes[0]}`, link: null, why: null }
  }
  if (a.passes.length > 1) {
    return {
      verb: 'claim',
      state: `${progress} · ${a.passes.length} passes waiting`,
      command: '/spec-reviewed <code>',
      link: null,
      why: `name one: ${a.passes.join(', ')}`,
    }
  }

  // AN OPEN QUESTION NEXT: an agent is waiting on it (feat-spec-page-questions).
  // An unreadable store (null) is not counted here; the row names it instead,
  // so it never hides the rest of the precedence.
  const questions = Array.isArray(a.questions) ? a.questions : []
  if (questions.length) {
    return {
      verb: 'answer',
      state: `${progress} · ${plural(questions.length, 'question')} open`,
      command: null,
      link: null,
      why: questions.length === 1 ? `asked: ${questions[0].text}` : `${questions.length} questions are open`,
    }
  }

  // A STOP ON THE PERSON'S STEPS (bug-steps-not-needs-you): the agent's turn
  // says its current item is manual steps, or a proof only a person passes.
  // Read before the gate and before `dirty`, because such a stop never arms
  // the gate (the phase did not end) and always leaves the phase's code
  // uncommitted, so `dirty` used to file it as building.
  // WHAT WOULD FOOL THIS: a turn left posted after its steps were done
  // elsewhere. The turn derives its current item from the answer files, so
  // only steps done outside the page (ticked by hand) can lag, and the cost
  // is a row asking for steps someone already did, which is the side to err on.
  const cur = a.turn && a.turn.current
  if (cur && (cur.type === 'steps' || cur.type === 'proof')) {
    return { verb: 'steps', state: `${progress} · steps waiting`, command: null, link: null, why: cur.title ? `do: ${cur.title}` : 'do the steps on its page' }
  }

  // `off` is a project that set `review.required: false` — silence, not a
  // finding, so it falls through to the rest of the precedence.
  if (a.gate === 'unreadable') return tell(progress, 'the review gate is not readable')
  if (a.gate === 'armed') {
    return { verb: 'verdict', state: `${progress} · page waits`, command: null, link: null, why: 'press a verdict on its page' }
  }

  // A RUN THAT STOPPED EARLY (feat-run-stall-watchdog). Read before `dirty`
  // and `running`: a run that died mid-phase leaves a dirty tree and an
  // active record, which is exactly what "building" looks like from here.
  // `stalled` is the reason, from `needs.stalledOf`; a caller that does not
  // read it passes nothing, and nothing changes.
  if (typeof a.stalled === 'string' && a.stalled) {
    return { verb: 'stalled', state: `${progress} · stopped early`, command: `/spec-resume ${spec}`, link: null, why: a.stalled }
  }

  // DIRTY WITH NO PHASE ENDED IS NOT "COMMIT". The engine cannot tell an agent
  // mid-build from work left sitting, and `/commit` said to a tab that is
  // building is the wrong advice — so it is a state with no verb (Decision 2).
  if (a.dirty === null || a.dirty === undefined) return tell(progress, 'git could not read its worktree')
  if (a.dirty > 0) {
    return { verb: 'building', state: `${progress} · ${plural(a.dirty, 'file')} uncommitted`, command: null, link: null, why: 'building — nothing to run yet' }
  }
  // An autonomous run commits each phase as it ends, so its tree is clean
  // between phases while the run is very much going. The record says so; a
  // clean tree alone never would.
  if (a.running === true) {
    return { verb: 'building', state: progress, command: null, link: null, why: 'autonomous run in progress' }
  }

  // A spec with no phase files yet has nothing for `/spec-next` to build;
  // naming the command would send the operator to a refusal.
  if (!a.phases.length) return { verb: 'idle', state: 'no phase files', command: null, link: null, why: null }
  if (done === phases.length) {
    // EVERY PHASE BUILT IS NOT FINISHED while a person's step is open: an auto
    // run commits a phase and defers those steps to its end
    // (feat-run-self-checks). An unread count is not a count, so it falls
    // through to `complete`, which verifies the phases itself.
    if (a.stepsOpen > 0) {
      return { verb: 'steps', state: `${done} of ${phases.length} ✅ · ${plural(a.stepsOpen, 'step')} open`, command: null, link: null, why: 'do the steps on its page' }
    }
    return { verb: 'complete', state: `${done} of ${phases.length} ✅ · clean`, command: '/spec-complete', link: null, why: null }
  }

  const next = phases.find((p) => !p.done).n

  // A PARKED SPEC IS NOT `/spec-next`. That skill refuses a blocked build, so
  // naming it sends the operator straight into the refusal. A blocker that
  // could not be read is cannot-tell, never `next` (negative-checks rule 4).
  if (a.blocker === null) return tell(progress, 'its Blocked on: line could not be read')
  if (a.blocker) return parkedAction(spec, progress, next, a.blocker)

  const held = (a.syncWaits || []).filter((w) => w.phase === next)
  const unmet = held.filter((w) => w.state === 'unmet')
  if (unmet.length) {
    return { verb: 'held', state: progress, command: null, link: null, why: `phase ${next} waits on ${unmet.map((w) => w.raw).join(', ')}` }
  }
  const unknown = held.filter((w) => w.state !== 'met')
  return {
    verb: 'next',
    state: progress,
    command: '/spec-next',
    link: null,
    why: unknown.length ? `phase ${next} · cannot tell whether ${unknown.map((w) => w.raw).join(', ')} has landed` : `phase ${next}`,
  }
}

// The words for a wait: its kind, its text, and the date it turns on.
function waitWords(b) {
  const when = b.until ? ` (until ${b.until})` : b.afterDays != null ? ` (${b.afterDays}d after it happens)` : b.check ? ` (check ${b.check})` : ''
  return `${b.kind ? `${b.kind}: ` : ''}${b.text}${when}`
}

/**
 * A spec held by its own `Blocked on:` line (feat-wait-reminders): `due` when
 * its date has come, `ask` when someone should say whether the event
 * happened, `parked` otherwise. Only the first two want a person, and the
 * way back for both is `/spec-resume`, which hears that the wait is over.
 */
function parkedAction(spec, progress, next, b) {
  // The phase is named only when it is not the one the progress already
  // names; a blocker on the next phase is the usual case and says it once.
  const where = b.where === 'spec' || b.where === next ? '' : ` · phase ${b.where}`
  const what = `${b.kind ? `${b.kind}: ` : ''}${b.text}`
  // `on` is the day the wait turns, `YYYY-MM-DD`, where it has one: its
  // `until`, else its `check`. A wait counting from an event that has not
  // happened has none. Only set when known, so a dateless wait reads as before.
  const day = b.until || b.check || null
  const on = day ? { on: day } : {}
  if (b.state === 'due') {
    return { verb: 'due', state: `${progress}${where}`, command: `/spec-resume ${spec}`, link: null, why: `due: ${what}`, ...on }
  }
  if (b.state === 'ask') {
    return { verb: 'ask', state: `${progress}${where}`, command: `/spec-resume ${spec}`, link: null, why: `ask: has ${what} happened?`, ...on }
  }
  return { verb: 'parked', state: `${progress}${where}`, command: null, link: null, why: `waits on ${waitWords(b)}`, ...on }
}

/**
 * The epic's own row: `/spec-complete <epic>` once no member is open, and
 * nothing before — an epic completes after its members (feat-epics, Decision
 * 7). An epic with no members has nothing to complete after, so it says
 * nothing rather than inviting a completion of an empty plan.
 */
function epicNext(epic, members) {
  if (!members.length) return null
  if (members.some((m) => m.bucket !== 'complete' && m.bucket !== 'cancelled')) return null
  return { verb: 'complete', state: 'every member finished', command: `/spec-complete ${epic}`, link: null, why: null }
}

const defaultIo = {
  readdir: (dir) => fs.readdirSync(dir),
  readFile: (file) => fs.readFileSync(file, 'utf8'),
}

function tryRead(fn) {
  try {
    return fn()
  } catch {
    return null
  }
}

/**
 * A spec's phases as its own copy has them, `[{ n, done }]`, or null when the
 * folder could not be read. Read in the worktree because that is the copy that
 * is true for a spec being built; the base branch still files it in backlog.
 */
function readPhases(root, bucket, folder, io = defaultIo) {
  const copy = readCopy(root, bucket, folder, io)
  if (!copy || copy.phases === null) return null
  return copy.phases.map((p) => ({ n: p.n, done: phaseIsDone(p.text), cancelled: phaseIsCancelled(p.text) }))
}

/**
 * A spec's own copy as text: `{ overview, phases: [{ n, text }] }`, or null
 * when its folder could not be read. `phases` is null when any phase file
 * could not be read, and `overview` null when the overview could not.
 */
function readCopy(root, bucket, folder, io = defaultIo) {
  // The first specs root (`products.js`) that holds this bucket/folder.
  let dirs = ['specs']
  try {
    dirs = require('../products.js').rootDirs(require('../products.js').specRoots(root))
  } catch {
    // malformed products.json: the one `specs/` root
  }
  let dir = null
  let files = null
  for (const d of dirs) {
    dir = path.join(root, ...d.split('/'), bucket, folder)
    files = tryRead(() => io.readdir(dir))
    if (files) break
  }
  if (!files) return null
  let phases = []
  for (const f of files.filter((x) => /^(?!00-)\d{2}-.*\.md$/.test(x)).sort()) {
    const text = tryRead(() => io.readFile(path.join(dir, f)))
    // One unreadable phase makes the count a guess, and a guess here is what
    // would print `/spec-complete` for a spec with a phase left to build.
    if (text === null) {
      phases = null
      break
    }
    phases.push({ n: Number(f.slice(0, 2)), text })
  }
  return { overview: tryRead(() => io.readFile(path.join(dir, '00-overview.md'))), phases }
}

/**
 * The blocker in front of the next build, with its state on `today`; `false`
 * when there is none; null when the copy could not be read for one.
 *
 * WHAT WOULD FOOL THIS: a `Blocked on:` line written somewhere other than a
 * header block (`resume.js` headerLines) is not read, so a spec parked by hand
 * below its first `##` heading reads as not parked and is offered `/spec-next`
 * — which then reads the same header block and builds. The two agree.
 */
function readBlocker(copy, today) {
  if (!copy || copy.overview === null || copy.phases === null) return null
  const b = blockingNext(copy)
  return b ? { ...b, state: waitState(b, today) } : false
}

/**
 * Whether an autonomous run is going: an active record whose last stop, if
 * any, came before its last committed phase.
 *
 * WHAT WOULD FOOL THIS: a run resumed after a stop reads as stopped until it
 * commits its next phase — the record notes a resume nowhere else. A corrupt
 * record reads as no run: the harmless reading, since it only decides whether
 * a clean tree is called running.
 */
function runIsActive(stateDir, spec) {
  if (!stateDir) return false
  const { record } = readRun(stateDir, spec)
  if (!record || !record.active) return false
  const last = (list) => (list || []).map((x) => String(x.at || '')).sort().pop() || ''
  const stopped = last(record.stops)
  return !stopped || last(record.phases) > stopped
}

/**
 * The disk half: everything `nextAction` needs about one in-flight spec that is
 * not the epic's to say.
 *
 * @param {object} a
 *   - `folder`    the spec
 *   - `bucket`    its bucket in its own copy
 *   - `worktree`  its worktree root
 *   - `outPath`   its review page path in the primary checkout, where the gate
 *                 and the pending store sit beside it
 *   - `required`  `review.required` from the project config
 *   - `git`       a reader for the worktree, `argv → stdout | null`
 *   - `stateDir`  the primary checkout's state folder, where run records sit
 *   - `today`     YYYY-MM-DD, local — dates each wait's state
 */
/** The turn's summary for a board row, or null. Never throws. */
function readTurnSummary(outPath, folder, now = Date.now()) {
  try {
    const t = require('./turn.js')
    const read = t.readTurn(outPath, folder)
    if (read.corrupt || !read.store) return null
    const status = t.turnStatus(read.store, t.turnContext(outPath, folder, null), t.readWaits(outPath), { now })
    return t.turnSummary(read.store, status)
  } catch {
    return null
  }
}

function readNextInputs({ folder, bucket, worktree, outPath, required, git, stateDir = null, today = null, io = defaultIo }) {
  const gateRead = readGate(outPath, folder)
  const g = gateState({ ...gateRead, required })
  // `unknown` covers three readings and only one is a fault: the project
  // opting out is silence, a corrupt or newer sidecar is cannot-tell.
  const gate = g.state === 'armed' ? 'armed' : g.state === 'clear' ? 'clear' : required === false ? 'off' : 'unreadable'
  const pending = readPending(outPath, folder)
  const passes = pending.corrupt ? null : pending.pending.passes.filter((p) => p && p.code).map((p) => p.code)
  // Open questions (feat-spec-page-questions): `[{ id, text }]`, or null when
  // the store cannot be read. Null is named on the row and never counted.
  const ask = require('./ask.js')
  const qs = ask.readQuestions(outPath, folder)
  // Its options, whether free text is allowed and its detail ride along, so
  // the hub can answer it in place (feat-hub-verdicts, phase 2).
  const questions = qs.corrupt
    ? null
    : ask.openQuestions(qs.store).map((q) => ({
        id: q.id,
        text: q.text,
        options: Array.isArray(q.options) ? q.options.map((o) => ({ value: o.value, label: o.label, ...(o.hint ? { hint: o.hint } : {}) })) : [],
        free: q.free === true,
        ...(q.detail ? { detail: q.detail } : {}),
      }))
  // The agent's turn (feat-turn-engine): its current item, how many follow,
  // and where the reader's answer to it has got to. Null without a turn; a
  // turn that will not parse is cannot-tell and says nothing here.
  const turn = readTurnSummary(outPath, folder)
  const dirty = dirtyPaths(git)
  const copy = bucket ? readCopy(worktree, bucket, folder, io) : null
  // What the page waiting on a verdict holds, for a verdict pressed on the hub
  // (feat-hub-verdicts): its open notes (null when the sidecar will not
  // parse), the phase the gate waits on, and the button set its last render
  // declared. Read only where a gate is armed; nothing else asks.
  let page = null
  if (g.state === 'armed') {
    const notes = readNotes(outPath, folder)
    page = {
      openNotes: notes.corrupt ? null : notes.notes.comments.filter((c) => c && !c.resolved).length,
      phase: phaseNumber(gateRead.gate.phase),
      buttons: readRenderRecord(outPath, folder).buttons,
    }
  }
  return {
    bucket,
    phases: copy && copy.phases ? copy.phases.map((p) => ({ n: p.n, done: phaseIsDone(p.text), cancelled: phaseIsCancelled(p.text) })) : null,
    blocker: readBlocker(copy, today),
    running: runIsActive(stateDir, folder),
    // Person-only steps a built phase deferred: open boxes in a phase marked
    // `Done · steps open` (feat-run-self-checks). Null when the phases could
    // not be read.
    stepsOpen: copy && copy.phases ? copy.phases.filter((p) => !phaseIsCancelled(p.text) && require('./resolve.js').phaseStepsOpen(p.text)).reduce((n, p) => n + require('./manual.js').parseManualSteps(p.text.split('\n')).filter((x) => !x.done).length, 0) : null,
    gate,
    passes,
    questions,
    turn,
    dirty: dirty === null ? null : dirty.length,
    page,
  }
}

/**
 * The committing verdicts a hub row may send without its page being opened
 * (feat-hub-verdicts, phase 1), or `[]`. Pure.
 *
 * ONLY A PAGE WITH NOTHING OPEN ON IT. A committing verdict is refused while a
 * comment is unresolved (`judgeVerdict`), so a page carrying one needs
 * reading, and the hub offers nothing. Notes that could not be read are the
 * cannot-tell case and offer nothing too (`.claude/rules/negative-checks.md`
 * rule 4): the harmless branch is opening the page.
 *
 * The set follows the page's own: `committing` (or no record, its default)
 * offers Commit, plus Commit & Continue where a phase is left to build;
 * `manual` and `fix` offer Commit alone; any other set offers nothing here.
 *
 * WHAT WOULD FOOL THIS: a comment typed on the page but never sent lives in
 * that browser only, so the hub cannot see it. Pressing Commit here then
 * commits without it, which is what pressing Commit on the page without
 * sending it would have done too.
 */
function hubVerdicts(next, inputs) {
  if (!next || next.verb !== 'verdict' || !inputs || !inputs.page) return []
  const { openNotes, buttons } = inputs.page
  if (openNotes !== 0) return []
  const left = Array.isArray(inputs.phases) && inputs.phases.some((p) => !p.done && !p.cancelled)
  if (buttons === null || buttons === undefined || buttons === 'committing') return left ? ['commit', 'commit-continue'] : ['commit']
  if (buttons === 'manual' || buttons === 'fix') return ['commit']
  return []
}

/**
 * The `next` cell as words — one string shared by every rendering, so the
 * terminal, `status` and the page cannot word the same action differently.
 */
function actionText(a) {
  if (!a) return '—'
  if (a.verb === 'verdict') return a.link ? `verdict → ${a.link}` : 'verdict — /spec-diff in its tab'
  if (a.verb === 'cannot-tell') return `cannot tell — ${a.why}`
  if (a.command) return a.why ? `${a.command} — ${a.why}` : a.command
  return a.why || '—'
}

/**
 * One row per member, in `epicStatus` order: `{ spec, bucket, tab, next }`,
 * plus the epic's own action. Pure — the disk arrives through three callbacks,
 * each answering for one spec:
 *
 *   - `inputsFor(spec)` → `readNextInputs`' answer, or null when the spec has
 *     no worktree on this machine
 *   - `tabFor(spec)`    → where its tab stands, or null
 *   - `linkFor(spec)`   → its served page, or null when nothing is serving
 *
 * An in-flight member with no worktree HERE is cannot-tell rather than
 * guessed: it may be in flight on a colleague's machine, and its gate and its
 * tree are there, not here.
 */
function epicRows(status, { inputsFor = () => null, tabFor = () => null, linkFor = () => null } = {}) {
  const flying = new Set(status.inFlight.map((m) => m.spec))
  const rows = status.members.map((m) => {
    const clashWith = status.clashes
      .filter((c) => c.specs.includes(m.spec))
      .map((c) => c.specs.find((x) => x !== m.spec))
      .filter((x) => flying.has(x))
    const syncWaits = status.syncPoints
      .filter((p) => p.spec === m.spec && p.phase !== null)
      .map((p) => ({ phase: p.phase, state: p.wait.state, raw: p.wait.raw }))
    let next
    if (m.bucket === 'in-progress') {
      const inputs = inputsFor(m.spec)
      next = inputs
        ? nextAction({ spec: m.spec, ...inputs, bucket: 'in-progress', syncWaits })
        : tell('in-progress', 'no worktree for it on this machine')
    } else {
      next = nextAction({ spec: m.spec, bucket: m.bucket, waits: m.waits, freeLanes: status.freeLanes, clashWith })
    }
    if (next.verb === 'verdict') next = { ...next, link: linkFor(m.spec) }
    return { spec: m.spec, bucket: m.bucket, tab: m.bucket === 'in-progress' ? tabFor(m.spec) : null, next }
  })
  return { rows, next: epicNext(status.epic, status.members) }
}

// In-flight actions before starts, and among those the one a person is
// already holding first: a pass, then a page, then a finish, then a wait
// whose date has come, then a build.
const TAB_ORDER = ['claim', 'verdict', 'complete', 'due', 'ask', 'next']

/**
 * What the epic view is laid out from (spec feat-spec-epic-commands,
 * Decisions 9–10): how far along it is, every member in exactly one group, and
 * the numbered next steps. Computed once here so the page, the terminal and
 * `/spec-epic-next` cannot give three answers.
 *
 * GROUPS ARE BY POSITIVE SIGNAL. `ready` is a member the engine said may start
 * (`verb: start`); everything else in the backlog — blocked, or a wait that
 * cannot be read — is `waiting`, never `ready`
 * (`.claude/rules/negative-checks.md`). A row whose bucket could not be read is
 * waiting too.
 *
 * A STEP IS SOMETHING TO TYPE. A member that is building, held or cannot-tell
 * gets no step: naming one would be advice the engine cannot back.
 */
function epicPlan(status, { rows = [], next = null } = {}) {
  const groups = { inFlight: [], ready: [], waiting: [], done: [] }
  for (const r of rows) {
    if (r.bucket === 'complete' || r.bucket === 'cancelled') groups.done.push(r.spec)
    else if (r.bucket === 'in-progress') groups.inFlight.push(r.spec)
    else if (r.bucket === 'backlog' && r.next.verb === 'start') groups.ready.push(r.spec)
    else groups.waiting.push(r.spec)
  }
  const progress = { done: groups.done.length, total: rows.length, inFlight: groups.inFlight.length }

  // Everyone not yet finished who waits on `raw` — the whole spec, or one of
  // its phases.
  const open = new Set([...groups.ready, ...groups.waiting])
  const waitersOn = (raw) =>
    (status.members || []).filter((m) => open.has(m.spec) && (m.waits || []).some((w) => w.raw === raw && w.state !== 'met')).map((m) => m.spec)

  if (next) return { progress, groups, steps: [{ where: 'epic', spec: status.epic, verb: next.verb, command: next.command, link: null, unblocks: [], caution: null }] }

  const steps = []
  const tabRows = rows
    .filter((r) => r.bucket === 'in-progress' && TAB_ORDER.includes(r.next.verb))
    .sort((a, b) => TAB_ORDER.indexOf(a.next.verb) - TAB_ORDER.indexOf(b.next.verb))
  const stepOf = new Map()
  for (const r of tabRows) {
    let unblocks = []
    if (r.next.verb === 'complete') unblocks = waitersOn(r.spec)
    if (r.next.verb === 'next') {
      const m = /^phase (\d+)/.exec(r.next.why || '')
      if (m) unblocks = waitersOn(`${r.spec} phase ${m[1]}`)
    }
    steps.push({ where: 'tab', spec: r.spec, tab: r.tab, verb: r.next.verb, command: r.next.command, link: r.next.link, unblocks, caution: null })
    stepOf.set(r.spec, steps.length)
  }

  const flying = new Set(groups.inFlight)
  const clashesOf = (spec) =>
    (status.clashes || [])
      .filter((c) => c.specs.includes(spec))
      .map((c) => c.specs.find((x) => x !== spec))
      .filter((x) => flying.has(x))
  // A start that clashes with nothing in flight first: with one lane, the
  // safer start is the one to take.
  const starts = rows
    .filter((r) => groups.ready.includes(r.spec))
    .map((r) => ({ r, clash: clashesOf(r.spec) }))
    .sort((a, b) => Number(a.clash.length > 0) - Number(b.clash.length > 0))
  const cap = status.freeLanes === null || status.freeLanes === undefined ? starts.length : status.freeLanes
  for (const { r, clash } of starts.slice(0, cap)) {
    let caution = null
    if (clash.length) {
      const after = clash.map((x) => stepOf.get(x)).filter(Boolean)
      caution = `clashes with ${clash.join(', ')}${after.length ? `; safer after step ${after.join(', ')}` : ''}`
    }
    steps.push({ where: 'new-tab', spec: r.spec, tab: null, verb: 'start', command: r.next.command, link: null, unblocks: [], caution })
  }
  return { progress, groups, steps }
}

module.exports = { hubVerdicts, nextAction, epicNext, epicRows, epicPlan, actionText, readNextInputs, readPhases, readCopy, readBlocker, runIsActive }
