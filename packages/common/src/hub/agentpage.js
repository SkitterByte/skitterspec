'use strict'

/**
 * The agent page (feat-agent-feed phase 1): one page per agent, at
 * `/agent/<project>/<name>`, answering "what is this agent doing,
 * and does it need me?".
 *
 * THE TOP SAYS WHO IT IS: project, spec, phase, state, context used, session
 * and machine. THE BODY IS ONE OF THREE THINGS, never a tab strip
 * (decision 1):
 *
 *   gone      it says so, with the resume command, and draws nothing of its
 *             last state as current
 *   needs     every open need, oldest first, each answerable in place
 *   working   its latest activity: the last tool and target, and how long ago
 *
 * NEEDS ARE READ, NOT COPIED (decision 2). They come from the project through
 * `spec-env needs` (via its host when one runs), and an answer is forwarded to
 * the project's own answer, step and verdict routes, the same ones its spec
 * page posts to. The hub keeps nothing but a receipt of what came back.
 *
 * The renderers are the spec page's (`env/specpage.js`), so a question, a step
 * and a proof read here exactly as they do on its tabs. Two things differ,
 * both by decision 5: every open step is drawn whole (no "tap to open"), and
 * every step can be reported as not working, with a box for what happened.
 */

const { esc, sinceWords, commandHtml, resumeLine } = require('./page.js')
const { ageWords } = require('./agents.js')

const STATE_WORD = Object.freeze({ working: 'Working', waiting: 'Waiting', gone: 'Gone' })
const STATE_CHIP = Object.freeze({ working: 'run', waiting: 'needs', gone: '' })

/** The address of an agent's page, relative to the hub's root. Pure. */
function agentHref(project, name) {
  return `./agent/${encodeURIComponent(project)}/${encodeURIComponent(name)}`
}

/** The project an agent belongs to, as the board names it, or null. Pure. */
function projectOfAgent(a, model) {
  if (a.row && a.row.project) return a.row.project
  if (a.repo) {
    const path = require('node:path')
    const rows = Object.values((model && model.groups) || {}).flat()
    const hit = rows.find((r) => r.repo && path.resolve(r.repo) === path.resolve(a.repo))
    if (hit) return hit.project
  }
  return a.project || null
}

/**
 * The agent a page names: by its name and its project. Several sessions may
 * have carried one name over a day; the live one wins, then the freshest.
 * Null when none does. Pure.
 */
function findAgent(model, project, name) {
  const order = { waiting: 0, working: 0, gone: 1 }
  const hits = (model.agents || []).filter((a) => a.name === name && projectOfAgent(a, model) === project)
  hits.sort((x, y) => (order[x.state] ?? 2) - (order[y.state] ?? 2) || x.ageMs - y.ageMs)
  return hits[0] || null
}

/** `Edit hub/page.js · 12s ago`, from the beat's last tool. Pure. */
function activityLine(a) {
  if (!a || !a.tool || !a.tool.name) return null
  const target = a.tool.target ? ` ${String(a.tool.target).split(/[\\/]/).slice(-2).join('/')}` : ''
  const secs = Math.max(0, Math.round((a.ageMs || 0) / 1000))
  const ago = secs < 60 ? `${secs}s ago` : `${ageWords(a.ageMs)} ago`
  return `${a.tool.name}${target} · ${ago}`
}

/** The header: who the agent is and what it is on. Pure. */
function headerHtml({ agent, project, phase = null, specHref = null, now }) {
  const ctx = agent.context && Number.isFinite(agent.context.pct) ? `${Math.round(agent.context.pct)}% context` : 'context: cannot tell'
  const state = agent.state === 'gone' ? `Gone, not seen since ${sinceWords(agent.at, now)}` : `${STATE_WORD[agent.state] || agent.state} ${ageWords(agent.ageMs)}`
  const spec = agent.spec
    ? specHref
      ? `<a class="mono" href="${esc(specHref)}" data-spec-link>${esc(agent.spec)}</a>`
      : `<span class="mono">${esc(agent.spec)}</span>`
    : '<span class="muted">No spec</span>'
  const machine = agent.machine && (agent.machine.label || agent.machine.id) ? esc(agent.machine.label || agent.machine.id) : 'this machine'
  return [
    '<header class="spec-head stack g4" data-live="agent-head">',
    `<p class="small muted">${esc(project)}</p>`,
    `<h1 class="t-title"><span class="sess">${esc(agent.name)}</span> ${spec}</h1>`,
    `<p class="line"><span class="chip ${STATE_CHIP[agent.state] || ''}">${esc(state)}</span>`,
    phase ? `<span class="small muted">Phase ${esc(phase.n)}${phase.title ? `: ${esc(phase.title)}` : ''}</span>` : '',
    `<span class="small muted">${esc(ctx)}</span></p>`,
    `<p class="small muted">Session <span class="mono">${esc(agent.session)}</span> · ${machine}</p>`,
    '</header>',
  ].join('')
}

