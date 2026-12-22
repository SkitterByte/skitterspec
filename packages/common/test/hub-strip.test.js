'use strict'

/**
 * The strip and the frame around every hub screen (feat-hub-control-surface
 * phase 1): how fresh the data is, the last self-test, both plan-limit
 * windows, each machine, then the four views, the phone's tab bar and the
 * keyboard. A missing reading is "cannot tell", never 0% or a blank.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')

const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')
const frame = require('../src/hub/views/frame.js')

const NOW = new Date(2026, 11, 21, 10, 0, 0)
const at = (ms) => new Date(NOW.getTime() + ms).toISOString()
const MIN = 60_000
const HOUR = 60 * MIN

const r = (project, spec, verb, extra = {}) => ({ project, repo: `/${project}`, spec, verb, command: null, text: '', sentence: 's', ...extra })
const BOARD = {
  ok: true,
  data: {
    groups: {
      needsYou: [r('alpha', 'feat-review', 'verdict', { type: 'review' })],
      running: [r('beta', 'feat-build', 'building')],
      parked: [r('alpha', 'feat-parked', 'parked')],
      done: [r('alpha', 'bug-fixed', 'done')],
      backlog: [r('beta', 'feat-later', 'start')],
    },
    cannotTell: [],
  },
}

const LIMITS = { state: 'ok', at: at(-2 * MIN), fiveHour: { state: 'ok', pct: 38, resetsAt: at(3 * HOUR + 40 * MIN) }, sevenDay: { state: 'ok', pct: 45, resetsAt: at(3 * 24 * HOUR) } }
const PASSED = { ok: true, at: at(-2 * HOUR), ageMs: 2 * HOUR, version: '5.9.0', need: false }

/** A healthy model read `ago` ms before NOW. */
function model({ ago = 2000, limits = LIMITS, canary = PASSED, machine = { id: 'm-here', label: 'studio-mac' }, agents = [] } = {}) {
  const m = buildModel({ board: BOARD, now: new Date(NOW.getTime() - ago) })
  if (limits !== undefined) m.limits = limits
  m.canary = canary
  m.machine = machine
  m.agents = agents
  return m
}

const part = (parts, key) => parts.find((p) => p.key === key)
const strip = (html) => /<div class="strip f fw" role="group" aria-label="Status">([\s\S]*?)<\/div><a class="vit strip1"/.exec(html)[1]

// --- fresh ---------------------------------------------------------------------------

test('fresh: the read, a passed self-test, both bars with their resets, and this machine', () => {
  const parts = frame.stripParts(model(), { now: NOW })
  assert.deepStrictEqual(part(parts, 'data'), { key: 'data', level: 'ok', text: 'Live · read 2s ago', title: 'Read at 09:59' })
  assert.strictEqual(part(parts, 'test').level, 'ok')
  assert.strictEqual(part(parts, 'test').text, 'Self-test passed 08:00')
  assert.strictEqual(part(parts, '5h').pct, 38)
  assert.strictEqual(part(parts, '7d').level, 'ok')
  const html = frame.stripHtml(model(), { now: NOW })
  assert.match(html, /5h <strong>38%<\/strong><span class="bar"><i style="width:38%"><\/i><\/span>resets 13:40/)
  assert.match(html, /7d <strong>45%<\/strong><span class="bar"><i style="width:45%"><\/i><\/span>resets Thu 10:00/)
  assert.match(html, /<span class="dot ok"><\/span>studio-mac<\/a>/)
  assert.doesNotMatch(html, /cannot tell|chip unk|dot unk/, 'nothing is missing, so nothing says so')
  assert.deepStrictEqual(frame.stripLine(model(), { now: NOW }), { level: 'ok', text: 'All well · read 2s ago' })
})

test('a limit past the amber step is a hot bar, and the phone line says it', () => {
  const hot = model({ limits: { ...LIMITS, sevenDay: { state: 'ok', pct: 61, resetsAt: at(HOUR) } } })
  assert.match(frame.stripHtml(hot, { now: NOW }), /7d <strong>61%<\/strong><span class="bar hot"><i style="width:61%"><\/i><\/span>resets 11:00/)
  assert.deepStrictEqual(frame.stripLine(hot, { now: NOW }), { level: 'wait', text: 'The 7d limit is at 61%' })
})

