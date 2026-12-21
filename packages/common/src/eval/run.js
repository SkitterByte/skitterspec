'use strict'

/**
 * `skitterspec eval run <scenario>` (feat-run-evals, phase 3): build a fixture
 * spec end to end and score the session it leaves, exactly as
 * `eval sessions` scores a real one.
 *
 * Each run gets a throwaway git repo in the system temp folder holding the
 * scenario's spec, so nothing it does can reach a real checkout. With
 * `--claude <path>` (the stub, in tests) the CLI is told where to write its
 * transcript; without it the real `claude` runs headless and writes where it
 * always does, and the fixture's own folder there is the one scored.
 *
 * A REAL RUN SPENDS TOKENS. It never runs in `pnpm test` (decision 7): the
 * suite drives it on `scripts/stub-claude.cjs`.
 *
 * WHAT WOULD FOOL THIS: a scenario scores what its session's transcript
 * shows. A run that died before writing one has no stops, and no stops reads
 * as perfect. So a run that left no readable session is a FAIL with that
 * reason, never a pass.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { defaultRoot } = require('../tada/transcripts.js')
const { sessionsFor } = require('./transcript.js')
const { scoreStops } = require('./command.js')
const { surfaces } = require('./surfaces.js')

const SCENARIOS = path.join(__dirname, 'scenarios')

function scenarioNames() {
  try {
    return fs
      .readdirSync(SCENARIOS)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort()
  } catch {
    return []
  }
}

function loadScenario(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(name || ''))) return null
  try {
    return JSON.parse(fs.readFileSync(path.join(SCENARIOS, `${name}.json`), 'utf8'))
  } catch {
    return null
  }
}

function git(cwd, args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' })
}

/** A fresh repo holding the scenario's spec in `backlog/`, committed. */
function fixtureRepo(scenario, tmp = os.tmpdir()) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(tmp, `skitterspec-eval-${scenario.name}-`)))
  const specDir = path.join(repo, 'specs', 'backlog', scenario.spec.name)
  fs.mkdirSync(specDir, { recursive: true })
  for (const b of ['in-progress', 'complete', 'cancelled']) fs.mkdirSync(path.join(repo, 'specs', b), { recursive: true })
  for (const [f, body] of Object.entries(scenario.spec.files)) fs.writeFileSync(path.join(specDir, f), body)
  // Isolation on, in checkout mode: one spec at a time, built on its own
  // branch right here, so the run neither refuses for want of a worktree nor
  // leaves one outside the temp folder. Review pages stay on loopback.
  fs.mkdirSync(path.join(repo, 'specs', '.core'), { recursive: true })
  // A scenario may add keys of its own (`config`), so a run can be scored
  // under a project default, such as `auto.default`, rather than a flag.
  const config = { ...(scenario.config || {}), mode: 'checkout', review: { ...((scenario.config || {}).review || {}), allowNetwork: false } }
  fs.writeFileSync(path.join(repo, 'specs', '.core', 'env.config.json'), JSON.stringify(config, null, 2) + '\n')
  // What `/spec-init` wires for a team install: the engine's runtime folder is
  // ignored. Without it the review server's own files dirty the tree, and
  // checkout mode refuses to switch over them (the 2026-12-15 second run).
  fs.writeFileSync(path.join(repo, '.gitignore'), '.spec-env/\n')
  git(repo, ['init', '-q', '-b', 'main'])
  git(repo, ['add', '-A'])
  git(repo, ['-c', 'user.name=eval', '-c', 'user.email=eval@invalid', 'commit', '-q', '-m', 'fixture'])
  return repo
}

/**
 * How many of the spec's phases are done, wherever the run left its folder.
 * A spec folder that cannot be found is null, and null never meets an
 * expectation: a refused run must not pass for having built nothing.
 */
function phasesDone(repo, spec) {
  const { phaseIsDone } = require('../env/resolve.js')
  for (const b of ['complete', 'in-progress', 'backlog']) {
    const dir = path.join(repo, 'specs', b, spec)
    let names
    try {
      names = fs.readdirSync(dir).filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
    } catch {
      continue
    }
    return names.filter((n) => phaseIsDone(fs.readFileSync(path.join(dir, n), 'utf8'))).length
  }
  return null
}

// A HEADLESS RUN CAN WAIT FOR EVER. A run that ends on a stop (a review, a
// question) starts the engine's wait for an answer nobody can send, and
// `claude -p` sits in it (the third real run, 2026-12-15: both phases built
// by 16:03, then "Still waiting for the verdict" every five minutes). So the
// session is ended once its transcript has not grown for IDLE_MS, and in any
// case after MAX_MS. Ending it there loses nothing: the stop is already in
// the transcript, and that is what is scored.
const IDLE_MS = 3 * 60 * 1000
const MAX_MS = 30 * 60 * 1000

