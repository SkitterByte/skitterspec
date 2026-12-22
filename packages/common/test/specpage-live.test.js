'use strict'

/**
 * Live pages (feat-hub-live-updates phase 2): the spec page and the hub swap
 * changed sections in place from an event stream. A half-typed answer
 * survives a new question arriving, and a dropped stream is labelled.
 *
 * The client runs against a small fake DOM below: enough tree for the
 * selectors it uses, with `DOMParser` answering from a table of pages built
 * the same way, so no HTML parser is needed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const vm = require('node:vm')

const { LIVE_JS, liveScript } = require('../src/live.js')
const page = require('../src/env/specpage.js')
const ask = require('../src/env/ask.js')
const { watchSidecars, createReviewServer, routeFor } = require('../src/env/serve.js')
const { createForwarder } = require('../src/hub/forward.js')

// ── a fake DOM ─────────────────────────────────────────────────────────────

class Node {
  constructor(tag, attrs = {}, children = [], props = {}) {
    this.tagName = tag.toUpperCase()
    this.attrs = { ...attrs }
    this.children = []
    this.parentNode = null
    this.textContent = ''
    Object.assign(this, props)
    for (const c of children) this.appendChild(c)
  }
  get dataset() {
    const d = {}
    for (const [k, v] of Object.entries(this.attrs)) if (k.startsWith('data-')) d[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v
    return d
  }
  getAttribute(k) {
    return k in this.attrs ? this.attrs[k] : null
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v)
  }
  hasAttribute(k) {
    return k in this.attrs
  }
  removeAttribute(k) {
    delete this.attrs[k]
  }
  get attributes() {
    return Object.entries(this.attrs).map(([name, value]) => ({ name, value }))
  }
  set className(v) {
    this.attrs.class = v
  }
  appendChild(c) {
    c.parentNode = this
    this.children.push(c)
    return c
  }
  insertBefore(c, ref) {
    c.parentNode = this
    const at = ref ? this.children.indexOf(ref) : -1
    if (at < 0) this.children.push(c)
    else this.children.splice(at, 0, c)
    return c
  }
  removeChild(c) {
    this.children.splice(this.children.indexOf(c), 1)
    c.parentNode = null
    return c
  }
  replaceChild(n, old) {
    this.children[this.children.indexOf(old)] = n
    n.parentNode = this
    old.parentNode = null
    return old
  }
  get firstChild() {
    return this.children[0] || null
  }
  // `hidden` reflects its attribute, as in a browser, so markup drawn with
  // `hidden` reads as hidden after a clone.
  get hidden() {
    return this.hasAttribute('hidden')
  }
  set hidden(v) {
    if (v) this.attrs.hidden = ''
    else delete this.attrs.hidden
  }
  addEventListener(type, f) {
    ;(this.listeners = this.listeners || []).push({ type, f })
  }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true
    return false
  }
  *walk() {
    for (const c of this.children) {
      yield c
      yield* c.walk()
    }
  }
  querySelectorAll(sel) {
    const tests = sel.split(',').map((s) => s.trim()).map(matcher)
    return [...this.walk()].filter((n) => tests.some((t) => t(n)))
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null
  }
  get outerHTML() {
    const a = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')
    return `<${this.tagName.toLowerCase()}${a}>${this.textContent}${this.children.map((c) => c.outerHTML).join('')}</${this.tagName.toLowerCase()}>`
  }
  clone() {
    const n = new Node(this.tagName, this.attrs, [], { textContent: this.textContent, type: this.type, value: this.value, defaultValue: this.defaultValue })
    for (const c of this.children) n.appendChild(c.clone())
    return n
  }
}

function matcher(sel) {
  let m
  if ((m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel))) return (n) => n.getAttribute(m[1]) === m[2]
  if ((m = /^\[([\w-]+)\]$/.exec(sel))) return (n) => n.hasAttribute(m[1])
  if ((m = /^\.([\w-]+)$/.exec(sel))) return (n) => (n.getAttribute('class') || '').split(' ').includes(m[1])
  return (n) => n.tagName === sel.toUpperCase()
}

const el = (tag, attrs, ...children) => new Node(tag, attrs || {}, children)
const field = (tag, value, attrs = {}) => new Node(tag, attrs, [], { type: tag === 'textarea' ? 'textarea' : 'text', value, defaultValue: '' })
const card = (id, typed = '') => el('section', { 'data-q': id }, field('textarea', typed, { name: `text.${id}` }))
const sendRow = (label) => el('div', { 'data-live-anchor': '' }, new Node('button', {}, [], { textContent: label }))

function documentOf(body) {
  const html = el('html', {}, body)
  return { body, documentElement: html, title: 'Questions', querySelectorAll: (s) => html.querySelectorAll(s), querySelector: (s) => html.querySelector(s) }
}

/** Runs the client in a sandbox. `pages` maps a fetched URL to the body it answers with. */
function run({ body, script, pages, href = 'http://h/tok/feat-x?tab=questions', also = [], clock = Date, net = { down: false } }) {
  const document = documentOf(body)
  // Enough of an event target for a page's own script to hear the client.
  const heard = []
  document.addEventListener = (type, f) => heard.push({ type, f })
  document.dispatchEvent = (ev) => {
    for (const h of heard) if (h.type === ev.type) h.f(ev)
    return true
  }
  class CustomEvent {
    constructor(type, init = {}) {
      this.type = type
      this.detail = init.detail
    }
  }
  document.currentScript = script
  document.activeElement = body
  document.createElement = (tag) => el(tag)
  document.importNode = (n) => n.clone()
  const timers = []
  const streams = []
  class EventSource {
    constructor(url) {
      this.url = url
      this.readyState = 0
      this.handlers = {}
      streams.push(this)
    }
    addEventListener(t, f) {
      this.handlers[t] = f
    }
  }
  const fetched = []
  const fetch = (url) => {
    fetched.push(url)
    if (net.down) return Promise.reject(new Error('the hub is not answering'))
    const b = pages[url]
    return Promise.resolve({ ok: Boolean(b), text: () => Promise.resolve(b ? url : null) })
  }
  class DOMParser {
    parseFromString(key) {
      return documentOf(pages[key].clone())
    }
  }
  const url = new URL(href)
  const location = { href, pathname: url.pathname, search: url.search }
  const window = { fetch, DOMParser, EventSource, CustomEvent, isSecureContext: false }
  const ctx = vm.createContext({
    document,
    window,
    location,
    fetch,
    DOMParser,
    EventSource,
    CustomEvent,
    navigator: {},
    encodeURIComponent,
    Date: clock,
    Array,
    setTimeout: (f) => (f(), 0),
    setInterval: (f, ms) => (timers.push({ f, ms }), timers.length),
    clearInterval: (id) => (timers[id - 1] = null),
  })
  // A page's own scripts run first, as they sit above the client's tag.
  for (const s of also) vm.runInContext(s, ctx)
  vm.runInContext(LIVE_JS, ctx)
  return { document, timers, streams, fetched }
}

