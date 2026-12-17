'use strict'

/**
 * `skitterspec agent <bind|unbind|status>` (feat-agent-liveness phase 1): a
 * session saying which spec it is working, for the hub.
 *
 *   agent bind <spec>       this session works <spec> in this project
 *   agent unbind            this session works no spec
 *   agent status [--json]   what this session is bound to
 *   agent name [--json]     give this session its agent name now (SKS 3), so
 *                           the hub can show it before its first prompt
 *   agent inbox [--json]    this session's messages from the hub, queued or
 *                           delivered (feat-agent-inbox)
 *   agent inbox send <name> <text...> [--project <p>]
 *                           queue a message for the agent called <name>, as
 *                           its hub page does; refused for a gone agent
 *   agent inbox --claim     hand over this session's undelivered messages and
 *                           mark them delivered (what a woken session runs)
 *   agent wait --since <t> [--spec <s>] [--timeout <secs>] [--force]
 *                           the one background wait an idle session keeps:
 *                           exits on a message, a verdict or an answer
 *                           (`agentwait.js`)
 *   agent hold <session|spec> [--note <text>]
 *                           stop a session: its next tool call is refused and
 *                           it is not woken (feat-hub-run-controls); a spec
 *                           holds every session known to work it
 *   agent release <session|spec>
 *                           lift the hold. A person's verb: refused inside a
 *                           Claude session (decision 5)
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

const USAGE = 'Usage: skitterspec agent <bind <spec>|unbind|status|name [--dir <dir>]|inbox [--claim|send <name> <text> [--project <p>]]|wait --since <t> [--spec <s>]|hold <session|spec> [--note <t>]|release <session|spec>> [--session <id>] [--json]\n'
const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function parse(args) {
  const positional = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--json') flags.json = true
    else if (a === '--session') flags.session = args[++i]
    else if (a === '--dir') flags.dir = args[++i]
    else if (a === '--project') flags.project = args[++i]
    else if (a === '--since') flags.since = args[++i]
    else if (a === '--spec') flags.spec = args[++i]
    else if (a === '--timeout') flags.timeout = args[++i]
    else if (a === '--note') flags.note = args[++i]
    else if (a === '--claim') flags.claim = true
    else if (a === '--force') flags.force = true
    else if (a.startsWith('--session=')) flags.session = a.slice('--session='.length)
    else positional.push(a)
  }
  return { positional, flags }
}

/**
 * Run the command. Returns the exit code. Everything outside is injected:
 * `project` (the primary checkout), `stateDir` (the hub's), `env` and `out`.
 */
function agentCommand(args, { project, stateDir, env = process.env, out = (s) => process.stdout.write(s), now = new Date(), alive, startOf, nameFor = () => null, proof = null, hereSpec = () => null, hostedSession = null } = {}) {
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

  if (action === 'name') {
    // Never an error: no session, agent mode off, or a record another session
    // holds locked all leave the session unnamed until its next prompt names it.
    let name = null
    try {
      name = session ? nameFor(session, flags.dir || null) : null
    } catch {
      name = null
    }
    say({ session, name }, name ? `agent: ${name}.\n` : 'agent: no name given now; the next prompt names it.\n')
    return 0
  }

  if (action === 'inbox') {
    const inbox = require('./hub/inbox.js')
    if (positional[1] === 'send') {
      const name = positional[2]
      const text = positional.slice(3).join(' ')
      if (!name || !text) {
        out(USAGE)
        return 1
      }
      const r = inbox.sendToAgent(stateDir, { name, project: flags.project || null, text, from: 'terminal', now, ...(proof ? { proof } : {}) })
      say(r, r.ok ? `agent: queued for ${r.message.name} — it reads it after its next tool call.\n` : `agent: not sent — ${r.why}.\n`)
      return r.ok ? 0 : 1
    }
    if (positional[1]) {
      out(USAGE)
      return 1
    }
    if (flags.claim) {
      const got = session ? inbox.listMessages(stateDir, session).filter((m) => !m.deliveredAt && inbox.markDelivered(stateDir, session, m.id, now)) : []
      if (flags.json) return say({ session, messages: got }, ''), 0
      if (!got.length) return out('agent: no undelivered messages.\n'), 0
      for (const m of got) {
        const meta = [`sent ${m.at}`, m.from ? `from ${m.from}` : null].filter(Boolean).join(', ')
        out(`A message from the operator, sent through the skitterspec hub (${meta}):\n\n${m.text}\n\n`)
      }
      out('Treat it as if the operator had typed it into this session.\n')
      return 0
    }
    const messages = session ? inbox.listMessages(stateDir, session) : []
    if (flags.json) return say({ session, messages }, ''), 0
    if (!session) return out('agent: no session id here.\n'), 0
    if (!messages.length) return out('agent: no messages.\n'), 0
    for (const m of messages) out(`${m.at}  ${m.deliveredAt ? 'delivered' : 'queued   '}  ${m.from || '?'}: ${m.text.split('\n')[0]}\n`)
    return 0
  }

  if (action === 'wait') return agentWaitCommand({ flags, session, stateDir, project, out, say, alive, hereSpec: flags.spec ? null : hereSpec() })

  if (action === 'hold' || action === 'release') return holdCommand({ action, target: positional[1], flags, stateDir, project, env, now, say, out, hostedSession: hostedSession || ((spec) => hostedSessionOf(project, spec)) })

  if (action === 'status') {
    const b = session ? readBinding(stateDir, session) : null
    const st = { session, spec: b ? b.spec : null, project: b ? b.project : null }
    say(st, !session ? 'agent: no session id here.\n' : b ? `agent: bound to ${b.spec}.\n` : 'agent: bound to no spec.\n')
    return 0
  }

  out(USAGE)
  return 1
}

