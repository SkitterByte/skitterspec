'use strict'

/**
 * The hub page, in the second design's look (feat-hub-restyle, decision 4;
 * `specs/…/feat-hub-restyle/design/`), laid out as one home
 * (feat-hub-agents-home): Needs you, then each project's agents and specs.
 * A sidebar on a wide screen lists the projects; a phone has the list alone,
 * and the stylesheet picks at 760px. One card (`cd`) everywhere: the action type's icon, the spec, the project's
 * badge, the sentence, and the phase bar where the board names a phase.
 *
 * PURE: a model in, HTML out. Every value is escaped — spec names, wait text
 * and start lines all come from files the page did not write.
 *
 * ONE SCRIPT, FOR COPY ONLY. Cards are links. A spec's card opens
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
const { addDays, nextMonday } = require('./state.js')
const { liveScript } = require('../live.js')

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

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
      var box = b.closest('.sx')
      if (!box) return
      var pre = box.querySelector('pre')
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


/** What a card's badge says: the project, then its product where it has one of its own. */
function badgeOf(r) {
  if (!r.product || r.product.toLowerCase() === String(r.project).toLowerCase()) return r.project
  return `${r.project} ${cap(r.product)}`
}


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
const { faviconHref } = require('./icon.js')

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

/**
 * The last canary (feat-run-canary phase 3): one line under the limits, its
 * result, age and the engine it ran on. A failure names the state it waited
 * for and links nothing: the transcript is on this machine, named by
 * `skitterspec canary status`. A scheduled failure is a need, so it is
 * drawn as one and counted.
 */
