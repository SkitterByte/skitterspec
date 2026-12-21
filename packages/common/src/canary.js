'use strict'

/**
 * `skitterspec canary <run|status>` (feat-run-canary): a real end-to-end run.
 *
 *   canary run [--claude <path>] [--drill stall|host] [--keep] [--json]
 *   canary status [--json]
 *
 * `run` builds a scratch project (a temp directory, `git init`, this engine
 * installed into it, the toy spec committed), starts that project's own host
 * and review server, asks the host for `start feat-canary-toy --auto --then
 * pause`, and follows the run through a fixed sequence of states, each with a
 * limit. When the final review is owed it presses `complete` through the
 * review page's own route, exactly as a person's press would arrive. It
 * always tears the scratch project down, and keeps the transcript when the
 * run failed.
 *
 * NOTHING HERE TOUCHES A REAL PROJECT. Every process it starts gets an
 * environment whose hub, host and project-registry state point inside the
 * scratch directory, and the only write outside it is the result file under
 * this machine's hub state directory (`canary/<timestamp>.json`).
 *
 * `--claude <path>` takes a stand-in for `claude` (decision 7), which is how
 * the suite runs this same code with no tokens.
 *
 * `--drill` breaks the run on purpose and passes only if it recovers by the
 * expected path (phase 2):
 *   stall  end the session's process after its first tool call, before phase
 *          1 is committed; expect the host's one automatic resume
 *          (feat-run-stall-watchdog), then the normal sequence
 *   host   at the final wait, stop the host and start it again; expect the
 *          wait restored, then press `complete` and expect the wake
 */

const fs = require('node:fs')
const os = require('node:os')
const net = require('node:net')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')

const TOY = 'feat-canary-toy'
const ASSET = path.join(__dirname, '..', 'assets', 'canary')
const KEEP_RESULTS = 30
const USAGE = 'Usage: skitterspec canary <run [--claude <path>] [--drill stall|host] [--keep] [--json] | status [--json]>\n'
const DRILLS = Object.freeze(['stall', 'host'])
// How long the host drill waits for a restarted host to show the wait again.
const RESTORE_MS = 60_000

/**
 * The states a run passes through, in order, and how long each may take from
 * the one before it (decision 4). Each test reads evidence of THIS state or a
 * later one, so a state the poll was too slow to catch (a `queued` that became
 * `working` between two reads) still counts as reached.
 */
const STEPS = Object.freeze([
  { id: 'queued', limitMs: 30_000 },
  { id: 'working', limitMs: 60_000 },
  { id: 'phase 1 committed', limitMs: 15 * 60_000 },
  { id: 'phase 2 committed', limitMs: 15 * 60_000 },
  { id: 'waiting on the final review', limitMs: 10 * 60_000 },
  { id: 'verdict claimed', limitMs: 5 * 60_000 },
  { id: 'complete', limitMs: 15 * 60_000 },
  { id: 'ended', limitMs: 5 * 60_000 },
])

// A session in one of these will not reach any later state by itself.
const DEAD = new Set(['failed', 'stopped', 'interrupted'])

/**
 * Whether a session is held for a person and will not move on its own.
 * `stalled` is two things: the first stall in a run is resumed by the host
 * at once, and the second is held (feat-run-stall-watchdog decision 2). The
 * held one is the one the host stamps `endedAt` on at the stall's own time.
 * WHAT WOULD FOOL THIS: a host that stopped stamping `endedAt` on a held
 * stall. Then this reads as not dead, and the canary fails at the step's
 * limit instead of at once: slower, never a wrong pass.
 */
function isDead(session) {
  if (!session) return false
  if (DEAD.has(session.state)) return true
  if (session.state !== 'stalled') return false
  const st = session.stall
  return Boolean(st && st.at && session.endedAt && session.endedAt >= st.at)
}

/** Which steps an observation proves, by index. Pure. */
function reachedBy(obs) {
  const s = obs.session
  const phases = new Set(obs.phases || [])
  const reached = new Set()
  if (s) reached.add(0)
  // A session that failed to spawn never worked: only these states, or a
  // committed phase, prove it did.
  if (s && (['working', 'waiting', 'ended'].includes(s.state) || phases.size)) reached.add(1)
  if (phases.has(1)) reached.add(2)
  if (phases.has(2)) reached.add(3)
  if (obs.pressed || (s && s.state === 'waiting' && s.wait && s.wait.kind === 'review' && phases.has(2))) reached.add(4)
  if (obs.passState === 'claimed') reached.add(5)
  if (obs.bucket === 'complete') reached.add(6)
  if (obs.bucket === 'complete' && s && s.state === 'ended') reached.add(7)
  return reached
}