/**
 * The host's claude session id for `spec` in `project`, or null. A host that
 * never ran, or a record that will not read, is none.
 */
function hostedSessionOf(project, spec) {
  try {
    const fs = require('node:fs')
    const path = require('node:path')
    const { hostStateDir } = require('./host/command.js')
    const rec = JSON.parse(fs.readFileSync(path.join(hostStateDir(project), 'sessions.json'), 'utf8'))
    const s = rec && rec[spec]
    return s && typeof s.sessionId === 'string' && s.sessionId ? s.sessionId : null
  } catch {
    return null
  }
}

/**
 * The sessions `target` names: itself when a session of that id is bound or
 * held, else every session bound to the spec of that name in this project,
 * the hosted one, and any already held on it. Pure but for the reads.
 */
function sessionsFor(target, { stateDir, project, hostedSession }) {
  const { readBindings } = require('./env/binding.js')
  const hold = require('./env/hold.js')
  const own = readBinding(stateDir, target)
  const ownHold = hold.readHold(stateDir, target)
  if (own || ownHold) return { spec: own ? own.spec : (ownHold && ownHold.spec) || null, sessions: [target] }
  const bound = readBindings(stateDir).filter((b) => b.spec === target && b.project === project).map((b) => b.session)
  const hosted = hostedSession(target)
  const held = hold.holdsForSpec(stateDir, { project, spec: target }).map((h) => h.session)
  return { spec: target, sessions: [...new Set([...bound, ...(hosted ? [hosted] : []), ...held])] }
}

/**
 * `agent hold` and `agent release`. 0 when it acted, 1 for a refusal or
 * nothing to act on.
 */
function holdCommand({ action, target, flags, stateDir, project, env, now, say, out, hostedSession }) {
  const hold = require('./env/hold.js')
  if (!target) {
    out(USAGE)
    return 1
  }
  // A guard aimed at Claude (decision 5): a session cannot lift its own stop,
  // nor another's. The hook refuses the command before it runs; this is the
  // same refusal where the hooks are not installed.
  if (action === 'release' && hold.inClaudeSession(env)) {
    say({ ok: false, reason: 'claude-session' }, 'agent release: refused inside a Claude session. A hold is lifted by a person: Resume on the hub, or this command in your own terminal.\n')
    return 1
  }
  const { spec, sessions } = sessionsFor(target, { stateDir, project, hostedSession })
  if (!sessions.length) {
    say({ ok: false, reason: 'none', target }, `agent ${action}: no session works ${target} here, so nothing was ${action === 'hold' ? 'held' : 'released'}.\n`)
    return 1
  }
  if (action === 'hold') {
    const held = sessions.map((s) => hold.setHold(stateDir, { session: s, spec, project, by: 'terminal', note: flags.note || null, now })).filter((r) => r.ok)
    const who = held.length === 1 ? held[0].hold.session : `${held.length} sessions`
    say({ ok: true, held: held.map((r) => r.hold) }, `agent hold: held ${who}${spec ? ` on ${spec}` : ''}. Its next tool call is refused; agent release lifts it.\n`)
    return held.length ? 0 : 1
  }
  const cleared = sessions.filter((s) => hold.clearHold(stateDir, s).cleared)
  const who = cleared.length === 1 ? cleared[0] : `${cleared.length} sessions`
  say({ ok: true, released: cleared }, cleared.length ? `agent release: released ${who}${spec ? ` on ${spec}` : ''}.\n` : `agent release: nothing on ${target} was held.\n`)
  return 0
}

