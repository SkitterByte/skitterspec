'use strict'

/**
 * The host daemon for one project (feat-hub-hosted-agents decision 2): a
 * loopback control server that runs the person's own `claude` CLI, one
 * session per spec, and keeps the list.
 *
 *   node server.js <stateDir>
 *
 * Bound to 127.0.0.1 only, and every request carries the control secret from
 * the state directory, so only someone who can read this person's files can
 * drive it. The hub reaches it in phase 4, for whoever its access rule lets
 * in (`hub/access.js`); this server never faces the network.
 *
 * The state directory holds `host.json` (project, engine entry, port, control
 * secret, written by `host start`) and `sessions.json`, the list a restart
 * reads back (phase 3).
 */

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const crypto = require('node:crypto')

const { stalledOf } = require('../env/needs.js')
const { parseRun, promptFor, VERBS, specNameFor, ideaPrompt, SPEC_NAME, parseIdea, ideaHandle } = require('./verbs.js')
const { runSession } = require('./session.js')
const bridge = require('./bridge.js')
const roster = require('./roster.js')

const MAX_BODY = 4096

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2))
  fs.renameSync(tmp, file)
}

/** Constant-time compare of the control secret. */
function sameSecret(a, b) {
  const x = Buffer.from(String(a || ''))
  const y = Buffer.from(String(b || ''))
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y)
}

/**
 * Where a verb's session stands. `{ ok, cwd, worktree }` or `{ ok: false, why }`.
 * `resolved` is `spec-env resolve <spec> --json` (null for an idea). Pure but
 * for `exists`.
 *
 * `resolve` names the worktree a spec WOULD have before it has one, so the
 * path is asked about on disk: a backlog spec's `start` stands in the primary
 * checkout, where `/spec-start` provisions it. Taking the path as read sent
 * every hosted start of a backlog spec into a folder that did not exist, and
 * the spawn failed (found by feat-run-canary).
 *
 * WHAT WOULD FOOL THIS: a worktree left behind by a declined teardown still
 * resolves, so a finished spec could be started again here. The verbs it
 * would run (`/spec-start`, `/spec-next`) refuse a completed spec themselves.
 */
function placeFor(verb, project, resolved, { exists = fs.existsSync } = {}) {
  const where = VERBS[verb].where
  if (where === 'primary') return { ok: true, cwd: project, worktree: null }
  if (!resolved || !resolved.ok) return { ok: false, why: 'the engine cannot find that spec here' }
  if (resolved.worktree && exists(resolved.worktree)) return { ok: true, cwd: resolved.worktree, worktree: resolved.worktree }
  if (where === 'either') return { ok: true, cwd: project, worktree: null }
  return { ok: false, why: `it has no worktree, and ${verb} would build in the primary checkout` }
}

const FINISHED = new Set(['complete', 'cancelled'])

/**
 * What a session that just ended its turn is owed, from the engine — never
 * from the session's own words. `{ kind: 'review'|'ask'|'steps', since }` or
 * null. Pure over the three engine answers.
 *
 * WHAT WOULD FOOL THIS: an engine answer that will not parse reads as nothing
 * owed, so the session ends rather than waiting forever on a guess. Its page
 * still holds whatever was asked, and `resume` from the hub picks it up.
 */
function owedFrom({ gate, turn, questions, resolved = null }) {
  // A finished spec owes nothing: its last turn can still name the review the
  // Complete answered, since nothing marks a landed spec's turn done (found in
  // the canary's first real run, where the session waited on it for ever).
  // Unreadable → not finished, so this only ever ends a wait, never invents one.
  if (resolved && resolved.ok && FINISHED.has(resolved.bucket)) return null
  if (gate && gate.state === 'armed' && gate.armedAt) return { kind: 'review', since: gate.armedAt }
  const cur = turn && turn.turn && Array.isArray(turn.turn.items) ? turn.turn.items.find((i) => i.state === 'current') : null
  if (cur && cur.since) {
    if (cur.type === 'question') return { kind: 'ask', since: cur.since }
    if (cur.type === 'steps') return { kind: 'steps', since: cur.since }
    if (cur.type === 'review') return { kind: 'review', since: cur.since }
  }
  const open = ((questions && questions.questions) || []).filter((q) => !q.answer).map((q) => q.askedAt).filter(Boolean).sort()
  return open.length ? { kind: 'ask', since: open[0] } : null
}

/** The hosted verb a finishing verdict runs under, or null. Pure. */
function finishingVerb(verdict) {
  if (verdict === 'complete' || verdict === 'commit-land') return 'complete'
  if (verdict === 'push' || verdict === 'pr') return 'pr'
  return null
}

/**
 * Has a session that ended its turn with nothing owed stopped early
 * (feat-run-stall-watchdog decision 1)? `{ run, reason }` or null. Pure over
 * `spec-env run status <spec> --json` and the session's own record.
 *
 * THE RUN RECORD IS THE POSITIVE SIGNAL. An autonomous run closes its record
 * (`run end`) after its last phase, so a record still `active` says phases
 * remain. A stop the run recorded during this turn (`run stop`, for a blocker
 * or an epic wait) is the run handing back on purpose, not a stall.
 *
 * WHAT WOULD FOOL THIS: a run status that will not parse, a corrupt record or
 * a spec with no record all read as no stall, so the session ends as it did
 * before this existed: an early stop missed, never a finished run accused.
 * A supervised spec keeps no record unless someone switched its mode, and a
 * supervised phase always ends owed, so it does not reach here.
 */
