'use strict'

/**
 * The agent page (feat-agent-feed phase 1): one page per agent, at
 * `/<hub token>/agent/<project>/<name>`, answering "what is this agent doing,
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
const { liveScript } = require('../live.js')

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
  const label = need.proof ? `Phase ${p.n}, proof` : `Phase ${p.n}, step ${need.step.n}`
  if (need.done) {
    const title = need.proof ? need.proof.hypothesis || 'Proof' : need.step.text
    return `<p class="line"><span class="chip done">Done</span><span>${esc(title)}</span><span class="small muted">the agent ticks it on its next run</span></p>`
  }
  let screen = need.proof ? page.proofScreen(p, need.proof, need.entries, action) : page.stepScreen(p, need.step, need.entries, action)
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
  screen = screen.replace(/(<form\b[^>]*>)/g, '$1<input type="hidden" name="need" value="step">')
  return `<div class="line"><span class="t-label">${esc(label)}</span></div>${screen}`
}

/** A question, answered on its own form so answering it leaves the rest. Pure. */
function questionNeedHtml(need, action) {
  const page = require('../env/specpage.js')
  return `<form class="qs stack g16" method="post" action="${esc(action)}"><input type="hidden" name="need" value="question">${page.openQuestionHtml(need.question)}<button class="btn pri full" type="submit">Send</button></form>`
}

/** A review waiting on a verdict: its counts, the verdicts, and the diff. Pure. */
function reviewNeedHtml(need, { action, diffHref, passId }) {
  const t = need.totals
  const counts = t ? `${t.files} ${t.files === 1 ? 'file' : 'files'}, +${t.additions} −${t.deletions}` : 'counts not recorded'
  const verdict = (value, label, cls) =>
    `<form method="post" action="${esc(action)}"><input type="hidden" name="need" value="review"><input type="hidden" name="verdict" value="${value}">` +
    `<input type="hidden" name="phase" value="${esc(need.phase ?? '')}"><input type="hidden" name="passId" value="${esc(passId)}">` +
    `<button class="btn ${cls} full" type="submit">${label}</button></form>`
  return [
    `<div class="line"><span class="chip needs">Review</span><span class="small muted">phase ${esc(need.phase ?? '?')} · ${esc(counts)}</span></div>`,
    '<h2 class="t-head">The phase is built and waits on your verdict</h2>',
    `<div class="stack g8">${verdict('commit', 'Commit', 'pri')}${verdict('commit-continue', 'Commit &amp; Continue', '')}</div>`,
    diffHref ? `<p><a class="btn quiet" href="${esc(diffHref)}">Open the diff</a> <span class="small muted">to read it, comment, or ask for changes</span></p>` : '',
  ].join('')
}

const SINCE = (need, now) => (need.since ? `<span class="small muted">since ${esc(sinceWords(need.since, now))}</span>` : '')

/** Every open need, oldest first, each its own live section. Pure. */
function needsHtml(needs, { action, diffHref, passId, now }) {
  return needs
    .map((n) => {
      const body =
        n.kind === 'question' ? questionNeedHtml(n, action) : n.kind === 'review' ? reviewNeedHtml(n, { action, diffHref, passId }) : stepNeedHtml(n, action)
      const head = n.kind === 'question' ? '' : `<div class="line">${SINCE(n, now)}</div>`
      return `<section class="need stack g16" data-live="need:${esc(n.id)}" data-need="${esc(n.kind)}" data-need-id="${esc(n.id)}">${head}${body}</section>`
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
 * The whole page. Pure but for the stylesheet, read once by the spec page.
 *
 *   agent      as `joinAgents` and `joinUsage` give it, or null
 *   needs      `{ ok: true, needs, unreadable }` or `{ ok: false, why }`
 *   phase      `{ n, title }` the spec is on, or null
 *   action     where this page's forms post (its own address)
 *   receipt    what the last answer sent from here became, or null
 */
function renderAgentPage({ project, name, agent = null, needs = null, phase = null, specHref = null, diffHref = null, action = '', receipt = null, passId = '', hubHref = '../../', now = new Date() }) {
  const { specCss } = require('../env/specpage.js')
  const parts = []
  if (!agent) {
    parts.push(
      `<header class="spec-head stack"><p class="small muted">${esc(project)}</p><h1 class="t-title">${esc(name)}</h1></header>`,
      `<main class="stack g16 pad" data-live="agent-body"><section class="state"><h2 class="t-head">No agent by that name</h2><p class="muted">No session called ${esc(name)} has been seen in ${esc(project)} this week. Its heartbeat may have ended, or it was never numbered.</p><p><a class="btn" href="${esc(hubHref)}?view=agents">All agents</a></p></section></main>`,
    )
  } else {
    parts.push(headerHtml({ agent, project, phase, specHref, now }))
    const body = []
    if (receipt) {
      body.push(
        receipt.ok
          ? `<p class="state" role="status" data-live="receipt">Sent. ${esc(receipt.what)}</p>`
          : `<p class="state fail" role="alert" data-live="receipt">Not sent: ${esc(receipt.why)}</p>`,
      )
    }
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
    } else if (needs && needs.needs.length) {
      const n = needs.needs.length
      body.push(`<h2 class="t-head" data-live="needs-count">${n === 1 ? 'It needs one thing from you' : `It needs ${n} things from you, oldest first`}</h2>`)
      body.push(needsHtml(needs.needs, { action, diffHref, passId, now }))
    } else {
      const line = activityLine(agent)
      body.push(
        `<section class="state stack g4" data-live="working"><h2 class="t-head">${agent.state === 'working' ? 'Working' : 'Nothing waiting on you'}</h2>` +
          (line ? `<p class="mono small" data-live="activity">${esc(line)}</p>` : `<p class="muted">${agent.state === 'working' ? 'No activity reported yet.' : 'It is at rest, waiting at its prompt.'}</p>`) +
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
    parts.push(`<main class="stack g16 pad" data-live="agent-body" data-live-merge="data-need-id">${body.join('')}<span data-live-anchor></span></main>`)
  }
  const title = agent ? `${agent.name}${agent.spec ? ` · ${agent.spec}` : ''}` : name
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${specCss()}</style>
</head>
<body class="hub spec agent">
<p class="small pad"><a href="${esc(hubHref)}?view=agents">← Agents</a></p>
${parts.join('\n')}
<script>${AGENT_COPY_JS}</script>
${liveScript({ events: `${hubHref}_events` })}
</body>
</html>
`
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
  AGENT_COPY_JS,
  agentHref,
  projectOfAgent,
  findAgent,
  activityLine,
  headerHtml,
  stepNeedHtml,
  needsHtml,
  renderAgentPage,
  requestFor,
  createNeedSender,
  createNeedsReader,
  phaseOf,
  hostGet,
}
