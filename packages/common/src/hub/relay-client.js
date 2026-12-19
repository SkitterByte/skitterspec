'use strict'

/**
 * The hub's side of the relay (feat-hosted-hub-relay-reach-the phase 2).
 *
 * Outbound only: it PUTs the hub's model to the relay on every board change
 * and on a 30 s heartbeat. Nothing listens on this machine for it, so it
 * passes NAT and proxies, and the relay never reaches in (D4).
 *
 * WHAT LEAVES THE MACHINE IS A WHITELIST, NOT A REDACTION (D6). A project
 * whose committed `env.config.json` does not say `hub.relay: true` is absent:
 * its rows, its group counts, its cannot-tell line and its name. And of an
 * opted-in row only the fields the page draws are copied — never a local
 * path (`repo`, `worktree`, an agent's `cwd`), a start command, the hub's
 * drive address, or a session id. A field added to
 * the row later stays home until someone adds it here on purpose.
 *
 * IT NEVER SLOWS THE LOCAL HUB. Every push is its own timer on a model the
 * hub already caches; a relay that is down is retried on a capped backoff and
 * logged once per change of state, not once per retry.
 */

const { optedIn: defaultOptedIn } = require('./relay-config.js')

const HEARTBEAT_MS = 30_000
const MAX_BACKOFF_MS = 5 * 60_000
const FIRST_BACKOFF_MS = 2_000
const PUSH_TIMEOUT_MS = 15_000
const CHANGE_DEBOUNCE_MS = 500
/** How long the relay holds the hub's long-poll before answering empty. */
const POLL_WAIT_S = 25
/** A pairing code: 8 characters from an alphabet with no look-alikes. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const GROUPS = ['needsYou', 'running', 'inProgress', 'parked', 'done', 'backlog']

const pick = (obj, keys) => {
  const out = {}
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k]
  return out
}

const ROW_KEYS = ['project', 'spec', 'verb', 'type', 'text', 'sentence', 'product', 'on', 'questions', 'questionsUnreadable', 'turn', 'verdicts', 'reviewPhase', 'group', 'serverDown']
const AGENT_KEYS = ['name', 'project', 'state', 'at', 'ageMs', 'asOf', 'remote', 'machine', 'spec']

/** An agent as the relay may see it: no cwd, repo, session id, tool or back-reference. */
const agentOut = (a) => (a && typeof a === 'object' ? pick(a, AGENT_KEYS) : a)

/**
 * The model with only opted-in projects, and only the fields the page draws.
 * PURE but for `isOptedIn(repo)`, which is asked once per checkout.
 *
 * WHAT WOULD FOOL THIS: a project is known opted in through its rows' `repo`.
 * A cannot-tell line names a project with no rows, so its checkout is
 * unknown, and it is left out: sending nothing is the harmless side.
 */
function filterModel(model, isOptedIn = defaultOptedIn) {
  if (!model || !model.ok) {
    // The reason may name a path or a project; a fixed sentence says enough.
    return { readAt: (model && model.readAt) || new Date().toISOString(), ok: false, reason: 'the board could not be read', groups: Object.fromEntries(GROUPS.map((g) => [g, []])), projects: [], cannotTell: [], checksUnreadable: null, agents: [] }
  }
  const verdict = new Map()
  const ok = (repo) => {
    if (!verdict.has(repo)) verdict.set(repo, Boolean(isOptedIn(repo)))
    return verdict.get(repo)
  }
  const kept = new Set()
  const out = { readAt: model.readAt, ok: true, reason: null, groups: {}, projects: [], cannotTell: [], checksUnreadable: null, agents: [] }
  const byProject = new Map()
  for (const g of GROUPS) {
    out.groups[g] = []
    for (const r of (model.groups && model.groups[g]) || []) {
      if (!r || !ok(r.repo)) continue
      kept.add(r.project)
      const row = pick(r, ROW_KEYS)
      row.group = g
      row.url = null
      row.served = false
      // Whether its page is served at the machine: what lets the relay offer
      // an answer form, since delivery goes through that server.
      row.localServed = Boolean(r.served)
      if (r.agent !== undefined) row.agent = r.agent ? agentOut(r.agent) : null
      if (r.hosted) row.hosted = pick(r.hosted, ['verb', 'state', 'wait'])
      if (g === 'needsYou') row.id = needIdOf(r)
      out.groups[g].push(row)
      if (!byProject.has(row.project)) byProject.set(row.project, [])
      byProject.get(row.project).push(row)
    }
  }
  out.projects = [...byProject.entries()].map(([name, rows]) => ({ name, rows }))
  out.cannotTell = (model.cannotTell || []).filter((c) => c && kept.has(c.project)).map((c) => ({ project: c.project, reason: c.reason }))
  out.agents = (model.agents || []).filter((a) => a && a.row && kept.has(a.row.project) && ok(a.row.repo)).map(agentOut)
  return out
}