function stallFrom(status, rec) {
  const record = status && status.ok && status.record && typeof status.record === 'object' ? status.record : null
  if (!record || record.active !== true) return null
  const since = String((rec && rec.lastWokeAt) || '')
  const stops = Array.isArray(record.stops) ? record.stops : []
  if (stops.some((x) => x && String(x.at || '') >= since)) return null
  return { run: record.startedAt || null, reason: stallReason(rec) }
}

/*
 * THE STOP CAUSE (feat-hub-control-surface phase 3): how a stalled or failed
 * session stopped, sorted from the same inputs `stallReason` reads, so the hub
 * can say it in words. `reason` stays as it is beside it.
 *
 *   usage-limit  the error text names a plan or rate limit
 *   error        any other error text, or an `error_*` result subtype
 *   turn-ended   the turn ended cleanly (`success`), or with a subtype this
 *                does not know, kept raw in `text`
 *
 * WHAT WOULD FOOL THIS: the CLI's wording. claude reports a spent plan as an
 * error result whose text says so ("Claude AI usage limit reached|<epoch>",
 * "5-hour limit reached ∙ resets 3pm", "You've hit your limit"), and an API
 * rate limit as a 429 or "rate limit". A limit worded some other way reads as
 * `error`, never as `turn-ended`, and its text is kept either way: the person
 * still reads what it said. Nothing is dropped. A bare "limit reached" is not
 * taken as one, since a context or turn limit says the same.
 */
const USAGE_LIMIT_RE = /(?:usage|(?:5|five)[- ]hour|weekly|session) limit|hit your (?:usage )?limit|rate[ _-]?limit|too many requests|\b429\b/i

/** `{ kind, text }` for a stopped session's record. Pure. */
function stopCause(rec) {
  const subtype = rec && rec.lastResult ? String(rec.lastResult) : ''
  // A failed start's own error is why it failed; a turn's error text is why
  // that turn ended. Either is kept, never both mixed.
  const raw = rec && rec.state === 'failed' && rec.error ? String(rec.error) : String((rec && (rec.lastError || rec.error)) || '')
  const first = raw.split('\n')[0].trim().slice(0, 200)
  if (raw && USAGE_LIMIT_RE.test(raw)) return { kind: 'usage-limit', text: first }
  if (first) return { kind: 'error', text: first }
  if (/^error/i.test(subtype)) return { kind: 'error', text: subtype }
  // `success` is the clean ending; anything else unknown is kept as said.
  return { kind: 'turn-ended', text: subtype && subtype !== 'success' ? subtype.slice(0, 200) : '' }
}

// The states that carry a stop cause.
const STOPPED_EARLY = new Set(['stalled', 'failed'])

/** One line saying how the last turn ended, cut to 200 characters. Pure. */
function stallReason(rec) {
  const subtype = rec && rec.lastResult ? String(rec.lastResult) : 'the turn ended'
  const detail = rec && rec.lastError ? String(rec.lastError).split('\n')[0].trim() : ''
  const how = subtype === 'success' ? 'the turn ended with phases left' : subtype
  return (detail ? `${how}: ${detail}` : how).slice(0, 200)
}

// The fixed prompt the host resumes a stalled run with (decision 3). No page
// text and nothing a person typed reaches the session through it.
const STALL_PROMPT = '/spec-next\n\nThis run stopped early, with phases still to build and nothing asked of the operator. Carry on from the spec files and git log.'

// The states a hub Resume continues in the same session.
const RESUMABLE = new Set(['interrupted', 'stalled', 'failed', 'stopped'])

const WAIT_ARGS = {
  review: (t, since) => ['spec-env', 'review', 'wait', t, '--since', since],
  ask: (t, since) => ['spec-env', 'ask', 'wait', t, '--since', since],
  steps: (t, since) => ['spec-env', 'steps', 'wait', t, '--since', since],
}

/** The fixed prompt that wakes a session when what it waited on lands. Pure. */
function wakePrompt(kind, t, since) {
  const tail = ' Do not start a wait yourself; the host wakes you for the next one.'
  if (kind === 'review') {
    return `The review verdict for ${t} has arrived from the page, and this run started the wait, so claim it with \`skitterspec spec-env review ${t} --claim-since ${since} --json\` and act on it as /spec-next says for that verdict. If it asks for changes, work them, render the page again with \`skitterspec spec-env review ${t}\`, and end your turn on the banner.${tail}`
  }
  if (kind === 'ask') return `An answer for ${t} has arrived from the page, and this run started the wait, so claim it with \`skitterspec spec-env ask ${t} --claim-since ${since} --all --json\` and act on it.${tail}`
  return `Results from the Steps tab for ${t} have arrived, and this run started the wait, so read them with \`skitterspec spec-env steps ${t} --claim-since ${since}\` and act on them as /spec-next says.${tail}`
}

// How often the roster is checked with nothing else prompting it, and how
// long a spec's needs and the spec branches are trusted before a re-read.
const ROSTER_EVERY_MS = 5000
const NEEDS_TTL_MS = 10_000
const BRANCHES_TTL_MS = 60_000
// An idle event stream sends a comment this often (feat-hub-live-updates).
const KEEP_ALIVE_MS = 15_000

