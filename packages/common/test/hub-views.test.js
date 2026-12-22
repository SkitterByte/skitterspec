'use strict'

/**
 * The views (feat-hub-control-surface), each drawn from a fixture model.
 * Phase 3: Running's three groups (working, worth a look, nobody on it), each
 * row's existing control, the agent page drawn as Running with that agent
 * selected, a gone tab, a held spec and cannot tell. Later phases add their
 * own views here. Phase 4: one spec (running, waiting on you, not started,
 * complete, no agent, page not served) and the reader behind it. Phase 5:
 * Waiting (parked, not started, ideas, done today, epics, and cannot tell)
 * and the Start work and New idea panels over any view. Phase 6: Day's
 * Morning and Evening, an unreadable project, a digest that failed, the
 * standup's copy markup, and the renderer's reads behind it. Phase 7: System
 * (self-test, limits, live feed, machines, access, Run again) and every state
 * the States board defines, each with its stays-silent case. Phase 9: the
 * phone at 375px, each view's phone markup and the stylesheet's phone rules.
 */

const { test, after } = require('node:test')

// The renderer's grace timers are unref'd, as they must be in the hub, and
// the slow-read cases hold a read that has not settled, so nothing else keeps
// the event loop open while they wait: Node 22 then cancels the rest of the
// file. A served hub keeps its loop alive; this stands in for it.
const alive = setInterval(() => {}, 1000)
after(() => clearInterval(alive))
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

// ---- one spec (phase 4) ---------------------------------------------------------

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { readSpecDetail, summaryOf } = require('../src/hub/specread.js')

const DETAIL = Object.freeze({
  folder: 'feat-wishlist',
  bucket: 'in-progress',
  kind: 'Feature',
  epic: 'epic-saved-items',
  summary: 'Let a signed-in shopper save products to a wishlist.',
  phases: [
    { n: 1, title: 'Data model', status: 'done', tasksTotal: 4, tasksDone: 4, manual: 0 },
    { n: 2, title: 'Save and remove', status: 'in-progress', tasksTotal: 8, tasksDone: 5, manual: 0 },
    { n: 3, title: 'Wishlist page', status: 'not-started', tasksTotal: 6, tasksDone: 0, manual: 0 },
    { n: 4, title: 'Sync after sign-in', status: 'not-started', tasksTotal: 4, tasksDone: 0, manual: 2 },
  ],
  snapshots: [1],
  branch: 'spec/feat-wishlist',
  effective: { mode: 'auto', modeFrom: 'run', then: 'pr', thenFrom: 'run', active: true },
})
const specPage = (m, row, opts = {}) => renderHubPage(m, { view: 'spec', row, now: NOW, ...opts })
const mainOf = (html) => /<main [^>]*>([\s\S]*)<\/main>/.exec(html)[1]

