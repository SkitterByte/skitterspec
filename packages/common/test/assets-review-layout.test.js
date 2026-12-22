'use strict'

/**
 * The phase review page laid out as the canvas's Review board
 * (feat-hub-control-surface phase 8): a header row of facts, a left column
 * (Summary, Files, Tests, Reviewers), the change with notes and findings
 * under their lines, and a verdict bar at the foot that says why committing
 * is closed while a note is open. One column under 760px.
 *
 * Read off the BUILT distribution's page where `pnpm build` has made one, since
 * that is the file every project's review server renders; the source template
 * otherwise, and the two must be the same bytes. The page's own script is run
 * against a small DOM shim, as `assets-review.test.js` does: these are claims
 * about what the page draws, and a markup regex would not reach them.
 *
 * Every pass-back rule (verdict sets, press ids, codes, the block itself) is
 * pinned in `assets-review.test.js` and the env tests; this file pins only that
 * the layout is drawn, and that it sends exactly what the button always sent.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const { renderReviewPage, loadTemplate } = require('../src/env/review.js')

const ROOT = path.join(__dirname, '..', '..', '..')
const SOURCE = loadTemplate()
const BUILT = path.join(ROOT, 'packages', 'skitterspec', 'assets', 'review', 'page.html')
// A clean checkout that has not built has no distribution; the source is then
// the page, and the equality test below says nothing rather than accuse.
const PAGE = fs.existsSync(BUILT) ? fs.readFileSync(BUILT, 'utf8') : SOURCE
const CSS = /<style>([\s\S]*?)<\/style>/.exec(PAGE)[1]
const SCRIPT = /<script>\n([\s\S]*?)<\/script>/.exec(PAGE)[1]

test('the built page is the source template, byte for byte', () => {
  if (!fs.existsSync(BUILT)) return
  assert.ok(fs.readFileSync(BUILT, 'utf8') === SOURCE, 'the distribution is stale: run pnpm build')
})

// --- a DOM shim: only what the page touches ---------------------------------

function selectorMatches(node, sel) {
  const m = /^([a-z]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel.trim())
  if (!m) throw new Error(`shim: unsupported selector ${sel}`)
  const [, tag, cls, attr, value] = m
  if (tag && String(node.tagName || '').toLowerCase() !== tag) return false
  if (cls && !String(node.className || '').split(/\s+/).includes(cls)) return false
  if (attr) {
    const got = node.getAttribute ? node.getAttribute(attr) : null
    if (got === null) return false
    if (value !== undefined && got !== value) return false
  }
  return true
}

function queryAll(root, sel, out = []) {
  for (const child of root.childNodes || []) {
    if (child.getAttribute && selectorMatches(child, sel)) out.push(child)
    queryAll(child, sel, out)
  }
  return out
}

function fakeDom({ wide = true } = {}) {
  const byId = {}
  const make = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      childNodes: [],
      parent: null,
      listeners: {},
      attrs: {},
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      _open: false,
      _scrolls: 0,
      style: { _p: {}, setProperty(k, v) { this._p[k] = String(v) }, getPropertyValue(k) { return this._p[k] || '' } },
      appendChild(c) {
        if (c.parent && c.parent.childNodes) c.parent.childNodes = c.parent.childNodes.filter((x) => x !== c)
        c.parent = node
        node.childNodes.push(c)
        return c
      },
      replaceChild(next, old) {
        const at = node.childNodes.indexOf(old)
        if (at !== -1) { next.parent = node; node.childNodes[at] = next }
        return old
      },
      addEventListener(ev, fn) { (node.listeners[ev] = node.listeners[ev] || []).push(fn) },
      dispatch(ev, extra = {}) {
        const event = { target: node, preventDefault() {}, stopPropagation() {}, ...extra }
        for (const fn of node.listeners[ev] || []) fn(event)
      },
      click() { node.dispatch('click') },
      querySelector: (sel) => queryAll(node, sel)[0] || null,
      querySelectorAll: (sel) => queryAll(node, sel),
      setAttribute(k, v) { node.attrs[k] = String(v); if (k === 'id') byId[v] = node },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(node.attrs, k) ? node.attrs[k] : null },
      focus() {},
      select() {},
      scrollIntoView() { node._scrolls++ },
      getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
      closest(sel) {
        const cls = sel.replace(/^\./, '')
        for (let n = node; n; n = n.parent) if (String(n.className).split(/\s+/).includes(cls)) return n
        return null
      },
    }
    Object.defineProperty(node, 'parentNode', { get: () => node.parent })
    Object.defineProperty(node, 'textContent', {
      get: () => node.childNodes.map((c) => (c.nodeValue != null ? c.nodeValue : c.textContent)).join(''),
      set(v) {
        node.childNodes = []
        if (v !== '') node.childNodes.push({ nodeValue: String(v), childNodes: [], parent: node })
      },
    })
    Object.defineProperty(node, 'open', {
      get: () => node._open,
      set(v) { const changed = node._open !== v; node._open = v; if (changed) node.dispatch('toggle') },
    })
    Object.defineProperty(node, 'id', { get: () => node._id, set(v) { node._id = v; byId[v] = node } })
    return node
  }
  // EVERY id the page ships, read off the page itself, so a new element
  // cannot be missing from the shim; each starts hidden where it ships hidden.
  const root = make('div')
  for (const tag of PAGE.match(/<[^>]*\bid="[^"]+"[^>]*>/g) || []) {
    const id = /\bid="([^"]+)"/.exec(tag)[1]
    if (byId[id]) continue
    const n = make((/^<(\w+)/.exec(tag) || [])[1] || 'div')
    n.id = id
    const cls = /\bclass="([^"]+)"/.exec(tag)
    if (cls) n.className = cls[1]
    if (/\shidden(\s|>|=)/.test(tag)) n.hidden = true
    if (/<details[^>]*\sopen(\s|>)/.test(tag)) n._open = true
    root.appendChild(n)
  }
  const toggle = make('label')
  toggle.className = 'toggle'
  toggle.appendChild(byId['show-noise'])
  root.appendChild(toggle)

  const docListeners = {}
  const document = {
    documentElement: make('html'),
    createElement: make,
    createTextNode: (t) => ({ nodeValue: String(t), childNodes: [] }),
    createRange: () => ({ selectNodeContents() {} }),
    execCommand: () => true,
    getElementById: (id) => byId[id] || null,
    querySelector: (sel) => queryAll(root, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(root, sel),
    addEventListener(ev, fn) { (docListeners[ev] = docListeners[ev] || []).push(fn) },
    key(k) { for (const fn of docListeners.keydown || []) fn({ key: k, target: root, preventDefault() {} }) },
  }
  const store = new Map()
  const window = {
    matchMedia: (q) => ({ matches: /min-width/.test(q) ? wide : false }),
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    setTimeout: (fn) => fn(),
    close() {},
  }
  return { document, window, byId, make, root }
}

function run(data, { checks = [], tests = null, wide = true, protocol = 'http:' } = {}) {
  const html = renderReviewPage(data, { template: PAGE })
  const island = /<script type="application\/json" id="review-data">([\s\S]*?)<\/script>/.exec(html)[1]
  const dom = fakeDom({ wide })
  const island$ = dom.make('script')
  island$.textContent = island
  dom.byId['review-data'] = island$
  // The review block arrives as markup the shim cannot parse, so it is built
  // here the way `renderReviewBlock` and `renderReportBlock` build it.
  const block = dom.byId['review-block']
  if (tests) {
    const table = dom.make('table')
    table.className = 'report-table'
    for (const [field, value] of [['Built', 'the panel'], ['Tests', tests]]) {
      const tr = dom.make('tr')
      const th = dom.make('th')
      th.textContent = field
      const td = dom.make('td')
      td.textContent = value
      tr.appendChild(th)
      tr.appendChild(td)
      table.appendChild(tr)
    }
    block.appendChild(table)
  }
  if (checks.length) {
    const sec = dom.make('section')
    sec.className = 'review'
    checks.forEach((c, i) => {
      const li = dom.make('li')
      li.className = `check ${c.level}`
      li.setAttribute('data-check', `k${i}`)
      if (c.file) li.setAttribute('data-file', c.file)
      if (c.line != null) li.setAttribute('data-line', String(c.line))
      if (c.source) { const s = dom.make('span'); s.className = 'check-src'; s.textContent = c.source; li.appendChild(s) }
      const n = dom.make('span')
      n.className = 'check-note'
      n.textContent = c.note || ''
      li.appendChild(n)
      sec.appendChild(li)
    })
    block.appendChild(sec)
  }
  const posted = []
  const fetch = (url, opts) => {
    posted.push({ url, ...opts })
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{"code":"418207"}') })
  }
  vm.runInNewContext(
    `(function (document, window, navigator, location, fetch) { ${SCRIPT} })(document, window, navigator, location, fetch)`,
    { document: dom.document, window: dom.window, navigator: {}, location: { protocol, pathname: '/tok/feat-x' }, fetch, JSON, Promise, Date, encodeURIComponent },
  )
  dom.posted = posted
  return dom
}

function findAll(node, cls, out = []) {
  if (node.className && String(node.className).split(/\s+/).includes(cls)) out.push(node)
  for (const c of node.childNodes || []) findAll(c, cls, out)
  return out
}

const body = []
for (let i = 1; i <= 30; i++) body.push(` line ${i}`)
body.push('-line 31 old', '+line 31 new')
for (let i = 32; i <= 60; i++) body.push(` line ${i}`)
const PATCH = ['--- a/src/a.js', '+++ b/src/a.js', '@@ -1,60 +1,60 @@', ...body].join('\n')
const SMALL = ['--- a/x', '+++ b/x', '@@ -1,1 +1,2 @@', ' x', '+y'].join('\n')

function fixture(over = {}) {
  return {
    spec: 'feat-x',
    title: 'feat-x',
    branch: 'spec/feat-x',
    mode: 'working',
    base: null,
    generatedAt: '2026-12-22T00:00:00.000Z',
    totals: { files: 3, additions: 3, deletions: 1 },
    review: null,
    files: [
      { path: 'src/a.js', status: 'modified', additions: 1, deletions: 1, whole: true, noise: false, binary: false, patch: PATCH, hash: 'h1' },
      { path: 'src/b.js', status: 'added', additions: 1, deletions: 0, whole: true, noise: false, binary: false, patch: SMALL, hash: 'h2', accepted: true },
      { path: 'src/c.js', status: 'added', additions: 1, deletions: 0, whole: true, noise: false, binary: false, patch: SMALL, hash: 'h3' },
    ],
    notes: { version: 1, totals: { unresolved: 0 }, unanchored: [] },
    ...over,
  }
}

const RICH = () =>
  fixture({
    phases: { total: 4, done: 1, live: { n: 2, tasks: [] }, hasNextPhase: true },
    context: { phase: { n: 2, title: 'Filter panel', goal: 'Adds the panel.', tasks: [] } },
    gate: { armed: true, armedAt: new Date(Date.now() - 41 * 60000).toISOString(), phase: 2 },
  })
const CHECKS = [
  { level: 'flag', file: 'src/a.js', line: 31, note: 'The label is unescaped.', source: 'security' },
  { level: 'confirm', file: 'src/a.js', note: 'Consider a test.', source: 'claude' },
  { level: 'confirm', file: 'src/c.js', line: 2, note: 'Name it.', source: 'claude' },
]
const factsOf = (dom) => dom.byId.facts.childNodes.map((n) => ({ text: n.textContent, cls: n.className }))

// --- the header row -----------------------------------------------------------

test('the header carries the phase name, tests, findings, read count and wait', () => {
  const dom = run(RICH(), { checks: CHECKS, tests: '142 passed · pnpm test' })
  const facts = factsOf(dom)
  assert.deepStrictEqual(facts.map((f) => f.text), [
    'Filter panel', '142 passed · pnpm test', '1 blocking finding', '2 advisory', '1 of 3 read', 'waiting 41m',
  ])
  assert.match(facts[1].cls, /\bdone\b/, 'a pass reads as one')
  assert.match(facts[2].cls, /\bfail\b/, 'a blocking finding reads as one')
  assert.strictEqual(dom.byId.progress.hidden, false, 'phase N of M is drawn beside them')
  assert.match(dom.byId.sub.textContent, /3 files/, 'files and lines stay in the header')
  assert.ok(PAGE.indexOf('id="facts"') < PAGE.indexOf('class="layout"'), 'above both columns')
})

test('a failure count above zero reads as a failure', () => {
  const dom = run(RICH(), { tests: '139 passed, 3 failed · pnpm test' })
  assert.match(factsOf(dom).find((f) => /failed/.test(f.text)).cls, /\bfail\b/)
})

test('the read count follows an accept, and the tree ticks the file', () => {
  const dom = run(RICH())
  const ticks = findAll(dom.byId.tree, 'tick').map((t) => t.textContent)
  assert.strictEqual(ticks.length, 3, 'one tick per file')
  assert.strictEqual(ticks.filter((t) => t === '✓').length, 1, 'the accepted file is ticked')
  findAll(dom.byId.files, 'accept')[0].dispatch('click')
  assert.ok(factsOf(dom).some((f) => f.text === '2 of 3 read'))
  assert.strictEqual(findAll(dom.byId.tree, 'tick').filter((t) => t.textContent === '✓').length, 2)
})

// STAYS SILENT: a render with no report, no findings and no armed gate draws
// none of those facts, rather than a 0 or an empty chip for each.
test('STAYS SILENT: facts the render does not carry are left out', () => {
  const dom = run(fixture())
  assert.deepStrictEqual(factsOf(dom).map((f) => f.text), ['1 of 3 read'])
  assert.strictEqual(dom.byId['side-tests'].hidden, true, 'no Tests section without a Tests row')
  assert.strictEqual(dom.byId['side-reviewers'].hidden, true, 'no Reviewers section without a review')
})

// --- the left column ----------------------------------------------------------

test('the left column holds Summary, Files, Tests and Reviewers, in that order', () => {
  const side = PAGE.slice(PAGE.indexOf('<aside class="side"'), PAGE.indexOf('</aside>'))
  const at = (s) => side.indexOf(s)
  assert.ok(at('id="context"') > 0 && at('>Summary<') > 0, 'Summary is the spec context')
  assert.ok(at('id="context"') < at('id="tree-wrap"'), 'then the files')
  assert.ok(at('id="tree-wrap"') < at('id="side-tests"'), 'then the tests')
  assert.ok(at('id="side-tests"') < at('id="side-reviewers"'), 'then the reviewers')
  assert.match(side, /<kbd>\[<\/kbd> <kbd>\]<\/kbd> move/, 'the file keys are named')
  assert.ok(PAGE.indexOf('</aside>') < PAGE.indexOf('<div id="files"'), 'the change is beside it')
})

test('the tests and the review move into the column', () => {
  const dom = run(RICH(), { checks: CHECKS, tests: '142 passed · pnpm test' })
  assert.strictEqual(dom.byId['side-tests'].hidden, false)
  assert.strictEqual(dom.byId['side-tests-text'].textContent, '142 passed · pnpm test')
  assert.strictEqual(dom.byId['side-reviewers'].hidden, false)
  assert.strictEqual(findAll(dom.byId['side-reviewers'], 'review').length, 1, 'the review section lives there now')
  assert.strictEqual(findAll(dom.byId['review-block'], 'review').length, 0, 'and only there')
  assert.strictEqual(findAll(dom.byId['side-reviewers'], 'reply').length, 3, 'every finding keeps its answer box')
})

test('the keys move between files and mark the current one read', () => {
  const dom = run(RICH())
  const details = (p) => dom.byId['f-' + encodeURIComponent(p)]
  dom.document.key(']')
  assert.ok(details('src/a.js')._scrolls > 0, '] reveals the first file from nowhere')
  dom.document.key(']')
  assert.ok(details('src/b.js')._scrolls > 0, 'then the next')
  dom.document.key('r')
  assert.ok(factsOf(dom).some((f) => f.text === '0 of 3 read'), 'r un-accepts the accepted current file')
  dom.document.key('[')
  dom.document.key('r')
  assert.ok(factsOf(dom).some((f) => f.text === '1 of 3 read'), 'and accepts the one before it')
})

// --- the change, with notes and findings inline -------------------------------

test('a note and a finding sit under the line they are about', () => {
  const data = RICH()
  data.files[0].comments = [{ id: 'c1', file: 'src/a.js', line: 31, note: 'Keep the term.', raisedAt: '2026-12-22T00:00:00Z' }]
  const dom = run(data, { checks: CHECKS })
  const rows = findAll(dom.byId['f-' + encodeURIComponent('src/a.js')], 'diff')[0].childNodes[0].childNodes
  const at = rows.findIndex((r) => r.getAttribute && r.getAttribute('data-n') === '31')
  assert.ok(at > -1)
  assert.match(rows[at + 1].className, /finding-row flag/, 'the finding first')
  assert.match(rows[at + 1].textContent, /blocking · security/)
  assert.match(rows[at + 1].textContent, /The label is unescaped\./)
  assert.match(rows[at + 2].className, /note-row/, 'then your note')
  assert.match(rows[at + 2].textContent, /Keep the term\./)
})

test('an inline finding offers only what the page supports: its answer box', () => {
  const dom = run(RICH(), { checks: CHECKS })
  const row = findAll(dom.byId.files, 'finding-row')[0]
  const buttons = findAll(row, 'finding-answer')
  assert.strictEqual(buttons.length, 1)
  assert.doesNotMatch(row.textContent, /dismiss|spin off|ask .* to fix/i, 'no disposition the page cannot take')
  buttons[0].dispatch('click')
  const li = findAll(dom.byId['side-reviewers'], 'check')[0]
  assert.ok(li._scrolls > 0, 'it takes you to the finding')
  assert.strictEqual(findAll(li, 'note-input').length, 1, 'with its answer box open')
})

test('STAYS SILENT: a finding with no line, or a line not in the patch, draws nothing inline', () => {
  const dom = run(RICH(), { checks: [CHECKS[1], { level: 'flag', file: 'src/a.js', line: 999, note: 'gone' }] })
  assert.strictEqual(findAll(dom.byId.files, 'finding-row').length, 0)
})

// --- the verdict bar ------------------------------------------------------------

const withDraft = (dom) => {
  findAll(dom.byId.files, 'note-file')[0].dispatch('click')
  const input = findAll(dom.byId.files, 'note-input')[0]
  input.value = 'Rename this'
  findAll(input.parentNode, 'note-actions')[0].childNodes[0].dispatch('click')
}

test('an open note closes committing, says why in one sentence, and makes Send back primary', () => {
  const dom = run(RICH())
  assert.strictEqual(dom.byId['verdict-why'].hidden, true, 'nothing to explain yet')
  withDraft(dom)
  assert.strictEqual(dom.byId['verdict-commit'].disabled, true)
  assert.strictEqual(dom.byId['verdict-commit-continue'].disabled, true)
  const why = dom.byId['verdict-why']
  assert.strictEqual(why.hidden, false)
  assert.match(why.textContent, /^You have 1 open note, so this cannot be committed as it is: send it back, or remove it\.$/)
  assert.strictEqual((why.textContent.match(/[.!?](\s|$)/g) || []).length, 1, 'one sentence')
  const back = dom.byId['verdict-changes']
  assert.strictEqual(back.disabled, false)
  assert.match(back.textContent, /Send back with 1 note$/)
  assert.match(back.className, /\bpri\b/, 'the primary press')
})

test('Send back sends what Request changes always sent', () => {
  const dom = run(RICH())
  withDraft(dom)
  dom.byId['verdict-changes'].dispatch('click')
  const posts = dom.posted.filter((p) => p.method === 'POST')
  assert.strictEqual(posts.length, 1)
  const sent = JSON.parse(posts[0].body)
  assert.strictEqual(sent.verdict, 'changes')
  assert.strictEqual(sent.comments.length, 1)
  assert.strictEqual(sent.phase, undefined, 'no stamp the render did not carry')
  assert.match(sent.passId, /^[A-Za-z0-9._:-]+$/, 'a press id, as ever')
})

test('a note already with the agent is answered, not removed', () => {
  const dom = run(fixture({ notes: { version: 1, totals: { unresolved: 2 }, unanchored: [] } }))
  assert.match(dom.byId['verdict-why'].textContent, /^You have 2 open notes, .*commit once the agent has answered them\.$/)
  assert.match(dom.byId['verdict-changes'].textContent, /Send back with 2 notes$/)
})

test('STAYS SILENT: with no open note the bar keeps its words', () => {
  const dom = run(RICH())
  // A line note this time, since a line note is the one with Remove.
  findAll(dom.byId.files, 'can-note')[0].dispatch('click')
  const input = findAll(dom.byId.files, 'note-input')[0]
  input.value = 'Rename this'
  findAll(input.parentNode, 'note-actions')[0].childNodes[0].dispatch('click')
  assert.strictEqual(dom.byId['verdict-why'].hidden, false, 'it was open')
  findAll(findAll(dom.byId.files, 'note-row')[0], 'note-actions')[0].childNodes[0].dispatch('click')
  assert.strictEqual(dom.byId['verdict-why'].hidden, true)
  assert.strictEqual(dom.byId['verdict-changes'].textContent, '↺ Request changes')
  assert.doesNotMatch(dom.byId['verdict-changes'].className, /\bpri\b/)
  assert.strictEqual(dom.byId['verdict-commit'].disabled, false)
})

test('STAYS SILENT: a mid-run page has no commit to explain', () => {
  const dom = run(fixture({ buttons: 'midrun', notes: { version: 1, totals: { unresolved: 1 }, unanchored: [] } }))
  assert.strictEqual(dom.byId['verdict-why'].hidden, true)
  assert.strictEqual(dom.byId['verdict-changes'].textContent, '↺ Request changes')
})

test('the bar is the foot of the page, across both columns', () => {
  assert.ok(PAGE.indexOf('</main>') < PAGE.indexOf('class="verdict-end"'), 'after the change')
  assert.ok(PAGE.indexOf('class="verdict-end"') > PAGE.lastIndexOf('</aside>'), 'outside the columns')
  assert.match(CSS, /\.verdict-end \{[^}]*position: sticky;[^}]*bottom: 0/)
  assert.match(CSS, /\.verdict-why\[hidden\] \{ display: none; \}/)
})

// --- a phone ------------------------------------------------------------------

test('under 760px: one column, the file list folded above the change, the bar fixed at the foot', () => {
  assert.match(CSS, /\.layout \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/, 'one column by default')
  const wide = /@media \(min-width: 760px\) \{([\s\S]*?)\n\}/.exec(CSS)
  assert.ok(wide && /\.layout \{ grid-template-columns: minmax\(240px, 300px\) minmax\(0, 1fr\); \}/.test(wide[1]), 'two only from 760px')
  const phone = /@media \(max-width: 759px\) \{([\s\S]*?)\n\}/g
  const rules = [...CSS.matchAll(phone)].map((m) => m[1]).join('\n')
  assert.match(rules, /\.verdict-end \{ position: fixed; left: 0; right: 0; bottom: 0; \}/)
  assert.match(rules, /body \{ padding-bottom: var\(--foot-h, 10rem\); \}/, 'the page keeps room for it')
  const narrow = run(RICH(), { wide: false })
  assert.strictEqual(narrow.byId['tree-wrap'].open, false, 'the file list is folded')
  assert.strictEqual(run(RICH()).byId['tree-wrap'].open, true, 'and open beside the change on a desktop')
  assert.match(SCRIPT, /matchMedia\('\(min-width: 760px\)'\)/, 'the script folds at the same width')
})

// --- the hub's tokens ---------------------------------------------------------

function block(css, re) {
  const m = re.exec(css)
  assert.ok(m, `found ${re}`)
  return Object.fromEntries([...m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()]))
}

test('the page uses the hub tokens, value for value, in light and both dark blocks', () => {
  const hub = fs.readFileSync(path.join(__dirname, '..', 'assets', 'hub', 'tokens.css'), 'utf8')
  const hubLight = block(hub, /^:root \{([^}]*)\}/m)
  const hubDark = block(hub, /:root\[data-theme="dark"\] \{([^}]*)\}/)
  const pageLight = block(PAGE, /:root \{([^}]*)\}/)
  const pagePref = block(PAGE, /:root:not\(\[data-theme="light"\]\) \{\s*@media \(prefers-color-scheme: dark\) \{([^}]*)\}/)
  const pageDark = block(PAGE, /:root\[data-theme="dark"\] \{([^}]*)\}/)
  for (const [k, v] of Object.entries(hubLight)) assert.strictEqual(pageLight[k], v, `light ${k}`)
  for (const [k, v] of Object.entries(hubDark)) {
    assert.strictEqual(pagePref[k], v, `dark by preference ${k}`)
    assert.strictEqual(pageDark[k], v, `dark by toggle ${k}`)
  }
  assert.strictEqual(pageLight['--bg'], 'var(--ground)', 'the page background is the hub ground')
})
