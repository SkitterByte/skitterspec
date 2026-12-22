'use strict'

/**
 * One spec (feat-hub-control-surface phase 4), drawn to the Claude Design
 * canvas (`specs/…/feat-hub-control-surface/design/Spec.dc.html`): where a
 * spec is, what comes next, its phases, and every way to steer it.
 *
 * - THE HEADER: its project, kind and epic; its state, with how long ago an
 *   agent's beat proved it; its branch; the overview's one-line summary; and
 *   "Next:", the board's own sentence for its next action.
 * - THE MODE: supervised or autonomous and how the run ends, each with where
 *   it came from, as the run index says them. READ-ONLY HERE: the project's
 *   server takes a mode switch only on its own run page's `run/mode` write,
 *   and the hub forwards no such write (`hub-forward.test.js`: "one write,
 *   and only that one"), so the page names the `/spec-auto` command instead.
 * - THE PHASES: done (with its kept snapshot, where its page is served),
 *   now (tasks ticked, and the agent's last step: the hub keeps no longer
 *   log), to do, and the first unfinished phase with manual steps flagged as
 *   where the run will stop.
 * - THE RAIL: the agent's card, the message box (the agent's existing
 *   message route) with the last message and when it was picked up, and the
 *   run controls the spec's thread offers (Pause after this phase, Stop now,
 *   Resume), each an existing route. No park form (decision 3).
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1). Epic progress, commit
 * counts, test results per phase and a log of past actions have no reading
 * the hub holds, so none is drawn. A field that could not be read says so.
 *
 * PURE: a model in, HTML out, every value escaped. What the board does not
 * carry is read by `specread.js` and joined to the row as `detail`, and the
 * agent's messages as `inbox`, by the renderer.
 */

