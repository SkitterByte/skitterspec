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
function run({ body, script, pages, href = 'http://h/tok/feat-x?tab=questions' }) {
  const document = documentOf(body)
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
  const window = { fetch, DOMParser, EventSource }
  vm.runInNewContext(LIVE_JS, {
    document,
    window,
    location,
    fetch,
    DOMParser,
    EventSource,
    encodeURIComponent,
    Date,
    Array,
    setTimeout: (f) => (f(), 0),
    setInterval: (f, ms) => (timers.push({ f, ms }), timers.length),
    clearInterval: (id) => (timers[id - 1] = null),
  })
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
  const stop = watchSidecars(dir, 'feat-x', () => n++, { debounceMs: 20 })
  try {
    fs.writeFileSync(path.join(dir, 'feat-y.questions.json'), '{}')
    await new Promise((r) => setTimeout(r, 150))
    assert.strictEqual(n, 0, 'another spec says nothing')
    fs.writeFileSync(path.join(dir, 'feat-x.questions.json'), '{}')
    await new Promise((r) => setTimeout(r, 300))
    assert.ok(n >= 1)
  } finally {
    stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  assert.deepStrictEqual(watchSidecars(path.join(dir, 'gone'), 'feat-x', () => {})(), undefined, 'a missing folder watches nothing, quietly')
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
