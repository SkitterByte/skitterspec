'use strict'

/**
 * What the hub page shows (feat-hub-page, phase 3), as one model.
 *
 * THE DATA IS THE CLI'S OWN ANSWER. The board is `skitterspec status --board
 * --all-projects --json`, and Day's two halves are `skitterspec todo` and
 * `skitterspec tada` (`--all-projects --json`), run as child processes
 * exactly as `tada/serve.js` runs the digest.
 * One implementation, so the page and the terminal cannot disagree about what
 * is in flight. Nothing here reads a spec, a worktree or a tracker itself.
 *
 * A READ THAT FAILS IS NAMED, NEVER EMPTY. A board that could not be read says
 * nothing about what is in flight, so it becomes `{ ok: false, reason }` and
 * the page says so; it is never rendered as four empty groups
 * (`.claude/rules/negative-checks.md` rule 4).
 */

const fs = require('node:fs')
const { localDate } = require('./state.js')
const path = require('node:path')
const { execFile } = require('node:child_process')

const { readPid, isAlive } = require('../env/supervise.js')

const BIN = path.join(__dirname, '..', '..', 'bin', 'skitterspec.js')

// The board read is not quick. Measured on the machine this was written on,
// with four projects and one of them on a mounted VM disk, it took 26s. So it
// gets a generous timeout, and the server keeps the last answer (`cached`)
// instead of making a reader wait for a new one.
const BOARD_TIMEOUT_MS = 60_000
// The day's two digests came back with Day (feat-hub-control-surface phase
// 6). They were measured at four minutes across four projects, so each read
// gets ten, is read only when Day asks for it, and is kept and served stale
// for ten minutes (`server.js`) rather than read per request.
const DAY_TIMEOUT_MS = 600_000

/**
 * Run the engine and parse its JSON. Resolves, never rejects:
 * `{ ok: true, data }` or `{ ok: false, reason }`.
 */
function runCli(args, { cwd, timeoutMs = BOARD_TIMEOUT_MS, execFileImpl = execFile } = {}) {
  return new Promise((resolve) => {
    execFileImpl(process.execPath, [BIN, ...args], { cwd, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => {
      const said = `skitterspec ${args.join(' ')}`
      if (error) {
        const why = error.killed ? `gave no answer in ${Math.round(timeoutMs / 1000)}s` : `exited ${error.code == null ? 'abnormally' : error.code}`
        return resolve({ ok: false, reason: `${said} ${why}` })
      }
      try {
        return resolve({ ok: true, data: JSON.parse(stdout) })
      } catch {
        return resolve({ ok: false, reason: `${said} printed something that is not JSON` })
      }
    })
  })
}

const readBoard = (run) => run(['status', '--board', '--all-projects', '--json'], { timeoutMs: BOARD_TIMEOUT_MS })
// Morning is the to-do, Evening the ta-da list, both for every project.
const readTodo = (run) => run(['todo', '--all-projects', '--json'], { timeoutMs: DAY_TIMEOUT_MS })
const readTada = (run) => run(['tada', '--all-projects', '--json'], { timeoutMs: DAY_TIMEOUT_MS })

/**
 * The running review server of one project, or null.
 *
 * A POSITIVE SIGNAL ONLY: a settings file that parses AND a pidfile whose
 * process is alive. Anything else — no file, a stale pid, a project with a
 * moved state directory — is null, which the page words as "its page is not
 * being served", never as a broken link.
 *
 * WHAT WOULD FOOL THIS: a project whose `registry` puts its state somewhere
 * other than `.spec-env/` is read as having no server. That costs a missing
 * link and a command that still works; it cannot produce a wrong link.
 */
function reviewServerFor(repo, { fsImpl = fs, alive = isAlive, pidOf = readPid } = {}) {
  if (!repo) return null
  const sdir = path.join(repo, '.spec-env')
  let settings
  try {
    settings = JSON.parse(fsImpl.readFileSync(path.join(sdir, 'review-serve.json'), 'utf-8'))
  } catch {
    return null
  }
  if (!settings || !Number.isInteger(settings.port)) return null
  const pid = pidOf(path.join(sdir, 'pids', 'review-serve.pid'))
  if (!pid || !alive(pid)) return null
  const loopbackOnly = settings.host === '127.0.0.1' || settings.host === 'localhost'
  return { port: settings.port, token: settings.token || null, loopbackOnly }
}

// The board's five groups, in the order its JSON is read (feat-hub-restyle,
// phase 3). The page draws them by these names. `inProgress` is the hub's own
// (feat-agent-liveness phase 3): the board never sends it, and `splitRunning`
// fills it with the running rows no live agent holds.
const GROUP_ORDER = ['needsYou', 'running', 'inProgress', 'parked', 'done', 'backlog']

// The action types this page knows how to draw (inflight.js ACTION_TYPES).
// Anything else on a Needs you row is drawn as `look`: listed, never dropped.
const TYPES = new Set(['question', 'review', 'steps', 'pickup', 'continue', 'complete', 'check', 'look'])

/**
 * One open question as the page draws it (feat-hub-verdicts, phase 2): its
 * text, its options in the order the skill gave them, whether it takes free
 * text, and its detail. An older engine sends text alone, which reads as a
 * question with nothing to press: it is answered on its page, as before.
 */
const TURN_TYPES = new Set(['question', 'steps', 'message', 'wait', 'proof', 'review'])
const TURN_STATES = new Set(['sent', 'picked-up', 'replying', 'not-picked-up'])
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : null)