/** The spec branches of a project (`land.specDocs: "branch"`); [] on any cannot-tell. */
function scanBranches(project) {
  try {
    const { loadEnvConfig } = require('../env/config.js')
    const { specBranchDocs } = require('../env/specbranches.js')
    const { resolveBaseBranch } = require('../env/resolve.js')
    const { execFileSync } = require('node:child_process')
    const git = (argv) => {
      try {
        return execFileSync('git', ['-C', project, ...argv], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString().trim()
      } catch {
        return null
      }
    }
    const { config } = loadEnvConfig(project)
    return specBranchDocs(git, config, resolveBaseBranch(config, git)).map((b) => ({ folder: b.folder, bucket: b.bucket, ref: b.ref }))
  } catch {
    return []
  }
}

/** The project's spec folders on disk; [] when they cannot be read. */
function scanFolders(project) {
  try {
    return require('../products.js').listSpecFolders(project)
  } catch {
    return []
  }
}

/**
 * The prompt that hands a hosted session its hub messages (feat-agent-inbox
 * phase 3). Pure.
 */
function messagesPrompt(messages) {
  const head = messages.length === 1 ? 'A message from the operator, sent through the skitterspec hub:' : `${messages.length} messages from the operator, sent through the skitterspec hub, oldest first:`
  const body = messages.map((m) => `(sent ${m.at}${m.from ? `, from ${m.from}` : ''})\n${m.text}`).join('\n\n---\n\n')
  return `${head}\n\n${body}\n\nTreat it as if the operator had typed it into this session.`
}

const INBOX_EVERY_MS = 2000

function createHost(stateDir, { runSessionImpl = runSession, exec, waitImpl, gitImpl, now = () => new Date(), hubDir = null, watch = false, readRosterImpl = roster.readRoster, scanFoldersImpl = scanFolders, scanBranchesImpl = scanBranches, keepAliveMs = KEEP_ALIVE_MS, existsImpl = fs.existsSync } = {}) {
  const cfg = readJson(path.join(stateDir, 'host.json'), null)
  if (!cfg || !cfg.project || !cfg.control) throw new Error(`${stateDir}/host.json is missing or unreadable — start the host with skitterspec host start`)
  const run = exec || ((args) => bridge.runEngine(args, { cwd: cfg.project, entry: cfg.engine }))
  const max = Number.isInteger(cfg.maxSessions) && cfg.maxSessions > 0 ? cfg.maxSessions : 3
  const sessionsFile = path.join(stateDir, 'sessions.json')
  const sessions = new Map(Object.entries(readJson(sessionsFile, {})))
  const live = new Map() // target -> running claude process promise
  const waits = new Map() // target -> { cancel }
  const queued = [] // { target, verb, prompt?, resume? }
  const save = () => writeJson(sessionsFile, Object.fromEntries(sessions))
  const set = (t, patch) => {
    const next = { ...(sessions.get(t) || { target: t }), ...patch }
    // A stalled or failed session carries its stop cause; any other state
    // sheds it, so a resumed session never shows an old one.
    if (patch && patch.state) {
      if (STOPPED_EARLY.has(next.state)) next.cause = stopCause(next)
      else delete next.cause
    }
    sessions.set(t, next)
    save()
  }
  const json = async (args) => {
    try {
      return JSON.parse((await run(args)).stdout)
    } catch {
      return null
    }
  }
  const transcript = (t) => path.join(cfg.project, '.spec-env', 'host', `${t}.jsonl`)

  // THE INBOX (feat-agent-inbox phase 3). A hosted session's messages are
  // queued under its claude session id, as a CLI session's are. Mid-turn,
  // its own PostToolUse hook hands them over where agent mode is on; at the
  // end of a turn the host writes them to its stream-json input; a session
  // with no process gets them in the prompt that resumes it; and a waiting
  // one is woken by them (`checkInbox`).
  const inboxDir = hubDir || cfg.hubDir || require('../hub/server.js').hubStateDir()
  const inbox = require('../hub/inbox.js')
  const undelivered = (sid) => (sid ? inbox.listMessages(inboxDir, sid).filter((m) => !m.deliveredAt) : [])
  const takeMessages = (sid) => undelivered(sid).filter((m) => inbox.markDelivered(inboxDir, sid, m.id, now()))

  // THE HOLD (feat-hub-run-controls). A target is held when its session id is,
  // or a hold names its spec (`agent hold <spec>` before the session had an
  // id). A held target is launched by nothing but a person's Resume: not a
  // wake, a message or the stall watchdog. Its hook refuses every tool call
  // too, so a process already running ends its turn.
  const holds = require('../env/hold.js')
  const holdsOn = (t) => holds.holdsForSpec(inboxDir, { project: cfg.project, spec: t, sessions: [sessions.get(t) && sessions.get(t).sessionId] })
  const isHeld = (t) => holdsOn(t).length > 0
  const release = (t) => {
    for (const h of holdsOn(t)) holds.clearHold(inboxDir, h.session)
  }

  // The engine's wait, in this process, with no time limit. Returns a promise
  // and a way to stop it. Injectable for tests.
  const waitFor =
    waitImpl ||
    ((args) => {
      const cmd = bridge.engineCommand(cfg.engine)
      const { spawn } = require('node:child_process')
      const child = spawn(cmd.file, [...cmd.args, ...args], { cwd: cfg.project, windowsHide: true, stdio: 'ignore' })
      return { done: new Promise((r) => child.on('close', (code) => r(code === 0))), cancel: () => child.kill() }
    })

  function launch(t, verb, { prompt, resume = null }) {
    const rec = sessions.get(t)
    // A resumed session gets whatever was queued for it while it had no process.
    const held = resume ? takeMessages(resume) : []
    if (held.length) prompt = `${prompt}\n\n${messagesPrompt(held)}`
    set(t, { state: 'working', wait: null, lastWokeAt: now().toISOString() })
    const promise = runSessionImpl({
      claude: cfg.claude || 'claude',
      cwd: rec.cwd,
      prompt,
      resume,
      stateDir,
      spec: t,
      transcript: transcript(t),
      approveConfig: { spec: t, verb, worktree: rec.worktree || null, project: cfg.project, engine: cfg.engine, permissions: cfg.permissions || {}, log: transcript(t) },
      onEvent: (m) => {
        if (m.type === 'system' && m.subtype === 'init' && m.session_id && sessions.get(t).sessionId !== m.session_id) set(t, { sessionId: m.session_id })
        if (m.type === 'result') set(t, { lastResult: m.subtype, lastError: m.is_error ? String(m.result || (Array.isArray(m.errors) ? m.errors.join('; ') : '') || '').slice(0, 2000) : null, costUsd: m.total_cost_usd })
      },
      // One turn per process: the host decides what comes next once it ends,
      // unless a message came in during the turn: that goes in on the same
      // input, as the operator's next prompt would.
      onResult: async () => {
        const got = takeMessages(sessions.get(t).sessionId)
        return got.length ? messagesPrompt(got) : null
      },
    })
    live.set(t, promise)
    // Which process this turn is, and when it started: a pid alone is reused
    // by the OS, so the pair is what a sandbox kill checks before it signals.
    if (Number.isInteger(promise.pid)) set(t, { pid: promise.pid, pidStart: require('../env/sandbox.js').procStart(promise.pid) })
    promise.then(async (r) => {
      live.delete(t)
      if (r.error) set(t, { state: 'failed', error: r.error, endedAt: now().toISOString() })
      else if (sessions.get(t).state === 'stopped') {
        /* stopped from outside: leave it */
      } else if (isHeld(t)) set(t, { state: 'stopped', wait: null, endedAt: now().toISOString() })
      else await afterTurn(t)
      drain()
    })
  }

  async function afterTurn(t) {
    const [gate, turn, questions, resolved] = await Promise.all([
      json(['spec-env', 'review', 'gate', t, '--json']),
      json(['spec-env', 'turn', 'show', t, '--json']),
      json(['spec-env', 'ask', t, '--json']),
      json(['spec-env', 'resolve', t, '--json']),
    ])
    const owed = owedFrom({ gate, turn, questions, resolved })
    if (owed) {
      set(t, { state: 'waiting', wait: owed })
      return arm(t)
    }
    // Nothing owed: a finished run, or one that stopped early. The run record
    // tells them apart (`stallFrom`); anything it cannot read stays `ended`.
    const rec = sessions.get(t)
    const stalled = stallFrom(await json(['spec-env', 'run', 'status', t, '--json']), rec)
    if (!stalled) return set(t, { state: 'ended', wait: null, endedAt: now().toISOString() })
    // One automatic resume per run (decision 2). A second stall in the same
    // run is held for the person: a usage limit fails the resume at once, and
    // that failure is this second stall.
    const again = Boolean(rec.stall && rec.stall.resumed && rec.stall.run === stalled.run)
    const at = now().toISOString()
    if (again || !rec.sessionId) return set(t, { state: 'stalled', wait: null, stall: { ...stalled, at, resumed: again }, endedAt: at })
    set(t, { state: 'stalled', wait: null, stall: { ...stalled, at, resumed: true } })
    enqueue({ target: t, verb: rec.verb, prompt: STALL_PROMPT, resume: rec.sessionId })
  }

  // Waits on what the session is owed, then resumes the same session.
  function arm(t) {
    const rec = sessions.get(t)
    if (!rec || !rec.wait || waits.has(t)) return
    const { kind, since } = rec.wait
    const w = waitFor(WAIT_ARGS[kind](t, since))
    waits.set(t, w)
    w.done.then(async (arrived) => {
      waits.delete(t)
      const now2 = sessions.get(t)
      if (!arrived || !now2 || now2.state !== 'waiting') return
      // A finishing verdict pressed on the page (Complete, Push branch, Open
      // PR) is what permits landing or a push: the woken session runs under
      // that finishing verb, so the policy lets it through — a push still
      // asked on the page first (decision 11). Read, never claimed: the
      // session claims it.
      let verb = now2.verb
      if (kind === 'review') {
        const w8 = await json(['spec-env', 'review', 'waiting', '--json'])
        const pass = ((w8 && w8.waiting) || []).filter((x) => x.spec === t && String(x.at) >= String(since)).pop()
        if (pass) verb = finishingVerb(pass.verdict) || verb
      }
      if (verb !== now2.verb) set(t, { verb })
      enqueue({ target: t, verb, prompt: wakePrompt(kind, t, since), resume: now2.sessionId || null })
    })
  }

  // A waiting session is woken by a message as by a verdict: its wait is
  // stopped and the same session resumed, with the message in the prompt.
  // Returns the targets it woke.
  function checkInbox() {
    const woke = []
    for (const [t, rec] of sessions) {
      if (rec.state !== 'waiting' || !rec.sessionId || !undelivered(rec.sessionId).length) continue
      const w = waits.get(t)
      if (w) {
        w.cancel()
        waits.delete(t)
      }
      set(t, { wait: null })
      enqueue({ target: t, verb: rec.verb, prompt: `A message has arrived for you through the hub while you were waiting on ${t}. Read it and act on it, then end your turn as before.`, resume: rec.sessionId })
      woke.push(t)
    }
    return woke
  }

  function enqueue(job) {
    queued.push(job)
    if (live.size >= max) set(job.target, { state: 'queued' })
    drain()
  }

  function drain() {
    while (live.size < max && queued.length) {
      const job = queued.shift()
      if (live.has(job.target)) continue
      // A wake, a message or a stall resume that lands on a held target is
      // dropped, and the session reads as stopped: Resume is how it goes on.
      if (isHeld(job.target)) {
        set(job.target, { state: 'stopped', wait: null, endedAt: now().toISOString() })
        continue
      }
      launch(job.target, job.verb, { prompt: job.prompt, resume: job.resume })
    }
  }

  // git in the project's primary checkout. Injectable for tests.
  const git =
    gitImpl ||
    ((args) =>
      new Promise((resolve) => {
        require('node:child_process').execFile('git', ['-C', cfg.project, ...args], { windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr }))
      }))

  /**
   * SPEC IT (feat-hub-followups phase 5): name the spec from the idea's title
   * and provision its `--docs` worktree BEFORE the session starts, so the
   * grill's questions reach a real spec page. `{ ok, spec, worktree }` or
   * `{ ok: false, status, why }`. WHAT WOULD FOOL THIS: the plan is read for
   * its one `git worktree add <path> -b <branch> <base>` line; a path with a
   * space in it does not match, and the idea is refused rather than guessed.
   */
  async function provisionIdea(idea) {
    const listed = await json(['idea', 'list', '--json'])
    const ideas = (listed && listed.ideas) || []
    const found = ideas.find((x) => (idea.startsWith('#') ? x.identifier === idea : `idea:${x.id}` === idea))
    if (!found) return { ok: false, status: 404, why: `no idea ${idea} is waiting in this project` }
    const base = specNameFor(found.title, found.id || found.identifier)
    let spec = null
    for (let n = 1; n <= 9 && !spec; n++) {
      const name = n === 1 ? base : `${base}-${n}`
      const r = await json(['spec-env', 'resolve', name, '--json'])
      if (!(r && r.ok)) spec = name
    }
    if (!spec) return { ok: false, status: 409, why: `${base} and its next eight names are taken` }
    const plan = String((await run(['spec-env', 'up', spec, '--docs'])).stdout || '')
    const m = /^\s*git worktree add (\S+) -b (\S+) (\S+)\s*$/m.exec(plan)
    if (!m) return { ok: false, status: 409, why: `could not read the provisioning plan for ${spec}` }
    const added = await git(['worktree', 'add', m[1], '-b', m[2], m[3]])
    if (!added.ok) return { ok: false, status: 409, why: `git worktree add failed for ${spec}: ${String(added.stderr || '').trim()}` }
    // Seeds the gitignored files; nothing more under --docs. Best-effort.
    await run(['spec-env', 'bootstrap', spec, '--docs']).catch(() => null)
    return { ok: true, spec, worktree: m[1] }
  }

  /**
   * THE `idea` VERB (feat-hub-control-surface phase 5, decision 2): run
   * `skitterspec idea add <text> --json` in the project, through the same
   * engine every other host command runs through, and hand back its answer.
   * No session, no prompt: the text is one argv element of an execFile, so
   * it reaches the idea store and nothing else. The idea store is what
   * writes (`ideacmd.js`); this only carries its words back.
   *
   *   201 { ok, id, title, ... }       the store's own answer, `id` the handle `spec` takes
   *   409 { error }                    the store refused, in its words
   *   400 { error }                    the text was refused before anything ran
   *   502 { error }                    it answered in no shape this reads
   *
   * WHAT WOULD FOOL THIS: an engine that printed JSON with no `ok` is read as
   * a failure, never as a capture: a 201 is said only on `ok: true`.
   */
  async function addIdea(text) {
    const p = parseIdea(text)
    if (!p.ok) return { status: 400, body: { error: p.why } }
    const out = await run(VERBS.idea.args(p.text))
    let answer = null
    try {
      answer = JSON.parse(String((out && out.stdout) || ''))
    } catch {
      answer = null
    }
    if (answer && answer.ok === true) return { status: 201, body: { ...answer, id: ideaHandle(answer) } }
    if (answer && typeof answer.refused === 'string') return { status: 409, body: { error: answer.refused } }
    const said = String((out && out.stderr) || '').trim().split('\n')[0]
    return { status: 502, body: { error: said ? `skitterspec idea add failed: ${said}` : 'skitterspec idea add printed nothing this host can read' } }
  }

  async function start(target, verb, flags = null) {
    const p = parseRun(target, verb, flags)
    if (!p.ok) return { status: 400, body: { error: p.why } }
    // An idea becomes a spec before its session starts, and the session is
    // kept under that spec's name, so its waits, questions and hub row are
    // the spec's own.
    if (VERBS[p.verb].target === 'idea') {
      const made = await provisionIdea(p.target)
      if (!made.ok) return { status: made.status, body: { error: made.why } }
      sessions.set(made.spec, { target: made.spec, verb: p.verb, idea: p.target, cwd: made.worktree, worktree: made.worktree, sessionId: null, state: 'queued', startedAt: now().toISOString() })
      save()
      enqueue({ target: made.spec, verb: p.verb, prompt: ideaPrompt(p.target, made.spec), resume: null })
      return { status: 202, body: { target: made.spec, verb: p.verb, cwd: made.worktree, state: sessions.get(made.spec).state } }
    }
    const cur = sessions.get(p.target)
    if (live.has(p.target) || queued.some((j) => j.target === p.target) || (cur && cur.state === 'waiting')) {
      return { status: 409, body: { error: `${p.target} already has a hosted session (${cur ? cur.state : 'working'})` } }
    }
    let resolved = null
    if (VERBS[p.verb].target === 'spec') resolved = await json(['spec-env', 'resolve', p.target, '--json'])
    const place = placeFor(p.verb, cfg.project, resolved, { exists: existsImpl })
    if (!place.ok) return { status: 404, body: { error: place.why } }
    // A fresh verb is a fresh session: `resume` of a spec carries the old id
    // only when its last session was interrupted mid-turn.
    // A stalled or failed one is the same session picked up again
    // (feat-run-stall-watchdog): its Resume continues it, not a fresh one.
    // So is a stopped one (feat-hub-run-controls decision 4).
    const carry = cur && RESUMABLE.has(cur.state) && p.verb === 'resume' ? cur.sessionId || null : null
    // Starting from the hub is a person's act, from a device that is in: it is
    // the Resume that lifts a hold. Lifted before the launch, or the
    // session's own hook would refuse its first tool call.
    release(p.target)
    sessions.set(p.target, { target: p.target, verb: p.verb, cwd: place.cwd, worktree: place.worktree, sessionId: carry, state: 'queued', startedAt: now().toISOString() })
    save()
    enqueue({ target: p.target, verb: p.verb, prompt: promptFor(p.verb, p.target, p.run || null), resume: carry })
    const state = sessions.get(p.target).state
    return { status: 202, body: { target: p.target, verb: p.verb, cwd: place.cwd, state } }
  }

  function stop(target, { by = 'hub', note = null } = {}) {
    const rec = sessions.get(target)
    if (!rec) return { status: 404, body: { error: `no session for ${target}` } }
    // The hold first (decision 4): a verdict landing between the kill and the
    // record must find the target held, and the hook refuses the process any
    // tool call it was about to make. Best-effort: a hold that cannot be
    // written leaves the stop as it always was.
    // A hold already on it (the hub's Stop writes one, with the operator's
    // note, before it asks) is kept: this one would only say less.
    try {
      const sid = rec.sessionId || `host-${target}`
      if (!holds.readHold(inboxDir, sid)) holds.setHold(inboxDir, { session: sid, spec: target, project: cfg.project, by, note, now: now() })
    } catch {
      /* the kill and the stopped record still hold it */
    }
    const q = queued.findIndex((j) => j.target === target)
    if (q >= 0) queued.splice(q, 1)
    const running = live.get(target)
    if (running && typeof running.stop === 'function') running.stop()
    const w = waits.get(target)
    if (w) {
      w.cancel()
      waits.delete(target)
    }
    set(target, { state: 'stopped', endedAt: now().toISOString() })
    return { status: 200, body: { target, state: 'stopped' } }
  }

  // A record read back is not a running process. A session mid-turn when the
  // host went down is interrupted; one that was waiting waits again, on the
  // same window, so an answer given during the restart still wakes it.
  for (const [k, s] of sessions) {
    if (s.state === 'working' || s.state === 'queued') sessions.set(k, { ...s, state: 'interrupted' })
  }
  save()
  // A held one does not: nothing wakes it but a Resume.
  for (const [k, s] of sessions) if (s.state === 'waiting' && !isHeld(k)) arm(k)

  const list = () => [...sessions.values()].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))

  // ── the roster and the spec index (feat-agent-liveness phase 2) ──────────
  // Kept in memory and refreshed on a beat landing and every few seconds, so
  // a read never waits on a scan. A refresh that fails keeps the last good
  // answer and says when it was made; it never empties the list.
  const hubState = hubDir || cfg.hubDir || require('../hub/server.js').hubStateDir()
  let agentsCache = { ok: true, at: null, agents: [] }
  let specsCache = { at: null, specs: [] }
  let branchesCache = { at: 0, branches: [] }
  const needsCache = new Map() // spec -> { at, need }
  let refreshing = null

  async function needOf(spec, holders = []) {
    const hit = needsCache.get(spec)
    if (hit && now().getTime() - hit.at < NEEDS_TTL_MS) return hit.need
    const [gate, turn, questions, resolved] = await Promise.all([
      json(['spec-env', 'review', 'gate', spec, '--json']),
      json(['spec-env', 'turn', 'show', spec, '--json']),
      json(['spec-env', 'ask', spec, '--json']),
      json(['spec-env', 'resolve', spec, '--json']),
    ])
    let need = owedFrom({ gate, turn, questions, resolved })
    // Nothing owed is not nothing needed: the run may have stopped early
    // (feat-run-stall-watchdog phase 2). The same rule the pages read.
    if (!need) {
      const status = await json(['spec-env', 'run', 'status', spec, '--json'])
      const stalled = stalledOf({ hosted: sessions.get(spec) || null, run: status && status.ok ? status.record : null, agents: holders, owed: false, held: isHeld(spec) })
      if (stalled) need = { kind: 'stalled', since: stalled.since }
    }
    needsCache.set(spec, { at: now().getTime(), need })
    return need
  }

  // ── the event stream (feat-hub-live-updates phase 1) ─────────────────────
  // Every refresh compares what it read with what it last sent, and sends
  // only what changed, as `roster`, `specs` or `needs`. The hub holds one
  // `GET /events` per host and fans the events out to its browsers.
  const listeners = new Set()
  const sentSig = new Map() // type -> signature of the last payload sent
  let needsNow = {}
  const payloadOf = {
    roster: () => ({ ok: agentsCache.ok, why: agentsCache.why || null, at: agentsCache.at, agents: agentsCache.agents }),
    specs: () => ({ at: specsCache.at, specs: specsCache.specs }),
    needs: () => ({ needs: needsNow }),
  }
  function publish() {
    if (!agentsCache.at && agentsCache.ok) return // nothing read yet
    for (const type of Object.keys(payloadOf)) {
      const payload = payloadOf[type]()
      const sig = signatureOf(type, payload)
      if (sentSig.get(type) === sig) continue
      sentSig.set(type, sig)
      for (const l of listeners) l(type, payload)
    }
  }
  /** Calls `listener(type, payload)` on each change; returns the unsubscribe. */
  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  async function refresh() {
    if (refreshing) return refreshing
    refreshing = (async () => {
      // Yield first. With no spec to ask about, nothing below awaits, so the
      // body (its `finally` included) would run before `refreshing` is
      // assigned, and the settled promise would then stay set for good:
      // every later refresh would return the first read. Measured
      // 2026-12-11: a host listed no agents for six minutes after its start.
      await null
      try {
        const first = readRosterImpl({ hubDir: hubState, project: cfg.project, now: now() })
        if (!first.ok) {
          agentsCache = { ...agentsCache, ok: false, why: first.why }
        } else {
          // A hosted session that stalled or failed has no live agent to
          // name its spec, so the host names it itself.
          const held = [...sessions.values()].filter((x) => x.state === 'stalled' || x.state === 'failed').map((x) => x.target)
          const specs = [...new Set([...first.agents.filter((a) => a.spec && a.state !== 'gone' && a.state !== 'cannot-tell').map((a) => a.spec), ...held])]
          const needs = new Map()
          for (const spec of specs) {
            const need = await needOf(spec, first.agents.filter((a) => a.spec === spec))
            if (need) needs.set(spec, need)
          }
          const second = needs.size ? readRosterImpl({ hubDir: hubState, project: cfg.project, now: now(), needs }) : first
          agentsCache = { ok: second.ok, at: now().toISOString(), agents: second.agents }
          needsNow = Object.fromEntries(needs)
        }
        if (now().getTime() - branchesCache.at > BRANCHES_TTL_MS) branchesCache = { at: now().getTime(), branches: scanBranchesImpl(cfg.project) }
        specsCache = { at: now().toISOString(), specs: roster.specIndexOf({ folders: scanFoldersImpl(cfg.project), branches: branchesCache.branches, roster: agentsCache.agents }) }
      } catch (error) {
        agentsCache = { ...agentsCache, ok: false, why: error.message }
      } finally {
        refreshing = null
      }
      publish()
    })()
    return refreshing
  }

  const timers = []
  if (watch) {
    refresh()
    const every = setInterval(refresh, ROSTER_EVERY_MS)
    every.unref()
    timers.push(every)
    // A readdir per waiting session, so cheap enough to poll. A bad read
    // wakes nothing; the next tick tries again.
    const mail = setInterval(() => {
      try {
        checkInbox()
      } catch {}
    }, INBOX_EVERY_MS)
    mail.unref()
    timers.push(mail)
    let soon = null
    const nudge = () => {
      if (soon) return
      soon = setTimeout(() => {
        soon = null
        refresh()
      }, 300)
      soon.unref()
    }
    // A question asked, a review rendered or pressed: the needs are re-read
    // at once rather than when their cache runs out, so they reach the hub
    // within the two seconds the spec asks for. Only this folder clears it:
    // a beat lands on every tool call, and re-asking the engine three
    // questions per spec on each would cost far more than it shows.
    const needsChanged = () => {
      needsCache.clear()
      nudge()
    }
    const watched = [
      [path.join(hubState, 'agents'), nudge],
      [path.join(hubState, 'bindings'), nudge],
      [path.join(cfg.project, 'specs'), nudge],
      [path.join(cfg.project, '.spec-env', 'reviews'), needsChanged],
    ]
    for (const [dir, onChange] of watched) {
      try {
        const w = fs.watch(dir, { recursive: process.platform !== 'linux' }, onChange)
        w.on('error', () => {})
        w.unref()
        timers.push(w)
      } catch {
        // not there yet: the interval covers it
      }
    }
  }
  const streams = new Set() // open `GET /events` responses
  const close = () => {
    for (const t of timers) (typeof t.close === 'function' ? t.close() : clearInterval(t))
    for (const end of streams) end()
  }

  /**
   * `GET /events`: server-sent events. What is already known is sent at once,
   * so a subscriber never waits a beat to learn the current state; after
   * that, only changes. A comment every `keepAliveMs` keeps an idle stream
   * from looking dead to a proxy or to the hub.
   */
  function stream(req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(': skitterspec host\n\n')
    const send = (type, payload) => res.write(sseFrame(type, payload))
    if (agentsCache.at) for (const type of Object.keys(payloadOf)) send(type, payloadOf[type]())
    const off = subscribe(send)
    const beat = setInterval(() => res.write(': keep-alive\n\n'), keepAliveMs)
    beat.unref()
    const end = () => {
      clearInterval(beat)
      off()
      streams.delete(end)
      res.end()
    }
    streams.add(end)
    req.on('close', end)
    if (!agentsCache.at) refresh()
  }

  function handler(req, res) {
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body) + '\n')
    }
    if (!sameSecret(req.headers['x-skitterspec-host'], cfg.control)) return reply(403, { error: 'forbidden' })
    if (req.method === 'GET' && req.url === '/events') return stream(req, res)
    let body = ''
    req.on('data', (d) => {
      body += d
      if (body.length > MAX_BODY) req.destroy()
    })
    req.on('end', async () => {
      if (req.method === 'GET' && req.url === '/sessions') return reply(200, { project: cfg.project, maxSessions: max, sessions: list() })
      if (req.method === 'GET' && req.url === '/agents') {
        if (!agentsCache.at) await refresh()
        return reply(200, { project: cfg.project, ...agentsCache })
      }
      // One spec's needs, in full (feat-agent-feed): what the agent page
      // draws. Read from the engine each time, never from the roster's
      // cache, which keeps only the oldest need's kind.
      if (req.method === 'GET' && /^\/needs\?/.test(req.url)) {
        const spec = new URLSearchParams(req.url.split('?')[1]).get('spec') || ''
        if (!SPEC_NAME.test(spec)) return reply(400, { error: 'name a spec: /needs?spec=<name>' })
        // Its own sessions, not the project host's: a sandbox host keeps them
        // under its own state dir (feat-run-stall-watchdog).
        const got = await json(['spec-env', 'needs', spec, '--json', '--host-state', stateDir])
        if (!got || !Array.isArray(got.needs)) return reply(502, { error: `could not read the needs of ${spec}` })
        return reply(200, { project: cfg.project, ...got })
      }
      if (req.method === 'GET' && req.url === '/specs') {
        if (!specsCache.at) await refresh()
        return reply(200, { project: cfg.project, ...specsCache })
      }
      // A new idea (feat-hub-control-surface phase 5): its text only.
      if (req.method === 'POST' && req.url === '/idea') {
        let b
        try {
          b = JSON.parse(body || '{}')
        } catch {
          return reply(400, { error: 'not JSON' })
        }
        if (!b || typeof b !== 'object' || Object.keys(b).some((k) => k !== 'text')) return reply(400, { error: 'text only — an idea is its words and nothing else' })
        const r = await addIdea(b.text)
        return reply(r.status, r.body)
      }
      if (req.method === 'POST' && (req.url === '/run' || req.url === '/stop')) {
        let b
        try {
          b = JSON.parse(body || '{}')
        } catch {
          return reply(400, { error: 'not JSON' })
        }
        // `auto` and `then` are run flags on the verb (feat-run-canary),
        // each checked against a fixed set by parseRun: still no free text.
        const allowed = req.url === '/run' ? ['target', 'verb', 'auto', 'then'] : ['target']
        if (Object.keys(b).some((k) => !allowed.includes(k))) return reply(400, { error: `${allowed.join(', ')} only — no free text reaches a session` })
        const r = req.url === '/run' ? await start(b.target, b.verb, { auto: b.auto, then: b.then }) : stop(String(b.target || ''))
        return reply(r.status, r.body)
      }
      return reply(404, { error: 'not found' })
    })
  }

  return { handler, start, stop, addIdea, list, live, waits, queued, afterTurn, checkInbox, refresh, close, subscribe, agents: () => agentsCache, specs: () => specsCache }
}

