'use strict'

/**
 * System (feat-hub-control-surface phase 7), drawn to the canvas's System
 * board (`design/System.dc.html`): can you trust what the other screens say?
 * The strip's long form, in four cards.
 *
 * - SELF-TEST: the last result, when, on which version; on a failure what it
 *   waited for and the `skitterspec canary status` line for the transcript.
 *   "Run the self-test again" is a button only where this hub runs the
 *   canary on a schedule (`hub.canary.every`, so it has a runner to start);
 *   anywhere else it is the command to copy.
 * - PLAN LIMITS: both windows with their resets. A window nobody can read is
 *   a dashed, empty bar and "cannot tell · last read", never 0%.
 * - LIVE FEED: each project's last read and its runner (up, not started,
 *   cannot tell), and the restart command.
 * - MACHINES AND ACCESS: this machine, the others the agents name or the
 *   relay holds, with when each was last seen and what is queued for it;
 *   who may open the hub (this machine, the tailnet, a LAN password) and
 *   whether the relay is on. The relay pairing link and the phone's QR code.
 *
 * A SOURCE THE PAGE WAS NOT JOINED TO IS NOT DRAWN. Where the model has no
 * such key at all (the relay has no self-test, limits or access of its own),
 * the card is left out; a key that is there and empty says cannot tell.
 *
 * NOT DRAWN, because nothing in the model proves them (decision 1): the
 * canvas's forecast of how long the 5-hour window lasts, the "most likely"
 * cause of a failed self-test, and the phone-notification history.
 *
 * PURE: a model in, HTML out, every value escaped. The one form posts to
 * `_canary`, and works with scripts off.
 */

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const page = () => require('../page.js')
const frame = () => require('./frame.js')
const states = () => require('./states.js')
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

const chip = (text, cls = '') => `<span class="chip${cls ? ` ${cls}` : ''}">${esc(text)}</span>`

