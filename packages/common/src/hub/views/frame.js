'use strict'

/**
 * The frame every hub screen sits in (feat-hub-control-surface phase 1), drawn
 * to the Claude Design canvas (`specs/…/feat-hub-control-surface/design/`,
 * `Main.dc.html`'s `<header class="top">` and `Map.dc.html`):
 *
 * - THE STRIP, on every screen. How fresh the data is, the last self-test,
 *   both plan-limit windows with their reset times, and each machine. A
 *   reading that is missing is a dashed "cannot tell" chip, never a 0% bar or
 *   a blank: an absence is not a reading (`.claude/rules/negative-checks.md`).
 * - THE NAV: the four views that never grow in number (Needs you with its
 *   count, Running, Waiting, Day), then New idea and Start work.
 * - THE TAB BAR, under 760px: the same four views at the foot of the screen,
 *   and the strip folded to one line (one dot, one sentence, to System).
 * - THE PROJECT FILTER: projects are a filter on every view
 *   (`?project=<name>`), never a place to visit.
 * - THE KEYBOARD (`KEYS_JS`): a small script, served at `/_hub.js`, that
 *   enhances the links and buttons already on the page. Everything works with
 *   it off.
 *
 * PURE: a model in, HTML out, every value escaped. It requires nothing from
 * `page.js`, which requires it.
 */

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `09:58` today, `Thu 09:58` this week, `2 Dec 09:58` before or after that. Pure. */
function whenWords(iso, now = new Date()) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return hm
  if (Math.abs(now.getTime() - d.getTime()) < 6 * 24 * 60 * 60 * 1000) return `${DAYS[d.getDay()]} ${hm}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${hm}`
}

/** How long ago, short: `2s`, `3m`, `4h`, `2d`; '' when it cannot be told. Pure. */
function agoWords(iso, now = new Date()) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now.getTime() - t) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

// A board read older than this is drawn amber. The board is cached for 20s
// and served stale while a new read runs, so a minute or two is normal.
const DATA_STALE_MS = 2 * 60 * 1000
// The bars go amber where usage.js's colour steps do.
const { AMBER_AT } = require('../usage.js')

/* -------------------------------------------------------------- the strip */

/**
 * Each part of the strip as `{ key, level, text, title }`. `level` is the
 * dot's: `ok`, `wait`, `needs`, `unk` (cannot tell). Pure.
 */
function dataPart(model, { now, refreshing }) {
  // The first read since the hub started (phase 7): nothing is read yet, which
  // is not a read that failed.
  if (model && model.pending) return { key: 'data', level: 'unk', text: 'Reading every project', title: 'The first read since the hub started is under way' }
  if (!model || !model.ok) return { key: 'data', level: 'needs', text: 'Board not read', title: model && model.reason ? `The board could not be read: ${model.reason}` : 'The board could not be read' }
  const ago = agoWords(model.readAt, now)
  if (!ago) return { key: 'data', level: 'unk', text: 'Data age: cannot tell', title: 'The board read carries no time' }
  const old = now.getTime() - Date.parse(model.readAt) > DATA_STALE_MS
  const again = refreshing ? ' · reading again' : ''
  return { key: 'data', level: old ? 'wait' : 'ok', text: `${old ? 'Read' : 'Live · read'} ${ago} ago${again}`, title: `Read at ${whenWords(model.readAt, now)}` }
}

function testPart(canary, { now }) {
  if (!canary) return { key: 'test', level: 'unk', text: 'Self-test not run', title: 'No self-test has run on this machine: skitterspec canary run' }
  const when = canary.at ? whenWords(canary.at, now) : ''
  const { canaryLine } = require('../canary.js')
  const title = canaryLine(canary).replace(/^canary: /, '')
  if (!canary.ok) return { key: 'test', level: 'needs', text: `Self-test failed${when ? ` ${when}` : ''}`, title }
  return { key: 'test', level: 'ok', text: `Self-test passed${when ? ` ${when}` : ''}`, title }
}

/**
 * One plan-limit window. `ok` is a bar and its reset; anything else is a
 * cannot-tell chip whose title says why, in usage.js's own words.
 */
