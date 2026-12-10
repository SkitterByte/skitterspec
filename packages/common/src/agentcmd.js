'use strict'

/**
 * `skitterspec agent <bind|unbind|status>` (feat-agent-liveness phase 1): a
 * session saying which spec it is working, for the hub.
 *
 *   agent bind <spec>       this session works <spec> in this project
 *   agent unbind            this session works no spec
 *   agent status [--json]   what this session is bound to
 *
 * The session is `CLAUDE_CODE_SESSION_ID`, which Claude Code sets for every
 * command it runs, or `--session <id>`. With neither there is no session to
 * bind, so it writes nothing and exits 0: a bind run by hand in a terminal is
 * not an error, just not an agent.
 *
 * The project is the primary checkout, so a bind from a spec's worktree and
 * one from the checkout name the same project.
 */

const { bind, unbind, readBinding } = require('./env/binding.js')

const USAGE = 'Usage: skitterspec agent <bind <spec>|unbind|status> [--session <id>] [--json]\n'
const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function parse(args) {
  const positional = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--json') flags.json = true
    else if (a === '--session') flags.session = args[++i]
    else if (a.startsWith('--session=')) flags.session = a.slice('--session='.length)
    else positional.push(a)
  }
  return { positional, flags }
}

/**
 * Run the command. Returns the exit code. Everything outside is injected:
 * `project` (the primary checkout), `stateDir` (the hub's), `env` and `out`.
 */
function agentCommand(args, { project, stateDir, env = process.env, out = (s) => process.stdout.write(s), now = new Date(), alive, startOf } = {}) {
  const { positional, flags } = parse(args)
  const action = positional[0]
  const session = flags.session || env.CLAUDE_CODE_SESSION_ID || null
  const say = (obj, text) => out(flags.json ? JSON.stringify(obj, null, 2) + '\n' : text)

  if (action === 'bind') {
    const spec = positional[1]
    if (!spec || !SPEC_NAME.test(spec)) {
      out(USAGE)
      return 1
    }
    const r = bind(stateDir, { session, project, spec, now, ...(alive ? { alive } : {}), ...(startOf ? { startOf } : {}) })
    if (!r.ok && r.reason === 'no-session') {
      say(r, 'agent: no session id here, so nothing is bound.\n')
      return 0
    }
    if (!r.ok) {
      say(r, `agent: ${spec} is held by ${r.holder.name || r.holder.session}, which is running. Bound nothing.\n`)
      return 1
    }
    const also = r.contested.length ? ` Also claimed by ${r.contested.map((h) => h.name || h.session).join(', ')}, which could not be proven running.` : ''
    say(r, `agent: ${r.already ? 'still bound' : 'bound'} to ${spec}.${also}\n`)
    return 0
  }

  if (action === 'unbind') {
    const r = unbind(stateDir, { session })
    if (!r.ok) {
      say(r, 'agent: no session id here, so nothing is bound.\n')
      return 0
    }
    say(r, r.spec ? `agent: released ${r.spec}.\n` : 'agent: bound to no spec.\n')
    return 0
  }

  if (action === 'status') {
    const b = session ? readBinding(stateDir, session) : null
    const st = { session, spec: b ? b.spec : null, project: b ? b.project : null }
    say(st, !session ? 'agent: no session id here.\n' : b ? `agent: bound to ${b.spec}.\n` : 'agent: bound to no spec.\n')
    return 0
  }

  out(USAGE)
  return 1
}

module.exports = { agentCommand, USAGE }
