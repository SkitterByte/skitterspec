#!/usr/bin/env node
'use strict'

/**
 * Due waits at session start (feat-wait-reminders).
 *
 * A spec parked on something outside the repo comes back only if someone
 * looks. This `SessionStart` hook asks the engine for this project's waits
 * that are `due` (ready to resume) or `ask` (time to ask whether the event
 * happened), and prints ONE line naming how many and the first. With none it
 * prints nothing at all.
 *
 * THIS PROJECT ONLY. A session acts on its own project; other projects' waits
 * belong to `/spec-todo` and the board.
 *
 * EVERY CANNOT-TELL IS SILENCE (`.claude/rules/negative-checks.md` rule 4): no
 * engine, a slow or failing engine, output that will not parse, isolation not
 * set up. A reminder that is missed costs a morning; a hook that prints an
 * error at every session start costs every session, and teaches the reader
 * to ignore the line.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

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

/**
 * The hook's output for one engine answer, or null to say nothing. Pure.
 * `stdout` is what `spec-env wait due --json` printed; anything but a parsed
 * answer with a line is silence.
 */
function outputFor(event, stdout) {
  let answer
  try {
    answer = JSON.parse(String(stdout || ''))
  } catch {
    return null
  }
  const line = answer && answer.ok === true && typeof answer.line === 'string' ? answer.line.trim() : ''
  if (!line) return null
  // `systemMessage` is what the person sees; `additionalContext` lets the
  // session mention it when asked what is on.
  return { systemMessage: line, hookSpecificOutput: { hookEventName: event, additionalContext: line } }
}

function main() {
  const payload = readPayload()
  if (!payload) return
  const event = payload.hook_event_name || 'SessionStart'
  if (event !== 'SessionStart') return
  // A `/clear` is the same session going on, not a new start: the line was
  // already shown.
  if (payload.source === 'clear' || payload.source === 'compact') return
  const cwd = process.env.CLAUDE_PROJECT_DIR || (typeof payload.cwd === 'string' && payload.cwd) || process.cwd()
  const engine = engineCommand(cwd)
  const r = spawnSync(engine.file, [...engine.args, 'spec-env', 'wait', 'due', '--json', '--dir', cwd], {
    cwd,
    encoding: 'utf8',
    timeout: 8000,
  })
  if (r.error || r.status !== 0) return
  const out = outputFor(event, r.stdout)
  if (out) process.stdout.write(JSON.stringify(out) + '\n')
}

if (require.main === module) {
  try {
    main()
  } catch {
    /* fail silent, always */
  }
  process.exit(0)
}

module.exports = { outputFor, findEngine, locateEngine, engineCommand }
