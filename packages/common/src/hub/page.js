'use strict'

/**
 * The hub page (feat-hub-page, phase 3), drawn to the phase 1 design
 * (`specs/…/feat-hub-page/design/`): tabs over one column, Needs you first,
 * one row per spec saying what it needs.
 *
 * PURE: a model in, HTML out. Every value is escaped — spec names, wait text
 * and prompts all come from files and transcripts the page did not write.
 * No script: the tabs are links, so the page works with JavaScript off and a
 * refresh is a reload.
 */

const { blockedText } = require('../tada/todo.js')

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

// The review page's palette (`assets/review/page.html`), so the two read as
// one product. The light palette is complete on bare :root.
// The palette is the design's (`assets/hub/tokens.css`, linked before this
// block): these names are the ones this page's markup was first written
// against, kept as aliases until the markup itself moves to the design's
// classes (feat-hub-restyle, phase 2). Nothing here names a colour.
const CSS = `
.hub {
  --bg: var(--ground); --fg: var(--ink); --panel: var(--sunken);
  --chip-bg: var(--chip); --chip-fg: var(--chip-ink);
  --flag-fg: var(--needs-ink); --flag-bg: var(--needs-tint);
  --confirm-fg: var(--wait-ink); --confirm-bg: var(--wait-tint);
  --good-fg: var(--done-ink); --good-bg: var(--done-tint);
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 0 14px 64px; }
a { color: var(--accent); }
/* .hub on each: the design's reset (.hub h2 with margin 0) is more
   specific than a bare element rule and would flatten these. */
.hub h1 { font-size: 1.25rem; margin: 0; }
.hub h2 { font-size: .8rem; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 26px 0 8px; }
.hub h2 .n { font-family: var(--mono); color: var(--fg); }
.hub h3 { font-size: 1rem; margin: 0; }
.muted { color: var(--muted); }
.small { font-size: .82rem; }
.mono { font-family: var(--mono); font-size: .85em; overflow-wrap: anywhere; }
header.top { position: sticky; top: 0; z-index: 5; background: var(--bg); border-bottom: 1px solid var(--line); padding: 12px 14px 0; margin: 0 -14px; }
.top-row { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.top-row .when { margin-left: auto; }
nav.tabs { display: flex; gap: 2px; overflow-x: auto; margin-top: 10px; border-bottom: 0; }
nav.tabs a { color: var(--muted); text-decoration: none; padding: 9px 12px; min-height: 44px; white-space: nowrap; border-bottom: 2px solid transparent; }
nav.tabs a[aria-current="page"] { color: var(--fg); border-bottom-color: var(--accent); font-weight: 600; }
nav.tabs .n { font-family: var(--mono); font-size: .78rem; margin-left: 5px; padding: 1px 6px; border-radius: 9px; background: var(--flag-bg); color: var(--flag-fg); }
.chip { display: inline-block; font-size: .74rem; font-family: var(--mono); padding: 1px 7px; border-radius: 9px; background: var(--chip-bg); color: var(--chip-fg); white-space: nowrap; }
.chip.needs { background: var(--flag-bg); color: var(--flag-fg); }
.chip.wait { background: var(--confirm-bg); color: var(--confirm-fg); }
.chip.good { background: var(--good-bg); color: var(--good-fg); }
.rows { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.row { display: block; padding: 11px 12px; border-top: 1px solid var(--line); text-decoration: none; color: inherit; }
.row:first-child { border-top: 0; }
a.row:hover { background: var(--panel); }
.row-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.row-head .spec { font-family: var(--mono); font-size: .9rem; font-weight: 600; overflow-wrap: anywhere; }
.row-what { margin-top: 3px; overflow-wrap: anywhere; }
.row-meta { margin-top: 3px; font-size: .8rem; color: var(--muted); overflow-wrap: anywhere; }
.row.cannot { background: var(--panel); color: var(--muted); }
.empty { padding: 14px 12px; color: var(--muted); border: 1px dashed var(--line); border-radius: 10px; }
.banner { border-radius: 10px; padding: 12px; margin-top: 14px; background: var(--flag-bg); color: var(--flag-fg); }
.banner strong { display: block; }
.project-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; margin: 22px 0 8px; }
details.ready { margin-top: 26px; }
details.ready > summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; gap: 8px; font-size: .8rem; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
`

const HEADINGS = Object.freeze({ needsYou: 'Needs you', running: 'Running', waiting: 'Waiting', done: 'Done today', ready: 'Ready to start' })
const CHIP_CLASS = Object.freeze({ needsYou: 'needs', running: '', waiting: 'wait', done: 'good', ready: '' })