/**
 * A need's stable id (feat-needs-push D3): project, spec, kind and the item's
 * own id. It is what the relay pushes on, once per id, so it must not change
 * while the need is open and must change when a new one opens: the turn's
 * current item, else the first open question, else the phase a review is on.
 * WHAT WOULD FOOL THIS: a need whose kind and item stay the same across two
 * asks (a second review of one phase) reads as the same need and is not
 * pushed again; that misses a notification, never repeats one.
 */
function needIdOf(r) {
  const item = (r.turn && r.turn.current && r.turn.current.id) || (Array.isArray(r.questions) && r.questions[0] && r.questions[0].id) || (Number.isInteger(r.reviewPhase) ? `phase-${r.reviewPhase}` : '')
  return [r.project, r.spec, r.type || 'look', item].map((p) => String(p == null ? '' : p)).join('/')
}

/** The names of the projects a filtered model carries, for `hub relay status`. */
const projectsOf = (filtered) => filtered.projects.map((p) => p.name)

/**
 * The client. `getModel()` is the hub's own (`render.model`); `secret` is the
 * value of the variable `relay.secretEnv` names, read once at start by the
 * caller and held only to send. `onStatus` receives every state change and
 * every success, for the status file `hub relay status` reads.
 */
function createRelayClient({
  url,
  secret,
  machine,
  getModel,
  isOptedIn = defaultOptedIn,
  fetchImpl = (...a) => fetch(...a),
  heartbeatMs = HEARTBEAT_MS,
  firstBackoffMs = FIRST_BACKOFF_MS,
  maxBackoffMs = MAX_BACKOFF_MS,
  debounceMs = CHANGE_DEBOUNCE_MS,
  log = () => {},
  onStatus = () => {},
  now = () => new Date(),
  deliver = null,
  pollWaitS = POLL_WAIT_S,
} = {}) {
  const status = { url, state: 'starting', lastPushAt: null, lastError: null, projects: [], machine: machine ? machine.id : null }
  let timer = null
  let busy = false
  let again = false
  let failures = 0
  let stopped = false
  const target = `${url}/api/machines/${encodeURIComponent(machine.id)}/snapshot`

  const setState = (state, error = null) => {
    const changed = state !== status.state
    status.state = state
    status.lastError = error
    if (changed) log(state === 'ok' ? `relay: pushing to ${url}` : `relay: cannot push to ${url} (${error}) — retrying with backoff`)
    onStatus({ ...status })
  }

  const backoff = () => Math.min(maxBackoffMs, firstBackoffMs * 2 ** Math.max(0, failures - 1))

  function schedule(ms) {
    if (stopped) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(tick, ms)
    if (timer.unref) timer.unref()
  }

  async function pushOnce() {
    const filtered = filterModel(await getModel(), isOptedIn)
    const res = await fetchImpl(target, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
      body: JSON.stringify({ model: filtered, machine: { id: machine.id, label: machine.label || null } }),
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`the relay answered ${res.status}`)
    return filtered
  }

  async function tick() {
    timer = null
    if (stopped) return
    if (busy) {
      again = true
      return
    }
    busy = true
    try {
      const filtered = await pushOnce()
      failures = 0
      status.lastPushAt = now().toISOString()
      status.projects = projectsOf(filtered)
      setState('ok')
    } catch (e) {
      failures += 1
      setState('failing', (e && e.message) || 'push failed')
    } finally {
      busy = false
    }
    if (stopped) return
    if (again && !failures) {
      again = false
      return schedule(0)
    }
    again = false
    schedule(failures ? backoff() : heartbeatMs)
  }

  /*
   * THE WRITES (phase 3). A long-poll held open on the relay; each write it
   * hands back is delivered through the hub's own sender, as a press on the
   * hub page would be, and what the project's server said goes back to the
   * relay. A write whose outcome could not be posted is remembered here and
   * its outcome posted again on the next round, never delivered twice by
   * this process. A hub that dies in between is retried by the relay once
   * its lease runs out, and the verdict's passId makes that repeat mint nothing.
   */
  const settled = new Map() // writeId -> outcome, until the relay has it
  let polling = false
  const apiHeaders = { 'content-type': 'application/json', authorization: `Bearer ${secret}` }

  async function postOutcome(writeId, outcome) {
    const res = await fetchImpl(`${url}/api/writes/${encodeURIComponent(writeId)}/outcome`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({ machine: machine.id, outcome }),
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    })
    // 404: the relay no longer holds it (pruned, or a reset store). Nothing
    // more can be said there, so it is dropped rather than retried for ever.
    if (!res.ok && res.status !== 404) throw new Error(`the relay answered ${res.status}`)
  }

  async function pollOnce() {
    for (const [id, outcome] of [...settled]) {
      await postOutcome(id, outcome)
      settled.delete(id)
    }
    const res = await fetchImpl(`${url}/api/machines/${encodeURIComponent(machine.id)}/writes?wait=${pollWaitS}`, {
      headers: apiHeaders,
      signal: AbortSignal.timeout((pollWaitS + 10) * 1000),
    })
    if (!res.ok) throw new Error(`the relay answered ${res.status}`)
    const body = await res.json()
    let n = 0
    for (const w of Array.isArray(body.writes) ? body.writes : []) {
      if (stopped) break
      let outcome
      try {
        outcome = await deliver(w)
      } catch (e) {
        outcome = { ok: false, kind: 'unreachable', why: `the hub could not deliver it (${(e && e.message) || 'error'}), so it cannot tell whether it was taken` }
      }
      settled.set(w.writeId, outcome)
      await postOutcome(w.writeId, outcome)
      settled.delete(w.writeId)
      n += 1
    }
    // A write delivered moves its row: send the board as it is now.
    if (n && !failures) schedule(debounceMs)
    return n
  }

  async function pollLoop() {
    if (polling || !deliver) return
    polling = true
    let misses = 0
    while (!stopped) {
      try {
        await pollOnce()
        misses = 0
      } catch {
        misses += 1
        const ms = Math.min(maxBackoffMs, firstBackoffMs * 2 ** Math.max(0, misses - 1))
        await new Promise((r) => {
          const t = setTimeout(r, ms)
          if (t.unref) t.unref()
        })
      }
    }
    polling = false
  }

  /**
   * Mint a pairing code and hold its hash on the relay. The code itself is
   * returned to show at the machine, and never sent.
   */
  async function pair() {
    const c = require('node:crypto')
    const code = [...c.randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')
    const hash = c.createHash('sha256').update(code).digest('hex')
    let res
    try {
      res = await fetchImpl(`${url}/api/pairing-codes`, { method: 'POST', headers: apiHeaders, body: JSON.stringify({ hash }), signal: AbortSignal.timeout(PUSH_TIMEOUT_MS) })
    } catch (e) {
      return { ok: false, why: `the relay could not be reached (${(e && e.message) || 'error'})` }
    }
    if (!res.ok) return { ok: false, why: `the relay answered ${res.status}` }
    return { ok: true, code, url: `${url}/pair`, minutes: 5 }
  }

  return {
    start() {
      schedule(0)
      pollLoop()
      return this
    },
    pair,
    /** The board changed: push soon, unless the relay is down (its backoff stands). */
    changed() {
      if (stopped || failures) return
      if (busy) {
        again = true
        return
      }
      schedule(debounceMs)
    },
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    },
    status: () => ({ ...status }),
    /** For tests: push now and wait for it; deliver one round of writes. */
    tick,
    pollOnce,
  }
}