/**
 * A step drawn whole for the agent page (decision 5): the spec page's own
 * step screen, with every Copy button shown, and a "Didn't work" box on every
 * step that does not already offer one. A step pressed Done collapses to its
 * title. Pure.
 */
function stepNeedHtml(need, action) {
  const page = require('../env/specpage.js')
  const p = need.phase
  if (need.done) {
    const title = need.proof ? need.proof.hypothesis || 'Proof' : need.step.text
    return `<p class="line"><span class="chip done">Done</span><span>${esc(title)}</span><span class="small muted">the agent ticks it on its next run</span></p>`
  }
  // A STEP WITH NO SCRIPT IS DONE OR NOT (phase 3): there is nothing it
  // printed, so its good result is read, not pasted back. The Result box and
  // Send result beside Done made three buttons out of one choice.
  const bare = !need.proof && need.step.scripts.length === 0 && !need.step.message
  const step = bare ? { ...need.step, wantsResult: false } : need.step
  let screen = need.proof ? page.proofScreen(p, need.proof, need.entries, action) : page.stepScreen(p, step, need.entries, action)
  if (bare && need.step.result) {
    const good = `<div class="ex-g"><span class="t-label">A good result</span><div>${esc(need.step.result)}</div></div>`
    screen = screen.replace(/(<form method="post")/, `${good}$1`)
  }
  // Copy is shown on every tier: the agent page's script falls back where
  // `navigator.clipboard` is withheld, so the button is never hidden.
  screen = screen.replace(/ data-copy hidden>/g, ' data-copy>')
  // Every step can be reported as failed (decision 5). The spec page offers
  // it only where a script asks for a result; here every step gets the box.
  if (!need.proof && !/class="wrong"/.test(screen)) {
    screen += page.problemForm({ action, phase: p.n, step: need.step.n, script: 0 })
  }
  screen = screen.replace(/>Something went wrong</g, '>Didn’t work<')
  // Each of its forms posts to this page, which forwards it to the step
  // route; the hidden field says which kind of need it answers.
  screen = screen.replace(/<form\b([^>]*)>/g, '<form$1 data-sending><input type="hidden" name="need" value="step">')
  return screen
}

/** A question, answered on its own form so answering it leaves the rest. Pure. */
function questionNeedHtml(need, action) {
  const page = require('../env/specpage.js')
  return `<form class="qs stack g16" method="post" action="${esc(action)}" data-sending><input type="hidden" name="need" value="question">${page.openQuestionHtml(need.question)}<button class="btn pri full" type="submit">Send</button></form>`
}

/** A review waiting on a verdict: its counts, the verdicts, and the diff. Pure. */
const countsOf = (t) => (t ? `${t.files} ${t.files === 1 ? 'file' : 'files'}, +${t.additions} \u2212${t.deletions}` : 'counts not recorded')

function reviewNeedHtml(need, { diffHref }) {
  return [
    `<p>Phase ${esc(need.phase ?? '?')} is built and waits on your verdict, in the bar at the bottom of the screen.</p>`,
    diffHref ? `<p><a class="btn" href="${esc(diffHref)}">Open the diff</a> <span class="small muted">to read it, comment, or ask for changes</span></p>` : '',
  ].join('')
}

/**
 * The verdict bar (phase 3): the review page's, pinned to the bottom of the
 * screen while a review is open, so the verdict cannot scroll away. Both
 * committing verdicts are equal: neither is the quiet one. Pure.
 */
