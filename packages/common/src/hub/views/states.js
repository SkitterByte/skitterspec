'use strict'

/**
 * Every state a screen can be in (feat-hub-control-surface phase 7), drawn
 * to the canvas's States board (`design/States.dc.html`) and shared by every
 * view, so the same absence reads the same everywhere:
 *
 *   proven empty      nothing needs you, every project read, and when: you
 *                     can close the page
 *   first read        the board has not been read once since the hub
 *                     started: nothing is counted, so nothing says 0
 *   lost feed         the live client's banner (server-drawn, hidden, shown
 *                     by `live.js`): what was true and when, and after two
 *                     minutes the restart command
 *   one unreadable    "N need you, and <project> cannot be read, so there
 *                     may be more", a dashed row, and "N+" on the tab
 *   board unreadable  one banner, no empty groups
 *   relay, asleep     a machine past its heartbeats: its rows greyed as last
 *                     read, and answers queued until it is back
 *   usage unreadable  dashed, empty bars and "cannot tell · last read", never
 *                     a 0% bar
 *
 * THREE ANSWERS, NOT TWO. Each state says yes, no or cannot tell, and an
 * absence is only drawn as "none" once the read that would have seen it is
 * known to have happened (`.claude/rules/negative-checks.md`).
 *
 * WHAT THE HUB CANNOT PROVE, AND SO DOES NOT DRAW: the canvas's "still
 * reading 2 of 5 projects" needs a read per project, and the board is one
 * read of every project at once. Until it is in, every project is reading;
 * after it, every project answered or is a cannot-tell.
 *
 * PURE: a model in, HTML out, every value escaped.
 */

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const frame = () => require('./frame.js')
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

// The real commands, never placeholders (`skitterspec <up|down|restart>`).
const RESTART = 'skitterspec restart'
const START = 'skitterspec up'
// How long a dropped feed is "reconnecting" before the banner adds the
// restart command (the States board's "after 2 minutes").
const FEED_RESTART_MS = 2 * 60 * 1000

/** A command with its Copy button, as every hub page draws one. */
const commandHtml = (text) => require('../page.js').commandHtml(text)

/** `hh:mm:ss`, '' when it cannot be told. Pure. */
function clockWords(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}

/* ---------------------------------------------------------- the count */

/**
 * What the Needs you count may say: the number, `N+` where a project could
 * not be read (there may be more), `?` where the board itself was not read
 * (the count is not known). `title` is the tab's. It is never `0` unless
 * every project was read and none needs you, and then it is no number at
 * all. Pure.
 */
function countOf(model, n) {
  if (!model || !model.ok) return { text: '?', title: '? Hub', known: false, plus: false }
  const plus = (model.cannotTell || []).length > 0
  if (plus) return { text: `${n}+`, title: `(${n}+) Hub`, known: true, plus }
  return { text: n ? String(n) : '', title: n ? `(${n}) Hub` : 'Hub', known: true, plus }
}

/* ------------------------------------------------------ proven empty */

/**
 * What a proven-empty view adds to "Nothing needs you": who is working (when
 * the heartbeats were read), the last self-test where it passed, and that
 * the page can be closed. Only said when every project was read. Pure.
 */
function provenHtml(model, { now = new Date() } = {}) {
  const lines = []
  if (Array.isArray(model.agents) && !model.agentsUnreadable) {
    const working = model.agents.filter((a) => a && a.state === 'working').length
    const queued = Object.values(model.hosts || {}).reduce((k, h) => k + Object.values((h && h.sessions) || {}).filter((s) => s && s.state === 'queued').length, 0)
    const w = working === 1 ? '1 agent is working' : `${working} agents are working`
    lines.push(queued ? `${w} and ${queued} ${queued === 1 ? 'is' : 'are'} queued.` : `${w}.`)
  }
  if (model.canary && model.canary.ok && model.canary.at) lines.push(`Self-test passed ${frame().whenWords(model.canary.at, now)}.`)
  // A source that could not be read may hold a need: then it is not closed.
  if (!model.agentsUnreadable && !model.checksUnreadable) lines.push('You can close this.')
  if (!lines.length) return ''
  return `<p class="mu" data-proven>${esc(lines.join(' '))}</p>`
}

/* ------------------------------------------------------ partial reads */