const STATUS_FILE = 'relay-status.json'

/**
 * Start the client from this machine's settings, or say once why not.
 * Returns `{ client }` or `{ client: null, why }`; never throws, because a
 * relay that cannot start costs the relay, not the hub.
 *
 *   no relay.json, or no url in it   not configured: says nothing
 *   relay.json unreadable            does not start, says so
 *   the variable is unset or empty   does not start, says so, names the variable
 */
function startRelayClient({ stateDir, getModel, env = process.env, log = () => {}, fsImpl = require('node:fs'), machineOf = null, readStored = undefined, ...opts } = {}) {
  const path = require('node:path')
  const { readRelayConfig } = require('./relay-config.js')
  const writeStatus = (s) => {
    try {
      fsImpl.writeFileSync(path.join(stateDir, STATUS_FILE), `${JSON.stringify({ ...s, at: new Date().toISOString() }, null, 2)}\n`)
    } catch {
      // A status that cannot be written costs `hub relay status`, not the push.
    }
  }
  const read = readRelayConfig(stateDir, { fsImpl })
  if (read.corrupt) {
    const why = `${read.file} cannot be read (${read.why})`
    log(`relay: not started — ${why}`)
    writeStatus({ state: 'off', lastError: why })
    return { client: null, why }
  }
  if (!read.config || !read.config.url) return { client: null, why: 'not configured' }
  const { url, secretEnv } = read.config
  // The variable wins (a deliberate override); else the secret a person
  // stored once with `skitterspec relay secret set` (feat-one-command-up).
  const { resolveSecret } = require('../relay-secret.js')
  const found = resolveSecret(secretEnv, { env, ...(readStored ? { read: readStored } : {}) })
  const value = found.value
  if (!value) {
    const why = found.why || `no relay secret: $${secretEnv} is not set in the hub's environment and none is stored (skitterspec relay secret set)`
    log(`relay: not started — ${why}`)
    writeStatus({ url, state: 'off', lastError: why, secretFrom: null })
    return { client: null, why }
  }
  const identity = machineOf ? machineOf(stateDir) : require('../../assets/hooks/agent-beat.cjs').machineIdentity(stateDir)
  if (!identity || !identity.id) {
    const why = 'this machine has no id (machine.json could not be read or written)'
    log(`relay: not started — ${why}`)
    writeStatus({ url, state: 'off', lastError: why })
    return { client: null, why }
  }
  const client = createRelayClient({ url, secret: value, machine: identity, getModel, log, onStatus: (s) => writeStatus({ ...s, secretFrom: found.from }), ...opts })
  return { client: client.start() }
}

/** What the daemon last wrote, for `hub relay status`: three states, never two. */
function readRelayStatus(stateDir, { fsImpl = require('node:fs') } = {}) {
  const file = require('node:path').join(stateDir, STATUS_FILE)
  try {
    return { present: true, status: JSON.parse(fsImpl.readFileSync(file, 'utf-8')), file }
  } catch (e) {
    if (e && e.code === 'ENOENT') return { present: false, status: null, file }
    return { present: true, status: null, file, why: e.message }
  }
}

module.exports = { needIdOf, createRelayClient, startRelayClient, readRelayStatus, filterModel, STATUS_FILE, HEARTBEAT_MS, MAX_BACKOFF_MS, CODE_ALPHABET }