function verdictBarHtml(need, { action, passId }) {
  const verdict = (value, label) =>
    `<form method="post" action="${esc(action)}" data-sending><input type="hidden" name="need" value="review"><input type="hidden" name="verdict" value="${value}">` +
    `<input type="hidden" name="phase" value="${esc(need.phase ?? '')}"><input type="hidden" name="passId" value="${esc(passId)}">` +
    `<button class="v-commit" type="submit">${label}</button></form>`
  return (
    `<footer class="vbar" data-live="verdict-bar" role="group" aria-label="Your verdict"><span class="vbar-t">Your verdict · phase ${esc(need.phase ?? '?')} · ${esc(countsOf(need.totals))}</span>` +
    `<div class="vbar-b">${verdict('commit', '\u2713 Commit')}${verdict('commit-continue', '\u2713 Commit &amp; Continue')}</div></footer>`
  )
}

const SINCE = (need, now) => (need.since ? `<span class="small muted">since ${esc(sinceWords(need.since, now))}</span>` : '')

/** Every open need, oldest first, each its own live section. Pure. */
/** A need's card header: its kind, what it is, and since when. Pure. */
function cardHead(n, now) {
  let kind
  let title
  if (n.kind === 'question') [kind, title] = ['Question', '']
  else if (n.kind === 'stalled') [kind, title] = ['Stopped early', n.failed ? 'It could not start' : 'Its run has phases left']
  else if (n.kind === 'review') [kind, title] = ['Review', `Phase ${n.phase ?? '?'} \u00b7 ${countsOf(n.totals)}`]
  else if (n.proof) [kind, title] = ['Proof', `Phase ${n.phase.n}`]
  else [kind, title] = [n.done ? 'Done' : 'Step', `Phase ${n.phase.n}, step ${n.step.n}`]
  const chip = n.done ? 'done' : 'needs'
  return `<div class="need-h"><span class="chip ${chip}">${esc(kind)}</span>${title ? `<span class="small">${esc(title)}</span>` : ''}${SINCE(n, now).replace('class="small muted"', 'class="small muted push"')}</div>`
}

/**
 * A run that stopped early (feat-run-stall-watchdog): why, and Resume. A
 * hosted session is resumed by its host (`_drive`, the fixed `resume` verb);
 * a CLI tab is sent `/spec-next` through its inbox, which its `agent wait`
 * wakes on. Whoever sees the page is in, so both are offered
 * (feat-hub-easy-access). The reason quotes a session's own error text, so it is escaped. Pure.
 */
function stalledNeedHtml(n, { resume = null } = {}) {
  const why = `<p class="msg-text">${esc(n.reason || 'The run stopped with phases left.')}</p>`
  if (n.resuming) return `${why}<p class="muted small">The host is resuming it once on its own. If it stops again, Resume appears here.</p>`
  if (!resume) return why
  const fields = n.source === 'tab' ? { text: '/spec-next' } : { target: resume.spec, verb: 'resume' }
  const action = n.source === 'tab' ? resume.messageAction : resume.driveAction
  if (!action) return why
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')
  return `${why}<form method="post" action="${esc(action)}" data-sending>${inputs}<button class="btn pri" type="submit">Resume</button></form>`
}

/** Every open need, oldest first, each its own card and live section. Pure. */
function needsHtml(needs, { action, diffHref, passId, now, resume = null }) {
  return needs
    .map((n) => {
      const body = n.kind === 'stalled' ? stalledNeedHtml(n, { resume }) : n.kind === 'question' ? questionNeedHtml(n, action) : n.kind === 'review' ? reviewNeedHtml(n, { diffHref }) : stepNeedHtml(n, action)
      // A question's own renderer already says what it is and when.
      const head = n.kind === 'question' ? '' : cardHead(n, now)
      return `<section class="need card stack g16${n.done ? ' folded' : ''}" data-live="need:${esc(n.id)}" data-need="${esc(n.kind)}" data-need-id="${esc(n.id)}">${head}${body}</section>`
    })
    .join('')
}

/**
 * Copy on every tier (the spec's acceptance criteria). `navigator.clipboard`
 * exists only over HTTPS or on localhost, and the hub is usually reached over
 * plain HTTP on the LAN or the tailnet, so a selection and
 * `execCommand('copy')` is the common path. A copy that fails leaves the
 * script selected and says so; it never says "Copied". The step forms post
 * through the hub, so the page works with script off; this is the only script
 * phase 1 adds.
 */
