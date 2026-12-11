'use strict'

/**
 * `skitterspec up | down | restart` (feat-one-command-up phase 2).
 *
 * One command for what used to be four: the hub, this project's review server
 * (or every project's, with --all), and the relay connection, brought up or
 * restarted together, with every address a reader needs printed at the end and
 * a QR code for the phone.
 *
 * This module decides; `cli.js` wires the controls it is given (`deps`), each
 * of which already exists for its own verb: `hub start|stop|status`,
 * `ensureReviewServer`, `review serve --stop`, `hub relay status`. Nothing here
 * spawns a process or opens a port of its own, so the verbs cannot drift from
 * the commands they stand in for.
 *
 *   up       start what is not running; leave the rest; restart a hub whose
 *            code is gone or differs, saying why (never a healthy one)
 *   restart  stop, then start, every process in scope; links survive, since
 *            both tokens are stored (phase 1)
 *   down     stop the review servers in scope; the hub only with --all or
 *            --hub, because other projects use it
 */

const VERBS = new Set(['up', 'down', 'restart'])

function parseUpArgs(args) {
  const flags = { all: false, json: false, hub: false, qr: true }
  for (const a of args) {
    if (a === '--all') flags.all = true
    else if (a === '--json') flags.json = true
    else if (a === '--hub') flags.hub = true
    else if (a === '--no-qr') flags.qr = false
    else return { error: `unknown flag ${a}` }
  }
  return { flags }
}

/** The review servers in scope: this project, or every one with --all. Unreadable ones are reported, not dropped. */
function scopeOf(flags, deps) {
  if (!flags.all) {
    const here = deps.here()
    return here ? [here] : []
  }
  const seen = new Set()
  const out = []
  for (const p of deps.projects()) {
    if (!p || !p.dir || seen.has(p.dir)) continue
    seen.add(p.dir)
    out.push(p)
  }
  return out
}

/**
 * Run one verb. `deps`:
 *   here()            → { dir, name } | null    the project cwd is in
 *   projects()        → [{ dir, name }]         every project on this machine
 *   hub.status()      → { running, pid, engine: { state, text }, tiers }
 *   hub.start()       → { ok, pid, tiers } | { ok: false, why }
 *   hub.stop()        → { stopped, pid }
 *   hub.tiers()       → the running hub's addresses, as `hub status --json` gives them
 *   review.status(p)  → { running, pid, engine }
 *   review.start(p, { restart }) → { ok, pid, started, urls: { local, network, tailnet } } | { ok: false, why }
 *   review.stop(p)    → { stopped, pid }
 *   relay()           → { configured, url, state, lastPushAt, lastError, secretFrom, publicUrl } | null
 *   qr(link)          → terminal string
 * Returns `{ code, result }`; `result` is what --json prints.
 */
