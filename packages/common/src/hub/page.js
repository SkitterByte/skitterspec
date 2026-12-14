'use strict'

/**
 * The hub page, in the second design (feat-hub-restyle, decision 4;
 * `specs/…/feat-hub-restyle/design/`). Four places, Now, Today, Parked and
 * Projects, in a sidebar on a wide screen and a bar at the foot of a phone.
 * Both are always in the page and the stylesheet picks one at 760px. One
 * card (`cd`) everywhere: the action type's icon, the spec, the project's
 * badge, the sentence, and the phase bar where the board names a phase.
 *
 * PURE: a model in, HTML out. Every value is escaped — spec names, wait text
 * and start lines all come from files the page did not write.
 *
 * ONE SCRIPT, FOR COPY ONLY. Places and cards are links. A card on Now opens
 * the item at `?row=<project>/<spec>`: beside the list on a wide screen, in
 * its place on a phone. Groups are `details`, so they fold without script.
 * The one script is Copy's (`COPY_JS`), on a page that shows a command, and
 * its buttons are drawn hidden: with script off there is nothing to press
 * and everything else still works.
 *
 * ONE KIND OF ANSWER IS THE HUB'S OWN: a Check (phase 6). Its Yes, Ask later
 * and Stop asking are plain forms that post to `./check/<project>/<spec>`,
 * kept in the hub's state and never in a project, so they work with script
 * off. Everything else the item does is show the spec's own page (phase 5).
 *
 * AND TWO KINDS ARE FORWARDED (feat-hub-verdicts): a committing verdict on a
 * Review row whose page has nothing open on it, and an answer to an open
 * question. Both are plain forms to `./_forward/<project>/<spec>`; the hub
 * sends them to the project's own review server and the item then shows what
 * that server said. On a wide screen a question takes a note or typed text
 * beside its options; on a phone anything typed is done on the spec's page.
 *
 * A SECOND SCRIPT, FOR NEXT FOR YOU ONLY (decisions 6 and 7): it remembers in
 * this browser which items were skipped this visit and steers the Next and
 * Skip links past them. With script off those links still go to the next
 * item in list order.
 */

const { stepsPanelHtml } = require('../env/manual.js')
const { withCode } = require('../env/grant.js')
const { blockedText } = require('../tada/todo.js')
const { addDays, nextMonday, localDate } = require('./state.js')
const { liveScript } = require('../live.js')

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function timeOf(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// The design's icons (NActions.html and the bottom bar). Decorative: the
// type or place is always written beside the icon.
const PATH = Object.freeze({
  question: 'M5.2 6a2.8 2.8 0 1 1 4 2.5C8.3 9 8 9.5 8 10.3M8 13.3v.1',
  review: 'M8 2.5v6M5 5.5h6M5 12.5h6',
  steps: 'M6.5 4H14M6.5 8H14M6.5 12H14M2.4 4h.2M2.4 8h.2M2.4 12h.2',
  pickup: 'M8 2.5v7M5 6.7l3 3 3-3M3 13.3h10',
  continue: 'M5 3.2l7.2 4.8L5 12.8z',
  complete: 'M4 14V2.5M4 3h8.5l-2 3 2 3H4',
  check: 'M3 4h10v9.5H3zM3 7h10M5.5 2.5v3M10.5 2.5v3',
  look: 'M8 2.2L14.5 13.5H1.5zM8 6.5v3.2M8 11.7v.1',
  running: 'M13.5 8A5.5 5.5 0 1 1 8 2.5',
  idle: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M8 5v3.3l2 1.4',
  now: 'M2.5 9h3l1 2h3l1-2h3M2.5 9l2-6h7l2 6v4.5h-11z',
  today: 'M8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6M8 1.5v1M8 13.5v1M1.5 8h1M13.5 8h1M3.4 3.4l.7.7M11.9 11.9l.7.7M3.4 12.6l.7-.7M11.9 4.1l.7-.7',
  parked: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M8 5v3.3l2 1.4',
  projects: 'M2.5 3h3v10h-3zM6.5 3h3v6h-3zM10.5 3h3v8h-3z',
  agents: 'M5.5 6.5a2 2 0 1 0 0-.1M10.5 6.5a2 2 0 1 0 0-.1M2 13c.5-2 2-3 3.5-3s3 1 3.5 3M8.5 11c.6-.7 1.3-1 2-1 1.5 0 3 1 3.5 3',
  remote: 'M5 1.8h6v12.4H5zM7.5 11.8h1',
  fold: 'M6 3l5 5-5 5',
  back: 'M10 3L5 8l5 5',
})
const svg = (name, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 16 16" aria-hidden="true"><path d="${PATH[name] || PATH.look}"></path></svg>`

// What each action type is called on a card.
const TYPE_WORD = Object.freeze({ question: 'Question', review: 'Review', steps: 'Steps', pickup: 'Pick up', continue: 'Continue', complete: 'Complete', check: 'Check', look: 'Look' })
// An agent has stopped until the reader acts: drawn orange (`hot`).
const HOT = new Set(['question', 'review', 'steps'])

const SERVE = 'skitterspec spec-env review serve --host 0.0.0.0'

/**
 * A command to paste, with its Copy button (hidden until the script shows it).
 * The text copied is the `<pre>`'s, exactly as drawn: no prompt, no trailing
 * space.
 */
function commandHtml(text, label = 'sh') {
  return `<div class="sx"><div class="t">${esc(label)}<button class="b gh" type="button" data-copy hidden style="margin-left:auto;color:var(--accent)">Copy</button></div><pre>${esc(text)}</pre></div>`
}

/**
 * Copy (handoff, "Behaviour the pictures cannot show"). `navigator.clipboard`
 * exists only over HTTPS or on localhost, and the hub is usually reached over
 * plain HTTP on the LAN or the tailnet, so the fallback is the common path:
 * a hidden textarea and `execCommand('copy')`. Where even that fails, the
 * command is selected, so a long press or Cmd+C finishes the job.
 */
const COPY_JS = `(function () {
  function select(pre) {
    var range = document.createRange(); range.selectNodeContents(pre)
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range)
  }
  function legacy(text) {
    var t = document.createElement('textarea')
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'
    document.body.appendChild(t); t.select()
    var ok = false
    try { ok = document.execCommand('copy') } catch (e) { ok = false }
    document.body.removeChild(t)
    return ok
  }
  // Wired at load and again for whatever a live swap brings in, since the
  // fresh markup draws its buttons hidden (bug-live-swap-hides-copy).
  function wire(root) {
  root.querySelectorAll('[data-copy]').forEach(function (b) {
    b.hidden = false
    b.addEventListener('click', function () {
      var pre = b.closest('.sx').querySelector('pre')
      var text = pre.textContent
      var said = function (word) { b.textContent = word; setTimeout(function () { b.textContent = 'Copy' }, 2000) }
      var fallback = function () { if (legacy(text)) said('Copied'); else { select(pre); said('Selected') } }
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { said('Copied') }, fallback)
      else fallback()
    })
  })
  }
  wire(document)
  document.addEventListener('live:swap', function (e) { if (e.detail && e.detail.querySelectorAll) wire(e.detail) })
})()`

/**
 * A project's products, in the order its rows name them; empty for a project
 * that declares none (its rows carry no product). Only two or more are worth
 * splitting a project into.
 */
const productsOf = (rows) => [...new Set(rows.map((r) => r.product).filter(Boolean))]

/** What a card's badge says: the project, then its product where it has one of its own. */
function badgeOf(r) {
  if (!r.product || r.product.toLowerCase() === String(r.project).toLowerCase()) return r.project
  return `${r.project} ${cap(r.product)}`
}

const boardHref = (project, product = null) => `./?project=${encodeURIComponent(project)}${product ? `&product=${encodeURIComponent(product)}` : ''}`

/** A row's key, and the address that opens it on Now. */
const keyOf = (r) => `${r.project}/${r.spec}`
const openHref = (r) => `./?row=${encodeURIComponent(keyOf(r))}`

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
  const now = r.group === 'running' ? 'r' : r.group === 'parked' ? 'w' : 'x'
  const cells = Array.from({ length: of }, (_, i) => `<i class="${i < at - 1 ? 'd' : i === at - 1 ? now : 'x'}"></i>`).join('')
  return `<div class="segs" role="img" aria-label="${of} phases, ${at - 1} done">${cells}</div>`
}

function iconFor(r) {
  if (r.type) return r.type
  if (r.group === 'running') return 'running'
  if (r.group === 'done') return 'complete'
  if (r.group === 'parked') return 'parked'
  return 'idle'
}

/* ----------------------------------------------------------------- agents */

const { ageWords } = require('./agents.js')
const { donutSvg, contextDonut } = require('./usage.js')

// What each agent state is called on a chip (feat-agent-names). A gone
// agent is never called working (decision 7).
const AGENT_WORD = Object.freeze({ working: 'Working', waiting: 'Waiting' })
const AGENT_CHIP = Object.freeze({ working: 'run', waiting: 'needs', gone: 'none' })

/** `09:58` today, `Fri 16:20` this week, `2 Dec 16:20` before that. */
function sinceWords(iso, now = new Date()) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hm = timeOf(iso)
  if (d.toDateString() === now.toDateString()) return hm
  if (now.getTime() - d.getTime() < 6 * 24 * 60 * 60 * 1000) return `${DAYS[d.getDay()]} ${hm}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${hm}`
}

/** An agent's session badge, `SKS 1`; a session not yet numbered has none. */
const sessHtml = (a) => (a && a.name ? `<span class="sess">${esc(a.name)}</span>` : '')

