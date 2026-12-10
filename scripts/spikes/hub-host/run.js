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
const ask = require('./ask.js')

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

// Refused outright, never asked. The toys never leave this machine and never
// land: no push, no PR, no landing or teardown, no lifecycle skill that does
// either. And the host owns the review wait (phase 3), so a session's own
// `review wait` is refused with a note to end its turn instead.
const REFUSE = [
  [/\bgit\s+push\b|\bgh\s+(pr|issue|release|api)\b/, 'The hub-host spike does not publish anything.'],
  [/\bspec-env\s+(integrate|down|land|hotfix)\b|\bgit\s+merge\b/, 'Spike toys are never landed or torn down from a hosted session.'],
  [/\bspec-env\s+review\s+wait\b/, 'The host waits for the verdict and wakes you when it lands. End your turn with the review banner now; do not start a wait.'],
]
const REFUSED_SKILLS = new Set(['spec-complete', 'spec-cancel', 'spec-pr', 'spec-land', 'spec-hotfix'])

function refusal(toolName, input) {
  if (toolName === 'Bash') {
    const cmd = String(input.command || '')
    for (const [re, message] of REFUSE) if (re.test(cmd)) return { behavior: 'deny', message }
  }
  if (toolName === 'Skill' && REFUSED_SKILLS.has(String(input.skill || '').replace(/^\//, ''))) {
    return { behavior: 'deny', message: 'Spike toys are never completed, cancelled or landed from a hosted session.' }
  }
  return null
}

function inside(dir, file) {
  if (!dir || !file) return false
  const rel = path.relative(path.resolve(dir), path.resolve(dir, String(file)))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * The session's `canUseTool`. Refusals first. Then (phase 3, after phase 2
 * showed 15 prompts in one phase) Bash and any edit inside the spec's own
 * worktree are allowed without asking; the project's hooks still run on each.
 * An edit outside the worktree, and every AskUserQuestion, go to the page.
 * `askOnPage` is injectable.
 */
function pageCallback(spec, { cwd = null, askOnPage = ask.askOnPage, log = () => {} } = {}) {
  const one = ask.queue()
  const allowedTools = new Set()
  return async (toolName, input) => {
    const refused = refusal(toolName, input)
    if (refused) return refused
    if (toolName === 'AskUserQuestion') {
      const byQuestion = {}
      for (const q of input.questions || []) {
        byQuestion[q.question] = await one(() => askOnPage(spec, ask.questionToAsk(q), { log }))
      }
      return { behavior: 'allow', updatedInput: ask.answersToInput(input, byQuestion) }
    }
    if (cwd && toolName === 'Bash') return { behavior: 'allow', updatedInput: input }
    if (cwd && input && input.file_path && inside(cwd, input.file_path)) return { behavior: 'allow', updatedInput: input }
    if (allowedTools.has(toolName)) return { behavior: 'allow', updatedInput: input }
    const claimed = await one(() => askOnPage(spec, ask.permissionToAsk(toolName, input), { log }))
    const { result, remember } = ask.permissionResult(claimed, input)
    if (remember) allowedTools.add(toolName)
    return result
  }
}

/**
 * What the host says when a verdict lands. Fixed text: the only variables are
 * the spec name and the window, both from the engine, never from a person.
 */
function verdictPrompt(spec, since) {
  return `The review verdict for ${spec} has arrived from the page. This run started the wait, so claim it now with \`skitterspec spec-env review ${spec} --claim-since ${since} --json\` and act on it exactly as /spec-next says for that verdict. Do not start another wait; the host will wake you for the next one.`
}

/** `{ armed, since }` from the engine's gate. Cannot-tell reads as not armed. */
function gateState(spec, { exec = defaultExec } = {}) {
  const out = exec(['spec-env', 'review', 'gate', spec, '--json'])
  let g = null
  try { g = JSON.parse(out.stdout) } catch { /* cannot tell */ }
  return g && g.state === 'armed' ? { armed: true, since: g.armedAt } : { armed: false, since: null }
}

/** Blocks, in this process and with no limit, until a verdict lands. */
function waitForVerdict(spec, since) {
  return new Promise((resolve) => {
    const { spawn } = require('node:child_process')
    const bin = path.join(REPO, 'node_modules', '.bin', 'skitterspec')
    const child = spawn(bin, ['spec-env', 'review', 'wait', spec, '--since', since], { cwd: REPO })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.on('close', (status) => resolve({ status, out }))
  })
}

/** An async queue of user messages: the session stays open between turns. */
function inbox() {
  const items = []
  let wake = null
  let closed = false
  return {
    push(text) { items.push(text); if (wake) { wake(); wake = null } },
    close() { closed = true; if (wake) { wake(); wake = null } },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (items.length) {
          yield { type: 'user', message: { role: 'user', content: items.shift() }, parent_tool_use_id: null, session_id: '' }
          continue
        }
        if (closed) return
        await new Promise((r) => { wake = r })
      }
    },
  }
}

