'use strict'

/**
 * The views (feat-hub-control-surface), each drawn from a fixture model.
 * Phase 3: Running's three groups (working, worth a look, nobody on it), each
 * row's existing control, the agent page drawn as Running with that agent
 * selected, a gone tab, a held spec and cannot tell. Later phases add their
 * own views here.
 */

const { test } = require('node:test')
const assert = require('node:assert')

const { renderHubPage } = require('../src/hub/page.js')
const { groupsOf, QUIET_MS, CONTEXT_LOOK_PCT } = require('../src/hub/views/running.js')
const ap = require('../src/hub/agentpage.js')
const { createHubServer, startHubServer, joinRunState } = require('../src/hub/server.js')

const NOW = new Date(2026, 11, 21, 11, 0)
const MIN = 60_000
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString()

const row = (project, spec, group, extra = {}) => ({ project, repo: `/${project}`, spec, group, verb: null, type: null, text: 'phase 2 of 4 · building', sentence: '', worktree: `/wt/${spec}`, served: true, drive: { action: `/_drive/${project}` }, ...extra })
const agent = (session, name, state, r, extra = {}) => ({ session, name, state, at: ago(extra.ageMs ?? 40_000), ageMs: 40_000, asOf: NOW.toISOString(), project: r ? r.project : 'alpha', row: r, spec: r ? r.spec : null, cwd: '/wt/x', context: { pct: 41, size: 1_000_000 }, tool: { name: 'Bash', target: 'pnpm test' }, remote: false, machine: null, ...extra })
const RUN_AUTO = { held: false, auto: true, paused: false, working: true, controls: [{ value: 'pause', label: 'Pause after this phase' }, { value: 'stop', label: 'Stop now' }], compactions: 0 }

/** One of each thing Running sorts. */
function model() {
  const wish = row('alpha', 'feat-wishlist', 'running', { run: RUN_AUTO })
  const quiet = row('alpha', 'feat-catalog-sync', 'running', { run: RUN_AUTO })
  const full = row('beta', 'feat-report-builder', 'running', { run: { ...RUN_AUTO, compactions: 3 } })
  const queued = row('alpha', 'bug-price-flash', 'running', { hosted: { target: 'bug-price-flash', state: 'queued' } })
  const tax = row('beta', 'feat-tax-rules', 'inProgress', { agent: null, hosted: { target: 'feat-tax-rules', state: 'stalled', cause: { kind: 'usage-limit', text: 'usage limit reached' }, stall: { reason: 'x', resumed: true }, endedAt: ago(2 * 60 * MIN) } })
  const deps = row('alpha', 'chore-deps', 'inProgress', { agent: null, hosted: { target: 'chore-deps', state: 'interrupted' } })
  const audit = row('beta', 'feat-audit-log', 'inProgress', { noAgent: true })
  const held = row('alpha', 'feat-loyalty', 'inProgress', { agent: null, run: { held: true, auto: false, paused: false, working: false, controls: [{ value: 'resume', label: 'Resume' }, { value: 'resume-auto', label: 'Resume on auto' }], compactions: null } })
  const idle = row('beta', 'feat-idle', 'inProgress', { agent: null, sentence: 'Phase 3 of 5 is next.' })
  const blind = row('beta', 'feat-blind', 'inProgress')
  const a1 = agent('s1', 'SKS 1', 'working', wish, { context: { pct: 41 }, tool: { name: 'Edit', target: '/wt/feat-wishlist/src/cart.ts' } })
  const a2 = agent('s2', 'SKS 2', 'working', quiet, { ageMs: 47 * MIN, tool: { name: 'Bash', target: 'pnpm db:migrate' } })
  const a3 = agent('s3', 'SKS 3', 'working', full, { context: { pct: 92 } })
  const gone = agent('s4', 'SKS 4', 'gone', audit, { cwd: '/wt/feat-audit-log', session: 'sess-gone-1', ageMs: 3 * 60 * MIN })
  wish.agent = a1
  quiet.agent = a2
  full.agent = a3
  audit.agent = gone
  // `blind` has no `agent` key at all: its project's sessions never beat.
  const rows = [wish, quiet, full, queued, tax, deps, audit, held, idle, blind]
  return {
    ok: true,
    readAt: NOW.toISOString(),
    groups: { needsYou: [], running: [wish, quiet, full, queued], inProgress: [tax, deps, audit, held, idle, blind], parked: [], done: [], backlog: [] },
    projects: [
      { name: 'alpha', repo: '/alpha', rows: rows.filter((r) => r.project === 'alpha') },
      { name: 'beta', repo: '/beta', rows: rows.filter((r) => r.project === 'beta') },
      { name: 'docs', repo: '/docs', rows: [] },
    ],
    cannotTell: [{ project: 'mobile', reason: 'the VM is off or unreachable' }],
    agents: [a1, a2, a3, gone],
    hosts: {
      alpha: { running: true, maxSessions: 3, sessions: { 'bug-price-flash': { target: 'bug-price-flash', state: 'queued' } } },
      beta: { running: true, maxSessions: 3, sessions: {} },
      docs: { running: false, maxSessions: null, sessions: {} },
    },
    limits: { state: 'ok', at: NOW.toISOString(), fiveHour: { state: 'ok', pct: 100, resetsAt: new Date(2026, 11, 21, 13, 40).toISOString() }, sevenDay: { state: 'ok', pct: 61, resetsAt: null } },
  }
}