const AGENT_COPY_JS = `(function () {
  function scriptOf(b) {
    var h = b.closest('.ex-h')
    var pre = h ? h.nextElementSibling : null
    while (pre && pre.tagName !== 'PRE') pre = pre.nextElementSibling
    return pre
  }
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
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-copy]')
    if (!b) return
    var pre = scriptOf(b)
    if (!pre) return
    var text = pre.textContent
    var label = b.getAttribute('data-label') || b.textContent
    b.setAttribute('data-label', label)
    var said = function (word) { b.textContent = word; setTimeout(function () { b.textContent = label }, 2500) }
    var failed = function () { select(pre); said('Copy failed \\u2014 selected, copy it by hand') }
    var fallback = function () { if (legacy(text)) said('Copied'); else failed() }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { said('Copied') }, fallback)
    else fallback()
  })
})()`

/**
 * SENDING, AT ONCE (phase 3). A press waits on the hub and the project before
 * the page comes back, and nothing on screen said so: the reader pressed again
 * or gave up. Every form here marks its button `Sending…`, disables its
 * buttons and fades its card the moment it is sent. The page that comes back
 * says Sent, or why not. With script off the form still posts.
 */
const SENDING_JS = `(function () {
  document.addEventListener('submit', function (e) {
    var f = e.target
    if (!f || !f.hasAttribute || !f.hasAttribute('data-sending')) return
    if (f.getAttribute('data-sent')) { e.preventDefault(); return }
    f.setAttribute('data-sent', '1')
    var b = e.submitter
    if (b) b.textContent = 'Sending\\u2026'
    var card = f.closest('.need, .vbar')
    if (card) card.classList.add('sending')
    setTimeout(function () { f.querySelectorAll('button').forEach(function (x) { x.disabled = true }) }, 0)
  }, true)
})()`

// The agent panel's own pieces, on the hub's tokens: its header, a card per
// need, and the review page's verdict bar, pinned. Scoped to the panel, so
// nothing here restyles Running beside it.
const AGENT_CSS = `
.agent { max-width:none }
.agent .muted { color:var(--muted) }
.agent .small { font-size:12px;line-height:18px }
.agent .t-title { font-size:17px;line-height:24px;font-weight:600 }
.agent .t-head { font-size:14px;line-height:20px;font-weight:600 }
.agent .line { display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px }
.agent .spec-head { gap:4px }
.agent .receipt { border-style:solid }
.agent .state.fail { border-color:var(--fail-ink);color:var(--fail-ink) }
.agent .msgbox textarea { width:100%;box-sizing:border-box;font:inherit;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--ground);color:inherit }
.agent .msgs { list-style:none;margin:0;padding:0 }
.agent .msgs li { border-top:1px solid var(--line);padding-top:8px }
.agent .msg-text { margin:0;white-space:pre-wrap }
.agent .need.card { border:1px solid var(--line);border-radius:12px;padding:14px;background:var(--sunken) }
.agent .need.folded { padding:10px 14px }
.agent .need-h { display:flex;align-items:center;gap:8px;flex-wrap:wrap }
.agent .need-h .push { margin-left:auto }
.agent .sending { opacity:.55;pointer-events:none }
.agent .vbar.sending { opacity:1 }
.agent .vbar.sending .vbar-b { opacity:.55 }
.agent .thread-frame { width:100%;height:calc(100vh - 220px);min-height:420px;border:1px solid var(--line);border-radius:10px }
.agent .vbar { position:sticky;bottom:0;z-index:10;margin:8px -16px 0;padding:10px 16px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--line);background:var(--ground) }
.agent .vbar-t { display:block;font-size:13px;color:var(--muted);margin-bottom:8px }
.agent .vbar-b { display:grid;grid-template-columns:1fr 1fr;gap:8px }
.agent .vbar-b form { margin:0 }
.agent .v-commit { width:100%;min-height:48px;border-radius:10px;border:0;background:var(--accent);color:var(--on-accent);font:inherit;font-weight:600;cursor:pointer }
`

/**
 * The whole page. Pure but for the stylesheet, read once by the spec page.
 *
 *   agent      as `joinAgents` and `joinUsage` give it, or null
 *   needs      `{ ok: true, needs, unreadable }` or `{ ok: false, why }`
 *   phase      `{ n, title }` the spec is on, or null
 *   action     where this page's forms post (its own address)
 *   receipt    what the last answer sent from here became, or null
 */