/** The Remote Control chip, only for `remote: on` (decision 9). */
const remoteHtml = (a) => (a && a.remote ? `<span class="chip remote">${svg('remote', 'ic')}Remote Control</span>` : '')

/** The agent's state as words: `Waiting 6m`, `Working 3m`, `Not seen since 09:58`. */
function agentState(a, now = new Date()) {
  if (a.state === 'gone') return `Not seen since ${sinceWords(a.at, now)}`
  return `${AGENT_WORD[a.state]} ${ageWords(a.ageMs)}`
}

/** The chip a card's agent slot holds, and the remote chip beside it. */
function agentSlotHtml(a, now = a && a.asOf ? new Date(a.asOf) : new Date()) {
  if (!a) return ''
  return `${contextDonut(a.context)}<span class="chip ${AGENT_CHIP[a.state]}">${esc(agentState(a, now))}</span>${remoteHtml(a)}`
}

/**
 * The plan's limits (feat-hub-context-usage decision 6): always shown on the
 * hub, a ring and its reset for each window. A window with no fresh reading
 * says so in words, never as an empty ring (`usage.js`).
 */
function limitsHtml(limits, now = new Date()) {
  if (!limits) return ''
  if (limits.state !== 'ok') {
    const read = limits.at ? ` Last read ${sinceWords(limits.at, now)}.` : ''
    return `<p class="mu sm13 usage" style="padding:2px 0 12px">Plan limits: cannot tell — ${esc(limits.why)}.${read}</p>`
  }
  const win = (label, w) => {
    if (w.state === 'ok') {
      const reset = w.resetsAt ? ` <span class="small mu">resets ${esc(sinceWords(w.resetsAt, now))}</span>` : ''
      return `<span style="display:inline-flex;align-items:center;gap:6px">${donutSvg(w.pct, { size: 22, label: `${label} limit ${w.pct}% used` })}<span>${label} <strong>${w.pct}%</strong>${reset}</span></span>`
    }
    const why = w.state === 'reset' ? `reset at ${esc(sinceWords(w.resetsAt, now))}, no reading since` : 'not reported'
    return `<span class="small mu">${label}: cannot tell — ${why}</span>`
  }
  return `<div class="usage" role="group" aria-label="Plan limits" style="display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;padding:2px 0 12px">${win('5h', limits.fiveHour)}${win('7d', limits.sevenDay)}</div>`
}