/** What an observation shows, in words, for a failure line. Pure. */
function describe(obs) {
  const s = obs.session
  const parts = [s ? `session ${s.state}${s.wait ? ` on ${s.wait.kind}` : ''}${s.error ? ` (${s.error})` : ''}${s.state === 'stalled' && s.stall && s.stall.reason ? ` (${s.stall.reason})` : ''}` : 'no session']
  const n = (obs.phases || []).length
  parts.push(`${n} phase${n === 1 ? '' : 's'} committed`)
  if (obs.pressed) parts.push(`verdict ${obs.passState || 'sent'}`)
  parts.push(`spec in ${obs.bucket || 'no bucket'}`)
  return parts.join(', ')
}

/**
 * Follow the sequence. `observe()` is read every `pollMs`; `onReach(step)` runs
 * once as each step is reached (the run presses the verdict from it). Resolves
 * `{ ok, states, failure }`. A session in a dead state fails at once rather
 * than waiting out its limit. Everything is injected, so a test drives it with
 * a fake clock and fake observations.
 *
 * `drill` (phase 2) is read on every poll (`tick(obs, mark)`, which may act on
 * the run and returns a failure or null) and once at the end (`finish(obs)`).
 * `mark(id)` records what the drill did among the states. An `onReach` that
 * throws a `DrillFailure` fails the run with that failure.
 */