const running = (m = model(), opts = {}) => renderHubPage(m, { view: 'running', now: NOW, ...opts })
/** The `<tr>` of a spec, or of an agent. */
const rowOf = (html, needle) => {
  const at = html.indexOf(needle)
  assert.ok(at > 0, `${needle} is drawn`)
  return html.slice(html.lastIndexOf('<tr', at), html.indexOf('</tr>', at))
}
/** Which group a spec is drawn in. */
const groupOf = (html, needle) => {
  const at = html.indexOf(needle)
  const w = html.indexOf('Working. Nothing to do.')
  const l = html.indexOf('Worth a look. Read first, then decide.')
  const n = html.indexOf('In progress with nobody on it.')
  return at > n ? 'nobody' : at > l ? 'look' : at > w ? 'working' : null
}

// ---- the groups ------------------------------------------------------------

test('running: three groups, in the canvas\'s order, with their counts', () => {
  const html = running()
  assert.match(html, /<h1 class="vt">Running<\/h1><span class="sm13 mu">1 working · 1 queued · 2 worth a look · 7 with nobody on them<\/span>/)
  const w = html.indexOf('Working. Nothing to do.')
  assert.ok(w > 0 && w < html.indexOf('Worth a look.') && html.indexOf('Worth a look.') < html.indexOf('In progress with nobody on it.'))
  for (const h of ['Spec', 'Agent', 'Phase', 'Doing now', 'Context', 'What to do']) assert.match(html, new RegExp(`<th scope="col">${h}</th>`))
})

test('working: its last tool and age, its context, and nothing to do', () => {
  const html = running()
  assert.strictEqual(groupOf(html, 'feat-wishlist'), 'working')
  const tr = rowOf(html, 'feat-wishlist')
  assert.match(tr, /<a href="spec\/alpha\/feat-wishlist">feat-wishlist<\/a><br><span class="chip">alpha<\/span>/)
  assert.match(tr, /<a href="\.\/agent\/alpha\/SKS%201">SKS 1<\/a><br><span class="mu">autonomous<\/span>/)
  assert.match(tr, /<td>2 of 4<div class="segs"/)
  assert.match(tr, /Edit src\/cart\.ts<br><span class="mu">40s ago<\/span>/)
  assert.match(tr, /<td><span class="">41%<\/span><\/td>/)
  assert.match(tr, /<span class="mu">Nothing<\/span>/)
  assert.doesNotMatch(tr, /<form/, 'nothing to press on a healthy run')
})

test('working: a queued spec waits for a slot, and starts when one frees', () => {
  const html = running()
  assert.strictEqual(groupOf(html, 'bug-price-flash'), 'working')
  const tr = rowOf(html, 'bug-price-flash')
  assert.match(tr, /<td>Queued<\/td>/)
  assert.match(tr, /Waiting for a slot\. 0 of 3 are in use\./)
  assert.match(tr, /Nothing\. It starts when a slot frees\./)
})

test('worth a look: quiet past the threshold, with its last step to read first', () => {
  const html = running()
  assert.strictEqual(groupOf(html, 'feat-catalog-sync'), 'look')
  const tr = rowOf(html, 'feat-catalog-sync')
  assert.match(tr, /Has not moved for 47m<\/span><br><span class="mu">Last: Bash pnpm db:migrate<\/span>/)
  assert.match(tr, /<a href="\.\/agent\/alpha\/SKS%202">Read its last step<\/a>/)
  assert.match(tr, /Possibly a long task\. Read before you touch it\./)
  assert.doesNotMatch(tr, /CPU|usually takes/, 'nothing the model does not hold')
})