/** One server-sent event. The payload is JSON on a single `data:` line. Pure. */
function sseFrame(type, payload) {
  return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`
}

/**
 * What decides whether a payload changed. Pure. `at` is when it was read and
 * an agent's `ageMs` grows on every read, so both are left out: with them in,
 * every refresh would be a change and the stream would never go quiet.
 */
function signatureOf(type, payload) {
  if (type === 'roster') return JSON.stringify({ ...payload, at: null, agents: (payload.agents || []).map(({ ageMs, ...a }) => a) })
  if (type === 'specs') return JSON.stringify(payload.specs)
  return JSON.stringify(payload)
}

module.exports = { createHost, placeFor, sameSecret, owedFrom, stallFrom, stallReason, stopCause, USAGE_LIMIT_RE, STALL_PROMPT, wakePrompt, finishingVerb, messagesPrompt, scanFolders, scanBranches, sseFrame, signatureOf }

if (require.main === module) {
  const stateDir = path.resolve(process.argv[2])
  const host = createHost(stateDir, { watch: true })
  const cfg = readJson(path.join(stateDir, 'host.json'), {})
  http.createServer(host.handler).listen(cfg.port, '127.0.0.1', () => {
    process.stdout.write(`skitterspec host: listening on 127.0.0.1:${cfg.port}\n`)
  })
}
