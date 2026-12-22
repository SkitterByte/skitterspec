'use strict'

/**
 * Waiting (feat-hub-control-surface phase 5), drawn to the Claude Design
 * canvas (`specs/…/feat-hub-control-surface/design/Waiting.dc.html`): what
 * isn't moving on purpose, and where new work starts. Nothing here needs you
 * today.
 *
 * - PARKED. What it waits on (the engine's own sentence), when it asks you
 *   next (its `on` day, or a Check answered "later"), and what ends it: a
 *   phase held on another spec ends when that lands; a `Blocked on:` wait
 *   ends when you say it happened, with `/spec-resume`.
 * - NOT STARTED. Ready, with the project's runner's free-slot note and Start
 *   (the Start work panel), or blocked behind the spec it names.
 * - IDEAS. Every project's list, each with Turn into a spec (the existing
 *   `spec` verb, `_drive/<project>`). A list that could not be read says so,
 *   never "none".
 * - DONE TODAY, and a link to Day.
 * - EACH EPIC the board names (an `epic-` spec), with its members and what
 *   unblocks the most, from `epic status --json` (`model.epics`, read by the
 *   renderer for this view only). One whose status could not be read says so.
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1). The canvas's "Written,
 * waiting for your one read" and "you read the spec on Friday" have no signal
 * in the model, so neither is said; "Ready · 3 phases" is said only as
 * "Ready", since a backlog row carries no phase count.
 *
 * PURE: a model in, HTML out, every value escaped.
 */

const page = () => require('../page.js')
const start = () => require('./start.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const specLink = (r, cls = 'grow') => `<a class="${cls}" href="${esc(page().specHref(r))}">${esc(r.spec)}</a>`
const chip = (text, cls = '') => `<span class="chip${cls ? ` ${cls}` : ''}">${esc(text)}</span>`

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `Tue 22 Dec` for a `YYYY-MM-DD` day, `today` / `tomorrow` near it; '' when not a day. Pure. */
function dayWords(ymd, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''))
  if (!m) return ''
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((d.getTime() - today.getTime()) / 86_400_000)
  const words = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
  if (days === 0) return `today, ${words}`
  if (days === 1) return `tomorrow, ${words}`
  return words
}

/* ---------------------------------------------------------------- parked */

/**
 * What ends a parked spec's wait, in words, from what the row is. Pure.
 *
 * WHAT WOULD FOOL THIS: the engine's verb is what tells a phase held on
 * another spec (`held`) from a `Blocked on:` wait (`parked`). A row with
 * neither, or a Check answered on the hub, says how the hub will ask again
 * and nothing about what ends it.
 */
function endsWhen(r) {
  if (r.check && r.check.answer === 'stop') return null
  if (r.verb === 'held') return 'Ends when: what it waits on lands. Nothing to do here.'
  if (r.verb === 'parked') return `Ends when: you say it has happened, with /spec-resume ${r.spec}.`
  return null
}

function parkedCard(r, now) {
  const asks = r.check && r.check.answer === 'stop'
    ? '<span class="sm mu">Not asking again.</span>'
    : r.on
      ? `<span class="sm t-wait">Asks you ${esc(dayWords(r.on, now) || r.on)}</span>`
      : '<span class="sm mu">No date. It does not ask on its own.</span>'
  const ends = endsWhen(r)
  return (
    `<div class="card" data-parked="${esc(`${r.project}/${r.spec}`)}"><div class="f">${specLink(r)}${chip(page().badgeOf(r))}</div>` +
    `<span class="sm">${esc(r.sentence || r.text || 'Parked.')}</span>${asks}${ends ? `<span class="cap mu">${esc(ends)}</span>` : ''}</div>`
  )
}

/* ----------------------------------------------------------- not started */

/**
 * A project's runner, as one clause for a ready spec: a free slot, all in
 * use, not started yet, or nothing said where the hub has no host reading
 * (the relay, or a project with no checkout). Pure.
 */
function slotNote(model, project) {
  const s = start().slotOf(model, project)
  if (!s) return ''
  if (s.kind === 'free') return `${project} has ${s.free} free slot${s.free === 1 ? '' : 's'} of ${s.max}`
  if (s.kind === 'full') return `${project}'s ${s.max} slots are in use; it would queue`
  if (s.kind === 'off') return `${project}'s runner starts when you start it`
  return ''
}