test('worth a look: context filling and compacting offer Pause after this phase, as the thread does', () => {
  const html = running()
  assert.strictEqual(groupOf(html, 'feat-report-builder'), 'look')
  const tr = rowOf(html, 'feat-report-builder')
  assert.match(tr, /Context filling up/)
  assert.match(tr, /Compacted 3 times in this phase/)
  assert.match(tr, /<span class="t-wait kh">92%<\/span>/)
  assert.match(tr, /<form method="post" action="p\/beta\/feat-report-builder\/control" class="ia"><input type="hidden" name="control" value="pause"><button class="b" type="submit" data-control="pause">Pause after this phase<\/button><\/form>/)
})

test('worth a look stays silent: a working agent under every threshold is working', () => {
  const m = model()
  const a = m.groups.running[0].agent
  a.ageMs = QUIET_MS - MIN
  a.context = { pct: CONTEXT_LOOK_PCT - 1 }
  m.groups.running[0].run = { ...RUN_AUTO, compactions: 0 }
  assert.strictEqual(groupOf(running(m), 'feat-wishlist'), 'working')
  // No readings at all is not a warning either.
  a.context = null
  m.groups.running[0].run = undefined
  assert.strictEqual(groupOf(running(m), 'feat-wishlist'), 'working')
  assert.match(rowOf(running(m), 'feat-wishlist'), /cannot tell/, 'a missing context reading says so, never 0%')
})

test('nobody on it: stopped early with its cause, interrupted, gone, held, idle, in that order', () => {
  const html = running()
  const order = ['feat-tax-rules', 'chore-deps', 'feat-audit-log', 'feat-loyalty', 'feat-idle', 'feat-blind'].map((s) => html.indexOf(`>${s}<`))
  for (const [i, at] of order.entries()) assert.strictEqual(groupOf(html, ['feat-tax-rules', 'chore-deps', 'feat-audit-log', 'feat-loyalty', 'feat-idle', 'feat-blind'][i]), 'nobody')
  assert.deepStrictEqual([...order].sort((x, y) => x - y), order)
  const tax = rowOf(html, 'feat-tax-rules')
  assert.match(tax, /Ended early with work left/)
  assert.match(tax, /Cause: usage limit/)
  assert.match(tax, /Wait for the 5h reset \(13:40\) before resuming\./)
  const deps = rowOf(html, 'chore-deps')
  assert.match(deps, /Interrupted/)
  assert.match(deps, /name="verb" value="resume"><button class="b" type="submit">Resume<\/button><\/form><span class="cap mu">Same session, where it left off<\/span>/)
  const idle = rowOf(html, 'feat-idle')
  assert.match(idle, /Nobody on it<\/span><br><span class="mu">Phase 3 of 5 is next\.<\/span>/)
  assert.match(idle, />Resume as hosted<\/button>/)
  assert.match(idle, /\/spec-resume feat-idle/)
})

test('nobody on it: a gone tab gets its resume line to copy, and Resume as hosted', () => {
  const tr = rowOf(running(), 'feat-audit-log')
  assert.match(tr, /Agent gone<\/span><br><span class="mu">Not seen since 08:00<\/span>/)
  assert.match(tr, /<pre>cd \/wt\/feat-audit-log &amp;&amp; claude --resume sess-gone-1<\/pre>/)
  assert.match(tr, /data-copy/)
  assert.match(tr, /Or:<\/span> <form method="post" action="\/_drive\/beta"[^>]*>.*value="resume"><button class="b gh" type="submit">Resume as hosted<\/button>/)
})

test('nobody on it: a held spec offers Resume and Resume on auto through its control route', () => {
  const tr = rowOf(running(), 'feat-loyalty')
  assert.match(tr, /<td>Held<\/td>/)
  assert.match(tr, /Stopped by you<\/span><br><span class="mu">Every session on this spec is held/)
  assert.match(tr, /action="p\/alpha\/feat-loyalty\/control" class="ia"><input type="hidden" name="control" value="resume">/)
  assert.match(tr, /name="control" value="resume-auto"><button class="b" type="submit" data-control="resume-auto">Resume on auto<\/button>/)
})

