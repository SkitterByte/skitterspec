'use strict'

/**
 * When the relay pushes (feat-needs-push phase 3). It decides from the
 * snapshots alone (D3): each `PUT` is compared with what was already pushed
 * for that machine, and a need id it has not pushed before is sent once to
 * every subscription (D4). A timer watches for a machine that goes quiet
 * while a run is in flight, and says once when it goes quiet and once when it
 * is back (D9).
 *
 *   pushed.json  { machines: { <id>: { ids: { <needId>: { at, absent } },
 *                                      silent: <ISO>|null } } }
 *
 * RECORD FIRST, THEN SEND. The id is written before any push leaves, inside
 * one synchronous store update, so two snapshots arriving together can never
 * both decide the same need is new. A push that then fails is not retried:
 * the next NEW need tries every subscription afresh.
 *
 * CANNOT TELL SENDS NOTHING (`negative-checks.md` rule 4). A `pushed.json`
 * that will not read, or a key file that will not, sends no push at all: a
 * flood of repeats is the harmful side, a missed notification the harmless
 * one, and the hub page still shows every need. A need with no `id` (a hub
 * older than this relay) is never pushed, for the same reason.
 */

const { send: defaultSend } = require('./push.js')

/** Silent this long with a run in flight is worth a push. */
const SILENT_MS = 5 * 60_000
/** How often the silence watch looks. */
const WATCH_MS = 30_000
/** A need absent from this many snapshots in a row is forgotten. */
const FORGET_AFTER = 2
const TEXT_MAX = 120

const cut = (s, n = TEXT_MAX) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const needsOf = (model) => {
  const rows = model && model.groups && Array.isArray(model.groups.needsYou) ? model.groups.needsYou : []
  return rows.filter((r) => r && typeof r.id === 'string' && r.id)
}

/** A run is in flight on a machine when its last board had anything running. */
const inFlight = (model) => Boolean(model && model.ok && model.groups && Array.isArray(model.groups.running) && model.groups.running.length)

const labelOf = (snapshot) => (snapshot.machine && snapshot.machine.label) || snapshot.machine.id

/**
 * The payload (D5): who, which spec, what kind, and up to 120 characters of
 * the question or reason. It is encrypted to the browser, so the push service
 * sees none of it.
 */
function needPayload(row, { url }) {
  const agent = row.agent && typeof row.agent.name === 'string' && row.agent.name ? row.agent.name : null
  const current = row.turn && row.turn.current
  const question = Array.isArray(row.questions) && row.questions[0] ? row.questions[0].text : null
  const text = cut((current && current.title) || question || row.sentence || row.text)
  const kind = row.type || 'look'
  return {
    title: agent ? `${agent} needs you` : 'A run needs you',
    body: `${row.spec}: ${kind}${text ? ` — ${text}` : ''}`,
    tag: row.id,
    url,
  }
}