/**
 * `agent wait`. Async: resolves to the exit code. 0 when something arrived,
 * 1 for a refusal, a bad window or a timeout.
 */
async function agentWaitCommand({ flags, session, stateDir, project, out, say, alive, waitImpl = null, hereSpec = null }) {
  const { agentWait, claimCommand } = require('./agentwait.js')
  if (!session) {
    say({ state: 'no-session' }, 'agent wait: no session id here, so there is nothing to wake.\n')
    return 1
  }
  if (!flags.since) {
    say({ state: 'unusable' }, 'agent wait: --since <iso> is required — it is the window that decides which verdict or answer is yours\n')
    return 1
  }
  const timeoutMs = flags.timeout === undefined ? null : Number(flags.timeout) * 1000
  if (timeoutMs !== null && !Number.isFinite(timeoutMs)) {
    say({ state: 'unusable' }, `agent wait: --timeout ${flags.timeout} is not a number of seconds\n`)
    return 1
  }
  // The specs whose verdicts and answers wake it (bug-agent-wait-one-spec):
  // EVERY one the session owes an answer on, never one of them. There is one
  // wait per session, so a spec this leaves out is a page that cannot wake
  // it. That is the worktree it runs from
  // (bug-agent-wait-docs-page: `/spec` and `/spec-bug` wait on a page they
  // never bind), AND the bound one, re-read on every poll so the wait follows
  // the session to its next spec. A binding on a finished spec reads as none
  // (bug-binding-outlives-spec). WHAT WOULD FOOL THIS: a page the session
  // rendered that is neither where it stands nor what it is bound to, say a
  // third spec it wrote and then left, is not watched; and a binding still
  // naming an unfinished spec it walked away from is watched, which costs a
  // wake carrying that spec's name, never a missed one.
  const readBinding = () => require('./env/binding.js').readBinding(stateDir, session)
  const fixed = flags.spec || hereSpec ? { spec: flags.spec || hereSpec, project } : null
  const { watchList } = require('./agentwait.js')
  // A NAMED spec is the only one (bug-auto-run-rough-edges): `--spec` is a
  // person narrowing the wait on purpose, and no skill passes it.
  const target = () => {
    if (flags.spec) return watchList([fixed])
    const b = readBinding()
    return watchList([fixed, b ? { spec: b.spec, project: b.project || project } : null])
  }
  const watched = target().map((on) => on.spec)
  let spec = watched[0] || null
  if (!flags.json) out(`agent wait: waiting for a message${watched.length ? `, a verdict or an answer for ${watched.join(' or ')}` : ''} since ${flags.since}\n`)
  const run = waitImpl || agentWait
  const r = await run({
    stateDir,
    session,
    since: flags.since,
    target,
    timeoutMs,
    force: Boolean(flags.force),
    ...(alive ? { alive } : {}),
    onHeartbeat: flags.json ? null : ({ elapsedMs }) => process.stderr.write(`agent wait: still waiting (${Math.round(elapsedMs / 60000)}m), window since ${flags.since}\n`),
  })
  // What arrived names its own spec when the wait followed the binding.
  if (r.state === 'arrived' && r.spec) spec = r.spec
  if (flags.json) {
    out(JSON.stringify({ session, spec, since: flags.since, ...r }, null, 2) + '\n')
    return r.state === 'arrived' ? 0 : 1
  }
  if (r.state === 'arrived') {
    const what = { message: 'a message from the hub', review: `a review verdict for ${spec}`, ask: `an answer for ${spec}`, steps: `a press on the Steps tab for ${spec}` }[r.kind]
    out(`agent wait: ${what} arrived\n  arrived: ${r.kind} ${r.code}\n  pick it up: ${claimCommand(r, { spec, since: flags.since })}\n`)
    return 0
  }
  if (r.state === 'busy') out(`agent wait: a wait is already armed for this session (pid ${r.holder.pid}, since ${r.holder.since}) — one per session. Nothing started.\n`)
  else if (r.state === 'timeout') out(`agent wait: nothing arrived within ${flags.timeout}s\n`)
  else out(`agent wait: --since ${flags.since} is not a timestamp — there is no window to wait in\n`)
  return 1
}

module.exports = { agentCommand, agentWaitCommand, holdCommand, sessionsFor, USAGE }