function canaryHtml(view) {
  if (!view) return ''
  const { canaryLine } = require('./canary.js')
  const text = canaryLine(view).replace(/^canary: /, '')
  if (view.need) return `<p class="sm13 canary need" role="status" style="padding:0 0 12px"><strong>Canary failed.</strong> ${esc(text.replace(/^.*? FAILED /, ''))} Run <span class="mono">skitterspec canary status</span> for the transcript.</p>`
  return `<p class="mu sm13 canary" style="padding:0 0 12px">Canary: ${esc(text)}</p>`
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
  return { needs: g.needsYou.length + (model.canary && model.canary.need ? 1 : 0), due: g.needsYou.filter((r) => r.type === 'check').length, parked: g.parked.length, waiting }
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
// The plain address, always: whoever sees the hub is in (feat-hub-easy-access).
const pageSrc = (r) => `./p/${encodeURIComponent(r.project)}/${encodeURIComponent(r.spec)}${r.turn ? '?tab=turn' : ''}`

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
  // hub page is the only thing that scrolls. The page keeps its own Commit
  // buttons even where the card above offers them (bug-hub-hides-page-commit):
  // under a long diff the card is a screen away, and hiding them left the
  // reader with only Request changes and Discuss where they were reading.
  //
  // A THREAD IS THE EXCEPTION: a chat keeps its reply box at the foot of the
  // window and scrolls its messages above it, and a frame grown to fit its
  // content has no foot to keep it at. So a thread's frame takes the rest of
  // the window and scrolls inside, the one thing that does (`data-thread`).
  const frame = !r.served
    ? ''
    : turnPage
      ? `<iframe class="pv" src="${esc(pageSrc(r))}" title="${esc(r.spec)}, its page" data-thread></iframe>`
      : `<iframe class="pv" src="${esc(pageSrc(r))}" title="${esc(r.spec)}, its page" scrolling="no" data-fit></iframe>`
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
  const hosted = hostedHtml(r) + assignHtml(r)
  const said = turnCard(r)
  // A SPEC WITH A THREAD CARRIES ONLY ITS HEADER AND THE THREAD (phase 7):
  // project, name, one meta line, About this spec, and a ⋯ menu holding the
  // way to start an agent. What the item is, and the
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
    // An empty menu is no menu: with no start command there is nothing under ⋯.
    const menu = r.start
      ? `<details class="more"><summary class="b gh" aria-label="More">⋯</summary><div class="menu">` +
        `<div class="sec"><h3>Start an agent on it</h3><p class="mu">${blurb}</p>${commandHtml(r.start)}</div>` +
        '</div></details>'
      : ''
    return (
      `<div class="rh th"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Home</a>` +
      `<div class="a"><span class="tag">${esc(r.project)}</span><h1 class="mono">${esc(r.spec)}</h1>${arrowsHtml(r, needs)}<a class="b gh about" href="${esc(pageSrc(r).replace('?tab=turn', '?tab=summary'))}" target="_self">About this spec</a>${menu}</div>` +
      `<div class="mu sm13 meta">${meta.join(' · ')}${remoteHtml(a)}</div></div>` +
      `${gone || answered || hosted || down ? `<div class="bd">${gone}${answered}${hosted}${down}</div>` : ''}${frame}`
    )
  }
  return (
    `<div class="rh"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Home</a>` +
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
const FIT_JS = `document.addEventListener('load',function(e){var f=e.target;if(!f||f.tagName!=='IFRAME'||!f.hasAttribute('data-fit'))return;function fit(){try{var d=f.contentDocument;if(!d||!d.documentElement)return;var h=Math.min(d.documentElement.scrollHeight,200000);if(Math.abs(f.offsetHeight-h)>1)f.style.height=h+'px'}catch(e){}}try{var d=f.contentDocument;if(!d)return;fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(d.body)}catch(e){}},true);if(window.addEventListener)window.addEventListener('message',function(e){var m=e.data;if(!m||m.type!=='skitterspec:changes'||e.origin!==location.origin)return;document.body.classList.toggle('ch-wide',Boolean(m.open))})`

const VERDICT_WORD = Object.freeze({ commit: 'Commit', 'commit-continue': 'Commit & Continue' })

// HOSTED SESSIONS (feat-hub-hosted-agents phase 4). The page gets the fixed
// verbs as plain form posts to `_drive/<project>`; a row with no drive action
// says only the session's state. A session already working, queued or waiting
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

// The verbs Enter may press on Needs you (feat-hub-control-surface phase 2):
// those that start or carry on a run. Complete and Open PR land or push, so
// they are never a key's to press.
const SAFE_VERB = new Set(['start', 'next', 'resume'])

function hostedHtml(r, { primary = false } = {}) {
  const h = r.hosted || null
  const state = h ? HOSTED_WORD[h.state] || h.state : null
  // A run that stopped early says why (feat-run-stall-watchdog): the host's
  // one-line reason, or a failed start's error. Escaped: it quotes a session.
  const early = h && (h.state === 'stalled' || h.state === 'failed') ? String((h.stall && h.stall.reason) || h.error || '').slice(0, 200) : ''
  const line = h ? `<p class="mu">Hosted session${h.sessionId ? ` <span class="mono">${esc(h.sessionId.slice(0, 8))}</span>` : ''}: ${esc(state)}${h.wait ? ` (${esc(h.wait.kind)})` : ''}${early ? ` \u2014 ${esc(early)}` : ''}.</p>` : ''
  // A relay's row (feat-hosted-hub-relay-reach-the): no session can be driven
  // from there, so it says the session's state and nothing more. Nor can a
  // row drawn with no drive action.
  if (r.relayed || !r.drive) return h ? `<div class="sec">${line}</div>` : ''
  const form = (fields, label, cls = 'b') => {
    const mark = !primary ? '' : fields.verb && SAFE_VERB.has(fields.verb) && /\bpri\b/.test(cls) ? ' data-primary' : fields.verb && !SAFE_VERB.has(fields.verb) ? ' data-destructive' : ''
    return `<form method="post" action="${esc(r.drive.action)}" style="display:inline">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}<button class="${cls}" type="submit"${mark}>${esc(label)}</button></form>`
  }
  const buttons = h && BUSY.has(h.state)
    ? form({ target: r.spec, stop: '1' }, 'Stop', 'b gh')
    : early || (h && h.state === 'stalled')
      ? form({ target: r.spec, verb: 'resume' }, 'Resume', 'b pri')
      : verbsFor(r).map((v, i) => form({ target: r.spec, verb: v }, VERB_WORD[v], i === 0 ? 'b pri' : 'b')).join(' ')
  if (!line && !buttons) return ''
  return `<section class="sec"><h3 style="font-weight:500">Hosted agent</h3>${line}<div class="ac" style="gap:8px;flex-wrap:wrap">${buttons}</div></section>`
}
// ASSIGN TO AN IDLE AGENT (feat-hub-assign). Only agents the hub proved idle
// are listed; a pending assignment says how it is going instead; a hub that
// cannot write offers no names it could not send to. With nobody idle, nothing is
// offered here (phase 2 adds the ways to get another agent).
const ASSIGNING_WORD = Object.freeze({ assigning: 'assigning…', 'didnt-take': "didn't take — it has not picked the spec up" })
function assignHtml(r) {
  const a = r.assign
  if (!a) return ''
  if (a.pending && a.pending.state === 'assigning') return `<section class="sec"><p class="mu" data-assign="pending">Assigned to <strong class="mono">${esc(a.pending.name || 'an agent')}</strong>: assigning…</p></section>`
  const tookNot = a.pending ? `<p class="mu" data-assign="didnt-take">Assigned to <strong class="mono">${esc(a.pending.name || 'an agent')}</strong>: ${esc(ASSIGNING_WORD['didnt-take'])}.</p>` : ''
  if (!a.agents.length) return tookNot ? `<section class="sec">${tookNot}</section>` : ''
  if (!a.action) return tookNot ? `<section class="sec">${tookNot}</section>` : ''
  const options = a.agents.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')
  return (
    `<section class="sec"><h3 style="font-weight:500">Assign to an idle agent</h3>${tookNot}` +
    `<form method="post" action="${esc(a.action)}" class="ac" style="gap:8px;flex-wrap:wrap"><input type="hidden" name="spec" value="${esc(r.spec)}">` +
    `<select name="agent" aria-label="Agent">${options}</select><button class="b pri" type="submit">Assign</button></form>` +
    `<p class="mu sm13">It runs <span class="mono">${esc(a.verb)}</span>.</p></section>`
  )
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
    ? `<a class="b" href="${esc(`${r.url}?tab=questions`)}" target="_top">Answer on its page</a>`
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
  const narrow = q.free && r.url ? `<p class="only-narrow"><a class="b" href="${esc(`${r.url}?tab=questions`)}" target="_top">${options.length ? 'Answer in your own words on its page' : 'Answer on its page'}</a></p>` : ''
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
  return `<section class="sec"><h3 style="font-weight:500">${n === 1 ? 'A manual step waits for you' : `${n} manual steps wait for you`}</h3><a class="b" href="${esc(`${r.url}?tab=steps`)}" target="_top">Work them on its page</a></section>`
}

/*
 * THE HOME (feat-hub-agents-home). One place: what needs you across every
 * project, then each project's agents and its specs by group, then its
 * ideas. Two other pages hang off it, each one tap away: an agent's feed
 * (`./agent/<project>/<name>`) and a spec's page, opened as the item at
 * `?row=<project>/<spec>` beside the list on a wide screen and in its place on
 * a phone. Now, Today, Parked, Projects and Agents are gone: their addresses
 * redirect here (`server.js`), and Today and Parked are filters on the spec
 * lists (`?only=today|parked`).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A project's section on the home: an anchor a redirect can land on. */
const sectionId = (name) => `p-${String(name).replace(/[^A-Za-z0-9_-]+/g, '-')}`

/** The project an agent is in, as the board names it. Lazy: agentpage.js requires this file. */
const projectOf = (a, model) => require('./agentpage.js').projectOfAgent(a, model)
const agentHref = (project, name) => `./agent/${encodeURIComponent(project)}/${encodeURIComponent(name)}`

/** Where an agent opens: its feed page, where it has a name and a project. */
function agentLink(a, model) {
  const project = projectOf(a, model)
  return a && a.name && project ? agentHref(project, a.name) : null
}

/*
 * NEEDS YOU, OLDEST FIRST, ACROSS PROJECTS (decision 2). Each entry is a
 * board row that needs you, or an agent waiting on you with no such row.
 * Oldest is by the waiting agent's `at`; an entry with no age to sort by
 * keeps the board's order, after the ones that have one, since a guess at
 * its age would put it somewhere it may not belong.
 */
function needsEntries(model) {
  const rows = model.groups.needsYou.map((r, i) => ({ row: r, agent: r.agent || null, i }))
  const onRow = new Set(rows.map((e) => e.agent && e.agent.session).filter(Boolean))
  const loose = (model.agents || []).filter((a) => a.state === 'waiting' && !a.row && !onRow.has(a.session)).map((a, i) => ({ row: null, agent: a, i: rows.length + i }))
  const at = (e) => (e.agent && e.agent.state === 'waiting' && Date.parse(e.agent.at)) || null
  return [...rows, ...loose].sort((x, y) => {
    const a = at(x)
    const b = at(y)
    if (a && b) return a - b || x.i - y.i
    if (a) return -1
    if (b) return 1
    return x.i - y.i
  })
}

/** One Needs you entry: the agent, the spec and the need, opening the agent's page. */
function needCardHtml(e, model, shown) {
  if (e.row) {
    const href = (e.agent && agentLink(e.agent, model)) || openHref(e.row)
    return cardHtml(e.row, { href, on: e.row === shown })
  }
  const a = e.agent
  const href = agentLink(a, model)
  const inner =
    `<span class="ci">${svg('idle')}</span><span class="nn">${sessHtml(a)}<span class="mu">No spec</span></span>` +
    `<span>${a.project ? `<span class="pb">${esc(a.project)}</span>` : ''}</span><span class="ss"><b>Waiting</b>On you</span><span class="tt">${agentSlotHtml(a)}</span>`
  return href ? `<a class="cd hot" href="${esc(href)}">${inner}</a>` : `<div class="cd hot">${inner}</div>`
}

/** An agent's card in its project: its feed page one tap away. */
function agentCardHtml(a, model, now) {
  const spec = a.spec ? esc(a.spec) : '<span class="mu">No spec</span>'
  const where = a.spec || !a.cwd ? '' : `<span class="small mu">${esc(a.cwd.split(/[\\/]/).pop())}</span>`
  const inner =
    `<span class="ci">${svg(a.state === 'working' ? 'running' : a.state === 'waiting' ? 'idle' : 'parked')}</span>` +
    `<span class="nn">${sessHtml(a)}${spec}</span><span></span>` +
    `<span class="ss">${where}</span><span class="tt">${agentSlotHtml(a, now)}</span>`
  const href = agentLink(a, model) || (a.row ? openHref(a.row) : null)
  const cls = `cd${a.state === 'waiting' ? ' hot' : ''}${a.state === 'gone' ? ' quiet' : ''}`
  return href ? `<a class="${cls}" href="${esc(href)}">${inner}</a>` : `<div class="${cls}">${inner}</div>`
}

// A project's spec groups, in the home's order. Needs you is not among
// them: it is the strip at the top. In progress with no live agent is said
// as such (feat-agent-liveness phase 3).
const SPEC_GROUPS = ['running', 'inProgress', 'backlog', 'parked', 'done']
const SPEC_HEADING = Object.freeze({ running: 'Running', inProgress: 'In progress, no agent', backlog: 'Backlog', parked: 'Parked', done: 'Done today' })
// The filters (decision 1): Today is what moved today, Parked what waits.
// Running (feat-hub-control-surface phase 1) is the third: what is in flight.
const ONLY = Object.freeze({ today: ['running', 'done'], parked: ['parked'], running: ['running', 'inProgress'], waiting: ['parked', 'backlog'] })
// Waiting is what is not moving on purpose: parked, and not started yet.
const ONLY_WORD = Object.freeze({ today: 'Today', parked: 'Parked', running: 'Running', waiting: 'Waiting' })
const ONLY_PILL = Object.freeze({ today: 'today', parked: 'parked', waiting: 'parked' })

function specGroupHtml(project, group, rows, { open, shown }) {
  if (!rows.length) return ''
  return (
    `<details data-fold="${esc(`${project}:${group}`)}"${open ? ' open' : ''}><summary><span class="dot ${DOT[group]}" style="width:8px;height:8px"></span>${esc(SPEC_HEADING[group])}<span class="mu">${rows.length}</span>${svg('fold')}</summary>` +
    `<div class="stack g8">${rows.map((r) => cardHtml(r, { href: openHref(r), on: r === shown, badge: r.product ? cap(r.product) : false })).join('')}</div></details>`
  )
}

/** The filter links: All, Today, Parked, each keeping the reader at this project. */
function filtersHtml(name, only) {
  const link = (filter, label) => {
    const on = (only || null) === filter
    const href = `./${filter ? `?only=${filter}` : ''}#${sectionId(name)}`
    return `<a${on ? ' class="on" aria-current="true"' : ''} href="${esc(href)}">${label}</a>`
  }
  return `<nav class="pill2" aria-label="Show">${link(null, 'All')}${link('today', 'Today')}${link('parked', 'Parked')}</nav>`
}

/**
 * One project's section: its agents, then its specs by group, then its
 * ideas. A project with nothing in it says so in one line, and nothing
 * else: an empty group is never drawn as one.
 */
function projectHtml(p, model, { only, shown, open, agents, now }) {
  const groupsShown = only && ONLY[only] ? ONLY[only] : SPEC_GROUPS
  const of = (group) => p.rows.filter((r) => r.group === group)
  const needs = of('needsYou').length
  const live = p.rows.filter((r) => r.group === 'running' || r.group === 'inProgress').length
  const tail = needs ? `<span class="o">${needs}</span>` : `<span class="mu">${live || ''}</span>`
  const agentList = agents.length
    ? `<section class="sec"><h3 class="mu sm13" style="font-weight:500">Agents <span class="mu">${agents.length}</span></h3><div class="stack g8">${agents.map((a) => agentCardHtml(a, model, now)).join('')}</div></section>`
    : ''
  const groups = groupsShown.map((group) => specGroupHtml(p.name, group, of(group), { open: group === 'running' || group === 'parked', shown })).join('')
  const empty = !agentList && !p.rows.length ? '<p class="mu sm13">Nothing in flight.</p>' : ''
  const filtered = only && ONLY[only] && !groups && p.rows.length ? `<p class="mu sm13">Nothing ${esc(ONLY_WORD[only].toLowerCase())}.</p>` : ''
  const ideas = ideasHtml((model.ideas || {})[p.name], (model.ideaDrive || {})[p.name])
  return (
    `<section class="proj" id="${esc(sectionId(p.name))}"><details data-fold="${esc(`project:${p.name}`)}"${open ? ' open' : ''}>` +
    `<summary><span class="dot ${needs ? 'needs' : live ? 'run' : ''}" style="width:8px;height:8px"></span><span class="pn">${esc(p.name)}</span>${tail}${svg('fold')}</summary>` +
    `<div class="stack g8" style="padding:4px 0 14px">${filtersHtml(p.name, ONLY_PILL[only] || null)}${agentList}${groups}${empty}${filtered}${ideas}</div></details></section>`
  )
}

/**
 * The home's list and item (feat-hub-agents-home), which every view drew
 * from until its own phase replaces it (feat-hub-control-surface phase 1):
 * `title` heads the list, `needs: false` leaves the Needs you strip out (a
 * view that is not Needs you), and `item: false` draws the list alone.
 */
function homePlace(model, { row = null, flow = false, readLine = '', now = new Date(), started = false, only = null, title = null, needs: withNeeds = true, item: withItem = true } = {}) {
  const g = model.groups
  // Any card opens here, so the item is looked up in every group.
  const chosen = row ? Object.values(g).flat().find((r) => keyOf(r) === row) || null : null
  const shown = chosen || g.needsYou[0] || null
  const entries = needsEntries(model)
  const strip = !withNeeds
    ? ''
    : entries.length
    ? `<section class="needs" aria-label="Needs you"><details data-fold="needsYou" open><summary><span class="dot needs" style="width:8px;height:8px"></span>Needs you<span class="mu">${entries.length}</span>${svg('fold')}</summary><div class="stack g8">${entries.map((e) => needCardHtml(e, model, shown)).join('')}</div></details></section>`
    : `<p class="mu" style="padding:6px 0 16px">Nothing needs you.${model.projects.length ? ` Read at ${esc(timeOf(model.readAt))}.` : ''}</p>`
  // Agents by project. One whose project is not a section here is listed
  // after them, so every agent is still one tap away.
  const names = new Set(model.projects.map((p) => p.name))
  const agentsBy = new Map()
  const elsewhere = []
  for (const a of model.agents || []) {
    const p = projectOf(a, model)
    if (p && names.has(p)) {
      if (!agentsBy.has(p)) agentsBy.set(p, [])
      agentsBy.get(p).push(a)
    } else elsewhere.push(a)
  }
  // A project with a need opens first, and open; one that is running opens
  // too. Then the rest, closed, and last the ones with nothing at all.
  const weight = (p) => {
    if (p.rows.some((r) => r.group === 'needsYou')) return 0
    if (p.rows.some((r) => r.group === 'running') || (agentsBy.get(p.name) || []).some((a) => a.state !== 'gone')) return 1
    return p.rows.length || (agentsBy.get(p.name) || []).length ? 2 : 3
  }
  const ordered = model.projects.map((p, i) => ({ p, i })).sort((x, y) => weight(x.p) - weight(y.p) || x.i - y.i).map((x) => x.p)
  const single = model.projects.length === 1
  // A view that is not Needs you leaves out a project with nothing of its
  // group, no agent and no idea: a section saying "nothing" is not news.
  const shownGroups = only && ONLY[only] ? ONLY[only] : null
  const has = (p) => {
    if (!title || !shownGroups) return true
    const ideas = (model.ideas || {})[p.name]
    return p.rows.some((r) => shownGroups.includes(r.group)) || (agentsBy.get(p.name) || []).length > 0 || Boolean(ideas && (ideas.why || (ideas.ideas || []).length))
  }
  const sections = ordered
    .filter(has)
    .map((p) => projectHtml(p, model, { only, shown, open: single || weight(p) < 2 || Boolean(shown && shown.project === p.name), agents: agentsBy.get(p.name) || [], now }))
    .join('')
  const others = elsewhere.length
    ? `<section class="proj"><details data-fold="project:(elsewhere)"><summary><span class="dot" style="width:8px;height:8px"></span><span class="pn">Other agents</span><span class="mu">${elsewhere.length}</span>${svg('fold')}</summary><div class="stack g8" style="padding:4px 0 14px">${elsewhere.map((a) => agentCardHtml(a, model, now)).join('')}</div></details></section>`
    : ''
  const unreadAgents = model.agentsUnreadable
    ? `<p class="mu sm13">The agents' heartbeats could not be read (${esc(model.agentsUnreadable)}). This says nothing about which agents are running.</p>`
    : ''
  const none = !model.projects.length && !model.cannotTell.length
    ? '<p class="mu">No project has been seen on this machine yet.</p>'
    : title && !sections && !others && model.projects.length
      ? `<p class="mu">Nothing ${esc((ONLY_WORD[only] || title).toLowerCase())} in ${model.projects.length === 1 ? esc(model.projects[0].name) : 'any project'}.</p>`
      : ''
  // The plan's limits and the last self-test are the strip's now, on every
  // screen; a failed scheduled self-test is a need, so Needs you still says it.
  const canary = withNeeds && model.canary && model.canary.need ? canaryHtml(model.canary) : ''
  // Where New idea and Start work land until their sheets are built: the
  // backlog and each project's ideas are on Waiting.
  const lede = only === 'waiting'
    ? '<p class="mu sm13" id="start">Start work from Backlog: each spec opens with the line that starts an agent on it.</p><p class="mu sm13" id="ideas">Add an idea with /spec-idea in any session; each project lists its ideas, with Spec it.</p>'
    : ''
  const heading = title ? `<h1 class="vt">${esc(title)}</h1>${lede}` : ''
  const list =
    `<div class="nl" style="padding:12px 14px">${heading}${canary}${strip}` +
    `<div class="secs">${sections}${others}</div>${cannotTellHtml(model.cannotTell)}${unreadAgents}${none}<p class="mu sm13 rl" style="padding-top:12px">${esc(readLine)}</p></div>`
  if (!withItem) return { cls: 'app list', cols: 'minmax(0,1fr)', body: list }
  // JUST STARTED FROM THE HUB (feat-hub-followups phase 5): a spec Spec it
  // created is not on the board until its next read, so its item says so,
  // and stays open, rather than showing some other row in its place.
  if (started && row && !chosen) {
    const [proj, spec] = String(row).split('/')
    const wait = `<div class="rh"><a class="b gh bk only-narrow" href="./">${svg('back', 'ic')}Home</a><div class="a"><h1>${esc(spec || row)}</h1></div>` +
      `<div class="mu sm13">${esc(proj || '')}</div></div><div class="bd"><section class="state"><h2>Starting</h2><p class="mu">Its hosted session has started. It shows here, with its first question, once the board is read again, usually within 20 seconds.</p><div><a class="b" href="./?row=${esc(encodeURIComponent(row))}&amp;started=1">Check again</a></div></section></div>`
    return { cls: 'app open', cols: '392px minmax(0,1fr)', body: `${list}<section class="rd" id="item">${wait}</section>` }
  }
  return { cls: `app${chosen ? ' open' : ''}`, cols: '392px minmax(0,1fr)', open: shown, body: `${list}<section class="rd" id="item">${itemHtml(shown, g.needsYou, now, { flow })}</section>` }
}

/**
 * A project's ideas (feat-hub-followups phase 5), with Spec it: it posts the
 * idea to the project's host, which names the spec, provisions its worktree
 * and starts a hosted /spec there. With no action the list is drawn alone.
 * An unreadable list says so, never "none".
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
  return `<section class="sec" style="max-width:720px;margin-top:20px"><h3 style="font-weight:500">Ideas <span class="mu">${list.length}</span></h3><ul style="list-style:none;margin:0;padding:0">${rows}</ul></section>`
}

/* ------------------------------------------------------------------ page */

/**
 * The whole page: the home (feat-hub-agents-home).
 *
 * @param {object} model  `buildModel`'s answer
 * @param {object} opts
 *   - `row`      the item opened, as `<project>/<spec>`
 *   - `only`     `today` or `parked`: filter every project's spec list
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
 * The tab follows the count (feat-hub-agents-home phase 2). A live update
 * swaps the sidebar, which carries the title and icon the page would be
 * drawn with now; this copies both to the tab. The live client re-reads
 * the sections on every `needs` event, so the count moves with no reload.
 * Dependency-free; with script off the tab is as current as the last load.
 */
const BADGE_JS = `(function () {
  function sync() {
    var sb = document.querySelector('[data-live="sb"][data-title]')
    if (!sb) return
    var t = sb.getAttribute('data-title')
    if (t && document.title !== t) document.title = t
    var href = sb.getAttribute('data-icon'), icon = document.querySelector('link[rel="icon"]')
    if (href && icon && icon.getAttribute('href') !== href) icon.setAttribute('href', href)
  }
  document.addEventListener('live:swap', sync)
  sync()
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

/* ----------------------------------------------------------------- views */

/*
 * THE VIEWS (feat-hub-control-surface phase 1). Four that never grow in
 * number, System behind the strip, and one spec's page. Until a later phase
 * gives a view its own module under `views/`, it draws its title and the
 * home's content for its group, so nothing the home showed is lost:
 *
 * - Needs you is the home as it was: what needs you, then each project.
 * - Running is what is in flight (running, in progress with nobody on it)
 *   and every agent; Waiting is what is parked, with each project's ideas;
 *   Day is the morning and evening digests (`views/day.js`, phase 6), with
 *   the old Today filter's rows as its Today so far block.
 * - System is the strip's long form: the limits, the self-test, the read,
 *   each machine and the projects that could not be read.
 * - A spec is its own page (`views/spec.js`, phase 4).
 *
 * An old address keeps its meaning: `?only=today` draws Day and
 * `?only=parked` Waiting (`server.js` keeps routing them as the home), and
 * `?row=` opens that item in Needs you, or its spec when it needs nothing.
 */
const VIEW_ONLY = Object.freeze({ running: 'running', waiting: 'waiting' })
const VIEW_TITLE = Object.freeze({ needs: 'Needs you', running: 'Running', waiting: 'Waiting', day: 'Day', system: 'System' })

/** Which view a request draws. Unknown names (an old `view`) are Needs you. Pure. */
function viewOf({ view = null, only = null, row = null, spec = null } = {}, model = null) {
  if (view === 'spec' || spec) return 'spec'
  if (view === 'running' || view === 'waiting' || view === 'day' || view === 'system') return view
  if (only === 'today') return 'day'
  if (only === 'parked') return 'waiting'
  // A row that needs nothing opens as its spec, not as Needs you's item.
  if (row && model && model.ok) {
    const all = Object.values(model.groups || {}).flat()
    const hit = all.find((r) => keyOf(r) === row)
    if (hit && hit.group !== 'needsYou') return 'spec'
  }
  return 'needs'
}

/**
 * The model narrowed to one project (`?project=<name>`): its rows, its
 * agents, its ideas, and its cannot-tell. The count on the tab is the whole
 * model's, drawn before this. Pure: the model is not changed.
 */
function filterModel(model, project) {
  if (!project || !model) return model
  const groups = {}
  for (const [k, rows] of Object.entries(model.groups || {})) groups[k] = rows.filter((r) => r.project === project)
  const pick = (o) => (o && Object.prototype.hasOwnProperty.call(o, project) ? { [project]: o[project] } : {})
  return {
    ...model,
    groups,
    projects: (model.projects || []).filter((p) => p.name === project),
    cannotTell: (model.cannotTell || []).filter((c) => c.project === project),
    agents: (model.agents || []).filter((a) => projectOf(a, model) === project),
    ideas: pick(model.ideas),
    ideaDrive: pick(model.ideaDrive),
  }
}

/** Each machine, as the strip names it, in a list. */
function machinesHtml(model, now) {
  const { machinesOf, whenWords } = require('./views/frame.js')
  const rows = machinesOf(model).map((m) => {
    const state = m.seen ? (m.here ? 'this machine, drawing this page' : 'an agent there is beating') : `not seen${m.at ? ` since ${whenWords(m.at, now)}` : ''}; shown as last read, not as empty`
    return `<li class="f fw"><span class="dot ${m.seen ? 'ok' : 'unk'}"></span><span>${esc(m.label)}</span><span class="mu sm13">${esc(state)}</span></li>`
  })
  return `<section class="sec"><h2>Machines</h2><ul class="stack g8">${rows.join('')}</ul></section>`
}

/** System: the strip's long form (phase 7 gives it the canvas's layout). */
function systemPlace(model, { readLine = '', now = new Date(), phone = null } = {}) {
  const limits = model.limits ? limitsHtml(model.limits, now) : '<p class="mu sm13">Plan limits: cannot tell — no usage reading was joined to this page.</p>'
  const { canaryLine } = require('./canary.js')
  const canary = model.canary ? canaryHtml(model.canary) : `<p class="mu sm13">${esc(cap(canaryLine(null)))}.</p>`
  const unreadAgents = model.agentsUnreadable ? `<p class="mu sm13">The agents' heartbeats could not be read (${esc(model.agentsUnreadable)}).</p>` : ''
  const body =
    `<section class="pg stack" style="gap:20px;max-width:720px"><h1 class="vt">System</h1>` +
    `<section class="sec"><h2>Plan limits</h2>${limits}</section>` +
    `<section class="sec"><h2>Self-test</h2>${canary}</section>` +
    `<section class="sec"><h2>The board</h2><p class="mu sm13 rl">${esc(readLine)}</p>${cannotTellHtml(model.cannotTell || [])}${unreadAgents}</section>` +
    machinesHtml(model, now) +
    `<section class="sec"><h2>Access</h2><p class="mu sm13"><a href="_relay-pair">Pair a device with the relay</a></p>${phoneHtml(phone)}</section>` +
    `</section>`
  return { cls: 'app list', cols: 'minmax(0,1fr)', body }
}