/**
 * The agent's turn as a row carries it (feat-turn-engine): the current item,
 * how many follow, and where the reader's answer has got to. Shaped here
 * because it crossed a process boundary; anything unrecognised is dropped,
 * and a turn with no readable current item reads as none.
 */
function turnOf(t) {
  if (!t || typeof t !== 'object') return null
  const c = t.current && typeof t.current === 'object' && TURN_TYPES.has(t.current.type) ? { id: str(t.current.id, 40), type: t.current.type, title: str(t.current.title) || '' } : null
  const s = t.status && typeof t.status === 'object' && TURN_STATES.has(t.status.state)
    ? { state: t.status.state, sentAt: str(t.status.sentAt, 40), since: str(t.status.since, 40), because: str(t.status.because, 40) }
    : null
  return { turn: Number.isInteger(t.turn) ? t.turn : null, current: c, more: Number.isInteger(t.more) && t.more >= 0 ? t.more : 0, status: s }
}

function questionOf(q) {
  const options = Array.isArray(q.options)
    ? q.options
        .filter((o) => o && typeof o.value === 'string' && typeof o.label === 'string')
        .map((o) => ({ value: o.value, label: o.label, ...(typeof o.hint === 'string' && o.hint ? { hint: o.hint } : {}) }))
    : []
  return { id: q.id, text: q.text, options, free: q.free === true, ...(typeof q.detail === 'string' && q.detail ? { detail: q.detail } : {}) }
}

/**
 * The board as the page draws it. PURE — `board` is `readBoard`'s answer and
 * `serverFor(repo)` is `reviewServerFor`, injected.
 *
 * The groups, the action type, the start line and the sentence are the
 * engine's (decision 5): this maps no verbs. A Needs you row with no type —
 * an older engine, or a verb this page does not know — is `look`.
 */