/**
 * The message box and what was sent (feat-agent-inbox phase 3). Every reader
 * is in (feat-hub-easy-access), so every reader gets the box, and sees each
 * message as queued until the session takes it, then delivered. Newest first, the last ten. Pure.
 */
function messagesHtml({ agent, messages = [], action = '', sentMessage = false, now = new Date(), controls = [], controlAction = '' }) {
  if (!agent || agent.state === 'gone') return ''
  const page = require('../env/specpage.js')
  const name = agent.name || 'this agent'
  // THE SAME REPLY BOX AS THE THREAD (decision 9), in its queue mode: a
  // message for the agent's inbox, read after its current reply.
  // No action, no form: a page drawn without one only lists what was sent.
  const box = !action ? '' : page.replyBoxHtml(null, { agentName: name, replyAction: action, noChanges: true, controls, controlAction }, { queue: true, idle: true })
  const said = sentMessage ? '<p class="state receipt" role="status">Queued. It reads it after its next tool call.</p>' : ''
  const rows = messages
    .slice(-10)
    .reverse()
    .map((m) => {
      // Each message's receipt, as the thread draws one: queued, or picked up.
      const picked = m.deliveredAt && m.deliveredAt !== 'unknown' ? m.deliveredAt : null
      const r = page.receiptHtml({ state: m.deliveredAt ? 'picked-up' : 'queued', sentAt: m.at, pickedAt: picked }, name)
      return `<li class="msg you" data-message-id="${esc(m.id)}"><div class="bub"><p class="msg-text">${esc(m.text)}</p></div>${r}</li>`
    })
  const list = rows.length ? `<ul class="msgs stack g8" data-live="messages">${rows.join('')}</ul>` : '<span data-live="messages"></span>'
  return `<section class="stack g8 msgbox"><h2 class="t-head">Messages</h2>${said}${box}${list}</section>`
}

const ASSIGN_WORD = Object.freeze({ assigning: 'assigning…', 'didnt-take': "didn't take — it has not picked the spec up" })

/**
 * The agent's assignment and the way to release it (feat-hub-assign). The
 * pending state is the hub's record, said until the beat carries the spec;
 * Unassign is offered for a bound or assigned agent.
 */
function assignmentHtml(agent, { action = '', unassigned = false } = {}) {
  const p = agent && agent.assignment
  const line = p ? `<p class="muted" data-live="assignment">Assigned <span class="mono">${esc(p.spec)}</span>: ${esc(ASSIGN_WORD[p.state] || p.state)}.</p>` : ''
  const done = unassigned ? '<p class="state receipt" role="status">Unassigned. The spec is where it was.</p>' : ''
  const form = action
    ? `<form method="post" action="${esc(action)}"><button class="btn" type="submit">Unassign</button></form><p class="small muted">Releases ${esc(agent.bound || (p && p.spec) || 'its spec')} and leaves it where it is.</p>`
    : ''
  if (!line && !done && !form) return ''
  return `<section class="stack g8">${done}${line}${form}</section>`
}

/**
 * An empty board, for a panel drawn with no model (a test, a renderer that
 * read nothing): Running beside it then says it has nothing, never a guess.
 */
function bareModel(now) {
  return { ok: true, readAt: now.toISOString(), groups: { needsYou: [], running: [], inProgress: [], parked: [], done: [], backlog: [] }, projects: [], cannotTell: [], agents: [] }
}

// What Stop now does, said beside it (the canvas's Running board).
const STOP_LINE = 'Stop now halts at once and keeps everything, uncommitted changes included. Then Resume.'

/**
 * The selected agent's panel on Running (feat-hub-control-surface phase 3):
 * everything the agent page showed, in the same order and the same live
 * sections. Who it is, then one of gone, needs or its latest activity, then
 * its message box (the steer box, with Pause after this phase and Stop now in
 * it where the run offers them), then its assignment. Pure.
 */
