'use strict'

/**
 * SPIKE — chore-hub-hosted-agents-spike. Throwaway; nothing ships from here.
 *
 *   node scripts/spikes/hub-host/run.js <spec> <start|next|resume>
 *
 * Starts ONE Claude Agent SDK session for a spec, standing in that spec's
 * worktree, with the project's settings loaded so its skills, rules and hooks
 * apply as they do in a terminal tab. The prompt is fixed by the verb: no
 * free text reaches a session (decision 4).
 *
 * Every SDK message goes to `.spec-env/hub-host/<spec>.jsonl`, and a summary
 * of what the spike measures (login, session id, cost, skills) is printed at
 * the end.
 *
 * WHAT WOULD FOOL THIS: the worktree comes from `spec-env resolve`, run from
 * the repo root. A spec with no worktree yet (a `start` before provisioning)
 * runs from the primary checkout, which is where `/spec-start` expects to be
 * typed; a `next` or `resume` with no worktree is refused rather than run
 * there, because a phase built in the primary checkout lands on the base.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const REPO = path.resolve(__dirname, '..', '..', '..')
const SPEC_NAME = /^(feat|chore|issue|bug|hotfix|incident)-[a-z0-9]+(-[a-z0-9]+)*$/

const VERBS = {
  start: (spec) => `/spec-start ${spec}`,
  next: () => '/spec-next',
  resume: (spec) => `/spec-resume ${spec}`,
}

function parseArgs(argv) {
  const [spec, verb, ...rest] = argv
  if (!spec || !verb) return { ok: false, why: 'usage: run.js <spec> <start|next|resume>' }
  if (rest.length) return { ok: false, why: `unexpected arguments: ${rest.join(' ')} — no free text reaches a session` }
  if (!SPEC_NAME.test(spec)) return { ok: false, why: `not a spec name: ${spec}` }
  if (!Object.prototype.hasOwnProperty.call(VERBS, verb)) return { ok: false, why: `unknown verb: ${verb} (start, next or resume)` }
  return { ok: true, spec, verb }
}

function promptFor(verb, spec) {
  return VERBS[verb](spec)
}

/** `{ ok, worktree, cwd }` or `{ ok: false, why }`. `exec` is injectable for tests. */
function resolveCwd(spec, verb, { exec = defaultExec } = {}) {
  const out = exec(['spec-env', 'resolve', spec, '--json'])
  let parsed = null
  try { parsed = JSON.parse(out.stdout) } catch { /* not JSON: unknown spec */ }
  if (!parsed || !parsed.ok) return { ok: false, why: `spec not found: ${spec}` }
  if (parsed.worktree) return { ok: true, worktree: parsed.worktree, cwd: parsed.worktree }
  if (verb === 'start') return { ok: true, worktree: null, cwd: REPO }
  return { ok: false, why: `${spec} has no worktree — ${verb} would build in the primary checkout` }
}

function defaultExec(args) {
  const bin = path.join(REPO, 'node_modules', '.bin', 'skitterspec')
  const r = spawnSync(bin, args, { cwd: REPO, encoding: 'utf8' })
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

// Phase 1 has no operator to ask: questions get "take the recommended
// option", and only `git push` / `gh` writes are refused, so the toy never
// leaves this machine. Phase 2 replaces this with the ask channel.
const REFUSE = /\bgit\s+push\b|\bgh\s+(pr|issue|release|api)\b/

function phase1Permission(toolName, input) {
  if (toolName === 'AskUserQuestion') {
    return { behavior: 'deny', message: 'No operator is attached to this spike session. Take the recommended option and carry on.' }
  }
  if (toolName === 'Bash' && REFUSE.test(String(input.command || ''))) {
    return { behavior: 'deny', message: 'The hub-host spike does not publish anything.' }
  }
  return { behavior: 'allow', updatedInput: input }
}

async function main(argv) {
  const args = parseArgs(argv)
  if (!args.ok) { console.error(args.why); return 2 }
  const where = resolveCwd(args.spec, args.verb)
  if (!where.ok) { console.error(where.why); return 2 }

  const logDir = path.join(REPO, '.spec-env', 'hub-host')
  fs.mkdirSync(logDir, { recursive: true })
  const log = fs.createWriteStream(path.join(logDir, `${args.spec}.jsonl`), { flags: 'a' })
  const { query } = await import('@anthropic-ai/claude-agent-sdk')

  const asked = []
  const summary = { spec: args.spec, verb: args.verb, cwd: where.cwd, prompt: promptFor(args.verb, args.spec) }
  const run = query({
    prompt: summary.prompt,
    options: {
      cwd: where.cwd,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      canUseTool: async (toolName, input) => {
        const decision = phase1Permission(toolName, input)
        asked.push({ toolName, behavior: decision.behavior, input: toolName === 'Bash' ? input.command : undefined })
        return decision
      },
    },
  })

  for await (const message of run) {
    log.write(JSON.stringify({ at: new Date().toISOString(), message }) + '\n')
    if (message.type === 'system' && message.subtype === 'init') {
      Object.assign(summary, {
        sessionId: message.session_id,
        apiKeySource: message.apiKeySource,
        model: message.model,
        skills: (message.slash_commands || []).filter((c) => c.startsWith('spec')),
      })
    }
    if (message.type === 'result') {
      Object.assign(summary, {
        result: message.subtype,
        turns: message.num_turns,
        costUsd: message.total_cost_usd,
        usage: message.usage,
        durationMs: message.duration_ms,
      })
    }
  }
  summary.permissionPrompts = asked
  log.end()
  console.log(JSON.stringify(summary, null, 2))
  return summary.result === 'success' ? 0 : 1
}

module.exports = { parseArgs, promptFor, resolveCwd, phase1Permission }

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (error) => {
    console.error(error && error.stack ? error.stack : error)
    process.exitCode = 1
  })
}