/** Newest mtime of any transcript in the fixture's folder, or 0. */
function lastWrite(dir) {
  let newest = 0
  try {
    for (const f of fs.readdirSync(dir)) newest = Math.max(newest, fs.statSync(path.join(dir, f)).mtimeMs)
  } catch {
    // not written yet
  }
  return newest
}

/**
 * Run one headless session, ending it (and everything it started) once its
 * transcript goes quiet or the time runs out.
 * @returns {Promise<{ status: number|null, ended: null|'idle'|'timeout', error?: Error }>}
 */
/**
 * `dir` as the shell that sources `CLAUDE_ENV_FILE` reads it. On Windows that
 * shell is Git Bash, whose PATH is colon-separated, so `C:\dir` would split
 * at its drive colon and name nothing: it is written `/c/dir`. A path with
 * no drive letter (a UNC share) is left as it is.
 */
function shPath(dir, platform = process.platform) {
  if (platform !== 'win32') return dir
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(String(dir))
  return m ? `/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}` : dir
}

/** Adds a SessionStart hook that puts `dir` first on every Bash command's PATH. */
function pathHook(repo, dir) {
  const file = path.join(repo, '.claude', 'settings.json')
  let cfg = {}
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {}
  cfg.hooks = cfg.hooks || {}
  const line = `export PATH=${JSON.stringify(shPath(dir))}:"$PATH"`
  const command = `[ -n "$CLAUDE_ENV_FILE" ] && echo ${shq(line)} >> "$CLAUDE_ENV_FILE"; exit 0`
  cfg.hooks.SessionStart = [...(cfg.hooks.SessionStart || []), { hooks: [{ type: 'command', command }] }]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n')
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

function runSession(cmd, args, opts, { watchDir, idleMs = IDLE_MS, maxMs = MAX_MS, every = 5000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    let ended = null
    let child
    try {
      // Its own process group, so the waits it started go with it.
      child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env, stdio: ['ignore', 'ignore', 'ignore'], detached: true })
    } catch (error) {
      resolve({ status: null, ended: null, error })
      return
    }
    const stop = (why) => {
      ended = why
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch {
        child.kill('SIGTERM')
      }
    }
    const timer = setInterval(() => {
      const now = Date.now()
      if (now - started > maxMs) return stop('timeout')
      const last = lastWrite(watchDir)
      if (last && now - last > idleMs) stop('idle')
    }, every)
    child.on('error', (error) => {
      clearInterval(timer)
      resolve({ status: null, ended, error })
    })
    child.on('exit', (status) => {
      clearInterval(timer)
      resolve({ status, ended })
    })
  })
}

/** Whether a score meets what the scenario expects. Pure. */
function judge(score, expect = {}) {
  const misses = []
  for (const k of ['avoidable', 'needed', 'unclassed', 'stops', 'phasesDone']) {
    if (typeof expect[k] !== 'number') continue
    const got = k === 'phasesDone' ? score.phasesDone : k === 'stops' ? score.totals.stops : score.totals[k]
    if (got !== expect[k]) misses.push(`${k}: expected ${expect[k]}, got ${got}`)
  }
  return misses
}

/**
 * @returns {Promise<object>} `{ scenario, ok, why, stops, byRule, surfaces, repo }`
 */