function agentPanelHtml({ project, name, agent = null, needs = null, phase = null, specHref = null, diffHref = null, threadHref = null, action = '', receipt = null, passId = '', hubHref = './', now = new Date(), messages = [], messageAction = '', sentMessage = false, controls = [], controlAction = '', unassignAction = '', unassigned = false }) {
  const parts = []
  if (!agent) {
    parts.push(
      `<header class="spec-head stack"><p class="small muted">${esc(project)}</p><h1 class="t-title">${esc(name)}</h1></header>`,
      `<section class="stack g16" data-live="agent-body"><section class="state"><h2 class="t-head">No agent by that name</h2><p class="muted">No session called ${esc(name)} has been seen in ${esc(project)} this week. Its heartbeat may have ended, or it was never numbered.</p><p><a class="btn" href="running">Running</a></p></section></section>`,
    )
  } else {
    parts.push(headerHtml({ agent, project, phase, specHref, now }))
    const body = []
    // THE RECEIPT IS NOT LIVE, and sits outside the live body. It is said
    // once, on the page a press comes back to; the live client re-reads the
    // page as soon as it connects, and that read no longer carries it, so
    // inside the body it was swapped away before anyone could read it.
    const said = !receipt
      ? ''
      : receipt.ok
        ? `<p class="state receipt" role="status">Sent. ${esc(receipt.what)}</p>`
        : `<p class="state fail receipt" role="alert">Not sent: ${esc(receipt.why)}</p>`
    if (said) parts.push(`<div>${said}</div>`)
    if (agent.state === 'gone') {
      // A GONE AGENT NEVER READS AS CURRENT: no needs, no activity, only that
      // it is gone and how to bring the work back.
      body.push(
        `<section class="state stack g8" data-live="gone"><h2 class="t-head">This agent is gone</h2>` +
          `<p class="muted">Not seen since ${esc(sinceWords(agent.at, now))}. What it last showed is not current, so none of it is drawn here.</p>` +
          (agent.spec ? `<p class="muted">Its spec is not stuck on it. In a new session in ${esc(project)}, run:</p>${commandHtml(`/spec-resume ${agent.spec}`, 'claude')}` : '') +
          `<p class="muted">Or bring this session back:</p>${commandHtml(resumeLine(agent))}</section>`,
      )
    } else if (needs && needs.ok === false) {
      body.push(`<section class="state" data-live="needs-unknown"><h2 class="t-head">Cannot tell what it needs</h2><p class="muted">${esc(needs.why)}. This says nothing about whether it is waiting on you.</p></section>`)
    } else if (needs && needs.needs.length && threadHref) {
      // ITS SPEC'S THREAD, NOT A SECOND FORM (decision 9): what it needs is
      // answered in the spec's own thread, through the one reply box, with
      // its receipts. No Done buttons, no verdict bar here.
      const n = needs.needs.length
      body.push(`<h2 class="t-head" data-live="needs-count">${n === 1 ? 'It needs one thing from you' : `It needs ${n} things from you`}</h2>`)
      body.push(`<iframe class="thread-frame" src="${esc(threadHref)}" title="${esc(agent.spec)}, its thread" data-live="thread"></iframe>`)
    } else if (needs && needs.needs.length) {
      const n = needs.needs.length
      body.push(`<h2 class="t-head" data-live="needs-count">${n === 1 ? 'It needs one thing from you' : `It needs ${n} things from you, oldest first`}</h2>`)
      body.push(needsHtml(needs.needs, { action, diffHref, passId, now, resume: { spec: agent.spec, messageAction, driveAction: `${hubHref}_drive/${encodeURIComponent(project)}` } }))
      const review = needs.needs.find((n) => n.kind === 'review')
      if (review) body.push(verdictBarHtml(review, { action, passId }))
    } else {
      // ITS LAST STEP: the activity the agent page has always shown, the
      // last tool, its target and how long ago. The hub keeps no longer log.
      const line = activityLine(agent)
      body.push(
        `<section class="state stack g4" data-live="working"><h2 class="t-head">${agent.state === 'working' ? 'Working' : 'Nothing waiting on you'}</h2>` +
          (line ? `<p class="small muted">Its last step</p><p class="mono small" data-live="activity">${esc(line)}</p>` : `<p class="muted">${agent.state === 'working' ? 'No activity reported yet.' : 'It is at rest, waiting at its prompt.'}</p>`) +
          '</section>',
      )
    }
    if (needs && needs.ok && needs.unreadable && needs.unreadable.length) {
      body.push(`<p class="state fail">Cannot tell: the ${esc(needs.unreadable.join(', '))} could not be read, so what they hold is not shown.</p>`)
    }
    // LIVE (phase 2): the live client re-reads this page on every event and
    // swaps each \`data-live\` section that changed. The body is one section,
    // so a switch between working, needs and gone arrives whole; while a box
    // in it is being typed in, it is left alone and a new need is added
    // before the anchor instead (\`data-live-merge\`), never over the typing.
    parts.push(`<section class="stack g16" data-live="agent-body" data-live-merge="data-need-id">${body.join('')}<span data-live-anchor></span></section>`)
    // OUTSIDE the live body, so a swap never takes a half-typed message with it.
    const msgs = messagesHtml({ agent, messages, action: messageAction, sentMessage, now, controls, controlAction })
    if (msgs) parts.push(msgs)
    if (controls.some((c) => c.value === 'stop')) parts.push(`<p class="cap mu">${esc(STOP_LINE)}</p>`)
    const assigned = assignmentHtml(agent, { action: unassignAction, unassigned })
    if (assigned) parts.push(assigned)
  }
  parts.push('<p class="cap mu">There is no delete, reset or cancel here.</p>')
  return `<aside class="pane rail agent stack g16" aria-label="Selected agent" data-agent="${esc(`${project}/${name}`)}"><p class="sm13"><a class="back" href="running">\u2190 Running</a></p>${parts.join('\n')}</aside>`
}