async function follow({ observe, onReach = async () => {}, onState = () => {}, drill = null, steps = STEPS, limits = {}, pollMs = 500, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const states = []
  let from = now()
  let last = from
  let at = 0
  let obs = null
  const push = (id, extra = {}) => {
    const t = now()
    states.push({ id, at: new Date(t).toISOString(), ms: t - last, ...extra })
    onState(states[states.length - 1])
    last = t
    return t
  }
  const mark = (id) => push(id, { drill: true })
  const fail = (failure) => ({ ok: false, states, failure })
  while (at < steps.length) {
    obs = await observe()
    const reached = reachedBy(obs)
    while (at < steps.length && reached.has(at)) {
      from = push(steps[at].id)
      try {
        await onReach(steps[at], obs, mark)
      } catch (e) {
        if (e instanceof DrillFailure) return fail(e.failure)
        return fail({ expected: (steps[at + 1] || steps[at]).id, seen: e.message, why: 'the press failed' })
      }
      at += 1
    }
    if (at >= steps.length) break
    if (drill) {
      const f = await drill.tick(obs, mark)
      if (f) return fail(f)
    }
    if (obs.question) {
      const q = obs.question
      return fail({ expected: steps[at].id, seen: `the session asked "${q.text}"${q.detail ? ` (${q.detail})` : ''}`, why: 'nobody answers a question in a canary run' })
    }
    const limit = limits[steps[at].id] || steps[at].limitMs
    const dead = isDead(obs.session)
    const ended = obs.session && obs.session.state === 'ended' && !reached.has(at)
    if (dead || ended || now() - from > limit) {
      return { ok: false, states, failure: { expected: steps[at].id, seen: describe(obs), why: dead || ended ? 'the session cannot reach it now' : `not within ${Math.round(limit / 1000)}s` } }
    }
    await sleep(pollMs)
  }
  const f = drill ? drill.finish(obs) : null
  return f ? fail(f) : { ok: true, states, failure: null }
}

/** A failure a drill raises from inside a press; `follow` reports it as is. */
class DrillFailure extends Error {
  constructor(failure) {
    super(failure.seen)
    this.failure = failure
  }
}

/* --------------------------------------------------------------------------
 * The drills (phase 2)
 * ------------------------------------------------------------------------ */

/**
 * `--drill stall`: end the session's process after its first tool call and
 * before phase 1 is committed, then expect the host's ONE automatic resume
 * (feat-run-stall-watchdog decision 2) and the normal sequence after it.
 *
 * `toolCalled()` says whether the transcript shows a tool call yet; `kill(s)`
 * ends the session's process and returns `{ ok, why }`.
 *
 * THE RESUME IS READ OFF THE HOST'S OWN RECORD: `stall` stays on the session
 * after the resumed turn starts, stamped `at` and `resumed`. A stall stamped
 * before the kill is not this one.
 * WHAT WOULD FOOL THIS: a host that cleared `stall` once the resumed turn
 * started. The drill would then fail a run that did recover, naming the
 * resume as missing: a false failure, never a false pass.
 */
function stallDrill({ toolCalled, kill, now = () => Date.now() }) {
  let killedAt = null
  let resumed = false
  return {
    async tick(obs, mark) {
      const s = obs.session
      if (!killedAt) {
        if ((obs.phases || []).length) return { expected: 'a tool call before phase 1 was committed', seen: describe(obs), why: 'the drill found no turn to break' }
        // The run must be on record first: the watchdog resumes only a run it
        // knows, and a real session calls tools before it records one.
        if (!obs.runActive || !s || s.state !== 'working' || !Number.isInteger(s.pid) || !(await toolCalled())) return null
        const k = kill(s)
        if (!k.ok) return { expected: 'the session ended by the drill', seen: k.why, why: 'the drill could not end it' }
        killedAt = new Date(now()).toISOString()
        mark('drill: session ended')
        return null
      }
      if (resumed || !s) return null
      if (s.stall && s.stall.resumed && String(s.stall.at || '') >= killedAt && !isDead(s)) {
        resumed = true
        mark('drill: stalled, resumed once')
        return null
      }
      if (isDead(s) || s.state === 'ended') return { expected: 'one automatic resume after the kill', seen: describe(obs), why: 'the run did not recover through the watchdog' }
      return null
    },
    finish(obs) {
      if (!killedAt) return { expected: 'the session ended by the drill', seen: describe(obs || {}), why: 'the run finished before the drill could break it' }
      if (!resumed) return { expected: 'one automatic resume after the kill', seen: describe(obs || {}), why: 'the run recovered another way' }
      return null
    },
  }
}

/**
 * `--drill host`: at the final wait, stop the host and start it again, expect
 * the wait restored, then let the press go ahead; the steps after it (the
 * verdict claimed, the spec complete) are the wake.
 *
 * `restart()` stops and starts the host and returns `{ ok, why }`;
 * `session()` reads the session from the (new) host.
 */
function hostDrill({ restart, session, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), pollMs = 500, restoreMs = RESTORE_MS }) {
  let restored = false
  return {
    async beforePress(mark) {
      const r = await restart()
      if (!r.ok) throw new DrillFailure({ expected: 'the host started again', seen: r.why, why: 'the drill could not restart it' })
      mark('drill: host restarted')
      const t0 = now()
      for (;;) {
        const s = await session()
        if (s && s.state === 'waiting') break
        const seen = s ? `session ${s.state}${s.wait ? ` on ${s.wait.kind}` : ''}` : 'no session'
        if (isDead(s) || (s && s.state === 'ended') || now() - t0 > restoreMs) throw new DrillFailure({ expected: 'the wait restored after the restart', seen, why: isDead(s) || (s && s.state === 'ended') ? 'the restarted host dropped it' : `not within ${Math.round(restoreMs / 1000)}s` })
        await sleep(pollMs)
      }
      restored = true
      mark('drill: wait restored')
    },
    async tick() {
      return null
    },
    finish(obs) {
      return restored ? null : { expected: 'the host restarted at the final wait', seen: describe(obs || {}), why: 'the run never reached the final wait' }
    },
  }
}

/** Whether the transcript shows the session's first tool call. */
function transcriptHasToolCall(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return false
  }
  for (const line of text.split('\n')) {
    if (!line.includes('tool_use')) continue
    try {
      const m = JSON.parse(line).message
      if (m && m.type === 'assistant' && Array.isArray(m.message && m.message.content) && m.message.content.some((c) => c && c.type === 'tool_use')) return true
    } catch {}
  }
  return false
}

/**
 * End a hosted session's process, only if the pid is still the one the host
 * recorded (a pid alone is reused by the OS).
 */
