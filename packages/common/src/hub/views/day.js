'use strict'

/**
 * Day (feat-hub-control-surface phase 6), drawn to the Claude Design canvas
 * (`specs/…/feat-hub-control-surface/design/Day.dc.html`, `P-Day.dc.html`):
 * the two bookends of a working day, each ending in a standup to copy.
 *
 * - MORNING is `skitterspec todo --all-projects --json`: the last day you
 *   worked, what to pick up first, and per project where it was left, what
 *   it finished, what stands in its way and what is open now.
 * - EVENING is `skitterspec tada --all-projects --json`: what today landed,
 *   what was explored and not kept, and what is still in flight.
 * - TODAY SO FAR, on both tabs, is the board's running and done-today rows:
 *   what the old Day (the Today filter) drew, kept one block away.
 *
 * The tabs are links (`day?tab=morning|evening`), so they work with scripts
 * off. With no tab asked for, the time of day picks one (`defaultTab`).
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1). The canvas's
 * Fortnight tab (decision 3), its "about 5 minutes" estimate and its "Before
 * you close the lid" nudge (a wait on a person that is not parked) have no
 * signal behind them, so none is drawn. The standups are put together from
 * the digests' facts, not written: they name specs, never what a spec meant.
 *
 * A READ THAT FAILED IS "CANNOT TELL" FOR ITS HALF, never an empty day: a
 * digest that did not answer says so, with why, and the other tab and the
 * board's block still draw. A read still under way on first open says that.
 * A project that could not be read is listed as unreadable, with whatever
 * the last read had for it, never dropped.
 *
 * PURE: a model in, HTML out, every value escaped.
 */