async function runUp(verb, flags, deps) {
  const result = { verb, hub: null, reviews: [], relay: null, phone: null, problems: [] }
  const projects = scopeOf(flags, deps)
  if (!flags.all && !projects.length) result.problems.push('not in a skitterspec project, so no review server is in scope (use --all for every project)')

  // ---- down -------------------------------------------------------------
  if (verb === 'down') {
    for (const p of projects) {
      const r = await deps.review.stop(p)
      result.reviews.push({ project: p.name, dir: p.dir, state: r.stopped ? 'stopped' : 'not running', pid: r.pid || null })
    }
    if (flags.all || flags.hub) {
      const h = await deps.hub.stop()
      result.hub = { state: h.stopped ? 'stopped' : 'not running', pid: h.pid || null }
    } else {
      const h = deps.hub.status()
      result.hub = { state: h.running ? 'left running' : 'not running', pid: h.pid || null, note: h.running ? 'other projects use it; stop it with --hub or --all' : null }
    }
    return { code: 0, result }
  }

  // ---- hub --------------------------------------------------------------
  const before = deps.hub.status()
  let why = null
  if (verb === 'restart' && before.running) why = 'restart'
  else if (before.running && before.engine && (before.engine.state === 'gone' || before.engine.state === 'differs')) why = before.engine.state
  if (why) await deps.hub.stop()
  let hub
  if (before.running && !why) {
    hub = { state: 'running', pid: before.pid, engine: before.engine, tiers: deps.hub.tiers ? await deps.hub.tiers() : [] }
  } else {
    const s = await deps.hub.start()
    hub = s.ok
      ? { state: why ? 'restarted' : 'started', reason: why === 'gone' ? 'its code was deleted' : why === 'differs' ? 'it ran another copy of skitterspec' : null, pid: s.pid, engine: deps.hub.status().engine, tiers: s.tiers || [] }
      : { state: 'failed', why: s.why }
    if (!s.ok) result.problems.push(`hub: ${s.why}`)
  }
  result.hub = hub

  // ---- review servers ---------------------------------------------------
  for (const p of projects) {
    const r = await deps.review.start(p, { restart: verb === 'restart' })
    if (!r.ok) {
      result.reviews.push({ project: p.name, dir: p.dir, state: 'failed', why: r.why })
      result.problems.push(`${p.name}: ${r.why}`)
      continue
    }
    const st = deps.review.status(p)
    result.reviews.push({
      project: p.name,
      dir: p.dir,
      state: verb === 'restart' ? 'restarted' : r.started ? 'started' : 'running',
      pid: r.pid || st.pid || null,
      engine: st.engine || null,
      urls: r.urls || {},
    })
  }

  // ---- relay ------------------------------------------------------------
  result.relay = deps.relay()

  // ---- the phone link ---------------------------------------------------
  const tiers = (hub && hub.tiers) || []
  const pick = (name) => (tiers.find((t) => t.tier === name && t.url) || {}).url || null
  result.phone = (result.relay && result.relay.publicUrl) || pick('tailnet-https') || pick('remote') || pick('network') || null

  return { code: result.problems.length && verb !== 'up' ? 1 : 0, result }
}

/** The result as the lines a person reads. */
function formatUp(result, { qr = null } = {}) {
  const lines = []
  const eng = (e) => (e && e.text ? `\n    engine:  ${e.text}` : '')
  const h = result.hub
  if (h) {
    const head = h.state === 'failed' ? `failed — ${h.why}` : `${h.state}${h.pid ? ` (pid ${h.pid})` : ''}${h.reason ? ` — ${h.reason}` : ''}${h.note ? ` — ${h.note}` : ''}`
    lines.push(`  hub:       ${head}${eng(h.engine)}`)
    for (const t of h.tiers || []) if (t.url) lines.push(`    ${(t.tier + ':').padEnd(9)}${t.url}${t.label ? ` (${t.label})` : ''}`)
  }
  for (const r of result.reviews) {
    const head = r.state === 'failed' ? `failed — ${r.why}` : `${r.state}${r.pid ? ` (pid ${r.pid})` : ''}`
    lines.push(`  review:    ${r.project} — ${head}${eng(r.engine)}`)
    for (const [k, v] of Object.entries(r.urls || {})) if (v) lines.push(`    ${(k + ':').padEnd(9)}${v}`)
  }
  const rl = result.relay
  if (rl && rl.configured) {
    const state = rl.state ? rl.state : 'cannot tell'
    lines.push(`  relay:     ${rl.url} — ${state}${rl.lastPushAt ? `, last push ${rl.lastPushAt}` : ''}${rl.lastError ? ` — ${rl.lastError}` : ''}`)
    lines.push(`    secret:  from ${rl.secretFrom || 'cannot tell'} (its value is never shown)`)
    if (rl.publicUrl) lines.push(`    phone:   ${rl.publicUrl}`)
  } else if (rl) {
    lines.push('  relay:     not configured — skitterspec relay up --local, or /spec-settings relay.url')
  }
  for (const p of result.problems) lines.push(`  ! ${p}`)
  if (result.phone && qr) lines.push('', `  scan to open ${result.phone}`, '', qr(result.phone))
  return `skitterspec ${result.verb}:\n${lines.join('\n')}\n`
}

module.exports = { VERBS, parseUpArgs, runUp, formatUp, scopeOf }