function killSession(s, { start = require('./env/sandbox.js').procStart, signal = (pid) => process.kill(pid, 'SIGTERM') } = {}) {
  const same = require('./env/sandbox.js').sameProcess({ pid: s.pid, start: s.pidStart }, Number.isInteger(s.pid) ? start(s.pid) : null)
  if (!same.ok) return { ok: false, why: same.reason }
  try {
    signal(s.pid)
    return { ok: true, why: null }
  } catch (e) {
    return { ok: false, why: String(e.message) }
  }
}

/* --------------------------------------------------------------------------
 * The scratch project
 * ------------------------------------------------------------------------ */

/** The environment every process the canary starts runs in. Pure. */
function scratchEnv(base, scratch) {
  const bin = path.join(scratch.project, 'node_modules', '.bin')
  const sep = process.platform === 'win32' ? ';' : ':'
  const pathKey = Object.keys(base).find((k) => k.toUpperCase() === 'PATH') || 'PATH'
  return {
    ...base,
    SKITTERSPEC_HUB_DIR: scratch.hub,
    SKITTERSPEC_HOST_DIR: scratch.host,
    SKITTERSPEC_PROJECTS_FILE: path.join(scratch.root, 'projects.json'),
    SKITTERSPEC_BIN: scratch.engineShim,
    [pathKey]: `${bin}${sep}${base[pathKey] || ''}`,
  }
}

function exec(file, args, { cwd, env, input = null }) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('error', (e) => resolve({ code: null, stdout, stderr: String(e.message) }))
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    if (input !== null) child.stdin.end(input)
  })
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

/** The paths a scratch project lives at, under one fresh temp directory. */
function scratchPaths(tmpRoot) {
  const root = fs.mkdtempSync(path.join(tmpRoot, 'skitterspec-canary-'))
  const project = path.join(root, 'project')
  return {
    root,
    project,
    hub: path.join(root, 'hub'),
    host: path.join(root, 'host'),
    worktrees: path.join(root, 'project-wt'),
    engineShim: path.join(project, 'node_modules', '@skitterbyte', 'skitterspec', 'bin', 'skitterspec.js'),
  }
}

/**
 * Install `engine` into the scratch project as a local package would be: the
 * JS entry the hooks look for on Windows, and a `.bin` shim on PATH for the
 * skills' bare `skitterspec`. Each only forwards to `engine`.
 */
