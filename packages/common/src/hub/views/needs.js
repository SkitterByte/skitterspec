'use strict'

/**
 * Needs you (feat-hub-control-surface phase 2), drawn to the Claude Design
 * canvas (`specs/…/feat-hub-control-surface/design/Main.dc.html`, `Kinds`,
 * `Hands`): three columns.
 *
 * - THE QUEUE, across every project, longest wait first: each row is a need's
 *   kind ("Give a verdict"), how long it has waited where that is known, its
 *   spec, its project and one sentence. The order and the ageing are
 *   `needsEntries`'s, unchanged.
 * - THE OPEN ITEM (`?row=`, else the oldest): a headline sentence, the facts
 *   behind it, and its one action, drawn with the forms the hub already
 *   forwards (verdicts, answers, Check answers, verbs, assign, step results).
 *   Its spec's own page is embedded below it where that page is served.
 * - THE RUNNING RAIL: per project, its runner's slots, each working agent's
 *   last action, what is queued, what is in progress with nobody on it, and
 *   a project that could not be read, as such.
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1). The canvas's
 * "Allow or refuse" (a permission prompt) and "Read a new spec" (a
 * commit-start verdict) have no signal in the model, so no row is ever
 * called either. A wait whose age is not known shows none, never a guess.
 *
 * PURE: a model in, HTML out, every value escaped. Everything posts as a
 * plain form, so it works with scripts off; the keyboard (`frame.js`) only
 * presses a button marked `data-primary`, and none is put on a verdict, an
 * answer, Stop, Complete or Open PR.
 */