const page = () => require('../page.js')
const frame = () => require('./frame.js')
const running = () => require('./running.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const enc = encodeURIComponent

const MODE_WORD = Object.freeze({ auto: 'Autonomous', supervised: 'Supervised' })
const THEN_WORD = Object.freeze({ pause: 'pause', push: 'push the branch', pr: 'open a pull request' })
const FROM_WORD = Object.freeze({ flag: 'a flag', run: "this spec's run", header: 'the spec header', user: 'your default', config: 'env.config.json', default: 'the default' })

// Where a spec of each group is listed, for the way back.
const BACK = Object.freeze({ needsYou: ['./', 'Needs you'], running: ['running', 'Running'], inProgress: ['running', 'Running'], parked: ['waiting', 'Waiting'], backlog: ['waiting', 'Waiting'], done: ['day', 'Day'] })

/** The project's page for this spec, through the hub, with `rest` after it. */
const pageAt = (r, rest = '') => `p/${enc(r.project)}/${enc(r.spec)}${rest}`

/* ---------------------------------------------------------------- header */

/** Its state as `{ dot, text }`, with the beat that proves it. Pure. */
function stateOf(r, now) {
  const a = r.agent
  const live = a && a.state !== 'gone' && a.at ? frame().agoWords(a.at, now) : ''
  const proven = live ? ` · proven ${live} ago` : ''
  switch (r.group) {
    case 'needsYou':
      return { dot: 'needs', text: `Waiting on you${proven}` }
    case 'running':
      return { dot: 'run', text: `Running${proven}` }
    case 'inProgress':
      return { dot: 'wait', text: a && a.state === 'gone' ? 'In progress · its agent is gone' : r.agent === undefined && !r.hosted ? 'In progress · cannot tell who is on it' : `In progress · nobody on it${proven}` }
    case 'parked':
      return { dot: 'wait', text: `Parked${r.on ? ` until ${r.on}` : ''}` }
    case 'done':
      return { dot: 'done', text: 'Complete' }
    case 'backlog':
      return { dot: '', text: 'Not started' }
    default:
      return { dot: 'unk', text: 'Cannot tell' }
  }
}

function headerHtml(r, d, now) {
  const [backHref, backWord] = BACK[r.group] || ['./', 'Needs you']
  const chips = [`<span class="chip">${esc(page().badgeOf(r))}</span>`]
  if (d && d.kind) chips.push(`<span class="chip">${esc(d.kind.toLowerCase())}</span>`)
  // The epic's name only: its progress is read off the base branch by git,
  // which a page drawn per request does not do.
  if (d && d.epic) chips.push(`<span class="chip">epic: ${esc(d.epic)}</span>`)
  const st = stateOf(r, now)
  const branch = d && d.branch ? `<span class="end mu sm13">branch <span class="mono">${esc(d.branch)}</span></span>` : ''
  const summary = d && d.summary ? `<p data-summary>${esc(d.summary)}</p>` : ''
  return (
    `<div class="f fw sm13"><a class="back" href="${esc(backHref)}">${esc(backWord)}</a><span class="mu">›</span>${chips.join('')}</div>` +
    `<div class="f fw"><h1>${esc(r.spec)}</h1><span class="chip acc" data-state="${esc(r.group)}"><span class="dot ${st.dot}"></span>${esc(st.text)}</span>${branch}</div>` +
    summary
  )
}

/* ------------------------------------------------------------ next + mode */

function nextHtml(r) {
  const sentence = r.sentence || r.text || ''
  const lead = r.group === 'running' ? 'Next: nothing from you.' : r.group === 'needsYou' ? 'Next: you.' : 'Next:'
  const open = r.group === 'needsYou' ? ` <a href="${esc(page().openHref(r))}">Open it in Needs you</a>` : ''
  return `<div class="f fw" data-next><span class="kh">${esc(lead)}</span><span>${esc(sentence || 'The board says nothing more.')}</span>${open}</div>`
}

/**
 * The mode and the ending, read-only, with the command that switches it.
 * Cannot tell is said as that, with both commands, never as a mode.
 */
function modeHtml(r, d) {
  const P = page()
  const e = d && d.effective
  if (r.group === 'done') return ''
  if (!e || !MODE_WORD[e.mode]) {
    return (
      `<div class="stack g4" data-mode="unknown"><span class="sm13"><span class="mu">Mode:</span> cannot tell</span>` +
      `<span class="cap mu">Its run record could not be read here. To set it, in that project:</span>${P.commandHtml('/spec-auto on', 'claude')}${P.commandHtml('/spec-auto off', 'claude')}</div>`
    )
  }
  const other = e.mode === 'auto' ? '/spec-auto off' : '/spec-auto on'
  const ending = e.mode === 'auto' ? `<span class="sm13"><span class="mu">When every phase is done it will</span> ${esc(THEN_WORD[e.then] || e.then)} <span class="mu">· from ${esc(FROM_WORD[e.thenFrom] || e.thenFrom)}</span></span>` : ''
  return (
    `<div class="stack g4" data-mode="${esc(e.mode)}"><span class="sm13"><span class="mu">Mode:</span> <strong>${esc(MODE_WORD[e.mode])}</strong> <span class="mu">· from ${esc(FROM_WORD[e.modeFrom] || e.modeFrom)}</span></span>${ending}` +
    `<span class="cap mu">The hub shows the mode and does not switch it: the project's server takes a switch only on its own run page. To switch, in a session in that project, any time, mid-run included:</span>${P.commandHtml(other, 'claude')}</div>`
  )
}

/* ---------------------------------------------------------------- phases */

const STATUS_CHIP = Object.freeze({ done: ['done', 'done'], 'in-progress': ['acc', 'now'], 'not-started': ['', 'to do'], cancelled: ['unk', 'cancelled'] })

/** The agent's last step, for the phase being built, or ''. Pure. */
function lastStepWords(r, now) {
  const a = r.agent
  if (!a || a.state === 'gone') return ''
  const tool = a.tool && a.tool.name ? `${a.tool.name}${a.tool.target ? ` ${String(a.tool.target).split(/[\\/]/).slice(-2).join('/')}` : ''}` : ''
  const ago = a.at ? frame().agoWords(a.at, now) : ''
  const ctx = a.context && Number.isFinite(a.context.pct) ? `context ${a.context.pct}%` : ''
  return [tool ? `last: ${tool}${ago ? ` ${ago} ago` : ''}` : '', ctx].filter(Boolean).join(' · ')
}

function phasesHtml(r, d, now) {
  const P = page()
  if (!d) {
    return `<p class="sm13 mu" data-phases="unknown">Its phases cannot be read here: its folder was not found from ${esc(r.worktree ? 'its worktree' : 'its project')}. This says nothing about how far it is.</p>${P.segsHtml(r)}`
  }
  if (!d.phases) return `<p class="sm13 mu" data-phases="unknown">Its phases cannot be told: its folder has no phase files this can read.</p>${P.segsHtml(r)}`
  if (!d.phases.length) return '<p class="sm13 mu" data-phases="none">An epic has no phases of its own.</p>'
  const stopAt = d.phases.find((p) => p.status !== 'done' && p.status !== 'cancelled' && p.manual > 0)
  const items = d.phases.map((p) => {
    const [cls, word] = STATUS_CHIP[p.status] || ['unk', 'cannot tell']
    const tasks = p.tasksTotal ? (p.status === 'in-progress' ? `${p.tasksDone} of ${p.tasksTotal} tasks ticked` : `${p.tasksTotal} task${p.tasksTotal === 1 ? '' : 's'}`) : ''
    const step = p.status === 'in-progress' ? lastStepWords(r, now) : ''
    const manual = p.manual && p.status !== 'done' && p.status !== 'cancelled' ? `has ${p.manual} manual step${p.manual === 1 ? '' : 's'}${p === stopAt ? ': the run will stop here and ask you' : ''}` : ''
    const sub = [tasks, step, manual].filter(Boolean).join(' · ')
    const snap = p.status === 'done' && r.served && !r.relayed && (d.snapshots || []).includes(p.n) ? `<a class="btn" href="${esc(pageAt(r, `/phase-${p.n}`))}">Read the snapshot</a>` : ''
    return (
      `<li class="card${p.status === 'in-progress' ? ' cur' : ''}" data-phase="${esc(p.n)}" data-status="${esc(p.status)}"${p === stopAt ? ' data-stops' : ''}>` +
      `<div class="f"><span class="chip ${cls}">${esc(word)}</span><span class="grow"><strong>${esc(p.n)} · ${esc(p.title)}</strong>${sub ? `<br><span class="sm13 mu">${esc(sub)}</span>` : ''}</span>${snap}</div></li>`
    )
  })
  const done = d.phases.filter((p) => p.status === 'done').length
  const counted = d.phases.filter((p) => p.status !== 'cancelled').length
  return `<p class="sm13 mu">${done} of ${counted} done</p><ol class="stack g4 phs">${items.join('')}</ol>`
}

/** Its own page's tabs, where the page is served; else why not. */
function aboutHtml(r, d) {
  const P = page()
  if (r.served && !r.relayed) {
    const snaps = d && d.snapshots && d.snapshots.length ? ` · ${d.snapshots.length} snapshot${d.snapshots.length === 1 ? '' : 's'}` : ''
    return (
      `<div class="f fw" data-about><a class="btn" href="${esc(pageAt(r, '?tab=spec'))}">Read the spec</a><a class="btn" href="${esc(pageAt(r, '?tab=history'))}">History</a>` +
      `<a class="btn" href="${esc(pageAt(r, '?tab=review'))}">Reviews${esc(snaps)}</a><a class="btn" href="${esc(P.pageSrc(r))}">Its page</a></div>`
    )
  }
  if (r.group === 'done') return '<p class="sm13 mu" data-about>It is complete, and a finished spec\'s page is not served.</p>'
  if (r.relayed) return '<p class="sm13 mu" data-about>Its page opens on the machine that serves it.</p>'
  return `<div class="stack g4" data-about><p class="sm13 mu">Its page is not being served, so its spec, history and reviews are not linked here. In that project, run:</p>${P.commandHtml(P.SERVE)}</div>`
}

/* ------------------------------------------------------------------ rail */

function agentCardHtml(r, model, now) {
  const P = page()
  const a = r.agent
  const h = r.hosted || null
  if (a && a.state === 'gone') {
    return (
      `<div class="card" data-agent="gone"><div class="f"><span class="dot"></span><strong class="grow">${esc(a.name || 'Its session')}</strong><span class="cap mu">gone</span></div>` +
      `<p class="sm13 mu">Not seen since ${esc(P.sinceWords(a.at, now))}. What it last showed is not current. To bring it back:</p>${P.commandHtml(P.resumeLine(a))}</div>`
    )
  }
  if (a) {
    const href = P.agentLink(a, model)
    const name = a.name ? (href ? `<a href="${esc(href)}">${esc(a.name)}</a>` : esc(a.name)) : `<span class="mono">${esc(String(a.session || '').slice(0, 8))}</span>`
    const where = a.machine && a.machine.label ? `<span class="cap mu">${esc(a.machine.label)}</span>` : ''
    const tool = a.tool && a.tool.name ? `${a.tool.name}${a.tool.target ? ` ${String(a.tool.target).split(/[\\/]/).slice(-2).join('/')}` : ''}` : ''
    const ago = a.at ? frame().agoWords(a.at, now) : ''
    const ctx = a.context && Number.isFinite(a.context.pct) ? `${a.context.pct}%` : 'cannot tell'
    const n = r.run && Number.isInteger(r.run.compactions) ? r.run.compactions : null
    const compacted = n === null ? '' : n === 0 ? ' · not compacted in this phase' : ` · compacted ${n} time${n === 1 ? '' : 's'} in this phase`
    return (
      `<div class="card" data-agent="${esc(a.state)}"><div class="f"><span class="dot ${a.state === 'working' ? 'run' : 'needs'}"></span><strong class="grow">${name}</strong>${where}${P.remoteHtml(a)}</div>` +
      `<dl class="kv"><dt>State</dt><dd>${esc(P.agentState(a, now))}</dd><dt>Last action</dt><dd>${tool ? `${esc(tool)}${ago ? ` · ${esc(ago)} ago` : ''}` : '<span class="mu">none reported yet</span>'}</dd>` +
      `<dt>Context</dt><dd>${esc(ctx)}${esc(compacted)}</dd></dl></div>`
    )
  }
  if (h) {
    const cause = h.cause ? running().causeWords(h.cause) : null
    return `<div class="card" data-agent="hosted"><div class="f"><span class="dot ${h.state === 'working' ? 'run' : 'wait'}"></span><strong class="grow">Hosted session</strong><span class="cap mu">${esc(P.HOSTED_WORD[h.state] || h.state)}</span></div>${cause ? `<p class="sm13 mu">${esc(cause)}</p>` : ''}</div>`
  }
  // `agent` UNDEFINED is the hub's cannot-tell (agents.js): no session of
  // this project beats. Null is the positive "nobody on it".
  if (r.agent === undefined) return '<div class="card unk" data-agent="unknown"><p class="sm13 mu">Cannot tell whether an agent is on it: this project\'s sessions send no heartbeat.</p></div>'
  return '<div class="card" data-agent="none"><p class="sm13 mu">No agent on this spec.</p></div>'
}

/** The last message sent to the agent, and when it was picked up. Pure. */
function lastMessageHtml(r, now) {
  const list = Array.isArray(r.inbox) ? r.inbox : []
  const m = list[list.length - 1]
  if (!m) return ''
  const sent = m.at ? frame().whenWords(m.at, now) : ''
  const picked = m.deliveredAt && m.deliveredAt !== 'unknown' ? `picked up ${frame().whenWords(m.deliveredAt, now)}` : m.deliveredAt ? 'picked up' : 'not picked up yet'
  return `<div class="say${m.deliveredAt ? ' done' : ' wait'}" data-last-message>${esc(`Sent ${sent} · ${picked}: “${m.text}”`)}</div>`
}

function steerHtml(r, { sentMessage, now }) {
  const a = r.agent
  if (!a || a.state === 'gone' || !a.name || r.relayed) {
    return `<p class="sm13 mu" data-steer="none">${a && a.state === 'gone' ? 'Its agent is gone, so nothing can be sent to it.' : 'No live agent to message. A message goes to a session that is running.'}</p>`
  }
  const action = `agent/${enc(r.project)}/${enc(a.name)}/message?back=${enc(r.spec)}`
  const said = sentMessage ? '<p class="say done" role="status">Queued. It reads it after its next tool call.</p>' : ''
  return (
    `<form method="post" action="${esc(action)}" class="stack g4" data-steer><label class="stack g4"><span class="sm13">Send it a message. It reads this after its current step.</span>` +
    `<textarea name="text" rows="3" required></textarea></label><div class="f fw"><button class="btn" type="submit">Send</button><span class="cap mu">The only free text an agent gets from here, besides answers.</span></div></form>` +
    `${said}${lastMessageHtml(r, now)}`
  )
}

/** What each run control does, said beside it. */
function controlNote(value, r) {
  const m = r.detail && r.detail.phases ? r.detail.phases.find((p) => p.status === 'in-progress') : null
  if (value === 'pause') return `Finishes ${m ? `phase ${m.n}` : 'the phase it is on'}, then stops for your review.`
  if (value === 'stop') return 'Halts at once. Keeps everything, uncommitted changes included.'
  if (value === 'resume') return 'Starts it again, supervised.'
  if (value === 'resume-auto') return 'Starts it again on auto.'
  return ''
}

/**
 * Slow it down: the run controls the spec's thread offers, each a plain form
 * to its control route through the hub, then the hosted verbs where nobody
 * live is on it. Pure.
 */
function controlsHtml(r, model, now) {
  const P = page()
  const parts = []
  const controls = r.run && Array.isArray(r.run.controls) ? r.run.controls : []
  if (controls.length && r.served && !r.relayed) {
    const action = pageAt(r, '/control')
    parts.push(
      controls
        .map((c) => `<div class="f top-al"><form method="post" action="${esc(action)}" class="ia"><input type="hidden" name="control" value="${esc(c.value)}"><button class="btn${c.value === 'stop' ? ' stop' : ''}" type="submit" data-control="${esc(c.value)}"${c.value === 'stop' ? ' data-destructive' : ''}>${esc(c.label)}</button></form><span class="cap mu grow">${esc(controlNote(c.value, r))}</span></div>`)
        .join(''),
    )
  } else if (controls.length) {
    parts.push(`<p class="sm13 mu">Its page is not being served, so ${esc(controls.map((c) => c.label).join(', '))} ${controls.length === 1 ? 'is' : 'are'} not offered here. In that project, run:</p>${P.commandHtml(P.SERVE)}`)
  }
  // Nobody live on it: the hosted verbs (Start, Next phase, Resume, or Stop
  // for a hosted session already busy), and a gone tab's own way back.
  const a = r.agent
  const live = a && a.state !== 'gone'
  if (!live) {
    const hosted = P.hostedHtml(r)
    if (hosted) parts.push(hosted)
    if ((r.group === 'inProgress' || r.group === 'running') && !r.hosted) parts.push(`<p class="cap mu">Or <span class="mono">/spec-resume ${esc(r.spec)}</span> in a new session in that project.</p>`)
  }
  if (!parts.length) return `<p class="sm13 mu" data-controls="none">${r.group === 'done' ? 'It is complete. Nothing to steer.' : r.run ? 'Nothing to pause or stop: no run is working on it.' : 'Its run state cannot be read here, so no control is offered.'}</p>`
  return `<div class="stack g8" data-controls>${parts.join('')}</div>`
}

function railHtml(r, model, { now, sentMessage }) {
  return (
    `<aside class="pane rail" aria-label="Steer this spec">` +
    `<div class="hd">Agent</div>${agentCardHtml(r, model, now)}` +
    `<div class="hd">Steer</div>${steerHtml(r, { sentMessage, now })}` +
    `<div class="hd">Slow it down</div>${controlsHtml(r, model, now)}` +
    `<p class="cap mu">There is no delete, reset, cancel or park here.</p></aside>`
  )
}

/* ------------------------------------------------------------------ place */

/**
 * One spec, as the page's main: `{ cls, cols, open, body }`, the shape
 * every view hands `renderHubPage`. A spec the board does not name says so.
 */
function specPlace(model, { row = null, now = new Date(), sentMessage = false } = {}) {
  const P = page()
  const r = row ? Object.values(model.groups || {}).flat().find((x) => P.keyOf(x) === row) || null : null
  if (!r) {
    const [proj, spec] = String(row || '').split('/')
    const body =
      `<section class="pg"><section class="state" style="max-width:560px"><h2>${esc(spec || row || 'No spec named')} is not on the board</h2>` +
      `<p class="mu">${proj ? `${esc(proj)} has no spec by that name in flight, or the board has not been read since it started.` : 'The address names no spec.'}</p><div><a class="b" href="./">Needs you</a></div></section></section>`
    return { cls: 'app list', cols: 'minmax(0,1fr)', body }
  }
  const d = r.detail || null
  const main =
    `<section class="pane main stack sp1" aria-label="Spec"><div class="stack g16" style="max-width:820px">` +
    headerHtml(r, d, now) +
    `<div class="card" style="background:var(--sunken)">${nextHtml(r)}${P.checkHtml(r, now)}${modeHtml(r, d)}</div>` +
    `<div class="hd">Phases</div>${phasesHtml(r, d, now)}` +
    `<div class="hd">About this spec</div>${aboutHtml(r, d)}` +
    `</div></section>`
  return { cls: 'app open spec', cols: 'minmax(0,1fr) minmax(0,400px)', open: r, body: `${main}${railHtml(r, model, { now, sentMessage })}` }
}

module.exports = { specPlace, stateOf, MODE_WORD }