function installEngine(scratch, engine) {
  fs.mkdirSync(path.dirname(scratch.engineShim), { recursive: true })
  fs.writeFileSync(scratch.engineShim, `#!/usr/bin/env node\n'use strict'\n// The canary's install: forwards to the engine that ran it.\nrequire(${JSON.stringify(engine)})\n`, { mode: 0o755 })
  const bin = path.join(scratch.project, 'node_modules', '.bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'skitterspec'), `#!/bin/sh\nexec "${process.execPath}" "${scratch.engineShim}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'skitterspec.cmd'), `@"${process.execPath}" "${scratch.engineShim}" %*\r\n`)
}

// What an auto build of the toy spec needs, and nothing wider. The host sends
// every permission prompt to the page as a question, and nobody answers one
// in a canary run, so a tool this list lacks stops the run (openQuestion).
const ALLOW = Object.freeze([
  'Read', 'Glob', 'Grep', 'Edit', 'Write',
  'Bash(skitterspec:*)', 'Bash(git:*)', 'Bash(node:*)', 'Bash(npm:*)', 'Bash(pnpm:*)',
  'Bash(cd:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(mkdir:*)', 'Bash(pwd)',
])

/**
 * Give the scratch project's sessions the allow list a real project keeps in
 * its own `.claude/settings.json`, and the worktree folder, which sits
 * outside the project the session starts in. Merged into what init wrote.
 */
function allowBuild(scratch) {
  const file = path.join(scratch.project, '.claude', 'settings.json')
  const cfg = readJson(file) || {}
  fs.mkdirSync(scratch.worktrees, { recursive: true })
  const perms = cfg.permissions || {}
  cfg.permissions = {
    ...perms,
    allow: [...new Set([...(perms.allow || []), ...ALLOW])],
    additionalDirectories: [...new Set([...(perms.additionalDirectories || []), fs.realpathSync(scratch.worktrees)])],
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n')
}

/**
 * The first question the session posted that nobody answered, or null. A
 * canary run answers none, so one is a stop: a permission the allow list
 * lacks, or a decision the toy spec left open.
 * WHAT WOULD FOOL THIS: a questions file the engine moved or renamed. Then
 * nothing is found and the run fails at the step's limit instead: slower,
 * never a wrong pass.
 */
function openQuestion(project) {
  const q = readJson(path.join(project, '.spec-env', 'reviews', `${TOY}.questions.json`))
  return ((q && q.questions) || []).find((x) => x && !x.answer) || null
}

/**
 * Build the scratch project (decision 1). Resolves `{ ok, why? }`; a failed
 * step names itself and the output that says why.
 */
async function buildScratch(scratch, { engine, claude, env, reviewPort, git = 'git' }) {
  const p = scratch.project
  fs.mkdirSync(p, { recursive: true })
  const step = async (what, file, args, opts = {}) => {
    const r = await exec(file, args, { cwd: p, env, ...opts })
    if (r.code !== 0) throw new Error(`${what} failed: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' / ')}`)
    return r
  }
  try {
    await step('git init', git, ['init', '-q', '-b', 'main'])
    await step('git config', git, ['config', 'user.name', 'skitterspec canary'])
    await step('git config', git, ['config', 'user.email', 'canary@localhost.invalid'])
    await step('git config', git, ['config', 'commit.gpgsign', 'false'])
    installEngine(scratch, engine)
    await step('skitterspec init', process.execPath, [scratch.engineShim, 'init', '--isolation', '--yes'], { input: '' })
    allowBuild(scratch)
    fs.copyFileSync(path.join(ASSET, 'project', 'package.json'), path.join(p, 'package.json'))
    fs.mkdirSync(path.join(p, '.claude', 'rules'), { recursive: true })
    fs.copyFileSync(path.join(ASSET, 'project', 'conventions.md'), path.join(p, '.claude', 'rules', 'project-conventions.md'))
    fs.cpSync(path.join(ASSET, 'spec', TOY), path.join(p, 'specs', 'backlog', TOY), { recursive: true })
    const cfgFile = path.join(p, 'specs', '.core', 'env.config.json')
    const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'))
    cfg.setup = []
    cfg.review = { ...(cfg.review || {}), servePort: reviewPort, allowNetwork: false }
    cfg.update = { ...(cfg.update || {}), detect: false }
    cfg.host = { ...(cfg.host || {}), maxSessions: 1, ...(claude ? { claude } : {}) }
    fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + '\n')
    fs.appendFileSync(path.join(p, '.gitignore'), '\nnode_modules/\n.spec-env/\n')
    await step('git add', git, ['add', '-A'])
    await step('git commit', git, ['commit', '-q', '-m', 'chore: canary scratch project'])
    return { ok: true }
  } catch (e) {
    return { ok: false, why: e.message }
  }
}

/* --------------------------------------------------------------------------
 * Talking to the scratch project's host and review server
 * ------------------------------------------------------------------------ */

function request({ port, method, route, headers = {}, body = null }) {
  return new Promise((resolve) => {
    const data = body === null ? '' : JSON.stringify(body)
    const req = http.request({ host: '127.0.0.1', port, method, path: route, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => {
        let json = null
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, json, text })
      })
    })
    req.setTimeout(10_000, () => req.destroy(new Error('no answer')))
    req.on('error', (e) => resolve({ status: null, json: null, text: e.message }))
    req.end(data)
  })
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** The bucket the toy spec's folder is in, in the primary checkout. */
function bucketOf(project) {
  for (const b of ['complete', 'in-progress', 'backlog', 'cancelled']) {
    if (fs.existsSync(path.join(project, 'specs', b, TOY))) return b
  }
  return null
}

/* --------------------------------------------------------------------------
 * Results
 * ------------------------------------------------------------------------ */

function resultsDir(hubDir) {
  return path.join(hubDir, 'canary')
}

/** Every kept result, oldest first, by file name (a timestamp). */
function listResults(hubDir) {
  try {
    return fs
      .readdirSync(resultsDir(hubDir))
      .filter((f) => /^\d{8}T\d{6}Z(-\d+)?\.json$/.test(f))
      .sort()
  } catch {
    return []
  }
}