/**
 * The agent's page: Running with that agent selected (feat-hub-control-
 * surface phase 3). The agent page's own layout is retired; its panel is
 * drawn beside Running's tables, in the hub's frame, from `model` when the
 * renderer passes one.
 */
function renderAgentPage(opts) {
  const { project, name, model = null, now = new Date(), cssHref = './_hub.css', jsHref = './_hub.js' } = opts
  const panel = agentPanelHtml(opts)
  const { renderHubPage } = require('./page.js')
  return renderHubPage(model || bareModel(now), { view: 'running', agentPanel: { html: panel, key: `${project}/${name}` }, extraCss: AGENT_CSS, extraJs: [AGENT_COPY_JS, SENDING_JS], cssHref, jsHref, now })
}

// ── sending an answer (decision 2) ─────────────────────────────────────────

/** The step fields a form may carry, beside a message's `blank:<Name>`s. */
const STEP_FIELDS = new Set(['phase', 'step', 'script', 'kind', 'reason', 'text'])

/**
 * A form posted from the agent page, as the request the project's own route
 * takes: `{ path, body }`, or `{ error }`. Pure.
 *
 *   question  → `<spec>/answer`, `{ answers: [...] }` (its form names fields
 *               `option.<id>` and `text.<id>`, as the Questions tab's do)
 *   step      → `<spec>/step`, the fields as sent
 *   review    → `<spec>`, a pass with the verdict and no comments
 */
function requestFor(spec, form) {
  const need = form.get('need')
  if (need === 'question') {
    const { answersFromForm } = require('../env/serve.js')
    const parsed = answersFromForm(form)
    const answers = parsed.answers || (parsed.id ? [{ id: parsed.id, option: parsed.option || null, text: parsed.text || null }] : [])
    if (!answers.length) return { error: 'choose an option or type an answer, then send' }
    return { path: [spec, 'answer'], body: { answers } }
  }
  if (need === 'step') {
    const body = {}
    for (const [k, v] of form) if (k !== 'need' && (STEP_FIELDS.has(k) || k.startsWith('blank:')) && !Object.hasOwn(body, k)) body[k] = v
    return { path: [spec, 'step'], body }
  }
  if (need === 'review') {
    const verdict = form.get('verdict')
    if (verdict !== 'commit' && verdict !== 'commit-continue') return { error: 'a verdict here is Commit or Commit & Continue; open the diff for anything else' }
    const phase = /^\d{1,3}$/.test(String(form.get('phase') || '')) ? Number(form.get('phase')) : null
    const passId = /^[\w-]{1,64}$/.test(String(form.get('passId') || '')) ? form.get('passId') : null
    return {
      path: [spec],
      body: { version: 1, spec, verdict, accepted: [], unaccepted: [], comments: [], ...(phase !== null ? { phase } : {}), ...(passId ? { passId } : {}) },
    }
  }
  return { error: 'that form names no need' }
}

/** What a sent answer said, in a line. Pure. */
function whatSent(form) {
  const need = form.get('need')
  if (need === 'review') return form.get('verdict') === 'commit-continue' ? 'Commit & Continue is on its way to the agent.' : 'Commit is on its way to the agent.'
  if (need === 'question') return 'Your answer is with the agent.'
  const kind = form.get('kind')
  if (kind === 'done') return 'The step is marked done.'
  if (kind === 'problem') return 'The agent will look at what went wrong first.'
  return 'The result is with the agent.'
}

