'use strict'

// Steps in the thread (feat-hub-thread phase 4): a plain manual step is a card
// in the agent's message, answered from the one reply box with chips.
//
// WHAT WOULD FOOL A LOOSER VERSION OF THESE: asserting the card renders. The
// weight is on what must reach the stores the agent reads (`steps --apply`,
// the steps wait), what must not be ticked (Skip for now), and pasted output
// arriving whole, bounded and escaped.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const page = require('../src/env/specpage.js')
const manual = require('../src/env/manual.js')
const steps = require('../src/env/steps.js')
const turn = require('../src/env/turn.js')
const thread = require('../src/env/thread.js')
const { serverHooks, createReviewServer, startReviewServer } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()

const PHASE = `# Phase 2 — The page 🔄

> **Status:** In progress

## Manual steps

- [ ] Check the health endpoint answers on the running host after the deploy
  - Where: a terminal on the build machine
  - Result: it prints ok

  \`\`\`sh
  curl -s localhost/health
  \`\`\`

- [ ] Ask Finance to approve the budget
  - Outcomes: Approved | Asked for changes | Rejected

- [ ] Look at the banner on a phone
`

// ── pure ─────────────────────────────────────────────────────────────────────

function guideOf(text = PHASE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-tsteps-'))
  fs.writeFileSync(path.join(dir, '00-overview.md'), '# x\n')
  fs.writeFileSync(path.join(dir, '02-page.md'), text)
  try {
    return manual.guide(dir)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

const item = (n) => ({ id: `p2s${n}`, type: 'steps', title: `Step ${n}`, ref: { phase: 2, steps: [n] }, state: 'current' })

test('outcomes: an Outcomes bullet names the chips, the first being done; none gives the three defaults', () => {
  const g = guideOf()
  const p = g.find((x) => x.n === 2)
  assert.deepStrictEqual(p.steps[1].outcomes, ['Approved', 'Asked for changes', 'Rejected'])
  assert.strictEqual(p.steps[0].outcomes, null)
  const named = page.stepOutcomes(page.stepOf(item(2), { guide: g }))
  assert.deepStrictEqual(named.map((o) => [o.value, o.label]), [['done', 'Approved'], ['o1', 'Asked for changes'], ['o2', 'Rejected']])
  const plain = page.stepOutcomes(page.stepOf(item(3), { guide: g }), 'SKS 1')
  assert.deepStrictEqual(plain.map((o) => o.label), ['Done', 'It didn’t work', 'Skip for now'])
  assert.strictEqual(plain[1].placeholder, 'What happened? Paste the output…')
  assert.strictEqual(plain[2].placeholder, 'Why skip? SKS 1 may reorder the steps')
  const asks = page.stepOutcomes(page.stepOf(item(1), { guide: g }))
  assert.strictEqual(asks[0].placeholder, 'Paste what it printed…', 'a step that wants output asks for it under Done')
})

test('stays silent: one outcome, or none, is no list; the defaults stand', () => {
  const g = guideOf(PHASE.replace('Outcomes: Approved | Asked for changes | Rejected', 'Outcomes: Approved'))
  assert.strictEqual(g.find((x) => x.n === 2).steps[1].outcomes, null)
})

test('the card: caption, a title cut to 50 with the whole text kept, where, the script wrapped, no form', () => {
  const g = guideOf()
  const t = { version: 1, spec: 'feat-x', turn: 4, by: 'SKS 1', posted: iso(-1000), message: 'One check, please.', items: [item(1)], reply: null }
  const { body, foot } = page.threadPane(t, { guide: g, steps: { entries: [] }, questions: [] })
  assert.match(body, /<section class="ask stepcard" data-item="p2s1"><p class="cap small muted">Step · at the desk <span class="chip">Terminal<\/span><\/p>/)
  assert.match(body, /<h2 class="ask-h" title="Check the health endpoint answers on the running host after the deploy">Check the health endpoint answers on the running…<\/h2>/)
  assert.match(body, /<span class="muted">Where<\/span> a terminal on the build machine/)
  assert.match(body, /<pre class="sc">curl -s localhost\/health<\/pre>/)
  assert.doesNotMatch(body, /<form/, 'the step is answered from the box, not a form on the card')
  const css = page.turnCss()
  assert.match(css, /\.stepcard pre\.sc, \.msg\.you \.out pre\.sc \{ white-space:pre-wrap/, 'scripts wrap (decision 7)')
  assert.deepStrictEqual([...foot.matchAll(/class="opt-chip"[^>]*>([^<]*)</g)].map((m) => m[1]), ['Done', 'It didn’t work', 'Skip for now'])
  assert.match(foot, /data-paste-out hidden>Paste output<\/button>/)
  assert.match(foot, /maxlength="20000"/, 'pasted output may be as long as a result')
  assert.doesNotMatch(body + foot, /\d+ of \d+|may change|Your turn/, 'only now and next')
})

test('stays silent: a step that sends a message, or waits on someone, keeps its own card and no chips', () => {
  const g = guideOf(PHASE.replace('- [ ] Look at the banner on a phone', '- [ ] Ask the CTO for the records\n  - Waiting on: the CTO — the records are added'))
  const t = { version: 1, spec: 'feat-x', turn: 4, by: 'SKS 1', posted: iso(-1000), message: 'm', items: [item(3)], reply: null }
  const { body, foot } = page.threadPane(t, { guide: g, steps: { entries: [] }, questions: [], stepAction: 'feat-x/step' })
  assert.doesNotMatch(body, /stepcard/)
  assert.strictEqual(foot, '', 'one form for the step, not two')
})

test('the thread says pasted output by its size, escaped, and keeps it bounded', () => {
  const big = Array.from({ length: 3 }, (_, k) => `line <${k}>`).join('\n')
  const e = thread.shapeEntry({ kind: 'reply', at: iso(), chip: 'It didn’t work', output: { lines: 3, text: big, file: 'abc.txt' } })
  assert.deepStrictEqual(e.output, { lines: 3, text: big, file: 'abc.txt' })
  const huge = thread.shapeEntry({ kind: 'reply', at: iso(), output: { lines: 9, text: 'x'.repeat(20000) } })
  assert.ok(huge.output.text.length < 20000, 'the thread keeps the first of it; the attachment keeps it whole')
  const t = { version: 1, spec: 'feat-x', turn: 4, by: 'SKS 1', posted: iso(-5000), message: 'm', items: [], reply: null }
  const { body } = page.threadPane(t, { thread: { entries: [{ kind: 'turn', at: t.posted, turn: 4, message: 'm' }, e], unreadable: 0, skipped: 0 } })
  assert.match(body, /<summary class="small">Terminal output · 3 lines<\/summary><pre class="sc">line &lt;0&gt;\nline &lt;1&gt;\nline &lt;2&gt;<\/pre>/)
})

// ── served ───────────────────────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function scaffold() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-tsteps-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'specs', '.core', 'env.config.json'), JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }))
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  const sd = path.join(dir, 'specs', 'in-progress', 'feat-alpha')
  fs.mkdirSync(sd, { recursive: true })
  fs.writeFileSync(path.join(sd, '00-overview.md'), '# feat-alpha\n\n> **Type:** Feature\n')
  fs.writeFileSync(path.join(sd, '01-engine.md'), '# Phase 1 — The engine ✅\n\n> **Status:** Done\n')
  fs.writeFileSync(path.join(sd, '02-page.md'), PHASE)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  return { dir, wt, out: reviewOutPath(dir, 'feat-alpha', null) }
}

function cleanup(dir) {
  try {
    git(dir, 'worktree', 'prune')
  } catch {}
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
}

async function serve(dir) {
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token: 'tok123' })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { base: `http://127.0.0.1:${addr.port}/tok123/`, close: () => new Promise((r) => server.close(r)) }
}