/** Where a row's spec page is, relative to the page's base. Pure. */
const specHref = (r) => `spec/${encodeURIComponent(r.project)}/${encodeURIComponent(r.spec)}`

/** The live client's fragment base for a view, under `<base href="/">`. */
function fragmentBase(view, row) {
  if (view === 'needs') return './_fragment/'
  if (view === 'spec') {
    const [p, s] = String(row || '').split('/')
    return `./_fragment/spec/${encodeURIComponent(p || '')}/${encodeURIComponent(s || '')}/`
  }
  return `./_fragment/${view}/`
}

/**
 * The whole page: the frame, and the view inside it.
 *
 * @param {object} model  `buildModel`'s answer
 * @param {object} opts
 *   - `view`     `needs` (the default; any unknown name), `running`,
 *                `waiting`, `day`, `system` or `spec`
 *   - `row`      the item opened, as `<project>/<spec>` (also the spec a
 *                `spec` view draws)
 *   - `project`  the project filter, or null for every project
 *   - `only`     the old filters: `today` draws Day, `parked` Waiting
 *   - `refreshing` a newer read is under way; the strip says so
 *   - `cssHref`  where the design's stylesheet is served (`hubCss().href`)
 *   - `jsHref`   where the keyboard script is served (`hubJs().href`)
 *   - `tab`      Day's tab, `morning` or `evening`; null picks by the hour
 */