/** `24h`, `90m`, `2d`. Pure. */
function everyWords(ms) {
  if (!ms) return ''
  if (ms % 86_400_000 === 0) return `${ms / 86_400_000}d`
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`
  return `${Math.round(ms / 60_000)}m`
}

/* ------------------------------------------------------------ self-test */

/**
 * The canary's steps, as far as the failed run got: each before the one it
 * waited for passed, that one failed, the rest were not reached. Only for a
 * plain run whose failure names a step; a drill's failure is its own.
 */
function stepsHtml(c) {
  const { STEPS } = require('../../canary.js')
  const want = c.failure && c.failure.expected
  const at = STEPS.findIndex((s) => s.id === want)
  if (c.ok || c.drill || at < 0) return ''
  const lines = STEPS.map((s, i) => (i < at ? `✓ ${s.id}` : i === at ? `✖ ${s.id}${c.failure.why ? `\n    ${c.failure.why}` : ''}` : `– ${s.id}   (not reached)`))
  return `<pre class="code" data-canary-steps>${esc(lines.join('\n'))}</pre>`
}

function selfTestHtml(model, { now }) {
  const c = model.canary
  const sys = model.system || {}
  const F = frame()
  const when = c && c.at ? F.whenWords(c.at, now) : ''
  const head = !c ? chip('not run', 'unk') : c.ok ? chip(`passed${when ? ` ${when}` : ''}`, 'done') : chip(`failed${when ? ` ${when}` : ''}`, 'wait')
  let body
  if (!c) body = '<p class="sm">No self-test has run on this machine, so nothing says whether an agent can start, work and commit here.</p>'
  else if (c.ok) {
    const stub = c.stub ? ' It ran with a stand-in claude, so it proves the plumbing, not a real session.' : ''
    body = `<p class="sm">The self-test starts an agent, has it build a small spec and waits for it to finish. It got all the way through.${esc(stub)}</p>${page().canaryHtml(c)}`
  } else {
    const waited = c.failure ? `It waited for “${c.failure.expected}”${c.failure.why ? `: ${c.failure.why}` : ''}.` : 'It names no step it waited for.'
    body =
      `<p class="step">The last self-test failed${c.version ? ` on ${esc(c.version)}` : ''}.</p>` +
      `<p class="sm">${esc(waited)}</p>${stepsHtml(c)}${page().canaryHtml(c)}` +
      `<p class="sm mu">For the transcript, on this machine:</p>${page().commandHtml('skitterspec canary status')}`
  }
  // Again: a button where this hub has a runner to start (it runs the canary
  // on a schedule); the command anywhere else.
  const again = sys.canaryRunning
    ? '<p class="sm" data-canary="running">A self-test is running now. Its result shows here when it ends.</p>'
    : sys.canRun
      ? `<form method="post" action="_canary" class="f fw"><button class="btn pri" type="submit">Run the self-test again</button><span class="cap mu">It takes a few minutes and spends a real session.</span></form>`
      : `<div class="stack g4"><p class="sm mu">To run it${c ? ' again' : ''}, on this machine:</p>${page().commandHtml('skitterspec canary run')}</div>`
  const kv = []
  const hist = Array.isArray(sys.history) ? sys.history : null
  const lastPass = hist ? hist.find((h) => h.ok) : null
  if (hist) kv.push(['Last passed', lastPass && lastPass.at ? F.whenWords(lastPass.at, now) : 'not in the kept results'])
  if (sys.schedule) kv.push(['Runs', sys.schedule.everyMs ? `Every ${everyWords(sys.schedule.everyMs)}, as hub.canary.every asks` : 'Only when asked: no project sets hub.canary.every'])
  if (hist && hist.length) kv.push(['History', hist.map((h) => `${h.at ? F.whenWords(h.at, now) : 'unknown time'} ${h.ok ? 'passed' : 'failed'}`).join(' · ')])
  const facts = kv.length ? `<hr class="sep"><dl class="kv">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''
  return (
    `<section class="card" style="gap:12px${c && !c.ok ? ';border-color:var(--wait)' : ''}" aria-label="Self-test" data-sys="test">` +
    `<div class="f"><h2 class="grow">Self-test</h2>${head}</div>${body}${again}${facts}</section>`
  )
}

/* ---------------------------------------------------------- plan limits */

function limitsHtml(model, { now }) {
  const S = states()
  const l = model.limits
  const bars = S.usageBarHtml('5h', l, l && l.fiveHour, { now }) + S.usageBarHtml('7d', l, l && l.sevenDay, { now })
  return `<section class="card" style="gap:12px" aria-label="Plan limits" data-sys="limits"><h2>Plan limits</h2>${bars}</section>`
}

/* ------------------------------------------------------------ live feed */