function windowPart(label, limits, w, { now }) {
  if (!limits) return { key: label, level: 'unk', text: `${label} cannot tell`, title: `${label}: cannot tell — no usage reading` }
  if (limits.state !== 'ok') {
    const read = limits.at ? ` Last read ${whenWords(limits.at, now)}.` : ''
    return { key: label, level: 'unk', text: `${label} cannot tell`, title: `Plan limits: cannot tell — ${limits.why}.${read}` }
  }
  if (!w || w.state !== 'ok') {
    const why = w && w.state === 'reset' ? `reset at ${whenWords(w.resetsAt, now)}, no reading since` : 'not reported'
    return { key: label, level: 'unk', text: `${label} cannot tell`, title: `${label}: cannot tell — ${why}` }
  }
  return { key: label, level: w.pct >= AMBER_AT ? 'wait' : 'ok', pct: w.pct, resetsAt: w.resetsAt || null, text: `${label} ${w.pct}%`, title: `${label} limit ${w.pct}% used` }
}

/**
 * Each machine (this one, then every other one the model's agents name), as
 * `{ id, label, seen, at }`. This machine is the one drawing the page, so it
 * is seen. Another is seen while any of its agents is; one whose agents are
 * all gone is "not seen since" the last of them. Pure.
 *
 * WHAT WOULD FOOL THIS: a machine none of whose agents beat is not listed at
 * all; the model has nothing to name it by. It is left out, never drawn as
 * seen or as gone.
 */
function machinesOf(model) {
  const here = (model && model.machine) || null
  const list = [{ id: here && here.id ? here.id : null, label: (here && here.label) || 'this machine', seen: true, here: true, at: null }]
  const others = new Map()
  for (const a of (model && model.agents) || []) {
    const m = a && a.machine
    if (!m || !m.id || (here && here.id === m.id)) continue
    // A beat with a machine while this hub has no id for its own: nothing
    // says it is another machine, so it is not drawn as one.
    if (!here || !here.id) continue
    const was = others.get(m.id) || { id: m.id, label: m.label || m.id.slice(0, 8), seen: false, here: false, at: null }
    if (a.state !== 'gone') was.seen = true
    if (a.at && (!was.at || Date.parse(a.at) > Date.parse(was.at))) was.at = a.at
    others.set(m.id, was)
  }
  return [...list, ...others.values()]
}

function machineParts(model, { now }) {
  return machinesOf(model).map((m) => {
    if (m.seen) return { key: 'machine', level: 'ok', text: m.label, title: m.here ? 'This machine, drawing this page' : `${m.label}: an agent there is beating` }
    const since = m.at ? whenWords(m.at, now) : ''
    return { key: 'machine', level: 'unk', text: `${m.label} · not seen${since ? ` since ${since}` : ''}`, title: `${m.label}: no agent there has beaten lately. Shown as last read, not as empty.` }
  })
}

/**
 * Every part of the strip, in the canvas's order. Pure.
 *
 * A READING THAT IS MISSING IS NOT A SOURCE THAT IS MISSING. Where the model
 * was joined to a source and it gave nothing (`limits.state: 'none'`, a
 * canary of `null`), the part says cannot tell or not run. Where the page
 * has no such source at all (the key is absent, as on the relay, which is
 * sent no limits, self-test or machine of its own), the part is not drawn:
 * a cannot-tell there would accuse a reading nobody could take.
 */
function stripParts(model, { now = new Date(), refreshing = false } = {}) {
  const has = (k) => Boolean(model) && model[k] !== undefined
  const limits = has('limits') ? model.limits : null
  return [
    dataPart(model, { now, refreshing }),
    ...(has('canary') ? [testPart(model.canary, { now })] : []),
    ...(has('limits') ? [windowPart('5h', limits, limits && limits.fiveHour, { now }), windowPart('7d', limits, limits && limits.sevenDay, { now })] : []),
    ...(has('machine') ? machineParts(model, { now }) : []),
  ]
}

/**
 * The strip folded to one line, for a phone: the worst part's dot and one
 * sentence. Order of worry: the board, the self-test, a machine not seen, a
 * limit at amber, data gone stale, then all is well. A limit nobody can read
 * is said last of the worries: it is common, and the System page has it.
 */
