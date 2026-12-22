'use strict'

/**
 * Running (feat-hub-control-surface phase 3), drawn to the Claude Design
 * canvas (`specs/…/feat-hub-control-surface/design/Running.dc.html`) and the
 * runbook's "Is it stuck?" table: every agent and every spec in flight, in
 * three groups, each row saying what it means and the smallest safe thing
 * to do.
 *
 * - WORKING. Nothing to do: an agent working, a hosted session working, one
 *   at its prompt, one queued for a slot.
 * - WORTH A LOOK. Read first, then decide: a working agent whose last tool
 *   call is old, whose context is filling, or whose run compacted in this
 *   phase. The thresholds are below, each from a reading the model holds.
 * - IN PROGRESS WITH NOBODY ON IT. Each keeps all its work: stopped early
 *   (with its cause in words), interrupted, its agent gone, held by Stop, or
 *   cannot tell.
 *
 * A project whose runner has not started gets one quiet line, since that is
 * normal until work is asked for.
 *
 * EVERY ACTION IS AN EXISTING CONTROL. Resume and Resume as hosted are the
 * hosted verbs (`_drive/<project>`), Pause after this phase, Stop now, Resume
 * and Resume on auto are the run controls the spec's thread offers
 * (`p/<project>/<spec>/control`, judged by the project's server), and a gone
 * tab gets its `claude --resume` line to copy. There is no delete, reset or
 * cancel anywhere on this view.
 *
 * DRAWN ONLY FROM WHAT THE HUB CAN PROVE (decision 1). The canvas's "the
 * process is alive and using CPU" and "this suite usually takes 8m" have no
 * signal in the model, so neither is ever said.
 *
 * PURE: a model in, HTML out, every value escaped. With an agent selected
 * (`/agent/<project>/<name>`, `running?agent=`), its panel is drawn by
 * `agentpage.js` and handed in whole.
 */

const page = () => require('../page.js')
const frame = () => require('./frame.js')

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const enc = encodeURIComponent

/*
 * WORTH A LOOK, from what the model holds and nothing else.
 *
 * - QUIET_MS: a working agent's beat is written on every tool call, so its
 *   age is how long since its last one. A long test suite or build is one
 *   tool call that can run for several minutes, so a few minutes of quiet is
 *   normal (the runbook: "a long test suite looks exactly like a hang").
 *   Fifteen is past most of those, and far short of `WORKING_LIMIT_MS` (2h),
 *   where the hub stops calling it working at all.
 * - CONTEXT_LOOK_PCT: the context ring's amber step (`usage.js` AMBER_AT,
 *   60%), the point the runbook says to keep an eye on.
 * - COMPACTIONS_LOOK: compactions the run recorded in its current phase. The
 *   runbook's "if one phase keeps compacting, press Pause after this phase";
 *   context drops back after a compaction, so this is the only trace of it.
 *
 * WHAT WOULD FOOL THESE: a working agent with no beat age (none is drawn as
 * quiet), no context reading (none is drawn as filling), or no run record
 * (no compaction is claimed). Each absence draws nothing, never a warning.
 */
const QUIET_MS = 15 * 60_000
const CONTEXT_LOOK_PCT = require('../usage.js').AMBER_AT
const COMPACTIONS_LOOK = 1

/* ----------------------------------------------------------------- words */

