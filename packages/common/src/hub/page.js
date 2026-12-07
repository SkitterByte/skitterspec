'use strict'

/**
 * The hub page, in the agreed design (feat-hub-restyle;
 * `specs/…/feat-hub-restyle/design/`). The classes are the design's, from
 * `assets/hub/hub.css`: `top`, `split`, `needbox`, `row`, `tile`, `list`,
 * `group`, `state`, `mx`. Desktop is a list beside a detail pane beside the
 * quieter groups; below 760px the same markup is one column.
 *
 * PURE: a model in, HTML out. Every value is escaped — spec names, wait text
 * and prompts all come from files and transcripts the page did not write.
 *
 * NO SCRIPT. The views are links, and so is the detail pane: a row links to
 * `?row=<project>/<spec>`, and the pane shows that row. The page works with
 * JavaScript off, and a refresh is a reload.
 *
 * LINKS ONLY. The pane says what a row needs and links to its page. The
 * answer buttons and the note field the design draws there belong to
 * `feat-hub-verdicts`.
 */

const { blockedText } = require('../tada/todo.js')

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

// The little this page needs that the design's stylesheet does not carry:
// the frame that lets `split` fill the window, and the two classes that pick
// the matrix or the stacked list by width. No colour is named here; 760px is
// the stylesheet's own breakpoint.
const CSS = `
body.hub { margin: 0; min-height: 100vh; display: flex; flex-direction: column; }
@media (max-width: 759.98px) { .only-wide { display: none !important; } }
@media (min-width: 760px) { .only-narrow { display: none !important; } }
details.ready > summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; gap: 8px; font-weight: 650; }
`

// The design's five icons, by what a row needs. Decorative: the kind is
// always written beside the tile.
const ICON = Object.freeze({
  review: 'M8 2.5v6M5 5.5h6M5 12.5h6',
  question: 'M5.2 6a2.8 2.8 0 1 1 4 2.5C8.3 9 8 9.5 8 10.3M8 13.3v.1',
  commit: 'M1.5 8H5.3M10.7 8h3.800M8 5.300a2.700 2.700 0 1 1 0 5.400 2.700 2.700 0 0 1 0-5.400',
  complete: 'M3 8.5l3.300 3.300L13 4.700',
  steps: 'M6.5 4H14M6.5 8H14M6.5 12H14M2.4 4h.2M2.4 8h.2M2.4 12h.2',
})
const ICON_FOR = Object.freeze({ verdict: 'review', claim: 'review', complete: 'complete', next: 'commit', ask: 'question', due: 'question', idle: 'question', 'cannot-tell': 'question', start: 'steps' })
const icon = (verb) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICON[ICON_FOR[verb] || 'question']}"></path></svg>`

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