/** The command that brings a gone session back, in the directory it was in. */
function resumeLine(a) {
  return `${a.cwd ? `cd ${shellWord(a.cwd)} && ` : ''}claude --resume ${shellWord(a.session)}`
}
const shellWord = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`)

/**
 * The one card. `href` makes it a link; without one it is a plain box.
 * `badge` is the badge's text: the project and product by default, the
 * product alone on a project's own board, and nothing where it would only
 * repeat the page's heading.
 */
function cardHtml(r, { href = null, on = false, badge = badgeOf(r) } = {}) {
  const say = turnCard(r)
  const type = say.type
  // `stale`: a relay's row from a machine past its heartbeats
  // (feat-hosted-hub-relay-reach-the), greyed and kept. A local row has none.
  const cls = ['cd', say.amber ? 'amber' : '', HOT.has(type) ? 'hot' : '', type === 'check' ? 'chk' : '', on ? 'on' : '', r.group === 'done' ? 'quiet' : '', r.stale ? 'stale' : ''].filter(Boolean).join(' ')
  const word = type ? `<b>${esc(TYPE_WORD[type])}</b>` : ''
  const inner =
    `<span class="ci">${svg(type ? type : iconFor(r))}</span><span class="nn">${sessHtml(r.agent)}${esc(r.spec)}</span>` +
    `${badge ? `<span class="pb">${esc(badge)}</span>` : '<span></span>'}` +
    `<span class="ss">${say.live ? '<span class="live" aria-hidden="true"></span>' : ''}${word}${esc(say.sentence)}</span><span class="tt">${agentSlotHtml(r.agent)}</span>${segsHtml(r)}`
  return href ? `<a class="${cls}" href="${esc(href)}"${on ? ' aria-current="true"' : ''}>${inner}</a>` : `<div class="${cls}">${inner}</div>`
}

/*
 * WHAT A CARD SAYS WHILE A TURN IS POSTED (feat-turn-page). The current
 * item's type, still one of the eight, and how many follow: "Question, then
 * 2 more". An answer the agent is reading says so under Running, with a live
 * dot; one nobody picked up is Look, "Answer not picked up", under Needs you.
 * The groups are the engine's (feat-turn-engine phase 2); only the words are
 * chosen here. No turn: the engine's own type and sentence, as before.
 */
const TURN_CARD_TYPE = Object.freeze({ question: 'question', steps: 'steps', message: 'steps', wait: 'steps', proof: 'steps', review: 'review' })
const READING = new Set(['sent', 'picked-up', 'replying'])

/** How long since, as a receipt says it: `19s`, `2m`, `3h`, `2d`. Pure. */
function shortSince(iso, now = new Date()) {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000))
  if (!Number.isFinite(s)) return ''
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

function turnCard(r) {
  const t = r.turn
  const st = t && t.status ? t.status.state : null
  // THE CARD MIRRORS THE RECEIPT (feat-hub-thread phase 7): who has it and
  // for how long, as the thread's receipt says it.
  const who = (r.agent && r.agent.name) || 'Agent'
  const since = t && t.status ? t.status.since || t.status.sentAt : null
  const ago = since ? ` · ${shortSince(since)}` : ''
  if (st && READING.has(st) && r.group === 'running') return { type: null, sentence: st === 'sent' ? `Sent · waiting for ${who}${ago}` : `◌ ${who} replying${ago}`, live: true }
  if (st === 'not-picked-up' && r.group === 'needsYou') return { type: 'look', sentence: `Not picked up${ago}`, live: false, amber: true }
  if (t && t.current && r.group === 'needsYou' && !st) {
    const more = t.more ? `, then ${t.more} more` : ''
    return { type: TURN_CARD_TYPE[t.current.type] || r.type, sentence: `${t.current.title}${more}`, live: false }
  }
  return { type: r.type, sentence: r.sentence, live: false }
}

/** Where a card goes: the item on Now for a Needs you row, else its page. */
// Every card opens its item on Now, which shows the spec's page inside the
// hub (phase 5). No card links out to a project's server: that address
// carries the project's token, which the browser is never given.
const cardHref = (r) => openHref(r)

const DOT = Object.freeze({ needsYou: 'needs', running: 'run', inProgress: '', parked: 'wait', done: 'done', backlog: '' })
const HEADING = Object.freeze({ needsYou: 'Needs you', running: 'Running', inProgress: 'In progress', parked: 'Parked', done: 'Done today', backlog: 'Backlog' })

/** A group that folds: `details`, open unless told otherwise. */
function foldHtml(key, rows, { open = true, card = (r) => cardHtml(r, { href: cardHref(r) }) } = {}) {
  if (!rows.length) return ''
  return (
    `<details data-fold="${esc(key)}"${open ? ' open' : ''}><summary><span class="dot ${DOT[key]}" style="width:8px;height:8px"></span>${esc(HEADING[key])}<span class="mu">${rows.length}</span>${svg('fold')}</summary>` +
    `<div class="stack g8">${rows.map(card).join('')}</div></details>`
  )
}

/** A project that could not be read: a state of its own, never an empty group. */
function cannotTellHtml(list) {
  return list
    .map(
      (c) =>
        `<section class="state" style="max-width:560px"><h2>${esc(c.project)} could not be read</h2>` +
        `<p class="mu">${esc(cap(c.reason))}. There is no telling what is in flight there.</p></section>`,
    )
    .join('')
}

/* ----------------------------------------------------------------- shell */

function counts(model) {
  const g = model.groups
  const waiting = (model.agents || []).filter((a) => a.state === 'waiting').length
  return { needs: g.needsYou.length, due: g.needsYou.filter((r) => r.type === 'check').length, parked: g.parked.length, waiting }
}

/** The sidebar: the four places, each project with what it holds. */
function sidebarHtml(model, place, { project = null, product = null, readLine = '', phone = null } = {}) {
  const c = counts(model)
  const v = (key, href, label, tail = '') =>
    `<a class="v${place === key ? ' on' : ''}" href="${href}"${place === key ? ' aria-current="page"' : ''}>${label}${tail}</a>`
  const entry = (label, rows, href, on, sub) => {
    const n = rows.filter((r) => r.group === 'needsYou').length
    const live = rows.filter((r) => r.group !== 'done' && r.group !== 'backlog').length
    const tail = n ? `<span class="o">${n}</span>` : `<span>${live || ''}</span>`
    return `<a class="v${sub ? ' sb2' : ''}${on ? ' on' : ''}" href="${esc(href)}"${on ? ' aria-current="page"' : ''}>${esc(label)}${tail}</a>`
  }
  // A project with products lists each under it, as the design draws LSC.
  const projects = model.projects
    .map((p) => {
      const here = place === 'project' && project === p.name
      const products = productsOf(p.rows)
      const subs = products.length > 1 ? products.map((k) => entry(cap(k), p.rows.filter((r) => r.product === k), boardHref(p.name, k), here && product === k, true)).join('') : ''
      return entry(p.name, p.rows, boardHref(p.name), here && (!product || !subs), false) + subs
    })
    .join('')
  const unread = model.cannotTell.map((x) => `<a class="v" href="./?project=${encodeURIComponent(x.project)}">${esc(x.project)}<span>not read</span></a>`).join('')
  return (
    `<nav class="sb" aria-label="Places" data-live="sb">` +
    v('now', './', 'Now', c.needs ? `<span class="o">${c.needs}</span>` : '') +
    v('today', './_day', 'Today') +
    v('parked', './?view=parked', 'Parked', c.due ? `<span class="w2">${c.due} due</span>` : c.parked ? `<span>${c.parked}</span>` : '') +
    v('agents', './?view=agents', 'Agents', c.waiting ? `<span class="o">${c.waiting}</span>` : '') +
    `<div class="cap">Projects</div>${projects}${unread}` +
    phoneHtml(phone) +
    `<div class="mu" style="${phone ? '' : 'margin-top:auto;'}padding:8px 10px;font-size:12px">${esc(readLine)}</div></nav>`
  )
}

/**
 * "Open on your phone" (feat-hub-address, phase 3): the QR code of the best
 * link a phone can reach. Only drawn when the page was opened on this
 * machine's loopback, so `phone` is null everywhere else: on a phone it would
 * point at the page already open. `phone.svg` is the encoder's own SVG, built
 * from a URL the engine composed, and is trusted as markup.
 */
function phoneHtml(phone) {
  if (!phone || !phone.url || !phone.svg) return ''
  return (
    `<details class="phone" style="margin-top:auto;padding:8px 10px"><summary class="mu" style="font-size:12px;cursor:pointer">Open on your phone</summary>` +
    `<div style="width:160px;margin:8px 0">${phone.svg}</div>` +
    `<div class="mu" style="font-size:11px;overflow-wrap:anywhere">${esc(phone.url)}</div></details>`
  )
}

/** The phone's bottom bar: the same four places. */
function barHtml(model, place) {
  const c = counts(model)
  const a = (key, href, label, em = '') =>
    `<a${place === key ? ' class="on" aria-current="page"' : ''} href="${href}">${svg(key)}${label}${em}</a>`
  return (
    `<nav class="nb" aria-label="Places" data-live="nb">` +
    a('now', './', 'Now', c.needs ? `<em>${c.needs}</em>` : '') +
    a('today', './_day', 'Today') +
    a('parked', './?view=parked', 'Parked', c.due ? `<em class="wt">${c.due}</em>` : '') +
    a('projects', './?view=projects', 'Projects') +
    a('agents', './?view=agents', 'Agents', c.waiting ? `<em>${c.waiting}</em>` : '') +
    `</nav>`
  )
}

/* ----------------------------------------------------------------- places */

/** A form that posts one Check answer; `extra` carries the date for Ask later. */
function answerForm(r, answer, label, { cls = 'b', extra = '' } = {}) {
  return `<form method="post" action="${esc(checkAction(r))}" style="display:inline"><input type="hidden" name="answer" value="${answer}">${extra}<button class="${cls}" type="submit">${esc(label)}</button></form>`
}
const checkAction = (r) => `./check/${encodeURIComponent(r.project)}/${encodeURIComponent(r.spec)}`

/**
 * What the reader can say on a Check, or has said (decision 6). A Check asks
 * Yes, Ask later or Stop asking; an answered one says what was said and can
 * be undone. Nothing here changes the spec: `/spec-resume` does that.
 */
function checkHtml(r, now) {
  const undo = (label) => `<div>${answerForm(r, 'undo', label, { cls: 'b gh' })}</div>`
  if (r.check && r.check.answer === 'yes') {
    return `<div class="sec"><h3 style="font-weight:500">Ready to carry on</h3><p class="mu">You said its wait is over. Start an agent with the line below; this moves to Running once it is on it.</p></div>${undo('Undo: it has not happened')}`
  }
  if (r.check && r.check.answer === 'later' && r.group === 'parked') return `<p class="mu">Asking again on ${esc(r.check.until)}.</p>${undo('Ask now instead')}`
  if (r.check && r.check.answer === 'stop') return `<p class="mu">Not asking again. It stays in Parked.</p>${undo('Ask again')}`
  if (r.type !== 'check') return ''
  const later = (label, date) => answerForm(r, 'later', label, { extra: `<input type="hidden" name="until" value="${date}">` })
  const pick = `<form method="post" action="${esc(checkAction(r))}" class="ac" style="display:inline-flex"><input type="hidden" name="answer" value="later"><input class="ta" type="date" name="until" min="${addDays(now, 1)}" required aria-label="Ask again on" style="width:auto"><button class="b" type="submit">Ask then</button></form>`
  return (
    `<div>${answerForm(r, 'yes', 'Yes, carry on', { cls: 'b p' })}</div>` +
    `<div class="sec" style="gap:8px"><h3 style="font-weight:500">Not yet? Ask me again</h3><div style="display:flex;gap:8px;flex-wrap:wrap">${later('Tomorrow', addDays(now, 1))}${later('In 3 days', addDays(now, 3))}${later('Next Monday', nextMonday(now))}${pick}</div></div>` +
    `<div style="border-top:1px solid var(--line);padding-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">${answerForm(r, 'stop', 'Stop asking', { cls: 'b gh' })}<span class="mu sm13">It stays in Parked, with no reminder.</span></div>`
  )
}

/** The page's own address inside the hub, for a spec with a served page. */
// A spec with a posted turn opens at its current item, so every way into the
// item (a card, the arrows, a `?row=` link from elsewhere) lands there.
// A LINK TO A SPEC'S PAGE CARRIES ITS PAIRING CODE where the row has one
// (feat-hub-link-pairs): `r.pair` is set only on a page drawn for a device
// that could not otherwise write, so the browser that follows the link can
// answer that spec. A row with none gets the plain address.
const withPair = (href, r) => (r && r.pair ? withCode(href, r.pair) : href)
const pageSrc = (r) => withPair(`./p/${encodeURIComponent(r.project)}/${encodeURIComponent(r.spec)}${r.turn ? '?tab=turn' : ''}`, r)

/**
 * The previous and next Needs you items, in list order, as links: moving
 * through the list without answering anything.
 */
function arrowsHtml(r, needs) {
  const at = needs.indexOf(r)
  if (at < 0 || needs.length < 2) return ''
  const prev = needs[(at - 1 + needs.length) % needs.length]
  const next = needs[(at + 1) % needs.length]
  const arrow = (to, label, d) => `<a class="ib" href="${esc(openHref(to))}" aria-label="${label}: ${esc(to.spec)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"></path></svg></a>`
  return `<div class="nav">${at + 1} of ${needs.length}${arrow(prev, 'Previous', PATH.back)}${arrow(next, 'Next', PATH.fold)}</div>`
}

/**
 * The opened item: what the row needs, and the spec's own page from its
 * project's review server, inside the hub's shell (decision 3). Where that
 * server is not running there is no page to show, and the item says so with
 * the command that starts it. Shown beside the list on a wide screen and in
 * its place on a phone.
 */
function itemHtml(r, needs = [], now = new Date(), { flow = false } = {}) {
  if (!r) return ''
  // A POSTED TURN, SERVED, IS THE ITEM (feat-turn-page). The spec's page
  // opens at its current item and is the one place to answer it, so the hub
  // draws no question, verdict or steps panel of its own beside it: two forms
  // for one question, in two looks, was the mess this removes. A Check is the
  // hub's own and stays. No turn, or no page: the item as before.
  const turnPage = Boolean(r.served && r.turn)
  const flowing = !turnPage && (flow || Boolean(r.sent && r.sent.ok))
  const answered = checkHtml(r, now) + (turnPage ? '' : sentHtml(r) + (flowing ? nextHtml(r, needs) : '') + verdictsHtml(r))
  const down = r.serverDown
    ? `<section class="state"><h2>Its page is not being served</h2><p class="mu">In that project, run:</p>${commandHtml(SERVE)}</section>`
    : ''
  const blurb = 'Paste this into a new terminal tab. It opens Claude in the right place and picks the spec up.'
  // Beside a page the start line folds away; with no page it is the item.
  const start = !r.start
    ? ''
    : r.served
      ? `<details class="st"><summary>Start an agent on it${svg('fold')}</summary><div class="sec"><p class="mu">${blurb}</p>${commandHtml(r.start)}</div></details>`
      : `<div class="sec"><h3 style="font-weight:500">Start an agent on it</h3><p class="mu">${blurb}</p>${commandHtml(r.start)}</div>`
  // The page in a frame sized to its content (bug-hub-review-view), so the
  // hub page is the only thing that scrolls. Where the card above offers the
  // committing verdicts, the page's own Commit buttons are hidden, so Commit
  // is offered once; Request changes and Discuss stay on the page, which is
  // the only place to mark it up.
  const hideCommit = Boolean(verdictsHtml(r))
  const frame = r.served
    ? `<iframe class="pv" src="${esc(pageSrc(r))}" title="${esc(r.spec)}, its page" scrolling="no" data-fit${hideCommit ? ' data-hide-commit' : ''}></iframe>`
    : ''
  // Who is on it (feat-agent-names): the session's name and state, a panel
  // with the way back when it has gone, and a plain line when nobody is.
  const a = r.agent || null
  const who = !r.worktree || r.group === 'done' || r.group === 'backlog' || r.agent === undefined
    ? ''
    : a
      ? ` ${esc(agentState(a, now))} in terminal tab <strong class="mono">${esc(a.name || a.session.slice(0, 8))}</strong>.`
      : ' No agent on this spec.'
  const gone = a && a.state === 'gone'
    ? `<section class="state"><h2>${esc(a.name || 'Its session')} has not been seen since ${esc(sinceWords(a.at, now))}</h2>` +
      `<p class="mu">It may have stopped or had its tab closed. To bring it back, at your desktop:</p>${commandHtml(resumeLine(a))}</section>`
    : ''
  // The open manual steps, commands and all (feat-manual-steps-inline). A
  // served spec is worked on its own page's Steps tab (feat-spec-page-questions
  // phase 5), so the hub links there; the panel stays only where no page is.
  const steps = turnPage ? '' : r.served ? stepsLinkHtml(r) : stepsPanelHtml(r.spec, r.manual)
  const asked = turnPage ? '' : questionsHtml(r)
  const hosted = hostedHtml(r)
  const said = turnCard(r)
  // A SPEC WITH A THREAD CARRIES ONLY ITS HEADER AND THE THREAD (phase 7):
  // project, name, one meta line, About this spec, and a ⋯ menu holding the
  // ways to start an agent or pair a device. What the item is, and the
  // answer to it, are the thread's; the hub says neither a second time.
  if (turnPage) {
    // The phase line is the engine's own words ("phase 3 of 5"), read as the
    // card's progress strip reads them; without them it says nothing.
    const ph = /\bphase (\d+) of (\d+)\b/.exec(r.text || '')
    const st = r.turn && r.turn.status ? r.turn.status : null
    const waitAt = r.turn && r.turn.current && !st ? r.turn.posted || null : null
    const meta = [
      ph ? `Phase ${esc(ph[1])} of ${esc(ph[2])}` : '',
      a ? esc(a.name || a.session.slice(0, 8)) : '',
      waitAt ? `waiting on you ${esc(shortSince(waitAt, now))}` : r.turn && r.turn.current && !st ? 'waiting on you' : '',
    ].filter(Boolean)
    const menu =
      `<details class="more"><summary class="b gh" aria-label="More">⋯</summary><div class="menu">` +
      (r.start ? `<div class="sec"><h3>Start an agent on it</h3><p class="mu">${blurb}</p>${commandHtml(r.start)}</div>` : '') +
      `<div class="sec"><h3>Pair a device</h3><p class="mu">So a phone can answer without a link: at this machine, run this and open the link it prints on the phone.</p>${commandHtml('skitterspec host pair')}</div>` +
      '</div></details>'
    return (
      `<div class="rh th"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Now</a>` +
      `<div class="a"><span class="tag">${esc(r.project)}</span><h1 class="mono">${esc(r.spec)}</h1>${arrowsHtml(r, needs)}<a class="b gh about" href="${esc(pageSrc(r).replace('?tab=turn', '?tab=summary'))}" target="_self">About this spec</a>${menu}</div>` +
      `<div class="mu sm13 meta">${meta.join(' · ')}${remoteHtml(a)}</div></div>` +
      `${gone || answered || hosted || down ? `<div class="bd">${gone}${answered}${hosted}${down}</div>` : ''}${frame}`
    )
  }
  return (
    `<div class="rh"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Now</a>` +
    `<div class="a"><span class="tag">${esc(badgeOf(r))}</span><h1>${esc(r.spec)}</h1>${arrowsHtml(r, needs)}</div>` +
    `<div class="mu sm13">${said.type ? `${esc(TYPE_WORD[said.type])}: ` : ''}${esc(said.sentence)}${who}${remoteHtml(a)}</div></div>` +
    `<div class="bd${r.served && !answered && !gone && !asked && !steps && !hosted ? ' slim' : ''}">${gone}${answered}${asked}${hosted}${steps}${r.served ? '' : segsHtml(r)}${down}${start}</div>${frame}`
  )
}

/**
 * Fit a framed page to its content, and hide its Commit buttons where the
 * card offers them. The frame is the hub's own proxy, so it is same-origin
 * and its document can be read. WHAT WOULD FOOL THIS: a page the browser
 * will not let us read (a cross-origin redirect). Then nothing is changed
 * and the frame keeps its own scroll, which is how it was before.
 * It listens on the document, not on each frame, and Now always carries it:
 * a frame the live client swaps in later is fitted too. A frame it missed
 * sits at its CSS height with scrolling off, so its foot cannot be reached
 * (bug-hub-fold-collapses).
 */
const FIT_JS = `document.addEventListener('load',function(e){var f=e.target;if(!f||f.tagName!=='IFRAME'||!f.hasAttribute('data-fit'))return;function fit(){try{var d=f.contentDocument;if(!d||!d.documentElement)return;var h=Math.min(d.documentElement.scrollHeight,200000);if(Math.abs(f.offsetHeight-h)>1)f.style.height=h+'px'}catch(e){}}try{var d=f.contentDocument;if(!d)return;if(f.hasAttribute('data-hide-commit')){var s=d.createElement('style');s.textContent='#verdict .v-commit{display:none!important}';d.head.appendChild(s)}fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(d.body)}catch(e){}},true);if(window.addEventListener)window.addEventListener('message',function(e){var m=e.data;if(!m||m.type!=='skitterspec:changes'||e.origin!==location.origin)return;document.body.classList.toggle('ch-wide',Boolean(m.open))})`

const VERDICT_WORD = Object.freeze({ commit: 'Commit', 'commit-continue': 'Commit & Continue' })

// HOSTED SESSIONS (feat-hub-hosted-agents phase 4). A paired device gets the
// fixed verbs as plain form posts to `_drive/<project>`; an unpaired one gets
// one line saying how to pair. A session already working, queued or waiting
// on the reader offers Stop instead of a second start.
const HOSTED_WORD = Object.freeze({ working: 'working', queued: 'queued', waiting: 'waiting on you', interrupted: 'interrupted', ended: 'ended', stopped: 'stopped', failed: 'failed', stalled: 'stopped early' })
const VERB_WORD = Object.freeze({ start: 'Start', next: 'Next phase', resume: 'Resume', complete: 'Complete', pr: 'Open PR' })
const BUSY = new Set(['working', 'queued', 'waiting'])

function verbsFor(r) {
  if (r.group === 'done') return []
  // A backlog spec may already have a worktree (the one `/spec` wrote it
  // in), so the group, not the worktree, says it has not started.
  if (r.group === 'backlog' || !r.worktree) return ['start']
  return r.type === 'complete' ? ['complete', 'pr', 'resume'] : ['next', 'resume']
}

function hostedHtml(r) {
  const h = r.hosted || null
  const state = h ? HOSTED_WORD[h.state] || h.state : null
  // A run that stopped early says why (feat-run-stall-watchdog): the host's
  // one-line reason, or a failed start's error. Escaped: it quotes a session.
  const early = h && (h.state === 'stalled' || h.state === 'failed') ? String((h.stall && h.stall.reason) || h.error || '').slice(0, 200) : ''
  const line = h ? `<p class="mu">Hosted session${h.sessionId ? ` <span class="mono">${esc(h.sessionId.slice(0, 8))}</span>` : ''}: ${esc(state)}${h.wait ? ` (${esc(h.wait.kind)})` : ''}${early ? ` \u2014 ${esc(early)}` : ''}.</p>` : ''
  // A relay's row (feat-hosted-hub-relay-reach-the): no session can be driven
  // from there, so it says the session's state and nothing about pairing.
  if (r.relayed) return h ? `<div class="sec">${line}</div>` : ''
  if (!r.drive) {
    const verbs = verbsFor(r)
    if (!h && !verbs.length) return ''
    return `<div class="sec">${line}<p class="mu sm13">To start an agent on it from here, pair this device: run <span class="mono">skitterspec host pair</span> at the machine and open the link it prints.</p></div>`
  }
  const form = (fields, label, cls = 'b') =>
    `<form method="post" action="${esc(r.drive.action)}" style="display:inline">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}<button class="${cls}" type="submit">${esc(label)}</button></form>`
  const buttons = h && BUSY.has(h.state)
    ? form({ target: r.spec, stop: '1' }, 'Stop', 'b gh')
    : early || (h && h.state === 'stalled')
      ? form({ target: r.spec, verb: 'resume' }, 'Resume', 'b pri')
      : verbsFor(r).map((v, i) => form({ target: r.spec, verb: v }, VERB_WORD[v], i === 0 ? 'b pri' : 'b')).join(' ')
  if (!line && !buttons) return ''
  return `<section class="sec"><h3 style="font-weight:500">Hosted agent</h3>${line}<div class="ac" style="gap:8px;flex-wrap:wrap">${buttons}</div></section>`
}
const forwardAction = (r) => `./_forward/${encodeURIComponent(r.project)}/${encodeURIComponent(r.spec)}`

/**
 * A Review row's verdicts, as plain forms (feat-hub-verdicts, phase 1): only
 * those the engine offered for it, and none once a press was taken, since
 * the row is then waiting on its agent and not on the reader.
 */
function verdictsHtml(r) {
  const list = Array.isArray(r.verdicts) ? r.verdicts.filter((v) => VERDICT_WORD[v]) : []
  if (!list.length || (r.sent && r.sent.ok)) return ''
  const id = r.pressId ? `<input type="hidden" name="passId" value="${esc(r.pressId)}">` : ''
  const buttons = list
    .map((v, i) => `<form method="post" action="${esc(forwardAction(r))}" style="display:inline"><input type="hidden" name="verdict" value="${esc(v)}">${id}<button class="b${i === list.length - 1 ? ' p' : ''}" type="submit">${esc(VERDICT_WORD[v])}</button></form>`)
    .join('')
  return `<section class="sec"><h3 style="font-weight:500">Waiting for your verdict</h3><p class="mu">No notes are open on its page. Send a verdict here, or read the page below first.</p><div class="ac" style="display:flex;gap:8px;flex-wrap:wrap">${buttons}</div></section>`
}

/**
 * What a verdict pressed here became (decision 5), in the words of the
 * project's server: sent only when it said so, and a refusal as it gave it.
 */
function sentHtml(r) {
  const s = r.sent
  if (!s) return ''
  const word = s.answer ? (s.answer.label ? `“${s.answer.label}”` : s.answer.typed ? 'your answer' : 'the answer') : VERDICT_WORD[s.verdict] || s.verdict
  const to = r.agent && r.agent.name ? `${esc(r.agent.name)}` : `${esc(r.project)}'s review server`
  // Queued on a relay (feat-hosted-hub-relay-reach-the): taken by the relay,
  // not yet by the machine, so it says where it is and nothing more.
  if (s.queued) return `<section class="state"><h2>${esc(word)} is queued</h2><p class="mu">It delivers when ${esc(s.machine || 'the machine')} is back, and what its review server says is shown here.</p></section>`
  if (s.ok) {
    if (s.state === 'spent') return `<section class="state"><h2>${esc(word)} was already taken</h2><p class="mu">That press reached ${to} earlier and has been picked up.</p></section>`
    const code = s.code ? ` Its code is <strong class="mono">${esc(s.code)}</strong>.` : ''
    if (s.answer && s.repeated) {
      // Tapped again after it was taken (bug-hub-answer-taps): the first
      // answer is the one on record, so that is what the item says.
      const later = s.repeated.label ? `“${s.repeated.label}”` : 'your later answer'
      const same = s.repeated.label === s.answer.label && !s.repeated.typed
      return `<section class="state"><h2>Answered: ${esc(word)}</h2><p class="mu">${same ? 'Your first tap was taken; the later ones were not needed.' : `${esc(later)} was not taken: the first answer stands.`}${code}</p></section>`
    }
    if (s.answer) return `<section class="state"><h2>Sent ${esc(word)} to ${to}</h2><p class="mu">The agent waiting on this question picks it up.${code}</p></section>`
    return `<section class="state"><h2>Sent ${esc(word)} to ${to}</h2><p class="mu">${s.state === 'waiting' ? 'It was already waiting there.' : 'The agent waiting on this page picks it up.'}${code}</p></section>`
  }
  if (s.kind === 'down') return `<section class="state"><h2>${esc(word)} was not sent</h2><p class="mu">${esc(cap(s.why || ''))}. In that project, run:</p>${commandHtml(s.command || SERVE)}</section>`
  if (s.kind === 'unreachable') return `<section class="state"><h2>Cannot tell whether ${esc(word)} was taken</h2><p class="mu">${esc(cap(s.why || ''))}. Open its page to see.</p></section>`
  return `<section class="state"><h2>${esc(word)} was refused</h2><p class="mu">${to} said:</p><div class="sx"><pre>${esc(s.why || '')}</pre></div></section>`
}