async function runScenario(name, { claude = null, root = null, keep = false, run = spawnSync, idleMs = IDLE_MS, maxMs = MAX_MS } = {}) {
  const scenario = loadScenario(name)
  if (!scenario) return { scenario: name, ok: false, why: `no scenario named ${name} (have: ${scenarioNames().join(', ')})` }
  const repo = fixtureRepo(scenario)
  const stub = Boolean(claude)
  const transcripts = root || (stub ? fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-eval-transcripts-')) : defaultRoot())
  const env = { ...process.env }
  let shimDir = null
  let shimLog = null
  let cmd = 'claude'
  let args = ['-p', scenario.prompt, '--output-format', 'stream-json', '--verbose']
  if (stub) {
    const script = path.join(transcripts, `${scenario.name}.script.json`)
    fs.writeFileSync(script, JSON.stringify(scenario.stub || []))
    env.SKITTERSPEC_STUB_SCRIPT = script
    env.SKITTERSPEC_STUB_TRANSCRIPTS = transcripts
    cmd = process.execPath
    args = [path.resolve(claude), ...args]
  }
  if (!stub) {
    // A real session needs the skills to run `/spec-start` at all. Install the
    // distribution that is running this command; the workspace source package
    // refuses to install (its assets are uncomposed), and says so.
    const bin = path.join(__dirname, '..', '..', 'bin', 'skitterspec.js')
    const init = run(process.execPath, [bin, 'init', '--yes'], { cwd: repo, encoding: 'utf8' })
    if (init.status !== 0) {
      if (!keep) fs.rmSync(repo, { recursive: true, force: true })
      return { scenario: name, ok: false, why: `could not install skitterspec into the fixture: ${String(init.stderr || init.stdout || '').trim().split('\n')[0]}` }
    }
    // The skills call a bare `skitterspec`, and on a machine with it installed
    // that is the RELEASED engine: a run scored the old links and called it
    // this branch (feat-hub-is-the-door, 2026-12-17). The engine under test
    // goes first on the session's PATH, through a shim outside the repo.
    // PATH ALONE IS NOT ENOUGH: Claude Code starts its shell from the user's
    // profile, which can put its own bin directories back in front. A
    // SessionStart hook appends the export to `$CLAUDE_ENV_FILE`, which
    // Claude Code runs before every Bash command, after the profile.
    shimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-eval-bin-'))
    shimLog = path.join(shimDir, 'calls.log')
    fs.writeFileSync(path.join(shimDir, 'skitterspec'), `#!/bin/sh\necho x >> ${JSON.stringify(shimLog)}\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(bin)} "$@"\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(shimDir, 'skitterspec.cmd'), `@echo x>> "${shimLog}"\r\n@"${process.execPath}" "${bin}" %*\r\n`)
    env.PATH = [shimDir, env.PATH].filter(Boolean).join(path.delimiter)
    pathHook(repo, shimDir)
    git(repo, ['add', '-A'])
    git(repo, ['-c', 'user.name=eval', '-c', 'user.email=eval@invalid', 'commit', '-q', '-m', 'skitterspec init'])
  }
  const started = new Date(Date.now() - 1000)
  const { encodeDir } = require('./transcript.js')
  const opts = { cwd: repo, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  // An injected `run` (the tests) is used as given; the real one is watched.
  const r = run === spawnSync ? await runSession(cmd, args, opts, { watchDir: path.join(transcripts, encodeDir(repo)), idleMs, maxMs }) : await run(cmd, args, opts)
  const read = await sessionsFor({ root: transcripts, dirs: [repo], since: started, until: new Date(Date.now() + 60000) })
  const stepsFor = (spec) => {
    const { openSteps } = require('../env/manual.js')
    for (const b of ['in-progress', 'backlog', 'complete']) {
      const dir = path.join(repo, 'specs', b, spec)
      if (fs.existsSync(dir)) return openSteps(dir)
    }
    return null
  }
  const score = scoreStops(read.stops, { stepsFor })
  score.phasesDone = phasesDone(repo, scenario.spec.name)
  if (!stub) {
    // A review server the run started belongs to this fixture: stop it.
    run(process.execPath, [path.join(__dirname, '..', '..', 'bin', 'skitterspec.js'), 'spec-env', 'review', 'serve', '--stop'], { cwd: repo, encoding: 'utf8' })
  }
  // Which engine the run scored, from the shim's own log: a positive signal,
  // never inferred from the links (an old engine prints links too).
  const engineCalls = shimLog ? (fs.existsSync(shimLog) ? fs.readFileSync(shimLog, 'utf8').split('\n').filter(Boolean).length : 0) : null
  if (shimDir) fs.rmSync(shimDir, { recursive: true, force: true })
  const out = { scenario: name, repo: keep ? repo : null, exit: r.status, ended: r.ended || null, sessions: read.sessions, phasesDone: score.phasesDone, stops: score.totals, byRule: score.byRule, surfaces: surfaces(read.stops), engineCalls }
  if (!read.sessions) {
    out.ok = false
    out.why = `the run left no readable session (exit ${r.status}${r.error ? `, ${r.error.message}` : ''})`
  } else {
    const misses = judge(score, scenario.expect)
    out.ok = misses.length === 0
    out.why = misses.length ? misses.join('; ') : null
  }
  if (!keep) fs.rmSync(repo, { recursive: true, force: true })
  if (stub && !root) fs.rmSync(transcripts, { recursive: true, force: true })
  return out
}

function formatRun(r) {
  const lines = [`eval run: ${r.scenario} — ${r.ok ? 'PASS' : 'FAIL'}${r.why ? ` (${r.why})` : ''}`]
  if (r.stops) lines.push(`  stops: ${r.stops.stops} — ${r.stops.avoidable} avoidable · ${r.stops.needed} needed · ${r.stops.unclassed} unclassed · phases done: ${r.phasesDone === null ? 'cannot tell' : r.phasesDone}`)
  if (r.surfaces) lines.push(`  surfaces: ${r.surfaces.offHub} off-hub · ${r.surfaces.hubLinks} hub`)
  if (r.engineCalls === 0) lines.push('  engine: the session never ran this engine, so these counts are another engine\'s')
  else if (typeof r.engineCalls === 'number') lines.push(`  engine: this one, ${r.engineCalls} call${r.engineCalls === 1 ? '' : 's'}`)
  if (r.ended) lines.push(`  ended: the session was stopped (${r.ended === 'idle' ? 'its transcript went quiet, most likely waiting on a person' : 'out of time'})`)
  if (r.repo) lines.push(`  kept: ${r.repo}`)
  return lines.join('\n') + '\n'
}

module.exports = { shPath, runScenario, runSession, formatRun, judge, phasesDone, loadScenario, scenarioNames, fixtureRepo }