// --- stale ---------------------------------------------------------------------------

test('stale: a read minutes old is amber and says its age; a read under way says so', () => {
  const old = model({ ago: 10 * MIN })
  const parts = frame.stripParts(old, { now: NOW })
  assert.deepStrictEqual([part(parts, 'data').level, part(parts, 'data').text], ['wait', 'Read 10m ago'])
  assert.strictEqual(frame.stripParts(old, { now: NOW, refreshing: true })[0].text, 'Read 10m ago · reading again')
  assert.deepStrictEqual(frame.stripLine(old, { now: NOW }), { level: 'wait', text: 'Read 10m ago' }, 'the phone line says it')
  assert.strictEqual(frame.stripParts(model(), { now: NOW, refreshing: true })[0].text, 'Live · read 2s ago · reading again')
})

test('a board that could not be read is the strip\'s first worry, never "live"', () => {
  const m = buildModel({ board: { ok: false, reason: 'status --board exited 1' }, now: NOW })
  const d = frame.stripParts(m, { now: NOW })[0]
  assert.strictEqual(d.level, 'needs')
  assert.strictEqual(d.text, 'Board not read')
  assert.match(d.title, /status --board exited 1/)
  assert.strictEqual(frame.stripLine(m, { now: NOW }).text, 'Board not read')
})

// --- cannot tell ---------------------------------------------------------------------