function feedHtml(model, { now, refreshing }) {
  const F = frame()
  const S = states()
  const P = page()
  const hosts = model.hosts
  const ago = model.ok ? F.agoWords(model.readAt, now) : ''
  const old = model.ok && ago && now.getTime() - Date.parse(model.readAt) > F.DATA_STALE_MS
  const status = !model.ok ? (model.pending ? chip('reading', 'unk') : chip('not read', 'wait')) : !ago ? chip('cannot tell', 'unk') : old ? chip('old', 'wait') : chip('live', 'done')
  const read = !model.ok ? null : ago ? `${ago} ago${refreshing ? ' · reading again' : ''}` : 'cannot tell'
  const runner = (name) => {
    if (hosts === undefined) return null
    const h = hosts[name]
    if (!h) return '<span class="mu">Cannot tell</span>'
    return h.running ? 'Up' : '<span class="mu">Not started · normal</span>'
  }
  const cols = hosts === undefined ? 2 : 3
  const rows = (model.projects || []).map(
    (p) => `<tr data-feed-project="${esc(p.name)}"><th scope="row">${esc(p.name)}</th><td${old ? ' class="t-wait"' : ''}>${esc(read)}</td>${cols === 3 ? `<td>${runner(p.name)}</td>` : ''}</tr>`,
  )
  for (const c of model.cannotTell || []) {
    rows.push(`<tr data-feed-project="${esc(c.project)}" data-cannot-tell><th scope="row">${esc(c.project)}</th><td class="mu">Cannot tell · ${esc(c.reason || 'it did not answer')}</td>${cols === 3 ? '<td class="mu">Cannot tell</td>' : ''}</tr>`)
  }
  const head = `<thead><tr><th scope="col">Project</th><th scope="col">Last read</th>${cols === 3 ? '<th scope="col">Runner</th>' : ''}</tr></thead>`
  let table
  if (!model.ok) table = S.boardUnreadHtml(model, { href: 'system' })
  else if (!rows.length) table = '<p class="sm mu">No project has been seen on this machine yet.</p>'
  else table = `<div class="scroll"><table class="t">${head}<tbody>${rows.join('')}</tbody></table></div>`
  const beats = model.agentsUnreadable ? `<p class="sm mu">The agents' heartbeats could not be read (${esc(model.agentsUnreadable)}), so no agent can be told working or gone.</p>` : ''
  const checks = model.checksUnreadable ? `<p class="sm mu">Your Check answers cannot be read (${esc(model.checksUnreadable)}), so none is applied.</p>` : ''
  // The relay has no services of its own to restart.
  const restart = model.relayMachines ? '' : `<p class="sm mu">Wait a few seconds: a runner that says something changed has the board read again. If a project stays old, restart the services:</p>${P.commandHtml(S.RESTART)}`
  return (
    `<section class="card" style="gap:12px" aria-label="Live feed" data-sys="feed"><div class="f"><h2 class="grow">Live feed</h2>${status}</div>` +
    `${table}${beats}${checks}${model.ok ? restart : ''}</section>`
  )
}

/* ------------------------------------------------------------- machines */

function machinesHtml(model, { now }) {
  const F = frame()
  const working = (model.agents || []).filter((a) => a && a.state === 'working').length
  const cards = []
  if (model.relayMachines) {
    const rows = Object.values(model.groups || {}).flat()
    for (const m of model.relayMachines) {
      const seen = m.seenAt ? F.whenWords(m.seenAt, now) : ''
      const queued = rows.filter((r) => r && r.machineId === m.id && r.sent && r.sent.queued).length
      const q = queued ? `<span class="sm" data-queued="${queued}">${queued === 1 ? '1 answer is' : `${queued} answers are`} queued for it and deliver when it is back.</span>` : ''
      if (!m.stale) cards.push(`<div class="card" data-machine="${esc(m.id)}"><div class="f"><span class="dot ok"></span><span class="kh grow">${esc(m.label)}</span><span class="sm">heard from ${esc(seen || 'just now')}</span></div>${q}</div>`)
      else {
        cards.push(
          `<div class="card unk" data-machine="${esc(m.id)}"><div class="f"><span class="dot unk"></span><span class="kh grow">${esc(m.label)}</span><span class="sm">Not seen${seen ? ` since ${esc(seen)}` : ''}</span></div>` +
            `<span class="sm mu">Its items stay on every screen, greyed, as last read.</span>${q}<span class="cap mu">Off, asleep or unreachable: the relay cannot tell which. Look, do not act.</span></div>`,
        )
      }
    }
    if (!cards.length) cards.push('<p class="sm mu">No machine has connected to this relay.</p>')
  } else {
    for (const m of F.machinesOf(model)) {
      if (m.here) {
        const n = (model.projects || []).length
        const facts = [`${n} project${n === 1 ? '' : 's'}`, model.agentsUnreadable ? 'agents cannot be told' : `${working} agent${working === 1 ? '' : 's'} working`]
        cards.push(`<div class="card" data-machine="here"><div class="f"><span class="dot ok"></span><span class="kh grow">${esc(m.label)}</span><span class="sm">This machine · drawing this page</span></div><span class="sm mu">${esc(facts.join(' · '))}</span></div>`)
      } else if (m.seen) cards.push(`<div class="card" data-machine="${esc(m.id)}"><div class="f"><span class="dot ok"></span><span class="kh grow">${esc(m.label)}</span><span class="sm">An agent there is beating</span></div></div>`)
      else {
        cards.push(
          `<div class="card unk" data-machine="${esc(m.id)}"><div class="f"><span class="dot unk"></span><span class="kh grow">${esc(m.label)}</span><span class="sm">Not seen${m.at ? ` since ${esc(F.whenWords(m.at, now))}` : ''}</span></div>` +
            `<span class="sm mu">No agent there has beaten lately. Shown as last read, not as empty.</span><span class="cap mu">Off, asleep or unreachable: the hub cannot tell which. Look, do not act.</span></div>`,
        )
      }
    }
  }
  return `<section class="card" style="gap:12px" aria-label="Machines" data-sys="machines"><h2>Machines</h2>${cards.join('')}</section>`
}