function notStartedCard(r, model, ctx) {
  const P = page()
  if (r.verb === 'blocked') {
    return (
      `<div class="card" data-backlog="blocked"><div class="f">${specLink(r)}${chip(P.badgeOf(r))}</div>` +
      `<span class="sm mu">Blocked. ${esc(r.sentence || r.text || '')}</span></div>`
    )
  }
  const note = slotNote(model, r.project)
  const why = r.sentence && r.sentence !== 'Ready to start.' ? ` ${r.sentence.replace(/^Ready to start\.\s*/, '')}` : ''
  const href = start().panelHref(ctx.here, 'start', { spec: `${r.project}/${r.spec}` })
  return (
    `<div class="card" data-backlog="ready"><div class="f">${specLink(r, 'grow kh')}${chip(P.badgeOf(r))}</div>` +
    `<span class="sm">Ready${note ? ` · ${esc(note)}` : ''}${why ? `<span class="mu">${esc(why)}</span>` : ''}</span>` +
    `<a class="btn" href="${esc(href)}">Start…</a></div>`
  )
}

/* ----------------------------------------------------------------- ideas */

const handleOf = (x) => (x.identifier ? String(x.identifier) : `idea:${x.id}`)

/**
 * Every project's ideas as cards. A project whose list could not be read is
 * a dashed card saying why; a page with no idea reading at all (the relay)
 * says that, once. `{ html, count }`. Pure.
 */
function ideasColumn(model, ctx) {
  const add = `<div><a class="btn" href="${esc(start().panelHref(ctx.here, 'idea', {}))}">New idea</a></div>`
  if (!model.ideas) return { count: null, html: `<div class="card unk"><span class="sm mu">Cannot tell: the ideas are not read on this page.</span></div>${add}` }
  const cards = []
  let count = 0
  for (const p of model.projects || []) {
    const read = model.ideas[p.name]
    if (!read) continue
    if (read.why) {
      cards.push(`<div class="card unk" data-ideas="unreadable"><div class="f"><span class="grow sm mu">Cannot tell: ${esc(read.why)}</span>${chip(p.name, 'unk')}</div></div>`)
      continue
    }
    const action = (model.ideaDrive || {})[p.name] || null
    for (const x of read.ideas || []) {
      count += 1
      const title = x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)
      const when = x.date ? `<span class="cap mu grow">${esc(x.date)}</span>` : '<span class="grow"></span>'
      const button = action
        ? `<form method="post" action="${esc(action)}" class="ia"><input type="hidden" name="target" value="${esc(handleOf(x))}"><input type="hidden" name="verb" value="spec"><button class="btn" type="submit">Turn into a spec</button></form>`
        : ''
      cards.push(`<div class="card" data-idea="${esc(handleOf(x))}"><span>${title}</span><div class="f fw">${chip(p.name)}<span class="cap mu mono">${esc(handleOf(x))}</span>${when}${button}</div></div>`)
    }
  }
  const empty = !cards.length ? '<p class="sm mu">No ideas waiting in any project.</p>' : ''
  const note = count ? '<p class="cap mu">Turning an idea into a spec starts an agent that interviews you. Its questions arrive in Needs you.</p>' : ''
  return { count, html: `${cards.join('')}${empty}${note}${add}` }
}

/* ----------------------------------------------------------------- epics */

const BUCKET_CHIP = Object.freeze({ complete: ['done', 'complete'], cancelled: ['unk', 'cancelled'], 'in-progress': ['acc', 'in flight'], backlog: ['', 'not started'] })

/**
 * What unblocks the most, from the epic's own plan: the step whose landing
 * frees the most members, else the first that can start, else nothing.
 * Pure.
 */
function unblockWords(e) {
  const steps = Array.isArray(e.steps) ? e.steps : []
  const best = steps.filter((s) => Array.isArray(s.unblocks) && s.unblocks.length).sort((a, b) => b.unblocks.length - a.unblocks.length)[0]
  if (best) return `${best.spec} unblocks ${best.unblocks.length} (${best.unblocks.join(', ')}) when it ${best.verb === 'complete' ? 'completes' : 'finishes its next phase'}.`
  const ready = (e.groups && e.groups.ready) || []
  if (ready.length) return `${ready[0]} can start now.`
  return 'Nothing to do now.'
}