function renderHubPage(model, { view = null, row = null, project = null, flow = false, from = null, step = null, only = null, refreshing = false, cssHref = './_hub.css', jsHref = './_hub.js', now = new Date(), started = false, phone = null, agentPanel = null, extraCss = '', extraJs = [], sentMessage = false, panel = null, tab = null } = {}) {
  const frame = require('./views/frame.js')
  const c = counts(model)
  const unread = model.cannotTell.map((x) => x.project)
  const readLine = [
    `Read ${timeOf(model.readAt)}.`,
    unread.length ? `${unread.join(', ')} did not answer.` : '',
    model.checksUnreadable ? `Your Check answers cannot be read (${model.checksUnreadable}), so none is applied.` : '',
    model.agentsUnreadable ? `The agents' heartbeats cannot be read (${model.agentsUnreadable}).` : '',
    refreshing ? 'Reading again.' : '',
  ].filter(Boolean).join(' ')
  const filter = typeof project === 'string' && project ? project : null
  const seen = filterModel(model, filter)
  // An agent's panel (`agentpage.js`) is always drawn on Running.
  const v = agentPanel ? 'running' : viewOf({ view, only, row }, model)
  // This page's own address, where Start work and New idea open over it
  // (phase 5) and where their Close goes back to.
  const here = v === 'spec' && row ? specHref({ project: String(row).split('/')[0], spec: String(row).split('/')[1] || '' }) : frame.viewHref(v === 'spec' ? 'needs' : v, filter)
  let shape
  // System is where an unreadable board is looked into, so it is drawn anyway.
  if (v === 'system') shape = systemPlace(seen, { readLine, now, phone })
  // Day is the digests' first, the board's second (phase 6): it draws with
  // an unreadable board, and says so in its Today so far block.
  else if (v === 'day') shape = require('./views/day.js').dayPlace(seen, { tab, now, project: filter })
  // Running draws an agent's panel even when the board could not be read:
  // the panel reads the agent, not the board, and says so itself.
  else if (v === 'running' && (model.ok || agentPanel)) shape = require('./views/running.js').runningPlace(seen, { readLine, now, panel: agentPanel ? agentPanel.html : null, selected: agentPanel ? agentPanel.key : null })
  else if (!model.ok) {
    shape = {
      cls: 'app list',
      cols: 'minmax(0,1fr)',
      body: `<section class="pg"><section class="state" style="max-width:560px"><h2>The board could not be read</h2><p class="mu">${esc(cap(model.reason || ''))}. This says nothing about what is in flight.</p><div><a class="b" href="${esc(frame.viewHref(v === 'spec' ? 'needs' : v, filter))}">Try again</a></div></section></section>`,
    }
  } else if (v === 'spec') shape = require('./views/spec.js').specPlace(seen, { row, now, sentMessage })
  else if (v === 'needs') shape = require('./views/needs.js').needsPlace(seen, { row, flow, from, step, readLine, now, started })
  else if (v === 'waiting') shape = require('./views/waiting.js').waitingPlace(seen, { readLine, now, here })
  else shape = homePlace(seen, { readLine, now, only: VIEW_ONLY[v], title: VIEW_TITLE[v], needs: false, item: false })
  const title = `${c.needs ? `(${c.needs}) ` : ''}Hub`
  const icon = faviconHref(c.needs)
  const navView = v === 'spec' || v === 'system' ? null : v
  const navCount = filter ? counts(seen).needs : c.needs
  const header = frame.headerHtml(seen, { view: navView, count: navCount, project: filter, title, icon, now, refreshing, here })
  // Start work or New idea, over the view and outside `<main>`, so a live
  // swap of the view never takes a half-typed idea with it.
  const sheet = panel ? require('./views/start.js').panelHtml(seen, panel, { here, now }) : ''
  const names = [...(model.projects || []).map((p) => p.name), ...(model.cannotTell || []).map((x) => x.project)]
  const pf = v === 'spec' ? '' : frame.projectFilterHtml({ view: v, projects: names, project: filter })
  const opened = shape.open ? ` data-open="${esc(specHref(shape.open))}"` : ''
  // WITH AN AGENT'S PANEL, MAIN IS NOT ONE LIVE SECTION: a swap of it would
  // take a half-typed message with it. Its parts are each their own, and the
  // live client re-reads this page's own address for them.
  const liveMain = agentPanel ? '' : ' data-live="main"'
  const live = agentPanel ? liveScript({ events: './_events' }) : liveScript({ events: './_events', fragment: fragmentBase(v, row) })
  const css = extraCss ? `\n<style>${extraCss}</style>` : ''
  const js = (extraJs || []).map((t) => `\n<script>${t}</script>`).join('')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="/">
<title>${title}</title>
<link rel="icon" type="image/svg+xml" href="${esc(icon)}">
<link rel="stylesheet" href="${esc(cssHref)}">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" href="./_icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Hub">
<meta name="theme-color" content="#0b5fd0">
<script src="${esc(jsHref)}" defer></script>${css}
</head>
<body class="hub c"${answersInFlight(model) ? ' data-inflight' : ''}>
${header}${pf}
<main class="${shape.cls}" style="grid-template-columns:${shape.cols}"${liveMain}${opened}>${shape.body}</main>${sheet}
${frame.tabbarHtml({ view: navView, count: navCount, project: filter })}
<script>${COPY_JS}</script>\n<script>${BADGE_JS}</script>${shape.body.includes('data-flow') ? `\n<script>${NEXT_JS}</script>` : ''}${shape.body.includes('data-one-tap') ? `\n<script>${ONE_TAP_JS}</script>` : ''}\n<script>${FIT_JS}</script>${answersInFlight(model) ? `\n<script>${POLL_JS}</script>` : ''}${js}
${live}
</body>
</html>
`
}

module.exports = {
  BADGE_JS,
  phoneHtml,
  turnCard,
  answersInFlight,
  POLL_JS,
  FIT_JS,
  ideasHtml,
  limitsHtml,
  canaryHtml,
  viewOf,
  filterModel,
  specHref,
  answerHtml, verdictsHtml, sentHtml, nextFor, nextHtml, NEXT_JS,
  // What Needs you (views/needs.js) draws its item with.
  svg, cap, SERVE, HOSTED_WORD, badgeOf, openHref, agentLink, projectOf, agentState, checkHtml, hostedHtml, assignHtml, questionsHtml, stepsLinkHtml, stepsPanelHtml, arrowsHtml, pageSrc, remoteHtml, cannotTellHtml, ageWords, renderHubPage, commandHtml, COPY_JS, cardHtml, itemHtml, homePlace, needsEntries, sectionId, sinceWords, resumeLine, segsHtml, keyOf, esc, TYPE_WORD }
