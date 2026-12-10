'use strict'

/**
 * Context and plan usage on the hub (feat-hub-context-usage phase 2): the
 * snapshots the statusline tee (`usage-tee.cjs`) writes to
 * `<hub state dir>/usage/<session>.json`, read here, and the donut both the
 * hub and the spec page draw them with.
 *
 *   context   per session, joined to the agent with that session id
 *   limits    the account's 5-hour and 7-day windows, from the freshest
 *             snapshot that carries them: every session sees the same account
 *
 * A READING IS A CLAIM WITH AN AGE, NEVER A FACT (decision 5). Limits move
 * whether or not anyone is reading them, so:
 *
 *   no snapshot with limits            cannot tell: nothing has reported
 *   freshest one over 2 hours old      cannot tell: the reading is stale
 *   a window whose reset has passed    cannot tell, for that window alone
 *
 * Cannot tell is said in words. It is never drawn as an empty ring, which
 * would read as 0% used.
 *
 * WHAT WOULD FOOL THIS: snapshots are written only by sessions in agent mode
 * whose statusline is the tee. A machine where every session runs elsewhere
 * reads as "nothing has reported", never as 0%. Two accounts on one machine
 * would share one strip, and the freshest reading wins: the hub cannot tell
 * which account a session is on.
 */

const fs = require('node:fs')
const path = require('node:path')

const STALE_MS = 2 * 60 * 60 * 1000
// The colour steps (decision 7): neutral below this, amber from it, red at
// the warn level. A warn level set below it makes red start there instead.
const AMBER_AT = 60
const DEFAULT_WARN_AT = 80

/**
 * `{ ok: true, snaps }`, or `{ ok: false, why }` when the folder is there but
 * cannot be listed. No folder is no snapshots. A file that cannot be read is
 * skipped, never the whole list.
 */
function readUsage(stateDir, { fsImpl = fs } = {}) {
  if (!stateDir) return { ok: true, snaps: [] }
  const dir = path.join(stateDir, 'usage')
  let names
  try {
    names = fsImpl.readdirSync(dir)
  } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, snaps: [] }
    return { ok: false, why: error.message }
  }
  const snaps = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    try {
      const snap = JSON.parse(fsImpl.readFileSync(path.join(dir, name), 'utf-8'))
      if (snap && typeof snap === 'object' && typeof snap.session === 'string' && Number.isFinite(Date.parse(snap.at))) snaps.push(snap)
    } catch {
      // half-written or hand-edited: skipped
    }
  }
  return { ok: true, snaps }
}

const pctOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null)

/** A snapshot's context as `{ pct, size, tokens }`, or null when it has no percentage. Pure. */
function contextFrom(snap) {
  const c = snap && snap.context
  if (!c || typeof c !== 'object') return null
  const pct = pctOf(c.pct)
  if (pct === null) return null
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  return { pct, size: n(c.size), tokens: n(c.tokens), at: snap.at }
}

function windowFrom(w, now) {
  if (!w || typeof w !== 'object') return { state: 'none' }
  const pct = pctOf(w.pct)
  if (pct === null) return { state: 'none' }
  const reset = typeof w.resetsAt === 'string' && Number.isFinite(Date.parse(w.resetsAt)) ? w.resetsAt : null
  // A window that has reset since the reading holds a number nobody has seen.
  if (reset && Date.parse(reset) <= now.getTime()) return { state: 'reset', resetsAt: reset }
  return { state: 'ok', pct, resetsAt: reset }
}

/**
 * The account's limits as the hub shows them. Pure.
 *
 *   { state: 'ok', at, fiveHour, sevenDay }  each window { state: 'ok', pct, resetsAt }
 *                                            or { state: 'reset' | 'none' }
 *   { state: 'none' | 'stale' | 'unreadable', at?, why }
 */
function limitsFrom(read, now = new Date()) {
  if (!read) return { state: 'none', why: 'the hub has no state folder to read' }
  if (!read.ok) return { state: 'unreadable', why: `the usage folder could not be read (${read.why || 'unknown error'})` }
  const withLimits = read.snaps.filter((s) => s.limits && typeof s.limits === 'object').sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const freshest = withLimits[0]
  if (!freshest) return { state: 'none', why: 'no session in agent mode has reported its limits yet' }
  if (now.getTime() - Date.parse(freshest.at) > STALE_MS) return { state: 'stale', at: freshest.at, why: 'the last reading is over 2 hours old' }
  return { state: 'ok', at: freshest.at, fiveHour: windowFrom(freshest.limits.fiveHour, now), sevenDay: windowFrom(freshest.limits.sevenDay, now) }
}

/**
 * Give each agent its session's context, and the model its limits. Mutates
 * `model`: every agent in `model.agents` gains `context` (null where its
 * session left no reading), and `model.limits` is `limitsFrom`'s answer. A
 * row's agent is the same object, so the spec's card gets it too.
 */
function joinUsage(model, read, now = new Date()) {
  const bySession = new Map()
  if (read && read.ok) for (const s of read.snaps) bySession.set(s.session, contextFrom(s))
  for (const a of model.agents || []) a.context = bySession.get(a.session) || null
  model.limits = limitsFrom(read, now)
  return model
}