/**
 * The spec's open questions, each with a link to answer it on the spec's page
 * (feat-spec-page-questions), and a line when its question store could not be
 * read. Empty when there is neither.
 */
function questionsHtml(r) {
  const qs = Array.isArray(r.questions) ? r.questions : []
  const unreadable = r.questionsUnreadable
    ? '<section class="state"><h2>Its questions could not be read</h2><p class="mu">The question store will not parse, so any question in it is not shown or counted here.</p></section>'
    : ''
  if (!qs.length) return unreadable
  // A relay's row (feat-hosted-hub-relay-reach-the) has no page to link to,
  // and is answered on the relay while its page is served at the machine.
  const atHome = r.relayed && r.localServed
  const onPage = r.url
    ? `<a class="b" href="${esc(withPair(`${r.url}?tab=questions`, r))}" target="_top">Answer on its page</a>`
    : atHome
      ? '<p class="mu">Answer it on its page, at the machine.</p>'
      : '<p class="mu">Its page is not being served, so answer in its terminal tab.</p>'
  // Answered here only while its project's server is up, and not once an
  // answer was taken: the row then waits on its agent, not on the reader.
  const here = (r.served || atHome) && !(r.sent && r.sent.ok && r.sent.answer)
  const items = qs.map((q) => `<li class="stack g8"><strong>${esc(q.text)}</strong>${q.detail ? `<span class="mu">${esc(q.detail)}</span>` : ''}${here ? answerHtml(r, q) : ''}</li>`).join('')
  // The page link stays for a question the hub cannot answer in place: no
  // server, or an older engine that sent no options.
  const needsPage = !here || qs.some((q) => !(Array.isArray(q.options) && q.options.length) && !q.free)
  return `<section class="sec"><h3 style="font-weight:500">${qs.length === 1 ? 'A question waits for you' : `${qs.length} questions wait for you`}</h3><ul class="stack g8">${items}</ul>${needsPage ? onPage : ''}</section>${unreadable}`
}

