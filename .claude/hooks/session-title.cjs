#!/usr/bin/env node
'use strict'

/**
 * Session title — names a Claude Code session after its project, spec and
 * phase (feat-session-titles).
 *
 * A session list is unreadable with several specs in flight: the generated
 * titles summarise a first prompt and carry neither the project nor the spec.
 * This `UserPromptSubmit` hook asks the engine what the session should be
 * called and, when the answer is a title, hands it to Claude Code as
 * `hookSpecificOutput.sessionTitle` — the same effect as `/rename`.
 *
 * ALSO ON A `/clear`, as `SessionStart` with matcher `clear`, where it only
 * tells the engine the session is a fresh conversation (feat-session-title-clear).
 *
 * ON EVERY PROMPT, NOT AT SESSION START. A session starts in the primary
 * checkout and reaches its spec's worktree later, and a spec's phase moves
 * while the session is open, so a title set once is set too early.
 *
 * AND NEVER MID-TURN (bug-title-stale-after-spec). Claude Code applies a
 * `sessionTitle` from this event only: measured, it ignores one from
 * `PostToolUse` and `Stop`, and a `terminalSequence` title from any event is
 * written over within the turn and never reaches the phone. So a session that
 * enters a spec part-way through a turn (`/spec`, `/spec-bug`) keeps its old
 * title until the next prompt. A background task finishing is one: its
 * notification arrives here as a prompt, which is why a verdict from a review
 * wait retitles the session with nobody typing.
 *
 * THIS SCRIPT DECIDES NOTHING, and it can never hold a prompt up. It hands
 * the session's directory, id and current title to `spec-env title`, which
 * answers `null` whenever the title is unchanged, was set by hand, or cannot
 * be told. No engine, an unreadable payload, an answer that is not JSON, a
 * crash of its own — every path exits 0 and prints nothing, because this runs
 * on every prompt of every session and most of them have nothing to change.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

// The engine reads git and a handful of spec files. Kept well inside the
// hook's own timeout, so a slow answer is dropped here and never surfaces as
// a hook failure.
const ENGINE_TIMEOUT_MS = 4000
// The prompt is only ever cut to a 40-character label; this keeps a pasted
// document off the command line.
const PROMPT_LENGTH = 200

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

/**
 * Where the engine is, in the order most likely to be right. Pure but for the
 * existence check.
 *
 * A hook process does not inherit a package manager's `node_modules/.bin` on
 * PATH, so the local install is looked for by path first — walking up from the
 * project, because a git worktree's checkout has its own `node_modules`. PATH
 * is the fallback for a global install, and `SKITTERSPEC_BIN` overrides
 * everything for anyone whose layout is neither.
 */
const ENGINES = ['skitterspec', 'skitterspec-linear', 'skitterspec-jira', 'skitterspec-github', 'skitterspec-azure-boards']

function findEngine(projectDir, platform = process.platform) {
  return locateEngine(projectDir, platform).engine
}

/**
 * `findEngine`, plus the directories it walked up from — which is what a hook
 * names when nothing answered.
 *
 * A GIT WORKTREE IS A SIBLING OF ITS PRIMARY CHECKOUT, not a child of it
 * (`worktree.root` is `../{repo}-wt`), so walking up from one never reaches the
 * primary's `node_modules`. A `--docs` worktree has none of its own, so the
 * primary checkout is asked for second — found through git, never guessed from
 * the folder layout.
 */
function locateEngine(projectDir, platform = process.platform) {
  if (process.env.SKITTERSPEC_BIN) return { engine: process.env.SKITTERSPEC_BIN, tried: [] }
  const tried = [projectDir]
  const local = walkUp(projectDir, platform)
  if (local) return { engine: local, tried }
  const primary = primaryCheckoutDir(projectDir)
  if (primary) {
    tried.push(primary)
    const found = walkUp(primary, platform)
    if (found) return { engine: found, tried }
  }
  return { engine: 'skitterspec', tried }
}

/**
 * Where `projectDir` sits in the checkout its worktree was added from, or null
 * when it is not in a linked worktree.
 *
 * WHAT WOULD FOOL THIS: a git directory kept somewhere else
 * (`--separate-git-dir`, a submodule's `.git/modules/<name>`). Its parent then
 * holds no `node_modules`, so the lookup finds nothing and falls through to
 * PATH exactly as it did before — a wasted look, never a wrong engine.
 */