/** Write one result and keep the last `keep` (decision 8). Returns its path. */
function writeResult(hubDir, result, { keep = KEEP_RESULTS, transcript = null } = {}) {
  const dir = resultsDir(hubDir)
  fs.mkdirSync(dir, { recursive: true })
  const stamp = String(result.startedAt).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  let name = `${stamp}.json`
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${stamp}-${n}.json`
  const file = path.join(dir, name)
  if (transcript) {
    const kept = file.replace(/\.json$/, '.transcript.jsonl')
    try {
      fs.copyFileSync(transcript, kept)
      result = { ...result, failure: { ...result.failure, transcript: kept } }
    } catch {
      result = { ...result, failure: { ...result.failure, transcript: null } }
    }
  }
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n')
  const all = listResults(hubDir)
  for (const old of all.slice(0, Math.max(0, all.length - keep))) {
    fs.rmSync(path.join(dir, old), { force: true })
    fs.rmSync(path.join(dir, old.replace(/\.json$/, '.transcript.jsonl')), { force: true })
  }
  return { file, result }
}

/** The newest result, or null. */
function lastResult(hubDir) {
  const all = listResults(hubDir)
  if (!all.length) return null
  const file = path.join(resultsDir(hubDir), all[all.length - 1])
  const result = readJson(file)
  return result ? { file, result } : null
}

const secs = (ms) => `${(ms / 1000).toFixed(1)}s`

/** The report, as lines. Pure. */
function reportLines(result) {
  const out = [`skitterspec canary: ${result.ok ? 'passed' : 'FAILED'}${result.drill ? ` the ${result.drill} drill` : ''} on ${result.engineVersion || 'an unknown version'} in ${secs(result.durationMs || 0)}`]
  for (const s of result.states || []) out.push(`  ${s.id.padEnd(28)} ${secs(s.ms).padStart(8)}`)
  if (result.failure) {
    out.push(`  expected: ${result.failure.expected} (${result.failure.why})`)
    out.push(`  seen:     ${result.failure.seen}`)
    if (result.failure.transcript) out.push(`  transcript: ${result.failure.transcript}`)
  }
  if (result.kept) out.push(`  kept: ${result.kept}`)
  return out
}

/* --------------------------------------------------------------------------
 * The run
 * ------------------------------------------------------------------------ */

/**
 * One canary run. Resolves the result (also written under `canary/`).
 * `engine` is the CLI entry to install into the scratch project; `hubDir`
 * is where the result is kept. `limits` and `pollMs` are for tests.
 */
async function runCanary({ engine, hubDir, claude = null, drill = null, scheduled = false, keep = false, env = process.env, tmpRoot = os.tmpdir(), version = null, limits = {}, pollMs = 500, now = () => Date.now(), onState = () => {} }) {
  const startedAt = new Date(now()).toISOString()
  const t0 = now()
  const scratch = scratchPaths(tmpRoot)
  // The drill is named to the session too: a stand-in paces itself by it, so
  // the stall drill has a turn to break. A real claude ignores it.
  const childEnv = drill ? { ...scratchEnv(env, scratch), CANARY_DRILL: drill } : scratchEnv(env, scratch)
  const engineRun = (args) => exec(process.execPath, [scratch.engineShim, ...args], { cwd: scratch.project, env: childEnv })
  const transcript = path.join(scratch.project, '.spec-env', 'host', `${TOY}.jsonl`)
  let outcome
  let started = { host: false, review: false }
  try {
    const reviewPort = await freePort()
    const built = await buildScratch(scratch, { engine, claude: claude ? path.resolve(claude) : null, env: childEnv, reviewPort })
    if (!built.ok) {
      outcome = { ok: false, states: [], failure: { expected: 'a scratch project', seen: built.why, why: 'the build failed' } }
    } else {
      const review = await engineRun(['spec-env', 'review', 'serve', '--port', String(reviewPort)])
      started.review = review.code === 0
      const host = await engineRun(['host', 'start'])
      started.host = host.code === 0
      let hostCfg = readJson(path.join(scratch.host, 'host.json'))
      const token = (() => {
        try {
          return fs.readFileSync(path.join(scratch.project, '.spec-env', 'review-token'), 'utf8').trim()
        } catch {
          return null
        }
      })()
      if (!started.host || !hostCfg) {
        outcome = { ok: false, states: [], failure: { expected: 'the host', seen: (host.stdout + host.stderr).trim(), why: 'it did not start' } }
      } else if (!started.review || !token) {
        outcome = { ok: false, states: [], failure: { expected: 'the review server', seen: (review.stdout + review.stderr).trim(), why: 'it did not start' } }
      } else {
        let auth = { 'x-skitterspec-host': hostCfg.control }
        const posted = await request({ port: hostCfg.port, method: 'POST', route: '/run', headers: auth, body: { target: TOY, verb: 'start', auto: true, then: 'pause' } })
        if (posted.status !== 202) {
          outcome = { ok: false, states: [], failure: { expected: 'queued', seen: (posted.json && posted.json.error) || posted.text, why: `the host refused the start (${posted.status})` } }
        } else {
          let code = null
          const readSession = async () => {
            const r = await request({ port: hostCfg.port, method: 'GET', route: '/sessions', headers: auth })
            return ((r.json && r.json.sessions) || []).find((s) => s.target === TOY) || null
          }
          const observe = async () => {
            const session = await readSession()
            const run = readJson(path.join(scratch.project, '.spec-env', 'runs', `${TOY}.json`))
            const phases = ((run && run.phases) || []).filter((x) => x && x.commit).map((x) => x.n)
            let passState = null
            if (code) {
              const s = await request({ port: reviewPort, method: 'GET', route: `/${token}/${TOY}?pass=${code}` })
              passState = (s.json && s.json.state) || null
            }
            return { session, phases, pressed: Boolean(code), passState, bucket: bucketOf(scratch.project), question: openQuestion(scratch.project), runActive: Boolean(run && run.active === true) }
          }
          // Decision 2: the press goes through the page's own route, as a
          // person's would. Never the stores directly.
          const drilling =
            drill === 'stall'
              ? stallDrill({ toolCalled: async () => transcriptHasToolCall(transcript), kill: (s) => killSession(s), now })
              : drill === 'host'
                ? hostDrill({
                    restart: async () => {
                      const down = await engineRun(['host', 'stop'])
                      if (down.code !== 0) return { ok: false, why: `host stop: ${(down.stdout + down.stderr).trim()}` }
                      const up = await engineRun(['host', 'start'])
                      const cfg = readJson(path.join(scratch.host, 'host.json'))
                      if (up.code !== 0 || !cfg) {
                        started.host = false
                        return { ok: false, why: `host start: ${(up.stdout + up.stderr).trim()}` }
                      }
                      hostCfg = cfg
                      auth = { 'x-skitterspec-host': cfg.control }
                      return { ok: true, why: null }
                    },
                    session: readSession,
                    now,
                    pollMs,
                  })
                : null
          const onReach = async (step, _obs, mark) => {
            if (step.id !== 'waiting on the final review') return
            if (drilling && drilling.beforePress) await drilling.beforePress(mark)
            const blob = { version: 1, spec: TOY, verdict: 'complete', generatedAt: `canary-${startedAt}`, passId: crypto.randomBytes(8).toString('hex') }
            const r = await request({ port: reviewPort, method: 'POST', route: `/${token}/${TOY}`, body: blob })
            if (r.status === 200 && r.json && r.json.code) code = r.json.code
            else throw new Error(`the review page refused the verdict (${r.status}): ${String(r.text).trim()}`)
          }
          outcome = await follow({ observe, onReach, onState, drill: drilling, limits, pollMs, now })
        }
      }
    }
  } finally {
    if (started.host) await engineRun(['host', 'stop'])
    if (started.review) await engineRun(['spec-env', 'review', 'serve', '--stop'])
  }
  const result = {
    version: 1,
    ok: Boolean(outcome && outcome.ok),
    engineVersion: version,
    stub: Boolean(claude),
    drill: drill || null,
    // Started by the hub on `hub.canary.every`, not by a person (phase 3): a
    // failure of one is a need on the hub.
    scheduled: Boolean(scheduled),
    startedAt,
    endedAt: new Date(now()).toISOString(),
    durationMs: now() - t0,
    states: (outcome && outcome.states) || [],
    failure: (outcome && outcome.failure) || null,
    kept: keep ? scratch.root : null,
  }
  const written = writeResult(hubDir, result, { transcript: result.ok || !fs.existsSync(transcript) ? null : transcript })
  if (!keep) fs.rmSync(scratch.root, { recursive: true, force: true, maxRetries: 3 })
  return { ...written.result, file: written.file }
}

/* --------------------------------------------------------------------------
 * The command
 * ------------------------------------------------------------------------ */

/**
 * Why a drill cannot run on this platform, or null when it can.
 *
 * The stall drill ends the session's process, and `killSession` signals a pid
 * only while its start time still matches the one the host recorded.
 * `procStart` reads that from `ps`, which Windows does not have, so there the
 * check is cannot-tell and nothing is ever signalled. The drill is refused up
 * front rather than failing at the kill after a project was built.
 *
 * WHAT WOULD FOOL THIS: it trusts the platform name, not a probe. A Windows
 * that gains a start-time reader in `procStart` is still refused here until
 * this is changed with it.
 */
function drillRefusal(drill, platform = process.platform) {
  if (drill === 'stall' && platform === 'win32') {
    return 'the stall drill cannot run on Windows: it ends a session only when the pid still has its recorded start time, and Windows has none to read. Run it on macOS or Linux, or use --drill host'
  }
  return null
}

async function canaryCommand(args, { out = process.stdout, engine, hubDir, env = process.env, version = null, tmpRoot = os.tmpdir(), limits = {}, pollMs = 500, platform = process.platform } = {}) {
  const say = (s) => out.write(s)
  const [sub, ...rest] = args
  const flags = { json: false, keep: false, claude: null, drill: null, scheduled: false }
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--json') flags.json = true
    else if (rest[i] === '--keep') flags.keep = true
    else if (rest[i] === '--scheduled' && sub === 'run') flags.scheduled = true
    else if (rest[i] === '--claude' && sub === 'run') flags.claude = rest[(i += 1)] || null
    else if (rest[i] === '--drill' && sub === 'run') {
      flags.drill = rest[(i += 1)] || null
      if (!DRILLS.includes(flags.drill)) {
        say(`skitterspec canary: --drill takes ${DRILLS.join(' or ')}\n${USAGE}`)
        return 1
      }
    }
    else {
      say(`skitterspec canary: unknown argument ${rest[i]}\n${USAGE}`)
      return 1
    }
  }
  if (sub === 'status') {
    const last = lastResult(hubDir)
    if (flags.json) {
      say(JSON.stringify(last ? { ...last.result, file: last.file } : { ok: null, why: 'no canary has run on this machine' }, null, 2) + '\n')
      return 0
    }
    if (!last) {
      say('skitterspec canary: no canary has run on this machine — skitterspec canary run\n')
      return 0
    }
    for (const l of reportLines(last.result)) say(l + '\n')
    say(`  ran: ${last.result.startedAt}\n`)
    return 0
  }
  if (sub !== 'run') {
    say(USAGE)
    return sub ? 1 : 0
  }
  if (flags.claude === null && rest.includes('--claude')) {
    say('skitterspec canary: --claude takes a path\n')
    return 1
  }
  const refused = drillRefusal(flags.drill, platform)
  if (refused) {
    say(flags.json ? JSON.stringify({ ok: false, refused: true, drill: flags.drill, why: refused }, null, 2) + '\n' : `skitterspec canary: ${refused}\n`)
    return 1
  }
  if (!flags.json) say(`skitterspec canary: building a scratch project and running ${TOY} on auto${flags.claude ? ` with ${flags.claude}` : ' with a real claude session'}${flags.drill ? `, with the ${flags.drill} drill` : ''}\n`)
  // A real run takes minutes, so say each state as it comes: silence reads
  // as a hang. The report below still lists them all with their times.
  const onState = flags.json ? () => {} : (st) => say(`  … ${st.id}\n`)
  const result = await runCanary({ engine, hubDir, claude: flags.claude, drill: flags.drill, scheduled: flags.scheduled, keep: flags.keep, env, tmpRoot, version, limits, pollMs, onState })
  if (flags.json) say(JSON.stringify(result, null, 2) + '\n')
  else for (const l of reportLines(result)) say(l + '\n')
  return result.ok ? 0 : 1
}

module.exports = { drillRefusal, canaryCommand, runCanary, follow, allowBuild, openQuestion, ALLOW, reachedBy, isDead, stallDrill, hostDrill, DrillFailure, transcriptHasToolCall, killSession, DRILLS, describe, reportLines, writeResult, lastResult, listResults, scratchEnv, buildScratch, scratchPaths, STEPS, TOY, USAGE }