function epicCard(project, name, e, model) {
  const P = page()
  const board = Object.values(model.groups || {}).flat().find((r) => r.project === project && r.spec === name)
  const title = board ? `<a href="${esc(P.specHref(board))}">${esc(name)}</a>` : esc(name)
  if (!e || e.why) {
    return `<section class="card unk" aria-label="Epic ${esc(name)}"><div class="f fw"><h2>Epic: ${title}</h2>${chip(project)}</div><span class="sm mu">Cannot tell: ${esc((e && e.why) || 'its status was not read')}.</span></section>`
  }
  const pr = e.progress || null
  const progress = pr && Number.isInteger(pr.total) && pr.total
    ? `<span class="f sm"><span class="segs" style="width:120px">${Array.from({ length: pr.total }, (_, i) => `<i${i < pr.done ? ' class="d"' : ''}></i>`).join('')}</span>${pr.done} of ${pr.total} complete${pr.inFlight ? ` · ${pr.inFlight} in flight` : ''}</span>`
    : ''
  const blockedBy = new Map((e.blocked || []).map((b) => [b.spec, (b.by || []).map((w) => w.raw).filter(Boolean)]))
  const members = (e.members || []).map((m) => {
    const [cls, word] = BUCKET_CHIP[m.bucket] || ['unk', 'cannot tell']
    const ready = ((e.groups && e.groups.ready) || []).includes(m.spec)
    const waits = blockedBy.get(m.spec)
    const row = Object.values(model.groups || {}).flat().find((r) => r.project === project && r.spec === m.spec)
    const name_ = row ? `<a href="${esc(P.specHref(row))}">${esc(m.spec)}</a>` : esc(m.spec)
    return (
      `<div class="card grow" style="min-width:180px" data-member="${esc(m.spec)}">${chip(ready ? 'can start now' : waits && waits.length ? 'waits' : word, ready ? '' : cls)}<span${m.bucket === 'in-progress' ? ' class="kh"' : ''}>${name_}</span>` +
      `${waits && waits.length ? `<span class="cap mu">needs ${esc(waits.join(', '))}</span>` : ''}</div>`
    )
  })
  return (
    `<section class="card" aria-label="Epic ${esc(name)}" data-epic="${esc(name)}"><div class="f fw"><h2>Epic: ${title}</h2>${chip(project)}${progress}` +
    `<span class="end sm"><span class="kh">To unblock the most:</span> ${esc(unblockWords(e))}</span></div>` +
    `<div class="f fw top-al">${members.join('') || '<span class="sm mu">No members found.</span>'}</div></section>`
  )
}

function epicsHtml(model) {
  const named = Object.values(model.groups || {}).flat().filter((r) => /^epic-/.test(r.spec))
  if (!named.length) return ''
  return named.map((r) => epicCard(r.project, r.spec, model.epics ? (model.epics[r.project] || {})[r.spec] : { why: 'epics are not read on this page' }, model)).join('')
}

/* ------------------------------------------------------------------ view */

function column(label, dot, count, body) {
  const n = count === null ? '' : ` · ${count}`
  return `<section class="col stack g8" aria-label="${esc(label)}"><div class="hd"><span class="dot ${dot}"></span>${esc(label)}${n}</div>${body}</section>`
}

/**
 * Waiting: `{ cls, cols, body }` for `renderHubPage`. `here` is this view's
 * own address (with its project filter), where a panel link opens over it.
 */
function waitingPlace(model, { readLine = '', now = new Date(), here = 'waiting' } = {}) {
  const g = model.groups || {}
  const ctx = { here }
  const parked = (g.parked || []).filter((r) => !/^epic-/.test(r.spec))
  const backlog = (g.backlog || []).filter((r) => !/^epic-/.test(r.spec))
  // Ready ones first, then the blocked, each in the board's order.
  const notStarted = [...backlog.filter((r) => r.verb !== 'blocked'), ...backlog.filter((r) => r.verb === 'blocked')]
  const done = g.done || []
  const ideas = ideasColumn(model, ctx)
  const cols =
    column('Parked', 'wait', parked.length, parked.map((r) => parkedCard(r, now)).join('') || '<p class="sm mu">Nothing parked.</p>') +
    column('Not started', '', notStarted.length, notStarted.map((r) => notStartedCard(r, model, ctx)).join('') || '<p class="sm mu">Nothing in any backlog.</p>') +
    column('Ideas', '', ideas.count, ideas.html) +
    column(
      'Done today',
      'done',
      done.length,
      done.map((r) => `<div class="card"><div class="f">${specLink(r)}${chip(page().badgeOf(r))}</div><span class="sm ${/cancel/i.test(r.sentence || '') ? 'mu' : 't-done'}">${esc(r.sentence || 'Finished today.')}</span></div>`).join('') +
        `<a class="sm" href="day">The whole day is in Day</a>`,
    )
  const unread = page().cannotTellHtml(model.cannotTell || [])
  const body =
    `<section class="pane wv"><div class="f fw"><h1 class="vt">Waiting</h1><span class="mu sm13">Nothing here needs you today. It is what comes next, and what is held elsewhere.</span></div>` +
    `<div class="wgrid">${cols}</div>${epicsHtml(model)}${unread}<p class="mu sm13 rl">${esc(readLine)}</p></section>`
  return { cls: 'app list wait', cols: 'minmax(0,1fr)', body }
}

module.exports = { waitingPlace, dayWords, endsWhen, unblockWords, slotNote }