function timeOf(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const SERVE = 'skitterspec spec-env review serve --host 0.0.0.0'

/** A row's address in the detail pane, and the key it is found by. */
const keyOf = (r) => `${r.project}/${r.spec}`
const paneHref = (r) => `./?row=${encodeURIComponent(keyOf(r))}#detail`

/**
 * The spec's name behind its session badge. The badge is drawn hollow and
 * holds the project, until `feat-agent-names` gives sessions a number.
 */
function nameHtml(r, { showProject = true } = {}) {
  const badge = showProject ? `<span class="sess none">${esc(r.project)}</span>` : ''
  return `<span class="nm">${badge}<span>${esc(r.spec)}</span></span>`
}

/**
 * The phase bar, read from the board's own words ("phase 2 of 4"). A text
 * that does not say so draws no bar: the bar is never guessed.
 */
function segsHtml(r) {
  const m = /\bphase (\d+) of (\d+)\b/.exec(r.text || '')
  if (!m) return ''
  const at = Number(m[1])
  const of = Number(m[2])
  if (!(at >= 1 && of >= at && of <= 24)) return ''
  const now = r.group === 'running' ? 'r' : r.group === 'waiting' ? 'w' : 'n'
  const cells = Array.from({ length: of }, (_, i) => `<i class="${i < at - 1 ? 'd' : i === at - 1 ? now : 'x'}"></i>`).join('')
  return `<div class="segs" role="img" aria-label="${of} phases, ${at - 1} done">${cells}</div>`
}

/** A Needs you row: the kind first, on a tile, then the spec. */
function needRowHtml(r, { on = false, showProject = true, href = null } = {}) {
  const inner =
    `<span class="tile">${icon(r.verb)}</span><div class="b"><div class="k">${esc(cap(r.kind))}</div>` +
    `${nameHtml(r, { showProject })}${r.text ? `<div>${esc(r.text)}</div>` : ''}</div>`
  return `<a class="row${on ? ' on' : ''}" href="${esc(href || paneHref(r))}"${on ? ' aria-current="true"' : ''}>${inner}</a>`
}

/**
 * A Needs you row on a narrow screen. There is no pane there, so the row goes
 * straight to the spec's page, as the phone drawing has it. With no page to
 * open it is not a link, and says why where a page is what it waits on.
 */
function needRowNarrowHtml(r) {
  const down = r.serverDown ? `<div class="small muted">Its page is not being served. In that project, run: <span class="mono">${esc(SERVE)}</span></div>` : ''
  const inner =
    `<span class="tile">${icon(r.verb)}</span><div class="b"><div class="k">${esc(cap(r.kind))}</div>` +
    `${nameHtml(r)}${r.text ? `<div>${esc(r.text)}</div>` : ''}${down}</div>`
  return r.url ? `<a class="row" href="${esc(r.url)}">${inner}</a>` : `<div class="row">${inner}</div>`
}

const CHIP = Object.freeze({ waiting: 'wait', done: 'done', running: 'run', ready: '' })

/** Every other row: the spec, a chip for its state, what it says, its bar. */
function rowHtml(r, { showProject = true } = {}) {
  const chip = r.group === 'done' ? '' : `<span class="chip ${CHIP[r.group] || ''}">${esc(cap(r.kind))}</span>`
  const inner = `<div class="b"><div class="line">${nameHtml(r, { showProject })}${chip}</div>${r.text ? `<div>${esc(r.text)}</div>` : ''}${segsHtml(r)}</div>`
  return r.url ? `<a class="row" href="${esc(r.url)}">${inner}</a>` : `<div class="row">${inner}</div>`
}

const DOT = Object.freeze({ running: 'run', waiting: 'wait', done: 'done', needsYou: 'needs' })
const HEADINGS = Object.freeze({ needsYou: 'Needs you', running: 'Running', waiting: 'Waiting', done: 'Done today', ready: 'Ready to start' })

function groupHtml(key, rows, opts) {
  if (!rows.length) return ''
  return (
    `<section><div class="group"><span class="dot ${DOT[key] || ''}"></span><h2>${esc(HEADINGS[key])}</h2><span class="n">${rows.length}</span></div>` +
    `<div class="list">${rows.map((r) => rowHtml(r, opts)).join('')}</div></section>`
  )
}

/** A project that could not be read: a state of its own, never an empty group. */
function cannotTellHtml(list) {
  return list
    .map(
      (c) =>
        `<section class="state"><div class="line"><span class="dot none"></span><strong class="mono">${esc(c.project)}</strong> <strong>could not be read</strong></div>` +
        `<p>${esc(cap(c.reason))}. This says nothing about what is in flight there.</p></section>`,
    )
    .join('')
}

/** Backlog specs: kept, closed, after Done today. The design does not draw them. */
function readyHtml(rows) {
  if (!rows.length) return ''
  return `<details class="ready"><summary>Ready to start <span class="chip">${rows.length}</span></summary><div class="list">${rows.map((r) => rowHtml(r)).join('')}</div></details>`
}

/** The pane: what the chosen row needs, and the way to its page. */
function paneHtml(r) {
  if (!r) return ''
  const open = r.url
    ? `<a class="btn pri push" href="${esc(r.url)}">Open its page</a>`
    : ''
  const down = r.serverDown
    ? `<section class="state"><strong>Its page is not being served</strong><p>In that project, run:</p><div class="cmd"><code>${esc(SERVE)}</code></div></section>`
    : ''
  const noPage = !r.url && !r.serverDown ? '<p class="small muted">It has no page to open from here. Its next step is in its own terminal tab.</p>' : ''
  return (
    `<div class="line" style="gap:12px"><span class="tile">${icon(r.verb)}</span><div><div class="t-title">${esc(cap(r.kind))}</div>${nameHtml(r)}</div>${open}</div>` +
    `<section class="stack g8">${r.text ? `<p>${esc(r.text)}</p>` : ''}${segsHtml(r)}</section>${down}${noPage}`
  )
}

function statusView(model, { row = null } = {}) {
  const g = model.groups
  const live = g.needsYou.length + g.running.length + g.waiting.length + g.done.length + g.ready.length
  const projects = model.projects.length + model.cannotTell.length
  if (!live && !model.cannotTell.length) {
    return `<main class="stack g24 pad"><section class="state solid"><h2 class="t-head">Nothing is in flight</h2><p>Every project was read at ${esc(timeOf(model.readAt))}. No spec is running, waiting or asking for you.</p></section></main>`
  }
  const chosen = g.needsYou.find((r) => keyOf(r) === row) || g.needsYou[0] || null
  const n = g.needsYou.length
  // Drawn twice and chosen by width: beside a pane a row picks what the pane
  // shows; on a narrow screen there is no pane and a row opens its page.
  const box = (cls, rows) =>
    `<section class="needbox ${cls}"><header><h2>${n} need${n === 1 ? 's' : ''} you</h2><div class="small">Across ${projects} project${projects === 1 ? '' : 's'}</div></header>${rows}</section>`
  const needs = n
    ? box('only-wide', g.needsYou.map((r) => needRowHtml(r, { on: r === chosen })).join('')) + box('only-narrow', g.needsYou.map(needRowNarrowHtml).join(''))
    : '<section class="state solid"><h2 class="t-head">Nothing is waiting on you</h2><p>Everything in flight is running or waiting on something else.</p></section>'
  const quiet = [groupHtml('running', g.running), groupHtml('waiting', g.waiting), groupHtml('done', g.done), cannotTellHtml(model.cannotTell), readyHtml(g.ready)].filter(Boolean).join('')
  return `<main class="split"><div class="l">${needs}</div><div class="r only-wide" id="detail">${paneHtml(chosen)}</div><div class="x">${quiet}</div></main>`
}

function projectView(model) {
  if (!model.projects.length && !model.cannotTell.length) {
    return '<main class="stack g24 pad"><section class="state solid"><h2 class="t-head">Nothing is in flight</h2><p>No project has a spec running, waiting or asking for you.</p></section></main>'
  }
  const cols = ['needsYou', 'running', 'waiting', 'done']
  const count = (k) => model.groups[k].length
  const head = cols
    .map((k) => `<th scope="col"><div class="line"><span class="dot ${DOT[k]}"></span><span class="t-head">${esc(HEADINGS[k])}</span><span class="muted" style="font-weight:400">${count(k)}</span></div></th>`)
    .join('')
  const cell = (rows, k) => {
    if (!rows.length) return '<td></td>'
    const inner = rows.map((r) => (k === 'needsYou' ? needRowHtml(r, { showProject: false, href: r.url || paneHref(r) }) : rowHtml(r, { showProject: false }))).join('')
    return `<td><div class="list"${k === 'needsYou' ? ' style="border:2px solid var(--needs)"' : ''}>${inner}</div></td>`
  }
  const body = model.projects
    .map((p) => `<tr><th scope="row" style="width:136px;overflow-wrap:anywhere"><span class="mono t-label">${esc(p.name)}</span></th>${cols.map((k) => cell(p.rows.filter((r) => r.group === k), k)).join('')}</tr>`)
    .join('')
  // The first column is widened inline: the design sizes it for a three-letter
  // project code, and until sessions carry one the project's name goes there.
  const matrix = `<div class="box only-wide" style="padding:16px 24px 8px"><table class="mx" style="min-width:1080px"><thead><tr><th scope="col" style="width:136px"><span class="small muted">Project</span></th>${head}</tr></thead><tbody>${body}</tbody></table></div>`

  const order = { needsYou: 0, running: 1, waiting: 2, ready: 3, done: 4 }
  const stacked = model.projects
    .map((p) => {
      const rows = p.rows.filter((r) => r.group !== 'ready').sort((a, b) => order[a.group] - order[b.group])
      if (!rows.length) return ''
      const n = rows.filter((r) => r.group === 'needsYou').length
      const list = rows.map((r) => (r.group === 'needsYou' ? needRowHtml(r, { showProject: false, href: r.url || paneHref(r) }) : rowHtml(r, { showProject: false }))).join('')
      return `<section><div class="group"><h2 class="mono">${esc(p.name)}</h2><span class="n">${n ? `${n} need${n === 1 ? 's' : ''} you` : `${rows.length} in flight`}</span></div><div class="list">${list}</div></section>`
    })
    .join('')
  const tail = `<div class="stack g24 pad">${cannotTellHtml(model.cannotTell)}${readyHtml(model.groups.ready)}</div>`
  return `<main>${matrix}<div class="stack g24 pad only-narrow">${stacked}</div>${tail}</main>`
}

/** The day: where each project was left, what is in the way, and today so far. */
function dayView(day, now = new Date()) {
  if (!day || !day.ok) {
    const why = day && day.reason ? day.reason : 'the day could not be read'
    return `<main class="stack g24 pad"><section class="state"><strong>The day could not be read</strong><p>${esc(cap(why))}. This says nothing about what was done.</p></section></main>`
  }
  const todo = day.data || {}
  const projects = Array.isArray(todo.projects) ? todo.projects : []
  const left = todo.leftOff ? `Left off ${esc(todo.leftOff.label || todo.leftOff.day)}` : `Nothing in the last ${esc(todo.lookbackDays || 14)} days`
  if (!projects.length) {
    return `<main class="stack g24 pad"><h2 class="t-head">${left}</h2><section class="state solid"><h2 class="t-head">Nothing in flight</h2><p>No project has a spec open.</p></section></main>`
  }
  const leftCol = projects
    .map((p) => {
      const rows = (p.groups || []).map((g) => {
        const name = g.spec ? esc(g.spec) : `${esc(g.branch || '(no branch)')} — no spec`
        const ticket = g.ticket && g.ticket.id ? `<span class="chip">${esc(g.ticket.id)}</span>` : ''
        const lines = [
          g.left && `<div>left: ${esc(g.left)}</div>`,
          g.prompt && `<div class="small muted">last typed: ${esc(g.prompt)}</div>`,
          g.inFlight && `<div class="small muted">now: ${esc(g.inFlight.detail || '')}${g.inFlight.next ? ` · next: ${esc(g.inFlight.next)}` : ''}</div>`,
        ]
        return `<div class="row"><div class="b"><div class="line"><span class="nm"><span>${name}</span></span>${ticket}</div>${lines.filter(Boolean).join('')}</div></div>`
      })
      const finished = (p.finished || []).map((f) => `<div class="row"><div class="b"><div class="line"><span class="nm"><span>${esc(f)}</span></span><span class="chip done">Finished</span></div></div></div>`)
      const t = p.today || {}
      const today = [t.commits && `${t.commits} commit${t.commits === 1 ? '' : 's'}`, t.moves && `${t.moves} move${t.moves === 1 ? '' : 's'}`].filter(Boolean).join(', ')
      const all = [...rows, ...finished]
      return (
        `<section class="stack g8"><div class="line"><h2 class="t-head mono">${esc(p.name)}</h2>${today ? `<span class="small muted push">today: ${esc(today)}</span>` : ''}</div>` +
        (all.length ? `<div class="list">${all.join('')}</div>` : '<p class="muted">Nothing open here.</p>') +
        '</section>'
      )
    })
    .join('')
  const blocked = projects.flatMap((p) => (p.blocked || []).map((b) => ({ p, b })))
  const way = blocked.length
    ? `<div class="list">${blocked.map(({ p, b }) => `<div class="row"><div class="b"><div class="line"><span class="sess none">${esc(p.name)}</span><span class="chip wait">Blocked</span></div><div>${esc(blockedText(b, now))}</div></div></div>`).join('')}</div>`
    : '<p class="muted">Nothing is in the way.</p>'
  const notes = (todo.notes || []).map((n) => `<p class="small muted">${esc(n)}</p>`).join('')
  return (
    `<main class="cols" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);padding:24px;gap:32px">` +
    `<div class="stack g24"><h2 class="t-title">${left}${todo.todayLabel ? `<span class="small muted" style="font-weight:400"> · today ${esc(todo.todayLabel)}</span>` : ''}</h2>${leftCol}</div>` +
    `<div class="stack g24"><section class="stack g8"><h2 class="t-head">In the way</h2>${way}</section>${notes}</div></main>`
  )
}

/**
 * The whole page.
 *
 * @param {object} model  `buildModel`'s answer
 * @param {object} opts
 *   - `view`  `status` (default), `project` or `day`
 *   - `row`   the Needs you row shown in the pane, as `<project>/<spec>`;
 *             the first one when it names none
 *   - `day`   `readDay`'s answer, for the day view
 *   - `dayAt` when that answer was read (ms): it is older than the board's
 *   - `refreshing` a newer read is under way; the page says so
 *   - `cssHref` where the design's stylesheet is served (`hubCss().href`)
 */
function renderHubPage(model, { view = 'status', row = null, day = null, dayAt = null, refreshing = false, cssHref = './_hub.css', now = new Date() } = {}) {
  const needs = model.ok ? model.groups.needsYou.length : 0
  const nav = (key, href, label) => `<a class="navl${view === key ? ' on' : ''}" href="${href}"${view === key ? ' aria-current="page"' : ''}>${label}</a>`
  const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  // Two ages, said apart: the board is seconds old, the day can be minutes.
  const read = [`${date}, read ${timeOf(model.readAt)}`, view === 'day' && dayAt ? `day read ${timeOf(new Date(dayAt).toISOString())}` : '', refreshing ? 'reading again' : ''].filter(Boolean).join(', ')
  const pill = needs ? `<a class="pill only-wide" href="./">${needs} need${needs === 1 ? 's' : ''} you</a>` : ''
  const failed = `<main class="stack g24 pad"><section class="state"><strong>The board could not be read</strong><p>${esc(cap(model.reason || ''))}. This says nothing about what is in flight.</p></section></main>`
  let body
  if (view === 'day') body = dayView(day, now)
  else if (!model.ok) body = failed
  else body = view === 'project' ? projectView(model) : statusView(model, { row })
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hub${needs ? ` (${needs})` : ''}</title>
<link rel="stylesheet" href="${esc(cssHref)}">
<style>${CSS}</style>
</head>
<body class="hub">
<header class="top"><span class="brand">Hub</span>${nav('status', './', 'Status')}${nav('project', './?view=project', 'Projects')}${nav('day', './_day', 'Day')}<span class="small muted push" style="margin-right:16px">${esc(read)} · <a href="">refresh</a></span>${pill}</header>
${body}
</body>
</html>
`
}

module.exports = { renderHubPage, rowHtml, needRowHtml, needRowNarrowHtml, statusView, projectView, dayView, paneHtml, segsHtml, keyOf, esc }