/**
 * One question's answer, as a plain form (feat-hub-verdicts, phase 2).
 *
 * THE OPTIONS ARE THE SKILL'S, VERBATIM: its labels and hints, in its order,
 * none pre-selected and none added. An offered unblock is asked as a question
 * with exactly two (the engine's label and Cancel), and a hub that reordered,
 * reworded or pre-pressed one would be choosing for the reader
 * (`.claude/rules/offered-unblocks.md`). Each option is its own submit
 * button, so a press sends that option and nothing has to be selected first.
 *
 * Typed text is a wide screen's (decision 3): a note beside the options, or
 * the answer itself where the question takes free text. On a phone the hub
 * has no pane, so a question answered in words links to its page.
 */
function answerHtml(r, q) {
  const options = Array.isArray(q.options) ? q.options : []
  if (!options.length && !q.free) return ''
  const hidden = `<input type="hidden" name="id" value="${esc(q.id)}">`
  const buttons = options
    // A button that sends looks like one: no radio circle, which promised a
    // pick-then-send the hub never had (bug-hub-answer-taps).
    .map((o) => `<button class="opt" type="submit" name="option" value="${esc(o.value)}" aria-pressed="false"><div><strong>${esc(o.label)}</strong>${o.hint ? `<span class="mu sm13">${esc(o.hint)}</span>` : ''}</div></button>`)
    .join('')
  const field = `${q.id}-text`
  const typed =
    `<div class="stack g8 only-wide"><label class="mu sm13" for="${esc(field)}">${q.free ? (options.length ? 'Add a note, or answer in your own words' : 'Your answer') : 'Add a note'}</label>` +
    `<textarea class="ta" id="${esc(field)}" name="text" rows="2"></textarea>` +
    (q.free ? `<div><button class="b p" type="submit" name="option" value="">Send${options.length ? ' your own words' : ''}</button></div>` : '') +
    '</div>'
  const narrow = q.free && r.url ? `<p class="only-narrow"><a class="b" href="${esc(withPair(`${r.url}?tab=questions`, r))}" target="_top">${options.length ? 'Answer in your own words on its page' : 'Answer on its page'}</a></p>` : ''
  const form = `<form method="post" action="${esc(forwardAction(r))}" class="stack g8" data-one-tap>${hidden}${options.length ? `<div class="stack g8">${buttons}</div>` : ''}${typed}</form>`
  // A free-text question with no options is only a form on a wide screen.
  return options.length ? `${form}${narrow}` : `<div class="only-wide">${form}</div>${narrow}`
}

/**
 * Next for you (feat-hub-verdicts, decision 6): after an answer, the next
 * Needs you item, in list order, from the one just answered. Pure.
 *
 * A row already answered here is passed over, and so is the current one.
 * What was skipped this visit is the browser's to know, so `NEXT_JS` steers
 * past those; with script off the link goes to the next in list order.
 */
function nextFor(r, needs) {
  const at = needs.indexOf(r)
  const order = at < 0 ? needs : [...needs.slice(at + 1), ...needs.slice(0, at)]
  return order.find((x) => x !== r && !(x.sent && x.sent.ok)) || null
}

function nextHtml(r, needs) {
  const key = keyOf(r)
  const keys = needs.map(keyOf)
  const stop = `<a class="b gh" href="${esc(openHref(r))}" data-stop>Stop</a>`
  const next = nextFor(r, needs)
  const answered = r.sent && r.sent.ok
  if (!next) return `<div class="ac" data-flow="${esc(key)}" data-order="${esc(JSON.stringify(keys))}"><span class="mu sm13">${answered ? 'Nothing else needs you.' : 'Next for you: nothing else.'}</span></div>`
  const where = `${needs.indexOf(next) + 1} of ${needs.length}`
  const go = `${openHref(next)}&flow=1`
  const link = answered
    ? `<a class="b p" href="${esc(go)}" data-next>Go on</a>`
    : `<a class="b" href="${esc(go)}" data-next data-skip>Skip for now</a>`
  return `<div class="ac" data-flow="${esc(key)}" data-order="${esc(JSON.stringify(keys))}" style="flex-wrap:wrap"><span class="mu sm13" data-where>Next for you, ${esc(where)}${answered ? `: ${esc(next.spec)}` : ''}</span>${link}${stop}</div>`
}

/**
 * The one script Next for you needs: a skip is remembered for this visit in
 * `sessionStorage`, and the Next and Skip links are pointed past every item
 * skipped. Dependency-free; without it the links still work, in list order.
 */
const NEXT_JS = `(function () {
  var bar = document.querySelector('[data-flow]'); if (!bar) return
  var KEY = 'hub-skipped', here = bar.getAttribute('data-flow'), order
  try { order = JSON.parse(bar.getAttribute('data-order')) } catch (e) { return }
  var skipped = []
  try { skipped = JSON.parse(sessionStorage.getItem(KEY) || '[]') } catch (e) { skipped = [] }
  var link = bar.querySelector('[data-next]'); if (!link) return
  var at = order.indexOf(here), list = at < 0 ? order : order.slice(at + 1).concat(order.slice(0, at))
  var to = null
  for (var i = 0; i < list.length; i++) if (list[i] !== here && skipped.indexOf(list[i]) < 0) { to = list[i]; break }
  if (to) link.href = './?row=' + encodeURIComponent(to) + '&flow=1'
  if (link.hasAttribute('data-skip')) link.addEventListener('click', function () {
    if (skipped.indexOf(here) < 0) skipped.push(here)
    try { sessionStorage.setItem(KEY, JSON.stringify(skipped)) } catch (e) {}
  })
  var stop = bar.querySelector('[data-stop]')
  if (stop) stop.addEventListener('click', function () { try { sessionStorage.removeItem(KEY) } catch (e) {} })
})()`