function stripLine(model, opts = {}) {
  const parts = stripParts(model, opts)
  const find = (key, level) => parts.find((p) => p.key === key && p.level === level)
  const worst =
    find('data', 'needs') ||
    find('test', 'needs') ||
    parts.find((p) => p.key === 'machine' && p.level === 'unk') ||
    parts.find((p) => (p.key === '5h' || p.key === '7d') && p.level === 'wait') ||
    find('data', 'wait') ||
    find('data', 'unk') ||
    parts.find((p) => (p.key === '5h' || p.key === '7d') && p.level === 'unk')
  if (!worst) {
    const d = parts[0]
    return { level: 'ok', text: `All well · ${d.text.replace(/^Live · /, '')}` }
  }
  const text = worst.key === '5h' || worst.key === '7d' ? (worst.level === 'unk' ? 'Limits: cannot tell' : `The ${worst.key} limit is at ${worst.pct}%`) : worst.text
  return { level: worst.level === 'ok' ? 'ok' : worst.level, text }
}

const SYSTEM = 'system'

/** One part, drawn: a link to System for the dotted ones, the bar for a limit. */
function partHtml(p, { now }) {
  if (p.key === '5h' || p.key === '7d') {
    if (p.level === 'unk') return `<a class="chip unk" href="${SYSTEM}" title="${esc(p.title)}">${esc(p.text)}</a>`
    const reset = p.resetsAt ? `resets ${esc(whenWords(p.resetsAt, now))}` : ''
    return `<span class="vit" title="${esc(p.title)}">${esc(p.key)} <strong>${p.pct}%</strong><span class="bar${p.level === 'wait' ? ' hot' : ''}"><i style="width:${p.pct}%"></i></span>${reset}</span>`
  }
  return `<a class="vit" href="${SYSTEM}" title="${esc(p.title)}"><span class="dot ${p.level}"></span>${esc(p.text)}</a>`
}

/**
 * The strip: the full line on a wide screen, the one sentence on a phone.
 * Both are drawn; the stylesheet shows one.
 */
function stripHtml(model, { now = new Date(), refreshing = false } = {}) {
  const parts = stripParts(model, { now, refreshing })
  const limits = parts.filter((p) => p.key === '5h' || p.key === '7d')
  const rest = parts.filter((p) => p.key !== '5h' && p.key !== '7d')
  const line = stripLine(model, { now, refreshing })
  const group = limits.map((p) => partHtml(p, { now })).join('')
  return (
    `<div class="strip f fw" role="group" aria-label="Status">` +
    rest.slice(0, 2).map((p) => partHtml(p, { now })).join('') +
    `<span class="f fw limits" role="group" aria-label="${model && model.limits ? 'Plan limits' : 'Limits'}">${group}</span>` +
    rest.slice(2).map((p) => partHtml(p, { now })).join('') +
    `</div>` +
    `<a class="vit strip1" href="${SYSTEM}"><span class="dot ${line.level}"></span>${esc(line.text)}</a>`
  )
}

/* ---------------------------------------------------------------- the nav */

