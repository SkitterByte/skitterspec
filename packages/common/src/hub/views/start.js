'use strict'

/**
 * Start work and New idea (feat-hub-control-surface phase 5), drawn to the
 * Claude Design canvas (`specs/…/feat-hub-control-surface/design/Start.dc.html`):
 * two panels that open over any view.
 *
 * SERVER-RENDERED AND SCRIPT-FREE. A panel is the view's own address with
 * `?panel=start` (and `&spec=<project>/<spec>`) or `?panel=idea` (and
 * `&to=<project>`); the frame's buttons and the `s` / `i` keys are links to
 * it, and Close is a link back. It sits outside `<main>`, so a live swap of
 * the view never takes a half-typed idea with it.
 *
 * - START WORK sends the existing `start` verb through the existing drive
 *   route (`_drive/<project>`), with its run flags as the verb takes them
 *   (`host/verbs.js`): Autonomous is `--auto` and its ending (`pause`,
 *   `push`, `pr`), Supervised is neither. It says whether the project's
 *   runner has a free slot or the start will queue (its host's own record),
 *   and warns when the 5-hour window is over 80% used (`model.limits`). A
 *   refusal is the host's own words, and says nothing started.
 * - HAND TO A TERMINAL is the existing assign (`_assign/<project>`): each of
 *   that project's tabs, idle and listening (the only ones it can wake),
 *   busy, or not listening with the line to type in it yourself.
 * - NEW IDEA is one line and a project picker, posted to `_idea/<project>`,
 *   which the project's host turns into `skitterspec idea add`. "Save and
 *   turn into a spec" then sends the existing `spec` verb on the new id.
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1): no "Start at 13:40"
 * (decision 3 leaves scheduled starts out), no "you read the spec on Friday".
 *
 * PURE: a model in, HTML out, every value escaped.
 */

const page = () => require('../page.js')
const frame = () => require('./frame.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const enc = encodeURIComponent

// Over this, a start is warned: a run may stop part-way at the limit.
const FIVE_HOUR_WARN_PCT = 80

/** `here` with a panel's query added: `?panel=<kind>&spec=…&to=…`. Pure. */
function panelHref(here, kind, { spec = null, to = null } = {}) {
  const base = String(here || './')
  const q = [`panel=${enc(kind)}`, spec ? `spec=${enc(spec)}` : '', to ? `to=${enc(to)}` : ''].filter(Boolean).join('&')
  return `${base}${base.includes('?') ? '&' : '?'}${q}`
}

/** `here` with any panel query taken off: where Close goes. Pure. */
function closeHref(here) {
  return String(here || './')
}

/**
 * A project's runner, from its host's own record (`model.hosts`): `{ kind:
 * 'free', free, max, using }`, `{ kind: 'full', max, using, queued }`,
 * `{ kind: 'off' }` (no host running yet: the start starts it), or null
 * where the page holds no host reading for the project. Pure.
 *
 * WHAT WOULD FOOL THIS: a host's slots are counted from its sessions working
 * now, as Needs you's rail counts them; a session that finished a moment ago
 * may still read as working until the next page.
 */
function slotOf(model, project) {
  const h = model && model.hosts ? model.hosts[project] : null
  if (!h) return null
  if (!h.running) return { kind: 'off' }
  if (!Number.isInteger(h.maxSessions)) return null
  const sessions = Object.values(h.sessions || {})
  const using = sessions.filter((s) => s.state === 'working').length
  const queued = sessions.filter((s) => s.state === 'queued').length
  if (using < h.maxSessions && !queued) return { kind: 'free', free: h.maxSessions - using, max: h.maxSessions, using }
  return { kind: 'full', max: h.maxSessions, using, queued }
}

/** The 5-hour window as `{ pct, reset }`, or null where it cannot be told. Pure. */
function fiveHourOf(model, now) {
  const l = model && model.limits
  const w = l && l.state === 'ok' ? l.fiveHour : null
  if (!w || w.state !== 'ok' || !Number.isFinite(w.pct)) return null
  return { pct: w.pct, reset: w.resetsAt ? frame().whenWords(w.resetsAt, now) : '' }
}

/** The slot sentence and the limit sentence, each `{ cls, text }`. Pure. */
function startNotes(model, project, now) {
  const notes = []
  const s = slotOf(model, project)
  if (!s) notes.push({ cls: 'info', text: `Cannot tell whether ${project} has a free slot: this page holds no reading of its runner.` })
  else if (s.kind === 'off') notes.push({ cls: 'info', text: `${project}'s runner is not running yet. Starting starts it, then the session.` })
  else if (s.kind === 'free') notes.push({ cls: 'info', text: `${project} has ${s.free} free slot${s.free === 1 ? '' : 's'} of ${s.max}, so it starts at once.` })
  else notes.push({ cls: 'wait', text: `All ${s.max} of ${project}'s slots are in use, so it will queue${s.queued ? `, ${ordinal(s.queued + 1)} in line` : ''}. It starts when a slot frees.` })
  const w = fiveHourOf(model, now)
  if (!w) notes.push({ cls: 'info', text: 'The 5-hour window: cannot tell how much is used.' })
  else if (w.pct > FIVE_HOUR_WARN_PCT) notes.push({ cls: 'wait', text: `The 5-hour window is ${w.pct}% used${w.reset ? ` and resets at ${w.reset}` : ''}. A run started now may stop part-way at the limit.` })
  else notes.push({ cls: 'info', text: `The 5-hour window is ${w.pct}% used${w.reset ? ` and resets at ${w.reset}` : ''}.` })
  return notes
}

const ordinal = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`

const sayHtml = (n) => `<div class="say ${n.cls}">${esc(n.text)}</div>`

/* ------------------------------------------------------------ start work */

const ENDINGS = Object.freeze([
  ['pause', 'Pause'],
  ['push', 'Push the branch'],
  ['pr', 'Open a pull request'],
])

/** The rows Start work can start: ready, not started. Pure. */
function startable(model) {
  return ((model.groups && model.groups.backlog) || []).filter((r) => r.verb !== 'blocked' && r.repo)
}

function refusedHtml(project, why, r) {
  const open = r ? `<a class="btn" href="${esc(page().specHref(r))}">Open ${esc(r.spec)}</a>` : ''
  return (
    `<div class="say fail" data-refused>${esc(project)} said: “${esc(why)}”</div>` +
    `<div class="f fw">${open}<span class="cap mu">Nothing was started. The hub passes actions on; each project's runner checks them and can refuse.</span></div>`
  )
}