/**
 * A served spec's open steps as a link to its Steps tab, or '' when it has
 * none or no page. The steps themselves are drawn on that page, one to a
 * screen, with a box for each result.
 */
function stepsLinkHtml(r) {
  const n = r.manual && Array.isArray(r.manual.steps) ? r.manual.steps.length : 0
  if (!n || !r.url) return ''
  return `<section class="sec"><h3 style="font-weight:500">${n === 1 ? 'A manual step waits for you' : `${n} manual steps wait for you`}</h3><a class="b" href="${esc(withPair(`${r.url}?tab=steps`, r))}" target="_top">Work them on its page</a></section>`
}

function nowPlace(model, { row = null, flow = false, readLine = '', now = new Date(), started = false } = {}) {
  const g = model.groups
  // Any card on any place opens here, so the item is looked up in every group.
  const chosen = row ? Object.values(g).flat().find((r) => keyOf(r) === row) || null : null
  const shown = chosen || g.needsYou[0] || null
  const projects = model.projects.length + model.cannotTell.length
  const nothing = g.needsYou.length
    ? ''
    : `<p class="mu" style="padding:6px 0 16px">Nothing needs you. ${projects ? `All ${plural(projects, 'project')} were read at ${esc(timeOf(model.readAt))}.` : 'No spec is in flight.'}</p>`
  const list =
    `<div class="nl" style="padding:12px 14px"><h1 class="only-narrow" style="font-size:20px;padding:4px 0 8px">Now</h1>${limitsHtml(model.limits, now)}${nothing}<div class="secs">` +
    foldHtml('needsYou', g.needsYou, { card: (r) => cardHtml(r, { href: openHref(r), on: r === shown }) }) +
    foldHtml('running', g.running, { card: (r) => cardHtml(r, { href: openHref(r), on: r === shown }) }) +
    foldHtml('inProgress', g.inProgress || [], { open: false, card: (r) => cardHtml(r, { href: openHref(r), on: r === shown }) }) +
    `</div>${cannotTellHtml(model.cannotTell)}<p class="mu sm13 only-narrow" style="padding-top:12px">${esc(readLine)}</p></div>`
  // JUST STARTED FROM THE HUB (feat-hub-followups phase 5): a spec Spec it
  // created is not on the board until its next read, so its item says so,
  // and stays open, rather than showing some other row in its place.
  if (started && row && !chosen) {
    const [proj, spec] = String(row).split('/')
    const wait = `<div class="rh"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Now</a><div class="a"><h1>${esc(spec || row)}</h1></div>` +
      `<div class="mu sm13">${esc(proj || '')}</div></div><div class="bd"><section class="state"><h2>Starting</h2><p class="mu">Its hosted session has started. It shows here, with its first question, once the board is read again, usually within 20 seconds.</p><div><a class="b" href="./?row=${esc(encodeURIComponent(row))}&amp;started=1">Check again</a></div></section></div>`
    return { cls: 'app open', cols: '200px 392px minmax(0,1fr)', body: `${list}<section class="rd" id="item">${wait}</section>` }
  }
  return { cls: `app${chosen ? ' open' : ''}`, cols: '200px 392px minmax(0,1fr)', body: `${list}<section class="rd" id="item">${itemHtml(shown, g.needsYou, now, { flow })}</section>` }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`

/** `2026-12-08` as `8th Dec 26 (Tue)`. */
function dayLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return `${ordinal(d)} ${MONTHS[m - 1]} ${String(y).slice(2)} (${DAYS[date.getDay()]})`
}

/**
 * How far a day is from today, and its colour: `over` once it has passed
 * (red), `soon` within the week (orange), `later` beyond it (blue).
 */
function countdown(iso, today) {
  const at = (s) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  const days = Math.round((at(iso) - at(today)) / 86_400_000)
  if (days < 0) return { words: `${-days}d over`, cls: 'over' }
  if (days === 0) return { words: 'today', cls: 'soon' }
  return { words: `${days}d`, cls: days <= 7 ? 'soon' : 'later' }
}

/**
 * Parked as a calendar (feat-hub-restyle, phase 6, from Reuben's look): every
 * wait with a day, due ones included, under a heading per day, with the date
 * on the left and how far off it is on the right; then the waits on
 * something that has no day. A due wait is a Check, and carries its answers.
 */
function parkedPlace(model, now = new Date()) {
  const g = model.groups
  const today = localDate(now)
  const all = [...g.needsYou.filter((r) => r.type === 'check'), ...g.parked]
  const dated = all.filter((r) => r.on).sort((x, y) => (x.on < y.on ? -1 : x.on > y.on ? 1 : 0))
  // A due Check whose day the engine did not say is still due: it goes first.
  const undated = all.filter((r) => !r.on)
  const dueNoDay = undated.filter((r) => r.type === 'check')
  const rest = undated.filter((r) => r.type !== 'check')
  const card = (r) =>
    cardHtml(r, { href: cardHref(r) }) +
    (r.type === 'check' ? `<div style="display:flex;gap:8px;margin-top:-2px">${answerForm(r, 'yes', 'Yes')}<a class="b" href="${esc(openHref(r))}">Ask later</a></div>` : '')
  const days = [...new Set(dated.map((r) => r.on))]
  const heading = (left, right, cls) => `<div class="dh"><span>${left}</span>${right ? `<span class="dn ${cls}">${esc(right)}</span>` : ''}</div>`
  const calendar =
    (dueNoDay.length ? `<section class="dg">${heading('Due now', '', '')}<div class="stack g8">${dueNoDay.map(card).join('')}</div></section>` : '') +
    days
      .map((day) => {
        const c = countdown(day, today)
        return `<section class="dg">${heading(esc(dayLabel(day)), c.words, c.cls)}<div class="stack g8">${dated.filter((r) => r.on === day).map(card).join('')}</div></section>`
      })
      .join('')
  const col = (label, inner, n) =>
    `<section><div class="ac" style="padding-bottom:10px;font-size:13px"><span class="dot wait" style="width:8px;height:8px"></span>${esc(label)}<span class="mu">${n}</span></div>${inner || '<p class="mu sm13">None.</p>'}</section>`
  const body = all.length
    ? `<div class="kb k4" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;max-width:1160px">${col('By date', calendar, dated.length + dueNoDay.length)}${col('Until something happens', rest.length ? `<div class="stack g8">${rest.map(card).join('')}</div>` : '', rest.length)}</div>`
    : '<p class="mu">Nothing is parked.</p>'
  return {
    cls: 'app',
    cols: '200px minmax(0,1fr)',
    body: `<section class="pg"><h1>Parked</h1><p class="mu sm13" style="padding:4px 0 20px">Waiting on something outside. When one is due it also shows in Needs you, as Check.</p>${body}</section>`,
  }
}

const AGENT_GROUPS = [
  ['waiting', 'Waiting on you', 'needs'],
  ['working', 'Working', 'run'],
  ['gone', 'Not seen for a while', 'none'],
]

/**
 * Agents (feat-agent-names, `design/PHubAgents.html`): every session the
 * heartbeats name, waiting first, each with its spec and how long. One on a
 * spec opens that spec's item on Now; one on no spec is a plain box.
 */
function agentsPlace(model, now = new Date()) {
  const agents = model.agents || []
  const card = (a) => {
    const spec = a.spec ? esc(a.spec) : '<span class="mu">No spec</span>'
    const place = a.spec ? '' : a.cwd ? `<span class="small mu">${esc(a.project || '')}${a.project ? ' · ' : ''}${esc(a.cwd.split(/[\\/]/).pop())}</span>` : ''
    const inner =
      `<span class="ci">${svg(a.state === 'working' ? 'running' : a.state === 'waiting' ? 'idle' : 'parked')}</span>` +
      `<span class="nn">${sessHtml(a)}${spec}</span><span>${a.project ? `<span class="pb">${esc(a.project)}</span>` : ''}</span>` +
      `<span class="ss">${place}</span><span class="tt">${agentSlotHtml(a, now)}</span>`
    const gone = a.state === 'gone'
      ? `<div><p class="mu sm13">${a.spec ? `Its spec, ${esc(a.spec)}, is not stuck on it: any session can pick it up.` : 'It had no spec, so nothing is stuck. Its terminal tab may be closed.'}</p>${commandHtml(resumeLine(a))}</div>`
      : ''
    return a.row ? `<a class="cd${a.state === 'waiting' ? ' hot' : ''}" href="${esc(openHref(a.row))}">${inner}</a>${gone}` : `<div class="cd${a.state === 'gone' ? ' quiet' : ''}">${inner}${gone}</div>`
  }
  const sections = AGENT_GROUPS.map(([state, heading, dot]) => {
    const list = agents.filter((a) => a.state === state)
    if (!list.length) return ''
    return `<details open><summary><span class="dot ${dot}" style="width:8px;height:8px"></span>${esc(heading)}<span class="mu">${list.length}</span>${svg('fold')}</summary><div class="stack g8">${list.map(card).join('')}</div></details>`
  }).join('')
  const unread = model.agentsUnreadable
    ? `<section class="state" style="max-width:560px"><h2>The heartbeats could not be read</h2><p class="mu">${esc(cap(model.agentsUnreadable))}. This says nothing about which agents are running.</p></section>`
    : ''
  const none = !unread && !agents.length
    ? `<p class="mu">No agent has been seen. Sessions show here in a project with <span class="mono">session.title: "agent"</span>, once <span class="mono">skitterspec update</span> has registered the heartbeat.</p>`
    : ''
  return { cls: 'app', cols: '200px minmax(0,1fr)', body: `<section class="pg"><h1 style="padding-bottom:10px">Agents</h1>${limitsHtml(model.limits, now)}${unread}${none}<div class="secs">${sections}</div></section>` }
}