function postSteps(wt, out, n) {
  const v = turn.validateTurn({ message: 'A step for you.', by: 'SKS 1', items: [{ type: 'steps', title: `Step ${n}`, ref: { phase: 2, step: [n] } }] })
  assert.ok(v.ok, v.reason)
  const ctx = turn.turnContext(out, 'feat-alpha', path.join(wt, 'specs', 'in-progress', 'feat-alpha'))
  turn.writeTurn(out, turn.deriveTurn(v.turn, turn.readTurn(out, 'feat-alpha').store, ctx, { at: iso(), spec: 'feat-alpha' }))
}

const json = (b) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })

test('served: It didn’t work sends the pasted output as a problem, kept whole as an attachment', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postSteps(wt, out, 1)
    const pasted = 'curl: (7) Failed to connect\n<html>oops</html>\n'.repeat(3)
    const r = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s1', chip: 'failed', note: pasted }))
    assert.strictEqual(r.status, 200, await r.clone().text())
    const e = steps.readSteps(out, 'feat-alpha').store.entries
    assert.strictEqual(e.length, 1)
    assert.deepStrictEqual([e[0].kind, e[0].reason, e[0].phase, e[0].step, e[0].script], ['problem', 'error', 2, 1, 1], 'a problem on the script, as the card sends one')
    assert.strictEqual(e[0].text, pasted.trim())
    const kept = fs.readFileSync(path.join(out.replace(/\.html$/, '') + '.attachments', `${e[0].id}.txt`), 'utf8')
    assert.strictEqual(kept, pasted.trim(), 'the attachment holds it whole')
    const line = thread.readThread(out).entries.find((x) => x.kind === 'reply')
    assert.strictEqual(line.chip, 'It didn’t work')
    assert.strictEqual(line.note, null, 'the output is not said twice')
    assert.strictEqual(line.output.lines, 6)
    const html = await (await fetch(s.base + 'feat-alpha')).text()
    assert.match(html, /Terminal output · 6 lines/)
    assert.doesNotMatch(html, /<html>oops<\/html>/, 'escaped')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: Done on a step that wants output needs it, and sends it as the result', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postSteps(wt, out, 1)
    const bare = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s1', chip: 'done' }))
    assert.strictEqual(bare.status, 422)
    assert.match(await bare.text(), /paste what it printed/)
    const r = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s1', chip: 'done', note: 'ok' }))
    assert.strictEqual(r.status, 200)
    const e = steps.readSteps(out, 'feat-alpha').store.entries
    assert.deepStrictEqual([e[0].kind, e[0].script, e[0].text], ['result', 1, 'ok'])
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: Skip for now ticks nothing; a named outcome says which; Done on a plain step is done and reaches apply', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postSteps(wt, out, 3)
    assert.strictEqual((await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s3', chip: 'skip', note: 'no phone here' }))).status, 200)
    postSteps(wt, out, 2)
    assert.strictEqual((await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s2', chip: 'o2', note: 'over budget' }))).status, 200)
    const unknown = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s2', chip: 'o9' }))
    assert.strictEqual(unknown.status, 422)
    assert.strictEqual((await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s2', chip: 'done' }))).status, 200)
    const e = steps.readSteps(out, 'feat-alpha').store.entries
    assert.deepStrictEqual(e.map((x) => [x.step, x.kind, x.reason || null, x.text || null]), [
      [3, 'problem', 'skip', 'no phone here'],
      [2, 'problem', 'other', 'Rejected: over budget'],
      [2, 'done', null, null],
    ])
    const sd = path.join(wt, 'specs', 'in-progress', 'feat-alpha')
    steps.applySteps(sd, out, 'feat-alpha')
    const text = fs.readFileSync(path.join(sd, '02-page.md'), 'utf8')
    assert.match(text, /- \[x\] Ask Finance to approve the budget/, 'the first outcome ticks the step')
    assert.match(text, /- \[ \] Look at the banner on a phone/, 'Skip for now ticks nothing')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

// ── screenshots (phase 5) ────────────────────────────────────────────────────

const attach = require('../src/env/attach.js')
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)])

test('an image is known by its bytes, not its name or declared type', () => {
  assert.strictEqual(attach.sniffImage(PNG), 'png')
  assert.strictEqual(attach.sniffImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)])), 'jpg')
  assert.strictEqual(attach.sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])), 'webp')
  assert.strictEqual(attach.sniffImage(Buffer.from('<svg onload=alert(1)></svg>  ')), null, 'an SVG is a page, not an image')
  assert.strictEqual(attach.sniffImage(Buffer.from('GIF89a......')), null)
})

