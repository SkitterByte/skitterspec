'use strict'

/**
 * The spec as a page (feat-spec-page-questions phase 6): the engine's one
 * markdown renderer (`env/markdown.js`), the Spec tab and its
 * `<spec>/doc/<file>` route.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting that markup comes
 * out. The weight is on what must NOT: raw HTML, a `javascript:` link, a
 * relative link out of the spec, and a file name that is a path all arrive as
 * text or a refusal; and the healthy-but-unusual files (empty, no tasks, a
 * one-column table) draw without error.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { renderMarkdown, render } = require('../src/env/markdown.js')
const page = require('../src/env/specpage.js')
const { serverHooks, createReviewServer, startReviewServer, routeFor } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')

const md = (text, opts) => renderMarkdown(text, { shift: 0, ...opts })

// ── the renderer ─────────────────────────────────────────────────────────────

test('headings, paragraphs, emphasis and inline code', () => {
  assert.strictEqual(md('# Title'), '<h1>Title</h1>')
  assert.strictEqual(md('### Deep ###'), '<h3>Deep</h3>')
  assert.strictEqual(renderMarkdown('# Title'), '<h2>Title</h2>', 'the ta-da page lowers headings by one')
  assert.strictEqual(md('one\ntwo\n\nthree'), '<p>one two</p>\n<p>three</p>')
  assert.strictEqual(md('**bold** and *it* and `a*b*`'), '<p><strong>bold</strong> and <em>it</em> and <code>a*b*</code></p>')
  assert.strictEqual(md('`[x](https://a.example)`'), '<p><code>[x](https://a.example)</code></p>', 'a link inside code stays code')
})

test('lists: bullets, numbers, nesting, task lists and a script under an item', () => {
  assert.strictEqual(md('- a\n- b'), '<ul>\n<li>a</li>\n<li>b</li>\n</ul>')
  assert.strictEqual(md('3. c\n4. d'), '<ol start="3">\n<li>c</li>\n<li>d</li>\n</ol>')
  const nested = md('- a\n  - a1\n  - a2\n- b')
  assert.match(nested, /<li>a<ul><li>a1<\/li><li>a2<\/li><\/ul><\/li>\n<li>b<\/li>/)
  const tasks = md('- [x] built\n- [ ] open, and its line\n      runs on')
  assert.match(tasks, /<ul class="tasks">/)
  assert.match(tasks, /<li class="task d"><i><svg[^>]*>.*<\/svg><\/i><div>built<\/div><\/li>/)
  assert.match(tasks, /<li class="task"><i><\/i><div>open, and its line runs on<\/div><\/li>/)
  const script = md('- [ ] Run it\n\n  ```sql\n  SELECT 1;\n  ```\n\n  - Result: one row\n- [ ] Next')
  assert.match(script, /<pre><code>SELECT 1;<\/code><\/pre>/, 'the script is dedented to its fence')
  assert.match(script, /<li>Result: one row<\/li>/)
  assert.strictEqual((script.match(/<li class="task/g) || []).length, 2, 'the script stays inside its step')
})

test('tables, fenced code, block quotes and a rule', () => {
  const table = md('| A | B |\n|---|:-:|\n| `x` | y \\| z |')
  assert.strictEqual(table, '<div class="box"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><code>x</code></td><td>y | z</td></tr></tbody></table></div>')
  assert.strictEqual(md('```sh\necho <hi>\n```'), '<pre><code>echo &lt;hi&gt;</code></pre>')
  assert.strictEqual(md('~~~\nno lang\n~~~'), '<pre><code>no lang</code></pre>')
  assert.strictEqual(md('> said\n> twice'), '<blockquote>\n<p>said twice</p>\n</blockquote>')
  assert.strictEqual(md('a\n\n---\n\nb'), '<p>a</p>\n<hr>\n<p>b</p>')
  let seen = null
  md('```kql\nrequests\n```', { code: (body, lang) => ((seen = { body, lang }), '<x>') })
  assert.deepStrictEqual(seen, { body: 'requests', lang: 'kql' })
})

test('a header block of **Key:** lines is a definition table, and frontmatter is left out', () => {
  const text = '---\ngithub_identifier: "#1"\n---\n\n# Title\n\n> **Type:** Feature\n> **Area:** one,\n> two\n\n## Summary\n'
  const html = render(text, { shift: 0, frontmatter: false }).html
  assert.doesNotMatch(html, /github_identifier/)
  assert.match(html, /<dl class="wd"><dt>Type<\/dt><dd>Feature<\/dd><dt>Area<\/dt><dd>one, two<\/dd><\/dl>/)
  assert.match(render(text, { shift: 0 }).html, /github_identifier/, 'kept unless asked to leave it out')
})

test('raw HTML is text, and a link goes only where it is allowed', () => {
  const html = md('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
  assert.doesNotMatch(html, /<script|<img/)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.strictEqual(md('[go](javascript:alert(1))'), '<p>[go](javascript:alert(1))</p>', 'no link, and no javascript: href')
  assert.strictEqual(md('[go](javascript:alert)'), '<p>go</p>')
  assert.strictEqual(md('[site](https://a.example/x?y=1&z=2)'), '<p><a href="https://a.example/x?y=1&amp;z=2">site</a></p>')
  assert.strictEqual(md('[local](02-api.md)'), '<p>local</p>', 'a relative link is text unless the caller places it')
  assert.strictEqual(md('[q](x" onclick="y)'), '<p>[q](x&quot; onclick=&quot;y)</p>')
  assert.strictEqual(md('[a](02-api.md)', { link: (h) => `doc/${h}` }), '<p><a href="doc/02-api.md">a</a></p>')
  assert.strictEqual(md('[a](x)', { link: () => { throw new Error('boom') } }), '<p>a</p>', 'a hook that throws draws text')
})

test('stays silent: an empty file, a phase with no tasks, and a one-column table draw without error', () => {
  assert.strictEqual(md(''), '')
  assert.strictEqual(md(null), '')
  assert.strictEqual(md('# Phase 3 — Nothing yet ⬜\n\n> Spec: [00-overview.md](00-overview.md)\n'), '<h1>Phase 3 — Nothing yet ⬜</h1>\n<blockquote>\n<p>Spec: 00-overview.md</p>\n</blockquote>')
  assert.strictEqual(md('| Only |\n|---|\n| one |'), '<div class="box"><table><thead><tr><th>Only</th></tr></thead><tbody><tr><td>one</td></tr></tbody></table></div>')
  assert.strictEqual(md('```\nnever closed'), '<pre><code>never closed</code></pre>')
  assert.strictEqual(md('- [ ]'), '<ul>\n<li>[ ]</li>\n</ul>')
})

test('headings carry ids for the page outline, unique within a file', () => {
  const { html, headings } = render('# T\n\n## Tasks\n\n## Tasks', { shift: 1, ids: true })
  assert.deepStrictEqual(headings.map((h) => [h.level, h.id]), [[1, 't'], [2, 'tasks'], [2, 'tasks-2']])
  assert.match(html, /<h3 id="tasks-2">Tasks<\/h3>/)
})

// ── the Spec tab ─────────────────────────────────────────────────────────────

function scratch(files) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-md-')))
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), body)
  }
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

const SPEC = {
  '00-overview.md': '---\ngithub_identifier: "#9"\n---\n\n# Feat X\n\n> **Type:** Feature\n\n## Phases\n\n| # | Phase | Status | File |\n|---|---|---|---|\n| 1 | API | ✅ | [01-api.md](01-api.md) |\n\nSee [the api](01-api.md#tasks), [outside](../other/00-overview.md) and [a note](notes.txt).\n',
  '01-api.md': '# Phase 1 — API ✅\n\n## Tasks\n\n- [x] Build it\n\n```sh\ncurl -s https://x.example\n```\n',
  '02-empty.md': '',
  'notes.txt': 'not a spec file\n',
}

test('the Spec tab lists the overview then each phase with its status, and opens a file by name only', () => {
  const s = scratch(SPEC)
  try {
    const files = page.specFiles(s.dir)
    assert.deepStrictEqual(files.map((f) => [f.name, f.label, f.status]), [['00-overview.md', 'Overview', null], ['01-api.md', '1 API', 'done'], ['02-empty.md', '2 empty', 'not-started']])
    const html = page.specPane(s.dir, { spec: 'feat-x' })
    assert.match(html, /<a class="fi on" href="feat-x\/doc\/00-overview\.md" aria-current="page">/)
    assert.match(html, /<span class="dot done" role="img" aria-label="Done"><\/span><span>1 API<\/span>/)
    assert.doesNotMatch(html, /github_identifier/)
    assert.match(html, /<dl class="wd"><dt>Type<\/dt><dd>Feature<\/dd><\/dl>/)
    // A link to another of the spec's files opens it here; any other relative link is text.
    assert.match(html, /<a href="feat-x\/doc\/01-api\.md">01-api\.md<\/a>/)
    assert.match(html, /<a href="feat-x\/doc\/01-api\.md#tasks">the api<\/a>/)
    assert.match(html, /, outside and a note\.<\/p>/)
    assert.match(html, /Next file: 1 API/)
    assert.match(html, /On this page<\/span><a class="fi" href="#phases">Phases<\/a>/)
    // Served from the doc route, links are siblings.
    const doc = page.specPane(s.dir, { spec: 'feat-x', file: '01-api.md', here: 'doc' })
    assert.match(doc, /<a class="fi on" href="01-api\.md"/)
    assert.match(doc, /<div class="ex-h"><span class="lang">sh<\/span><button class="btn push" type="button" data-copy hidden>Copy<\/button><\/div><pre class="sc">curl -s https:\/\/x\.example<\/pre>/)
    assert.match(page.specPane(s.dir, { spec: 'feat-x', file: '02-empty.md', here: 'doc' }), /This file is empty\./)
    // A name the folder does not list is refused, and the overview shown.
    for (const bad of ['../../etc/passwd', 'notes.txt', '09-missing.md', '.hidden.md']) {
      const refused = page.specPane(s.dir, { spec: 'feat-x', file: bad, here: 'doc' })
      assert.match(refused, /role="alert">This spec has no file named /, bad)
      assert.match(refused, /<a class="fi on" href="00-overview\.md"/, bad)
    }
  } finally {
    s.cleanup()
  }
})

test('stays silent: a folder that cannot be read says so, and Spec is always a tab', () => {
  assert.match(page.specPane(path.join(os.tmpdir(), 'no-such-spec-dir-xyz'), { spec: 'x' }), /could not be read/)
  assert.strictEqual(page.pickTab('spec', {}), 'spec')
  assert.deepStrictEqual(page.TABS, ['steps', 'questions', 'review', 'summary', 'spec', 'history'])
  assert.match(page.tabsHtml('spec'), /<a class="tab on" href="\?tab=spec" aria-current="page">Spec<\/a><a class="tab" href="\?tab=history">/)
})

test('routeFor: the doc route takes a name, never a path', () => {
  assert.deepStrictEqual(routeFor('/tok/feat-x/doc/01-api.md', { token: 'tok' }), { kind: 'spec', spec: 'feat-x', branch: false, tab: 'spec', doc: '01-api.md' })
  for (const bad of ['/tok/feat-x/doc/..%2F..%2Fsecret.md', '/tok/feat-x/doc/.env.md', '/tok/feat-x/doc/notes.txt', '/tok/feat-x/doc/a%2Fb.md', '/tok/feat-x/doc/x.md/more']) {
    assert.deepStrictEqual(routeFor(bad, { token: 'tok' }), { kind: 'notfound' }, bad)
  }
})

// ── served ───────────────────────────────────────────────────────────────────

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString()

test('served: the Spec tab and a file on the doc route, with tab links that lead back', async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-mdsrv-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  for (const [name, body] of Object.entries(SPEC)) {
    const to = path.join(dir, 'specs', 'in-progress', 'feat-alpha', name)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.writeFileSync(to, body)
  }
  fs.writeFileSync(path.join(dir, 'secret.md'), 'outside the spec\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wtRoot = path.resolve(dir, `../${path.basename(dir)}-wt`)
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', path.join(wtRoot, 'alpha'))
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token: 'tok123' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  const base = `http://127.0.0.1:${addr.port}/tok123/`
  try {
    const tab = await (await fetch(base + 'feat-alpha?tab=spec')).text()
    assert.match(tab, /<title>Spec · feat-alpha<\/title>/)
    assert.match(tab, /<h2 id="feat-x">Feat X<\/h2>/)
    assert.match(tab, /href="feat-alpha\/doc\/01-api\.md"/)
    const docRes = await fetch(base + 'feat-alpha/doc/01-api.md')
    assert.strictEqual(docRes.status, 200)
    const doc = await docRes.text()
    assert.match(doc, /<h2 id="phase-1-api">Phase 1 — API ✅<\/h2>/)
    assert.match(doc, /<a class="tab" href="\.\.\/\.\.\/feat-alpha\?tab=history">History<\/a>/)
    assert.match(doc, /data-copy hidden/)
    assert.match(doc, /navigator\.clipboard/, 'the Copy script rides along')
    assert.strictEqual((await fetch(base + 'feat-alpha/doc/..%2F..%2F..%2Fsecret.md')).status, 404)
    const missing = await (await fetch(base + 'feat-alpha/doc/09-gone.md')).text()
    assert.match(missing, /This spec has no file named 09-gone\.md/)
    assert.doesNotMatch(missing, /outside the spec/)
  } finally {
    await new Promise((r) => server.close(r))
    try {
      git(dir, 'worktree', 'prune')
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(wtRoot, { recursive: true, force: true })
  }
})