function timeOf(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const SERVE = 'skitterspec spec-env review serve --host 0.0.0.0'

/** One spec, one row. A row with a page to open is a link; the rest are not. */
function rowHtml(r, { showProject = true, showGroup = false } = {}) {
  const chips = [
    showProject ? `<span class="chip">${esc(r.project)}</span>` : '',
    `<span class="spec">${esc(r.spec)}</span>`,
    `<span class="chip ${CHIP_CLASS[r.group] || ''}">${esc(showGroup && r.group === 'ready' ? 'ready' : r.kind)}</span>`,
  ].join('')
  const what = r.text ? `<div class="row-what">${esc(r.text)}</div>` : ''
  const down = r.serverDown
    ? `<div class="row-meta">Its page is not being served. In that project, run: <span class="mono">${esc(SERVE)}</span></div>`
    : ''
  const inner = `<div class="row-head">${chips}</div>${what}${down}`
  return r.url ? `<a class="row" href="${esc(r.url)}">${inner}</a>` : `<div class="row">${inner}</div>`
}

function groupHtml(key, rows, opts) {
  if (!rows.length) return ''
  return `<h2>${esc(HEADINGS[key])} <span class="n">${rows.length}</span></h2>\n<div class="rows">${rows.map((r) => rowHtml(r, opts)).join('\n')}</div>`
}

function cannotTellHtml(list) {
  if (!list.length) return ''
  const rows = list
    .map(
      (c) =>
        `<div class="row cannot"><div class="row-head"><span class="spec">${esc(c.project)}</span><span class="chip">cannot tell</span></div>` +
        `<div class="row-what">${esc(c.reason)}. This says nothing about what is in flight there.</div></div>`,
    )
    .join('\n')
  return `<h2>Could not be read <span class="n">${list.length}</span></h2>\n<div class="rows">${rows}</div>`
}

function readyHtml(rows) {
  if (!rows.length) return ''
  return `<details class="ready"><summary>Ready to start <span class="chip">${rows.length}</span></summary>\n<div class="rows">${rows.map((r) => rowHtml(r)).join('\n')}</div></details>`
}

function statusView(model) {
  const g = model.groups
  const live = g.needsYou.length + g.running.length + g.waiting.length + g.done.length + g.ready.length
  if (!live && !model.cannotTell.length) return '<div class="empty" style="margin-top:22px">Nothing is in flight in any project.</div>'
  const needs = g.needsYou.length ? '' : '<h2>Needs you <span class="n">0</span></h2>\n<div class="empty">Nothing is waiting on you.</div>'
  return [needs, groupHtml('needsYou', g.needsYou), groupHtml('running', g.running), groupHtml('waiting', g.waiting), groupHtml('done', g.done), cannotTellHtml(model.cannotTell), readyHtml(g.ready)]
    .filter(Boolean)
    .join('\n')
}

function projectView(model) {
  if (!model.projects.length && !model.cannotTell.length) return '<div class="empty" style="margin-top:22px">Nothing is in flight in any project.</div>'
  const order = { needsYou: 0, running: 1, waiting: 2, ready: 3, done: 4 }
  const blocks = model.projects.map((p) => {
    const rows = [...p.rows].sort((a, b) => order[a.group] - order[b.group])
    const count = (k) => rows.filter((r) => r.group === k).length
    const parts = [
      count('needsYou') && `${count('needsYou')} need${count('needsYou') === 1 ? 's' : ''} you`,
      count('running') && `${count('running')} running`,
      count('waiting') && `${count('waiting')} waiting`,
      count('ready') && `${count('ready')} ready`,
    ].filter(Boolean)
    return (
      `<div class="project-head"><h3>${esc(p.name)}</h3><span class="muted small">${esc(parts.join(' · '))}</span></div>\n` +
      `<div class="rows">${rows.map((r) => rowHtml(r, { showProject: false, showGroup: true })).join('\n')}</div>`
    )
  })
  return blocks.join('\n') + cannotTellHtml(model.cannotTell)
}

/** The day: where each project was left, what is in the way, and today so far. */
function dayView(day, now = new Date()) {
  if (!day || !day.ok) {
    const why = day && day.reason ? day.reason : 'the day could not be read'
    return `<div class="banner"><strong>The day could not be read.</strong>${esc(why)}. This says nothing about what was done.</div>`
  }
  const todo = day.data || {}
  const projects = Array.isArray(todo.projects) ? todo.projects : []
  const left = todo.leftOff ? `Left off ${esc(todo.leftOff.label || todo.leftOff.day)}` : `Nothing in the last ${esc(todo.lookbackDays || 14)} days`
  const head = `<h2>${left}${todo.todayLabel ? ` · today ${esc(todo.todayLabel)}` : ''}</h2>`
  if (!projects.length) return `${head}\n<div class="empty">Nothing in flight.</div>`
  const blocks = projects.map((p) => {
    const groups = (p.groups || []).map((g) => {
      const name = g.spec ? esc(g.spec) : `${esc(g.branch || '(no branch)')} — no spec`
      const ticket = g.ticket && g.ticket.id ? ` <span class="chip">${esc(g.ticket.id)}</span>` : ''
      const lines = [
        g.left && `<div class="row-what">left: ${esc(g.left)}</div>`,
        g.prompt && `<div class="row-meta">last typed: ${esc(g.prompt)}</div>`,
        g.inFlight && `<div class="row-meta">now: ${esc(g.inFlight.detail || '')}${g.inFlight.next ? ` · next: ${esc(g.inFlight.next)}` : ''}</div>`,
      ]
      return `<div class="row"><div class="row-head"><span class="spec">${name}</span>${ticket}</div>${lines.filter(Boolean).join('')}</div>`
    })
    const blocked = (p.blocked || []).map(
      (b) => `<div class="row"><div class="row-head"><span class="chip wait">blocked</span></div><div class="row-what">${esc(blockedText(b, now))}</div></div>`,
    )
    const finished = (p.finished || []).length
      ? [`<div class="row"><div class="row-head"><span class="chip good">finished</span></div><div class="row-what mono">${esc(p.finished.join(', '))}</div></div>`]
      : []
    const t = p.today || {}
    const today = [t.commits && `${t.commits} commit${t.commits === 1 ? '' : 's'}`, t.moves && `${t.moves} move${t.moves === 1 ? '' : 's'}`].filter(Boolean).join(', ')
    const rows = [...blocked, ...groups, ...finished]
    return (
      `<div class="project-head"><h3>${esc(p.name)}</h3>${today ? `<span class="muted small">today: ${esc(today)}</span>` : ''}</div>\n` +
      (rows.length ? `<div class="rows">${rows.join('\n')}</div>` : '<div class="empty">Nothing open here.</div>')
    )
  })
  const notes = (todo.notes || []).map((n) => `<p class="muted small">${esc(n)}</p>`).join('')
  return `${head}\n${blocks.join('\n')}${notes}`
}

/**
 * The whole page.
 *
 * @param {object} model  `buildModel`'s answer
 * @param {object} opts
 *   - `view`  `status` (default), `project` or `day`
 *   - `day`   `readDay`'s answer, for the day view
 *   - `dayAt` when that answer was read (ms), since it is cached
 *   - `refreshing` a newer read is under way; the page says so
 *   - `cssHref` where the design's stylesheet is served (`hubCss().href`)
 */
function renderHubPage(model, { view = 'status', day = null, dayAt = null, refreshing = false, cssHref = './_hub.css', now = new Date() } = {}) {
  const needs = model.ok ? model.groups.needsYou.length : 0
  const tab = (key, href, label, extra = '') => `<a href="${href}"${view === key ? ' aria-current="page"' : ''}>${label}${extra}</a>`
  const tabs = [
    tab('status', './', 'By status', needs ? ` <span class="n">${needs}</span>` : ''),
    tab('project', './?view=project', 'By project'),
    tab('day', './_day', 'Yesterday &amp; today'),
  ].join('')
  const failed = model.ok
    ? ''
    : `<div class="banner"><strong>The board could not be read.</strong>${esc(model.reason)}. This says nothing about what is in flight.</div>`
  let body
  if (view === 'day') body = dayView(day, now)
  else if (!model.ok) body = ''
  else body = view === 'project' ? projectView(model) : statusView(model)
  const read = view === 'day' && dayAt ? `day read ${timeOf(new Date(dayAt).toISOString())}` : `read ${timeOf(model.readAt)}`
  const fresh = refreshing ? ' · reading again' : ''
  const date = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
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
<main>
<header class="top">
<div class="top-row"><h1>Hub</h1><span class="muted small">${esc(date)}</span><span class="muted small when">${esc(read)}${esc(fresh)} · <a href="">refresh</a></span></div>
<nav class="tabs" aria-label="View">${tabs}</nav>
</header>
${view === 'day' ? '' : failed}
${body}
</main>
</body>
</html>
`
}

module.exports = { renderHubPage, rowHtml, statusView, projectView, dayView, esc }