test('served: a screenshot is stored under a name the server makes, served back as an image, and its path reaches the agent', async () => {
  const { dir, wt, out } = scaffold()
  const s = await serve(dir)
  try {
    postSteps(wt, out, 3)
    const up = await fetch(s.base + 'feat-alpha/attach', json({ data: 'data:image/png;base64,' + PNG.toString('base64'), name: '../../evil.html' }))
    assert.strictEqual(up.status, 200)
    const { id } = await up.json()
    assert.match(id, /^img-[0-9a-f]{16}\.png$/, 'the client name is never used')
    assert.deepStrictEqual(fs.readdirSync(attach.attachmentsDir(out)), [id])
    const back = await fetch(s.base + `feat-alpha/attach/${id}`)
    assert.strictEqual(back.headers.get('content-type'), 'image/png')
    assert.strictEqual(back.headers.get('x-content-type-options'), 'nosniff')
    assert.ok(Buffer.from(await back.arrayBuffer()).equals(PNG))
    assert.strictEqual((await fetch(s.base + 'feat-alpha/attach/..%2F..%2Fetc')).status, 404, 'only a minted name is read back')

    const r = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s3', chip: 'failed', note: 'the banner is cut off', image: id }))
    assert.strictEqual(r.status, 200, await r.clone().text())
    const e = steps.readSteps(out, 'feat-alpha').store.entries[0]
    assert.strictEqual(e.kind, 'problem')
    assert.ok(e.text.endsWith(`Screenshot: ${path.join(attach.attachmentsDir(out), id)}`), 'the absolute path is in what the agent reads')
    assert.ok(path.isAbsolute(path.join(attach.attachmentsDir(out), id)))
    const line = thread.readThread(out).entries.find((x) => x.kind === 'reply')
    assert.strictEqual(line.image, id)
    assert.match(await (await fetch(s.base + 'feat-alpha')).text(), new RegExp(`<img src="feat-alpha/attach/${id.replace('.', '\\.')}" alt="Screenshot you sent"`))
    const missing = await fetch(s.base + 'feat-alpha/reply', json({ item: 'p2s3', chip: 'failed', image: 'img-0000000000000000.png' }))
    assert.strictEqual(missing.status, 422)
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('served: a non-image is refused 415, an oversized one 413, and neither is stored', async () => {
  const { dir, out } = scaffold()
  const s = await serve(dir)
  try {
    const html = await fetch(s.base + 'feat-alpha/attach', json({ data: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') }))
    assert.strictEqual(html.status, 415)
    const big = Buffer.concat([PNG, Buffer.alloc(attach.MAX_IMAGE_BYTES)])
    const over = await fetch(s.base + 'feat-alpha/attach', json({ data: big.toString('base64') }))
    assert.strictEqual(over.status, 413)
    assert.strictEqual(fs.existsSync(attach.attachmentsDir(out)), false, 'nothing refused was written')
  } finally {
    await s.close()
    cleanup(dir)
  }
})

test('the box offers Screenshot on a phone and Paste output at a desk', () => {
  const g = guideOf()
  const t = { version: 1, spec: 'feat-x', turn: 4, by: 'SKS 1', posted: iso(-1000), message: 'm', items: [item(3)], reply: null }
  const { foot } = page.threadPane(t, { guide: g, steps: { entries: [] }, questions: [], replyAction: 'feat-x/reply' })
  assert.match(foot, /<label class="btn quiet rb-shot" data-shot hidden>Screenshot<input type="file" accept="image\/png,image\/jpeg,image\/webp" data-shot-file data-attach="feat-x\/attach"><\/label>/)
  assert.match(foot, /<input type="hidden" name="image" value="" data-image>/)
  const css = page.turnCss()
  assert.match(css, /\.rbox \.rb-shot:not\(\[hidden\]\) \{ display:none \}/, 'no Screenshot at a desk')
  assert.match(css, /@media \(max-width: 760px\) \{\n  \.rbox \.rb-shot:not\(\[hidden\]\) \{ display:inline-flex;align-items:center \}\n  \.rbox \.rb-paste \{ display:none \}/)
})