const flush = () => new Promise((r) => setImmediate(r))

// ── the client ─────────────────────────────────────────────────────────────

test('a draft answer survives a new question arriving', async () => {
  const draft = card('q1', 'half typ')
  const anchor = sendRow('Send')
  const main = el('main', { 'data-live': 'main', 'data-live-merge': 'data-q' }, el('form', {}, draft, anchor))
  const script = el('script', { 'data-spec': 'feat-x' })
  const fresh = el('main', { 'data-live': 'main', 'data-live-merge': 'data-q' }, el('form', {}, card('q1'), card('q2'), sendRow('Send answers')))
  const r = run({ body: el('body', {}, main), script, pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  assert.strictEqual(r.streams[0].url, '/tok/feat-x/events', 'the stream is found on the page path')
  r.streams[0].handlers.change()
  await flush()
  await flush()
  const form = r.document.body.querySelector('[data-live="main"]').children[0]
  assert.strictEqual(form.children[0], draft, 'the card being typed in is the same node')
  assert.strictEqual(draft.children[0].value, 'half typ')
  assert.deepStrictEqual(form.children.map((c) => c.getAttribute('data-q')), ['q1', 'q2', null], 'the new question goes above Send')
  assert.strictEqual(anchor.children[0].textContent, 'Send answers')
})

test('a section nobody is typing in is swapped whole', async () => {
  const tabs = el('nav', { 'data-live': 'tabs' }, el('a', { class: 'tab' }))
  const fresh = el('nav', { 'data-live': 'tabs' }, el('a', { class: 'tab' }, el('b')))
  const r = run({ body: el('body', {}, tabs), script: el('script', { 'data-spec': 'feat-x' }), pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  r.streams[0].handlers.change()
  await flush()
  await flush()
  const now = r.document.body.querySelector('[data-live="tabs"]')
  assert.notStrictEqual(now, tabs)
  assert.strictEqual(now.querySelector('b') !== null, true)
})

// bug-live-swap-inflight-press: a press gives its button up (disabled), so
// nothing holds the focus, and the event the press itself raises used to swap
// in a fresh bar with live buttons while the press was still in flight.
test('a section with a press in flight is not swapped back to live buttons', async () => {
  const press = new Node('button', { disabled: '' }, [], { textContent: 'Sending…', type: 'submit' })
  const form = el('form', { 'data-sending': '', 'data-sent': '1' }, press)
  const body = el('main', { 'data-live': 'agent-body', 'data-live-merge': 'data-need-id' }, el('div', { class: 'vbar sending' }, form), el('span', { 'data-live-anchor': '' }))
  const fresh = el('main', { 'data-live': 'agent-body', 'data-live-merge': 'data-need-id' }, el('div', { class: 'vbar' }, el('form', { 'data-sending': '' }, new Node('button', {}, [], { textContent: 'Commit', type: 'submit' }))), el('span', { 'data-live-anchor': '' }))
  const r = run({ body: el('body', {}, body), script: el('script', { 'data-spec': 'feat-x' }), pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  r.streams[0].handlers.change()
  await flush()
  await flush()
  const now = r.document.body.querySelector('[data-live="agent-body"]')
  assert.strictEqual(now, body, 'the section with the press in flight is the same node')
  assert.strictEqual(now.querySelector('[data-sent]'), form, 'its form still says it was sent')
})

// bug-live-swap-hides-copy (#564): a page draws its Copy buttons hidden and
// its own script reveals them, once, at load. A live swap brings fresh
// markup whose buttons are hidden again, so each page's script must reveal
// and wire what a swap brings in.
const copyBlock = (text) => el('div', { class: 'sx' }, el('div', { class: 'ex-h' }, new Node('button', { 'data-copy': '', hidden: '', type: 'button' }, [], { textContent: 'Copy' })), new Node('pre', {}, [], { textContent: text }))
const swapsCopy = async (also) => {
  const main = el('main', { 'data-live': 'main' }, copyBlock('one'))
  const fresh = el('main', { 'data-live': 'main' }, copyBlock('one'), copyBlock('two'))
  const r = run({ body: el('body', {}, main), script: el('script', { 'data-spec': 'feat-x' }), also, pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  assert.strictEqual(main.querySelector('[data-copy]').hidden, false, 'the page script reveals its Copy button at load')
  r.streams[0].handlers.change()
  await flush()
  await flush()
  const now = r.document.body.querySelector('[data-live="main"]')
  assert.notStrictEqual(now, main, 'the section was swapped')
  return now.querySelectorAll('[data-copy]')
}

test('the spec page reveals and wires the Copy buttons a live swap brings in', async () => {
  const script = page.COPY_SCRIPT.replace(/^<script>|<\/script>$/g, '')
  const buttons = await swapsCopy([script])
  assert.strictEqual(buttons.length, 2)
  for (const b of buttons) {
    assert.strictEqual(b.hidden, false, 'a swapped-in Copy button is shown')
    assert.ok((b.listeners || []).some((l) => l.type === 'click'), 'and pressing it copies')
  }
})

test('the hub reveals the Copy buttons a live swap brings in', async () => {
  const buttons = await swapsCopy([require('../src/hub/page.js').COPY_JS])
  assert.strictEqual(buttons.length, 2)
  for (const b of buttons) assert.strictEqual(b.hidden, false, 'a swapped-in Copy button is shown')
})

test('a dropped stream shows the banner and polls every 10s, until it is back', async () => {
  const body = el('body', {}, el('main', { 'data-live': 'main' }))
  const r = run({ body, script: el('script', { 'data-spec': 'feat-x' }), pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, el('main', { 'data-live': 'main' })) } })
  const es = r.streams[0]
  es.onopen()
  assert.strictEqual(body.querySelector('[data-live-banner]'), null)
  es.onerror()
  const banner = body.firstChild
  assert.ok(banner.hasAttribute('data-live-banner'))
  assert.match(banner.textContent, /^Reconnecting\. Last heard \d\d:\d\d/)
  assert.deepStrictEqual(r.timers.filter(Boolean).map((t) => t.ms), [10000])
  es.onopen()
  assert.strictEqual(body.querySelector('[data-live-banner]'), null)
  assert.deepStrictEqual(r.timers.filter(Boolean), [], 'the poll stops')
})

// feat-hub-control-surface phase 7: the hub's own lost-feed banner, drawn
// hidden by the server and shown by the client.
test('the hub\'s lost feed: the banner, the age, greyed rows until a re-read, the restart command after two minutes, the start command once the hub stops answering', async () => {
  let t = new Date(2026, 11, 21, 11, 0, 0).getTime()
  class Clock extends Date {
    constructor(...a) {
      super(...(a.length ? a : [t]))
    }
    static now() {
      return t
    }
  }
  const net = { down: false }
  const restart = el('div', { 'data-feed-restart': '', hidden: '' })
  const startBox = el('div', { 'data-feed-down': '', hidden: '' })
  const say = el('span', { 'data-feed-say': '' })
  const readAt = el('span', { 'data-feed-at': '' })
  const banner = el('div', { 'data-feed-banner': '', 'data-restart': 'skitterspec restart', 'data-start': 'skitterspec up', hidden: '' }, el('p', {}, say, readAt), restart, startBox)
  const body = el('body', {}, el('header', { 'data-live': 'sb', 'data-title': '(2) Hub' }), banner, el('main', { 'data-live': 'main' }))
  const script = el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' })
  const r = run({ body, script, href: 'http://h/', clock: Clock, net, pages: { './_fragment/main': el('body', {}, el('main', { 'data-live': 'main' })) } })
  r.document.title = '(2) Hub'
  const es = r.streams[0]
  es.onopen()
  assert.strictEqual(banner.hidden, true, 'a live feed shows nothing')
  es.onerror()
  assert.strictEqual(banner.hidden, false)
  assert.strictEqual(body.querySelector('[data-live-banner]'), null, 'the hub\'s own banner, not the generic one')
  assert.strictEqual(body.getAttribute('data-feed'), 'off', 'rows greyed: nothing read since the drop')
  assert.strictEqual(r.document.title, '? Hub · no feed')
  assert.strictEqual(restart.hidden, true, 'no restart command in the first two minutes')
  const tick = r.timers.find((x) => x && x.ms === 1000)
  const poll = r.timers.find((x) => x && x.ms === 10000)
  assert.ok(tick && poll, 'a 1s age and the 10s re-read')
  t += 40_000
  tick.f()
  assert.strictEqual(say.textContent, 'The live feed dropped 40s ago.')
  // A re-read that answers: the rows are current again, so not greyed.
  poll.f()
  await flush()
  await flush()
  tick.f()
  assert.strictEqual(body.getAttribute('data-feed'), 'polling')
  assert.strictEqual(readAt.textContent, '11:00:40')
  t += 2 * 60_000
  tick.f()
  assert.strictEqual(restart.hidden, false, 'after two minutes, the restart command')
  assert.strictEqual(restart.querySelector('pre').textContent, 'skitterspec restart')
  assert.ok(restart.querySelector('[data-copy]'), 'with its Copy button')
  // The hub stops answering: the start command, not the restart one.
  net.down = true
  poll.f()
  await flush()
  await flush()
  tick.f()
  assert.strictEqual(startBox.hidden, false)
  assert.strictEqual(startBox.querySelector('pre').textContent, 'skitterspec up')
  assert.strictEqual(restart.hidden, true)
  assert.strictEqual(body.getAttribute('data-feed'), 'off')
  net.down = false
  es.onopen()
  assert.strictEqual(banner.hidden, true)
  assert.strictEqual(startBox.hidden, true)
  assert.strictEqual(body.hasAttribute('data-feed'), false)
  assert.strictEqual(r.document.title, '(2) Hub', 'the tab takes its count back')
  assert.strictEqual(r.timers.filter(Boolean).length, 0, 'the age and the re-read stop')
})

test('the hub asks for each section as a fragment, with the page query', async () => {
  const body = el('body', {}, el('main', { 'data-live': 'main' }))
  const script = el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' })
  const r = run({ body, script, href: 'http://h/tok/?view=agents', pages: { './_fragment/main?view=agents': el('body', {}, el('main', { 'data-live': 'main', x: '1' })) } })
  assert.strictEqual(r.streams[0].url, './_events')
  r.streams[0].handlers.roster()
  await flush()
  await flush()
  assert.deepStrictEqual(r.fetched, ['./_fragment/main?view=agents'])
  assert.strictEqual(body.querySelector('[data-live="main"]').getAttribute('x'), '1')
})

// bug-hub-fold-collapses: a fold the reader opened (or closed) is theirs.
// The server draws Now's In progress closed; an event used to swap the
// whole section back to that, and since the opened fold never matched the
// fresh copy, every event redrew the page.
const fold = (key, open, ...rows) => el('details', { 'data-fold': key, ...(open ? { open: '' } : {}) }, el('summary', {}), ...rows)

test('a fold the reader opened stays open, and an unchanged section is not redrawn', async () => {
  const opened = fold('inProgress', true, el('a', { href: '?row=1' }))
  const main = el('main', { 'data-live': 'main' }, opened)
  const script = el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' })
  const fresh = el('main', { 'data-live': 'main' }, fold('inProgress', false, el('a', { href: '?row=1' })))
  const r = run({ body: el('body', {}, main), script, href: 'http://h/tok/', pages: { './_fragment/main': el('body', {}, fresh) } })
  r.streams[0].handlers.roster()
  await flush()
  await flush()
  assert.strictEqual(r.document.body.querySelector('[data-live="main"]'), main, 'nothing changed but the fold, so nothing is swapped')
  assert.ok(opened.hasAttribute('open'))
})

test('a section that did change is swapped, keeping each fold as the reader left it', async () => {
  const main = el('main', { 'data-live': 'main' }, fold('inProgress', true), fold('needsYou', false))
  const script = el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' })
  const fresh = el('main', { 'data-live': 'main' }, fold('inProgress', false, el('a', { href: '?row=2' })), fold('needsYou', true), fold('parked', false))
  const r = run({ body: el('body', {}, main), script, href: 'http://h/tok/', pages: { './_fragment/main': el('body', {}, fresh) } })
  r.streams[0].handlers.specs()
  await flush()
  await flush()
  const now = r.document.body.querySelector('[data-live="main"]')
  assert.notStrictEqual(now, main)
  const open = Object.fromEntries(now.querySelectorAll('details').map((d) => [d.getAttribute('data-fold'), d.hasAttribute('open')]))
  assert.deepStrictEqual(open, { inProgress: true, needsYou: false, parked: false }, 'a fold new to the page keeps the server\'s state')
  assert.ok(now.querySelector('a'), 'the new row arrived')
})

test('a framed page is not reloaded when only the list beside it changed', async () => {
  const frame = el('iframe', { class: 'pv', src: './p/feat-x/', 'data-fit': '', style: 'height:2400px' })
  const row = el('a', { href: '?row=1', class: 'r' })
  const item = el('section', { class: 'rd', id: 'item' }, el('h2'), frame)
  const main = el('main', { 'data-live': 'main', class: 'app open' }, el('div', { class: 'nl' }, row), item)
  const script = el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' })
  const fresh = el('main', { 'data-live': 'main', class: 'app open' }, el('div', { class: 'nl' }, row.clone(), el('a', { href: '?row=2', class: 'r' })), el('section', { class: 'rd', id: 'item' }, el('h2', { x: '1' }), el('iframe', { class: 'pv', src: './p/feat-x/', 'data-fit': '' })))
  const r = run({ body: el('body', {}, main), script, href: 'http://h/tok/', pages: { './_fragment/main': el('body', {}, fresh) } })
  r.streams[0].handlers.roster()
  await flush()
  await flush()
  assert.strictEqual(r.document.body.querySelector('iframe'), frame, 'the same frame, never reloaded')
  assert.strictEqual(frame.getAttribute('style'), 'height:2400px', 'with the height it was fitted to')
  assert.strictEqual(r.document.body.querySelectorAll('a').length, 2, 'the new row arrived')
  assert.strictEqual(r.document.body.querySelector('h2').getAttribute('x'), '1', 'and the heading beside the frame updated')
})

test('a frame showing another page is replaced', async () => {
  const frame = el('iframe', { src: './p/feat-x/' })
  const main = el('main', { 'data-live': 'main' }, el('section', {}, frame))
  const fresh = el('main', { 'data-live': 'main' }, el('section', {}, el('iframe', { src: './p/feat-y/' })))
  const r = run({ body: el('body', {}, main), script: el('script', { 'data-events': './_events', 'data-fragment': './_fragment/' }), href: 'http://h/tok/', pages: { './_fragment/main': el('body', {}, fresh) } })
  r.streams[0].handlers.roster()
  await flush()
  await flush()
  assert.strictEqual(r.document.body.querySelector('iframe').getAttribute('src'), './p/feat-y/')
})

test('a frame swapped in after the page loaded is still fitted to its page', () => {
  const { FIT_JS } = require('../src/hub/page.js')
  let onLoad = null
  const document = { addEventListener: (t, f, capture) => t === 'load' && capture && (onLoad = f), querySelectorAll: () => [] }
  vm.runInNewContext(FIT_JS, { document, window: {} })
  const frame = el('iframe', { 'data-fit': '' })
  frame.style = {}
  frame.offsetHeight = 300
  frame.contentDocument = { documentElement: { scrollHeight: 2400 }, body: {} }
  onLoad({ target: frame })
  assert.strictEqual(frame.style.height, '2400px')
})

test('the in-flight poll keeps the reader\'s folds, and reads the list afresh each time', async () => {
  const { POLL_JS } = require('../src/hub/page.js')
  const opened = fold('inProgress', true)
  const list = el('div', { class: 'nl' }, opened)
  const body = el('body', {}, el('main', { 'data-live': 'main' }, list))
  const document = documentOf(body)
  document.importNode = (n) => n.clone()
  const fresh = el('body', { 'data-inflight': '' }, el('div', { class: 'nl' }, fold('inProgress', false), el('a', { href: '?row=3' })))
  let tick = null
  const fetch = () => Promise.resolve({ ok: true, text: () => Promise.resolve('page') })
  class DOMParser {
    parseFromString() {
      return documentOf(fresh.clone())
    }
  }
  vm.runInNewContext(POLL_JS, { document, window: { fetch, DOMParser }, location: { href: 'http://h/tok/' }, fetch, DOMParser, setInterval: (f) => ((tick = f), 1), clearInterval: () => {} })
  tick()
  await flush()
  await flush()
  const now = body.querySelector('.nl')
  assert.notStrictEqual(now, list, 'the list changed, so it is swapped')
  assert.ok(now.querySelector('details').hasAttribute('open'), 'the opened fold stays open')
  const again = el('div', { class: 'nl' }, fold('inProgress', true))
  now.parentNode.replaceChild(again, now)
  tick()
  await flush()
  await flush()
  assert.notStrictEqual(body.querySelector('.nl'), again, 'a list the live client replaced is still the one updated')
})

// ── the pages ──────────────────────────────────────────────────────────────

test('the spec page carries the live client and no reload loop', () => {
  const html = page.renderTabPage({ spec: 'feat-x', tab: 'questions', body: page.questionsPane(ask.emptyQuestions('feat-x'), { action: 'feat-x/answer' }) })
  assert.match(html, /data-live="main" data-live-merge="data-q"/)
  assert.match(html, /data-live="tabs"/)
  assert.ok(html.includes(liveScript({ spec: 'feat-x' })))
  assert.doesNotMatch(html, /setInterval\(tick, 5000\)|location\.reload/)
})

test('the hub page carries the live client, pointed at its stream and fragments', () => {
  const { renderHubPage } = require('../src/hub/page.js')
  const html = renderHubPage({ ok: true, groups: { needsYou: [], parked: [] }, projects: [], cannotTell: [], readAt: new Date().toISOString(), agents: [] }, { view: 'agents' })
  assert.match(html, /<main [^>]*data-live="main"/)
  assert.ok(html.includes(liveScript({ events: './_events', fragment: './_fragment/' })))
})

// ── the review server's stream ─────────────────────────────────────────────

test('a sidecar of the spec raises a change; another spec\'s stays silent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-sidecars-'))
  let n = 0
  // A short sweep: the guarantee under test holds whether or not the OS
  // delivers its watch events in time (chore-sidecar-watch-sweep).
  const stop = watchSidecars(dir, 'feat-x', () => n++, { debounceMs: 20, sweepMs: 50 })
  try {
    fs.writeFileSync(path.join(dir, 'feat-y.questions.json'), '{}')
    await new Promise((r) => setTimeout(r, 150))
    assert.strictEqual(n, 0, 'another spec says nothing')
    fs.writeFileSync(path.join(dir, 'feat-x.questions.json'), '{}')
    await until(() => n >= 1, 3000)
    assert.ok(n >= 1)
  } finally {
    stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  assert.deepStrictEqual(watchSidecars(path.join(dir, 'gone'), 'feat-x', () => {})(), undefined, 'a missing folder watches nothing, quietly')
})

const until = async (ok, ms) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20))
}

// A watcher that never fires: what macOS gives a loaded machine.
const deafWatch = () => ({ on() {}, close() {} })

test('the sweep raises a change that fs.watch never reported', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-sweep-'))
  let n = 0
  const stop = watchSidecars(dir, 'feat-x', () => n++, { watchImpl: deafWatch, debounceMs: 10, sweepMs: 40 })
  try {
    fs.writeFileSync(path.join(dir, 'feat-x.questions.json'), '{}')
    await until(() => n >= 1, 2000)
    assert.strictEqual(n, 1, 'one change, from the sweep alone')
  } finally {
    stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stays silent: the sweep says nothing with nothing written, or only another spec\'s', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-sweep-'))
  fs.writeFileSync(path.join(dir, 'feat-x.questions.json'), '{}')
  let n = 0
  const stop = watchSidecars(dir, 'feat-x', () => n++, { watchImpl: deafWatch, debounceMs: 10, sweepMs: 30 })
  try {
    await new Promise((r) => setTimeout(r, 200))
    assert.strictEqual(n, 0, 'an unchanged file raises nothing')
    fs.writeFileSync(path.join(dir, 'feat-y.questions.json'), '{}')
    await new Promise((r) => setTimeout(r, 200))
    assert.strictEqual(n, 0, 'another spec raises nothing')
  } finally {
    stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function streamOf(port, p) {
  return new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      const got = { status: res.statusCode, type: res.headers['content-type'], text: '', res }
      res.setEncoding('utf8')
      res.on('data', (d) => (got.text += d))
      resolve(got)
    })
  })
}