const page = () => require('../page.js')
const frame = () => require('./frame.js')
const { blockedText } = require('../../tada/todo.js')
const { waitState } = require('../../env/resume.js')
const { localDate } = require('../state.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const chip = (text, cls = '') => `<span class="chip${cls ? ` ${cls}` : ''}">${esc(text)}</span>`

const TABS = ['morning', 'evening']
// The canvas draws Morning at 08:20 and Evening at 17:40. From 16:00 the
// reader is nearer the end of the day than its start, so the recap opens.
const EVENING_FROM_HOUR = 16

/** Which tab a request draws: the one asked for, else by the hour. Pure. */
function tabOf(asked, now = new Date()) {
  if (TABS.includes(asked)) return asked
  return now.getHours() >= EVENING_FROM_HOUR ? 'evening' : 'morning'
}

/** `a, b and c`; `a, b, c and 2 more` past `max`. Pure. */
function listWords(items, max = 4) {
  const xs = [...new Set(items.filter(Boolean))]
  if (!xs.length) return ''
  const shown = xs.length > max ? [...xs.slice(0, max), `${xs.length - max} more`] : xs
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/* ------------------------------------------------------------- the reads */

/**
 * One digest's read as the page draws it: `{ data, line }` for an answer,
 * `{ why }` for a read that failed or is still under way. `read` is what the
 * renderer joined (`model.day.todo` / `.tada`); absent is a page that does
 * not read the day at all (the relay). Pure.
 */
function readOf(read, now, what) {
  if (!read) return { why: `the ${what} is not read on this page` }
  if (read.pending) return { pending: true, why: `the ${what} is being read now. Across every project that can take a few minutes; this page shows it once it is in` }
  if (!read.ok) return { why: read.reason || `the ${what} could not be read` }
  if (!read.data || !Array.isArray(read.data.projects)) return { why: `the ${what} answered in a shape this page does not know` }
  const F = frame()
  const ago = F.agoWords(read.at, now)
  const line = `Read ${F.whenWords(read.at, now)}${ago ? `, ${ago} ago` : ''}.${read.refreshing ? ' Reading again.' : ''}`
  return { data: read.data, line }
}

/** The digest's projects, narrowed to the filter. Pure. */
const projectsOf = (data, project) => (data.projects || []).filter((p) => p && typeof p.name === 'string' && (!project || p.name === project))

/**
 * Every project that could not be read, by name, with why: the board's
 * cannot-tell (already filtered), and the digest's own (`unscoped`, and a
 * `cannot tell: <name> — …` note). Pure.
 */
function unreadableOf(model, data, project) {
  const out = new Map()
  for (const c of model.cannotTell || []) if (c && c.project) out.set(c.project, c.reason || 'it could not be read')
  for (const u of (data && data.unscoped) || []) if (u && u.name && (!project || u.name === project) && !out.has(u.name)) out.set(u.name, u.reason || 'it could not be read')
  for (const n of (data && data.notes) || []) {
    const m = /^cannot tell: (.+?) — (.+)$/.exec(String(n))
    if (m && (!project || m[1] === project) && !out.has(m[1])) out.set(m[1], m[2])
  }
  return out
}

/** The board's rows for one project, as the canvas's "Open:" line. Pure. */
function openLine(model, name) {
  if (!model.ok) return ''
  const g = model.groups || {}
  const n = (k, f = () => true) => (g[k] || []).filter((r) => r.project === name && f(r)).length
  const parts = [
    [n('running') + n('inProgress'), 'in progress'],
    [n('parked'), 'parked'],
    [n('backlog', (r) => r.verb !== 'blocked'), 'ready'],
  ].filter(([k]) => k > 0).map(([k, w]) => `${k} ${w}`)
  return parts.length ? `Open: ${parts.join(' · ')}` : ''
}

const needsOf = (model, name) => ((model.groups || {}).needsYou || []).filter((r) => !name || r.project === name).length

/** A project's card head: its name, and how many need you now (the board's). */
function headOf(model, name, unreadable) {
  const n = model.ok ? needsOf(model, name) : 0
  const tag = unreadable ? chip('cannot tell', 'unk') : n ? chip(`${n} need${n === 1 ? 's' : ''} you`, 'needs') : ''
  return `<div class="f"><span class="kh grow">${esc(name)}</span>${tag}</div>`
}

/** An unreadable project: why, and that what is shown is the last read. */
function unreadableNote(why, shown) {
  return `<span class="sm mu">Cannot tell: ${esc(why)}.${shown ? ' This is what was last read, not what is true now.' : ' Nothing is shown for it rather than a guess.'}</span>`
}

/** Unreadable projects the digest has nothing for: one dashed card each. */
function unreadableCards(model, unread, drawn) {
  return [...unread]
    .filter(([name]) => !drawn.has(name))
    .map(([name, why]) => `<div class="card unk" data-day-project="${esc(name)}" data-unreadable>${headOf(model, name, true)}${unreadableNote(why, false)}</div>`)
    .join('')
}

/* ------------------------------------------------------------ the standup */

/**
 * A standup, three lines, as a `<pre>` with Copy (`commandHtml`: the button
 * is hidden until the copy script shows it, so with scripts off it is a
 * plain `<pre>`). A half that cannot be told says so, and offers no copy.
 */
function standupHtml(lines, why = null) {
  const body = why
    ? `<div class="card unk"><h3>Standup</h3><p class="sm mu">Cannot tell: ${esc(why)}.</p></div>`
    : page().commandHtml(lines.join('\n'), 'Standup')
  return `<section class="stack g8 stand" aria-label="Standup">${body}</section>`
}

/* --------------------------------------------------------- today so far */

/** The old Day's content: what is running now and what finished today, from the board. */
function todaySoFar(model) {
  if (!model.ok) return `<section class="card unk" aria-label="Today so far"><h3>Today so far</h3><span class="sm mu">Cannot tell: ${esc(model.reason || 'the board could not be read')}.</span></section>`
  const P = page()
  const g = model.groups || {}
  const link = (r) => `<a href="${esc(P.specHref(r))}">${esc(r.spec)}</a> ${chip(P.badgeOf(r))}`
  const running = (g.running || []).map((r) => `<li class="sm">${link(r)}${r.text ? ` <span class="mu">${esc(r.text)}</span>` : ''}</li>`)
  const done = (g.done || []).map((r) => `<li class="sm">${link(r)} <span class="${/cancel/i.test(r.sentence || r.text || '') ? 'mu' : 't-done'}">${esc(r.sentence || r.text || 'Finished today.')}</span></li>`)
  return (
    `<section class="card" aria-label="Today so far" data-day="today"><h3>Today so far</h3>` +
    `<span class="sm mu">Running now</span>${running.length ? `<ul class="stack g4">${running.join('')}</ul>` : '<span class="sm">Nothing running.</span>'}` +
    `<span class="sm mu">Done today</span>${done.length ? `<ul class="stack g4">${done.join('')}</ul>` : '<span class="sm">Nothing finished yet today.</span>'}</section>`
  )
}

/* --------------------------------------------------------------- morning */

/** What to pick up first: what needs you, else a wait that is due, else the first spec in flight. */
function pickUpFirst(model, projects, project, now) {
  const n = model.ok ? needsOf(model, null) : 0
  if (n) {
    const href = frame().viewHref('needs', project)
    return { text: `Clear the ${n === 1 ? 'one' : n} that need${n === 1 ? 's' : ''} you, oldest first.`, action: `<a class="btn pri" href="${esc(href)}">Open Needs you · ${n}</a>` }
  }
  for (const p of projects) {
    const due = (p.blocked || []).find((b) => b && b.kind === 'parked' && waitState(b, localDate(now)) === 'due')
    if (due) return { text: `${due.spec}'s wait is due: ${due.text}. Resume it with /spec-resume ${due.spec}.`, action: '' }
  }
  for (const p of projects) {
    const g = (p.groups || []).find((x) => x && x.spec && x.inFlight)
    if (g) return { text: `${g.spec} in ${p.name}${g.inFlight.next ? `: next, ${g.inFlight.next}` : `, ${g.inFlight.detail || 'in flight'}`}.`, action: '' }
  }
  if (!model.ok) return { text: 'Cannot tell what needs you: the board could not be read.', action: '' }
  return { text: 'Nothing needs you and nothing was left in flight. Start something from Waiting.', action: '<a class="btn" href="waiting">Waiting</a>' }
}

function morningProject(p, model, unread, now) {
  const lines = []
  for (const g of p.groups || []) {
    const name = g.spec || `${g.branch || 'no branch'} (no spec)`
    const next = g.inFlight && g.inFlight.next ? ` Next: ${g.inFlight.next}` : ''
    if (g.left) lines.push(`${name}: left at ${g.left}.${next}`)
    else if (g.inFlight) lines.push(`${name}: ${g.inFlight.detail || 'in flight'}.${next}`)
    else lines.push(`${name}.`)
  }
  if ((p.finished || []).length) lines.push(`Finished ${listWords(p.finished, 6)}.`)
  const blocked = (p.blocked || []).map((b) => blockedText(b, now))
  const t = p.today || {}
  const today = t.commits || t.moves ? `Today so far: ${[t.commits && plural(t.commits, 'commit'), t.moves && plural(t.moves, 'move')].filter(Boolean).join(', ')}.` : ''
  const open = openLine(model, p.name)
  const why = unread.get(p.name)
  return (
    `<div class="card${why ? ' unk' : ''}" data-day-project="${esc(p.name)}"${why ? ' data-unreadable' : ''}>${headOf(model, p.name, Boolean(why))}` +
    (lines.length ? `<span class="sm">${lines.map(esc).join('<br>')}</span>` : '<span class="sm mu">Quiet: nothing left in flight.</span>') +
    blocked.map((b) => `<span class="sm t-wait">Blocked: ${esc(b)}</span>`).join('') +
    (p.ideas ? `<span class="sm mu">${esc(plural(p.ideas, 'idea'))} waiting.</span>` : '') +
    (today ? `<span class="sm mu">${esc(today)}</span>` : '') +
    (open ? `<span class="sm mu">${esc(open)}</span>` : '') +
    (why ? unreadableNote(why, true) : '') +
    `</div>`
  )
}

/** The morning standup, from the to-do's facts: the last day, today, and what blocks. Pure. */
function morningStandup(data, projects, model, now) {
  const day = data.leftOff ? data.leftOff.label || data.leftOff.day : null
  const finished = projects.flatMap((p) => p.finished || [])
  const worked = projects.flatMap((p) => (p.groups || []).filter((g) => g.spec && g.left).map((g) => g.spec)).filter((s) => !finished.includes(s))
  const last = day
    ? `${day}: ${[finished.length && `finished ${listWords(finished)}`, worked.length && `worked on ${listWords(worked)}`].filter(Boolean).join('; ') || 'nothing landed'}.`
    : `Last ${data.lookbackDays || 14} days: nothing recorded.`
  const n = model.ok ? needsOf(model, null) : 0
  const ahead = projects.flatMap((p) => (p.groups || []).filter((g) => g.spec && g.inFlight).map((g) => g.spec))
  const today = `Today: ${[n && `clear the ${n} that need${n === 1 ? 's' : ''} me`, ahead.length && `carry on ${listWords(ahead)}`].filter(Boolean).join(', then ') || 'nothing carried over'}.`
  const blocks = projects.flatMap((p) => (p.blocked || []).map((b) => (b.kind === 'parked' ? `${b.spec} on ${b.text}` : b.kind === 'gate' ? `${b.spec} on a verdict` : `${b.spec} on a review`)))
  const blocked = `Blocked: ${blocks.length ? listWords(blocks, 3) : 'nothing'}.`
  return [last, today, blocked]
}

function morningTab(model, { now, project }) {
  const r = readOf(model.day && model.day.todo, now, 'morning')
  const unread = unreadableOf(model, r.data, project)
  if (!r.data) {
    const pending = r.pending ? ' data-pending' : ''
    return {
      sub: '',
      body:
        `<section class="col stack g12" aria-label="Morning"${pending}><div class="hd">Morning · where you left off</div>` +
        `<div class="card unk" data-day-read="failed"><span class="sm mu">Cannot tell: ${esc(r.why)}. This says nothing about where you left off.</span></div>` +
        unreadableCards(model, unread, new Set()) + todaySoFar(model) + standupHtml([], `the morning was not read`) + `</section>`,
    }
  }
  const projects = projectsOf(r.data, project)
  const first = pickUpFirst(model, projects, project, now)
  const drawn = new Set(projects.map((p) => p.name))
  const cards = projects.map((p) => morningProject(p, model, unread, now)).join('')
  const empty = !projects.length ? `<p class="sm mu">Nothing in the last ${esc(r.data.lookbackDays || 14)} days${project ? ` in ${esc(project)}` : ''}.</p>` : ''
  const day = r.data.leftOff ? r.data.leftOff.label || r.data.leftOff.day : null
  return {
    sub: day ? `your last working day was ${day}` : `nothing in the last ${r.data.lookbackDays || 14} days`,
    body:
      `<section class="col stack g12" aria-label="Morning"><div class="hd">Morning · where you left off</div>` +
      `<div class="card sunk" data-day="first"><h3>Pick up first</h3><p class="sm">${esc(first.text)}</p>${first.action ? `<div class="f fw">${first.action}</div>` : ''}</div>` +
      cards + empty + unreadableCards(model, unread, drawn) + todaySoFar(model) +
      `<p class="cap mu rl">${esc(r.line)}</p>` +
      standupHtml(morningStandup(r.data, projects, model, now)) +
      `</section>`,
  }
}

/* --------------------------------------------------------------- evening */

const EVENT_WORD = { completed: 'completed', started: 'started', written: 'written', 'phase-done': null, cancelled: 'cancelled' }

/**
 * One project's day, sorted: what landed (completions, phases, tags,
 * commits), what was explored and not kept (cancelled, or sessions with
 * nothing committed and nothing in flight), and what is in flight. Pure.
 */
function eveningOf(p) {
  const landed = []
  const done = []
  const explored = []
  const inFlight = []
  for (const g of p.groups || []) {
    const name = g.spec || `${g.branch || 'no branch'}`
    const evs = g.events || []
    const said = []
    for (const e of evs) {
      if (e.kind === 'cancelled') explored.push(`${name} cancelled`)
      else if (e.kind === 'phase-done') said.push(`phase ${e.phase} done`)
      else if (EVENT_WORD[e.kind]) said.push(EVENT_WORD[e.kind])
    }
    for (const w of g.wins || []) if (/ cut$/.test(w.what || '')) said.push(w.what)
    const commits = (g.commits || []).length
    if (commits) said.push(plural(commits, 'commit'))
    if (said.length) landed.push(`${name} ${said.join(' · ')}`)
    // The standup names what moved, not how many commits it took.
    const moved = said.filter((w) => !/^\d+ commits?$/.test(w))
    if (moved.length) done.push(`${name} ${moved.join(', ')}`)
    else if (commits) done.push(`${name} (${plural(commits, 'commit')})`)
    else if (!g.inFlight && !evs.length && (g.sessions || []).length) explored.push(`${name}: ${plural(g.sessions.length, 'session')}, nothing committed`)
    if (g.inFlight) inFlight.push({ spec: name, detail: g.inFlight.detail || '', next: g.inFlight.next || null })
  }
  return { landed, done, explored, inFlight }
}

/** The evening standup: done, in flight, next. Pure. */
function eveningStandup(days) {
  const done = days.flatMap((d) => d.done)
  const flight = days.flatMap((d) => d.inFlight.map((f) => f.spec))
  const next = days.flatMap((d) => d.inFlight.filter((f) => f.next).map((f) => `${f.spec}, ${f.next}`))
  return [
    `Done: ${done.length ? listWords(done, 4) : 'nothing landed'}.`,
    `In flight: ${flight.length ? listWords(flight) : 'nothing'}.`,
    `Next: ${next.length ? next[0] : flight.length ? `carry on ${flight[0]}` : 'nothing carried over'}.`,
  ]
}

function eveningTab(model, { now, project }) {
  const r = readOf(model.day && model.day.tada, now, 'evening')
  const unread = unreadableOf(model, r.data, project)
  if (!r.data) {
    const pending = r.pending ? ' data-pending' : ''
    return {
      sub: '',
      body:
        `<section class="col stack g12" aria-label="Evening"${pending}><div class="hd">Evening · what today came to</div>` +
        `<div class="card unk" data-day-read="failed"><span class="sm mu">Cannot tell: ${esc(r.why)}. This says nothing about what today came to.</span></div>` +
        unreadableCards(model, unread, new Set()) + todaySoFar(model) + standupHtml([], 'the evening was not read') + `</section>`,
    }
  }
  const projects = projectsOf(r.data, project)
  const days = projects.map((p) => ({ name: p.name, ...eveningOf(p) }))
  const lines = (pick) => days.filter((d) => d[pick].length).map((d) => `<p class="sm" data-day-project="${esc(d.name)}">${esc(d.name)} · ${esc(d[pick].join(' · '))}</p>`).join('')
  const landed = lines('landed')
  const explored = lines('explored')
  const flights = days.flatMap((d) => d.inFlight.map((f) => ({ ...f, project: d.name })))
  const inFlightHtml = flights.length
    ? `<p class="sm">${esc(`${plural(flights.length, 'spec')} in flight across ${plural(new Set(flights.map((f) => f.project)).size, 'project')}.`)}</p>` +
      flights.map((f) => `<p class="sm">${esc(f.project)} · ${esc(f.spec)}${f.detail ? ` <span class="mu">${esc(f.detail)}</span>` : ''}${f.next ? ` <span class="mu">· next: ${esc(f.next)}</span>` : ''}</p>`).join('')
    : '<p class="sm mu">Nothing in flight.</p>'
  // A project the board could not read, but the digest has: drawn as last read.
  const drawn = new Set(projects.map((p) => p.name))
  const stale = [...unread].filter(([name]) => drawn.has(name)).map(([name, why]) => `<div class="card unk" data-day-project="${esc(name)}" data-unreadable>${headOf(model, name, true)}${unreadableNote(why, true)}</div>`).join('')
  const label = r.data.window && r.data.window.label ? r.data.window.label : 'today'
  return {
    sub: '',
    body:
      `<section class="col stack g12" aria-label="Evening"><div class="hd">Evening · what ${esc(label)} came to</div>` +
      `<div class="card" data-day="landed"><h3 class="t-done">Landed</h3>${landed || '<p class="sm mu">Nothing landed.</p>'}</div>` +
      `<div class="card" data-day="explored"><h3>Explored, not kept</h3>${explored || '<p class="sm mu">Nothing.</p>'}</div>` +
      `<div class="card" data-day="flight"><h3>Still in flight</h3>${inFlightHtml}</div>` +
      stale + unreadableCards(model, unread, drawn) + todaySoFar(model) +
      `<p class="cap mu rl">${esc(r.line)}</p>` +
      standupHtml(eveningStandup(days)) +
      `</section>`,
  }
}

/* ------------------------------------------------------------------ view */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The tab links: Morning and Evening, each keeping the project filter. */
function tabsHtml(tab, project) {
  const q = project ? `&project=${encodeURIComponent(project)}` : ''
  const link = (key, label) =>
    `<a class="btn${tab === key ? ' pri" aria-current="page' : ''}" href="${esc(`day?tab=${key}${q}`)}" data-tab="${key}">${label}</a>`
  return `<nav class="f seg" aria-label="Which bookend">${link('morning', 'Morning')}${link('evening', 'Evening')}</nav>`
}

/**
 * Day: `{ cls, cols, body }` for `renderHubPage`. `tab` is the one asked for
 * (`?tab=`), or null for the time of day's.
 */
function dayPlace(model, { tab = null, now = new Date(), project = null } = {}) {
  const t = tabOf(tab, now)
  const shape = t === 'evening' ? eveningTab(model, { now, project }) : morningTab(model, { now, project })
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const when = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}, ${hm}${shape.sub ? ` · ${shape.sub}` : ''}`
  const body =
    `<section class="pane dv" data-tab="${t}"><div class="f fw"><h1 class="vt">Day</h1>${tabsHtml(t, project)}<span class="mu sm13">${esc(when)}</span></div>` +
    `<div class="dgrid">${shape.body}</div></section>`
  return { cls: 'app list day', cols: 'minmax(0,1fr)', body }
}

module.exports = { dayPlace, tabOf, eveningOf, morningStandup, eveningStandup, listWords, TABS, EVENING_FROM_HOUR }