// The four views, in the order of their keys. `href` is relative to the
// page's `<base href="/">`.
const VIEWS = Object.freeze([
  { key: 'needs', label: 'Needs you', path: '', filterPath: 'needs', kbd: '1', icon: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.3M8 10.8v.1' },
  { key: 'running', label: 'Running', path: 'running', kbd: '2', icon: 'M13.5 8A5.5 5.5 0 1 1 8 2.5' },
  { key: 'waiting', label: 'Waiting', path: 'waiting', kbd: '3', icon: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M8 5v3.3l2 1.4' },
  { key: 'day', label: 'Day', path: 'day', kbd: '4', icon: 'M8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6M8 1.5v1M8 13.5v1M1.5 8h1M13.5 8h1' },
])

/** Where a view is, keeping the project filter. Pure. */
function viewHref(key, project = null) {
  const v = VIEWS.find((x) => x.key === key)
  const q = project ? `?project=${encodeURIComponent(project)}` : ''
  if (key === SYSTEM) return `${SYSTEM}${q}`
  if (!v) return `./${q}`
  // The bare `/?project=` is an old address that still redirects to a
  // project's section, so a filtered Needs you lives at `/needs`.
  const p = q && v.filterPath ? v.filterPath : v.path
  return p ? `${p}${q}` : `./${q}`
}

/** The four views, then New idea and Start work. `count` is Needs you's. */
function navHtml({ view = 'needs', count = 0, project = null } = {}) {
  const links = VIEWS.map((v) => {
    const on = v.key === view
    const n = v.key === 'needs' && count ? ` <span class="n">${count}</span>` : ''
    return `<a${on ? ' class="on" aria-current="page"' : ''} href="${esc(viewHref(v.key, project))}" data-key="${v.kbd}">${esc(v.label)}${n}</a>`
  }).join('')
  return `<nav class="nav views" aria-label="Views">${links}</nav>`
}

/**
 * New idea and Start work: where new work comes from, on `i` and `s`. Each
 * opens its panel over the page it is on (phase 5): `here` is that page's
 * own address, and the panel is `?panel=idea` or `?panel=start` on it.
 */
function startButtonsHtml({ project = null, here = null } = {}) {
  const at = here || viewHref('needs', project)
  const href = (kind) => `${at}${at.includes('?') ? '&' : '?'}panel=${kind}`
  return (
    `<a class="btn" href="${esc(href('idea'))}" data-key="i">New idea <span class="kbd">i</span></a>` +
    `<a class="btn" href="${esc(href('start'))}" data-key="s">Start work <span class="kbd">s</span></a>`
  )
}

/**
 * New idea and Start work on a phone (phase 9): the header's buttons fold
 * away with the strip under 760px, so the same two links sit on their own
 * line under it, each a 44px target. They carry no `data-key`: the keys
 * follow the wide buttons, which are always drawn first.
 */
function phoneStartHtml({ project = null, here = null } = {}) {
  const at = here || viewHref('needs', project)
  const href = (kind) => `${at}${at.includes('?') ? '&' : '?'}panel=${kind}`
  return `<nav class="qk f only-narrow" aria-label="New work"><a class="qa" href="${esc(href('start'))}">Start work</a><a class="qa" href="${esc(href('idea'))}">New idea</a></nav>`
}

/** The same four views as a bar at the foot of a phone's screen. */
function tabbarHtml({ view = 'needs', count = 0, project = null } = {}) {
  const links = VIEWS.map((v) => {
    const on = v.key === view
    const n = v.key === 'needs' && count ? `<span class="n">${count}</span>` : ''
    return `<a${on ? ' class="on" aria-current="page"' : ''} href="${esc(viewHref(v.key, project))}"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="${v.icon}"></path></svg><span>${esc(v.label)}${n ? ' ' : ''}${n}</span></a>`
  }).join('')
  return `<nav class="tabbar" aria-label="Views" data-live="tabs">${links}</nav>`
}

/**
 * The project filter: All, then each project, every link keeping the view.
 * Drawn where there is more than one project, or a filter is on (so it can
 * be taken off). `p` focuses it.
 */
function projectFilterHtml({ view = 'needs', projects = [], project = null, path = null } = {}) {
  const names = [...new Set(projects.filter(Boolean))]
  if (names.length < 2 && !project) return ''
  const at = (name) => (path ? `${path}${name ? `?project=${encodeURIComponent(name)}` : ''}` : viewHref(view, name))
  const link = (name, label) => {
    const on = (project || null) === (name || null)
    return `<a class="chip${on ? ' acc' : ''}" href="${esc(at(name))}"${on ? ' aria-current="true"' : ''}>${esc(label)}</a>`
  }
  const unknown = project && !names.includes(project) ? `<span class="chip unk">${esc(project)} · not on the board</span>` : ''
  return `<nav class="pf f fw" aria-label="Projects" data-key="p">${link(null, 'All projects')}${names.map((n) => link(n, n)).join('')}${unknown}</nav>`
}

/**
 * The header: the hub's name, the nav, the strip and the two buttons, as one
 * live section. It carries the title and icon the tab should have, which
 * `BADGE_JS` copies on every live swap (the key `sb` is the one that script
 * and the live client have always used for it).
 */
function headerHtml(model, { view = 'needs', count = 0, project = null, title = 'Hub', icon = '', now = new Date(), refreshing = false, here = null } = {}) {
  return (
    `<header class="top" data-live="sb" data-title="${esc(title)}" data-icon="${esc(icon)}">` +
    `<a class="brand" href="./">Hub</a>${navHtml({ view, count, project })}` +
    `<div class="f fw end hdr">${stripHtml(model, { now, refreshing })}${startButtonsHtml({ project, here })}</div>` +
    phoneStartHtml({ project, here }) +
    `</header>`
  )
}

/* ----------------------------------------------------------- the keyboard */

/**
 * The keyboard (Map.dc.html): `1`–`4` the views, `j`/`k` the next and
 * previous row, Enter the open item's primary button, `o` its spec, `s`
 * Start work, `i` New idea, `p` the project filter, Esc closes a panel.
 *
 * It only ever follows a link or presses a button the page already draws, so
 * with it off nothing is lost. A key pressed while focus is in a field, or
 * with a modifier held, is the browser's. NOTHING DESTRUCTIVE HAS A KEY:
 * Enter never presses a verdict (a form to `_forward/`), a Stop, or anything
 * marked `data-destructive`.
 */
const KEYS_JS = `(function () {
  if (!document.addEventListener || !document.querySelector) return
  function inField(t) {
    if (!t || t === document.body) return false
    if (t.isContentEditable) return true
    return /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')
  }
  function go(el) { if (el && el.href) { window.location.href = el.href; return true } return false }
  function rows() { return Array.prototype.slice.call(document.querySelectorAll('main a.cd, main a.row')) }
  function safe(b) {
    if (!b || b.disabled) return false
    if (b.closest && (b.closest('[data-destructive]') || b.closest('form[action*="_forward/"]'))) return false
    if (b.name === 'stop' || b.value === 'stop') return false
    return true
  }
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    var k = e.key
    // Esc closes a panel, from its text box too: Close is a link back.
    if (k === 'Escape') { if (go(document.querySelector('.sheet [data-close]'))) e.preventDefault(); return }
    if (inField(e.target)) return
    if (k >= '1' && k <= '4') { if (go(document.querySelector('.top .nav [data-key="' + k + '"]'))) e.preventDefault(); return }
    if (k === 's' || k === 'i') { if (go(document.querySelector('.top [data-key="' + k + '"]'))) e.preventDefault(); return }
    if (k === 'p') {
      var f = document.querySelector('[data-key="p"] a')
      if (f) { e.preventDefault(); f.focus() }
      return
    }
    if (k === 'j' || k === 'k') {
      var list = rows()
      if (!list.length) return
      var at = list.indexOf(document.activeElement)
      if (at < 0) at = list.indexOf(document.querySelector('main a.cd.on, main a.row.sel'))
      var next = at < 0 ? 0 : k === 'j' ? Math.min(list.length - 1, at + 1) : Math.max(0, at - 1)
      e.preventDefault()
      list[next].focus()
      return
    }
    if (k === 'o') {
      var a = document.activeElement
      var row = a && a.getAttribute && /[?&]row=/.test(a.getAttribute('href') || '') ? a.getAttribute('href') : null
      var m = row ? /[?&]row=([^&#]+)/.exec(row) : null
      if (m) { e.preventDefault(); window.location.href = 'spec/' + decodeURIComponent(m[1]).split('/').map(encodeURIComponent).join('/'); return }
      var main = document.querySelector('main[data-open]')
      if (main) { e.preventDefault(); window.location.href = main.getAttribute('data-open') }
      return
    }
    if (k === 'Enter') {
      if (e.target && e.target !== document.body) return
      var bs = document.querySelectorAll('#item [data-primary], #item .b.p')
      for (var i = 0; i < bs.length; i++) if (safe(bs[i])) { e.preventDefault(); bs[i].click(); return }
    }
  })
})()`

module.exports = {
  VIEWS,
  DATA_STALE_MS,
  KEYS_JS,
  whenWords,
  agoWords,
  stripParts,
  stripLine,
  stripHtml,
  machinesOf,
  navHtml,
  tabbarHtml,
  startButtonsHtml,
  phoneStartHtml,
  projectFilterHtml,
  headerHtml,
  viewHref,
}
