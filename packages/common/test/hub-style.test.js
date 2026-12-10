'use strict'

/**
 * The hub's stylesheet (feat-hub-restyle, phase 1): the design's tokens and
 * rules shipped as an asset, served by the hub as one file, and linked by the
 * page. The rules the design handed over are held here so a later edit to
 * either file cannot quietly break them.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')

const { hubCss, routeFor, createHubServer, startHubServer, hubRenderer, CSS_ROUTE } = require('../src/hub/server.js')
const { renderHubPage } = require('../src/hub/page.js')
const { buildModel } = require('../src/hub/data.js')

const ASSETS = path.join(__dirname, '..', 'assets')
const TOKENS = fs.readFileSync(path.join(ASSETS, 'hub', 'tokens.css'), 'utf8')
const RULES = fs.readFileSync(path.join(ASSETS, 'hub', 'hub.css'), 'utf8')
const REVIEW = fs.readFileSync(path.join(ASSETS, 'review', 'page.html'), 'utf8')

const KEY = 'c'.repeat(32)

// Every `{ … }` block of declarations in a stylesheet, with its selector.
function blocks(css) {
  const out = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(css))) out.push({ selector: m[1].trim(), body: m[2] })
  return out
}

function vars(body) {
  const out = {}
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi
  let m
  while ((m = re.exec(body))) out[m[1]] = m[2].trim().toLowerCase()
  return out
}

const tokenBlocks = blocks(TOKENS).filter((b) => /:root/.test(b.selector))

test('every token is defined on bare :root before any theme block', () => {
  assert.ok(tokenBlocks.length >= 3, 'light, dark by media query, dark by attribute')
  assert.strictEqual(tokenBlocks[0].selector.replace(/\/\*[\s\S]*?\*\//g, '').trim(), ':root', 'the first block is the bare one')
  const base = vars(tokenBlocks[0].body)
  assert.ok(Object.keys(base).length > 10)
  for (const b of tokenBlocks.slice(1)) {
    for (const name of Object.keys(vars(b.body))) assert.ok(name in base, `${name} is themed in "${b.selector}" but never defined on bare :root`)
  }
})

test('both dark blocks say the same thing', () => {
  const dark = tokenBlocks.slice(1).map((b) => vars(b.body))
  assert.strictEqual(dark.length, 2)
  assert.deepStrictEqual(dark[0], dark[1], 'the media-query block and the data-theme block must not drift')
})

// The review page's palette, by theme. Its light values are on bare :root and
// its dark ones in the `:root[data-theme="dark"]` block.
function reviewPalette() {
  const all = blocks(REVIEW)
  const light = vars(all.find((b) => b.selector.replace(/\/\*[\s\S]*?\*\//g, '').trim().endsWith(':root') && /--bg\s*:/.test(b.body)).body)
  const dark = vars(all.find((b) => /:root\[data-theme="dark"\]/.test(b.selector) && /--bg\s*:/.test(b.body)).body)
  return { light, dark }
}

test('the neutrals and the blue equal the review page\'s in both themes', () => {
  const review = reviewPalette()
  const hub = { light: vars(tokenBlocks[0].body), dark: vars(tokenBlocks[2].body) }
  const same = { '--ground': '--bg', '--ink': '--fg', '--sunken': '--panel', '--line': '--line', '--muted': '--muted', '--accent': '--accent', '--chip': '--chip-bg', '--chip-ink': '--chip-fg' }
  for (const theme of ['light', 'dark']) {
    for (const [ours, theirs] of Object.entries(same)) {
      assert.ok(review[theme][theirs], `the review page has no ${theirs} in its ${theme} palette`)
      assert.strictEqual(hub[theme][ours], review[theme][theirs], `${ours} (${theme}) must equal the review page's ${theirs}`)
    }
  }
})

test('there is one breakpoint, and it is 760px', () => {
  const widths = [...RULES.matchAll(/@media[^{]*\((?:max|min)-width\s*:\s*([^)]+)\)/g)].map((m) => m[1].trim())
  assert.ok(widths.length >= 1, 'the stylesheet has a layout breakpoint')
  assert.deepStrictEqual([...new Set(widths)], ['760px'])
})

test('the stylesheet names no web font, no remote file and no emoji', () => {
  for (const css of [TOKENS, RULES]) {
    assert.doesNotMatch(css, /@import|@font-face|url\(\s*['"]?https?:/i)
    assert.doesNotMatch(css, /\p{Extended_Pictographic}/u)
  }
})

// --- served ------------------------------------------------------------------------

test('the two files are joined, tokens first, under an address that changes with them', () => {
  const sheet = hubCss()
  assert.ok(sheet.text.indexOf('--ground') < sheet.text.search(/\.hub\s*\{/), 'tokens come before the rules that use them')
  assert.match(sheet.href, /^\.\/_hub\.css\?v=[0-9a-f]{10}$/)
  const other = hubCss({ fsImpl: { readFileSync: () => 'a{}' } })
  assert.notStrictEqual(other.href, sheet.href, 'different text, different address')
})

test('stays silent: a stylesheet that cannot be read is an empty one, not a failure', () => {
  const sheet = hubCss({ dir: path.join(__dirname, 'no-such-dir') })
  assert.strictEqual(sheet.text, '')
  assert.match(sheet.href, /^\.\/_hub\.css\?v=[0-9a-f]{10}$/)
})

test('the stylesheet answers behind the token and not in front of it', async () => {
  assert.deepStrictEqual(routeFor(`/${KEY}/${CSS_ROUTE}?v=abc`, { token: KEY }), { kind: 'css' })
  assert.deepStrictEqual(routeFor(`/${CSS_ROUTE}`, { token: KEY }), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor(`/${KEY}/${CSS_ROUTE}`, { token: KEY, method: 'POST' }), { kind: 'method' })

  const sheet = hubCss()
  let renders = 0
  const server = createHubServer({ token: KEY, css: sheet.text, render: () => String((renders += 1)) })
  const { port } = await startHubServer(server, { port: 0 })
  const get = (p) =>
    new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port, path: p }, (res) => {
          let body = ''
          res.on('data', (c) => (body += c))
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
        })
        .on('error', reject)
    })
  try {
    const ok = await get(`/${KEY}/${CSS_ROUTE}?v=abc`)
    assert.strictEqual(ok.status, 200)
    assert.match(ok.headers['content-type'], /^text\/css/)
    assert.match(ok.headers['cache-control'], /max-age=86400/)
    assert.strictEqual(ok.body, sheet.text)
    assert.strictEqual((await get(`/${CSS_ROUTE}`)).status, 404)
    assert.strictEqual(renders, 0, 'serving the stylesheet renders no page')
  } finally {
    server.close()
  }
})

// --- linked ------------------------------------------------------------------------

const EMPTY = { ok: true, data: { groups: { needsYou: [], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }

test('the page links the one stylesheet and carries class="hub c" on its body', async () => {
  const html = renderHubPage(buildModel({ board: EMPTY }), { cssHref: './_hub.css?v=abc' })
  assert.match(html, /<link rel="stylesheet" href="\.\/_hub\.css\?v=abc">/)
  assert.strictEqual((html.match(/<link rel="stylesheet"/g) || []).length, 1)
  assert.match(html, /<body class="hub c">/)
  const served = await hubRenderer({ run: async () => EMPTY, cssHref: './_hub.css?v=xyz' })({})
  assert.match(served, /href="\.\/_hub\.css\?v=xyz"/)
})

test('the page names no colour of its own: the palette is the design\'s', () => {
  for (const view of ['now', 'today', 'parked', 'projects', 'project']) {
    const html = renderHubPage(buildModel({ board: EMPTY }), { view, project: 'x' })
    assert.doesNotMatch(html, /<style/i, `${view}: the page has no style block of its own`)
    const inline = [...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]).join(';')
    assert.doesNotMatch(inline, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, `${view}: an inline style names a colour only through a token`)
  }
})

// feat-hub-followups phase 1: the fit script sets the frame's `height`, and a
// `flex: 1` (basis 0) frame ignores it, so on a phone the frame stopped at its
// 70vh floor and the page's Send and verdict buttons sat below it, unreachable
// with `scrolling="no"`. The frame must take its basis from its height.
test('style: the framed page takes its height from the fit script, not a zero flex basis', () => {
  const rule = blocks(RULES).find((b) => b.selector === '.rd .pv')
  assert.ok(rule, 'a .rd .pv rule exists')
  const flex = (rule.body.match(/(?:^|;)\s*flex\s*:\s*([^;]+)/) || [])[1]
  assert.ok(flex, 'the frame declares its flex')
  const parts = flex.trim().split(/\s+/)
  assert.notStrictEqual(parts.length, 1, `flex: ${flex} gives a zero basis, which ignores the fitted height`)
  assert.strictEqual(parts[1], '0', `flex: ${flex} lets the frame shrink below its fitted height`)
  assert.strictEqual(parts[2], 'auto', `flex: ${flex} must take its basis from the height`)
})

test('style: the fit script re-fits as the framed page grows (question cards arriving)', () => {
  const { FIT_JS } = require('../src/hub/page.js')
  assert.match(FIT_JS, /new ResizeObserver\(fit\)\.observe\(d\.body\)/)
  assert.match(FIT_JS, /f\.style\.height=h\+'px'/)
})