function primaryCheckoutDir(projectDir) {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel', '--git-common-dir'], {
    cwd: projectDir,
    encoding: 'utf8',
    timeout: 2000,
  })
  if (r.error || r.status !== 0) return null
  const [top, common] = (r.stdout || '').split(/\r?\n/)
  if (!top || !common) return null
  const primary = path.dirname(path.resolve(projectDir, common))
  if (path.resolve(primary) === path.resolve(top)) return null
  // A project in a subfolder of its repo has the same subfolder in the primary.
  // A path that will not map (a symlinked spelling of the same tree) is asked
  // about at the primary's root instead.
  const rel = path.relative(top, projectDir)
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? path.join(primary, rel) : primary
}

function walkUp(start, platform) {
  let at = start
  for (let i = 0; i < 6 && at; i++) {
    for (const name of ENGINES) {
      // ON WINDOWS, THE PACKAGE'S OWN JS ENTRY, never `.bin/<name>`. That is a
      // shell shim nothing here can execute (spawn refuses it: EFTYPE), and the
      // `.cmd` beside it needs a shell — which a hook handing a tool's command
      // line over as an argument must never use. Unreachable, the hook failed
      // open, and every guard was silently off on Windows (chore-windows-ci).
      const candidate =
        platform === 'win32'
          ? path.join(at, 'node_modules', '@skitterbyte', name, 'bin', `${name}.js`)
          : path.join(at, 'node_modules', '.bin', name)
      if (fs.existsSync(candidate)) return candidate
    }
    const up = path.dirname(at)
    if (up === at) break
    at = up
  }
  return null
}

// How to run what `findEngine` found: a `.js` engine through this node, since
// Windows cannot execute one directly — anything else as itself, as before.
function engineCommand(projectDir, platform = process.platform) {
  const { engine, tried } = locateEngine(projectDir, platform)
  const command = /\.[cm]?js$/i.test(engine) ? { file: process.execPath, args: [engine] } : { file: engine, args: [] }
  return Object.defineProperty(command, 'tried', { value: tried })
}

/** The engine's arguments for a payload. Pure. */
function titleArgs(payload, cwd) {
  const args = ['spec-env', 'title', '--dir', cwd, '--session', payload.session_id, '--json']
  // `session_title` is present only when the session carries a custom title —
  // the user's `/rename` or this hook's own. The engine tells them apart.
  if (typeof payload.session_title === 'string' && payload.session_title) args.push('--current', payload.session_title)
  if (typeof payload.prompt === 'string' && payload.prompt.trim()) {
    args.push('--prompt', payload.prompt.trim().slice(0, PROMPT_LENGTH))
  }
  return args
}

/** What the hook prints for the engine's stdout: the title JSON, or null. Pure. */
function outputFor(stdout) {
  let answer
  try {
    answer = JSON.parse(stdout)
  } catch {
    return null
  }
  const title = answer && typeof answer.title === 'string' ? answer.title.trim() : ''
  if (!title) return null
  return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: title } }
}

/**
 * What this payload asks of the engine: `prompt`, `cleared`, or null for
 * nothing. Pure.
 *
 * A `/clear` reaches this script as `SessionStart` with `source: "clear"`
 * (feat-session-title-clear). It only records the clear: Claude Code does not
 * apply a title a `SessionStart` hook returns, so the next prompt retitles.
 * Every other start — startup, resume, compact — stays inert.
 */
function eventOf(payload) {
  const event = payload.hook_event_name
  if (!event || event === 'UserPromptSubmit') return 'prompt'
  if (event === 'SessionStart' && payload.source === 'clear') return 'cleared'
  return null
}

/** The engine's arguments for a `/clear`. Pure. */
function clearedArgs(payload, cwd) {
  return ['spec-env', 'title', '--dir', cwd, '--session', payload.session_id, '--cleared', '--json']
}

function main() {
  const payload = readPayload()
  if (!payload) done()
  const event = eventOf(payload)
  if (!event) done()
  // No id, no record to tell this session's titles from the user's.
  if (typeof payload.session_id !== 'string' || !payload.session_id) done()
  const cwd = typeof payload.cwd === 'string' && payload.cwd ? payload.cwd : process.cwd()
  const engine = engineCommand(cwd)
  const args = event === 'cleared' ? clearedArgs(payload, cwd) : titleArgs(payload, cwd)
  const r = spawnSync(engine.file, [...engine.args, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: ENGINE_TIMEOUT_MS,
  })
  if (r.error || r.status !== 0 || event === 'cleared') done()
  const out = outputFor(r.stdout || '')
  if (out) process.stdout.write(JSON.stringify(out) + '\n')
  done()
}

if (require.main === module) {
  try {
    main()
  } catch {
    done()
  }
}

module.exports = { findEngine, locateEngine, engineCommand, titleArgs, clearedArgs, eventOf, outputFor }