function buildModel({ board, serverFor = () => null, host = '127.0.0.1', now = new Date(), checks = null, today = null }) {
  const model = { readAt: now.toISOString(), ok: false, reason: null, groups: Object.fromEntries(GROUP_ORDER.map((k) => [k, []])), projects: [], cannotTell: [], checksUnreadable: null }
  if (!board || !board.ok) {
    model.reason = (board && board.reason) || 'the board could not be read'
    return model
  }
  const data = board.data || {}
  const groups = data.groups && typeof data.groups === 'object' ? data.groups : null
  if (!groups) {
    model.reason = 'the board answered in a shape this page does not know'
    return model
  }
  model.ok = true
  const servers = new Map()
  const server = (repo) => {
    if (!servers.has(repo)) servers.set(repo, serverFor(repo))
    return servers.get(repo)
  }
  const byProject = new Map()
  for (const group of GROUP_ORDER) {
    for (const r of Array.isArray(groups[group]) ? groups[group] : []) {
      const srv = r.repo ? server(r.repo) : null
      // A link is offered only where it can open: the project's server is up,
      // and it is reachable from where this page was asked for.
      const reachable = srv && (!srv.loopbackOnly || host === '127.0.0.1' || host === 'localhost')
      const row = {
        project: r.project || '?',
        repo: r.repo || null,
        spec: r.spec,
        verb: r.verb || null,
        type: group === 'needsYou' ? (TYPES.has(r.type) ? r.type : 'look') : null,
        text: r.text || '',
        // An older engine sends no sentence: its shorthand is the next best.
        sentence: r.sentence || r.text || '',
        start: typeof r.start === 'string' && r.start ? r.start : null,
        // The spec's worktree: what an agent's working directory is matched
        // against (`agents.js`). Null for a backlog spec, or an older engine.
        worktree: typeof r.worktree === 'string' && r.worktree ? r.worktree : null,
        // The project's product this spec belongs to, where it declares
        // products; null otherwise.
        product: typeof r.product === 'string' && r.product ? r.product : null,
        // The day a parked or due wait turns, where it has one.
        on: typeof r.on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.on) ? r.on : null,
        // Its open questions (feat-spec-page-questions), text only; an
        // unreadable store is named, never counted.
        questions: Array.isArray(r.questions)
          ? r.questions.filter((q) => q && typeof q.id === 'string' && typeof q.text === 'string').map(questionOf)
          : [],
        questionsUnreadable: r.questionsUnreadable === true,
        turn: turnOf(r.turn),
        // The verdicts this row may send from the hub (feat-hub-verdicts):
        // the engine's list, and only where the project's server is up,
        // since a press with nowhere to go sends nothing (decision 2).
        verdicts: group === 'needsYou' && srv && r.review && Array.isArray(r.review.verdicts) ? r.review.verdicts.filter((v) => v === 'commit' || v === 'commit-continue') : [],
        // The phase those verdicts are for, so a press queued elsewhere (a
        // relay) carries what its reader saw. Null where the board has none.
        reviewPhase: r.review && Number.isInteger(r.review.phase) ? r.review.phase : null,
        group,
        url: reachable && group !== 'done' ? `http://${host}:${srv.port}/${srv.token ? srv.token + '/' : ''}${encodeURIComponent(r.spec)}` : null,
        // The hub can show its page: the project's review server is running.
        // Reached over loopback by the hub, so a loopback-only server counts.
        served: Boolean(srv) && group !== 'done',
        // Said only where a page is what the row is waiting on.
        serverDown: !srv && Boolean(r.repo) && (r.verb === 'verdict' || r.verb === 'claim'),
      }
      model.groups[group].push(row)
      if (!byProject.has(row.project)) byProject.set(row.project, [])
      byProject.get(row.project).push(row)
    }
  }
  applyChecks(model, checks, today || localDate(now))
  // EVERY PROJECT READ, rows or none (feat-hub-agents-home): the board's own
  // list where it sends one, then any project only a row names. An older
  // engine sends no list, and its projects are the ones its rows name.
  const listed = Array.isArray(data.projects) ? data.projects.filter((p) => p && typeof p.name === 'string') : []
  const names = [...new Set([...listed.map((p) => p.name), ...byProject.keys()])]
  const repoOf = new Map(listed.map((p) => [p.name, typeof p.repo === 'string' ? p.repo : null]))
  model.projects = names.map((name) => {
    const rows = byProject.get(name) || []
    return { name, repo: repoOf.get(name) || rows.map((r) => r.repo).find(Boolean) || null, rows }
  })
  model.cannotTell = Array.isArray(data.cannotTell) ? data.cannotTell.map((c) => ({ project: c.project, reason: c.reason })) : []
  return model
}