/** The form that starts one spec, with its run flags. */
function startFormHtml(r, model, { here, refusal = null, now }) {
  const notes = startNotes(model, r.project, now).map(sayHtml).join('')
  // From the panel, a refusal comes back drawn in it (`server.js` driveIt).
  const action = `${r.drive.action}?panel=start&spec=${enc(`${r.project}/${r.spec}`)}`
  const ending = ENDINGS.map(([v, label], i) => `<label class="opt sm"><input type="radio" name="then" value="${v}"${i === 0 ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('')
  return (
    `<form method="post" action="${esc(action)}" class="stack g8" data-start="${esc(`${r.project}/${r.spec}`)}">` +
    `<input type="hidden" name="target" value="${esc(r.spec)}"><input type="hidden" name="verb" value="start">` +
    `<fieldset class="stack g4"><legend class="sm kh">How much do you want to review?</legend>` +
    `<label class="opt"><input type="radio" name="mode" value="auto" checked><span><span class="kh">Autonomous</span><br><span class="sm">It builds every phase and commits each one. You review once, at the end. It stops for red tests, a blocking finding, manual steps or an open decision.</span></span></label>` +
    `<label class="opt"><input type="radio" name="mode" value="supervised"><span><span class="kh">Supervised</span><br><span class="sm">It stops after each phase for your verdict.</span></span></label></fieldset>` +
    `<fieldset class="stack g4"><legend class="sm kh">When every phase is done <span class="mu">(autonomous)</span></legend><div class="f fw" role="group" aria-label="Run ends by">${ending}</div></fieldset>` +
    `${notes}${refusal ? refusedHtml(r.project, refusal, r) : ''}` +
    `<div class="f fw"><button class="btn pri" type="submit" data-primary>Start</button><a class="btn" href="${esc(closeHref(here))}" data-close>Cancel</a><span class="cap mu">You can change the mode later, mid-run too, with /spec-auto.</span></div>` +
    `</form>`
  )
}

/**
 * Hand to a terminal: the existing assign, offered for every tab in the
 * project. Idle and listening is the only kind the hub can wake; a busy one
 * says what it is on; one not listening gets the line to type in it. A row
 * the hub may not assign (`r.assign` absent: finished, held, or a page with
 * no assign) draws nothing.
 */
function handHtml(r, model) {
  const a = r.assign
  if (!a) return ''
  const P = page()
  if (a.pending && a.pending.state === 'assigning') return `<section class="card" aria-label="Hand to a terminal session" data-hand="pending"><h2>Hand ${esc(r.spec)} to a terminal session</h2><p class="sm">Assigned to <strong class="mono">${esc(a.pending.name || 'an agent')}</strong>: assigning…</p></section>`
  const tabs = (model.agents || []).filter((x) => x.state !== 'gone' && x.name && P.projectOf(x, model) === r.project)
  const idle = new Set(a.agents || [])
  const opts = tabs.map((x) => {
    if (idle.has(x.name) && a.action) {
      return `<label class="opt" data-tab="listening"><input type="radio" name="agent" value="${esc(x.name)}"${[...idle][0] === x.name ? ' checked' : ''}><span><span class="kh">${esc(x.name)}</span><br><span class="sm">Idle · listening</span></span></label>`
    }
    const on = x.bound || x.spec
    if (x.state === 'working' || on) return `<label class="opt off" data-tab="busy"><input type="radio" name="agent" disabled><span class="mu"><span class="kh">${esc(x.name)}</span><br><span class="sm">Busy${on ? ` on ${esc(on)}` : ''}</span></span></label>`
    return (
      `<div class="opt unk" data-tab="not-listening"><span class="mu"><span class="kh">${esc(x.name)}</span><br><span class="sm">Not listening. Type this in it yourself:</span></span>` +
      `${P.commandHtml(a.verb, 'claude')}</div>`
    )
  })
  const took = a.pending && a.pending.state === 'didnt-take' ? `<p class="sm mu">Assigned to <strong class="mono">${esc(a.pending.name || 'an agent')}</strong>: it has not picked the spec up.</p>` : ''
  const none = !tabs.length ? `<p class="sm mu">No terminal session is open in ${esc(r.project)}. Open one there and type:</p>${P.commandHtml(a.verb, 'claude')}` : ''
  const canSend = idle.size > 0 && a.action
  return (
    `<section class="card" aria-label="Hand to a terminal session" data-hand><h2>Hand ${esc(r.spec)} to a terminal session</h2>` +
    `<p class="sm mu">Sessions you opened yourself in ${esc(r.project)}. The hub can wake only those that are listening. It never types into your terminal.</p>${took}` +
    (canSend
      ? `<form method="post" action="${esc(a.action)}" class="stack g8"><input type="hidden" name="spec" value="${esc(r.spec)}">${opts.join('')}<div class="f"><button class="btn pri" type="submit">Hand it over</button><span class="cap mu">It runs <span class="mono">${esc(a.verb)}</span>.</span></div></form>`
      : `<div class="stack g8">${opts.join('')}${none}</div>`) +
    `</section>`
  )
}

function startPanelBody(model, { spec = null, here, refusal = null, now }) {
  const P = page()
  const all = Object.values(model.groups || {}).flat()
  const r = spec ? all.find((x) => `${x.project}/${x.spec}` === spec) || null : null
  if (spec && !r) {
    const [project] = String(spec).split('/')
    return (
      `<section class="card unk"><h2>${esc(spec)} is not on the board</h2><p class="sm mu">It may have started or finished since this page was read.</p></section>` +
      (refusal ? `<section class="card">${refusedHtml(project, refusal, null)}</section>` : '')
    )
  }
  if (r) {
    if (r.group !== 'backlog') {
      return `<section class="card"><h2>${esc(r.spec)} has started</h2><p class="sm mu">${esc(r.sentence || '')}</p><div class="f"><a class="btn" href="${esc(P.specHref(r))}">Open ${esc(r.spec)}</a></div>${refusal ? refusedHtml(r.project, refusal, r) : ''}</section>${handHtml(r, model)}`
    }
    if (r.verb === 'blocked') {
      return `<section class="card"><h2>${esc(r.spec)} cannot start yet</h2><p class="sm mu">Blocked. ${esc(r.sentence || '')}</p></section>`
    }
    const head = `<div class="f fw"><h2 class="grow">Start ${esc(r.spec)}</h2><span class="chip">${esc(P.badgeOf(r))}</span></div><p class="sm mu">${esc(r.sentence || 'Ready to start.')}</p>`
    // A page that cannot drive (no host route) offers the line to type instead.
    const body = !r.repo
      ? '<p class="sm mu">Cannot start it from here: the board names no checkout for its project.</p>'
      : r.drive && r.drive.action
        ? startFormHtml(r, model, { here, refusal, now })
        : `<p class="sm mu">This page cannot start it. In a terminal in ${esc(r.project)}:</p>${P.commandHtml(r.start || `/spec-start ${r.spec}`, 'claude')}`
    return `<section class="card cur" aria-label="Start a ready spec">${head}${body}</section>${handHtml(r, model)}`
  }
  // No spec named: the ready ones, each a link to its own panel.
  const ready = startable(model)
  const list = ready.length
    ? `<ul class="stack g4">${ready.map((x) => `<li><a class="row" href="${esc(panelHref(here, 'start', { spec: `${x.project}/${x.spec}` }))}"><span class="grow"><span class="kh">${esc(x.spec)}</span><br><span class="sm13 mu">${esc(x.sentence || 'Ready to start.')}</span></span><span class="chip">${esc(P.badgeOf(x))}</span></a></li>`).join('')}</ul>`
    : '<p class="sm mu">Nothing is ready to start in any project. A new spec comes from an idea: New idea, then Save and turn into a spec.</p>'
  return `<section class="card" aria-label="Ready to start"><h2>Ready to start</h2>${list}</section>`
}

/* -------------------------------------------------------------- new idea */

function ideaPanelBody(model, { to = null, here, refusal = null, text = '', saved = null }) {
  const names = (model.projects || []).filter((p) => p.repo).map((p) => p.name)
  const picked = to && names.includes(to) ? to : names[0] || null
  if (!picked) return '<section class="card unk"><h2>New idea</h2><p class="sm mu">No project on the board has a checkout to keep an idea in.</p></section>'
  const chips = names.length > 1
    ? `<div class="f fw" role="group" aria-label="Project"><span class="sm mu">Project</span>${names.map((n) => `<a class="chip${n === picked ? ' acc' : ''}" href="${esc(panelHref(here, 'idea', { to: n }))}"${n === picked ? ' aria-current="true"' : ''}>${esc(n)}</a>`).join('')}</div>`
    : `<div class="f"><span class="sm mu">Project</span><span class="chip acc">${esc(picked)}</span></div>`
  const done = saved && !refusal ? `<div class="say done" data-saved>Saved${saved !== '1' ? ` as <span class="mono">${esc(saved)}</span>` : ''} to ${esc(to || picked)}'s ideas. It is on Waiting, with Turn into a spec.</div>` : ''
  const savedFirst = saved && refusal ? `<div class="say done">The idea was saved${saved !== '1' ? ` as <span class="mono">${esc(saved)}</span>` : ''}.</div>` : ''
  const refused = refusal ? `<div class="say fail" data-refused>${esc(to || picked)} said: “${esc(refusal)}”</div><p class="cap mu">${saved ? 'No spec was started.' : 'Nothing was saved. Your text is still in the box.'}</p>` : ''
  const action = `/_idea/${enc(picked)}?panel=idea&to=${enc(picked)}`
  return (
    `<section class="card cur" aria-label="New idea"><div class="f"><h2 class="grow">New idea</h2><span class="kbd">i</span></div>${done}${savedFirst}${refused}` +
    `${chips}<form method="post" action="${esc(action)}" class="stack g8">` +
    `<label class="stack g4"><span class="sm">One line. Not a spec yet.</span><input class="ta" name="text" maxlength="${require('../../host/verbs.js').IDEA_MAX}" required autofocus value="${esc(saved && !refusal ? '' : text || '')}"></label>` +
    `<div class="f fw"><button class="btn pri" type="submit" name="and" value="" data-primary>Save idea</button><button class="btn" type="submit" name="and" value="spec">Save and turn into a spec</button></div>` +
    `<p class="cap mu">Turning it into a spec starts an agent that interviews you. Its questions arrive in Needs you, one at a time.</p></form></section>`
  )
}

/* ------------------------------------------------------------------ panel */

const TITLE = Object.freeze({ start: 'Start work', idea: 'New idea' })

/**
 * The panel over the view, or '' for none. `panel` is the server's
 * `{ kind, spec?, to?, saved?, refusal?, text? }`; `here` is the view's
 * own address, where Close goes.
 */
function panelHtml(model, panel, { here = './', now = new Date() } = {}) {
  if (!panel || !TITLE[panel.kind]) return ''
  const body = !model || !model.ok
    ? `<section class="card unk"><h2>The board could not be read</h2><p class="sm mu">${esc((model && model.reason) || '')}</p>${panel.refusal ? `<div class="say fail" data-refused>“${esc(panel.refusal)}”</div>` : ''}</section>`
    : panel.kind === 'start'
      ? startPanelBody(model, { spec: panel.spec || null, here, refusal: panel.refusal || null, now })
      : ideaPanelBody(model, { to: panel.to || null, here, refusal: panel.refusal || null, text: panel.text || '', saved: panel.saved || null })
  return (
    `<div class="sheet" role="dialog" aria-modal="false" aria-label="${esc(TITLE[panel.kind])}" data-panel="${esc(panel.kind)}">` +
    `<a class="sheet-bg" href="${esc(closeHref(here))}" aria-label="Close" tabindex="-1"></a>` +
    `<div class="sheet-in stack g16"><div class="f fw"><h1 class="vt grow">${esc(TITLE[panel.kind])}</h1><span class="cap mu"><span class="kbd">s</span> start · <span class="kbd">i</span> idea · <span class="kbd">Esc</span> close</span><a class="btn" href="${esc(closeHref(here))}" data-close>Close</a></div>` +
    `<p class="sm mu">${panel.kind === 'start' ? 'Every start is a fixed action. You never type a prompt to begin work.' : 'An idea is kept in its project, by its runner. The hub writes no file itself.'}</p>` +
    `${body}</div></div>`
  )
}

module.exports = { FIVE_HOUR_WARN_PCT, panelHtml, panelHref, closeHref, slotOf, fiveHourOf, startNotes, handHtml, startable }