async function main(argv) {
  const args = parseArgs(argv)
  if (!args.ok) { console.error(args.why); return 2 }
  const where = resolveCwd(args.spec, args.verb)
  if (!where.ok) { console.error(where.why); return 2 }

  const logDir = path.join(REPO, '.spec-env', 'hub-host')
  fs.mkdirSync(logDir, { recursive: true })
  const log = fs.createWriteStream(path.join(logDir, `${args.spec}.jsonl`), { flags: 'a' })
  const note = (host) => log.write(JSON.stringify({ at: new Date().toISOString(), host }) + '\n')
  const { query } = await import('@anthropic-ai/claude-agent-sdk')

  const asked = []
  const onTool = pageCallback(args.spec, {
    cwd: where.worktree,
    log: (e) => log.write(JSON.stringify({ at: new Date().toISOString(), page: e }) + '\n'),
  })
  const summary = { spec: args.spec, verb: args.verb, cwd: where.cwd, prompt: promptFor(args.verb, args.spec), pid: process.pid, turns: [] }
  const input = inbox()
  input.push(summary.prompt)
  const run = query({
    prompt: input,
    options: {
      cwd: where.cwd,
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      canUseTool: async (toolName, toolInput) => {
        const decision = await onTool(toolName, toolInput)
        asked.push({ toolName, behavior: decision.behavior, input: toolName === 'Bash' ? toolInput.command : undefined })
        return decision
      },
    },
  })

  for await (const message of run) {
    log.write(JSON.stringify({ at: new Date().toISOString(), message }) + '\n')
    if (message.type === 'system' && message.subtype === 'init' && !summary.sessionId) {
      Object.assign(summary, {
        sessionId: message.session_id,
        apiKeySource: message.apiKeySource,
        model: message.model,
        skills: (message.slash_commands || []).filter((c) => c.startsWith('spec')),
      })
      note({ session: message.session_id })
    }
    if (message.type === 'result') {
      summary.turns.push({ result: message.subtype, turns: message.num_turns, durationMs: message.duration_ms })
      Object.assign(summary, { result: message.subtype, costUsd: message.total_cost_usd })
      // The turn ended. If it ended on a review page, the host waits for the
      // verdict (no time limit, this process) and wakes the same session.
      const gate = gateState(args.spec)
      if (!gate.armed) { note({ ended: 'nothing owed' }); input.close(); continue }
      note({ waiting: gate.since })
      const woke = await waitForVerdict(args.spec, gate.since)
      note({ woke: woke.out.trim().split('\n').slice(-2) })
      input.push(verdictPrompt(args.spec, gate.since))
    }
  }
  summary.permissionPrompts = asked
  log.end()
  console.log(JSON.stringify(summary, null, 2))
  return summary.result === 'success' ? 0 : 1
}

module.exports = { parseArgs, promptFor, resolveCwd, refusal, pageCallback, verdictPrompt, gateState, inbox, inside }

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (error) => {
    console.error(error && error.stack ? error.stack : error)
    process.exitCode = 1
  })
}
