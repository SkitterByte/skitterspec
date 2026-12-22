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
// its dark ones in the `:root[data-theme="dark"]` block. Since phase 8 of
// feat-hub-control-surface its own names (`--bg`, `--fg`, …) are aliases of
// the hub tokens it carries, redefined only in the light block, so a name is
// resolved the way the browser does: the theme's value, else the light one,
// with any `var(--x)` followed to the end.
function reviewPalette() {
  const all = blocks(REVIEW)
  const base = vars(all.find((b) => b.selector.replace(/\/\*[\s\S]*?\*\//g, '').trim().endsWith(':root') && /--bg\s*:/.test(b.body)).body)
  const darkOwn = vars(all.find((b) => /:root\[data-theme="dark"\]/.test(b.selector) && /--ground\s*:/.test(b.body)).body)
  const resolve = (own) => {
    const get = (name, depth = 0) => {
      const v = name in own ? own[name] : base[name]
      const alias = v && /^var\((--[a-z0-9-]+)\)$/.exec(v)
      return alias && depth < 8 ? get(alias[1], depth + 1) : v
    }
    return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(own)])].map((k) => [k, get(k)]))
  }
  return { light: resolve({}), dark: resolve(darkOwn) }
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

test('the stylesheet answers at the bare address, and an old token path does not', async () => {
  assert.deepStrictEqual(routeFor(`/${CSS_ROUTE}?v=abc`), { kind: 'css' })
  assert.deepStrictEqual(routeFor(`/${KEY}/${CSS_ROUTE}`), { kind: 'notfound' })
  assert.deepStrictEqual(routeFor(`/${CSS_ROUTE}`, { method: 'POST' }), { kind: 'method' })

  const sheet = hubCss()
  let renders = 0
  const server = createHubServer({ css: sheet.text, render: () => String((renders += 1)) })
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
    const ok = await get(`/${CSS_ROUTE}?v=abc`)
    assert.strictEqual(ok.status, 200)
    assert.match(ok.headers['content-type'], /^text\/css/)
    assert.match(ok.headers['cache-control'], /max-age=86400/)
    assert.strictEqual(ok.body, sheet.text)
    assert.strictEqual((await get(`/${KEY}/${CSS_ROUTE}`)).status, 404, 'an old token path')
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
  for (const view of [null, 'today', 'parked']) {
    const html = renderHubPage(buildModel({ board: EMPTY }), { only: view })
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

// feat-hub-agents-home phase 2: the home on a phone. One column, no sideways
// scroll at 375px, and every tap target at least 44px.
test('phone: the home is one column, its tap targets are 44px, and nothing it draws is wider than a 375px screen', () => {
  const phone = RULES.split(/@media \(max-width: 760px\)/).slice(1).join('\n')
  const min = (selector) => {
    const all = [...blocks(phone), ...blocks(RULES)].filter((b) => b.selector.split(',').map((x) => x.trim()).includes(selector))
    const px = all.map((b) => (b.body.match(/min-height\s*:\s*(\d+)px/) || [])[1]).filter(Boolean).map(Number)
    return px.length ? Math.max(...px) : 0
  }
  for (const target of ['.c .nl .secs summary', '.c .nl .needs summary', '.c .proj .pill2 a', '.c .nl .proj > details > summary', '.c .cd', '.hub .b', '.hub .tabbar a', '.hub .pf .chip', '.top .strip1']) {
    assert.ok(min(target) >= 44, `${target} is at least 44px tall on a phone`)
  }
  assert.match(phone, /\.app \{ grid-template-columns:minmax\(0,1fr\)!important \}/, 'one column')
  assert.match(phone, /\.only-wide \{ display:none!important \}/, 'what is for a wide screen folds away')
  assert.match(phone, /\.top \.nav, \.top \.strip, \.top \.btn \{ display:none!important \}/, 'the nav moves to the tab bar and the strip folds to one line')
  assert.match(RULES, /\.nl, \.needs, \.proj, \.proj details, \.proj \.stack \{ min-width:0 \}/, 'no section is pushed wider than the screen by its content')
  assert.match(RULES, /\.c \.cd \.nn \{ overflow-wrap:anywhere \}/, 'a long spec name wraps inside its card')
  const board = { ok: true, data: { groups: { needsYou: [{ project: 'a-project-with-a-long-name', repo: '/r', spec: 'feat-a-spec-name-long-enough-to-push-a-phone-sideways-if-it-could', verb: 'verdict', type: 'review', text: '', sentence: 's' }], running: [], parked: [], done: [], backlog: [] }, cannotTell: [] } }
  const html = renderHubPage(buildModel({ board }), {})
  for (const m of html.matchAll(/style="([^"]*)"/g)) {
    for (const w of m[1].matchAll(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+)px/g)) assert.ok(Number(w[1]) <= 343, `an inline width of ${w[1]}px fits a 375px screen`)
  }
})

test('stays silent: the wide layout keeps its list and item, and the tab bar and one-line strip stay on the phone', () => {
  assert.doesNotMatch(RULES, /\.nb\b|\.sb\b/, 'the bottom bar and the sidebar went with the places')
  assert.match(RULES, /\.app \{ display:grid;grid-template-columns:392px minmax\(0,1fr\);flex:1 \}/)
  const wide = RULES.split(/@media not all and \(max-width: 760px\)/).slice(1).join('\n')
  assert.match(wide, /\.tabbar, \.top \.strip1 \{ display:none!important \}/)
})