const page = () => require('../page.js')
const frame = () => require('./frame.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const enc = encodeURIComponent

/* ------------------------------------------------------------------ kinds */

// The canvas's icons for each kind (Main.dc.html). Decorative: the kind is
// always written beside it.
const ICON = Object.freeze({
  stopped: 'M5.5 2.5h5l3 3v5l-3 3h-5l-3-3v-5zM8 5.5v3M8 10.8v.1',
  proof: 'M3 13V3M3 13h10M6 10l2.5-3 2 1.5L13 5',
  check: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3l2 1.5',
  review: 'M3 2.5h7l3 3v8H3zM5.5 9l1.8 1.8L10.5 7.5',
  question: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM6.3 6.3a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.9.7-.9 1.3M8 11.3v.1',
  steps: 'M3 4h1M7 4h6M3 8h1M7 8h6M3 12h1M7 12h6',
  complete: 'M4.5 5.5v5M4.5 3.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM4.5 10.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM11.5 10.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM11.5 10.5V8A2.5 2.5 0 0 0 9 5.5H7.5',
  undelivered: 'M2.5 4h11v8h-11zM2.5 4.5L8 9l5.5-4.5',
  pickup: 'M8 2.5v7M5 6.7l3 3 3-3M3 13.3h10',
  continue: 'M5 3.2l7.2 4.8L5 12.8z',
  look: 'M8 2.2L14.5 13.5H1.5zM8 6.5v3.2M8 11.7v.1',
  agent: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M8 5v3.3l2 1.4',
  canary: 'M8 2.2L14.5 13.5H1.5zM8 6.5v3.2M8 11.7v.1',
})

const icon = (k, tone) => `<svg class="i t-${tone}" viewBox="0 0 16 16" aria-hidden="true"><path d="${ICON[k] || ICON.look}"></path></svg>`

/** How many manual steps a row has open, or null when it cannot tell. Pure. */
function stepCount(r) {
  if (r.stepGuide && Array.isArray(r.stepGuide.steps)) return r.stepGuide.steps.length
  if (r.manual && Array.isArray(r.manual.steps)) return r.manual.steps.length
  return null
}

/**
 * What a Needs you entry asks of the reader: `{ key, headline, tone }`. The
 * kind is read from the engine's type and the row's own records, never from
 * its wording. Pure.
 *
 * The order of the tests is the order of what matters most: an answer that
 * did not arrive, then a run that stopped, then the posted turn's current
 * item, then the engine's type.
 */
function kindOf(e) {
  if (e.canary) return { key: 'canary', headline: 'The self-test failed', tone: 'needs' }
  if (!e.row) return { key: 'agent', headline: 'An agent waits on you', tone: 'needs' }
  const r = e.row
  const st = r.turn && r.turn.status ? r.turn.status.state : null
  if (st === 'not-picked-up' || r.verb === 'unread' || (r.sent && !r.sent.ok && r.sent.kind === 'down')) return { key: 'undelivered', headline: 'Your answer was not delivered', tone: 'wait' }
  const h = r.hosted || null
  if ((h && (h.state === 'stalled' || h.state === 'failed')) || r.verb === 'stalled') return { key: 'stopped', headline: 'A run stopped', tone: 'wait' }
  const cur = r.turn && r.turn.current && !st ? r.turn.current.type : null
  if (cur === 'proof') return { key: 'proof', headline: 'Sign off a proof', tone: 'needs' }
  const type = cur === 'question' ? 'question' : cur === 'review' ? 'review' : cur === 'steps' || cur === 'message' || cur === 'wait' ? 'steps' : r.type
  switch (type) {
    case 'question':
      return { key: 'question', headline: 'Answer a question', tone: 'needs' }
    case 'review':
      return { key: 'review', headline: 'Give a verdict', tone: 'needs' }
    case 'steps': {
      const n = cur ? null : stepCount(r)
      return { key: 'steps', headline: n === null || n === 0 ? 'Do manual steps' : `Do ${n} manual step${n === 1 ? '' : 's'}`, tone: 'needs' }
    }
    case 'check':
      return { key: 'check', headline: 'A wait is due', tone: 'wait' }
    // The hub cannot tell a trunk landing from a pull request, so it names
    // the fact and offers both, as the verbs always have.
    case 'complete':
      return { key: 'complete', headline: 'Every phase is done', tone: 'needs' }
    case 'pickup':
      return { key: 'pickup', headline: 'Pick up', tone: 'needs' }
    case 'continue':
      return { key: 'continue', headline: 'Carry on', tone: 'needs' }
    default:
      return { key: 'look', headline: 'Look at it', tone: 'wait' }
  }
}

/**
 * How long an entry has waited, as `11h`, or '' when that is not known: the
 * waiting agent's beat is the only age the hub holds for a need. Pure.
 */
function waitedOf(e, now) {
  const a = e.agent
  if (a && a.state === 'waiting' && a.at) return frame().agoWords(a.at, now)
  if (e.canary && e.canary.at) return frame().agoWords(e.canary.at, now)
  return ''
}

/** The one sentence under a row. Pure. */
function sentenceOf(e) {
  if (e.canary) return 'Run skitterspec canary status for the transcript.'
  if (!e.row) return 'Waiting on you, on no spec.'
  const r = e.row
  const k = kindOf(e).key
  if (k === 'stopped' && r.hosted && ((r.hosted.stall && r.hosted.stall.reason) || r.hosted.error)) return String((r.hosted.stall && r.hosted.stall.reason) || r.hosted.error).slice(0, 160)
  if (k === 'steps' && !r.turn) {
    const g = r.stepGuide && r.stepGuide.steps && r.stepGuide.steps[0]
    const m = r.manual && r.manual.steps && r.manual.steps[0]
    if (g || m) return (g || m).text
  }
  return page().turnCard(r).sentence
}

/* ------------------------------------------------------------------ queue */

/**
 * The queue's entries in order: the board's, as `needsEntries` sorts them,
 * with a failed scheduled self-test first, since it is counted as a need and
 * is about every project at once. Pure.
 */
function queueOf(model) {
  const list = page().needsEntries(model)
  return model.canary && model.canary.need ? [{ canary: model.canary, row: null, agent: null }, ...list] : list
}

function rowHtml(e, { shown, model, now }) {
  const k = kindOf(e)
  const waited = waitedOf(e, now)
  const r = e.row
  // The agent's session badge goes before the spec, so a row says which
  // terminal tab it is in; an agent on no spec is that badge and "No spec".
  const sess = e.agent && e.agent.name ? `<span class="sess">${esc(e.agent.name)}</span>` : ''
  const spec = r ? esc(r.spec) : e.canary ? 'self-test' : '<span class="mu">No spec</span>'
  const chip = r ? page().badgeOf(r) : e.agent && e.agent.project ? e.agent.project : ''
  // Every row with a spec opens as the item here; an agent with none opens its
  // own page, and the self-test opens System.
  const href = r ? page().openHref(r) : e.canary ? 'system' : page().agentLink(e.agent, model)
  const on = Boolean(r && r === shown)
  const inner =
    `${icon(k.key, k.tone)}<span class="grow"><span class="kh t-${k.tone}">${esc(k.headline)}</span>${waited ? `<span class="mu"> · ${esc(waited)}</span>` : ''}` +
    `<br><span class="sp">${sess}${spec}</span><br><span class="sm13 mu">${esc(sentenceOf(e))}</span></span>${chip ? `<span class="chip">${esc(chip)}</span>` : ''}`
  // `stale`: a relay's row from a machine past its heartbeats, greyed and kept.
  const cls = `row${on ? ' sel' : ''}${r && r.stale ? ' stale' : ''}`
  return href ? `<a class="${cls}" href="${esc(href)}"${on ? ' aria-current="true"' : ''}>${inner}</a>` : `<div class="${cls}">${inner}</div>`
}

/**
 * The queue's heading, and the empty state (the States board, phase 7).
 * "Nothing needs you" is said only when every project was read, and then
 * with what was read and when, and that the page can be closed. A project
 * that could not be read may hold a need, so then the heading says what was
 * found and that there may be more, and the project is a dashed row.
 */
function queueHtml(model, entries, { shown, now, readLine }) {
  const S = require('./states.js')
  const unread = (model.cannotTell || []).length
  const n = entries.length
  const read = (model.projects || []).length
  const count = unread ? S.partialWords(n, model.cannotTell) : `${n} need${n === 1 ? 's' : ''} you`
  const head = `<div class="hd"><span class="dot ${unread ? 'unk' : 'needs'}"></span>${esc(count)}${n > 1 ? ' · longest wait first' : ''}${n > 1 ? '<span class="end"><span class="kbd">j</span> <span class="kbd">k</span></span>' : ''}</div>`
  let body
  if (n) body = `<div class="stack g2">${entries.map((e) => rowHtml(e, { shown, model, now })).join('')}</div>`
  else if (unread) {
    body = `<section class="state"><h2>Nothing found that needs you</h2><p class="mu">${unread === 1 ? '1 project' : `${unread} projects`} could not be read, so this is not the whole list.</p></section>`
  } else if (!read) body = '<section class="state"><h2>Nothing needs you.</h2><p class="mu">No project has been seen on this machine yet.</p></section>'
  else {
    body =
      `<section class="state" data-proven-empty><h2>Nothing needs you.</h2><p class="mu">${read === 1 ? '1 project' : `${read} projects`} read at ${esc(frame().whenWords(model.readAt, now))}.</p>${S.provenHtml(model, { now })}</section>`
  }
  const unreadAgents = model.agentsUnreadable ? `<p class="mu sm13">The agents' heartbeats could not be read (${esc(model.agentsUnreadable)}). This says nothing about which agents are waiting.</p>` : ''
  return (
    `<section class="nl q" aria-label="Needs you">${head}${body}${page().cannotTellHtml(model.cannotTell || [])}${unreadAgents}` +
    `<p class="mu sm13 rl">${esc(readLine)}</p></section>`
  )
}

/* ------------------------------------------------------------------- rail */

/** `Edit hub/page.js · 12s ago`, from an agent's last tool, or null. Pure. */
function lastAction(a, now) {
  if (!a || !a.tool || !a.tool.name) return null
  const target = a.tool.target ? ` ${String(a.tool.target).split(/[\\/]/).slice(-2).join('/')}` : ''
  const ago = a.at ? frame().agoWords(a.at, now) : ''
  return `${a.tool.name}${target}${ago ? ` · ${ago} ago` : ''}`
}

/** One working agent on the rail: its spec, phase, last action, age and context. */
function railCardHtml(r, a, now) {
  const m = r ? /\bphase (\d+) of (\d+)\b/.exec(r.text || '') : null
  // A gone agent is never called working (feat-agent-names decision 7).
  const said = a && a.state !== 'working' ? page().agentState(a, now) : lastAction(a, now) || (a ? `Working ${require('../agents.js').ageWords(a.ageMs)}` : r && r.hosted && r.hosted.state === 'working' ? 'Hosted session working' : (r && r.sentence) || 'Running')
  // Its context as the ring every agent card draws, labelled; nothing at all
  // where no reading was joined (`usage.js` says cannot tell in words).
  const ring = a && a.context ? require('../usage.js').contextDonut(a.context) : ''
  const name = r ? r.spec : '<span class="mu">No spec</span>'
  const href = r ? page().specHref(r) : null
  const title = href ? `<a class="grow" href="${esc(href)}">${esc(r.spec)}</a>` : `<span class="grow">${r ? esc(r.spec) : name}</span>`
  return `<div class="card"><div class="f"><span class="dot run"></span>${title}${m ? `<span class="sm13 mu">${esc(m[1])} of ${esc(m[2])}</span>` : ''}</div><span class="f fw sm13 mu">${ring}${esc(said)}${page().remoteHtml(a)}</span></div>`
}

/**
 * The running rail, per project. Every project read has a block, so a
 * project's address (`/?project=<p>`, sent to `#p-<p>`) always lands on one.
 */
function railHtml(model, { now }) {
  const P = page()
  const hosts = model.hosts || null
  const agents = model.agents || []
  // A project with something running or queued comes first, then one with
  // anything on the board, then the quiet ones, each in the board's order.
  const busy = (p) => p.rows.some((r) => r.group === 'running') || agents.some((a) => a.state === 'working' && P.projectOf(a, model) === p.name) || Boolean(hosts && hosts[p.name] && Object.values(hosts[p.name].sessions || {}).some((s) => s.state === 'queued'))
  const projects = (model.projects || []).map((p, i) => ({ p, i, w: busy(p) ? 0 : p.rows.length ? 1 : 2 })).sort((x, y) => x.w - y.w || x.i - y.i).map((x) => x.p)
  const blocks = projects.map((p) => {
    const running = p.rows.filter((r) => r.group === 'running')
    const mine = agents.filter((a) => P.projectOf(a, model) === p.name)
    const onRow = new Set(running.map((r) => r.agent && r.agent.session).filter(Boolean))
    const loose = mine.filter((a) => a.state === 'working' && !onRow.has(a.session) && !a.row)
    const host = hosts ? hosts[p.name] || null : null
    const sessions = host && host.sessions ? Object.values(host.sessions) : []
    const queued = sessions.filter((s) => s.state === 'queued').map((s) => s.target)
    const idle = p.rows.filter((r) => r.group === 'inProgress').map((r) => r.spec)
    // Slots are said only where the host's own record gives them.
    const using = sessions.filter((s) => s.state === 'working').length
    const slots = host && host.running && Number.isInteger(host.maxSessions)
      ? `${using} of ${host.maxSessions} slots${queued.length ? ` · ${queued.length} queued` : ''}`
      : !running.length && !loose.length
        ? 'idle'
        : ''
    const cards = [...running.map((r) => railCardHtml(r, r.agent || null, now)), ...loose.map((a) => railCardHtml(null, a, now))].join('')
    const lines = [
      queued.length ? `Queued: ${queued.join(', ')}, starts when a slot frees` : '',
      idle.length ? `In progress with nobody on it: ${idle.join(', ')}` : '',
      // A host that is not running is the normal state of a quiet project.
      host && !host.running && !running.length && !loose.length ? 'Runner not started yet. That is normal: any action starts it.' : '',
    ].filter(Boolean)
    return (
      `<div class="stack g4" id="${esc(P.sectionId(p.name))}"><div class="f"><span class="kh sm13">${esc(p.name)}</span>${slots ? `<span class="sm13 mu end">${esc(slots)}</span>` : ''}</div>` +
      `${cards}${lines.map((l) => `<span class="sm13 mu">${esc(l)}</span>`).join('')}</div>`
    )
  })
  const unread = (model.cannotTell || []).map(
    (c) =>
      // No anchor: an unread project gets no section of its own (hub-page).
      `<div class="stack g4"><div class="f"><span class="kh sm13">${esc(c.project)}</span><span class="chip unk end">cannot tell</span></div>` +
      `<div class="card unk"><span class="sm13 mu">${esc(P.cap(c.reason || 'it could not be read'))}. Nothing is known of what runs there; it is not drawn as empty.</span></div></div>`,
  )
  const count = (model.groups.running || []).length
  const head = `<div class="hd"><span class="dot run"></span>${count ? `${count} running · leave them alone` : 'Nothing running'}<a class="end" href="running">All</a></div>`
  // An unreadable heartbeats folder is said once, in the queue.
  return `<aside class="rail" aria-label="Running">${head}${blocks.join('')}${unread.join('')}</aside>`
}

/* ------------------------------------------------------------- the item */

/** The facts behind an item, as a definition list: only those the model holds. */
function factsHtml(r, k, now) {
  const P = page()
  const rows = []
  const m = /\bphase (\d+) of (\d+)\b/.exec(r.text || '')
  if (m) rows.push(['Phase', `${m[1]} of ${m[2]}`])
  const a = r.agent || null
  if (a) rows.push(['Agent', `${a.name || a.session.slice(0, 8)} · ${P.agentState(a, now)}`])
  else if (r.agent === null && r.worktree) rows.push(['Agent', 'none on it'])
  const h = r.hosted || null
  if (h) {
    const early = h.state === 'stalled' || h.state === 'failed' ? String((h.stall && h.stall.reason) || h.error || '').slice(0, 200) : ''
    rows.push(['Hosted session', `${P.HOSTED_WORD[h.state] || h.state}${early ? ` — ${early}` : ''}`])
  }
  if (r.on) rows.push([k.key === 'check' ? 'Due' : 'On', r.on])
  if (r.served !== undefined && k.key !== 'canary') rows.push(['Its page', r.served ? 'served, below' : 'not being served'])
  if (!rows.length) return ''
  return `<dl class="kv">${rows.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>`
}

/** A step's presses, from the store, that say what came back. Pure. */
function sentEntriesHtml(entries, now) {
  const { PROBLEM_REASONS } = require('../../env/steps.js')
  return entries
    .filter((e) => e.kind === 'result' || e.kind === 'problem')
    .map((e) => {
      const when = e.at ? frame().whenWords(e.at, now) : ''
      const head = e.kind === 'problem' ? `Problem sent${when ? ` ${when}` : ''}: ${(PROBLEM_REASONS[e.reason] || e.reason || '').toLowerCase()}` : `Result sent${when ? ` ${when}` : ''}`
      const v = e.verdict
      const reading = v ? `<p class="say ${v.kind === 'pass' ? 'done' : 'wait'}">${v.kind === 'pass' ? 'The agent passed it' : v.kind === 'fail' ? 'The agent says it did not pass' : 'The agent says there is a problem'}${v.why ? `: ${esc(v.why)}` : ''}.</p>` : ''
      return `<div class="stack g4"><span class="sm13 mu">${esc(head)}</span>${e.text ? `<pre class="code">${esc(e.text)}</pre>` : ''}${reading}</div>`
    })
    .join('')
}

const hidden = (fields) => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')

/**
 * A served spec's manual steps, one at a time (the canvas's Hands board):
 * the steps already marked done, the open one in full with each script to
 * copy, its result box and what happened, and the rest as links to open
 * each. Every form posts to the spec's own step route through the hub
 * (`p/<project>/<spec>/step`), which judges it; `back=hub` brings a press
 * that was taken back here. Null when there is no guide to draw from.
 */
function handsHtml(r, { step = null, now = new Date() } = {}) {
  const g = r.stepGuide
  if (!g || !Array.isArray(g.steps) || !g.steps.length) return null
  const P = page()
  const action = `./p/${enc(r.project)}/${enc(r.spec)}/step?back=hub`
  const all = Array.isArray(g.entries) ? g.entries : []
  const of = (s) => all.filter((e) => e.phase === g.phase.n && e.step === s.n)
  const isDone = (s) => of(s).some((e) => e.kind === 'done')
  const open = g.steps.filter((s) => !isDone(s))
  const cur = (step !== null && open.find((s) => s.n === step)) || open[0] || null
  const done = g.steps.length - open.length
  const pageSteps = r.url ? `${r.url}?tab=steps` : null
  const items = g.steps.map((s) => {
    const mine = of(s)
    if (isDone(s)) {
      const d = mine.find((e) => e.kind === 'done')
      return `<li class="stp"><span class="num ok" aria-label="done">✓</span><span class="grow sm13"><strong>${esc(s.n)} · ${esc(s.text)}</strong> · <span class="mu">marked done${d && d.at ? ` ${esc(frame().whenWords(d.at, now))}` : ''}</span></span></li>`
    }
    if (s !== cur) {
      const sent = mine.some((e) => e.kind === 'result') ? ' · a result sent' : ''
      return `<li class="stp later"><a class="num" href="${esc(`${P.openHref(r)}&step=${s.n}`)}" aria-label="Open step ${esc(s.n)}">${esc(s.n)}</a><span class="grow sm13"><a href="${esc(`${P.openHref(r)}&step=${s.n}`)}">${esc(s.text)}</a><span class="mu">${esc(sent)}</span></span></li>`
    }
    const parts = [`<h3>${esc(s.text)}</h3>`]
    if (s.where) parts.push(`<p class="sm13 mu">Where: ${esc(s.where)}</p>`)
    // A message to fill in and send is the page's own screen, with its blanks.
    if (s.message) {
      parts.push(`<p class="sm13">This step sends a message with blanks to fill in.${pageSteps ? '' : ' Its page is not reachable from here.'}</p>${pageSteps ? `<div><a class="b" href="${esc(pageSteps)}" target="_top">Fill it in on its page</a></div>` : ''}`)
      return `<li class="stp"><span class="num cur">${esc(s.n)}</span><div class="card grow cur">${parts.join('')}</div></li>`
    }
    const live = s.scripts.filter((x) => !x.replaced)
    s.scripts.forEach((sc, i) => {
      if (sc.replaced) return
      const script = i + 1
      const label = live.length > 1 ? `Script ${script} · ${sc.lang || 'text'}` : sc.lang || 'text'
      parts.push(P.commandHtml(sc.body, label))
      if (sc.result === null) return
      parts.push(`${sc.result ? `<p class="sm13"><span class="mu">A good result:</span> ${esc(sc.result)}</p>` : ''}${sentEntriesHtml(mine.filter((e) => e.script === script), now)}`)
      parts.push(resultFormHtml(action, g.phase.n, s.n, script, live.length > 1 ? `Paste what script ${script} printed` : 'Paste what it printed'))
    })
    if (s.wantsResult) {
      parts.push(`${s.result ? `<p class="sm13"><span class="mu">A good result:</span> ${esc(s.result)}</p>` : ''}${sentEntriesHtml(mine.filter((e) => e.script === 0), now)}`)
      parts.push(resultFormHtml(action, g.phase.n, s.n, 0, 'Say what you saw'))
    }
    // A step that asks for a result has no Done: the agent passing the
    // result is what finishes it (feat-turn-page).
    const asks = s.wantsResult || s.scripts.some((sc) => sc.result !== null && !sc.replaced)
    if (!asks) {
      const label = s.waitingOn ? 'This has happened' : open.length > 1 ? 'Done, next step' : 'Done'
      parts.push(`<form method="post" action="${esc(action)}">${hidden({ phase: g.phase.n, step: s.n, kind: 'done' })}<button class="b p" type="submit" data-primary>${esc(label)}</button></form>`)
    } else {
      const passed = mine.some((e) => e.kind === 'result' && e.verdict && e.verdict.kind === 'pass')
      parts.push(`<p class="sm13 mu">${passed ? 'The agent passed your result; it ticks the step in the spec on its next run.' : 'Send the result. When the agent passes it, the step is done.'}</p>`)
    }
    parts.push(problemFormHtml(action, g.phase.n, s.n, asks && live.length ? s.scripts.findIndex((x) => !x.replaced && x.result !== null) + 1 || 0 : 0, Boolean(s.waitingOn)))
    return `<li class="stp"><span class="num cur">${esc(s.n)}</span><div class="card grow cur">${parts.join('')}</div></li>`
  })
  // ONE STEP PER SCREEN ON A PHONE (phase 9): the steps still to open fold
  // away under 760px, and this one line says how many follow. The step route
  // brings the next open step up once this one is done.
  const later = open.filter((s) => s !== cur).length
  const laterHtml = later ? `<p class="sm13 mu only-narrow" data-later>${later === 1 ? '1 more step after this one.' : `${later} more steps after this one.`}</p>` : ''
  const title = g.phase.title ? `Phase ${g.phase.n}, ${g.phase.title}` : `Phase ${g.phase.n}`
  const unread = g.entries === null ? '<p class="say wait">The steps store could not be read, so what was sent before is not shown here.</p>' : ''
  return (
    `<section class="sec hands" aria-label="Manual steps"><h3>Manual steps · ${esc(title)}</h3>` +
    `<p class="sm13">Only you can do these.${done ? ` ${done} of ${g.steps.length} marked done.` : ''}</p>${unread}<ol class="stack g8">${items.join('')}</ol>${laterHtml}</section>`
  )
}

function resultFormHtml(action, phase, step, script, label) {
  const id = `r-${phase}-${step}-${script}`
  return (
    `<form class="stack g4" method="post" action="${esc(action)}">${hidden({ phase, step, script, kind: 'result' })}` +
    `<label class="sm13" for="${esc(id)}"><strong>${esc(label)}</strong></label><textarea class="ta mono" id="${esc(id)}" name="text" rows="3" maxlength="20000" required></textarea>` +
    '<div><button class="b p" type="submit" data-primary>Send result</button></div></form>'
  )
}

// "What happened?" (the canvas's choice), as the step route's problem
// reasons. A plain form under a disclosure, so it works with script off.
function problemFormHtml(action, phase, step, script, person) {
  const { PROBLEM_REASONS } = require('../../env/steps.js')
  const keys = (person ? ['no', 'different', 'other'] : ['off', 'error', 'cannot', 'other']).filter((k) => PROBLEM_REASONS[k])
  const id = `w-${phase}-${step}-${script}`
  const radios = keys.map((k, i) => `<label class="f"><input type="radio" name="reason" value="${esc(k)}"${i === 0 ? ' checked' : ''}><span>${esc(PROBLEM_REASONS[k])}</span></label>`).join('')
  return (
    `<details class="st"><summary class="b gh">Something went wrong</summary>` +
    `<form class="stack g8" method="post" action="${esc(action)}">${hidden({ phase, step, script, kind: 'problem' })}` +
    `<fieldset class="stack g4"><legend class="sm13"><strong>What happened?</strong></legend>${radios}</fieldset>` +
    `<label class="sm13" for="${esc(id)}">${person ? 'Say what happened' : 'Paste the error, or say what happened'}</label><textarea class="ta mono" id="${esc(id)}" name="text" rows="3" maxlength="20000"></textarea>` +
    '<div><button class="b" type="submit">Send problem</button></div><p class="sm13 mu">The agent stops and looks at this first. The step stays open.</p></form></details>'
  )
}

/**
 * Every form in the item that goes to a hub route names the next item, so
 * once it is taken the server opens that one: a Check answer, a verdict and
 * an answer carry it as a field (those routes read only their own fields),
 * a verb and an assignment on their action (`?next=<row>`), since those
 * routes refuse any field they do not know. A step's form goes to its
 * project, and comes back to this item instead.
 */
function withNext(html, next) {
  if (!next) return html
  const key = page().keyOf(next)
  return html
    .replace(/(<form\b[^>]*\baction="(?:\.\/check\/|\.\/_forward\/)[^"]*"[^>]*>)/g, (m) => `${m}<input type="hidden" name="next" value="${esc(key)}">`)
    .replace(/action="((?:\/_drive\/|\/_assign\/)[^"?]*)"/g, (_, a) => `action="${a}?next=${esc(enc(key))}"`)
}

/** What the item just came from said, once its action was taken. */
function fromHtml(model, from) {
  if (!from) return ''
  const P = page()
  const was = Object.values(model.groups || {}).flat().find((x) => P.keyOf(x) === from) || null
  const spec = was ? was.spec : String(from).split('/').pop()
  if (was && was.sent) return `<div class="stack g4" role="status"><p class="sm13 mu">Just now, on <strong>${esc(spec)}</strong>:</p>${P.sentHtml(was)}</div>`
  return `<p class="say done" role="status">Taken for <strong>${esc(spec)}</strong>. This is the next item.</p>`
}

/**
 * The open item. A spec with a posted turn and a served page is that page,
 * as before (feat-turn-page): the hub draws no second form beside it.
 * Otherwise the headline, its facts, the one action first, then whatever
 * else the item had, the line naming the next item, and the spec's page.
 */
function openItemHtml(r, ordered, model, { now = new Date(), flow = false, from = null, step = null } = {}) {
  const P = page()
  if (!r) return ''
  if (r.served && r.turn) return P.itemHtml(r, ordered, now, { flow })
  const e = { row: r, agent: r.agent || null }
  const k = kindOf(e)
  const said = P.turnCard(r)
  const a = r.agent || null
  const at = ordered.indexOf(r)
  const waited = waitedOf(e, now)
  const where = [at >= 0 ? `${at + 1} of ${ordered.length}` : '', waited ? `waiting ${waited}` : ''].filter(Boolean).join(' · ')
  const blocks = {
    check: P.checkHtml(r, now),
    verdicts: P.verdictsHtml(r),
    asked: P.questionsHtml(r),
    steps: r.served ? handsHtml(r, { step, now }) || P.stepsLinkHtml(r) : P.stepsPanelHtml(r.spec, r.manual),
    hosted: P.hostedHtml(r, { primary: true }),
    assign: P.assignHtml(r),
  }
  const first = { review: 'verdicts', question: 'asked', check: 'check', steps: 'steps' }[k.key] || 'hosted'
  const order = [first, ...['check', 'verdicts', 'asked', 'steps', 'hosted', 'assign'].filter((x) => x !== first)]
  const gone = a && a.state === 'gone'
    ? `<section class="state"><h2>${esc(a.name || 'Its session')} has not been seen since ${esc(P.sinceWords(a.at, now))}</h2>` +
      `<p class="mu">It may have stopped or had its tab closed. To bring it back, at your desktop:</p>${P.commandHtml(P.resumeLine(a))}</section>`
    : ''
  const down = r.serverDown ? `<section class="state"><h2>Its page is not being served</h2><p class="mu">In that project, run:</p>${P.commandHtml(P.SERVE)}</section>` : ''
  const flowing = flow || Boolean(r.sent && r.sent.ok)
  const next = P.nextFor(r, ordered)
  const nextLine = next
    ? `<p class="sm13 mu" data-next-item>After you act, the next item opens: ${esc(kindOf({ row: next, agent: next.agent || null }).headline)} · ${esc(next.spec)}.</p>`
    : `<p class="sm13 mu" data-next-item>Nothing else needs you after this.</p>`
  const blurb = 'Paste this into a new terminal tab. It opens Claude in the right place and picks the spec up.'
  const start = !r.start
    ? ''
    : `<details class="st"><summary>Start an agent on it in a terminal${P.svg('fold')}</summary><div class="sec"><p class="mu">${blurb}</p>${P.commandHtml(r.start)}</div></details>`
  const frameHtml = r.served ? `<iframe class="pv" src="${esc(P.pageSrc(r))}" title="${esc(r.spec)}, its page" scrolling="no" data-fit></iframe>` : ''
  const agentLink = a && P.agentLink(a, model) ? ` · <a href="${esc(P.agentLink(a, model))}">${esc(a.name || 'its agent')}</a>` : ''
  const body =
    `${fromHtml(model, from)}<p class="kh t-${k.tone}">${icon(k.key, k.tone)} ${esc(k.headline)}</p><h2 class="step">${esc(said.sentence)}</h2>` +
    `${factsHtml(r, k, now)}${gone}${P.sentHtml(r)}${order.map((x) => blocks[x]).join('')}${flowing ? P.nextHtml(r, ordered) : ''}${r.served ? '' : P.segsHtml(r)}${down}${nextLine}${start}`
  return (
    `<div class="rh"><a class="b gh bk only-narrow" href="./">${P.svg('back', 'ic')}Needs you${at >= 0 ? ` · ${at + 1} of ${ordered.length}` : ''}</a>` +
    `<div class="a"><span class="tag">${esc(P.badgeOf(r))}</span><h1>${esc(r.spec)}</h1>${P.arrowsHtml(r, ordered)}</div>` +
    `<div class="mu sm13">${[esc(where), `<a href="${esc(P.specHref(r))}" data-spec-page>Spec page</a>`].filter(Boolean).join(' · ')}${agentLink}${P.remoteHtml(a)}</div></div>` +
    `<div class="bd">${withNext(body, next)}</div>${frameHtml}`
  )
}

/* ------------------------------------------------------------------ place */

/**
 * Needs you, as the page's main: `{ cls, cols, open, body }`, the shape every
 * view hands `renderHubPage`.
 */
function needsPlace(model, { row = null, flow = false, from = null, step = null, readLine = '', now = new Date(), started = false } = {}) {
  const P = page()
  const entries = queueOf(model)
  const ordered = entries.map((e) => e.row).filter(Boolean)
  const all = Object.values(model.groups || {}).flat()
  const chosen = row ? all.find((x) => P.keyOf(x) === row) || null : null
  const shown = chosen && chosen.group === 'needsYou' ? chosen : chosen || ordered[0] || null
  const queue = queueHtml(model, entries, { shown, now, readLine })
  const rail = railHtml(model, { now })
  const cols = 'minmax(0,360px) minmax(0,1fr) minmax(0,300px)'
  // JUST STARTED FROM THE HUB (feat-hub-followups phase 5): a spec Spec it
  // created is not on the board until its next read, so its item says so.
  if (started && row && !chosen) {
    const [proj, spec] = String(row).split('/')
    const wait =
      `<div class="rh"><a class="b gh bk only-narrow" href="./">${P.svg('back', 'ic')}Needs you</a><div class="a"><h1>${esc(spec || row)}</h1></div>` +
      `<div class="mu sm13">${esc(proj || '')}</div></div><div class="bd"><section class="state"><h2>Starting</h2><p class="mu">Its hosted session has started. It shows here, with its first question, once the board is read again, usually within 20 seconds.</p><div><a class="b" href="./?row=${esc(enc(row))}&amp;started=1">Check again</a></div></section></div>`
    return { cls: 'app nv open', cols, body: `${queue}<section class="rd" id="item">${wait}</section>${rail}` }
  }
  const item = shown
    ? openItemHtml(shown, ordered, model, { now, flow, from, step })
    : `<div class="bd">${from ? fromHtml(model, from) : ''}<p class="mu">Nothing to open.</p></div>`
  return { cls: `app nv${chosen ? ' open' : ''}`, cols, open: shown, body: `${queue}<section class="rd" id="item">${item}</section>${rail}` }
}

module.exports = { needsPlace, kindOf, queueOf, sentenceOf, waitedOf, handsHtml, railHtml, openItemHtml, withNext }
