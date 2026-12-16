#!/usr/bin/env node
'use strict'

/**
 * Agent heartbeat (feat-agent-names phase 2): each session leaves one small
 * file saying what it is doing, so the hub can show which tab is working and
 * which has stopped and wants the reader.
 *
 *   <hub state dir>/agents/<session id>.json
 *   { session, name, code, number, project, cwd, state, remote, machine, event, at }
 *
 * The states, by the event that fired:
 *
 *   SessionStart, UserPromptSubmit   working
 *   PreToolUse                       working, with the tool it is about to run
 *   Stop, Notification               waiting
 *   SessionEnd                       ended
 *
 * A HEARTBEAT IS A CLAIM WITH AN AGE, NEVER A FACT (decision 7). A session
 * that crashes writes no `ended`, so the hub reads `at` and never calls a day
 * old file working. The same day returns the session's number to the pool
 * (`env/agents.js`), as `ended` does at once.
 *
 * ONLY IN AGENT MODE. It is registered only where `session.title` is
 * `"agent"`, and it reads that again here, so a project that turns the mode
 * off afterwards writes nothing even with the hook still registered.
 *
 * FAST AND SILENT. No engine spawn: this runs on every prompt and every stop
 * of every session, so it reads two small files and writes one. Every failure
 * is swallowed and it always exits 0, printing nothing.
 *
 * WHICH MACHINE (feat-hub-relay-ready phase 1): every beat carries
 * `machine: { id, label }` from `<hub state dir>/machine.json`, minted on the
 * first beat. A hub on one machine draws nothing with it; it is there so a
 * relay can tell two machines' beats apart without changing this shape.
 *
 * WHICH PROCESS (feat-agent-liveness phase 1): every beat carries the pid of
 * the `claude` process that ran this hook, and that process's start time, so
 * the host can tell a live session from a closed tab instead of guessing from
 * the beat's age. Measured on macOS (2026-12-10): a command Claude Code runs
 * is a child of `claude`, directly or through one shell. So `claude` is the
 * first ancestor of this hook that is not a shell, which also holds where
 * Claude Code runs under `node`. One `ps` (or one PowerShell) call answers it,
 * and only when the last beat's pid is gone or missing: on SessionStart, and
 * after a `--resume` brings the session back in a new process. The start time
 * is what catches a pid the system has handed to another process.
 *
 * ON WINDOWS THE LOOKUP RUNS DETACHED. Measured in the Windows VM
 * (2026-12-10): one PowerShell walk took 4.5s, and a bare `Get-Process` 2s,
 * which would hold up every session start against a 5s hook timeout. So the
 * hook starts this same script as a detached `--proc` helper and writes its
 * beat without a pid; the helper writes `agents/<session>.proc.json`, and the
 * next beat picks it up. The first beat or two of a Windows session therefore
 * carry no pid, which the host reads as cannot-tell, never as gone.
 *
 * WHAT WOULD FOOL THIS: a wrapper process between Claude Code and the hook
 * that is not a shell (a terminal multiplexer's helper, say) is taken for
 * `claude`. Its pid lives exactly as long as the session in every case seen,
 * so the cost is a pid one step off, never a live session read as gone.
 * A lookup that fails gives no pid, which the host reads as cannot-tell.
 *
 * WHAT IT IS DOING: a PreToolUse beat names the tool and a short target
 * (`Edit hub/page.js`), at most one write a second, so the hub can show
 * activity. A Bash call shows its description, never its command line.
 *
 * NAMED AT START (feat-agent-names-at-start): on a SessionStart that opens or
 * resumes a session, the hook starts `skitterspec agent name` detached, which
 * hands out the session's name (`SKS 3`) by the title hook's own rule. The
 * beat written now has no name yet; the hub reads it from `agents.json`. The
 * tab title still arrives at the first prompt, the only event Claude Code
 * takes a title from. A start never waits on the engine.
 *
 * WHICH SPEC: `skitterspec agent bind` writes `<hub state dir>/bindings/
 * <session>.json`, and every beat carries its `spec`. A binding is the
 * session's word, not the folder it stands in.
 *
 * THIS FILE IS COPIED INTO THE PROJECT, so it can require nothing of the
 * engine's. The two things it shares with the engine are kept equal by tests:
 * the hub's state dir (`hubStateDir`, `hub/server.js`) and the Remote Control
 * signal (`BRIDGE_ENV`, `env/review.js`).
 */