/** neutral, amber or red, as decision 7 says. Pure. */
function levelOf(pct, warnAt = DEFAULT_WARN_AT) {
  if (pct >= warnAt) return 'red'
  if (pct >= AMBER_AT) return 'amber'
  return 'neutral'
}

// With fallbacks: the review page's own stylesheet may not define the hub's
// tokens, and an unresolved var() would leave the arc unpainted.
const COLOUR = Object.freeze({ neutral: 'var(--muted, #5c6070)', amber: 'var(--wait, #c08a12)', red: 'var(--fail-ink, #a32018)' })
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/**
 * A progress ring for a percentage: a plain SVG, no script, its colour from
 * the page's tokens. `null` draws nothing: an unknown is said in words by
 * whoever calls this, never drawn as an empty ring. `label` is what a screen
 * reader hears and the tooltip says.
 */
function donutSvg(pct, { warnAt = DEFAULT_WARN_AT, size = 16, label = null } = {}) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return ''
  const p = Math.min(100, Math.max(0, Math.round(pct)))
  const r = 6
  const c = 2 * Math.PI * r
  const on = ((p / 100) * c).toFixed(2)
  const level = levelOf(p, warnAt)
  const words = label || `${p}%`
  return (
    `<svg class="donut ${level}" width="${size}" height="${size}" viewBox="0 0 16 16" role="img" aria-label="${esc(words)}" style="vertical-align:-3px;flex:none">` +
    `<title>${esc(words)}</title>` +
    `<circle cx="8" cy="8" r="${r}" fill="none" stroke="var(--line, #e1e3e8)" stroke-width="3"/>` +
    (p > 0 ? `<circle cx="8" cy="8" r="${r}" fill="none" stroke="${COLOUR[level]}" stroke-width="3" stroke-dasharray="${on} ${c.toFixed(2)}" transform="rotate(-90 8 8)"/>` : '') +
    `</svg>`
  )
}

/** `1M`, `200k`: a window size as the tooltip says it. Pure. */
function tokensWords(n) {
  if (!n) return ''
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

/** An agent's context ring, with its words for the tooltip; '' with no reading. */
function contextDonut(context, { warnAt = DEFAULT_WARN_AT, muted = 'mu' } = {}) {
  if (!context || context.pct === null) return ''
  const of = context.size ? ` of ${tokensWords(context.size)}` : ''
  return `<span class="ctx" style="display:inline-flex;align-items:center;gap:4px">${donutSvg(context.pct, { warnAt, label: `Context ${context.pct}%${of}` })}<span class="small ${muted}">${context.pct}%</span></span>`
}

/**
 * The agents on one spec, as the hub finds them (`agents.js`): a live
 * session standing in, or under, the spec's worktree. Gone sessions are left
 * out: their context is of a conversation nobody is having. Pure but for
 * nothing: `beatsRead` and `usageRead` are the folders, already read.
 *
 * WHAT WOULD FOOL THIS: the same as on the hub. A session building the spec
 * from the primary checkout reads as no agent, so its ring is missing, never
 * drawn on the wrong spec.
 */
function specAgents(worktree, beatsRead, usageRead, now = new Date()) {
  if (!worktree || !beatsRead || !beatsRead.ok) return []
  const { agentOf, within } = require('./agents.js')
  const agents = beatsRead.beats
    .map((b) => agentOf(b, now))
    .filter((a) => a && a.state !== 'gone' && within(a.cwd, worktree))
    .sort((x, y) => x.ageMs - y.ageMs)
  joinUsage({ agents }, usageRead, now)
  return agents
}

/**
 * What a spec page's header shows (decision 6): each agent's context ring,
 * always; a limit only once its window is at or over `warnAt`, with its
 * reset. Nothing at all when there is nothing to say: no agent with a
 * reading and no window near its limit. A cannot-tell limit draws nothing
 * here; the hub is where that is said. Pure.
 */
function specUsageHtml({ agents = [], limits = null, warnAt = DEFAULT_WARN_AT, now = new Date() } = {}) {
  const { sinceWords } = require('./page.js')
  const parts = []
  for (const a of agents) {
    if (!a.context) continue
    parts.push(`<span style="display:inline-flex;align-items:center;gap:4px"><span class="small muted">${esc(a.name || 'Agent')}</span>${contextDonut(a.context, { warnAt, muted: 'muted' })}</span>`)
  }
  if (limits && limits.state === 'ok') {
    for (const [label, w] of [['5h', limits.fiveHour], ['7d', limits.sevenDay]]) {
      if (!w || w.state !== 'ok' || w.pct < warnAt) continue
      const reset = w.resetsAt ? ` <span class="small muted">resets ${esc(sinceWords(w.resetsAt, now))}</span>` : ''
      parts.push(`<span style="display:inline-flex;align-items:center;gap:4px">${donutSvg(w.pct, { warnAt, label: `${label} limit ${w.pct}% used` })}<span class="small">${label} limit <strong>${w.pct}%</strong>${reset}</span></span>`)
    }
  }
  if (!parts.length) return ''
  return `<div class="spec-usage" role="group" aria-label="Context and limits" style="display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;padding:6px 16px">${parts.join('')}</div>`
}

module.exports = { STALE_MS, AMBER_AT, DEFAULT_WARN_AT, readUsage, contextFrom, limitsFrom, joinUsage, levelOf, donutSvg, contextDonut, tokensWords, specAgents, specUsageHtml }