/** Projects on a phone: one line each, saying what it holds. */
function projectsPlace(model) {
  const line = (label, href, words, hot, sub = false) =>
    `<a class="ln2" style="padding:13px 0 13px ${sub ? 20 : 0}px;font-size:${sub ? 15 : 16}px" href="${esc(href)}"><span>${esc(label)}</span><span style="font-size:14px"${hot ? ' class=""' : ' class="mu"'}>${hot ? `<span style="color:var(--needs-ink)">${esc(words)}</span>` : esc(words)}</span></a>`
  const said = (rows) => {
    const n = rows.filter((r) => r.group === 'needsYou').length
    if (n) return [`${n} need${n === 1 ? 's' : ''} you`, true]
    const run = rows.filter((r) => r.group === 'running').length
    const park = rows.filter((r) => r.group === 'parked').length
    return [run ? `${run} running` : park ? `${park} parked` : `${rows.length} in the backlog or done`, false]
  }
  const lines = model.projects.map((p) => {
    const products = productsOf(p.rows)
    const subs = products.length > 1 ? products.map((k) => line(cap(k), boardHref(p.name, k), ...said(p.rows.filter((r) => r.product === k)), true)) : []
    return [line(p.name, boardHref(p.name), ...said(p.rows)), ...subs].join('')
  })
  const unread = model.cannotTell.map((c) => line(c.project, boardHref(c.project), 'could not be read', false))
  const all = [...lines, ...unread]
  return { cls: 'app', cols: '200px minmax(0,1fr)', body: `<section class="pg"><h1 style="padding-bottom:10px">Projects</h1>${all.length ? all.join('') : '<p class="mu">No project has a spec.</p>'}</section>` }
}

// A project's board: its five groups as columns on a wide screen, folding on
// a phone (the stylesheet stacks `.kb` below 760px; `details` fold there).
const BOARD_ORDER = ['backlog', 'parked', 'inProgress', 'running', 'needsYou', 'done']

/**
 * A project's ideas (feat-hub-followups phase 5), with Spec it on a paired
 * device: it posts the idea to the project's host, which names the spec,
 * provisions its worktree and starts a hosted /spec there. An unpaired device
 * sees the list and how to pair. An unreadable list says so, never "none".
 */
function ideasHtml(read, action) {
  if (!read) return ''
  if (read.why) return `<section class="sec" style="max-width:720px;margin-top:20px"><h3 style="font-weight:500">Ideas</h3><p class="mu">Cannot tell: ${esc(read.why)}</p></section>`
  const list = Array.isArray(read.ideas) ? read.ideas : []
  if (!list.length) return ''
  const handle = (x) => (x.identifier ? String(x.identifier) : `idea:${x.id}`)
  const rows = list
    .map((x) => {
      const title = x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)
      const button = action
        ? `<form method="post" action="${esc(action)}" style="display:inline"><input type="hidden" name="target" value="${esc(handle(x))}"><input type="hidden" name="verb" value="spec"><button class="b" type="submit">Spec it</button></form>`
        : ''
      return `<li class="ac" style="justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid var(--line)"><span><span class="mu mono sm13">${esc(handle(x))}</span> ${title}</span>${button}</li>`
    })
    .join('')
  const pair = action ? '' : '<p class="mu sm13">To spec one from here, pair this device: run <span class="mono">skitterspec host pair</span> at the machine and open the link it prints.</p>'
  return `<section class="sec" style="max-width:720px;margin-top:20px"><h3 style="font-weight:500">Ideas <span class="mu">${list.length}</span></h3>${pair}<ul style="list-style:none;margin:0;padding:0">${rows}</ul></section>`
}

function projectPlace(model, name, product = null) {
  const unread = model.cannotTell.find((c) => c.project === name)
  if (unread) return { cls: 'app', cols: '200px minmax(0,1fr)', body: `<section class="pg"><h1>${esc(name)}</h1>${cannotTellHtml([unread])}</section>` }
  const p = model.projects.find((x) => x.name === name)
  if (!p) {
    return { cls: 'app', cols: '200px minmax(0,1fr)', body: `<section class="pg"><h1>${esc(name)}</h1><section class="state" style="max-width:560px;margin-top:16px"><h2>Nothing here</h2><p class="mu">This project has no spec in flight, or is not one the hub reads.</p></section>${ideasHtml((model.ideas || {})[name], (model.ideaDrive || {})[name])}</section>` }
  }
  // Products, where the project has two or more: a pill each, and the board
  // filtered to the one chosen. A product it does not have shows them all.
  const products = productsOf(p.rows)
  const chosen = products.length > 1 && products.includes(product) ? product : null
  const rows = chosen ? p.rows.filter((r) => r.product === chosen) : p.rows
  const of = (k) => rows.filter((r) => r.group === k)
  const badge = (r) => (products.length > 1 && !chosen && r.product ? cap(r.product) : false)
  const pills =
    products.length > 1
      ? `<nav class="pill2" style="margin-left:12px" aria-label="Product"><a${chosen ? '' : ' class="on" aria-current="page"'} href="${esc(boardHref(p.name))}">All</a>${products
          .map((k) => `<a${chosen === k ? ' class="on" aria-current="page"' : ''} href="${esc(boardHref(p.name, k))}">${esc(cap(k))}</a>`)
          .join('')}</nav>`
      : ''
  const wide = BOARD_ORDER.map(
    (k) =>
      `<div><div class="kh"><span class="dot ${DOT[k]}" style="width:8px;height:8px"></span>${esc(HEADING[k])}<span class="mu">${of(k).length}</span></div>` +
      `<div class="col">${of(k).map((r) => cardHtml(r, { href: cardHref(r), badge: badge(r) })).join('')}</div></div>`,
  ).join('')
  const narrow = ['needsYou', 'running', 'inProgress', 'parked', 'done', 'backlog']
    .map((k) => foldHtml(k, of(k), { open: k === 'needsYou' || k === 'running', card: (r) => cardHtml(r, { href: cardHref(r), badge: badge(r) }) }))
    .join('')
  return {
    cls: 'app',
    cols: '200px minmax(0,1fr)',
    body: `<section class="pg"><div class="ac"><a class="b gh only-narrow" href="./?view=projects">${svg('back', 'ic')}</a><h1 style="font-size:20px;line-height:26px">${esc(p.name)}</h1>${pills}</div><div class="kb only-wide">${wide}</div><div class="secs only-narrow" style="padding-top:12px">${narrow}</div>${ideasHtml((model.ideas || {})[p.name], (model.ideaDrive || {})[p.name])}</section>`,
  }
}

/**
 * Today: what is to do, doing, done and coming due, then where each project
 * was left. The board is seconds old and the day can be minutes, so the day
 * says its own read time.
 */
function todayPlace(model, day, { dayAt = null, now = new Date() } = {}) {
  const g = model.groups
  const title = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const said = [
    g.needsYou.length ? `${g.needsYou.length} need${g.needsYou.length === 1 ? 's' : ''} you` : 'Nothing needs you',
    g.running.length ? `${g.running.length} ${g.running.length === 1 ? 'is' : 'are'} running` : '',
    model.cannotTell.length ? `${plural(model.cannotTell.length, 'project')} could not be read` : '',
  ].filter(Boolean).join(', ')
  const col = (dot, label, rows) =>
    `<div><div class="kh"><span class="dot ${dot}" style="width:8px;height:8px"></span>${esc(label)}<span class="mu">${rows.length || ''}</span></div>` +
    `<div class="col">${rows.map((r) => cardHtml(r, { href: cardHref(r) })).join('')}</div></div>`
  const due = [...g.needsYou.filter((r) => r.type === 'check'), ...g.parked]
  const board = model.ok
    ? `<div class="kb k4" style="margin-top:22px">${col('needs', 'To do', g.needsYou.filter((r) => r.type !== 'check'))}${col('run', 'Doing', g.running)}${col('done', 'Done', g.done)}${col('wait', 'Parked', due)}</div>`
    : ''
  return {
    cls: 'app',
    cols: '200px minmax(0,1fr)',
    body: `<section class="pg"><h1>${esc(title)}</h1><p class="mu">${esc(said)}.</p>${board}${dayHtml(day, { dayAt, now })}</section>`,
  }
}