const crypto = require('node:crypto')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// The variable `detectReader` reads to tell a bridged session. An
// undocumented harness internal: set means on, unset proves nothing.
const BRIDGE_ENV = 'CLAUDE_CODE_BRIDGE_SESSION_ID'
const CONFIG = path.join('specs', '.core', 'env.config.json')
const MACHINE_FILE = 'machine.json'
// A PreToolUse beat is skipped when the last beat was written less than this
// long ago: a burst of tool calls is one piece of activity, not twenty writes.
const TOOL_THROTTLE_MS = 1000
const TARGET_MAX = 80
// The process names that sit between Claude Code and a hook without being it.
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh', 'tcsh', 'csh', 'cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe'])

const STATES = {
  SessionStart: 'working',
  UserPromptSubmit: 'working',
  PreToolUse: 'working',
  Stop: 'waiting',
  Notification: 'waiting',
  SessionEnd: 'ended',
}

function done() {
  process.exit(0)
}

function readPayload() {
  try {
    const parsed = JSON.parse(fs.readFileSync(0, 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function readJson(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** Where the hub keeps its state, as `hubStateDir` answers it. Pure. */
function stateDirFor(env = process.env, home = os.homedir()) {
  if (env.SKITTERSPEC_HUB_DIR) return path.resolve(env.SKITTERSPEC_HUB_DIR)
  return path.join(home, '.skitterspec', 'hub')
}

/** The state an event means, or null for an event this does not beat on. Pure. */
function stateOf(event) {
  return Object.prototype.hasOwnProperty.call(STATES, event) ? STATES[event] : null
}

/**
 * `on` when the bridge variable is set, else `unknown` — never `off`
 * (decision 9): its absence is not evidence. Pure.
 */
function remoteOf(env = process.env) {
  return env[BRIDGE_ENV] ? 'on' : 'unknown'
}

/** Is agent mode on in this project's config? A config it cannot read is no. Pure but for the read. */
function agentMode(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  return Boolean(config && config.session && config.session.title === 'agent')
}

/** The project's name: `project.name`, else its folder. */
function projectNameOf(projectDir) {
  const config = readJson(path.join(projectDir, CONFIG))
  const name = config && config.project && typeof config.project.name === 'string' ? config.project.name.trim() : ''
  return name || path.basename(projectDir)
}

/** A machine record as read: `{ id, label }`, or null. Pure. */
function machineOf(record) {
  if (!record || typeof record.id !== 'string' || !record.id) return null
  const label = typeof record.label === 'string' && record.label.trim() ? record.label.trim() : null
  return { id: record.id, label }
}

/** The short host name, as the default label: `mbp` for `mbp.local`. Pure. */
function defaultLabel(hostname = os.hostname()) {
  const short = String(hostname || '').split('.')[0].trim()
  return short || null
}

/**
 * This machine's `{ id, label }`, minting it on first use; null when it
 * cannot be told.
 *
 * THE FIRST WRITER WINS. The first prompt runs two hooks side by side, so two
 * beats can mint at once. The record is written to a temp file and LINKED
 * into place, which fails when one is already there; the loser reads the
 * winner's record, so both beats carry one id.
 *
 * A FILE THAT IS THERE BUT UNREADABLE IS KEPT, never minted over: someone may
 * have edited its label by hand, and a new id would split one machine in two.
 * The beat then goes out with no machine, which the hub reads as before
 * (`.claude/rules/negative-checks.md` rule 4).
 */
function machineIdentity(stateDir, { fsImpl = fs, hostname = os.hostname(), mint = () => crypto.randomUUID() } = {}) {
  const file = path.join(stateDir, MACHINE_FILE)
  const read = () => {
    try {
      return { found: true, machine: machineOf(JSON.parse(fsImpl.readFileSync(file, 'utf8'))) }
    } catch (error) {
      return { found: !(error && error.code === 'ENOENT'), machine: null }
    }
  }
  const first = read()
  if (first.found) return first.machine
  const record = { id: mint(), label: defaultLabel(hostname) }
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    fsImpl.mkdirSync(stateDir, { recursive: true })
    fsImpl.writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n')
    fsImpl.linkSync(tmp, file)
    return machineOf(record)
  } catch {
    // Lost the race, or the dir cannot be written: whatever is there now.
    return read().machine
  } finally {
    try {
      fsImpl.unlinkSync(tmp)
    } catch {
      // never written
    }
  }
}

/** A process name as compared: its basename, lower-cased, `-zsh` as `zsh`. Pure. */
function procName(comm) {
  const base = String(comm || '').trim().split(/[\\/]/).pop().toLowerCase()
  return base.replace(/^-/, '')
}

/**
 * Parse `ps -A -o pid=,ppid=,lstart=,comm=` under LC_ALL=C into a map of
 * pid → { ppid, start, comm }. `lstart` is five fields (`Thu Dec 10
 * 15:11:01 2026`), kept as written: it is an identity, never a date. Pure.
 */
function parsePs(text) {
  const out = new Map()
  for (const line of String(text || '').split('\n')) {
    const f = line.trim().split(/\s+/)
    if (f.length < 8) continue
    const pid = Number(f[0])
    const ppid = Number(f[1])
    if (!Number.isInteger(pid) || !Number.isInteger(ppid)) continue
    out.set(pid, { ppid, start: f.slice(2, 7).join(' '), comm: f.slice(7).join(' ') })
  }
  return out
}

/**
 * Parse the PowerShell walk's lines, `pid|ppid|start|name`, into the same
 * map. Pure.
 */
function parseWin(text) {
  const out = new Map()
  for (const line of String(text || '').split(/\r?\n/)) {
    const f = line.trim().split('|')
    if (f.length < 4) continue
    const pid = Number(f[0])
    const ppid = Number(f[1])
    if (!Number.isInteger(pid) || !Number.isInteger(ppid) || !f[2]) continue
    out.set(pid, { ppid, start: f[2], comm: f.slice(3).join('|') })
  }
  return out
}

// One PowerShell call walks the chain itself: listing every process through
// CIM costs seconds on a busy machine, six lookups do not.
const WIN_WALK = (pid) =>
  `$p=${Number(pid)};for($i=0;$i -lt 8 -and $p -gt 0;$i++){$x=Get-CimInstance Win32_Process -Filter "ProcessId=$p";if(-not $x){break};"$($x.ProcessId)|$($x.ParentProcessId)|$($x.CreationDate.ToUniversalTime().ToString('o'))|$($x.Name)";$p=$x.ParentProcessId}`

/** The processes above `pid`, as a map; an empty map when they cannot be read. */
function readProcs(pid, { platform = process.platform, exec = execFileSync } = {}) {
  try {
    if (platform === 'win32') {
      const text = exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_WALK(pid)], { encoding: 'utf8', timeout: 3000, windowsHide: true })
      return parseWin(text)
    }
    const text = exec('ps', ['-A', '-o', 'pid=,ppid=,lstart=,comm='], { encoding: 'utf8', timeout: 1500, env: { ...process.env, LC_ALL: 'C' } })
    return parsePs(text)
  } catch {
    return new Map()
  }
}

/**
 * The `claude` process above this hook: `{ pid, start }`, or null when it
 * cannot be told. Walks up from `from` (this hook's parent), skipping shells,
 * and takes the first process that is not one. Pure over `procs`.
 */
function claudeOf(from, procs, { maxDepth = 8 } = {}) {
  let pid = from
  for (let i = 0; i < maxDepth && Number.isInteger(pid) && pid > 1; i++) {
    const p = procs.get(pid)
    if (!p) return null
    if (!SHELLS.has(procName(p.comm))) return { pid, start: p.start }
    pid = p.ppid
  }
  return null
}

/** Is a pid running? Signal 0 checks without sending; EPERM is alive. */
function pidAlive(pid, { kill = process.kill } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    kill(pid, 0)
    return true
  } catch (error) {
    return Boolean(error && error.code === 'EPERM')
  }
}

/** One line, at most `max` characters. Pure. */
function oneLine(text, max = TARGET_MAX) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

/**
 * What a PreToolUse payload is about to do, as `{ name, target }`, or null.
 * A Bash call shows its description, never the command: a command line can
 * carry a token, and the hub shows this on a phone. Pure.
 */
function activityOf(payload) {
  const name = typeof payload.tool_name === 'string' && payload.tool_name ? payload.tool_name : null
  if (!name) return null
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {}
  const cwd = typeof payload.cwd === 'string' ? payload.cwd : ''
  const file = input.file_path || input.notebook_path || input.path
  let target = ''
  if (name === 'Bash' || name === 'PowerShell') target = input.description || ''
  else if (typeof file === 'string' && file) {
    const rel = cwd && path.isAbsolute(file) ? path.relative(cwd, file) : file
    // The hub shows `/` on every OS: Windows' path.relative answers with `\\`.
    target = rel && !rel.startsWith('..') ? rel.split(path.sep).join('/') : path.basename(file)
  } else target = input.description || input.pattern || input.query || input.url || ''
  return { name, target: oneLine(target) || null }
}

/**
 * What a Notification is about: `permission` (a prompt waiting on the person),
 * `idle` (Claude Code's "waiting for your input" after a quiet minute), or
 * null for any other. Newer Claude Code sends `notification_type`; older ones
 * only the message, so the words are read when the type is absent. Measured
 * 2026-12-10: an idle tab sent a Notification a minute after its last
 * command, and was read as a permission prompt until this told them apart.
 * Pure.
 */
function noticeOf(payload) {
  if (!payload || payload.hook_event_name !== 'Notification') return null
  const type = typeof payload.notification_type === 'string' ? payload.notification_type : ''
  if (/permission/i.test(type)) return 'permission'
  if (/idle/i.test(type)) return 'idle'
  const msg = typeof payload.message === 'string' ? payload.message : ''
  if (/permission/i.test(msg)) return 'permission'
  if (/waiting for your input|idle/i.test(msg)) return 'idle'
  return null
}

/**
 * Should this event be written? A PreToolUse beat right after another beat is
 * not, so a burst of calls costs one write. Pure.
 */
function shouldWrite(event, prev, now = new Date(), throttleMs = TOOL_THROTTLE_MS) {
  if (event !== 'PreToolUse' || !prev || prev.state !== 'working') return true
  const at = Date.parse(prev.at)
  return !Number.isFinite(at) || now.getTime() - at >= throttleMs
}

/**
 * The process to record: the last beat's when it is still running and this
 * is not a new start, else a fresh lookup. `{ pid, start }` or null.
 */
function processFor(event, prev, { lookup, alive = pidAlive } = {}) {
  if (event !== 'SessionStart' && prev && Number.isInteger(prev.pid) && alive(prev.pid)) {
    return { pid: prev.pid, start: typeof prev.pidStart === 'string' ? prev.pidStart : null }
  }
  return lookup ? lookup() : null
}

const procFile = (stateDir, session) => path.join(stateDir, 'agents', `${session}.proc.json`)

/**
 * The lookup for this platform. Inline on macOS and Linux, where `ps` answers
 * in milliseconds. On Windows: what the detached helper last wrote, when that
 * process is still running, else start the helper and answer null for now.
 */
function lookupFor(stateDir, session, { platform = process.platform, from = process.ppid, alive = pidAlive, start = startHelper } = {}) {
  if (platform !== 'win32') return () => claudeOf(from, readProcs(from, { platform }))
  return () => {
    const found = readJson(procFile(stateDir, session))
    if (found && Number.isInteger(found.pid) && alive(found.pid)) return { pid: found.pid, start: typeof found.start === 'string' ? found.start : null }
    start(stateDir, session, from)
    return null
  }
}

/** Should this payload ask for the session's name? A start or a resume. Pure. */
function wantsName(payload) {
  if (!payload || payload.hook_event_name !== 'SessionStart') return false
  const src = payload.source
  return src === undefined || src === 'startup' || src === 'resume'
}

/**
 * Start `skitterspec agent name` for this session, detached, through the same
 * engine lookup the session-title hook uses. Never throws, never waits.
 */
function startNaming(payload, { spawnImpl = spawn, engineFor = null } = {}) {
  try {
    const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
    const lookup = engineFor || require(path.join(__dirname, 'session-title.cjs')).engineCommand
    const engine = lookup(cwd)
    // `--dir`: agent mode is read from the session's own tree, as the title
    // hook's `--dir` does. Measured 2026-12-10: without it a worktree with
    // agent mode on, in a project whose checkout has it off, named nobody.
    const child = spawnImpl(engine.file, [...engine.args, 'agent', 'name', '--session', payload.session_id, '--dir', cwd], { cwd, detached: true, stdio: 'ignore', windowsHide: true })
    if (child && typeof child.unref === 'function') child.unref()
    return true
  } catch {
    return false
  }
}

/** Start the detached Windows helper. Never throws, never waits. */
function startHelper(stateDir, session, from) {
  try {
    const child = spawn(process.execPath, [__filename, '--proc', stateDir, session, String(from)], { detached: true, stdio: 'ignore', windowsHide: true })
    child.unref()
  } catch {
    // no helper: the beat goes without a pid
  }
}

/** The helper: walk from `from`, write what it found. */
function procMain(stateDir, session, from) {
  if (!session || /[/\\]|^\.\.?$/.test(session)) return
  const found = claudeOf(Number(from), readProcs(Number(from)))
  if (!found) return
  const file = procFile(stateDir, session)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(found) + '\n')
  fs.renameSync(tmp, file)
}