/**
 * The sender: posts the request to the project's review server through the
 * forwarder and reads what came back. `{ ok: true }`, or `{ ok: false, why }`
 * in the project's own words, or with "cannot tell" where nothing came back.
 */
function createNeedSender({ repoOf, serverFor, forward }) {
  return async ({ project, spec, form }) => {
    const req = requestFor(spec, form)
    if (req.error) return { ok: false, why: req.error }
    const repo = await repoOf(project)
    if (!repo || !serverFor(repo)) return { ok: false, why: `${project}'s review server is not running, so nothing was sent — run skitterspec spec-env review serve --host 0.0.0.0 there` }
    const out = await forward({ project, path: req.path, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(req.body), prefix: '/', cssHref: '' })
    const said = (Buffer.isBuffer(out.body) ? out.body.toString('utf8') : String(out.body || '')).trim()
    if (out.status === 200) {
      try {
        const got = JSON.parse(said)
        if (got && Array.isArray(got.refused) && got.refused.length) return { ok: false, why: got.refused.join('; ') }
        if (got && typeof got.refused === 'string') return { ok: false, why: got.refused }
      } catch {
        return { ok: false, why: `${project}'s review server answered in a shape the hub does not know, so it cannot tell whether it was taken` }
      }
      return { ok: true, what: whatSent(form) }
    }
    if (out.status === 502 && /^text\/html/i.test(out.type || '')) return { ok: false, why: `${project}'s review server could not be reached, so the hub cannot tell whether it was taken` }
    return { ok: false, why: said || `${project}'s review server answered ${out.status}` }
  }
}

// ── reading the needs ──────────────────────────────────────────────────────

/**
 * A spec's needs, from the project's host when one runs (it answers from the
 * same engine), else from the engine run in the project. `{ ok, needs,
 * unreadable }` or `{ ok: false, why }`; never throws.
 */
function createNeedsReader({ exec, hosts = () => require('./events.js').listHosts(), get = hostGet }) {
  const path = require('node:path')
  return async ({ repo, spec }) => {
    let host = null
    try {
      host = hosts().find((h) => h.project && path.resolve(h.project) === path.resolve(repo)) || null
    } catch {
      host = null
    }
    if (host) {
      const got = await get(host, `/needs?spec=${encodeURIComponent(spec)}`).catch(() => null)
      if (got && Array.isArray(got.needs)) return { ok: true, needs: got.needs, unreadable: got.unreadable || [], phase: got.phase || null }
    }
    const r = await exec(['spec-env', 'needs', spec, '--json'], { cwd: repo, timeoutMs: 15_000 })
    if (r && r.ok && r.data && Array.isArray(r.data.needs)) return { ok: true, needs: r.data.needs, unreadable: r.data.unreadable || [], phase: r.data.phase || null }
    return { ok: false, why: (r && r.reason) || `the needs of ${spec} could not be read` }
  }
}

/** The phase the header names: what the needs read said, else none. Pure. */
function phaseOf(row, needs) {
  if (needs && needs.ok && needs.phase && Number.isInteger(needs.phase.n)) return needs.phase
  const step = needs && needs.ok ? needs.needs.find((n) => n.kind === 'step') : null
  return step && step.phase ? { n: step.phase.n, title: step.phase.title || null } : null
}

/** A JSON GET to a host's control server. */
function hostGet(host, url, { timeoutMs = 10_000 } = {}) {
  const http = require('node:http')
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: host.port, path: url, headers: { 'x-skitterspec-host': host.control, accept: 'application/json' } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`host answered ${res.statusCode}`))
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch (e) {
          reject(e)
        }
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('no answer')))
    req.on('error', reject)
  })
}

module.exports = {
  messagesHtml,
  AGENT_COPY_JS,
  agentHref,
  projectOfAgent,
  findAgent,
  activityLine,
  headerHtml,
  stepNeedHtml,
  needsHtml,
  verdictBarHtml,
  SENDING_JS,
  renderAgentPage,
  agentPanelHtml,
  STOP_LINE,
  requestFor,
  createNeedSender,
  createNeedsReader,
  stalledNeedHtml,
  phaseOf,
  hostGet,
}