/* --------------------------------------------------------------- access */

/** The relay, in a few words, from its config and the status the daemon wrote. Pure. */
function relayWords(r, { now }) {
  if (!r) return null
  if (r.corrupt) return `Cannot tell: ${r.why}`
  if (!r.url) return 'Off: no relay is set (relay.url)'
  const s = r.status
  if (!s) return 'Set, and nothing has been sent yet'
  if (s.state === 'ok') return `On · reads state and queues answers${s.lastPushAt ? ` · last sent ${frame().whenWords(s.lastPushAt, now)}` : ''}`
  if (s.state === 'starting') return 'Set, and starting'
  return `Set, not sending: ${s.lastError || s.state}`
}

function accessHtml(model, { now, phone }) {
  const sys = model.system || {}
  const rows = [
    ['This machine', 'No login'],
    ['Your private network', 'No login, over the tailnet'],
  ]
  if (sys.access && typeof sys.access.password === 'boolean') {
    rows.push(['Local network', sys.access.password ? 'Password, once per device' : 'No password set, so no other device on it can log in (skitterspec hub password sets one)'])
  }
  const relay = relayWords(sys.relay, { now })
  if (relay) rows.push(['Relay for your phone', relay])
  return (
    `<section class="card" style="gap:12px" aria-label="Access" data-sys="access"><h2>Access</h2>` +
    `<dl class="kv wide">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` +
    `<p class="cap mu">A device that is not logged in sees a login field and nothing about projects, specs or agents.</p>` +
    `<p class="sm"><a href="_relay-pair">Pair a device with the relay</a></p>${page().phoneHtml(phone)}</section>`
  )
}

/* ---------------------------------------------------------------- place */

/**
 * System, as the page's main: `{ cls, cols, body }`, the shape every view
 * hands `renderHubPage`. Drawn whether or not the board was read: it is
 * where an unreadable board is looked into.
 */
function systemPlace(model, { readLine = '', now = new Date(), phone = null, refreshing = false } = {}) {
  const has = (k) => model[k] !== undefined
  const relay = Boolean(model.relayMachines)
  const left = has('canary') ? selfTestHtml(model, { now }) : ''
  const mid = (has('limits') ? limitsHtml(model, { now }) : '') + feedHtml(model, { now, refreshing })
  const right = machinesHtml(model, { now }) + (relay ? '' : accessHtml(model, { now, phone }))
  const col = (html) => (html ? `<div class="stack g16">${html}</div>` : '')
  const body =
    `<section class="pane stack" style="gap:16px" aria-label="System"><div class="f fw"><h1 class="vt">System</h1><span class="sm13 mu">Can you trust what the other screens say?</span></div>` +
    `<div class="sgrid">${col(left)}${col(mid)}${col(right)}</div>` +
    `<p class="mu sm13 rl">${esc(cap(readLine))}</p></section>`
  return { cls: 'app sys', cols: 'minmax(0,1fr)', body }
}

module.exports = { systemPlace, relayWords, everyWords, stepsHtml }