/**
 * What the reader said on a Check (`state.js`), applied to the rows it is
 * about (decision 6). Only a row that is a Check now is touched: an answer
 * left over from an earlier wait is ignored, never applied to a new one.
 *
 *   - `yes`              the card becomes Continue, with its start line
 *   - `later` until a day after today: out of Needs you, into Parked
 *   - `later` that day has come: a Check again, as asked
 *   - `stop`             into Parked, with no reminder
 *
 * A checks file that cannot be read applies nothing and is said once on the
 * page: every Check is shown as the engine has it.
 */
function applyChecks(model, checks, today) {
  if (!checks) return
  if (!checks.ok) {
    model.checksUnreadable = checks.why || 'it could not be read'
    return
  }
  const keep = []
  for (const row of model.groups.needsYou) {
    const answer = row.type === 'check' ? checks.checks[`${row.project}/${row.spec}`] : null
    if (!answer) {
      keep.push(row)
      continue
    }
    row.check = answer
    if (answer.answer === 'yes') {
      row.type = 'continue'
      row.sentence = 'You said its wait is over. Carry on.'
      keep.push(row)
    } else if (answer.answer === 'later' && answer.until > today) {
      row.group = 'parked'
      row.type = null
      row.sentence = `${row.sentence} Asking again on ${answer.until}.`
      row.on = answer.until
      model.groups.parked.push(row)
    } else if (answer.answer === 'stop') {
      row.group = 'parked'
      row.type = null
      row.sentence = `${row.sentence} Not asking again.`
      model.groups.parked.push(row)
    } else keep.push(row)
  }
  model.groups.needsYou = keep
}

/**
 * A value read at most once per `ttlMs`, with one read in flight at a time.
 * `get()` resolves to `{ value, at, refreshing }`.
 *
 * WITH `stale`, AN OLD ANSWER IS SERVED AT ONCE while a new one is read in
 * the background: a reader opening the hub gets the last board immediately,
 * stamped with when it was read, and a reload a little later gets the new
 * one. Without it, a request past the window waits for the fresh read.
 *
 * A failed read is never kept: the last good answer stays, and the next
 * request tries again instead of serving the failure for the whole window.
 * With no good answer yet, the failure itself is what is returned — it is
 * the only true thing to say.
 */
function cached(read, { ttlMs, stale = false, now = () => Date.now() }) {
  let entry = null
  let flight = null
  const refresh = () => {
    if (!flight) {
      flight = Promise.resolve()
        .then(read)
        .then(
          (value) => ({ value, at: now() }),
          (error) => ({ value: { ok: false, reason: error.message }, at: now() }),
        )
        .then((fresh) => {
          flight = null
          if (fresh.value && fresh.value.ok) entry = fresh
          return fresh
        })
    }
    return flight
  }
  let waitNext = false
  return {
    get() {
      // After an invalidate the next reader waits for a fresh read, rather
      // than being handed the answer it is known to be out of date against.
      if (waitNext) {
        waitNext = false
        return refresh().then((fresh) => (fresh.value && fresh.value.ok ? { ...fresh, refreshing: false } : entry ? { ...entry, refreshing: false } : { ...fresh, refreshing: false }))
      }
      if (entry && now() - entry.at < ttlMs) return Promise.resolve({ ...entry, refreshing: false })
      if (entry && stale) {
        refresh()
        return Promise.resolve({ ...entry, refreshing: true })
      }
      return refresh().then((fresh) => (fresh.value && fresh.value.ok ? { ...fresh, refreshing: false } : entry ? { ...entry, refreshing: false } : { ...fresh, refreshing: false }))
    },
    /** Start a read now, for a server that wants its first page to be quick. Resolves when it is in. */
    warm() {
      return refresh()
    },
    /** The next `get` reads again and waits for it: something was just changed. */
    invalidate() {
      waitNext = true
    },
  }
}

module.exports = { turnOf, runCli, readBoard, readTodo, readTada, reviewServerFor, buildModel, cached, GROUP_ORDER, BOARD_TIMEOUT_MS, DAY_TIMEOUT_MS }