/** `gamma`, `gamma and mobile`, `3 projects`. Pure. */
function whoWords(list) {
  const names = [...new Set((list || []).map((c) => c && c.project).filter(Boolean))]
  if (names.length <= 2) return names.join(' and ')
  return `${names.length} projects`
}

/**
 * The queue's heading while a project could not be read: what was found,
 * and that there may be more. Never "Nothing needs you". Pure.
 */
function partialWords(n, cannotTell) {
  const who = whoWords(cannotTell)
  const found = n ? `${n} need${n === 1 ? 's' : ''} you` : 'None found'
  return `${found}, and ${who} cannot be read, so there may be more`
}

/**
 * A project that could not be read, as a dashed row: its name, why, and that
 * nothing from it is counted or drawn as empty. One per project, at the end
 * of the list it would have been in.
 */
function cannotTellHtml(list) {
  return (list || [])
    .map(
      (c) =>
        `<section class="state unk" style="max-width:560px" data-cannot-tell="${esc(c.project)}"><h2>${esc(c.project)} could not be read</h2>` +
        `<p class="mu">${esc(cap(c.reason))}. There is no telling what is in flight there.</p>` +
        `<p class="sm13 mu"><span class="chip unk">cannot tell</span> Nothing from it is counted, and none of it is drawn as empty. <a href="system">System</a></p></section>`,
    )
    .join('')
}

/* --------------------------------------------- the board, not read */

/**
 * The board as one banner, in place of every group: still being read for
 * the first time, or could not be read. No group is drawn empty under it,
 * since an empty group would say nothing is there. `href` is Try again.
 */
function boardUnreadHtml(model, { href = './', projects = null } = {}) {
  if (model && model.pending) return pendingHtml(model, { href, projects })
  return (
    `<section class="state" style="max-width:560px" data-board="unread"><h2>The board could not be read</h2><p class="mu">${esc(cap((model && model.reason) || ''))}. This says nothing about what is in flight.</p>` +
    `<p class="sm13 mu">Agents that were running are probably still running: they do not depend on this page. If it keeps failing, restart the services:</p>${commandHtml(RESTART)}` +
    `<div><a class="b" href="${esc(href)}">Try again</a></div></section>`
  )
}

/**
 * The first read since the hub started, still under way. Nothing is counted
 * yet, so the page says that, not 0. `projects`, where known, are the
 * projects being read; each is reading, since one read covers them all.
 */
function pendingHtml(model, { href = './', projects = null } = {}) {
  const names = Array.isArray(projects) ? projects.filter(Boolean) : []
  const list = names.length
    ? `<div class="stack g4 sm13">${names.map((p) => `<div class="f"><span class="dot unk"></span><span class="grow">${esc(p)}</span><span class="mu">reading…</span></div>`).join('')}</div>`
    : ''
  return (
    `<section class="state unk" style="max-width:560px" data-board="reading"><h2>Reading every project</h2>` +
    `<p class="mu">This is the first read since the hub started, and it can take a minute. Nothing is counted yet, so nothing here says 0.</p>${list}` +
    `<p class="sm13 mu">Rows appear as soon as the read is in; this page updates itself. Without scripts, <a href="${esc(href)}">read again</a>.</p></section>`
  )
}

/* --------------------------------------------------- the lost feed */

/**
 * The lost-feed banner, drawn hidden. The live client (`live.js`) shows it
 * when the event stream drops, keeps its age current, and adds the restart
 * command (`data-restart`) once the feed has been gone `FEED_RESTART_MS`, or
 * the start command (`data-start`) once the hub itself stops answering, each
 * with its Copy button. With scripts off it is never shown: such a page has no feed to
 * lose, and says when it was read instead (`noscriptHtml`).
 */
function feedBannerHtml(model, { now = new Date() } = {}) {
  const at = clockWords((model && model.readAt) || now.toISOString())
  return (
    `<div class="feed stack g8" data-feed-banner data-restart="${esc(RESTART)}" data-start="${esc(START)}" role="status" hidden>` +
    `<p class="say wait"><span data-feed-say>The live feed dropped.</span> What you see was last read at <span data-feed-at>${esc(at)}</span>. Reconnecting…</p>` +
    `<div class="stack g4" data-feed-restart hidden><p class="sm13">Still no feed. Restart the services:</p></div>` +
    `<div class="stack g4" data-feed-down hidden><p class="sm13">The hub is not answering, so nothing on this page is current. Agents that were running are probably still running: they do not depend on this page. Start it again:</p></div>` +
    `</div>`
  )
}