/** Where each project was left, from the to-do digest. */
function dayHtml(day, { dayAt = null, now = new Date() } = {}) {
  const read = dayAt ? ` <span class="mu" style="font-weight:400">read ${esc(timeOf(new Date(dayAt).toISOString()))}</span>` : ''
  const head = (label) => `<h2 class="h" style="padding-top:28px">${esc(label)}${read}</h2>`
  if (!day || !day.ok) {
    const why = day && day.reason ? day.reason : 'the day could not be read'
    return `${head('Where each project was left')}<section class="state" style="max-width:560px;margin-top:10px"><h2>The day could not be read</h2><p class="mu">${esc(cap(why))}. This says nothing about what was done.</p></section>`
  }
  const todo = day.data || {}
  const projects = Array.isArray(todo.projects) ? todo.projects : []
  const label = todo.leftOff ? `Left off ${todo.leftOff.label || todo.leftOff.day}` : `Nothing in the last ${todo.lookbackDays || 14} days`
  if (!projects.length) return `${head(label)}<p class="mu" style="padding-top:6px">No project has a spec open.</p>`
  const lines = projects
    .map((p) => {
      const rows = (p.groups || []).map((g) => {
        const name = g.spec ? esc(g.spec) : `${esc(g.branch || '(no branch)')}, no spec`
        const said = [g.left && `left: ${g.left}`, g.inFlight && g.inFlight.detail && `now: ${g.inFlight.detail}`].filter(Boolean).join(' · ')
        return `<div class="ln2"><span class="mono">${name}</span><span class="mu sm13">${esc(p.name)}</span>${said ? `<p>${esc(said)}</p>` : ''}</div>`
      })
      const finished = (p.finished || []).map((f) => `<div class="ln2"><span class="mono">${esc(f)}</span><span class="mu sm13">${esc(p.name)}</span><p>Finished</p></div>`)
      const blocked = (p.blocked || []).map((b) => `<div class="ln2"><span>${esc(blockedText(b, now))}</span><span class="mu sm13">${esc(p.name)}</span><p>In the way</p></div>`)
      return [...rows, ...finished, ...blocked].join('')
    })
    .join('')
  const notes = (todo.notes || []).map((n) => `<p class="mu sm13">${esc(n)}</p>`).join('')
  return `${head(label)}<div style="max-width:784px;padding-top:6px">${lines || '<p class="mu">Nothing open.</p>'}</div>${notes}`
}

/* ------------------------------------------------------------------ page */

const TITLE = Object.freeze({ now: 'Now', today: 'Today', parked: 'Parked', projects: 'Projects', project: 'Projects', agents: 'Agents' })

/**
 * The whole page.
 *
 * @param {object} model  `buildModel`'s answer
 * @param {object} opts
 *   - `view`     `now` (default), `today`, `parked`, `projects`, `project`
 *                or `agents`
 *   - `row`      on Now, the item opened, as `<project>/<spec>`
 *   - `project`  on `project`, the project whose board to draw
 *   - `product`  on `project`, the one product to show, where it has several
 *   - `day`      `readDay`'s answer, for Today
 *   - `dayAt`    when that answer was read (ms): it is older than the board's
 *   - `refreshing` a newer read is under way; the page says so
 *   - `cssHref`  where the design's stylesheet is served (`hubCss().href`)
 */
/**
 * A tap shows it was taken (bug-hub-answer-taps): the tapped option is marked
 * "Sending…" and every button in its form is held until the page comes back,
 * so a second tap cannot follow the first. Dependency-free; with script off
 * the form still sends, unmarked, as before. The buttons are disabled a tick
 * after submit, since a button disabled before it would not send its value.
 */
const ONE_TAP_JS = `(function () {
  document.querySelectorAll('form[data-one-tap]').forEach(function (f) {
    var sent = false
    f.addEventListener('submit', function (e) {
      if (sent) { e.preventDefault(); return }
      sent = true
      var b = e.submitter
      if (b && b.classList.contains('opt')) {
        b.classList.add('on')
        b.setAttribute('aria-pressed', 'true')
        var s = document.createElement('span')
        s.className = 'mu sm13'
        s.textContent = 'Sending…'
        ;(b.querySelector('div') || b).appendChild(s)
      } else if (b) b.textContent = 'Sending…'
      setTimeout(function () { f.querySelectorAll('button').forEach(function (x) { x.disabled = true }) }, 0)
    })
  })
})()`

/**
 * Is any answer in flight on this hub (feat-turn-page decision 5)? Sent,
 * picked up, being replied to, or not picked up yet: each can change by
 * itself, so the list is worth reading again. Pure.
 */
function answersInFlight(model) {
  return Object.values((model && model.groups) || {})
    .flat()
    .some((r) => r && r.turn && r.turn.status && (READING.has(r.turn.status.state) || r.turn.status.state === 'not-picked-up'))
}

/**
 * The hub's one poll, only while an answer is in flight: read this same
 * address every few seconds and swap in Now's list where it changed, leaving
 * the opened item, and anything typed into it, alone. It stops once the list
 * it read has nothing in flight. Dependency-free; with script off the page
 * is as current as its last load, as before. Each fold keeps the state the
 * reader left it in, and the list is found afresh on every read, since the
 * live client may have replaced it (bug-hub-fold-collapses).
 */
const POLL_JS = `(function () {
  if (!document.querySelector('.nl') || !window.fetch || !window.DOMParser) return
  function foldKey(d) {
    var k = d.getAttribute('data-fold')
    if (k) return k
    var s = d.querySelector('summary')
    return s ? 'summary:' + (s.textContent || '').replace(/\\d+/g, '').trim() : null
  }
  var timer = setInterval(function () {
    fetch(location.href, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : null }).then(function (html) {
      if (!html) return
      var doc = new DOMParser().parseFromString(html, 'text/html')
      var list = document.querySelector('.nl'), fresh = doc.querySelector('.nl')
      if (list && fresh) {
        var mine = {}, have = list.querySelectorAll('details'), got = fresh.querySelectorAll('details'), i, k
        for (i = 0; i < have.length; i++) { k = foldKey(have[i]); if (k) mine[k] = have[i].hasAttribute('open') }
        for (i = 0; i < got.length; i++) { k = foldKey(got[i]); if (k && k in mine) { if (mine[k]) got[i].setAttribute('open', ''); else got[i].removeAttribute('open') } }
        if (fresh.outerHTML !== list.outerHTML) list.parentNode.replaceChild(document.importNode(fresh, true), list)
      }
      if (!doc.body.hasAttribute('data-inflight')) clearInterval(timer)
    }, function () {})
  }, 5000)
})()`

function renderHubPage(model, { view = 'now', row = null, flow = false, project = null, product = null, day = null, dayAt = null, refreshing = false, cssHref = './_hub.css', now = new Date(), paired = false, started = false, phone = null } = {}) {
  const place = TITLE[view] ? view : 'now'
  const c = counts(model)
  const unread = model.cannotTell.map((x) => x.project)
  const readLine = [
    `Read ${timeOf(model.readAt)}.`,
    unread.length ? `${unread.join(', ')} did not answer.` : '',
    model.checksUnreadable ? `Your Check answers cannot be read (${model.checksUnreadable}), so none is applied.` : '',
    model.agentsUnreadable ? `The agents' heartbeats cannot be read (${model.agentsUnreadable}).` : '',
    refreshing ? 'Reading again.' : '',
  ].filter(Boolean).join(' ')
  let shape
  if (!model.ok && place !== 'today') {
    shape = {
      cls: 'app',
      cols: '200px minmax(0,1fr)',
      body: `<section class="pg"><section class="state" style="max-width:560px"><h2>The board could not be read</h2><p class="mu">${esc(cap(model.reason || ''))}. This says nothing about what is in flight.</p><div><a class="b" href="">Try again</a></div></section></section>`,
    }
  } else if (place === 'today') shape = todayPlace(model, day, { dayAt, now })
  else if (place === 'parked') shape = parkedPlace(model, now)
  else if (place === 'projects') shape = projectsPlace(model)
  else if (place === 'agents') shape = agentsPlace(model, now)
  else if (place === 'project') shape = projectPlace(model, project, product)
  else shape = nowPlace(model, { row, flow, readLine, now, started })
  // Just paired (feat-hub-hosted-agents): say so where the device lands,
  // and where the verbs are, since a spec not started is not on Now.
  if (paired && shape.body.includes('<section class="pg">')) {
    const note = '<section class="state" style="max-width:560px;margin-bottom:12px"><h2>This device is paired</h2><p class="mu">Open any spec from its project to start, continue or stop a hosted agent on it.</p></section>'
    shape = { ...shape, body: shape.body.replace('<section class="pg">', `<section class="pg">${note}`) }
  }
  // The bar marks Projects for a project's own board as well.
  const barPlace = place === 'project' ? 'projects' : place
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${c.needs ? `(${c.needs}) ` : ''}${esc(place === 'project' && project ? project : TITLE[place])}</title>
<link rel="stylesheet" href="${esc(cssHref)}">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" href="./_icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Hub">
<meta name="theme-color" content="#0b5fd0">
</head>
<body class="hub c"${answersInFlight(model) ? ' data-inflight' : ''}>
<main class="${shape.cls}" style="grid-template-columns:${shape.cols}" data-live="main">${sidebarHtml(model, place, { project, product, readLine, phone })}${shape.body}</main>
${barHtml(model, barPlace)}\n<script>${COPY_JS}</script>${shape.body.includes('data-flow') ? `\n<script>${NEXT_JS}</script>` : ''}${shape.body.includes('data-one-tap') ? `\n<script>${ONE_TAP_JS}</script>` : ''}${place === 'now' || shape.body.includes('data-fit') ? `\n<script>${FIT_JS}</script>` : ''}${place === 'now' && answersInFlight(model) ? `\n<script>${POLL_JS}</script>` : ''}
${liveScript({ events: './_events', fragment: './_fragment/' })}
</body>
</html>
`
}

module.exports = {
  phoneHtml,
  turnCard,
  answersInFlight,
  POLL_JS,
  FIT_JS,
  ideasHtml,
  limitsHtml,
  answerHtml, verdictsHtml, sentHtml, answerHtml, nextFor, NEXT_JS, renderHubPage, commandHtml, COPY_JS, cardHtml, itemHtml, nowPlace, parkedPlace, projectsPlace, agentsPlace, sinceWords, resumeLine, projectPlace, todayPlace, segsHtml, keyOf, esc, TYPE_WORD }