test('the review server streams a spec\'s changes, and the hub passes the stream through', async () => {
  let fire = null
  const server = createReviewServer({ resolveEntries: () => [], render: () => '', token: 'tok', watch: (spec, onChange) => (spec === 'feat-x' ? ((fire = onChange), () => {}) : null) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  try {
    assert.deepStrictEqual(routeFor('/tok/feat-x/events', { token: 'tok' }), { kind: 'events', spec: 'feat-x' })
    const none = await streamOf(port, '/tok/feat-y/events')
    assert.strictEqual(none.status, 404)
    const forward = createForwarder({ repoOf: async () => '/repo', serverFor: () => ({ port, token: 'tok' }) })
    const out = await forward({ project: 'p', path: ['feat-x', 'events'], prefix: '/hub/p/p/' })
    assert.strictEqual(out.status, 200)
    assert.match(out.type, /^text\/event-stream/)
    let text = ''
    out.stream.setEncoding('utf8')
    out.stream.on('data', (d) => (text += d))
    await new Promise((r) => setTimeout(r, 30))
    fire()
    await new Promise((r) => setTimeout(r, 50))
    assert.match(text, /event: change\ndata: \{"spec":"feat-x"/)
    out.abort()
  } finally {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
})

// feat-hub-thread decision 11: the thread grows; it never re-lays out.
test('a keyed thread grows in place: read messages stay the same nodes, a new one is added and announced', async () => {
  const k = (key, text) => new Node('article', { 'data-k': key }, [], { textContent: text })
  const t1 = k('t-1', 'Which first?')
  const r1 = k('r-2', 'Sent · waiting')
  const main = el('main', { 'data-live': 'main', 'data-live-keyed': 'data-k' }, t1, r1)
  const fresh = el('main', { 'data-live': 'main', 'data-live-keyed': 'data-k' }, k('t-1', 'Which first?'), k('r-2', 'Sent · replied'), k('t-3', 'Got it.'))
  const added = []
  const r = run({ body: el('body', {}, main), script: el('script', { 'data-spec': 'feat-x' }), pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  r.document.addEventListener('live:added', (e) => added.push(e.detail.getAttribute('data-k')))
  r.streams[0].handlers.change()
  await flush()
  await flush()
  const now = r.document.body.querySelector('[data-live="main"]')
  assert.strictEqual(now, main, 'the thread itself is never replaced')
  assert.strictEqual(now.children[0], t1, 'a message already read is the same node')
  assert.strictEqual(now.children[1].textContent, 'Sent · replied', 'a changed receipt is redrawn where it is')
  assert.deepStrictEqual(now.children.map((c) => c.getAttribute('data-k')), ['t-1', 'r-2', 't-3'])
  assert.deepStrictEqual(added, ['t-3'], 'only the new message is announced as added')
})

test('stays silent: a keyed section with an unkeyed child falls back to the whole swap', async () => {
  const main = el('main', { 'data-live': 'main', 'data-live-keyed': 'data-k' }, el('p', { 'data-k': 'a' }), el('p', {}))
  const fresh = el('main', { 'data-live': 'main', 'data-live-keyed': 'data-k' }, el('p', { 'data-k': 'a' }), el('p', { 'data-k': 'b' }))
  const r = run({ body: el('body', {}, main), script: el('script', { 'data-spec': 'feat-x' }), pages: { 'http://h/tok/feat-x?tab=questions': el('body', {}, fresh) } })
  r.streams[0].handlers.change()
  await flush()
  await flush()
  assert.notStrictEqual(r.document.body.querySelector('[data-live="main"]'), main, 'swapped whole, as any section is')
})