/** Scripts off: the page does not update itself, and says when it was read. */
function noscriptHtml(model, { here = './' } = {}) {
  const at = clockWords(model && model.readAt)
  const when = at ? ` It was read at ${esc(at)}.` : ''
  return `<noscript><p class="say unk" data-noscript>This page does not update itself here.${when} <a href="${esc(here)}">Read again</a></p></noscript>`
}

/* ------------------------------------------- the relay, a machine away */

/**
 * On the relay (`relay/src/render.js`): each machine past its heartbeats.
 * Its rows stay, greyed, as last read; an answer given now is queued and
 * delivers when it is back. The relay cannot tell off from asleep from
 * unreachable, so it says none of them. Pure.
 */
function awayHtml(model, { now = new Date() } = {}) {
  const away = ((model && model.relayMachines) || []).filter((m) => m && m.stale)
  if (!away.length) return ''
  const rows = Object.values((model && model.groups) || {}).flat()
  return away
    .map((m) => {
      const queued = rows.filter((r) => r && r.machineId === m.id && r.sent && r.sent.queued).length
      const since = m.seenAt ? ` since ${frame().whenWords(m.seenAt, now)}` : ''
      const q = queued ? ` ${queued === 1 ? '1 answer is' : `${queued} answers are`} queued for it.` : ''
      return `<p class="say wait" data-away="${esc(m.id)}">${esc(m.label)} has not been seen${esc(since)}: off, asleep or unreachable, the relay cannot tell which. Its rows are shown greyed, as last read. Answers you give now are queued and deliver when it is back.${esc(q)}</p>`
    })
    .join('')
}

/** What sits above every view's main: the relay's away banners. '' when nothing is. */
function bannersHtml(model, { now = new Date() } = {}) {
  const away = awayHtml(model, { now })
  return away ? `<div class="banners stack g8" data-banners>${away}</div>` : ''
}

/* --------------------------------------------------------- usage */

/**
 * One plan-limit window as a full-width bar. A reading draws its bar and
 * its reset; no reading draws a dashed, empty bar and "cannot tell · last
 * read <time>", never a bar at 0%. Pure.
 */
function usageBarHtml(label, limits, w, { now = new Date() } = {}) {
  const F = frame()
  const head = (right) => `<div class="f"><span class="kh grow">${esc(label)} window</span><span class="sm">${right}</span></div>`
  if (limits && limits.state === 'ok' && w && w.state === 'ok') {
    const reset = w.resetsAt ? ` · resets ${esc(F.whenWords(w.resetsAt, now))}` : ''
    return `<div class="stack g4" data-usage="${esc(label)}">${head(`<strong>${w.pct}%</strong> used${reset}`)}<span class="bar wide${w.pct >= require('../usage.js').AMBER_AT ? ' hot' : ''}"><i style="width:${w.pct}%"></i></span></div>`
  }
  const at = limits && limits.at ? F.whenWords(limits.at, now) : ''
  const why = !limits
    ? 'no usage reading'
    : limits.state !== 'ok'
      ? limits.why
      : w && w.state === 'reset'
        ? `the window reset at ${F.whenWords(w.resetsAt, now)}, and nothing has reported since`
        : 'this window was not reported'
  return (
    `<div class="stack g4" data-usage="${esc(label)}" data-cannot-tell>${head(`Cannot tell · ${at ? `last read ${esc(at)}` : 'never read'}`)}` +
    `<span class="bar wide unk" role="img" aria-label="${esc(label)}: cannot tell"><i></i></span><span class="cap mu">${esc(cap(why))}.</span></div>`
  )
}

module.exports = {
  RESTART,
  START,
  FEED_RESTART_MS,
  clockWords,
  countOf,
  provenHtml,
  whoWords,
  partialWords,
  cannotTellHtml,
  boardUnreadHtml,
  pendingHtml,
  feedBannerHtml,
  noscriptHtml,
  awayHtml,
  bannersHtml,
  usageBarHtml,
}