const minutes = (ms) => {
  const m = Math.floor(ms / 60_000)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d`
}

/** `Edit hub/page.js`, from an agent's last tool, or null. Pure. */
function toolWords(a) {
  if (!a || !a.tool || !a.tool.name) return null
  const target = a.tool.target ? ` ${String(a.tool.target).split(/[\\/]/).slice(-2).join('/')}` : ''
  return `${a.tool.name}${target}`
}

/** `40s ago`, from an agent's beat, or ''. Pure. */
function agoOf(a, now) {
  const w = a && a.at ? frame().agoWords(a.at, now) : ''
  return w ? `${w} ago` : ''
}

/** The phase a row's board text names, as `2 of 4`, or null. Pure. */
function phaseOf(r) {
  const m = r ? /\bphase (\d+) of (\d+)\b/.exec(r.text || '') : null
  return m ? `${m[1]} of ${m[2]}` : null
}

/**
 * A stop cause in words (decision 2): a usage limit, an error with its first
 * line, or "ended its turn with phases left", the raw text kept beside an
 * unknown ending. Pure.
 */
function causeWords(cause) {
  if (!cause || !cause.kind) return null
  if (cause.kind === 'usage-limit') return `Cause: usage limit${cause.text ? ` (${cause.text})` : ''}.`
  if (cause.kind === 'error') return `Cause: an error${cause.text ? `: ${cause.text}` : ''}.`
  return `Cause: it ended its turn with phases left${cause.text ? ` (${cause.text})` : ''}.`
}

/** When the 5h window resets, as the strip says it, or null when not known. Pure. */
function fiveHourReset(model, now) {
  const l = model && model.limits
  const w = l && l.state === 'ok' ? l.fiveHour : null
  if (!w || !w.resetsAt) return null
  return frame().whenWords(w.resetsAt, now) || null
}

/* ---------------------------------------------------------------- sorting */

/**
 * Every entry Running draws, in its three groups: `{ working, look, nobody,
 * quiet }`. Each entry is `{ kind, row, agent, project, ... }`. Pure.
 */
function groupsOf(model, now = new Date()) {
  const P = page()
  const g = model.groups || {}
  const agents = model.agents || []
  const hosts = model.hosts || {}
  const working = []
  const look = []
  const nobody = []
  const seenRows = new Set()
  const onRow = new Set()

  const hostedState = (r) => (r && r.hosted ? r.hosted.state : null)
  const lookReasons = (a, r) => {
    const why = []
    if (a && a.state === 'working' && Number.isFinite(a.ageMs) && a.ageMs >= QUIET_MS) why.push('quiet')
    if (a && a.context && Number.isFinite(a.context.pct) && a.context.pct >= CONTEXT_LOOK_PCT) why.push('context')
    const n = r && r.run && Number.isInteger(r.run.compactions) ? r.run.compactions : null
    if (n !== null && n >= COMPACTIONS_LOOK) why.push('compacted')
    return why
  }

  // The rows the board calls running: proven worked by an agent or a host.
  for (const r of g.running || []) {
    seenRows.add(r)
    const a = r.agent || null
    if (a) onRow.add(a.session)
    const hs = hostedState(r)
    if (hs === 'queued') working.push({ kind: 'queued', row: r, agent: a, project: r.project })
    else if (r.run && r.run.held && (!a || a.state !== 'gone')) nobody.push({ kind: 'held', row: r, agent: a, project: r.project, stopping: true })
    else if (a && a.state === 'working') {
      const why = lookReasons(a, r)
      ;(why.length ? look : working).push({ kind: 'working', row: r, agent: a, project: r.project, why })
    } else if (a && a.state === 'waiting') working.push({ kind: 'prompt', row: r, agent: a, project: r.project })
    else if (hs === 'waiting') working.push({ kind: 'waiting-you', row: r, agent: a, project: r.project })
    else if (r.hosted) working.push({ kind: 'hosted', row: r, agent: a, project: r.project })
    // The board calls it running and nothing here says otherwise (no beats
    // were joined, no host record): its own sentence, never a guess.
    else working.push({ kind: 'board', row: r, agent: a, project: r.project })
  }

  // In progress with nobody on it, and any hosted run that stopped early
  // (which Needs you lists as well: it waits on a Resume).
  const stoppedHosted = (r) => ['stalled', 'failed', 'interrupted', 'stopped'].includes(hostedState(r))
  const idle = [...(g.inProgress || []), ...(g.needsYou || []).filter((r) => stoppedHosted(r) && !(g.inProgress || []).includes(r))]
  for (const r of idle) {
    if (seenRows.has(r)) continue
    seenRows.add(r)
    const a = r.agent || null
    if (a) onRow.add(a.session)
    const hs = hostedState(r)
    let kind
    if (r.run && r.run.held) kind = 'held'
    else if (hs === 'stalled' || hs === 'failed') kind = 'stopped'
    else if (hs === 'interrupted') kind = 'interrupted'
    else if (hs === 'stopped') kind = 'halted'
    else if (a && a.state === 'gone') kind = 'gone'
    // `agent` UNDEFINED is the hub's cannot-tell: a project none of whose
    // sessions beat (agents.js). Null is the positive "nobody on it".
    else if (r.agent === undefined && !r.hosted) kind = 'unknown'
    else kind = 'idle'
    nobody.push({ kind, row: r, agent: a, project: r.project })
  }

  // Agents on no row the board drew: working, at a prompt, or gone.
  for (const a of agents) {
    if (onRow.has(a.session)) continue
    if (a.row && seenRows.has(a.row)) continue
    if (a.row) continue // on a row in another group (Needs you, Waiting): drawn there
    const project = P.projectOf(a, model)
    if (a.state === 'working') {
      const why = lookReasons(a, null)
      ;(why.length ? look : working).push({ kind: 'working', row: null, agent: a, project, why })
    } else if (a.state === 'waiting') working.push({ kind: 'prompt', row: null, agent: a, project })
    else if (a.state === 'gone') nobody.push({ kind: 'gone', row: null, agent: a, project })
  }

  // Hosted sessions queued for a spec the board has no running row for.
  for (const [project, h] of Object.entries(hosts)) {
    const sessions = h && h.sessions ? Object.values(h.sessions) : []
    for (const s of sessions) {
      if (s.state !== 'queued') continue
      if (working.some((e) => e.kind === 'queued' && e.project === project && e.row && e.row.spec === s.target)) continue
      working.push({ kind: 'queued', row: null, agent: null, project, target: s.target })
    }
  }

  // A project that could not be read: cannot tell, never empty.
  for (const c of model.cannotTell || []) nobody.push({ kind: 'cannot-read', row: null, agent: null, project: c.project, reason: c.reason })

  const ORDER = { stopped: 0, interrupted: 1, gone: 2, held: 3, halted: 4, idle: 5, unknown: 6, 'cannot-read': 7 }
  nobody.sort((x, y) => ORDER[x.kind] - ORDER[y.kind])
  const WORK = { working: 0, hosted: 1, board: 1, prompt: 2, 'waiting-you': 3, queued: 4 }
  working.sort((x, y) => WORK[x.kind] - WORK[y.kind])

  // Runners not started: the projects with nothing drawn here and a host
  // record that says it is not running. One line for them all.
  const drawn = new Set([...working, ...look, ...nobody].map((e) => e.project))
  const quiet = (model.projects || []).map((p) => p.name).filter((n) => hosts[n] && hosts[n].running === false && !drawn.has(n))
  return { working, look, nobody, quiet }
}

/* --------------------------------------------------------------- the rows */

const hidden = (fields) => Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')

/** A hosted verb as a plain form, posted to the project's host through the hub. */
function driveForm(r, verb, label, { cls = 'b', note = '' } = {}) {
  if (!r || !r.drive || r.relayed) return ''
  return `<form method="post" action="${esc(r.drive.action)}" class="ia">${hidden({ target: r.spec, verb })}<button class="${cls}" type="submit">${esc(label)}</button></form>${note ? `<span class="cap mu">${esc(note)}</span>` : ''}`
}

/**
 * The run controls the spec's thread offers now (`r.run.controls`), each its
 * own plain form to the spec's control route through the hub. Only where its
 * page is served: that route is the project's server's. Pure.
 */
function controlForms(r, only = null) {
  if (!r || !r.run || !Array.isArray(r.run.controls) || !r.served || r.relayed) return ''
  const action = `p/${enc(r.project)}/${enc(r.spec)}/control`
  return r.run.controls
    .filter((c) => !only || only.includes(c.value))
    .map((c) => `<form method="post" action="${esc(action)}" class="ia">${hidden({ control: c.value })}<button class="b${c.value === 'stop' ? ' stop' : ''}" type="submit" data-control="${esc(c.value)}"${c.value === 'stop' ? ' data-destructive' : ''}>${esc(c.label)}</button></form>`)
    .join('')
}

/** Where an agent's panel opens, or null for one with no name or project. */
function agentHref(a, model) {
  return a ? page().agentLink(a, model) : null
}

/** The Spec cell: the spec, linked to its page, and its project's chip. */
function specCell(e) {
  const P = page()
  const r = e.row
  if (e.kind === 'cannot-read') return `<span class="mu">Cannot tell</span><br><span class="chip unk">${esc(e.project)}</span>`
  const name = r ? `<a href="${esc(P.specHref(r))}">${esc(r.spec)}</a>` : e.target ? `<span class="mono">${esc(e.target)}</span>` : '<span class="mu">No spec</span>'
  const chip = r ? P.badgeOf(r) : e.project
  return `${name}${chip ? `<br><span class="chip">${esc(chip)}</span>` : ''}`
}

/** The Agent cell: who is on it, and how it runs. */
function agentCell(e, model, now) {
  const a = e.agent
  const r = e.row
  const mode = r && r.run ? (r.run.auto ? 'autonomous' : r.run.paused ? 'supervised' : '') : ''
  if (e.kind === 'queued') return 'Queued'
  if (e.kind === 'cannot-read' || e.kind === 'unknown') return '<span class="mu">Cannot tell</span>'
  if (e.kind === 'held') return `Held${mode ? `<br><span class="mu">${esc(mode)}</span>` : ''}`
  if (a) {
    const href = agentHref(a, model)
    const name = a.name ? (href ? `<a href="${esc(href)}">${esc(a.name)}</a>` : esc(a.name)) : `<span class="mono">${esc(String(a.session || '').slice(0, 8))}</span>`
    const sub = a.state === 'gone' ? `gone ${frame().whenWords(a.at, now)}` : mode
    return `${name}${sub ? `<br><span class="mu">${esc(sub)}</span>` : ''}${page().remoteHtml(a)}`
  }
  if (r && r.hosted) {
    const ended = r.hosted.endedAt ? `ended ${frame().whenWords(r.hosted.endedAt, now)}` : mode
    return `Hosted${ended ? `<br><span class="mu">${esc(ended)}</span>` : ''}`
  }
  return '<span class="mu">Nobody</span>'
}

/** The Context cell: the agent's reading, or why there is none. */
function contextCell(e) {
  const a = e.agent
  if (!a || a.state === 'gone' || e.kind === 'queued') return '<span class="mu">–</span>'
  if (!a.context || !Number.isFinite(a.context.pct)) return '<span class="mu">cannot tell</span>'
  const hot = a.context.pct >= CONTEXT_LOOK_PCT
  return `<span class="${hot ? 't-wait kh' : ''}">${esc(a.context.pct)}%</span>`
}

/** The Doing now and What to do cells, by kind: `[doing, todo]`. */
function cellsOf(e, model, now) {
  const P = page()
  const r = e.row
  const a = e.agent
  const tool = toolWords(a)
  const ago = agoOf(a, now)
  const hosts = model.hosts || {}
  switch (e.kind) {
    case 'working': {
      if (!e.why || !e.why.length) return [tool ? `${esc(tool)}<br><span class="mu">${esc(ago)}</span>` : `<span class="mu">Working, no tool reported yet</span>`, '<span class="mu">Nothing</span>']
      const lines = []
      if (e.why.includes('quiet')) lines.push(`<span class="t-wait kh">Has not moved for ${esc(minutes(a.ageMs))}</span>${tool ? `<br><span class="mu">Last: ${esc(tool)}</span>` : ''}`)
      if (e.why.includes('context')) lines.push(`<span class="t-wait kh">Context filling up</span>`)
      if (e.why.includes('compacted')) lines.push(`<span class="mu">Compacted ${esc(r.run.compactions)} time${r.run.compactions === 1 ? '' : 's'} in this phase</span>`)
      if (!e.why.includes('quiet') && tool) lines.push(`<span class="mu">${esc(tool)} · ${esc(ago)}</span>`)
      const href = agentHref(a, model)
      const read = href ? `<a href="${esc(href)}">Read its last step</a>` : ''
      const todo = e.why.includes('quiet')
        ? `${read}<br><span class="cap mu">Possibly a long task. Read before you touch it.</span>`
        : `${controlForms(r, ['pause']) || read}`
      return [lines.join('<br>'), todo || '<span class="mu">Nothing yet</span>']
    }
    case 'hosted':
      return [`Hosted session working`, '<span class="mu">Nothing</span>']
    case 'board':
      return [esc(r.sentence || 'Running'), '<span class="mu">Nothing</span>']
    case 'prompt':
      // One at its prompt on no spec is listed in Needs you, as waiting on you.
      return [`At its prompt<br><span class="mu">${esc(ago ? `since ${ago}` : '')}</span>`, r ? '<span class="mu">Nothing. It waits for its next prompt.</span>' : '<a href="./">Listed in Needs you</a>']
    case 'waiting-you':
      return [`Waiting on you${r.hosted.wait && r.hosted.wait.kind ? `: ${esc(r.hosted.wait.kind)}` : ''}`, `<a href="${esc(P.openHref(r))}">Open it in Needs you</a>`]
    case 'queued': {
      const h = hosts[e.project]
      const using = h && h.sessions ? Object.values(h.sessions).filter((s) => s.state === 'working').length : null
      const slots = h && Number.isInteger(h.maxSessions) && using !== null ? ` ${using} of ${h.maxSessions} are in use.` : ''
      return [`<span class="mu">Waiting for a slot.${esc(slots)}</span>`, '<span class="mu">Nothing. It starts when a slot frees.</span>']
    }
    case 'stopped': {
      const h = r.hosted
      const cause = h.cause || null
      const head = h.state === 'failed' ? 'Could not start' : 'Ended early with work left'
      const retried = h.stall && h.stall.resumed ? 'Retried once already. ' : ''
      const words = causeWords(cause) || (h.stall && h.stall.reason ? `${h.stall.reason}.` : h.error ? `${String(h.error).split('\n')[0]}.` : '')
      const reset = cause && cause.kind === 'usage-limit' ? fiveHourReset(model, now) : null
      const wait = cause && cause.kind === 'usage-limit' ? (reset ? `Wait for the 5h reset (${reset}) before resuming.` : 'Wait for the 5h limit to reset before resuming; its reset time is not known here.') : ''
      return [
        `<span class="kh">${esc(head)}</span><br><span class="mu" data-cause="${esc(cause ? cause.kind : 'unknown')}">${esc(`${retried}${words}`)}</span>`,
        `${driveForm(r, 'resume', 'Resume') || '<span class="mu">Resume from its host</span>'}${wait ? `<br><span class="cap t-wait">${esc(wait)}</span>` : ''}`,
      ]
    }
    case 'interrupted':
      return ['<span class="kh">Interrupted</span><br><span class="mu">Its host stopped while it was mid-turn</span>', driveForm(r, 'resume', 'Resume', { note: 'Same session, where it left off' }) || '<span class="mu">Resume from its host</span>']
    case 'halted':
      return ['<span class="kh">Stopped</span><br><span class="mu">Its hosted session was stopped</span>', driveForm(r, 'resume', 'Resume') || '<span class="mu">Resume from its host</span>']
    case 'held': {
      const forms = controlForms(r, ['resume', 'resume-auto'])
      const head = e.stopping ? 'Stopping' : 'Stopped by you'
      return [
        `<span class="kh">${esc(head)}</span><br><span class="mu">Every session on this spec is held</span>`,
        forms ? `${forms}<br><span class="cap mu">Supervised or autonomous</span>` : `<span class="mu">Its page is not being served, so Resume is not offered here. In that project, run:</span>${P.commandHtml(P.SERVE)}`,
      ]
    }
    case 'gone': {
      const since = a && a.at ? P.sinceWords(a.at, now) : ''
      const line = a ? P.commandHtml(P.resumeLine(a)) : ''
      const hosted = r ? driveForm(r, 'resume', 'Resume as hosted', { cls: 'b gh' }) : ''
      return [`<span class="kh">Agent gone</span><br><span class="mu">Not seen since ${esc(since)}</span>`, `${line}${hosted ? `<span class="cap mu">Or:</span> ${hosted}` : ''}`]
    }
    case 'idle': {
      const hosted = driveForm(r, 'resume', 'Resume as hosted')
      return [
        `<span class="kh">Nobody on it</span><br><span class="mu">${esc(r.sentence || 'In progress, with no agent working it')}</span>`,
        `${hosted || ''}<span class="cap mu">Or <span class="mono">/spec-resume ${esc(r.spec)}</span> in a new session</span>`,
      ]
    }
    case 'unknown':
      return ['<span class="kh">Cannot tell</span><br><span class="mu">This project\'s sessions send no heartbeat, so whether an agent is on it cannot be told.</span>', '<span>Look, do not act.</span>']
    case 'cannot-read':
      return [`<span class="kh">Cannot tell</span><br><span class="mu">${esc(P.cap(e.reason || 'it could not be read'))}. Nothing is known of what runs there.</span>`, '<span>Look, do not act.</span> <a href="system">System</a>']
    default:
      return ['', '']
  }
}

function rowHtml(e, { model, now, selected }) {
  const [doing, todo] = cellsOf(e, model, now)
  const P = page()
  const phase = e.row ? phaseOf(e.row) : null
  const bar = e.row ? P.segsHtml(e.row) : ''
  const key = e.agent && e.agent.name && e.project ? `${e.project}/${e.agent.name}` : null
  const on = Boolean(selected && key && key === selected)
  return (
    `<tr${on ? ' class="sel" aria-current="true"' : ''} data-run="${esc(e.kind)}">` +
    `<th scope="row">${specCell(e)}</th><td>${agentCell(e, model, now)}</td>` +
    `<td>${phase ? esc(phase) : '<span class="mu">–</span>'}${bar}</td><td>${doing}</td><td>${contextCell(e)}</td><td>${todo}</td></tr>`
  )
}

const HEAD = '<thead><tr><th scope="col">Spec</th><th scope="col">Agent</th><th scope="col">Phase</th><th scope="col">Doing now</th><th scope="col">Context</th><th scope="col">What to do</th></tr></thead>'

function tableHtml(entries, opts) {
  return `<div class="scroll"><table class="rt">${HEAD}<tbody>${entries.map((e) => rowHtml(e, opts)).join('')}</tbody></table></div>`
}

/* ------------------------------------------------------------------ place */

/** `3 projects, read 2s ago`. Pure. */
function provenFor(model, now) {
  const n = (model.projects || []).length
  const ago = require('./frame.js').agoWords(model.readAt, now)
  return `${n === 1 ? '1 project' : `${n} projects`}${ago ? `, read ${ago} ago` : ''}`
}

/**
 * Running, as the page's main: `{ cls, cols, body }`, the shape every view
 * hands `renderHubPage`. `panel` is the selected agent's panel, drawn by
 * `agentpage.js`; `selected` its `<project>/<name>`.
 */
function runningPlace(model, { readLine = '', now = new Date(), panel = null, selected = null } = {}) {
  const { working, look, nobody, quiet } = groupsOf(model, now)
  const opts = { model, now, selected }
  const queued = working.filter((e) => e.kind === 'queued').length
  const busy = working.length - queued
  const counts = [`${busy} working`, queued ? `${queued} queued` : '', `${look.length} worth a look`, `${nobody.length} with nobody on ${nobody.length === 1 ? 'it' : 'them'}`].filter(Boolean).join(' · ')
  // An unreadable heartbeats folder makes "nothing working" a guess.
  const beats = model.agentsUnreadable ? `<p class="sm13 mu">The agents' heartbeats could not be read (${esc(model.agentsUnreadable)}). This says nothing about which agents are working.</p>` : ''
  const group = (dot, title, entries, empty) =>
    `<section class="grp" aria-label="${esc(title)}"><div class="hd"><span class="dot ${dot}"></span>${esc(title)}</div>` +
    (entries.length ? tableHtml(entries, opts) : `<p class="sm13 mu">${esc(empty)}</p>`) +
    '</section>'
  const quietLine = quiet.length
    ? `<p class="cap mu" data-quiet>${esc(quiet.join(', '))} ${quiet.length === 1 ? 'is' : 'are'} idle: ${quiet.length === 1 ? 'its runner has' : 'their runners have'} not been started yet. That is normal until work is asked for; any action starts it.</p>`
    : ''
  const none = !(model.projects || []).length && !(model.cannotTell || []).length ? '<p class="mu">No project has been seen on this machine yet.</p>' : ''
  // THE BOARD NOT READ (phase 7): one banner, and no group drawn empty under
  // it, since an empty group would say nothing is there.
  const unread = model.ok === false ? require('./states.js').boardUnreadHtml(model, { href: 'running' }) : ''
  // PROVEN EMPTY (phase 7): every project read, no agent working, nothing
  // queued, nothing worth a look and nobody missing from a spec in flight.
  const proven = model.ok !== false && !model.agentsUnreadable && !(model.cannotTell || []).length && (model.projects || []).length && !working.length && !look.length && !nobody.length
  const groups = proven
    ? `<section class="state" data-proven-empty><h2>No agents are working, and nothing is queued.</h2><p class="mu">Proven for ${esc(provenFor(model, now))}. Nothing is in progress with nobody on it.</p><div class="f fw"><a class="btn" href="waiting">See what is ready to start</a></div></section>`
    : group('run', 'Working. Nothing to do.', working, model.agentsUnreadable ? 'None can be shown.' : 'Nothing is working.') +
      group('wait', 'Worth a look. Read first, then decide.', look, 'Nothing looks off.') +
      group('', 'In progress with nobody on it. Each keeps all its work.', nobody, 'Nothing is in progress with nobody on it.')
  const main =
    `<section class="pane main stack" aria-label="Agents" data-live="${panel ? 'run-tables' : 'run'}"><div class="f fw"><h1 class="vt">Running</h1>${model.ok === false ? '' : `<span class="sm13 mu">${esc(counts)}</span>`}</div>` +
    (unread || `${groups}${beats}${quietLine}${none}`) +
    `<p class="sm13 mu rl">${esc(readLine)}</p></section>`
  const aside = panel || `<aside class="pane rail" aria-label="Selected agent"><p class="sm13 mu">Choose an agent to read its last step, steer it, or pause or stop it.</p><p class="cap mu">There is no delete, reset or cancel here.</p></aside>`
  return { cls: `app run${panel ? ' open' : ''}`, cols: 'minmax(0,1fr) minmax(0,400px)', body: `${main}${aside}` }
}

module.exports = { runningPlace, groupsOf, causeWords, QUIET_MS, CONTEXT_LOOK_PCT, COMPACTIONS_LOOK }