test('cannot-tell limits are a dashed chip that says why, never a 0% bar or a blank', () => {
  const cases = [
    ['joined as nothing', null, /5h: cannot tell — no usage reading/],
    ['no reading', { state: 'none', why: 'no session in agent mode has reported its limits yet' }, /Plan limits: cannot tell — no session in agent mode has reported its limits yet\./],
    ['stale', { state: 'stale', at: at(-3 * HOUR), why: 'the last reading is over 2 hours old' }, /the last reading is over 2 hours old\. Last read 07:00\./],
    ['unreadable', { state: 'unreadable', why: 'the usage folder could not be read (EACCES)' }, /could not be read \(EACCES\)/],
  ]
  for (const [name, limits, why] of cases) {
    const m = model()
    m.limits = limits
    const html = strip(frame.stripHtml(m, { now: NOW }))
    const chips = [...html.matchAll(/<a class="chip unk" href="system" title="([^"]*)">([^<]*)<\/a>/g)]
    assert.deepStrictEqual(chips.map((c) => c[2]), ['5h cannot tell', '7d cannot tell'], `${name}: both windows`)
    assert.match(chips[0][1], why, `${name}: the chip says why`)
    assert.doesNotMatch(html, /class="bar|\d+%/, `${name}: no bar and no percentage`)
  }
})

test('stays silent: a page with no source of limits, self-test or machine (the relay) draws none of them, and accuses nothing', () => {
  const m = buildModel({ board: BOARD, now: new Date(NOW.getTime() - 2000) })
  const parts = frame.stripParts(m, { now: NOW })
  assert.deepStrictEqual(parts.map((p) => p.key), ['data'])
  assert.doesNotMatch(frame.stripHtml(m, { now: NOW }), /cannot tell|not run|not seen/)
})

test('a window that reset since its reading is cannot tell; the other still shows its bar', () => {
  const m = model({ limits: { ...LIMITS, fiveHour: { state: 'reset', resetsAt: at(-MIN) } } })
  const html = strip(frame.stripHtml(m, { now: NOW }))
  assert.match(html, /title="5h: cannot tell — reset at 09:59, no reading since">5h cannot tell</)
  assert.match(html, /7d <strong>45%<\/strong>/)
  assert.doesNotMatch(html, /5h <strong>/)
})

test('stays silent: a real 0% is a bar at 0, not a cannot-tell', () => {
  const m = model({ limits: { ...LIMITS, fiveHour: { state: 'ok', pct: 0, resetsAt: null } } })
  const html = strip(frame.stripHtml(m, { now: NOW }))
  assert.match(html, /5h <strong>0%<\/strong><span class="bar"><i style="width:0%"><\/i><\/span><\/span>/, 'a reading of nothing used, with no reset to name')
  assert.doesNotMatch(html, /5h cannot tell/)
})

// --- the self-test -------------------------------------------------------------------

test('a failed self-test is named, and is the phone line\'s worry', () => {
  const failed = model({ canary: { ok: false, at: at(-HOUR), ageMs: HOUR, version: '5.9.0', need: true, failure: { expected: 'phase 1 committed', why: 'not within 900s' } } })
  const t = part(frame.stripParts(failed, { now: NOW }), 'test')
  assert.deepStrictEqual([t.level, t.text], ['needs', 'Self-test failed 09:00'])
  assert.match(t.title, /FAILED 1h ago on 5\.9\.0: expected phase 1 committed \(not within 900s\)/)
  assert.deepStrictEqual(frame.stripLine(failed, { now: NOW }), { level: 'needs', text: 'Self-test failed 09:00' })
})

test('a self-test never run says so in words, as cannot-tell, not as failed', () => {
  const t = part(frame.stripParts(model({ canary: null }), { now: NOW }), 'test')
  assert.deepStrictEqual([t.level, t.text], ['unk', 'Self-test not run'])
})

// --- machines ------------------------------------------------------------------------

const agent = (name, state, machine, ago) => ({ name, session: name, state, at: at(-ago), ageMs: ago, machine })

test('an unseen machine is drawn as last read, with when it was last seen, never dropped', () => {
  const vm2 = { id: 'm-vm', label: 'win-vm' }
  const m = model({ agents: [agent('SKS 1', 'gone', vm2, 2 * HOUR + 5 * MIN), agent('SKS 2', 'gone', vm2, 3 * HOUR)] })
  const ms = frame.machinesOf(m)
  assert.deepStrictEqual(ms.map((x) => [x.label, x.seen]), [['studio-mac', true], ['win-vm', false]])
  const html = frame.stripHtml(m, { now: NOW })
  assert.match(html, /<span class="dot unk"><\/span>win-vm · not seen since 07:55<\/a>/)
  assert.deepStrictEqual(frame.stripLine(m, { now: NOW }), { level: 'unk', text: 'win-vm · not seen since 07:55' })
})

test('stays silent: a machine with a live agent is seen, and this machine\'s own agents add no second entry', () => {
  const vm2 = { id: 'm-vm', label: 'win-vm' }
  const here = { id: 'm-here', label: 'studio-mac' }
  const m = model({ agents: [agent('SKS 1', 'working', vm2, MIN), agent('SKS 2', 'gone', vm2, HOUR), agent('SKS 3', 'gone', here, HOUR)] })
  assert.deepStrictEqual(frame.machinesOf(m).map((x) => [x.label, x.seen]), [['studio-mac', true], ['win-vm', true]])
  assert.doesNotMatch(frame.stripHtml(m, { now: NOW }), /not seen/)
})

test('stays silent: with no id of its own, the hub draws no other machine from a beat', () => {
  const m = model({ machine: { id: null, label: 'mbp' }, agents: [agent('SKS 1', 'gone', { id: 'm-x', label: 'x' }, HOUR)] })
  assert.deepStrictEqual(frame.machinesOf(m).map((x) => x.label), ['mbp'], 'nothing says that beat came from another machine')
})

// --- on every screen -----------------------------------------------------------------

test('every view carries the strip, the four views and the tab bar; the tab title keeps the count', () => {
  for (const view of ['needs', 'running', 'waiting', 'day', 'system', 'spec']) {
    const html = renderHubPage(model(), { view, row: view === 'spec' ? 'beta/feat-build' : null, now: NOW })
    assert.match(html, /<header class="top" data-live="sb" data-title="\(1\) Hub"/, `${view}: the header`)
    assert.match(html, /aria-label="Status"/, `${view}: the strip`)
    assert.match(html, /<nav class="nav views" aria-label="Views">/, `${view}: the nav`)
    assert.match(html, /<nav class="tabbar" aria-label="Views" data-live="tabs">.*Needs you <span class="n">1<\/span>/s, `${view}: the tab bar with the count`)
    assert.match(html, /data-key="i">New idea .*data-key="s">Start work /s, `${view}: the two buttons`)
    assert.match(html, /<title>\(1\) Hub<\/title>/, `${view}: the tab title`)
    assert.match(html, /<base href="\/">/, `${view}: links resolve from the root, whatever the path`)
  }
})

test('each view is marked current in the nav; System and a spec mark none', () => {
  const on = (html) => (/<nav class="nav views"[^>]*>.*?<a class="on" aria-current="page" href="[^"]*" data-key="(\d)">/s.exec(html) || [])[1] || null
  assert.strictEqual(on(renderHubPage(model(), { now: NOW })), '1')
  assert.strictEqual(on(renderHubPage(model(), { view: 'running', now: NOW })), '2')
  assert.strictEqual(on(renderHubPage(model(), { only: 'parked', now: NOW })), '3', '?only=parked is Waiting')
  assert.strictEqual(on(renderHubPage(model(), { only: 'today', now: NOW })), '4', '?only=today is Day')
  assert.strictEqual(on(renderHubPage(model(), { view: 'system', now: NOW })), null)
})

test('each placeholder view draws its title and its group\'s content from the home', () => {
  const main = (html) => /<main [^>]*>([\s\S]*?)<\/main>/.exec(html)[1]
  const running = main(renderHubPage(model(), { view: 'running', now: NOW }))
  assert.match(running, /<h1 class="vt">Running<\/h1>/)
  assert.match(running, /feat-build/)
  assert.doesNotMatch(running, /feat-parked|feat-review/)
  const waiting = main(renderHubPage(model(), { view: 'waiting', now: NOW }))
  assert.match(waiting, /<h1 class="vt">Waiting<\/h1>/)
  assert.match(waiting, /feat-parked/)
  assert.match(waiting, /feat-later/, 'not started yet is Waiting\'s too')
  // Start work and New idea are panels over any view now (phase 5); Waiting links both.
  assert.match(waiting, /href="waiting\?panel=start&amp;spec=[^"]*feat-later"|aria-label="Not started"/, 'where Start work lands')
  assert.match(waiting, /href="waiting\?panel=idea"/, 'and New idea')
  const day = main(renderHubPage(model(), { view: 'day', now: NOW }))
  assert.match(day, /bug-fixed/)
  const system = main(renderHubPage(model(), { view: 'system', now: NOW }))
  assert.match(system, /<h1 class="vt">System<\/h1>/)
  assert.match(system, /5h window<\/span><span class="sm"><strong>38%<\/strong> used · resets 13:40/)
  assert.match(system, /Canary: canary passed 2h ago on 5\.9\.0/)
  const spec = main(renderHubPage(model(), { view: 'spec', row: 'beta/feat-build', now: NOW }))
  assert.match(spec, /<h1>feat-build<\/h1>/)
  assert.match(main(renderHubPage(model(), { view: 'spec', row: 'beta/feat-gone', now: NOW })), /feat-gone is not on the board/)
})

test('?row= opens the item in Needs you when it needs you, and its spec when it needs nothing', () => {
  const needs = renderHubPage(model(), { row: 'alpha/feat-review', now: NOW })
  assert.match(needs, /<main class="app nv open" style="grid-template-columns:[^"]*" data-live="main" data-open="spec\/alpha\/feat-review">/)
  assert.match(needs, /<section class="nl q" aria-label="Needs you">/)
  const spec = renderHubPage(model(), { row: 'beta/feat-build', now: NOW })
  assert.match(spec, /<main class="app open spec"[^>]*data-open="spec\/beta\/feat-build">/)
  assert.doesNotMatch(spec, /<section class="nl q"/)
  assert.match(spec, /data-fragment="\.\/_fragment\/spec\/beta\/feat-build\/"/, 'its live sections are its own')
})

test('the project filter narrows every view to one project, and keeps the view', () => {
  const m = model()
  const html = renderHubPage(m, { view: 'running', project: 'beta', now: NOW })
  const pf = /<nav class="pf f fw" aria-label="Projects" data-key="p">(.*?)<\/nav>/s.exec(html)[1]
  assert.match(pf, /<a class="chip" href="running">All projects<\/a>/)
  assert.match(pf, /<a class="chip acc" href="running\?project=beta" aria-current="true">beta<\/a>/)
  assert.match(pf, /<a class="chip" href="running\?project=alpha">alpha<\/a>/)
  assert.match(html, /href="needs\?project=beta" data-key="1">Needs you<\/a>/, 'Needs you under a filter is at /needs: the bare /?project= is an old address')
  const needs = /<main [^>]*>([\s\S]*?)<\/main>/.exec(renderHubPage(m, { project: 'beta', now: NOW }))[1]
  assert.doesNotMatch(needs, /feat-review|id="p-alpha"/, 'alpha is filtered out')
  assert.match(needs, /id="p-beta"/)
  assert.match(renderHubPage(m, { project: 'beta', now: NOW }), /<title>\(1\) Hub<\/title>/, 'the tab still counts every project')
  assert.match(renderHubPage(m, { project: 'nope', now: NOW }), /nope · not on the board/, 'a filter that names nothing says so, and can be taken off')
})

// --- the keyboard --------------------------------------------------------------------

/** Run KEYS_JS against a small fake page; returns what it did. */
function keys(els = {}) {
  let handler = null
  const went = []
  const clicked = []
  const focused = []
  const el = (attrs) => ({ ...attrs, getAttribute: (k) => (attrs.attrs || {})[k] || null, focus() { focused.push(attrs.id) }, click() { clicked.push(attrs.id) }, closest: (sel) => (attrs.closest || {})[sel] || null })
  const document = {
    body: { tagName: 'BODY' },
    activeElement: null,
    addEventListener: (type, fn) => { if (type === 'keydown') handler = fn },
    querySelector: (sel) => (els[sel] ? el(els[sel]) : null),
    querySelectorAll: (sel) => (els[sel] || []).map ? (Array.isArray(els[sel]) ? els[sel].map(el) : []) : [],
  }
  const window = { location: { set href(v) { went.push(v) } } }
  vm.runInNewContext(frame.KEYS_JS, { document, window })
  const press = (key, { target = document.body, mod = {} } = {}) => {
    let prevented = false
    handler({ key, target, preventDefault: () => (prevented = true), ...mod })
    return prevented
  }
  return { press, went, clicked, focused, document }
}

test('keys: 1–4 open the views, s and i the two buttons, p the project filter', () => {
  const k = keys({
    '.top .nav [data-key="2"]': { href: '/running' },
    '.top [data-key="s"]': { href: '/waiting#start' },
    '.top [data-key="i"]': { href: '/waiting#ideas' },
    '[data-key="p"] a': { id: 'all-projects' },
  })
  assert.strictEqual(k.press('2'), true)
  assert.strictEqual(k.press('s'), true)
  assert.strictEqual(k.press('i'), true)
  assert.deepStrictEqual(k.went, ['/running', '/waiting#start', '/waiting#ideas'])
  k.press('p')
  assert.deepStrictEqual(k.focused, ['all-projects'])
})

test('keys: Enter presses the open item\'s primary button, never a verdict or a Stop', () => {
  const verdict = { id: 'commit', closest: { 'form[action*="_forward/"]': {} } }
  const stop = { id: 'stop', name: 'stop' }
  const yes = { id: 'yes' }
  const k = keys({ '#item [data-primary], #item .b.p': [verdict, stop, yes] })
  assert.strictEqual(k.press('Enter'), true)
  assert.deepStrictEqual(k.clicked, ['yes'], 'the first safe one, past the verdict and the Stop')
  const none = keys({ '#item [data-primary], #item .b.p': [verdict, stop] })
  assert.strictEqual(none.press('Enter'), false)
  assert.deepStrictEqual(none.clicked, [], 'nothing destructive has a key')
})

test('keys: stays silent in a field, with a modifier held, and where the page has no target', () => {
  const k = keys({ '.top .nav [data-key="2"]': { href: '/running' }, '#item [data-primary], #item .b.p': [{ id: 'yes' }] })
  assert.strictEqual(k.press('2', { target: { tagName: 'TEXTAREA' } }), false, 'typing a 2 in a reply')
  assert.strictEqual(k.press('2', { target: { tagName: 'INPUT' } }), false)
  assert.strictEqual(k.press('Enter', { target: { tagName: 'INPUT' } }), false, 'Enter in a field submits its own form')
  assert.strictEqual(k.press('2', { mod: { metaKey: true } }), false, 'Cmd+2 is the browser\'s')
  assert.strictEqual(k.press('3'), false, 'no Waiting link drawn, nothing done')
  assert.deepStrictEqual([k.went, k.clicked], [[], []])
})
