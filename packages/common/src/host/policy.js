'use strict'

/**
 * What a hosted session may do without asking (feat-hub-hosted-agents
 * decision 9). Three answers: allow, deny (with the message the session
 * reads), or ask, which puts the prompt on the spec's page.
 *
 * The defaults are the spike's: Bash and edits inside the spec's own worktree
 * run without asking, because a phase is fifteen of those and a phone cannot
 * answer fifteen prompts a phase. Publishing is never automatic: a push is
 * asked on the page under the finishing verbs and refused under the others.
 * Landing and teardown belong to the finishing verbs only. A session's own
 * wait is refused, because the host owns every wait (decision 4).
 *
 * WHAT WOULD FOOL THIS: the Bash patterns read the command's text. A command
 * that pushes through a script, an alias or `sh -c "$(…)"` is not seen. That
 * is why the project's own hooks and guards still run inside every session:
 * this policy is the first word, never the only one.
 */

const fs = require('node:fs')
const path = require('node:path')

const FINISHING = new Set(['complete', 'pr'])
const PUBLISH = /\bgit\s+push\b|\bgh\s+(pr|issue|release|api|repo)\b|\baz\s+repos\b/
const LAND = /\bspec-env\s+(integrate|down|land)\b|\bgit\s+merge\b/
const OWN_WAIT = /\bspec-env\s+(review|ask|steps)\s+wait\b/
const FINISHING_SKILLS = new Set(['spec-complete', 'spec-pr', 'spec-land'])
const NEVER_SKILLS = new Set(['spec-cancel', 'spec-hotfix', 'allow-base', 'allow-project', 'spec-skip', 'spec-auto'])
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])

const WAIT_NOTE = 'The host waits for the answer and wakes you when it lands. End your turn on the banner now; do not start a wait.'

/** Compiles `host.permissions` patterns; a pattern that will not compile is dropped, not trusted. */
function compile(list) {
  const out = []
  for (const s of Array.isArray(list) ? list : []) {
    try {
      out.push(new RegExp(String(s)))
    } catch {
      /* a bad pattern grants nothing */
    }
  }
  return out
}

function within(dir, target) {
  const rel = path.relative(dir, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * `p` with every symlink resolved, through its deepest part that exists: a
 * file about to be written does not exist yet, but its folder does.
 * Unresolvable → `p` as given.
 */
function real(p) {
  const tail = []
  let cur = path.resolve(p)
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(cur), ...tail)
    } catch {
      const up = path.dirname(cur)
      if (up === cur) return path.resolve(p)
      tail.unshift(path.basename(cur))
      cur = up
    }
  }
}

/**
 * Whether `file` is inside `dir`. By the text first, then with symlinks
 * resolved: on macOS a worktree under /var is /private/var to the CLI, and
 * the same folder must not read as outside it (found in the canary's first
 * real run). Only ever widens toward allow for one real folder, never for a
 * different one.
 */
function inside(dir, file) {
  if (!dir || typeof file !== 'string' || !file) return false
  const target = path.resolve(dir, file)
  if (within(path.resolve(dir), target)) return true
  return within(real(dir), real(target))
}

/**
 * `{ action: 'allow' | 'deny' | 'ask', message? }`. Pure.
 * `worktree` is the spec's tree (null when the session stands in the primary
 * checkout); `permissions` is `host.permissions` from env.config.json.
 */
function decide(toolName, input, { worktree = null, verb = null, permissions = {}, project = null, scratch = [] } = {}) {
  const i = input && typeof input === 'object' ? input : {}
  const finishing = FINISHING.has(verb)
  if (toolName === 'AskUserQuestion') return { action: 'ask' }
  if (toolName === 'Skill' || toolName === 'SlashCommand') {
    const name = String(i.skill || i.command || '').replace(/^\//, '').split(/\s/)[0]
    if (NEVER_SKILLS.has(name)) return { action: 'deny', message: `${name} is never run by a hosted session; it is the person's to run.` }
    if (FINISHING_SKILLS.has(name) && !finishing) return { action: 'deny', message: `${name} runs only when the person presses it on the page.` }
    return { action: 'allow' }
  }
  // Windows sessions run commands through PowerShell, not Bash: the same
  // command rules apply to both (found in the phase 5 VM run).
  if (SHELL_TOOLS.has(toolName)) {
    const cmd = String(i.command || '')
    if (OWN_WAIT.test(cmd)) return { action: 'deny', message: WAIT_NOTE }
    for (const re of compile(permissions.deny)) if (re.test(cmd)) return { action: 'deny', message: 'This project\'s host.permissions refuses that command.' }
    if (PUBLISH.test(cmd)) return finishing ? { action: 'ask' } : { action: 'deny', message: 'A hosted session publishes nothing unless the person presses Push or Open PR.' }
    if (LAND.test(cmd) && !finishing) return { action: 'deny', message: 'Landing and teardown run only when the person presses Complete.' }
    for (const re of compile(permissions.allow)) if (re.test(cmd)) return { action: 'allow' }
    return { action: 'allow' }
  }
  if (EDIT_TOOLS.has(toolName)) {
    const file = i.file_path || i.notebook_path
    if (worktree && inside(worktree, file)) return { action: 'allow' }
    // The skills' own scratch files (a report's rows, a question, a turn) go
    // to the system temp folder, and a phone cannot answer one prompt for
    // each. Never a path inside the project, though a project can sit there.
    if (path.isAbsolute(String(file || '')) && scratch.some((d) => inside(d, file)) && !(project && inside(project, file))) return { action: 'allow' }
    return { action: 'ask' }
  }
  // Reads and searches, web fetches, MCP tools: the CLI only asks when its own
  // settings say so, and then the person decides.
  return { action: 'ask' }
}

module.exports = { decide, inside, WAIT_NOTE }