/**
 * The primary checkout of the repo `dir` is in, or null: the directory whose
 * `.git` is a folder, or, from a worktree, the one its `.git` file points
 * back to. File reads only, no git. It is how the host tells its own agents
 * from another project's, whether a session started in the checkout or in a
 * spec's worktree.
 */
function repoOf(dir, { fsImpl = fs } = {}) {
  let d = path.resolve(dir)
  for (let i = 0; i < 64; i++) {
    const g = path.join(d, '.git')
    let st = null
    try {
      st = fsImpl.statSync(g)
    } catch {
      // not here
    }
    if (st && st.isDirectory()) return d
    if (st && st.isFile()) {
      let text = ''
      try {
        text = fsImpl.readFileSync(g, 'utf8')
      } catch {
        return d
      }
      const m = /^gitdir:\s*(.+)$/m.exec(text)
      if (!m) return d
      const gitdir = path.resolve(d, m[1].trim())
      const at = gitdir.lastIndexOf(`${path.sep}.git${path.sep}worktrees${path.sep}`)
      return at >= 0 ? gitdir.slice(0, at) : d
    }
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
  return null
}

/** The spec a session bound itself to, or null. */
function bindingOf(stateDir, session) {
  const b = readJson(path.join(stateDir, 'bindings', `${session}.json`))
  return b && typeof b.spec === 'string' && b.spec ? b.spec : null
}

/**
 * The beat for a payload, or null when there is nothing to write. Pure.
 *
 * `agents` is the name record (`agents.json`'s `sessions`), read but never
 * written here: the number is the title hook's to allocate. A session that
 * has none yet (the first prompt's two hooks run side by side) beats with a
 * null name, and the next beat carries it.
 */
function beatFor(payload, { project, repo = null, agents = null, machine = null, env = process.env, now = new Date(), proc = null, spec = null, prev = null } = {}) {
  const state = stateOf(payload.hook_event_name)
  if (!state) return null
  const session = payload.session_id
  if (typeof session !== 'string' || !session || /[/\\]|^\.\.?$/.test(session)) return null
  const entry = agents && agents[session]
  const known = entry && typeof entry.code === 'string' && Number.isInteger(entry.number)
  return {
    session,
    name: known ? `${entry.code} ${entry.number}` : null,
    code: known ? entry.code : null,
    number: known ? entry.number : null,
    project,
    cwd: typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : null,
    state,
    remote: remoteOf(env),
    machine: machine ? { id: machine.id, label: machine.label } : null,
    event: payload.hook_event_name,
    at: now.toISOString(),
    repo: typeof repo === 'string' && repo ? repo : null,
    pid: proc && Number.isInteger(proc.pid) ? proc.pid : null,
    pidStart: proc && typeof proc.start === 'string' ? proc.start : null,
    spec: typeof spec === 'string' && spec ? spec : null,
    notice: noticeOf(payload),
    // The last thing it did, carried until the next tool call replaces it.
    tool: payload.hook_event_name === 'PreToolUse' ? { ...activityOf(payload), at: now.toISOString() } : prev && prev.tool && typeof prev.tool === 'object' ? prev.tool : null,
  }
}

/** Write one beat, atomically. Throws on failure; the caller swallows. */
function writeBeat(stateDir, beat) {
  const dir = path.join(stateDir, 'agents')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${beat.session}.json`)
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(beat, null, 2) + '\n')
  fs.renameSync(tmp, file)
}

function main() {
  const payload = readPayload()
  if (!payload) done()
  const projectDir = process.env.CLAUDE_PROJECT_DIR || (typeof payload.cwd === 'string' && payload.cwd) || process.cwd()
  if (!agentMode(projectDir)) done()
  const stateDir = stateDirFor()
  const record = readJson(path.join(stateDir, 'agents.json'))
  const agents = record && record.sessions && typeof record.sessions === 'object' ? record.sessions : null
  let machine = null
  try {
    machine = machineIdentity(stateDir)
  } catch {
    // no machine: the beat goes out without one
  }
  const session = typeof payload.session_id === 'string' ? payload.session_id : ''
  const prev = session && !/[/\\]|^\.\.?$/.test(session) ? readJson(path.join(stateDir, 'agents', `${session}.json`)) : null
  const now = new Date()
  if (!shouldWrite(payload.hook_event_name, prev, now)) done()
  const proc = session ? processFor(payload.hook_event_name, prev, { lookup: lookupFor(stateDir, session) }) : null
  const spec = session ? bindingOf(stateDir, session) : null
  let repo = prev && typeof prev.repo === 'string' ? prev.repo : null
  if (!repo) {
    try {
      repo = repoOf(projectDir)
    } catch {
      // no repo: the host matches by binding alone
    }
  }
  const beat = beatFor(payload, { project: projectNameOf(projectDir), repo, agents, machine, now, proc, spec, prev })
  if (!beat) done()
  try {
    writeBeat(stateDir, beat)
  } catch {
    // A state dir that cannot be written is a hub with nothing to show.
  }
  if (wantsName(payload) && !beat.name) startNaming(payload)
  done()
}

if (require.main === module) {
  try {
    if (process.argv[2] === '--proc') procMain(process.argv[3], process.argv[4], process.argv[5])
    else main()
  } catch {
    // silent, as every path here is
  }
  done()
}

module.exports = {
  BRIDGE_ENV,
  STATES,
  MACHINE_FILE,
  TOOL_THROTTLE_MS,
  stateDirFor,
  stateOf,
  remoteOf,
  agentMode,
  projectNameOf,
  machineOf,
  defaultLabel,
  machineIdentity,
  procName,
  parsePs,
  parseWin,
  readProcs,
  claudeOf,
  pidAlive,
  activityOf,
  noticeOf,
  shouldWrite,
  processFor,
  lookupFor,
  procMain,
  repoOf,
  wantsName,
  startNaming,
  bindingOf,
  beatFor,
  writeBeat,
}