test('a held spec whose page is not served offers no control, and says how to serve it', () => {
  const m = model()
  m.groups.inProgress.find((r) => r.spec === 'feat-loyalty').served = false
  const tr = rowOf(running(m), 'feat-loyalty')
  assert.doesNotMatch(tr, /<form/)
  assert.match(tr, /Its page is not being served/)
})

test('cannot tell: a project that sends no beats, and one that could not be read, say so and offer nothing', () => {
  const html = running()
  const blind = rowOf(html, 'feat-blind')
  assert.match(blind, /<td><span class="mu">Cannot tell<\/span><\/td>/)
  assert.match(blind, /whether an agent is on it cannot be told/)
  assert.match(blind, /Look, do not act\./)
  assert.doesNotMatch(blind, /<form/)
  const vm = rowOf(html, 'The VM is off')
  assert.match(vm, /<span class="chip unk">mobile<\/span>/)
  assert.match(vm, /The VM is off or unreachable\. Nothing is known of what runs there\./)
  assert.match(vm, /Look, do not act\.<\/span> <a href="system">System<\/a>/)
  assert.doesNotMatch(vm, /<form/)
})

test('a project whose runner is not started gets one quiet line', () => {
  assert.match(running(), /<p class="cap mu" data-quiet>docs is idle: its runner has not been started yet\. That is normal until work is asked for; any action starts it\.<\/p>/)
})

test('unreadable heartbeats: "nothing working" is not claimed', () => {
  const m = model()
  m.groups.running = []
  m.agents = []
  m.hosts = {}
  m.agentsUnreadable = 'EACCES'
  const html = running(m)
  assert.match(html, /None can be shown\./)
  assert.doesNotMatch(html, /Nothing is working\./)
  assert.match(html, /heartbeats could not be read \(EACCES\)\. This says nothing about which agents are working\./)
})

test('no delete, reset or cancel anywhere on Running', () => {
  const html = running().replace(/<script\b[\s\S]*?<\/script>/g, '')
  assert.doesNotMatch(html, />(Delete|Reset|Cancel)\b/i)
  assert.match(html, /There is no delete, reset or cancel here\./)
})

test('groupsOf: a stalled hosted run waiting on a Resume is on Needs you and on Running', () => {
  const m = model()
  const r = m.groups.inProgress.shift()
  r.group = 'needsYou'
  m.groups.needsYou.push(r)
  const g = groupsOf(m, NOW)
  assert.ok(g.nobody.some((e) => e.row === r && e.kind === 'stopped'))
})

// ---- the agent page is Running with that agent selected ---------------------

test('agent page: Running\'s tables, the agent\'s row selected, and its panel beside them', () => {
  const m = model()
  const a = m.agents[0]
  const html = ap.renderAgentPage({ project: 'alpha', name: 'SKS 1', agent: { ...a, machine: { label: 'studio' } }, needs: { ok: true, needs: [], unreadable: [] }, phase: { n: 2, title: 'Cart' }, specHref: 'p/alpha/feat-wishlist', model: m, now: NOW, messageAction: './agent/alpha/SKS%201/message', controls: RUN_AUTO.controls, controlAction: 'p/alpha/feat-wishlist/control' })
  assert.match(html, /<main class="app run open"/)
  assert.match(html, /<a class="on" aria-current="page" href="running" data-key="2">Running<\/a>/, 'Running is the view')
  assert.match(html, /<tr class="sel" aria-current="true" data-run="working"><th scope="row"><a href="spec\/alpha\/feat-wishlist">/)
  const panel = html.slice(html.indexOf('<aside class="pane rail agent'))
  // Everything the agent page showed: who, spec, phase, state, context, session, machine.
  assert.match(panel, /data-agent="alpha\/SKS 1"/)
  assert.match(panel, /<span class="sess">SKS 1<\/span> <a class="mono" href="p\/alpha\/feat-wishlist" data-spec-link>feat-wishlist<\/a>/)
  assert.match(panel, /Phase 2: Cart/)
  assert.match(panel, />Working /)
  assert.match(panel, /41% context/)
  assert.match(panel, /Session <span class="mono">s1<\/span> · studio/)
  // Its last step, the steer box with Pause and Stop, and what Stop keeps.
  assert.match(panel, /Its last step<\/p><p class="mono small" data-live="activity">Edit src\/cart\.ts · 40s ago<\/p>/)
  assert.match(panel, /<form class="rbox q" method="post" action="\.\/agent\/alpha\/SKS%201\/message" data-reply>/)
  assert.match(panel, /data-control="pause"/)
  assert.match(panel, /data-control="stop"/)
  assert.match(panel, /Stop now halts at once and keeps everything, uncommitted changes included\. Then Resume\./)
  // The panel's sections stay live; main is not one, so a swap cannot take a half-typed message.
  assert.match(html, /<main class="app run open" style="[^"]*">/)
  assert.doesNotMatch(html, /<main [^>]*data-live=/)
  assert.match(html, /data-live="run-tables"/)
  assert.match(html, /<script data-events="\.\/_events">/)
})

