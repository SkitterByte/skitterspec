'use strict'

/**
 * What the hub page shows (feat-hub-page, phase 3), as one model.
 *
 * THE DATA IS THE CLI'S OWN ANSWER. The board is `skitterspec status --board
 * --all-projects --json` and the day is `skitterspec todo --all-projects
 * --json`, run as child processes exactly as `tada/serve.js` runs the digest.
 * One implementation, so the page and the terminal cannot disagree about what
 * is in flight. Nothing here reads a spec, a worktree or a tracker itself.
 *
 * A READ THAT FAILS IS NAMED, NEVER EMPTY. A board that could not be read says
 * nothing about what is in flight, so it becomes `{ ok: false, reason }` and
 * the page says so; it is never rendered as four empty groups
 * (`.claude/rules/negative-checks.md` rule 4).
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

const { readPid, isAlive } = require('../env/supervise.js')

const BIN = path.join(__dirname, '..', '..', 'bin', 'skitterspec.js')

// Neither read is quick. Measured on the machine this was written on, with
// four projects and one of them on a mounted VM disk: the board took 26s and
// the day 249s. So both get generous timeouts, and the server keeps the last
// answer of each (`cached`) instead of making a reader wait for a new one.
const BOARD_TIMEOUT_MS = 60_000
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
const readDay = (run) => run(['todo', '--all-projects', '--json'], { timeoutMs: DAY_TIMEOUT_MS })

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

// What a row needs, in a word, from the board's verb. An unknown verb keeps
// its own name: it is listed, never dropped.
const KIND = Object.freeze({
  claim: 'verdict waiting',
  verdict: 'review',
  complete: 'complete',
  next: 'next phase',
  ask: 'ask',
  due: 'due',
  idle: 'idle',
  start: 'ready',
  'cannot-tell': 'cannot tell',
  building: 'building',
  held: 'held',
  blocked: 'waiting',
  parked: 'waiting',
  done: 'done',
})

// The board's groups as this page draws them, until phase 4 of
// feat-hub-restyle redraws the page to the board's own five. The engine's
// Parked is this page's Waiting, and its Backlog this page's Ready to start
// — except a blocked backlog spec, which was always drawn as waiting.
const GROUP_ORDER = ['needsYou', 'running', 'parked', 'waiting', 'done', 'backlog']
const PAGE_GROUP = Object.freeze({ parked: 'waiting', backlog: 'ready' })

/**
 * The board as the page draws it. PURE — `board` is `readBoard`'s answer and
 * `serverFor(repo)` is `reviewServerFor`, injected.
 *
 * A BACKLOG SPEC IS NOT "NEEDS YOU" HERE. The terminal board lists every
 * ready spec there, which is right for a list read top to bottom and wrong
 * for a page whose first group is "what is waiting on me now": sixteen specs
 * nobody has started bury the one review that is. They get their own group,
 * `ready`, drawn last and closed.
 */
function buildModel({ board, serverFor = () => null, host = '127.0.0.1', now = new Date() }) {
  const model = { readAt: now.toISOString(), ok: false, reason: null, groups: { needsYou: [], running: [], waiting: [], done: [], ready: [] }, projects: [], cannotTell: [] }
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
  for (const key of GROUP_ORDER) {
    for (const r of Array.isArray(groups[key]) ? groups[key] : []) {
      const group = r.verb === 'start' ? 'ready' : r.verb === 'blocked' ? 'waiting' : PAGE_GROUP[key] || key
      const srv = r.repo ? server(r.repo) : null
      // A link is offered only where it can open: the project's server is up,
      // and it is reachable from where this page was asked for.
      const reachable = srv && (!srv.loopbackOnly || host === '127.0.0.1' || host === 'localhost')
      const row = {
        project: r.project || '?',
        repo: r.repo || null,
        spec: r.spec,
        verb: r.verb || null,
        // A `/no-spec` branch has no document and so no verb: that is work
        // under way, not something that could not be read.
        kind: KIND[r.verb] || r.verb || (r.text === '(no spec)' ? 'no spec' : 'cannot tell'),
        text: r.text || '',
        group,
        url: reachable && group !== 'done' ? `http://${host}:${srv.port}/${srv.token ? srv.token + '/' : ''}${encodeURIComponent(r.spec)}` : null,
        // Said only where a page is what the row is waiting on.
        serverDown: !srv && Boolean(r.repo) && (r.verb === 'verdict' || r.verb === 'claim'),
      }
      model.groups[group].push(row)
      if (!byProject.has(row.project)) byProject.set(row.project, [])
      byProject.get(row.project).push(row)
    }
  }
  model.projects = [...byProject.entries()].map(([name, rows]) => ({ name, rows }))
  model.cannotTell = Array.isArray(data.cannotTell) ? data.cannotTell.map((c) => ({ project: c.project, reason: c.reason })) : []
  return model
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
  return {
    get() {
      if (entry && now() - entry.at < ttlMs) return Promise.resolve({ ...entry, refreshing: false })
      if (entry && stale) {
        refresh()
        return Promise.resolve({ ...entry, refreshing: true })
      }
      return refresh().then((fresh) => (fresh.value && fresh.value.ok ? { ...fresh, refreshing: false } : entry ? { ...entry, refreshing: false } : { ...fresh, refreshing: false }))
    },
    /** Start a read now, for a server that wants its first page to be quick. */
    warm() {
      refresh()
    },
  }
}

module.exports = { runCli, readBoard, readDay, reviewServerFor, buildModel, cached, KIND, BOARD_TIMEOUT_MS, DAY_TIMEOUT_MS }