function createNotifier({ store, subs, keys = () => store.vapidKeys(), subject, now = () => new Date(), sendImpl = defaultSend, rowUrl = () => './', silentMs = SILENT_MS, log = () => {} } = {}) {
  const pending = new Set()
  const machinesOf = (v) => (v && v.machines && typeof v.machines === 'object' ? v.machines : {})

  /** Send one payload to every subscription. Never throws; drops only the gone. */
  function fanOut(payload) {
    const k = keys()
    if (!k.ok) {
      log(`push: ${k.reason}`)
      return
    }
    const all = subs.all()
    if (!all.ok) {
      log(`push: ${all.reason}`)
      return
    }
    for (const sub of all.subs) {
      const p = Promise.resolve()
        .then(() => sendImpl(sub, payload, { keys: k.keys, subject, now }))
        .then((r) => {
          // Only `gone` drops a subscription. `failed` keeps it: a 5xx or a
          // timeout says nothing about whether the browser still listens.
          if (r && r.outcome === 'gone') subs.remove(sub.endpoint)
          else if (r && r.outcome === 'failed') log(`push: ${r.reason || 'failed'}`)
        })
        .catch(() => {})
        .finally(() => pending.delete(p))
      pending.add(p)
    }
  }

  /**
   * A machine's snapshot arrived. Returns what it decided, for tests and
   * logs: `{ ok, sent: [needId], back }`, or `{ ok: false, reason }` when the
   * record could not be read and nothing was sent.
   */
  function onSnapshot(machineId, snapshot) {
    const needs = needsOf(snapshot.model)
    const r = store.update('pushed', { machines: {} }, (v) => {
      const machines = machinesOf(v)
      const m = machines[machineId] && typeof machines[machineId] === 'object' ? machines[machineId] : { ids: {}, silent: null }
      const ids = m.ids && typeof m.ids === 'object' ? m.ids : {}
      const here = new Set(needs.map((n) => n.id))
      const fresh = []
      for (const n of needs) {
        if (ids[n.id]) ids[n.id].absent = 0
        else {
          ids[n.id] = { at: now().toISOString(), absent: 0 }
          fresh.push(n)
        }
      }
      // Forget a need once it has been gone from two snapshots in a row, so
      // the record holds what is open, not everything that ever was.
      for (const id of Object.keys(ids)) {
        if (here.has(id)) continue
        ids[id].absent = (Number(ids[id].absent) || 0) + 1
        if (ids[id].absent >= FORGET_AFTER) delete ids[id]
      }
      const back = Boolean(m.silent)
      machines[machineId] = { ids, silent: null }
      return { value: { machines }, result: { fresh, back } }
    })
    if (!r.ok) {
      log(`push: ${r.reason}`)
      return { ok: false, reason: r.reason }
    }
    const { fresh, back } = r.result
    if (back) fanOut({ title: `${labelOf(snapshot)} is back`, body: 'It is reporting again.', tag: `machine:${machineId}`, url: './' })
    for (const n of fresh) fanOut(needPayload(n, { url: rowUrl(machineId, n) }))
    return { ok: true, sent: fresh.map((n) => n.id), back }
  }

  /**
   * The silence watch: a machine past `silentMs` whose last board had a run
   * in flight is pushed once, and marked so it is not pushed again until it
   * has reported. A machine with nothing in flight going quiet is a laptop
   * closed at the end of the day, and says nothing.
   */
  function tick() {
    const { snapshots } = store.list()
    const t = now().getTime()
    const quiet = snapshots.filter((s) => {
      const at = Date.parse(s.receivedAt)
      return Number.isFinite(at) && t - at > silentMs && inFlight(s.model)
    })
    if (!quiet.length) return { ok: true, silent: [] }
    const r = store.update('pushed', { machines: {} }, (v) => {
      const machines = machinesOf(v)
      const newly = []
      for (const s of quiet) {
        const m = machines[s.machine.id] && typeof machines[s.machine.id] === 'object' ? machines[s.machine.id] : { ids: {}, silent: null }
        if (m.silent) continue
        machines[s.machine.id] = { ...m, silent: now().toISOString() }
        newly.push(s)
      }
      return { value: newly.length ? { machines } : undefined, result: newly }
    })
    if (!r.ok) {
      log(`push: ${r.reason}`)
      return { ok: false, reason: r.reason }
    }
    for (const s of r.result) {
      const n = s.model.groups.running.length
      fanOut({ title: `${labelOf(s)} went quiet`, body: `No word for ${Math.round(silentMs / 60_000)} minutes while ${n} run${n === 1 ? ' was' : 's were'} in flight.`, tag: `machine:${s.machine.id}`, url: './' })
    }
    return { ok: true, silent: r.result.map((s) => s.machine.id) }
  }

  let timer = null
  const start = (ms = WATCH_MS) => {
    if (timer) return
    timer = setInterval(() => {
      try {
        tick()
      } catch {
        // A watch that throws must not stop the relay.
      }
    }, ms)
    if (timer.unref) timer.unref()
  }
  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
  }
  /** Resolves once every push in flight has settled: for tests and shutdown. */
  const idle = async () => {
    while (pending.size) await Promise.allSettled([...pending])
  }

  return { onSnapshot, tick, start, stop, idle }
}

module.exports = { createNotifier, needPayload, inFlight, SILENT_MS, WATCH_MS, FORGET_AFTER, TEXT_MAX }