test('agent page: a gone agent keeps both resume lines and draws nothing current', () => {
  const m = model()
  const g = m.agents[3]
  const html = ap.renderAgentPage({ project: 'beta', name: 'SKS 4', agent: { ...g, spec: 'feat-audit-log' }, model: m, now: NOW })
  const panel = html.slice(html.indexOf('<aside class="pane rail agent'))
  assert.match(panel, /This agent is gone/)
  assert.match(panel, /\/spec-resume feat-audit-log/)
  assert.match(panel, /claude --resume sess-gone-1/)
  assert.doesNotMatch(panel, /data-live="working"|<form/, 'no activity and no message box for a gone agent')
  assert.match(html, /<tr class="sel" aria-current="true" data-run="gone">/)
})

test('agent page: drawn with no board, Running beside it says it has nothing, never a guess', () => {
  const html = ap.renderAgentPage({ project: 'p', name: 'SKS 9', agent: null })
  assert.match(html, /No agent by that name/)
  assert.match(html, /Nothing is working\./)
})

test('agent page route: running?agent= and agent/<project>/<name> both draw the agent\'s page', async () => {
  const asked = []
  const server = createHubServer({
    agent: { page: async (x) => (asked.push([x.project, x.name]), `<p>${x.project}/${x.name}</p>`), send: async () => ({ ok: true }) },
    render: async () => '<p>running</p>',
    addressOf: () => '127.0.0.1',
  })
  const addr = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  try {
    const base = `http://127.0.0.1:${addr.port}`
    assert.strictEqual(await (await fetch(`${base}/running?agent=alpha%2FSKS%201`)).text(), '<p>alpha/SKS 1</p>')
    assert.strictEqual(await (await fetch(`${base}/agent/alpha/SKS%201`)).text(), '<p>alpha/SKS 1</p>')
    // Stays silent: no agent, or a malformed one, is plain Running.
    assert.strictEqual(await (await fetch(`${base}/running`)).text(), '<p>running</p>')
    assert.strictEqual(await (await fetch(`${base}/running?agent=nonsense`)).text(), '<p>running</p>')
    assert.deepStrictEqual(asked, [['alpha', 'SKS 1'], ['alpha', 'SKS 1']])
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('agentPages: drawn on the model the renderer gives, with every link relative to the hub\'s root', async () => {
  const { agentPages } = require('../src/hub/server.js')
  const m = model()
  const pages = agentPages({ board: null, buildModel: null, reviewServerFor: () => null, forward: null, repoOf: async () => null, exec: async () => ({ ok: false }), stateDir: null, readNeeds: async () => ({ ok: true, needs: [], unreadable: [] }), modelOf: async () => m })
  const html = await pages.page({ project: 'alpha', name: 'SKS 1' })
  assert.match(html, /<tr class="sel" aria-current="true"/)
  assert.match(html, /href="\.\/p\/alpha\/feat-wishlist" data-spec-link/)
  assert.doesNotMatch(html, /\.\.\/\.\.\//, 'nothing climbs out of the hub\'s root')
})

// ---- the run state each row is drawn from -------------------------------------

test('joinRunState: the thread\'s controls, the hold and this phase\'s compactions; a failed read offers nothing', () => {
  const m = model()
  const live = m.groups.running[0]
  const broken = m.groups.inProgress[0]
  delete live.run
  delete broken.run
  joinRunState(m, {
    stateFor: (r) => {
      if (r === broken) throw new Error('unreadable')
      return { state: { working: true, held: false, auto: true, paused: false, hosted: false }, run: { active: true, phases: [{ n: 1 }], compactions: [{ phase: 1 }, { phase: 2 }, { phase: 2 }] } }
    },
  })
  assert.deepStrictEqual(live.run.controls.map((c) => c.value), ['pause', 'stop'])
  assert.strictEqual(live.run.compactions, 2, 'only the current phase\'s')
  assert.strictEqual(broken.run, undefined, 'cannot tell: no control, no hold claimed')
})