test('spec, running: header, Next, the mode read-only, the phases and the steer rail', () => {
  const m = model()
  const wish = m.groups.running[0]
  wish.detail = DETAIL
  wish.inbox = [{ id: 'm1', text: 'Use the existing toast', at: ago(30 * MIN), deliveredAt: ago(29 * MIN) }]
  const html = mainOf(specPage(m, 'alpha/feat-wishlist'))
  assert.match(html, /<h1>feat-wishlist<\/h1><span class="chip acc" data-state="running"><span class="dot run"><\/span>Running · proven 40s ago<\/span>/)
  assert.match(html, /<span class="chip">feature<\/span><span class="chip">epic: epic-saved-items<\/span>/)
  assert.match(html, /branch <span class="mono">spec\/feat-wishlist<\/span>/)
  assert.match(html, /<p data-summary>Let a signed-in shopper save products to a wishlist\.<\/p>/)
  assert.match(html, /<span class="kh">Next: nothing from you\.<\/span>/)
  // The mode, read-only: no form posts to the run page's mode write.
  assert.match(html, /data-mode="auto"><span class="sm13"><span class="mu">Mode:<\/span> <strong>Autonomous<\/strong> <span class="mu">· from this spec&#39;s run<\/span><\/span>/)
  assert.match(html, /When every phase is done it will<\/span> open a pull request/)
  assert.match(html, /<pre>\/spec-auto off<\/pre>/)
  assert.doesNotMatch(html, /run\/mode/)
  // The phases: done with its snapshot, now with tasks and the last step, the
  // stop at manual steps.
  assert.match(html, /data-phase="1" data-status="done">[^]*?<a class="btn" href="p\/alpha\/feat-wishlist\/phase-1">Read the snapshot<\/a>/)
  assert.match(html, /data-phase="2" data-status="in-progress">[^]*?5 of 8 tasks ticked · last: Edit src\/cart\.ts 40s ago · context 41%/)
  assert.match(html, /data-phase="3" data-status="not-started">[^]*?6 tasks<\/span>/)
  assert.match(html, /data-phase="4" data-status="not-started" data-stops>[^]*?has 2 manual steps: the run will stop here and ask you/)
  // Its own tabs, through the hub.
  for (const tab of ['spec', 'history', 'review']) assert.match(html, new RegExp(`href="p/alpha/feat-wishlist\\?tab=${tab}"`))
  // The rail: the agent, the message box on its existing route, the last
  // message, and the thread's own controls.
  assert.match(html, /<a href="\.\/agent\/alpha\/SKS%201">SKS 1<\/a>/)
  assert.match(html, /<form method="post" action="agent\/alpha\/SKS%201\/message\?back=feat-wishlist"/)
  assert.match(html, /<textarea name="text"/)
  assert.match(html, /data-last-message>Sent 10:30 · picked up 10:31: “Use the existing toast”/)
  assert.match(html, /action="p\/alpha\/feat-wishlist\/control" class="ia"><input type="hidden" name="control" value="pause"><button class="btn" type="submit" data-control="pause">Pause after this phase<\/button><\/form><span class="cap mu grow">Finishes phase 2, then stops for your review\./)
  assert.match(html, /data-control="stop" data-destructive>Stop now<\/button>/)
  assert.doesNotMatch(html, /\bpark\b.*<form|name="park"/i, 'no park form')
})

test('spec, waiting on you: Next is you, and it opens in Needs you', () => {
  const m = model()
  const r = row('alpha', 'feat-review', 'needsYou', { type: 'review', sentence: 'Phase 2 of 4 is built and waits for your verdict.', agent: null })
  m.groups.needsYou.push(r)
  const html = mainOf(specPage(m, 'alpha/feat-review'))
  assert.match(html, /data-state="needsYou"><span class="dot needs"><\/span>Waiting on you<\/span>/)
  assert.match(html, /<span class="kh">Next: you\.<\/span><span>Phase 2 of 4 is built and waits for your verdict\.<\/span> <a href="\.\/\?row=alpha%2Ffeat-review">Open it in Needs you<\/a>/)
  assert.match(html, /<a class="back" href="\.\/">Needs you<\/a>/, 'the way back is the view it is listed in')
})

test('spec, not started: the hosted Start verb, and the mode it would build in', () => {
  const m = model()
  const r = row('alpha', 'feat-later', 'backlog', { worktree: null, agent: null, sentence: 'It is ready to start.' })
  r.detail = { ...DETAIL, phases: DETAIL.phases.map((p) => ({ ...p, status: 'not-started', tasksDone: 0 })), snapshots: [], branch: null, effective: { mode: 'supervised', modeFrom: 'default', then: 'pause', thenFrom: 'default', active: false } }
  m.groups.backlog.push(r)
  const html = mainOf(specPage(m, 'alpha/feat-later'))
  assert.match(html, /<span class="dot "><\/span>Not started<\/span>/)
  assert.match(html, /<strong>Supervised<\/strong> <span class="mu">· from the default<\/span>/)
  assert.match(html, /<pre>\/spec-auto on<\/pre>/)
  assert.match(html, /<input type="hidden" name="verb" value="start"><button class="b pri" type="submit">Start<\/button>/)
  assert.match(html, /0 of 4 done/)
  assert.doesNotMatch(html, /Read the snapshot|branch </)
})

test('spec, complete: no mode, no controls, and its page is not served', () => {
  const m = model()
  const r = row('alpha', 'bug-fixed', 'done', { served: false, agent: null, sentence: 'Done today.' })
  r.detail = { ...DETAIL, phases: DETAIL.phases.map((p) => ({ ...p, status: 'done' })), effective: null }
  m.groups.done.push(r)
  const html = mainOf(specPage(m, 'alpha/bug-fixed'))
  assert.match(html, /<span class="dot done"><\/span>Complete<\/span>/)
  assert.match(html, /<a class="back" href="day">Day<\/a>/)
  assert.doesNotMatch(html, /data-mode=/)
  assert.match(html, /4 of 4 done/)
  assert.doesNotMatch(html, /Read the snapshot/, 'a finished spec\'s page is not served, so no snapshot link')
  assert.match(html, /It is complete, and a finished spec's page is not served\./)
  assert.match(html, /It is complete\. Nothing to steer\./)
})

test('spec, no agent: says so, offers Resume as hosted and /spec-resume, and nothing to message', () => {
  const m = model()
  const idle = m.groups.inProgress.find((r) => r.spec === 'feat-idle')
  idle.run = { held: false, auto: false, paused: false, working: false, controls: [], compactions: null }
  const html = mainOf(specPage(m, 'beta/feat-idle'))
  assert.match(html, /In progress · nobody on it<\/span>/)
  assert.match(html, /data-agent="none"><p class="sm13 mu">No agent on this spec\.<\/p>/)
  assert.match(html, /data-steer="none">No live agent to message\./)
  assert.match(html, /name="verb" value="next"><button class="b pri" type="submit">Next phase<\/button>/)
  assert.match(html, /\/spec-resume feat-idle/)
  // Its phases were not read (no detail joined): said, with the board's bar.
  assert.match(html, /data-phases="unknown">Its phases cannot be read here/)
  assert.match(html, /data-mode="unknown"/)
})

test('spec stays silent about agents where none can be told: a project whose sessions never beat', () => {
  const html = mainOf(specPage(model(), 'beta/feat-blind'))
  assert.match(html, /Cannot tell whether an agent is on it/)
  assert.doesNotMatch(html, /No agent on this spec/)
})

test('spec, page not served: no tab links, no control forms, and how to serve it', () => {
  const m = model()
  const wish = m.groups.running[0]
  wish.served = false
  wish.detail = DETAIL
  const html = mainOf(specPage(m, 'alpha/feat-wishlist'))
  assert.doesNotMatch(html, /href="p\/alpha\/feat-wishlist/, 'nothing links a page that is not there')
  assert.doesNotMatch(html, /\/control"/)
  assert.match(html, /Its page is not being served, so its spec, history and reviews are not linked here\./)
  assert.match(html, /Its page is not being served, so Pause after this phase, Stop now are not offered here\./)
  assert.match(html, /skitterspec spec-env review serve --host 0\.0\.0\.0/)
  // The message box needs no page: it is the hub's own route.
  assert.match(html, /action="agent\/alpha\/SKS%201\/message\?back=feat-wishlist"/)
})

test('spec: every spec name on Running and the rail links its spec page; ?row= for one that needs nothing opens it', () => {
  const m = model()
  assert.match(running(m), /<a href="spec\/alpha\/feat-wishlist">feat-wishlist<\/a>/)
  const opened = renderHubPage(m, { row: 'beta/feat-idle', now: NOW })
  assert.match(opened, /<main class="app open spec"[^>]*data-open="spec\/beta\/feat-idle">/)
  const needs = renderHubPage({ ...m, groups: { ...m.groups, needsYou: [row('alpha', 'feat-review', 'needsYou', { type: 'review', agent: null })] } }, { now: NOW })
  assert.match(needs, /<a href="spec\/alpha\/feat-review" data-spec-page>Spec page<\/a>/)
})

test('specread: tasks, manual steps, summary and branch from the spec\'s own files; unreadable is null', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-specread-'))
  try {
    const dir = path.join(root, 'specs', 'in-progress', 'feat-x')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '00-overview.md'), '# X\n\n> **Type:** Feature\n> **Epic:** `epic-y`\n\n## Summary\n\nIt does **one** thing. Then more.\n\n## Problem\n')
    fs.writeFileSync(path.join(dir, '01-a.md'), '# Phase 1 — Alpha ✅\n\n> **Status:** Done\n\n## Tasks\n\n- [x] one\n- [x] two\n')
    fs.writeFileSync(path.join(dir, '02-b.md'), '# Phase 2 — Beta 🔄\n\n> **Status:** In progress\n\n## Tasks\n\n- [x] one\n- [ ] two\n  continued\n- [ ] three\n')
    fs.writeFileSync(path.join(dir, '03-c.md'), '# Phase 3 — Gamma ⬜\n\n## Tasks\n\n- [ ] one\n\n## Manual steps\n\n- [ ] Press the button\n- [x] Already done\n')
    fs.mkdirSync(path.join(root, '.git'))
    fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/spec/feat-x\n')
    const d = readSpecDetail({ spec: 'feat-x', worktree: root, repo: root })
    assert.strictEqual(d.kind, 'Feature')
    assert.strictEqual(d.epic, 'epic-y')
    assert.strictEqual(d.summary, 'It does one thing.')
    assert.strictEqual(d.branch, 'spec/feat-x')
    assert.deepStrictEqual(d.phases.map((p) => [p.n, p.title, p.status, p.tasksDone, p.tasksTotal, p.manual]), [
      [1, 'Alpha', 'done', 2, 2, 0],
      [2, 'Beta', 'in-progress', 1, 3, 0],
      [3, 'Gamma', 'not-started', 0, 1, 1],
    ])
    assert.deepStrictEqual(d.snapshots, [], 'no snapshot kept is none drawn')
    assert.strictEqual(d.effective.mode, 'supervised')
    // Cannot tell is null, never an empty spec.
    assert.strictEqual(readSpecDetail({ spec: 'feat-missing', worktree: root, repo: root }), null)
    assert.strictEqual(readSpecDetail({ spec: 'feat-x', worktree: null, repo: null }), null)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
  assert.strictEqual(summaryOf('# X\n\n## Problem\n\nNo summary here.'), null)
})

test('the message route sends a message from a spec page back to it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-msg-back-'))
  const sent = []
  const agentStub = { message: async (m) => (sent.push(m), { ok: true, message: { id: 'x' } }), page: async () => '' }
  const server = createHubServer({ agent: agentStub, pairsDir: dir, addressOf: () => '127.0.0.1' })
  const { port } = await startHubServer(server, { port: 0 })
  try {
    const post = (url) =>
      new Promise((resolve, reject) => {
        const req = require('node:http').request({ host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: `http://127.0.0.1:${port}`, host: `127.0.0.1:${port}` } }, (res) => {
          res.resume()
          res.on('end', () => resolve(res))
        })
        req.on('error', reject)
        req.end('text=hello')
      })
    const back = await post('/agent/alpha/SKS%201/message?back=feat-wishlist')
    assert.strictEqual(back.statusCode, 303)
    assert.strictEqual(back.headers.location, '/spec/alpha/feat-wishlist?message=queued')
    const plain = await post('/agent/alpha/SKS%201/message')
    assert.strictEqual(plain.headers.location, '/agent/alpha/SKS%201?message=queued', 'without it, as before')
    const odd = await post('/agent/alpha/SKS%201/message?back=..%2Fx')
    assert.strictEqual(odd.headers.location, '/agent/alpha/SKS%201?message=queued', 'a back that is not a folder name is ignored')
    assert.strictEqual(sent.length, 3)
  } finally {
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---- Waiting, and Start work / New idea (phase 5) --------------------------------

const waiting = require('../src/hub/views/waiting.js')
const startView = require('../src/hub/views/start.js')

/** One of each thing Waiting draws, and the readings a Start panel draws from. */
function waitingModel({ fiveHour = 38, slots = { using: 1, max: 3 } } = {}) {
  const parked = row('alpha', 'feat-sso', 'parked', { verb: 'parked', on: '2026-12-22', sentence: 'Waits on security review: the callback URL (until 2026-12-22).' })
  const held = row('beta', 'chore-drop-legacy', 'parked', { verb: 'held', sentence: 'Phase 2 waits on feat-api-v2.' })
  const ready = row('alpha', 'feat-saved-searches', 'backlog', { verb: 'start', worktree: null, sentence: 'Ready to start.', start: "cd /alpha && claude '/spec-start feat-saved-searches'" })
  const blocked = row('alpha', 'feat-price-alerts', 'backlog', { verb: 'blocked', worktree: null, sentence: 'Waits on feat-wishlist-share.' })
  const done = row('beta', 'fix-empty-cart', 'done', { verb: 'done', sentence: 'Finished today.' })
  const epic = row('alpha', 'epic-saved-items', 'inProgress', { verb: 'next', sentence: 'Phase 1 of 1 is ready to build.' })
  const sessions = {}
  for (let i = 0; i < slots.using; i++) sessions[`feat-w${i}`] = { target: `feat-w${i}`, state: 'working' }
  const rows = [parked, held, ready, blocked, done, epic]
  return {
    ok: true,
    readAt: NOW.toISOString(),
    groups: { needsYou: [], running: [], inProgress: [epic], parked: [parked, held], done: [done], backlog: [ready, blocked] },
    projects: [
      { name: 'alpha', repo: '/alpha', rows: rows.filter((r) => r.project === 'alpha') },
      { name: 'beta', repo: '/beta', rows: rows.filter((r) => r.project === 'beta') },
    ],
    cannotTell: [],
    agents: [],
    hosts: { alpha: { running: true, maxSessions: slots.max, sessions }, beta: { running: false, maxSessions: null, sessions: {} } },
    limits: { state: 'ok', at: ago(MIN), fiveHour: { state: 'ok', pct: fiveHour, resetsAt: new Date(NOW.getTime() + 160 * MIN).toISOString() }, sevenDay: { state: 'ok', pct: 61, resetsAt: ago(-3 * 24 * 60 * MIN) } },
    ideas: { alpha: { ideas: [{ id: 'k1', title: 'Bulk refund from the orders list', date: '2026-12-18' }] }, beta: { why: 'the tracker did not answer' } },
    ideaDrive: { alpha: '/_drive/alpha', beta: '/_drive/beta' },
    epics: {
      alpha: {
        'epic-saved-items': {
          members: [{ spec: 'feat-product-save-api', bucket: 'complete' }, { spec: 'feat-wishlist', bucket: 'in-progress' }, { spec: 'feat-saved-searches', bucket: 'backlog' }, { spec: 'feat-wishlist-share', bucket: 'backlog' }],
          progress: { done: 1, total: 4, inFlight: 1 },
          groups: { ready: ['feat-saved-searches'], waiting: ['feat-wishlist-share'], inFlight: ['feat-wishlist'], done: ['feat-product-save-api'] },
          steps: [{ spec: 'feat-wishlist', verb: 'complete', unblocks: ['feat-wishlist-share'] }, { spec: 'feat-saved-searches', verb: 'start', unblocks: [] }],
          blocked: [{ spec: 'feat-wishlist-share', by: [{ raw: 'feat-wishlist', state: 'unmet' }] }],
        },
      },
    },
  }
}

const wmain = (html) => /<main [^>]*>([\s\S]*?)<\/main>/.exec(html)[1]
const colOf = (html, label) => new RegExp(`<section class="col stack g8" aria-label="${label}">(.*?)</section>`, 's').exec(html)[1]
const sheetOf = (html) => (/<\/main>(<div class="sheet"[\s\S]*?)\n<nav class="tabbar"/.exec(html) || [])[1] || null

test('waiting: parked says what it waits on, when it asks next and what ends it', () => {
  const html = wmain(renderHubPage(waitingModel(), { view: 'waiting', now: NOW }))
  assert.match(html, /<h1 class="vt">Waiting<\/h1>/)
  const parked = colOf(html, 'Parked')
  assert.match(parked, /Parked · 2/)
  assert.match(parked, /href="spec\/alpha\/feat-sso">feat-sso<\/a><span class="chip">alpha<\/span>/)
  assert.match(parked, /Waits on security review: the callback URL \(until 2026-12-22\)\./, 'the engine\'s own words for the wait')
  assert.match(parked, /<span class="sm t-wait">Asks you tomorrow, Tue 22 Dec<\/span>/)
  assert.match(parked, /Ends when: you say it has happened, with \/spec-resume feat-sso\./)
  assert.match(parked, /chore-drop-legacy[^]*No date\. It does not ask on its own\.[^]*Ends when: what it waits on lands\./, 'a phase held on another spec')
})

test('waiting: not started is ready with its free-slot note and Start, or blocked behind a named spec', () => {
  const html = wmain(renderHubPage(waitingModel(), { view: 'waiting', now: NOW }))
  const col = colOf(html, 'Not started')
  assert.match(col, /Not started · 2/)
  assert.match(col, /feat-saved-searches[^]*Ready · alpha has 2 free slots of 3[^]*<a class="btn" href="waiting\?panel=start&amp;spec=alpha%2Ffeat-saved-searches">Start…<\/a>/)
  assert.match(col, /feat-price-alerts<\/a>[^]*Blocked\. Waits on feat-wishlist-share\./)
  assert.ok(col.indexOf('feat-saved-searches') < col.indexOf('feat-price-alerts'), 'ready first')
  assert.doesNotMatch(col.split('feat-price-alerts')[1], /Start…/, 'a blocked spec offers no start')
})

test('waiting: ideas with Turn into a spec; a list that could not be read says so, never none', () => {
  const html = wmain(renderHubPage(waitingModel(), { view: 'waiting', now: NOW }))
  const ideas = colOf(html, 'Ideas')
  assert.match(ideas, /Ideas · 1/)
  assert.match(ideas, /<form method="post" action="\/_drive\/alpha" class="ia"><input type="hidden" name="target" value="idea:k1"><input type="hidden" name="verb" value="spec"><button class="btn" type="submit">Turn into a spec<\/button><\/form>/, 'the existing spec verb')
  assert.match(ideas, /Cannot tell: the tracker did not answer<\/span><span class="chip unk">beta<\/span>/)
  assert.match(ideas, /href="waiting\?panel=idea">New idea<\/a>/)
  const none = waitingModel()
  delete none.ideas
  assert.match(colOf(wmain(renderHubPage(none, { view: 'waiting', now: NOW })), 'Ideas'), /Cannot tell: the ideas are not read on this page\./, 'no reading at all is cannot tell, not none')
})

test('stays silent: projects whose lists are read and empty say no ideas, once, and draw no cannot tell', () => {
  const m = waitingModel()
  m.ideas = { alpha: { ideas: [] }, beta: { ideas: [] } }
  const ideas = colOf(wmain(renderHubPage(m, { view: 'waiting', now: NOW })), 'Ideas')
  assert.match(ideas, /Ideas · 0/)
  assert.match(ideas, /No ideas waiting in any project\./)
  assert.doesNotMatch(ideas, /Cannot tell/)
})

test('waiting: done today, and each epic with its members and what unblocks the most', () => {
  const html = wmain(renderHubPage(waitingModel(), { view: 'waiting', now: NOW }))
  assert.match(colOf(html, 'Done today'), /fix-empty-cart[^]*Finished today\.[^]*<a class="sm" href="day">The whole day is in Day<\/a>/)
  const epic = /<section class="card" aria-label="Epic epic-saved-items" data-epic="epic-saved-items">(.*?)<\/section>/s.exec(html)[1]
  assert.match(epic, /1 of 4 complete · 1 in flight/)
  assert.match(epic, /To unblock the most:<\/span> feat-wishlist unblocks 1 \(feat-wishlist-share\) when it completes\./)
  assert.match(epic, /data-member="feat-saved-searches"><span class="chip">can start now<\/span>/)
  assert.match(epic, /data-member="feat-wishlist-share"><span class="chip">waits<\/span><span>feat-wishlist-share<\/span><span class="cap mu">needs feat-wishlist<\/span>/)
  const unread = waitingModel()
  unread.epics = { alpha: { 'epic-saved-items': { why: 'skitterspec epic status exited 1' } } }
  assert.match(wmain(renderHubPage(unread, { view: 'waiting', now: NOW })), /<section class="card unk" aria-label="Epic epic-saved-items">.*Cannot tell: skitterspec epic status exited 1\./s)
  assert.strictEqual(waiting.unblockWords({ steps: [], groups: { ready: [] } }), 'Nothing to do now.')
})

test('waiting: ?only=parked is Waiting; an empty board says nothing is there, column by column', () => {
  assert.match(renderHubPage(waitingModel(), { only: 'parked', now: NOW }), /<h1 class="vt">Waiting<\/h1>/)
  const m = waitingModel()
  m.groups = { needsYou: [], running: [], inProgress: [], parked: [], done: [], backlog: [] }
  m.projects.forEach((p) => (p.rows = []))
  const html = wmain(renderHubPage(m, { view: 'waiting', now: NOW }))
  assert.match(colOf(html, 'Parked'), /Nothing parked\./)
  assert.match(colOf(html, 'Not started'), /Nothing in any backlog\./)
})

test('start: the panel opens over any view, from the frame\'s buttons and the s and i keys', () => {
  for (const [view, here] of [['needs', './'], ['running', 'running'], ['waiting', 'waiting'], ['system', 'system']]) {
    const html = renderHubPage(waitingModel(), { view, now: NOW })
    assert.ok(html.includes(`href="${here}?panel=idea" data-key="i">New idea`), `${view}: New idea opens over it`)
    assert.ok(html.includes(`href="${here}?panel=start" data-key="s">Start work`), `${view}: Start work too`)
    assert.strictEqual(sheetOf(html), null, `${view}: no panel unless asked`)
  }
  const filtered = renderHubPage(waitingModel(), { view: 'waiting', project: 'alpha', now: NOW })
  assert.ok(filtered.includes('href="waiting?project=alpha&amp;panel=start" data-key="s"'), 'keeping the project filter')
  const spec = renderHubPage(waitingModel(), { view: 'spec', row: 'alpha/feat-saved-searches', now: NOW })
  assert.ok(spec.includes('href="spec/alpha/feat-saved-searches?panel=start" data-key="s"'), 'and over a spec\'s page')
  const over = renderHubPage(waitingModel(), { view: 'running', panel: { kind: 'start' }, now: NOW })
  const sheet = sheetOf(over)
  assert.match(sheet, /<div class="sheet" role="dialog" aria-modal="false" aria-label="Start work" data-panel="start">/)
  assert.match(sheet, /<a class="btn" href="running" data-close>Close<\/a>/, 'Close goes back to the view under it')
  assert.match(sheet, /href="running\?panel=start&amp;spec=alpha%2Ffeat-saved-searches"/, 'no spec named: the ready ones, each opening its own')
  assert.doesNotMatch(sheet, /feat-price-alerts/, 'a blocked spec is not offered')
  assert.match(wmain(over), /Running/, 'the view is still drawn under it')
})

test('start: supervised or autonomous and how it ends, sent as the start verb\'s run flags through the drive route', () => {
  const sheet = sheetOf(renderHubPage(waitingModel(), { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  const form = /<form method="post" action="([^"]*)" class="stack g8" data-start="alpha\/feat-saved-searches">(.*?)<\/form>/s.exec(sheet)
  assert.strictEqual(form[1], '/_drive/alpha?panel=start&amp;spec=alpha%2Ffeat-saved-searches')
  assert.match(form[2], /<input type="hidden" name="target" value="feat-saved-searches"><input type="hidden" name="verb" value="start">/)
  assert.deepStrictEqual([...form[2].matchAll(/name="mode" value="(\w+)"/g)].map((m) => m[1]), ['auto', 'supervised'])
  assert.deepStrictEqual([...form[2].matchAll(/name="then" value="(\w+)"/g)].map((m) => m[1]), require('../src/host/verbs.js').THEN.slice(), 'exactly the endings the verb takes')
  assert.doesNotMatch(form[2], /<textarea|name="prompt"/, 'no free text')
  assert.match(form[2], /<div class="say info">alpha has 2 free slots of 3, so it starts at once\.<\/div>/)
  assert.match(form[2], /<div class="say info">The 5-hour window is 38% used and resets at 13:40\.<\/div>/)
})

test('start: it says it will queue when every slot is in use, and warns over 80% of the 5h window', () => {
  const sheet = sheetOf(renderHubPage(waitingModel({ fiveHour: 86, slots: { using: 3, max: 3 } }), { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  assert.match(sheet, /<div class="say wait">All 3 of alpha&#39;s slots are in use, so it will queue\. It starts when a slot frees\.<\/div>/)
  assert.match(sheet, /<div class="say wait">The 5-hour window is 86% used and resets at 13:40\. A run started now may stop part-way at the limit\.<\/div>/)
  const at80 = sheetOf(renderHubPage(waitingModel({ fiveHour: 80 }), { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  assert.doesNotMatch(at80, /may stop part-way/, 'over 80%, not at it')
  const unknown = waitingModel()
  unknown.limits = { state: 'none', why: 'no reading yet' }
  delete unknown.hosts
  const blind = sheetOf(renderHubPage(unknown, { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  assert.match(blind, /Cannot tell whether alpha has a free slot/)
  assert.match(blind, /The 5-hour window: cannot tell how much is used\./, 'never 0%')
  assert.deepStrictEqual(startView.slotOf(waitingModel(), 'beta'), { kind: 'off' }, 'a host not running yet')
})

test('start: a refusal shows the host\'s own words and that nothing started', () => {
  const sheet = sheetOf(renderHubPage(waitingModel(), { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches', refusal: "feat-saved-searches's worktree has uncommitted changes — commit or stash them" }, now: NOW }))
  assert.match(sheet, /<div class="say fail" data-refused>alpha said: “feat-saved-searches&#39;s worktree has uncommitted changes — commit or stash them”<\/div>/)
  assert.match(sheet, /Nothing was started\./)
  assert.match(sheet, /<a class="btn" href="spec\/alpha\/feat-saved-searches">Open feat-saved-searches<\/a>/)
})

test('start: a page that cannot drive offers the start line, and a spec gone from the board says so', () => {
  const m = waitingModel()
  m.groups.backlog[0].drive = null
  const sheet = sheetOf(renderHubPage(m, { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  assert.doesNotMatch(sheet, /<form/)
  assert.match(sheet, /\/spec-start feat-saved-searches/)
  assert.match(sheetOf(renderHubPage(waitingModel(), { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-gone' }, now: NOW })), /alpha\/feat-gone is not on the board/)
})

test('hand to a terminal: the existing assign, each tab idle and listening, busy, or not listening with the line to type', () => {
  const m = waitingModel()
  const r = m.groups.backlog[0]
  const tab = (session, name, state, extra = {}) => agent(session, name, state, null, { project: 'alpha', row: null, spec: null, ...extra })
  m.agents = [tab('t1', 'alpha 2', 'waiting'), tab('t2', 'alpha 1', 'working', { bound: 'feat-export' }), tab('t3', 'alpha 3', 'waiting'), tab('t4', 'beta 1', 'waiting', { project: 'beta' })]
  r.assign = { action: '/_assign/alpha', verb: '/spec-start feat-saved-searches --auto --then pause', agents: ['alpha 2'], pending: null }
  const sheet = sheetOf(renderHubPage(m, { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW }))
  const hand = /<section class="card" aria-label="Hand to a terminal session" data-hand>(.*?)<\/section>/s.exec(sheet)[1]
  assert.match(hand, /<form method="post" action="\/_assign\/alpha" class="stack g8"><input type="hidden" name="spec" value="feat-saved-searches">/)
  assert.match(hand, /data-tab="listening"><input type="radio" name="agent" value="alpha 2" checked>.*Idle · listening/s)
  assert.match(hand, /data-tab="busy"><input type="radio" name="agent" disabled>.*Busy on feat-export/s)
  assert.match(hand, /data-tab="not-listening">.*alpha 3.*Not listening\. Type this in it yourself:.*\/spec-start feat-saved-searches --auto --then pause/s)
  assert.doesNotMatch(hand, /beta 1/, 'only that project\'s tabs')
  delete r.assign
  assert.doesNotMatch(sheetOf(renderHubPage(m, { view: 'waiting', panel: { kind: 'start', spec: 'alpha/feat-saved-searches' }, now: NOW })), /data-hand/, 'a row the hub may not assign draws no hand-over')
})

test('new idea: one line and a project picker, posted to _idea/<project>, Save or Save and turn into a spec', () => {
  const sheet = sheetOf(renderHubPage(waitingModel(), { view: 'needs', panel: { kind: 'idea', to: 'beta' }, now: NOW }))
  assert.match(sheet, /aria-label="New idea" data-panel="idea"/)
  assert.match(sheet, /<a class="chip" href="\.\/\?panel=idea&amp;to=alpha">alpha<\/a><a class="chip acc" href="\.\/\?panel=idea&amp;to=beta" aria-current="true">beta<\/a>/, 'the picker is links: it works with scripts off')
  const form = /<form method="post" action="([^"]*)" class="stack g8">(.*?)<\/form>/s.exec(sheet)
  assert.strictEqual(form[1], '/_idea/beta?panel=idea&amp;to=beta')
  assert.match(form[2], /<input class="ta" name="text" maxlength="300" required autofocus value="">/)
  assert.match(form[2], /<button class="btn pri" type="submit" name="and" value="" data-primary>Save idea<\/button><button class="btn" type="submit" name="and" value="spec">Save and turn into a spec<\/button>/)
  const saved = sheetOf(renderHubPage(waitingModel(), { view: 'waiting', panel: { kind: 'idea', to: 'alpha', saved: 'idea:k2' }, now: NOW }))
  assert.match(saved, /Saved as <span class="mono">idea:k2<\/span> to alpha's ideas\./)
  const refused = sheetOf(renderHubPage(waitingModel(), { view: 'waiting', panel: { kind: 'idea', to: 'alpha', refusal: 'nothing landed — the base moved', text: 'Bulk <refund>' }, now: NOW }))
  assert.match(refused, /<div class="say fail" data-refused>alpha said: “nothing landed — the base moved”<\/div>/)
  assert.match(refused, /value="Bulk &lt;refund&gt;"/, 'the typed text is kept, escaped')
})

test('stays silent: a project with no checkout is not offered for an idea', () => {
  const m = waitingModel()
  m.projects.push({ name: 'remote', repo: null, rows: [] })
  assert.doesNotMatch(sheetOf(renderHubPage(m, { view: 'waiting', panel: { kind: 'idea' }, now: NOW })), /remote/)
})

// ---- Day (phase 6) ----------------------------------------------------------

const MORNING = new Date(2026, 11, 22, 9, 5)
const EVENING = new Date(2026, 11, 22, 17, 40)

/** `skitterspec todo --all-projects --json`, as `buildTodo` shapes it. */
const TODO = {
  kind: 'todo',
  leftOff: { day: '2026-12-21', label: 'Mon 21 Dec' },
  lookbackDays: 14,
  todayLabel: 'Tue 22 Dec',
  projects: [
    {
      repo: '/alpha', name: 'alpha', here: true,
      groups: [
        { spec: 'feat-wishlist', branch: 'spec/feat-wishlist', left: 'phase 2 done', prompt: '/spec-next', inFlight: { spec: 'feat-wishlist', detail: 'phase 3 of 4', next: '/spec-next' } },
        { spec: 'feat-sso', branch: 'spec/feat-sso', left: null, prompt: null, inFlight: { spec: 'feat-sso', detail: 'phase 2 of 3 · parked', next: null } },
      ],
      finished: ['bug-cart-crash'],
      today: { commits: 2, moves: 0 },
      blocked: [{ spec: 'feat-sso', kind: 'parked', where: 'spec', text: 'security review', until: '2026-12-29' }],
    },
    { repo: '/mobile', name: 'mobile', here: false, groups: [{ spec: 'feat-offline', branch: 'spec/feat-offline', left: 'a1b2c3d feat(sync): queue writes', prompt: null, inFlight: { spec: 'feat-offline', detail: 'phase 1 of 2', next: '/spec-next' } }], finished: [], today: { commits: 0, moves: 0 }, blocked: [] },
  ],
  notes: [],
}

/** `skitterspec tada --all-projects --json`, as `buildDigest` shapes it. */
const TADA = {
  window: { since: '2026-12-22T00:00:00.000Z', until: '2026-12-22T17:40:00.000Z', label: 'Tue 22 Dec' },
  projects: [
    {
      repo: '/alpha', name: 'alpha', here: true, git: true, skitterspec: true,
      groups: [
        { spec: 'bug-cart-crash', branch: 'spec/bug-cart-crash', sessions: [], commits: [{ sha: 'aaa1111', subject: 'fix(cart): empty cart', at: '2026-12-22T10:00:00Z' }], events: [{ kind: 'completed', spec: 'bug-cart-crash', at: '2026-12-22T10:05:00Z' }], wins: [{ kind: 'saved-bacon', what: 'bug-cart-crash completed' }], inFlight: null },
        { spec: 'feat-wishlist', branch: 'spec/feat-wishlist', sessions: [{ id: 's1', start: '2026-12-22T11:00:00Z', end: '2026-12-22T12:00:00Z', prompts: [] }], commits: [{ sha: 'bbb2222', subject: 'feat(wish): list' }], events: [{ kind: 'phase-done', phase: 3, spec: 'feat-wishlist', at: '2026-12-22T12:00:00Z' }], inFlight: { spec: 'feat-wishlist', detail: 'phase 4 of 4', next: '/spec-next' } },
        { spec: 'feat-fax-receipts', branch: null, sessions: [], commits: [], events: [{ kind: 'cancelled', spec: 'feat-fax-receipts', at: '2026-12-22T13:00:00Z' }], inFlight: null },
        { spec: null, branch: 'try-streaming', sessions: [{ id: 's2', start: '2026-12-22T14:00:00Z', end: '2026-12-22T15:00:00Z', prompts: [{ at: '2026-12-22T14:00:00Z', text: 'try streaming the pdf' }] }], commits: [], events: [], inFlight: null },
      ],
    },
  ],
  notes: [],
}

const read = (data, at = new Date(MORNING.getTime() - 3 * MIN)) => ({ ok: true, data, at: at.toISOString(), refreshing: false })

function dayModel({ todo = read(TODO), tada = read(TADA, new Date(EVENING.getTime() - 2 * MIN)), cannotTell = [] } = {}) {
  const needs = row('alpha', 'feat-review', 'needsYou', { type: 'review', sentence: 'Phase 1 is built.' })
  const wish = row('alpha', 'feat-wishlist', 'running')
  const sso = row('alpha', 'feat-sso', 'parked')
  const ready = row('alpha', 'feat-saved', 'backlog', { verb: 'start' })
  const done = row('alpha', 'bug-cart-crash', 'done', { sentence: 'Finished today.' })
  const rows = [needs, wish, sso, ready, done]
  return {
    ok: true,
    readAt: MORNING.toISOString(),
    groups: { needsYou: [needs], running: [wish], inProgress: [], parked: [sso], done: [done], backlog: [ready] },
    projects: [{ name: 'alpha', repo: '/alpha', rows }],
    cannotTell,
    agents: [],
    day: { todo, tada },
  }
}

const dayMain = (html) => wmain(html)
const standupOf = (html) => /<section class="stack g8 stand" aria-label="Standup">(.*?)<\/section>/s.exec(html)[1]

test('day: morning shows the last working day, what to pick up first, each project where it was left, and its standup', () => {
  const html = dayMain(renderHubPage(dayModel(), { view: 'day', tab: 'morning', now: MORNING }))
  assert.match(html, /<h1 class="vt">Day<\/h1>/)
  assert.match(html, /<a class="btn pri" aria-current="page" href="day\?tab=morning" data-tab="morning">Morning<\/a><a class="btn" href="day\?tab=evening" data-tab="evening">Evening<\/a>/, 'the tabs are links: they work with scripts off')
  assert.doesNotMatch(html, /Fortnight/, 'no fortnight tab (decision 3)')
  assert.match(html, /Tue 22 Dec, 09:05 · your last working day was Mon 21 Dec/)
  const first = /data-day="first">(.*?)<\/div><\/div>/s.exec(html)[1]
  assert.match(first, /Clear the one that needs you, oldest first\./)
  assert.match(first, /<a class="btn pri" href="\.\/">Open Needs you · 1<\/a>/)
  const card = html.slice(html.indexOf('data-day-project="alpha"'), html.indexOf('data-day-project="mobile"'))
  assert.match(card, /<span class="chip needs">1 needs you<\/span>/, 'the board\'s count for the project')
  assert.match(card, /feat-wishlist: left at phase 2 done\. Next: \/spec-next<br>feat-sso: phase 2 of 3 · parked\./)
  assert.match(card, /Finished bug-cart-crash\./)
  assert.match(card, /Blocked: feat-sso — parked: security review · until 2026-12-29 · \/spec-resume feat-sso/, 'the to-do\'s own blocker words')
  assert.match(card, /Today so far: 2 commits\./)
  assert.match(card, /Open: 1 in progress · 1 parked · 1 ready/)
  assert.match(html, /<p class="cap mu rl">Read 09:02, 3m ago\.<\/p>/, 'the last answer, with its age')
  const today = /aria-label="Today so far" data-day="today">(.*?)<\/section>/s.exec(html)[1]
  assert.match(today, /Running now.*feat-wishlist.*Done today.*bug-cart-crash/s, 'the old Day\'s rows are kept here')
  assert.match(standupOf(html), /<pre>Mon 21 Dec: finished bug-cart-crash; worked on feat-wishlist and feat-offline\.\nToday: clear the 1 that needs me, then carry on feat-wishlist, feat-sso and feat-offline\.\nBlocked: feat-sso on security review\.<\/pre>/)
  assert.ok(html.lastIndexOf('aria-label="Standup"') > html.lastIndexOf('aria-label="Today so far"'), 'the tab ends in its standup')
})

test('day: evening shows what landed, what was explored and not kept, and what is in flight, then its standup', () => {
  const html = dayMain(renderHubPage(dayModel(), { view: 'day', tab: 'evening', now: EVENING }))
  assert.match(html, /<a class="btn" href="day\?tab=morning" data-tab="morning">Morning<\/a><a class="btn pri" aria-current="page" href="day\?tab=evening" data-tab="evening">Evening<\/a>/)
  assert.match(html, /<div class="hd">Evening · what Tue 22 Dec came to<\/div>/)
  const card = (k) => new RegExp(`data-day="${k}">(.*?)</div>`, 's').exec(html)[1]
  assert.match(card('landed'), /alpha · bug-cart-crash completed · 1 commit · feat-wishlist phase 3 done · 1 commit/)
  assert.match(card('explored'), /alpha · feat-fax-receipts cancelled · try-streaming: 1 session, nothing committed/)
  assert.match(card('flight'), /1 spec in flight across 1 project\..*feat-wishlist <span class="mu">phase 4 of 4<\/span> <span class="mu">· next: \/spec-next<\/span>/s)
  assert.match(html, /Read 17:38, 2m ago\./)
  assert.match(standupOf(html), /<pre>Done: bug-cart-crash completed and feat-wishlist phase 3 done\.\nIn flight: feat-wishlist\.\nNext: feat-wishlist, \/spec-next\.<\/pre>/)
})

test('day: with no tab asked for, the hour picks it, and ?only=today is Day', () => {
  const tabIs = (html) => /<section class="pane dv" data-tab="(\w+)"/.exec(html)[1]
  assert.strictEqual(tabIs(renderHubPage(dayModel(), { view: 'day', now: MORNING })), 'morning')
  assert.strictEqual(tabIs(renderHubPage(dayModel(), { view: 'day', now: EVENING })), 'evening')
  assert.strictEqual(tabIs(renderHubPage(dayModel(), { only: 'today', now: MORNING })), 'morning', 'the old Today address still opens Day')
  assert.strictEqual(tabIs(renderHubPage(dayModel(), { view: 'day', tab: 'nonsense', now: EVENING })), 'evening', 'an unknown tab is the hour\'s')
  assert.match(renderHubPage(dayModel(), { view: 'day', tab: 'morning', project: 'alpha', now: MORNING }), /href="day\?tab=evening&amp;project=alpha"/, 'a tab keeps the project filter')
})

test('day: a project that could not be read is listed as unreadable, as last read, never dropped', () => {
  const m = dayModel({ cannotTell: [{ project: 'mobile', reason: 'win-vm has not been seen since 07:55' }, { project: 'docs', reason: 'its board read timed out' }] })
  const html = dayMain(renderHubPage(m, { view: 'day', tab: 'morning', now: MORNING }))
  const mobile = html.slice(html.indexOf('data-day-project="mobile"'), html.indexOf('data-day-project="docs"'))
  assert.match(mobile, /^data-day-project="mobile" data-unreadable>/, 'drawn dashed')
  assert.match(mobile, /<span class="chip unk">cannot tell<\/span>/)
  assert.match(mobile, /feat-offline: left at a1b2c3d feat\(sync\): queue writes\./, 'what the last read had is still shown')
  assert.match(mobile, /Cannot tell: win-vm has not been seen since 07:55\. This is what was last read, not what is true now\./)
  assert.match(html, /<div class="card unk" data-day-project="docs" data-unreadable><div class="f"><span class="kh grow">docs<\/span><span class="chip unk">cannot tell<\/span><\/div><span class="sm mu">Cannot tell: its board read timed out\. Nothing is shown for it rather than a guess\.<\/span><\/div>/, 'a project the digest has nothing for still has its card')
  // The digest's own cannot-tell (an unreadable config) is listed the same way.
  const tada = read({ ...TADA, unscoped: [{ repo: '/ledger', name: 'ledger', reason: 'env.config.json is not JSON' }] }, EVENING)
  const evening = dayMain(renderHubPage(dayModel({ tada }), { view: 'day', tab: 'evening', now: EVENING }))
  assert.match(evening, /data-day-project="ledger" data-unreadable>.*?Cannot tell: env\.config\.json is not JSON\./s)
})

test('day stays silent: every project read draws no cannot tell', () => {
  for (const tab of ['morning', 'evening']) {
    const html = dayMain(renderHubPage(dayModel(), { view: 'day', tab, now: tab === 'morning' ? MORNING : EVENING }))
    assert.doesNotMatch(html, /data-unreadable|Cannot tell|cannot tell/, tab)
  }
})

test('day: a tada read that failed is cannot tell for the evening, never an empty day; the morning still draws', () => {
  const m = dayModel({ tada: { ok: false, reason: 'skitterspec tada --all-projects --json gave no answer in 600s', at: EVENING.toISOString() } })
  const html = dayMain(renderHubPage(m, { view: 'day', tab: 'evening', now: EVENING }))
  assert.match(html, /data-day-read="failed"><span class="sm mu">Cannot tell: skitterspec tada --all-projects --json gave no answer in 600s\. This says nothing about what today came to\./)
  assert.doesNotMatch(html, /Nothing landed|Nothing in flight|data-day="landed"/, 'not drawn as an empty day')
  assert.match(standupOf(html), /<h3>Standup<\/h3><p class="sm mu">Cannot tell: the evening was not read\.<\/p>/)
  assert.doesNotMatch(standupOf(html), /<pre>|data-copy/, 'nothing to copy')
  assert.match(html, /aria-label="Today so far" data-day="today">.*bug-cart-crash/s, 'the board\'s half still draws')
  assert.match(dayMain(renderHubPage(m, { view: 'day', tab: 'morning', now: MORNING })), /your last working day was Mon 21 Dec/, 'the other half is untouched')
  // Still being read on first open, and a page that reads no day at all (the relay).
  assert.match(dayMain(renderHubPage(dayModel({ tada: { pending: true } }), { view: 'day', tab: 'evening', now: EVENING })), /aria-label="Evening" data-pending>.*Cannot tell: the evening is being read now/s)
  const none = dayModel()
  delete none.day
  assert.match(dayMain(renderHubPage(none, { view: 'day', tab: 'morning', now: MORNING })), /Cannot tell: the morning is not read on this page\./)
  // An unreadable board says so in its block; the digest still draws.
  const blind = { ...dayModel(), ok: false, reason: 'the board could not be read' }
  const b = dayMain(renderHubPage(blind, { view: 'day', tab: 'morning', now: MORNING }))
  assert.match(b, /aria-label="Today so far"><h3>Today so far<\/h3><span class="sm mu">Cannot tell: the board could not be read\./)
  assert.match(b, /data-day-project="alpha"/)
})

test('day: each standup is a <pre> with the existing Copy button, hidden until the copy script shows it', () => {
  const page = renderHubPage(dayModel(), { view: 'day', tab: 'morning', now: MORNING })
  const box = standupOf(dayMain(page))
  assert.match(box, /<div class="sx"><div class="t">Standup<button class="b gh" type="button" data-copy hidden style="margin-left:auto;color:var\(--accent\)">Copy<\/button><\/div><pre>[^<]+<\/pre><\/div>/)
  assert.strictEqual(/<pre>([^<]*)<\/pre>/.exec(box)[1].split('\n').length, 3, 'three lines')
  assert.ok(page.includes(require('../src/hub/page.js').COPY_JS), 'the page carries the copy script that wires it')
})

test('day: the renderer reads todo for Morning and tada for Evening, each once, kept, and says when a first read is slow', async () => {
  const { hubRenderer } = require('../src/hub/server.js')
  const asked = []
  const board = { ok: true, data: { groups: { done: [{ project: 'alpha', repo: '/alpha', spec: 'bug-cart-crash', text: 'done today' }] }, cannotTell: [] } }
  const run = async (args, opts = {}) => {
    asked.push([args.join(' '), opts.timeoutMs || null])
    if (args[0] === 'status') return board
    if (args[0] === 'idea') return { ok: true, data: { ideas: [] } }
    if (args[0] === 'todo') return { ok: true, data: TODO }
    if (args[0] === 'tada') return { ok: false, reason: 'skitterspec tada --all-projects --json exited 1' }
    throw new Error(`unexpected ${args.join(' ')}`)
  }
  const render = hubRenderer({ run })
  const morning = await render({ view: 'day', tab: 'morning' })
  assert.match(morning, /your last working day was Mon 21 Dec/)
  await render({ view: 'day', tab: 'morning' })
  assert.deepStrictEqual(asked.filter((x) => x[0].startsWith('todo')), [['todo --all-projects --json', 600_000]], 'read once, then kept')
  assert.ok(!asked.some((x) => x[0].startsWith('tada')), 'Evening is not read for Morning')
  const evening = await render({ view: 'day', tab: 'evening' })
  assert.match(evening, /Cannot tell: skitterspec tada --all-projects --json exited 1\./)
  await render({ view: 'needs' })
  assert.strictEqual(asked.filter((x) => /^t[oa]d[oa] /.test(x[0])).length, 2, 'no other view reads the day')
  // A first read slower than the grace: the page says it is under way.
  let release
  const slow = hubRenderer({ run: async (args) => (args[0] === 'todo' ? new Promise((r) => (release = r)) : run(args)), dayGraceMs: 10 })
  assert.match(await slow({ view: 'day', tab: 'morning' }), /Cannot tell: the morning is being read now/)
  release({ ok: true, data: TODO })
  await new Promise((r) => setImmediate(r))
  assert.match(await slow({ view: 'day', tab: 'morning' }), /your last working day was Mon 21 Dec/, 'the next page has it')
})

test('day route: ?tab= reaches the renderer, and /day, /?only=today and /_day keep working', async () => {
  const asked = []
  const server = createHubServer({ render: async (x) => (asked.push([x.view, x.only || null, x.tab || null]), '<p>day</p>'), addressOf: () => '127.0.0.1' })
  const addr = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  try {
    const base = `http://127.0.0.1:${addr.port}`
    for (const p of ['/day?tab=evening', '/day?tab=morning', '/day', '/day?tab=fortnight', '/?only=today']) assert.strictEqual((await fetch(`${base}${p}`)).status, 200, p)
    assert.strictEqual((await fetch(`${base}/_day`, { redirect: 'manual' })).headers.get('location'), './?only=today')
    assert.deepStrictEqual(asked, [['day', null, 'evening'], ['day', null, 'morning'], ['day', null, null], ['day', null, null], ['home', 'today', null]])
  } finally {
    await new Promise((r) => server.close(r))
  }
})

// ── phase 7: System and every state ─────────────────────────────────────────
//
// Each state the States board defines, drawn from a fixture, each asserting
// the thing that is absent is never drawn as empty or zero; each accusing
// state is paired with a stays-silent case (negative-checks.md, rule 3).

const states = require('../src/hub/views/states.js')
const H = 60 * MIN
const at = (h, m) => new Date(2026, 11, 21, h, m).toISOString()
const LIMITS7 = { state: 'ok', at: ago(2 * MIN), fiveHour: { state: 'ok', pct: 38, resetsAt: at(13, 40) }, sevenDay: { state: 'ok', pct: 61, resetsAt: at(15, 0) } }
const FAILED = { ok: false, at: at(10, 40), ageMs: 20 * MIN, version: '5.9.0', drill: null, stub: false, scheduled: true, need: true, failure: { expected: 'working', why: 'not within 60s' } }
const PASSED7 = { ok: true, at: at(8, 12), ageMs: 3 * H, version: '5.9.0', drill: null, stub: false, scheduled: true, need: false, failure: null }

/** A read board with two projects and nothing needing anyone. */
function quietModel(extra = {}) {
  return {
    ok: true,
    readAt: ago(2000),
    groups: { needsYou: [], running: [], inProgress: [], parked: [], done: [], backlog: [] },
    projects: [{ name: 'alpha', repo: '/alpha', rows: [] }, { name: 'docs', repo: '/docs', rows: [] }],
    cannotTell: [],
    agents: [],
    hosts: { alpha: { running: true, maxSessions: 3, sessions: {} }, docs: { running: false, maxSessions: null, sessions: {} } },
    limits: LIMITS7,
    canary: PASSED7,
    machine: { id: 'm-here', label: 'studio-mac' },
    ...extra,
  }
}
const sys = (m, opts = {}) => renderHubPage(m, { view: 'system', now: NOW, ...opts })
const card = (html, name) => {
  const at0 = html.indexOf(`data-sys="${name}"`)
  assert.ok(at0 > 0, `the ${name} card is drawn`)
  return html.slice(at0, html.indexOf('</section>', at0))
}

test('system, self-test failed: what it waited for, the steps it reached, the status line, and Run again where the hub runs it', () => {
  const m = quietModel({ canary: FAILED, system: { canRun: true, schedule: { everyMs: 2 * H }, history: [{ ok: false, at: at(10, 40) }, { ok: true, at: at(8, 12) }] } })
  const t = card(sys(m), 'test')
  assert.match(t, /<span class="chip wait">failed 10:40<\/span>/)
  assert.match(t, /The last self-test failed on 5\.9\.0\./)
  assert.match(t, /It waited for “working”: not within 60s\./)
  assert.match(t, /✓ queued\n✖ working\n {4}not within 60s\n– phase 1 committed {3}\(not reached\)/, 'each step before it passed, the rest not reached')
  assert.match(t, /<pre>skitterspec canary status<\/pre>/)
  assert.match(t, /<form method="post" action="_canary"[^>]*><button class="btn pri" type="submit">Run the self-test again<\/button>/)
  assert.match(t, /<dt>Last passed<\/dt><dd>08:12<\/dd><dt>Runs<\/dt><dd>Every 2h, as hub\.canary\.every asks<\/dd><dt>History<\/dt><dd>10:40 failed · 08:12 passed<\/dd>/)
})

test('system, self-test: no runner means the command to copy, never a button; none run is not run, never passed or failed', () => {
  const noRunner = card(sys(quietModel({ canary: FAILED, system: { canRun: false, schedule: { everyMs: null } } })), 'test')
  assert.doesNotMatch(noRunner, /action="_canary"/)
  assert.match(noRunner, /<pre>skitterspec canary run<\/pre>/)
  assert.match(noRunner, /Only when asked: no project sets hub\.canary\.every/)
  const none = card(sys(quietModel({ canary: null })), 'test')
  assert.match(none, /<span class="chip unk">not run<\/span>/)
  assert.doesNotMatch(none, /passed|failed/)
  assert.match(none, /<pre>skitterspec canary run<\/pre>/)
  // A drill's failure is its own, so no step list is guessed for it.
  assert.doesNotMatch(card(sys(quietModel({ canary: { ...FAILED, drill: 'stall' } })), 'test'), /data-canary-steps/)
})

test('stays silent: a passed self-test draws no failure, no steps and no status command', () => {
  const t = card(sys(quietModel()), 'test')
  assert.match(t, /<span class="chip done">passed 08:12<\/span>/)
  assert.doesNotMatch(t, /failed|data-canary-steps|canary status/)
})

test('system, limits: each window with its reset; one nobody can read is a dashed, empty bar and cannot tell, never 0%', () => {
  const ok = card(sys(quietModel()), 'limits')
  assert.match(ok, /5h window<\/span><span class="sm"><strong>38%<\/strong> used · resets 13:40<\/span><\/div><span class="bar wide"><i style="width:38%"><\/i><\/span>/)
  assert.match(ok, /7d window<\/span><span class="sm"><strong>61%<\/strong> used · resets 15:00<\/span><\/div><span class="bar wide hot">/)
  assert.doesNotMatch(ok, /cannot tell/i, 'read limits say nothing is missing')
  const stale = card(sys(quietModel({ limits: { state: 'stale', at: at(9, 50), why: 'the last reading is over 2 hours old' } })), 'limits')
  assert.match(stale, /5h window<\/span><span class="sm">Cannot tell · last read 09:50<\/span>/)
  assert.match(stale, /<span class="bar wide unk" role="img" aria-label="5h: cannot tell"><i><\/i><\/span>/)
  assert.doesNotMatch(stale, /width:0%|>0%|0% used/, 'never drawn as nothing used')
  const never = card(sys(quietModel({ limits: { state: 'none', why: 'no session in agent mode has reported its limits yet' } })), 'limits')
  assert.match(never, /Cannot tell · never read/)
  assert.doesNotMatch(never, /width:0%|0% used/)
  // A window that reset since the reading is cannot tell for that window alone.
  const reset = card(sys(quietModel({ limits: { ...LIMITS7, fiveHour: { state: 'reset', resetsAt: at(10, 30) } } })), 'limits')
  assert.match(reset, /data-usage="5h" data-cannot-tell/)
  assert.match(reset, /<strong>61%<\/strong> used/)
})

test('system, live feed: each project read and its runner, a project not read as cannot tell, and the real restart command', () => {
  const m = quietModel({ cannotTell: [{ project: 'mobile', reason: 'the VM is off or unreachable' }], hosts: { alpha: { running: true, sessions: {} }, docs: { running: false, sessions: {} } } })
  m.projects.push({ name: 'blind', repo: '/blind', rows: [] })
  const f = card(sys(m, { refreshing: true }), 'feed')
  assert.match(f, /<span class="chip done">live<\/span>/)
  assert.match(f, /<tr data-feed-project="alpha"><th scope="row">alpha<\/th><td>2s ago · reading again<\/td><td>Up<\/td><\/tr>/)
  assert.match(f, /data-feed-project="docs">[^]*?<td><span class="mu">Not started · normal<\/span><\/td>/)
  assert.match(f, /data-feed-project="blind">[^]*?<td><span class="mu">Cannot tell<\/span><\/td>/, 'a project with no host record is not drawn as down')
  assert.match(f, /<tr data-feed-project="mobile" data-cannot-tell><th scope="row">mobile<\/th><td class="mu">Cannot tell · the VM is off or unreachable<\/td><td class="mu">Cannot tell<\/td><\/tr>/)
  assert.match(f, /<pre>skitterspec restart<\/pre>/)
  assert.doesNotMatch(sys(m), /\[YOUR|RESTART COMMAND|START COMMAND/, 'never a placeholder')
})

test('system, machines and access: this machine, one not seen as last read, the LAN password, the relay, the pairing link and the QR code', () => {
  const other = { session: 'v1', state: 'gone', at: at(7, 55), machine: { id: 'm-vm', label: 'win-vm' } }
  const m = quietModel({ agents: [{ session: 's1', state: 'working', at: ago(2000), machine: { id: 'm-here' } }, other], system: { access: { password: false }, relay: { url: 'https://relay.example', status: { state: 'ok', lastPushAt: at(10, 58) } } } })
  const phone = { url: 'http://h:7790/', svg: '<svg x></svg>' }
  const html = sys(m, { phone })
  const mc = card(html, 'machines')
  assert.match(mc, /studio-mac<\/span><span class="sm">This machine · drawing this page<\/span><\/div><span class="sm mu">2 projects · 1 agent working<\/span>/)
  assert.match(mc, /<div class="card unk" data-machine="m-vm">[^]*win-vm<\/span><span class="sm">Not seen since 07:55<\/span>[^]*Shown as last read, not as empty\.[^]*cannot tell which\. Look, do not act\./)
  const ac = card(html, 'access')
  assert.match(ac, /<dt>This machine<\/dt><dd>No login<\/dd><dt>Your private network<\/dt><dd>No login, over the tailnet<\/dd>/)
  assert.match(ac, /<dt>Local network<\/dt><dd>No password set, so no other device on it can log in \(skitterspec hub password sets one\)<\/dd>/)
  assert.match(ac, /<dt>Relay for your phone<\/dt><dd>On · reads state and queues answers · last sent 10:58<\/dd>/)
  assert.match(ac, /<a href="_relay-pair">Pair a device with the relay<\/a>/)
  assert.match(html, /Open on your phone/)
  assert.match(card(sys(quietModel({ system: { access: { password: true }, relay: { url: null, status: null } } })), 'access'), /Password, once per device[^]*Off: no relay is set \(relay\.url\)/)
  assert.match(card(sys(quietModel({ system: { relay: { corrupt: true, why: 'relay.json cannot be read (not JSON)' } } })), 'access'), /Cannot tell: relay\.json cannot be read \(not JSON\)/)
})

test('stays silent: where System was not joined to a source, it draws no row for it rather than a guess', () => {
  const ac = card(sys(quietModel()), 'access')
  assert.doesNotMatch(ac, /Local network|Relay for your phone/, 'no password or relay reading, no row')
  assert.doesNotMatch(card(sys(quietModel()), 'test'), /Last passed|Runs|History/)
  // The relay has no self-test, limits or access of its own: no card at all.
  const relayed = quietModel({ relayMachines: [{ id: 'm1', label: 'Laptop', seenAt: ago(10_000), stale: false }] })
  delete relayed.canary
  delete relayed.limits
  delete relayed.machine
  const html = sys(relayed)
  assert.doesNotMatch(html, /data-sys="test"|data-sys="limits"|data-sys="access"/)
  assert.match(card(html, 'machines'), /<div class="card" data-machine="m1">/)
})

test('systemFacts: the schedule and Run again from the hub\'s own runner, the LAN password, and a relay.json that will not parse as cannot tell', () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const { systemFacts } = require('../src/hub/server.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-sys-'))
  try {
    const runner = { every: () => 2 * H, runNow: () => ({ ran: true }), running: () => false }
    const f = systemFacts({ stateDir: dir, canary: runner })
    assert.deepStrictEqual(f.schedule, { everyMs: 2 * H })
    assert.strictEqual(f.canRun, true)
    assert.deepStrictEqual(f.history, [])
    assert.deepStrictEqual(f.access, { password: false })
    assert.deepStrictEqual(f.relay, { url: null, status: null })
    assert.strictEqual(systemFacts({ stateDir: dir, canary: { ...runner, every: () => null } }).canRun, false, 'no schedule, no button')
    assert.deepStrictEqual(Object.keys(systemFacts({})), [], 'no state, nothing claimed')
    fs.writeFileSync(path.join(dir, 'relay.json'), '{ nope')
    assert.strictEqual(systemFacts({ stateDir: dir }).relay.corrupt, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('run the self-test again: a same-origin POST starts the hub\'s runner and goes back to System; no runner is 405, another origin 403', async () => {
  const http = require('node:http')
  const { createCanaryScheduler } = require('../src/hub/canary.js')
  let runs = 0
  const scheduler = createCanaryScheduler({ every: () => 2 * H, last: () => ({ at: new Date().toISOString() }), run: async () => runs++ })
  const render = async () => '<p>x</p>'
  render.canary = scheduler
  const post = (port, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/_canary', method: 'POST', headers }, (res) => {
        res.resume()
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }))
      })
      req.on('error', reject)
      req.end()
    })
  const server = createHubServer({ render, addressOf: () => '127.0.0.1' })
  const bare = createHubServer({ render: async () => '<p>x</p>', addressOf: () => '127.0.0.1' })
  const a = await startHubServer(server, { port: 0, host: '127.0.0.1' })
  const b = await startHubServer(bare, { port: 0, host: '127.0.0.1' })
  try {
    assert.strictEqual((await post(a.port, { origin: 'http://evil.example' })).status, 403)
    assert.strictEqual(runs, 0)
    assert.deepStrictEqual(await post(a.port), { status: 303, location: '/system' })
    await scheduler.settled()
    assert.strictEqual(runs, 1, 'it ran though the last result is recent: a person asked')
    assert.strictEqual((await post(b.port)).status, 405)
    assert.strictEqual(require('../src/hub/server.js').routeFor('/_canary').kind, 'method', 'a GET never runs it')
    const off = createCanaryScheduler({ every: () => null, last: () => null, run: async () => runs++ })
    assert.strictEqual(off.runNow().ran, false, 'no schedule, nothing runs unasked by config')
  } finally {
    await new Promise((r) => server.close(r))
    await new Promise((r) => bare.close(r))
  }
})

test('state, proven empty: nothing needs you, what was read and when, who is working, and that you can close it', () => {
  const m = quietModel({ agents: [{ session: 's1', state: 'working', at: ago(2000) }], hosts: { alpha: { running: true, sessions: { x: { state: 'queued' } } } } })
  const q = mainOf(renderHubPage(m, { now: NOW }))
  assert.match(q, /<section class="state" data-proven-empty><h2>Nothing needs you\.<\/h2><p class="mu">2 projects read at 10:59\.<\/p><p class="mu" data-proven>1 agent is working and 1 is queued\. Self-test passed 08:12\. You can close this\.<\/p>/)
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<title>Hub<\/title>/, 'no count, and no 0')
  assert.doesNotMatch(html, /<span class="n">0/)
})

test('stays silent: an empty queue with the heartbeats unread is not proven, so it never says you can close it', () => {
  const q = mainOf(renderHubPage(quietModel({ agentsUnreadable: 'EACCES' }), { now: NOW }))
  assert.match(q, /Nothing needs you\./)
  assert.doesNotMatch(q, /You can close this|agents? (is|are) working/)
})

test('state, Running proven empty: no agent working and nothing queued, proven for the projects read; stays silent with one unread', () => {
  const html = mainOf(running(quietModel()))
  assert.match(html, /<section class="state" data-proven-empty><h2>No agents are working, and nothing is queued\.<\/h2><p class="mu">Proven for 2 projects, read 2s ago\./)
  assert.match(html, /<a class="btn" href="waiting">See what is ready to start<\/a>/)
  assert.doesNotMatch(html, /Nothing is working\./, 'one answer, not three empty groups')
  const unread = mainOf(running(quietModel({ cannotTell: [{ project: 'mobile', reason: 'off' }] })))
  assert.doesNotMatch(unread, /data-proven-empty/, 'a project not read may hold a running agent')
})

test('state, first read after a restart: the page says it is reading, counts nothing, and its rows arrive once the read is in', async () => {
  const { hubRenderer } = require('../src/hub/server.js')
  let release
  const board = new Promise((r) => (release = r))
  const run = async (args) => (args[0] === 'status' ? board : { ok: true, data: { ideas: [] } })
  const render = hubRenderer({ run, boardGraceMs: 10 })
  let told = 0
  render.onBoard = () => told++
  const first = await render({ view: 'needs' })
  assert.match(first, /data-board="reading"><h2>Reading every project<\/h2>/)
  assert.match(first, /Nothing is counted yet, so nothing here says 0\./)
  assert.match(first, /<title>\? Hub<\/title>/, 'the count is not known')
  assert.match(first, /Needs you <span class="n">\?<\/span>/)
  assert.match(first, /Reading every project<\/a>|<span class="dot unk"><\/span>Reading every project/, 'the strip says so too')
  assert.doesNotMatch(first, /Nothing needs you|Board not read|could not be read|<span class="n">0/, 'reading is neither empty nor failed')
  assert.match(await render({ view: 'running' }), /data-board="reading"/)
  assert.doesNotMatch(await render({ view: 'running' }), /Nothing is working\./, 'no empty group under it')
  release({ ok: true, data: { groups: { needsYou: [{ project: 'alpha', repo: '/alpha', spec: 'feat-x', verb: 'verdict', type: 'review', sentence: 's' }] }, cannotTell: [] } })
  await new Promise((r) => setImmediate(r))
  assert.strictEqual(told, 1, 'the live pages are told once the read is in')
  const next = await render({ view: 'needs' })
  assert.doesNotMatch(next, /data-board="reading"/)
  assert.match(next, /<title>\(1\) Hub<\/title>/)
})

test('state, lost feed: every hub page carries the banner hidden, with the real restart and start commands, and says its read time with scripts off', () => {
  const html = renderHubPage(quietModel({ readAt: new Date(2026, 11, 21, 10, 58, 12).toISOString() }), { now: NOW })
  assert.match(html, /<div class="feed stack g8" data-feed-banner data-restart="skitterspec restart" data-start="skitterspec up" role="status" hidden>/)
  assert.match(html, /What you see was last read at <span data-feed-at>10:58:12<\/span>\. Reconnecting…/)
  assert.match(html, /<div class="stack g4" data-feed-restart hidden><p class="sm13">Still no feed\. Restart the services:<\/p><\/div>/)
  assert.match(html, /<noscript><p class="say unk" data-noscript>This page does not update itself here\. It was read at 10:58:12\. <a href="\.\/">Read again<\/a><\/p><\/noscript>/)
  // Outside the live sections, so a swap never hides it again.
  assert.ok(html.indexOf('data-feed-banner') < html.indexOf('<main '))
  assert.ok(html.indexOf('data-feed-banner') > html.indexOf('</header>'))
})

test('state, one project unreadable: what was found and that there may be more, a dashed row, and N+ on the tab', () => {
  const m = quietModel({ cannotTell: [{ project: 'mobile', reason: 'the VM is off or unreachable' }] })
  const r = row('alpha', 'feat-x', 'needsYou', { type: 'review', verb: 'verdict' })
  m.groups.needsYou = [r]
  m.projects[0].rows = [r]
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /1 needs you, and mobile cannot be read, so there may be more/)
  assert.match(html, /<section class="state unk" style="max-width:560px" data-cannot-tell="mobile"><h2>mobile could not be read<\/h2>[^]*<span class="chip unk">cannot tell<\/span> Nothing from it is counted, and none of it is drawn as empty\./)
  assert.match(html, /<title>\(1\+\) Hub<\/title>/)
  assert.match(html, /data-key="1">Needs you <span class="n">1\+<\/span>/)
  // Nothing found is still not nothing: 0+ on the tab, never a bare 0 or no count.
  m.groups.needsYou = []
  const none = renderHubPage(m, { now: NOW })
  assert.match(none, /<title>\(0\+\) Hub<\/title>/)
  assert.doesNotMatch(none, /Nothing needs you|You can close this/)
})

test('stays silent: every project read draws no plus, no dashed row and no "may be more"', () => {
  const m = quietModel()
  const r = row('alpha', 'feat-x', 'needsYou', { type: 'review', verb: 'verdict' })
  m.groups.needsYou = [r]
  const html = renderHubPage(m, { now: NOW })
  assert.match(html, /<title>\(1\) Hub<\/title>/)
  assert.doesNotMatch(html, /\d\+\)? Hub|may be more|data-cannot-tell/)
})

test('state, board unreadable: one banner on every view, no empty groups, and ? for the count', () => {
  const m = { ok: false, reason: 'skitterspec status --board --all-projects --json exited 1', readAt: NOW.toISOString(), groups: { needsYou: [], running: [], inProgress: [], parked: [], done: [], backlog: [] }, projects: [], cannotTell: [], agents: [] }
  for (const view of ['needs', 'running', 'waiting']) {
    const html = renderHubPage(m, { view, now: NOW })
    const main = mainOf(html)
    assert.strictEqual((main.match(/data-board="unread"/g) || []).length, 1, `${view}: one banner`)
    assert.match(main, /<h2>The board could not be read<\/h2><p class="mu">Skitterspec status --board --all-projects --json exited 1\. This says nothing about what is in flight\.<\/p>/)
    assert.match(main, /<pre>skitterspec restart<\/pre>/)
    assert.doesNotMatch(main, /Nothing needs you|Nothing is working|Nothing is parked|No agents are working/, `${view}: no empty group`)
    assert.match(html, /<title>\? Hub<\/title>/)
    assert.match(html, /<span class="n">\?<\/span>/)
  }
  // Running drawn beside an agent's panel keeps the panel, and still one banner.
  const panel = mainOf(renderHubPage(m, { view: 'running', now: NOW, agentPanel: { html: '<aside>p</aside>', key: 'a/b' } }))
  assert.strictEqual((panel.match(/data-board="unread"/g) || []).length, 1)
  assert.doesNotMatch(panel, /Nothing is working/)
})

test('stays silent: a read board draws no board banner on any view', () => {
  for (const view of ['needs', 'running', 'waiting', 'system']) assert.doesNotMatch(renderHubPage(quietModel(), { view, now: NOW }), /data-board=/, view)
})

test('state, through the relay with the laptop asleep: its rows greyed as last read, and an answer queued until it is back', () => {
  const { renderRelayPage } = require('../../relay/src/render.js')
  const seen = new Date(NOW.getTime() - 20 * MIN).toISOString()
  const snap = {
    machine: { id: 'm-mac', label: 'studio-mac' },
    receivedAt: seen,
    model: { ok: true, readAt: seen, groups: { needsYou: [{ project: 'docs', spec: 'chore-ci-cache', type: 'review', verb: 'verdict', sentence: 's', text: '', verdicts: ['commit'] }] }, cannotTell: [] },
  }
  const write = { machine: 'm-mac', project: 'docs', spec: 'chore-ci-cache', kind: 'verdict', payload: { verdict: 'commit' }, at: new Date(2026, 11, 21, 10, 50).toISOString(), outcome: null }
  const html = renderRelayPage({ snapshots: [snap], writes: [write], now: NOW, view: 'needs', row: 'docs/chore-ci-cache' })
  assert.match(html, /<p class="say wait" data-away="m-mac">studio-mac has not been seen since 10:40: off, asleep or unreachable, the relay cannot tell which\. Its rows are shown greyed, as last read\. Answers you give now are queued and deliver when it is back\. 1 answer is queued for it\.<\/p>/)
  assert.match(html, /class="row[^"]*\bstale\b/)
  assert.match(html, /<section class="state" data-queued><h2>Commit is queued<\/h2><p class="mu">Queued at 10:50\. It delivers when studio-mac is back/)
  assert.match(card(renderRelayPage({ snapshots: [snap], writes: [write], now: NOW, view: 'system' }), 'machines'), /studio-mac[^]*Not seen since 10:40[^]*1 answer is queued for it and deliver when it is back\./)
})

test('stays silent: a relay machine within its heartbeats draws no away banner and no queued count', () => {
  const { renderRelayPage } = require('../../relay/src/render.js')
  const seen = new Date(NOW.getTime() - 10_000).toISOString()
  const snap = { machine: { id: 'm-mac', label: 'studio-mac' }, receivedAt: seen, model: { ok: true, readAt: seen, groups: { needsYou: [] }, cannotTell: [] } }
  const html = renderRelayPage({ snapshots: [snap], now: NOW, view: 'needs' })
  assert.doesNotMatch(html, /data-away|is queued|not been seen/)
  assert.strictEqual(states.awayHtml({ relayMachines: [] }), '')
})

// ---- the phone (phase 9, the P-* boards) ------------------------------------

const fsP = require('node:fs')
const CSS = fsP.readFileSync(require('node:path').join(__dirname, '..', 'assets', 'hub', 'hub.css'), 'utf8')

/** The body of every `@media (max-width: 760px)` block, matched by braces. */
function phoneRules(css) {
  const out = []
  const re = /@media \(max-width: 760px\)\s*\{/g
  let m
  while ((m = re.exec(css))) {
    let depth = 1
    let i = re.lastIndex
    for (; i < css.length && depth; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0
    out.push(css.slice(re.lastIndex, i - 1))
  }
  return out.join('\n')
}
const PHONE = phoneRules(CSS)
/** The largest `min-height` any rule naming `selector` gives it. */
const minHeight = (selector) => {
  const all = [...PHONE.matchAll(/([^{}]+)\{([^{}]*)\}/g), ...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((b) => b[1].split(',').map((x) => x.trim()).includes(selector))
    .map((b) => Number((b[2].match(/min-height\s*:\s*(\d+)px/) || [])[1] || 0))
  return Math.max(0, ...all)
}
/** No inline width a 375px screen with its 16px gutters could not hold. */
const fitsPhone = (html, where) => {
  for (const m of html.matchAll(/style="([^"]*)"/g)) {
    for (const w of m[1].matchAll(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+)px/g)) assert.ok(Number(w[1]) <= 343, `${where}: an inline width of ${w[1]}px fits a 375px screen`)
  }
}

test('phone, stylesheet: one column, the open item alone, cards for Running, one step a screen, and no fixed width over 375px', () => {
  assert.ok(PHONE.length > 0)
  for (const m of PHONE.matchAll(/(?:^|[;{\s])((?:min-|max-)?width|flex-basis)\s*:\s*(\d+)px/g)) assert.ok(Number(m[2]) <= 375, `a phone rule's ${m[1]} of ${m[2]}px fits a 375px screen`)
  for (const m of PHONE.matchAll(/grid-template-columns\s*:\s*([^;}]+)/g)) for (const px of m[1].matchAll(/(\d+)px/g)) assert.ok(Number(px[1]) <= 375, `a phone grid column of ${px[1]}px fits`)
  assert.match(PHONE, /\.app \{ grid-template-columns:minmax\(0,1fr\)!important \}/, 'one column')
  assert.match(PHONE, /\.app\.open \.nl, \.app:not\(\.open\) \.rd \{ display:none \}/, 'the queue, or the item opened from it, never both')
  assert.match(PHONE, /\.app\.nv > \.rail \{ display:none \}/, 'Needs you is the queue: Running is its own tab')
  assert.match(PHONE, /\.rt tbody tr \{ display:flex;flex-direction:column;[^}]*border:1px solid var\(--line\);border-radius:8px/, 'Running: one card per agent, not a wide table')
  assert.match(PHONE, /\.rt thead \{ display:none \}/)
  assert.match(PHONE, /\.hands \.stp\.later \{ display:none \}/, 'manual steps: one per screen')
  assert.match(PHONE, /\.sys \.scroll, \.day \.scroll \{ overflow-x:auto;max-width:100% \}/, 'a wide table scrolls in its own box')
  for (const target of ['.hub .btn', '.hub a.btn', '.hub .top a.qa', '.hub a.back', '.hub .b', '.hub .tabbar a', '.hub .pf .chip', '.sheet .opt.sm', '.top .strip1']) {
    assert.ok(minHeight(target) >= 44, `${target} is at least 44px tall on a phone`)
  }
})

test('phone stays silent: the wide screen keeps its columns, the rail and every step, and hides the phone-only links', () => {
  const wide = CSS.split(/@media not all and \(max-width: 760px\)/).slice(1).join('\n')
  assert.match(wide, /\.only-narrow \{ display:none!important \}/)
  const outside = CSS.replace(/@media \(max-width: 760px\)\s*\{[\s\S]*?\n\}/g, '')
  assert.doesNotMatch(outside, /\.hands \.stp\.later \{ display:none/, 'a desk sees every step')
  assert.doesNotMatch(outside, /\.app\.nv > \.rail \{ display:none/, 'a desk keeps the running rail')
})

test('phone, every view: the tab bar, Start work and New idea on their own line, and no inline width a phone cannot hold', () => {
  const pages = {
    needs: renderHubPage(model(), { now: NOW }),
    running: running(),
    waiting: renderHubPage(waitingModel(), { view: 'waiting', now: NOW }),
    day: renderHubPage(dayModel(), { view: 'day', tab: 'morning', now: MORNING }),
    system: sys(quietModel()),
    spec: specPage(model(), 'alpha/feat-wishlist'),
  }
  for (const [view, html] of Object.entries(pages)) {
    assert.match(html, /<nav class="tabbar" aria-label="Views" data-live="tabs">/, `${view}: the four views at the foot`)
    const qk = (/<nav class="qk f only-narrow" aria-label="New work">(.*?)<\/nav>/.exec(html) || [])[1]
    assert.ok(qk, `${view}: Start work and New idea are reachable on a phone`)
    assert.match(qk, /<a class="qa" href="[^"]*panel=start">Start work<\/a><a class="qa" href="[^"]*panel=idea">New idea<\/a>/, view)
    assert.doesNotMatch(qk, /data-key/, `${view}: the keys stay on the wide buttons`)
    assert.ok(html.indexOf('data-key="s"') < html.indexOf('class="qk'), `${view}: the wide buttons come first, so s and i find them`)
    fitsPhone(html, view)
  }
})

test('phone, Needs you: the open item says where it is in the queue on its way back', () => {
  const m = model()
  const r = row('alpha', 'feat-ask', 'needsYou', { verb: 'answer', type: 'question', sentence: 'A question waits.' })
  const r2 = row('alpha', 'feat-two', 'needsYou', { verb: 'answer', type: 'question', sentence: 'Another.' })
  m.groups.needsYou = [r, r2]
  const html = renderHubPage(m, { row: 'alpha/feat-two', now: NOW })
  assert.match(html, /<main class="app nv open"/, 'opened from the queue, the item takes the screen')
  assert.match(html, /<a class="b gh bk only-narrow" href="\.\/">.*?Needs you · 2 of 2<\/a>/)
})

test('phone, Running: each agent is a row of a table in its own scroll box, and its panel has a 44px way back', () => {
  const html = running()
  assert.ok((html.match(/<div class="scroll"><table class="rt">/g) || []).length >= 3, 'each group is a table the phone draws as cards')
  const m = model()
  const a = m.agents[0]
  const panel = ap.renderAgentPage({ project: 'alpha', name: 'SKS 1', agent: a, model: m, now: NOW })
  assert.match(panel, /<a class="back" href="running">← Running<\/a>/)
  assert.match(panel, /<main class="app run open"/)
})

test('phone, manual steps: the open step in full with its result box, the rest folded with a count', () => {
  const { handsHtml } = require('../src/hub/views/needs.js')
  const step = (n, extra = {}) => ({ n, text: `Step ${n}`, where: null, scripts: [], wantsResult: false, result: null, message: null, waitingOn: null, ...extra })
  const r = row('alpha', 'feat-steps', 'needsYou', { url: 'http://x/', stepGuide: { phase: { n: 2, title: 'Hooks' }, spec: 'feat-steps', steps: [step(1), step(2, { wantsResult: true, result: 'a 200' }), step(3), step(4)], entries: [{ phase: 2, step: 1, script: 0, kind: 'done', at: ago(MIN) }] } })
  const html = handsHtml(r, { now: NOW })
  assert.match(html, /<li class="stp"><span class="num ok"/, 'a done step stays, one line')
  assert.match(html, /<li class="stp"><span class="num cur">2<\/span><div class="card grow cur">.*?<textarea class="ta mono"/s, 'the open one, with its result box')
  assert.strictEqual((html.match(/<li class="stp later">/g) || []).length, 2, 'the two after it fold on a phone')
  assert.match(html, /<p class="sm13 mu only-narrow" data-later>2 more steps after this one\.<\/p>/)
})

test('phone stays silent: the last open step folds nothing and counts nothing after it', () => {
  const { handsHtml } = require('../src/hub/views/needs.js')
  const step = (n) => ({ n, text: `Step ${n}`, where: null, scripts: [], wantsResult: false, result: null, message: null, waitingOn: null })
  const r = row('alpha', 'feat-steps', 'needsYou', { stepGuide: { phase: { n: 2 }, spec: 'feat-steps', steps: [step(1), step(2)], entries: [{ phase: 2, step: 1, script: 0, kind: 'done', at: ago(MIN) }] } })
  const html = handsHtml(r, { now: NOW })
  assert.doesNotMatch(html, /stp later|data-later/)
})
