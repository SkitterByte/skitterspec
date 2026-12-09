'use strict'

/**
 * Manual steps worked from the spec's page (feat-spec-page-questions phase 5):
 * every phase's open steps and proof read as a guide, the `Result:` grammar,
 * the `<spec>.steps.json` store, the Steps tab and its `<spec>/step` route,
 * and `spec-env steps --apply` writing what was sent back into the phase file.
 *
 * WHAT WOULD FOOL A LOOSER VERSION OF THIS FILE: asserting that a step renders.
 * The refusals and the silences carry the weight: no Steps tab where there is
 * no step, a missing query file named and its step still shown, a corrupt
 * store that still lists the steps and takes nothing, Passed refused before a
 * result, a press for a step done since the page was drawn, and a result never
 * applied to a step whose words changed. Timestamps are computed.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const manual = require('../src/env/manual.js')
const steps = require('../src/env/steps.js')
const page = require('../src/env/specpage.js')
const { serverHooks, createReviewServer, startReviewServer, routeFor } = require('../src/env/serve.js')
const { loadEnvConfig } = require('../src/env/config.js')
const { reviewOutPath } = require('../src/env/review.js')

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString()

const STEPS_PHASE = `# Phase 2 — The domain 🔄

> **Status:** In progress

## Tasks

- [x] Build it

## Manual steps

- [x] Already done

- [ ] Check the API is up
  - Where: any terminal

  \`\`\`sh
  curl -s https://x.example/health
  \`\`\`

  - Result: status is healthy

  \`\`\`sql
  SELECT 1;
  \`\`\`

- [ ] Look at the badge in the portal
  - Result: the badge is green

- [ ] Tell the team <b>it is live</b>

## Proof

**Hypothesis:** searches answer in under 400 ms.
**Query:** \`queries/p95.kql\`
**Expected:** p95 under 400 ms on every day
**Actual:** —
**Evidence:** —

\`\`\`sh
az monitor app-insights query --analytics-query "$(cat queries/p95.kql)"
\`\`\`

- [ ] Passed
`

const LATER_PHASE = `# Phase 3 — Later ⬜

## Tasks

- [ ] Build more

## Manual steps

- [ ] A later step
`

function scratch(files) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-steps-')))
  fs.writeFileSync(path.join(dir, '.git'), 'gitdir: elsewhere\n')
  const sd = path.join(dir, 'specs', 'in-progress', 'feat-x')
  fs.mkdirSync(sd, { recursive: true })
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), body)
  }
  return { dir, sd, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

const specFiles = (extra = {}) => ({
  'specs/in-progress/feat-x/00-overview.md': '# feat-x\n',
  'specs/in-progress/feat-x/01-done.md': '# Phase 1 — Done ✅\n\n> **Status:** Done\n\n## Manual steps\n\n- [ ] left open in a done phase\n',
  'specs/in-progress/feat-x/02-domain.md': STEPS_PHASE,
  'specs/in-progress/feat-x/03-later.md': LATER_PHASE,
  'queries/p95.kql': 'requests\n| where name == "GET /search"\n',
  ...extra,
})

// ── the guide ────────────────────────────────────────────────────────────────

test('the guide reads every unfinished phase in order, its open steps and its proof', () => {
  const s = scratch(specFiles())
  try {
    const g = manual.guide(s.sd)
    assert.deepStrictEqual(g.map((p) => p.n), [2, 3])
    assert.deepStrictEqual(g[0].steps.map((x) => x.n), [2, 3, 4])
    assert.deepStrictEqual(g[1].steps.map((x) => x.text), ['A later step'])
    assert.strictEqual(manual.guideCount(g), 5)
    // Phase 2 is in progress with every task built, so it is stopped at its steps.
    assert.strictEqual(manual.guideNeedsReader(g), true)
  } finally {
    s.cleanup()
  }
})

test('Result: after a script is that script\'s; before any script it is the step\'s; Where: and the desk are read', () => {
  const g = manual.guideSteps(STEPS_PHASE.split('\n'))
  const api = g[1]
  assert.strictEqual(api.where, 'any terminal')
  assert.deepStrictEqual(api.scripts.map((x) => x.result), ['status is healthy', null])
  assert.strictEqual(api.wantsResult, false)
  assert.strictEqual(api.desk, true)
  const badge = g[2]
  assert.strictEqual(badge.result, 'the badge is green')
  assert.strictEqual(badge.wantsResult, true)
  assert.strictEqual(badge.desk, false)
  // A step that asks for nothing back has no result box and no fields.
  assert.deepStrictEqual([g[3].where, g[3].result, g[3].wantsResult, g[3].scripts.length], [null, null, false, 0])
})

test('a proof shows its query file inline; a missing one is named and the step still shown', () => {
  const s = scratch(specFiles())
  try {
    const proof = manual.guide(s.sd)[0].proof
    assert.match(proof.queryFile.text, /GET \/search/)
    fs.rmSync(path.join(s.dir, 'queries', 'p95.kql'))
    const g = manual.guide(s.sd)
    assert.deepStrictEqual(g[0].proof.queryFile, { missing: true })
    const html = page.stepsPane(g, { entries: [] }, { action: 'feat-x/step', focus: { phase: 2, step: 0 } })
    assert.match(html, /The query file <code class="mono">queries\/p95\.kql<\/code> is not in/)
    assert.match(html, /searches answer in under 400 ms/)
  } finally {
    s.cleanup()
  }
})

test('a query path that leaves the repo is never read', () => {
  const s = scratch(specFiles())
  try {
    assert.deepStrictEqual(manual.readQueryFile(s.sd, '../../../../etc/passwd'), { missing: true })
    assert.deepStrictEqual(manual.readQueryFile(s.sd, '/etc/passwd'), { missing: true })
  } finally {
    s.cleanup()
  }
})

test('a step added mid-run is on the next read: nothing is cached', () => {
  const s = scratch(specFiles())
  try {
    assert.strictEqual(manual.guide(s.sd)[1].steps.length, 1)
    fs.appendFileSync(path.join(s.sd, '03-later.md'), '- [ ] Ask the CTO for two DNS records\n')
    assert.deepStrictEqual(manual.guide(s.sd)[1].steps.map((x) => x.text), ['A later step', 'Ask the CTO for two DNS records'])
  } finally {
    s.cleanup()
  }
})

test('stays silent: a spec with no manual steps has no Steps tab and does not open on one', () => {
  const s = scratch({ 'specs/in-progress/feat-x/01-a.md': '# Phase 1 — A 🔄\n\n## Tasks\n\n- [x] done\n' })
  try {
    const g = manual.guide(s.sd)
    assert.deepStrictEqual(g, [])
    assert.strictEqual(manual.guideCount(g), 0)
    assert.doesNotMatch(page.tabsHtml('review', { openSteps: 0 }), />Steps</)
    assert.strictEqual(page.pickTab('steps', { openSteps: 0 }), 'review')
    assert.strictEqual(page.pickTab(null, { openSteps: 0, stepsNeed: true }), 'review')
  } finally {
    s.cleanup()
  }
})

test('the tab order is Steps, Questions, Review; steps open the page only when a phase is stopped at them', () => {
  const tabs = page.tabsHtml('steps', { openSteps: 3, openQuestions: 1 })
  assert.ok(tabs.indexOf('>Steps') < tabs.indexOf('>Questions') && tabs.indexOf('>Questions') < tabs.indexOf('>Review'))
  assert.match(tabs, /Steps<b>3<\/b>/)
  assert.strictEqual(page.pickTab(null, { openSteps: 3, stepsNeed: true, openQuestions: 1 }), 'steps')
  // Steps in a later phase are listed, but do not take the page from a question.
  assert.strictEqual(page.pickTab(null, { openSteps: 3, stepsNeed: false, openQuestions: 1 }), 'questions')
  assert.strictEqual(manual.guideNeedsReader([{ inProgress: true, tasksOpen: 2, steps: [{}], proof: null }]), false)
})

test('a result written back is never a script, so the run-all script does not ask it to be run', () => {
  const text = '# Phase 1 — A 🔄\n\n## Manual steps\n\n- [ ] Check\n\n  ```sh\n  echo hi\n  ```\n\n  - Result: hi\n\n  - Sent from the page:\n\n  ```result\n  hi\n  ```\n'
  const s = scratch({ 'specs/in-progress/feat-x/01-a.md': text })
  try {
    assert.deepStrictEqual(manual.manualSteps(s.sd).steps[0].code, [{ lang: 'sh', body: 'echo hi' }])
    const g = manual.guide(s.sd)
    assert.strictEqual(g[0].steps[0].scripts.length, 1)
    assert.deepStrictEqual(g[0].steps[0].scripts[0].written, ['hi'])
  } finally {
    s.cleanup()
  }
})

// ── the store ────────────────────────────────────────────────────────────────

function guideOf() {
  return [{ n: 2, title: 'The domain', steps: manual.guideSteps(STEPS_PHASE.split('\n')).map((x, i) => ({ n: i + 1, ...x })).filter((x) => !x.done), proof: { hypothesis: 'fast', actual: null } }]
}

test('a result is stored against its phase, step and script; what is not asked for is refused', () => {
  const g = guideOf()
  const empty = { version: 1, spec: 'feat-x', entries: [] }
  const ok = steps.addStepEntry(empty, g, { phase: '2', step: '2', script: '1', kind: 'result', text: '{"status":"healthy"}' })
  assert.strictEqual(ok.ok, true)
  assert.deepStrictEqual([ok.entry.phase, ok.entry.step, ok.entry.script, ok.entry.stepText], [2, 2, 1, 'Check the API is up'])
  const refuse = (input, re) => {
    const r = steps.addStepEntry(empty, g, input)
    assert.strictEqual(r.ok, false, JSON.stringify(input))
    assert.match(r.reason, re)
  }
  refuse({ phase: 2, step: 2, script: 2, kind: 'result', text: 'x' }, /does not ask for a result from script 2/)
  refuse({ phase: 2, step: 4, script: 0, kind: 'result', text: 'x' }, /does not ask for a result/)
  refuse({ phase: 2, step: 1, kind: 'done' }, /no open step 1/) // done since the page was drawn
  refuse({ phase: 9, step: 2, kind: 'done' }, /no open step 2/)
  refuse({ phase: 2, step: 3, kind: 'result', text: '   ' }, /needs its text/)
  refuse({ phase: 2, step: 3, kind: 'result', text: 'x'.repeat(steps.MAX_RESULT + 1) }, /at most/)
  refuse({ phase: 2, step: 3, kind: 'delete' }, /a result, a Done or a Passed/)
  refuse({ phase: 2, step: 0, kind: 'done' }, /proof is passed, not done/)
})

test('Passed is refused until the proof has a result, and a second press is the first', () => {
  const g = guideOf()
  let store = { version: 1, spec: 'feat-x', entries: [] }
  const early = steps.addStepEntry(store, g, { phase: 2, step: 0, kind: 'passed' })
  assert.strictEqual(early.ok, false)
  assert.match(early.reason, /send the proof's result first/)
  store = steps.addStepEntry(store, g, { phase: 2, step: 0, kind: 'result', text: 'p95 318' }).store
  const passed = steps.addStepEntry(store, g, { phase: 2, step: 0, kind: 'passed' })
  assert.strictEqual(passed.ok, true)
  const again = steps.addStepEntry(passed.store, g, { phase: 2, step: 0, kind: 'passed' })
  assert.strictEqual(again.repeat, true)
  assert.strictEqual(again.entry.id, passed.entry.id)
})

test('a corrupt store is reported, never read as empty, and the page still lists the steps', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    fs.writeFileSync(steps.stepsPath(out), '{ not json')
    const read = steps.readSteps(out, 'feat-x')
    assert.strictEqual(read.corrupt, true)
    const html = page.stepsPane(manual.guide(s.sd), read.store, { action: 'feat-x/step', corrupt: true })
    assert.match(html, /could not be read/)
    assert.match(html, /Check the API is up/)
    const applied = steps.applySteps(s.sd, out, 'feat-x')
    assert.strictEqual(applied.corrupt, true)
    assert.strictEqual(fs.readFileSync(steps.stepsPath(out), 'utf8'), '{ not json')
  } finally {
    s.cleanup()
  }
})

// ── applying ─────────────────────────────────────────────────────────────────

test('--apply ticks a Done, writes each result under its script, and fills the proof', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const g = manual.guide(s.sd)
    let store = steps.readSteps(out, 'feat-x').store
    for (const input of [
      { phase: 2, step: 2, script: 1, kind: 'result', text: '{"status":"healthy"}' },
      { phase: 2, step: 3, kind: 'result', text: 'green' },
      { phase: 2, step: 2, kind: 'done' },
      { phase: 2, step: 0, kind: 'result', text: 'day p95\n2026-12-14 318' },
    ]) {
      const r = steps.addStepEntry(store, g, input, { at: iso(-1000) })
      assert.strictEqual(r.ok, true, r.reason)
      store = r.store
    }
    steps.writeSteps(out, store)
    const res = steps.applySteps(s.sd, out, 'feat-x')
    assert.strictEqual(res.applied.length, 4)
    assert.deepStrictEqual(res.skipped, [])
    const text = fs.readFileSync(path.join(s.sd, '02-domain.md'), 'utf8')
    assert.match(text, /- \[x\] Check the API is up/)
    assert.match(text, /- \[ \] Look at the badge/)
    // The result sits after its script's Result: line and before the next script.
    const at = (re) => text.search(re)
    assert.ok(at(/- Result: status is healthy/) < at(/```result\n  \{"status":"healthy"\}/))
    assert.ok(at(/```result\n  \{"status":"healthy"\}/) < at(/```sql/))
    assert.match(text, /- Result: the badge is green\n\n  - Sent from the page, [^\n]+:\n\n  ```result\n  green\n  ```/)
    assert.match(text, /\*\*Actual:\*\* day p95 … \(2 lines, see Evidence\)/)
    assert.match(text, /\*\*Evidence:\*\* `evidence\/phase-2-\d{4}-\d{2}-\d{2}\.txt`/)
    assert.match(text, /^- \[ \] Passed$/m) // only the reader's press passes it
    assert.ok(fs.readdirSync(path.join(s.sd, 'evidence')).some((f) => /^phase-2-/.test(f)))
    // Applied entries are not applied twice.
    assert.strictEqual(steps.waitingEntries(steps.readSteps(out, 'feat-x').store).length, 0)
    assert.strictEqual(steps.applySteps(s.sd, out, 'feat-x').applied.length, 0)
    // The phase file still reads as the same steps, results kept out of the scripts.
    assert.deepStrictEqual(manual.guide(s.sd)[0].steps.map((x) => x.n), [3, 4])
  } finally {
    s.cleanup()
  }
})

test('a press that lands while --apply runs is kept, never written over', () => {
  const s = scratch(specFiles())
  const real = fs.writeFileSync
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const g = manual.guide(s.sd)
    const first = steps.addStepEntry(steps.readSteps(out, 'feat-x').store, g, { phase: 2, step: 3, kind: 'result', text: 'green' }, { at: iso(-1000) })
    steps.writeSteps(out, first.store)
    let pressed = false
    // The page takes a Done while apply is writing the phase file.
    fs.writeFileSync = function (file, ...rest) {
      const r = real.call(this, file, ...rest)
      if (!pressed && String(file).endsWith('.md')) {
        pressed = true
        const now = steps.readSteps(out, 'feat-x').store
        steps.writeSteps(out, steps.addStepEntry(now, g, { phase: 2, step: 2, kind: 'done' }, { at: iso(-10) }).store)
      }
      return r
    }
    assert.strictEqual(steps.applySteps(s.sd, out, 'feat-x').applied.length, 1)
    fs.writeFileSync = real
    const after = steps.readSteps(out, 'feat-x').store
    assert.deepStrictEqual(after.entries.map((e) => [e.kind, Boolean(e.appliedAt)]), [['result', true], ['done', false]])
    assert.strictEqual(steps.waitingEntries(after).length, 1)
  } finally {
    fs.writeFileSync = real
    s.cleanup()
  }
})

test('a press is not applied to a step whose words changed since it was sent', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const r = steps.addStepEntry(steps.readSteps(out, 'feat-x').store, manual.guide(s.sd), { phase: 2, step: 3, kind: 'done' })
    steps.writeSteps(out, r.store)
    const file = path.join(s.sd, '02-domain.md')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Look at the badge in the portal', 'Look at the banner instead'))
    const res = steps.applySteps(s.sd, out, 'feat-x')
    assert.strictEqual(res.applied.length, 0)
    assert.match(res.skipped[0].skipped, /words changed/)
    assert.match(fs.readFileSync(file, 'utf8'), /- \[ \] Look at the banner instead/)
  } finally {
    s.cleanup()
  }
})

// ── the page ─────────────────────────────────────────────────────────────────

test('one step a screen: its scripts in full with Copy, a result box where one is asked for, Done only where none is; all escaped', () => {
  const g = guideOf()
  const html = page.stepsPane(g, { entries: [] }, { action: 'feat-x/step', focus: { phase: 2, step: 2 } })
  assert.match(html, /class="steps-wrap has-step"/)
  assert.match(html, /curl -s https:\/\/x\.example\/health/)
  assert.match(html, /SELECT 1;/)
  assert.strictEqual((html.match(/data-copy hidden/g) || []).length, 2)
  assert.strictEqual((html.match(/name="kind" value="result"/g) || []).length, 1)
  assert.match(html, /A good result<\/span><div>status is healthy/)
  assert.match(html, /At the desk/)
  assert.doesNotMatch(html, /name="kind" value="done"/, 'a step that asks for a result is finished by sending it')
  assert.match(html, /When the agent passes it, the step is done/)
  assert.match(html, /leave out secrets/)
  const plain = page.stepsPane(g, { entries: [] }, { action: 'feat-x/step', focus: { phase: 2, step: 4 } })
  assert.match(plain, /Tell the team &lt;b&gt;it is live&lt;\/b&gt;/)
  assert.doesNotMatch(plain, /value="result"/)
  assert.match(plain, /name="kind" value="done"/, 'stays: a step that asks for nothing keeps Done')
  assert.doesNotMatch(plain, /At the desk/)
})

test('the index says what each row opens onto: its scripts, a result asked for, and a tap', () => {
  const g = guideOf()
  const html = page.stepsPane(g, { entries: [] }, { action: 'feat-x/step' })
  assert.match(html, /2 scripts · send its result · tap to open/)
  assert.match(html, /class="small hint">tap to open</)
  assert.match(html, /class="go" aria-hidden="true">›</)
  const one = page.stepsPane(
    [{ n: 1, title: 'x', steps: [{ n: 1, text: 'Run it', scripts: [{ lang: 'sql', body: 'SELECT 1;', result: 'one row' }], wantsResult: false }], proof: null }],
    { entries: [] },
    { action: 'a' },
  )
  assert.match(one, /sql script · send its result · tap to open/)
})

test('a proof\'s Passed stays disabled until a result is in', () => {
  const g = guideOf()
  const before = page.stepsPane(g, { entries: [] }, { action: 'a', focus: { phase: 2, step: 0 } })
  assert.match(before, /type="submit" disabled>Passed/)
  const store = { entries: [{ id: 'e1', phase: 2, step: 0, script: 0, kind: 'result', text: 'p95 318', at: iso(-1000), appliedAt: null }] }
  const after = page.stepsPane(g, store, { action: 'a', focus: { phase: 2, step: 0 } })
  assert.match(after, /type="submit">Passed/)
  assert.match(after, /p95 318/)
})

test('routeFor: the step route is POST-only and two deep; a step reference rides the tab', () => {
  assert.deepStrictEqual(routeFor('/tok/feat-x/step', { token: 'tok' }), { kind: 'step', spec: 'feat-x' })
  assert.deepStrictEqual(routeFor('/tok/feat-x?tab=steps&step=2.P', { token: 'tok' }), { kind: 'spec', spec: 'feat-x', branch: false, tab: 'steps', step: '2.P' })
  assert.deepStrictEqual(page.parseStepRef('2.P'), { phase: 2, step: 0 })
  assert.deepStrictEqual(page.parseStepRef('5.3'), { phase: 5, step: 3 })
  assert.strictEqual(page.parseStepRef('5.x'), null)
})

// ── served ───────────────────────────────────────────────────────────────────

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
}

function served() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-stepsrv-')))
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.email', 'test@example.com')
  git(dir, 'config', 'user.name', 'Test')
  fs.mkdirSync(path.join(dir, 'specs', '.core'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'specs', '.core', 'env.config.json'),
    JSON.stringify({ baseBranch: 'main', docker: { enabled: false }, branch: { pattern: '{type}/{slug}' }, review: { reader: 'local', serve: 'never' } }),
  )
  fs.writeFileSync(path.join(dir, '.gitignore'), '/.spec-env/\n')
  for (const [name, body] of Object.entries(specFiles())) {
    const to = path.join(dir, name.replace('feat-x', 'feat-alpha'))
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.writeFileSync(to, body)
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'init')
  git(dir, 'branch', '-M', 'main')
  const wt = path.resolve(dir, `../${path.basename(dir)}-wt`, 'alpha')
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/alpha', wt)
  return {
    dir,
    out: reviewOutPath(dir, 'feat-alpha', null),
    cleanup() {
      try {
        git(dir, 'worktree', 'prune')
      } catch {}
      fs.rmSync(dir, { recursive: true, force: true })
      fs.rmSync(path.resolve(dir, `../${path.basename(dir)}-wt`), { recursive: true, force: true })
    },
  }
}

async function serve(dir, token = 'tok123') {
  const { config } = loadEnvConfig(dir)
  const server = createReviewServer({ ...serverHooks(dir, config), token })
  const addr = await startReviewServer(server, { port: 0, host: '127.0.0.1' })
  return { base: `http://127.0.0.1:${addr.port}/${token}/`, port: addr.port, close: () => new Promise((r) => server.close(r)) }
}

const form = (fields) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })

test('served: the page opens on Steps, a form result is stored and sent back to its step, a bad one writes nothing', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const first = await fetch(srv.base + 'feat-alpha')
    const html = await first.text()
    assert.match(html, /<title>Steps · feat-alpha<\/title>/)
    assert.match(html, /Phase 2: The domain/)
    assert.match(html, /Phase 3: Later/)
    const one = await (await fetch(srv.base + 'feat-alpha?tab=steps&step=2.2')).text()
    assert.match(one, /action="feat-alpha\/step"/)
    assert.match(one, /navigator\.clipboard/)

    const sent = await fetch(srv.base + 'feat-alpha/step', form({ phase: '2', step: '2', script: '1', kind: 'result', text: 'healthy' }))
    assert.strictEqual(sent.status, 303)
    assert.strictEqual(sent.headers.get('location'), '/tok123/feat-alpha?tab=steps&step=2.2')
    assert.strictEqual(steps.readSteps(s.out, 'feat-alpha').store.entries.length, 1)
    const after = await (await fetch(srv.base + 'feat-alpha?tab=steps&step=2.2')).text()
    assert.match(after, /Result, sent/)
    assert.match(after, /Send a new result/)

    const bad = await fetch(srv.base + 'feat-alpha/step', form({ phase: '2', step: '0', kind: 'passed' }))
    // Refused, it goes back to the step's own address, so the page's relative
    // links and forms resolve as they do everywhere else, and says why there.
    assert.strictEqual(bad.status, 303)
    const back = bad.headers.get('location')
    assert.match(back, /\/tok123\/feat-alpha\?tab=steps&step=2\.P&err=[0-9a-f]{8}$/)
    const shown = await (await fetch(`http://127.0.0.1:${srv.port}${back}`)).text()
    assert.match(shown, /role="alert">send the proof&#39;s result first/)
    assert.match(shown, /action="feat-alpha\/step"/)
    assert.doesNotMatch(await (await fetch(`http://127.0.0.1:${srv.port}/tok123/feat-alpha?tab=steps&err=00000000`)).text(), /role="alert"/, 'an unknown id shows nothing')
    assert.strictEqual(steps.readSteps(s.out, 'feat-alpha').store.entries.length, 1)

    const json = await fetch(srv.base + 'feat-alpha/step', { method: 'POST', body: JSON.stringify({ phase: 2, step: 3, kind: 'done' }) })
    assert.strictEqual(json.status, 200)
    assert.deepStrictEqual(Object.keys(await json.json()).sort(), ['id', 'phase', 'step'])
  } finally {
    await srv.close()
    s.cleanup()
  }
})

test('served: the step route refuses a GET, a missing token and an unknown spec', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    assert.strictEqual((await fetch(srv.base + 'feat-alpha/step')).status, 404)
    assert.strictEqual((await fetch(`http://127.0.0.1:${srv.port}/feat-alpha/step`, form({ phase: '2', step: '3', kind: 'done' }))).status, 404)
    assert.strictEqual((await fetch(srv.base + 'feat-nobody/step', form({ phase: '2', step: '3', kind: 'done' }))).status, 404)
    assert.strictEqual(steps.readSteps(s.out, 'feat-alpha').present, false)
  } finally {
    await srv.close()
    s.cleanup()
  }
})

// ── phase 7: steps answered while the run waits ──────────────────────────────

const { waitForPass } = require('../src/env/review.js')

const LIVE_PHASE = `# Phase 4 — Live 🔄

## Manual steps

- [ ] Check it refuses a bad token

  \`\`\`sh replaced
  curl -s -H 'Authorization: Bearer wrong' https://x.example/session
  \`\`\`

  \`\`\`ps1
  Invoke-WebRequest https://x.example/session -Headers @{ Authorization = 'Bearer wrong' }
  \`\`\`

  - Result: it prints 401

- [ ] Ask the CTO for the DNS records
  - Waiting on: the CTO — the records are added

  \`\`\`text
  Hi, could you add a CNAME for {{Host}} pointing at {{Target}}? Thanks!
  \`\`\`

- [ ] Wait for the soak
  - Waiting on: a week in Prod
`

function liveGuide() {
  return [{ n: 4, title: 'Live', steps: manual.guideSteps(LIVE_PHASE.split('\n')).map((x, i) => ({ n: i + 1, ...x })), proof: null }]
}

test('the grammar: a message with named blanks, Waiting on:, and a replaced script that asks for nothing', () => {
  const [one, two, three] = liveGuide()[0].steps
  assert.deepStrictEqual(one.scripts.map((s) => [s.lang, s.replaced, s.result]), [['sh', true, null], ['ps1', false, 'it prints 401']])
  assert.strictEqual(one.desk, true)
  assert.deepStrictEqual(two.message.blanks, ['Host', 'Target'])
  assert.strictEqual(two.waitingOn, 'the CTO — the records are added')
  assert.deepStrictEqual(two.scripts, [], 'a message is not a script')
  assert.strictEqual(three.waitingOn, 'a week in Prod')
  // Neither a message nor a replaced script is run by the run-all script.
  const s = scratch({ 'specs/in-progress/feat-x/04-live.md': LIVE_PHASE })
  try {
    const found = manual.manualSteps(s.sd)
    assert.deepStrictEqual(found.steps.map((x) => x.code.map((b) => b.lang)), [['ps1'], [], []])
  } finally {
    s.cleanup()
  }
})

test('a problem is taken from every step that sends something back, with a known reason', () => {
  const g = liveGuide()
  const empty = { version: 1, spec: 'feat-x', entries: [] }
  const p = steps.addStepEntry(empty, g, { phase: 4, step: 1, script: 2, kind: 'problem', reason: 'error', text: 'Invoke-WebRequest : not found' })
  assert.strictEqual(p.ok, true, p.reason)
  assert.deepStrictEqual([p.entry.kind, p.entry.reason, p.entry.script, p.entry.text], ['problem', 'error', 2, 'Invoke-WebRequest : not found'])
  assert.strictEqual(steps.addStepEntry(empty, g, { phase: 4, step: 2, kind: 'problem', reason: 'no' }).ok, true, 'what happened is optional')
  assert.match(steps.addStepEntry(empty, g, { phase: 4, step: 1, kind: 'problem', reason: 'boom' }).reason, /say what went wrong/)
  assert.match(steps.addStepEntry(empty, g, { phase: 4, step: 1, script: 9, kind: 'problem', reason: 'error' }).reason, /no script 9/)
  // A replaced script takes no result: the one that replaced it does.
  assert.match(steps.addStepEntry(empty, g, { phase: 4, step: 1, script: 1, kind: 'result', text: '200' }).reason, /does not ask for a result from script 1/)
})

test('a message is sent filled: from the page script, or from its blanks with script off; never with one left', () => {
  const g = liveGuide()
  const empty = { version: 1, spec: 'feat-x', entries: [] }
  const viaBlanks = steps.addStepEntry(empty, g, { phase: 4, step: 2, kind: 'sent', 'blank:Host': 'demo', 'blank:Target': 'x.azurefd.net' })
  assert.strictEqual(viaBlanks.ok, true, viaBlanks.reason)
  assert.strictEqual(viaBlanks.entry.text, 'Hi, could you add a CNAME for demo pointing at x.azurefd.net? Thanks!')
  assert.match(steps.addStepEntry(empty, g, { phase: 4, step: 2, kind: 'sent', 'blank:Host': 'demo' }).reason, /fill every blank/)
  assert.match(steps.addStepEntry(empty, g, { phase: 4, step: 3, kind: 'sent', text: 'hi' }).reason, /no message to send/)
  const again = steps.addStepEntry(viaBlanks.store, g, { phase: 4, step: 2, kind: 'sent', text: 'something else' })
  assert.strictEqual(again.repeat, true, 'a message is sent once')
})

test('the wait wakes on a press that arrives in its window, and never on one sent before it', async () => {
  const g = guideOf()
  const since = iso(-1000)
  let store = steps.addStepEntry({ version: 1, spec: 'feat-x', entries: [] }, g, { phase: 2, step: 3, kind: 'result', text: 'old' }, { at: iso(-60000) }).store
  let naps = 0
  const result = await waitForPass(() => ({ pending: store, corrupt: false }), since, {
    itemsOf: steps.heldEntries,
    sleep: async () => {
      naps++
      // The store gains a press part-way through the wait.
      if (naps === 2) store = steps.addStepEntry(store, g, { phase: 2, step: 2, script: 1, kind: 'result', text: '{"status":"healthy"}' }, { at: iso() }).store
    },
  })
  assert.strictEqual(result.state, 'arrived')
  assert.strictEqual(result.code, store.entries[1].id)
  assert.strictEqual(naps, 2)
})

test('two presses in one window are both read, and a read one is not read again', () => {
  const g = guideOf()
  let store = { version: 1, spec: 'feat-x', entries: [] }
  for (const input of [
    { phase: 2, step: 2, script: 1, kind: 'result', text: 'healthy' },
    { phase: 2, step: 3, kind: 'result', text: 'green' },
  ]) store = steps.addStepEntry(store, g, input, { at: iso() }).store
  const ids = store.entries.map((e) => e.id)
  const first = steps.claimEntries(store, ids, { at: iso() })
  assert.deepStrictEqual(first.claimed.map((e) => e.id), ids)
  assert.deepStrictEqual(steps.heldEntries(first.store), [])
  assert.deepStrictEqual(steps.claimEntries(first.store, ids, { at: iso() }).claimed, [])
  const printed = steps.formatClaimed('feat-x', first.claimed.map((e) => ({ ...e, expected: steps.expectedFor(g, e) })))
  assert.match(printed, /read 2 presses/)
  assert.match(printed, /a good result: status is healthy/)
  assert.match(printed, /a good result: the badge is green/)
})

test('a judgement is shown under its result on the page, and written back with it', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const g = manual.guide(s.sd)
    let store = steps.addStepEntry(steps.readSteps(out, 'feat-x').store, g, { phase: 2, step: 2, script: 1, kind: 'result', text: '200' }, { at: iso(-500) }).store
    const id = store.entries[0].id
    // Sent, then read, then judged (decision 25).
    assert.match(page.stepsPane(g, store, { action: 'a', focus: { phase: 2, step: 2 } }), /Sent\. The agent reads it when its run next looks\./)
    store = steps.claimEntries(store, [id], { at: iso(-400) }).store
    assert.match(page.stepsPane(g, store, { action: 'a', focus: { phase: 2, step: 2 } }), /Read by the agent/)
    assert.match(steps.judgeEntry(store, id, { verdict: 'maybe', why: 'x', at: iso() }).reason, /one of pass, fail, problem/)
    assert.match(steps.judgeEntry(store, id, { verdict: 'fail', why: ' ', at: iso() }).reason, /say why/)
    const j = steps.judgeEntry(store, id, { verdict: 'fail', why: 'A bad token got in (200, not 401). I will fix the auth setting.', at: iso() })
    assert.strictEqual(j.ok, true)
    store = j.store
    const html = page.stepsPane(g, store, { action: 'a', focus: { phase: 2, step: 2 } })
    assert.match(html, /<p class="vd fail"><strong>Fail\.<\/strong> A bad token got in \(200, not 401\)\. I will fix the auth setting\./)
    // A sent result is read-only; another is behind "Send a new result".
    assert.match(html, /<details class="again"><summary class="btn">Send a new result<\/summary>/)
    steps.writeSteps(out, store)
    steps.applySteps(s.sd, out, 'feat-x')
    const text = fs.readFileSync(path.join(s.sd, '02-domain.md'), 'utf8')
    assert.match(text, /```result\n  200\n  ```\n\n  - Judged fail: A bad token got in/)
    assert.strictEqual(manual.guide(s.sd)[0].steps[0].scripts.length, 2, 'the judgement is a record, not a script')
  } finally {
    s.cleanup()
  }
})

test('a problem is written under its script and ticks nothing; a draft never sent leaves the store empty', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const g = manual.guide(s.sd)
    const html = page.stepsPane(g, steps.readSteps(out, 'feat-x').store, { action: 'feat-x/step', focus: { phase: 2, step: 2 } })
    // The draft is the browser's: the box carries its key, and nothing is stored until Send.
    assert.match(html, /data-draft="feat-x\/step#2\.2\.1"/)
    assert.match(html, /<details class="wrong"><summary class="btn quiet">Something went wrong<\/summary>/)
    assert.match(html, /value="error" checked>.*It gave an error/)
    assert.deepStrictEqual(steps.readSteps(out, 'feat-x').store.entries, [])
    const r = steps.addStepEntry(steps.readSteps(out, 'feat-x').store, g, { phase: 2, step: 2, script: 1, kind: 'problem', reason: 'cannot', text: 'curl: not found' }, { at: iso() })
    steps.writeSteps(out, r.store)
    const shown = page.stepsPane(g, r.store, { action: 'a', focus: { phase: 2, step: 2 } })
    assert.match(shown, /Problem, sent [^<]+: i could not run it/)
    steps.applySteps(s.sd, out, 'feat-x')
    const text = fs.readFileSync(path.join(s.sd, '02-domain.md'), 'utf8')
    assert.match(text, /- Problem from the page, [^:]+:\d\d UTC: I could not run it\n\n  ```result\n  curl: not found\n  ```/)
    assert.match(text, /- \[ \] Check the API is up/, 'a problem ticks nothing')
  } finally {
    s.cleanup()
  }
})

test('the page: a message fills its blanks, a waiting step offers what happened, a replaced script has no box', () => {
  const g = liveGuide()
  const empty = { version: 1, spec: 'feat-x', entries: [] }
  const msg = page.stepsPane(g, empty, { action: 'a', focus: { phase: 4, step: 2 } })
  assert.match(msg, /<mark data-b="Host">Host<\/mark>/)
  assert.match(msg, /name="blank:Host" required data-blank="Host"/)
  assert.match(msg, /data-needs-blanks>I have sent it<\/button>/)
  assert.doesNotMatch(msg, /The records are added<\/button>/, 'the wait is offered once the message is sent')
  const sent = steps.addStepEntry(empty, g, { phase: 4, step: 2, kind: 'sent', 'blank:Host': 'demo', 'blank:Target': 't' }, { at: iso() }).store
  const waiting = page.stepsPane(g, sent, { action: 'a', focus: { phase: 4, step: 2 } })
  assert.match(waiting, /Waiting on the CTO/)
  assert.match(waiting, /What you sent/)
  assert.match(waiting, /type="submit">The records are added<\/button>/)
  assert.match(waiting, /value="no" checked>.*They said no/)
  const soak = page.stepsPane(g, empty, { action: 'a', focus: { phase: 4, step: 3 } })
  assert.match(soak, /type="submit">This has happened<\/button>/)
  const old = page.stepsPane(g, empty, { action: 'a', focus: { phase: 4, step: 1 } })
  assert.match(old, /<section class="ex old">.*<span class="chip push">Replaced<\/span>/)
  assert.strictEqual((old.match(/name="kind" value="result"/g) || []).length, 1, 'only the new script takes a result')
})

test('served: a problem posted from the form keeps its reason, and lands back on its step', async () => {
  const s = served()
  const srv = await serve(s.dir)
  try {
    const res = await fetch(srv.base + 'feat-alpha/step', form({ phase: '2', step: '2', script: '1', kind: 'problem', reason: 'off', text: 'it printed nothing' }))
    assert.strictEqual(res.status, 303, await res.text())
    assert.match(res.headers.get('location'), /\/tok123\/feat-alpha\?tab=steps&step=2\.2$/)
    const stored = steps.readSteps(s.out, 'feat-alpha').store.entries
    assert.deepStrictEqual(stored.map((e) => [e.kind, e.reason, e.script, e.text]), [['problem', 'off', 1, 'it printed nothing']])
    const page = await (await fetch(srv.base + 'feat-alpha?tab=steps&step=2.2')).text()
    assert.match(page, /Problem, sent [^<]+: it ran, but something looks off/)
    // A form field named like a prototype key is only a field.
    const odd = await fetch(srv.base + 'feat-alpha/step', form({ phase: '2', step: '2', kind: 'done', __proto__x: '1', constructor: 'x' }))
    assert.strictEqual(odd.status, 303)
  } finally {
    await srv.close()
    s.cleanup()
  }
})

// ── a step finished by its result (feat-turn-page phase 3) ───────────────────

test('a field wrapped over several lines keeps them all, and stops at the next bullet or a blank line', () => {
  const text = '# Phase 1 — A 🔄\n\n## Manual steps\n\n- [ ] Answer from the hub\n  - Where: the hub on a phone,\n    a spec in Needs you\n  - Result: the card moves to Running, then back to\n    Needs you with the next item\n\n  - Sent from the page:\n'
  const [s] = manual.guideSteps(text.split('\n'))
  assert.strictEqual(s.where, 'the hub on a phone, a spec in Needs you')
  assert.strictEqual(s.result, 'the card moves to Running, then back to Needs you with the next item')
  const one = manual.guideSteps('# P\n\n## Manual steps\n\n- [ ] Look\n  - Result: green\n- [ ] Next\n'.split('\n'))
  assert.strictEqual(one[0].result, 'green', 'stays silent: an unwrapped field reads as before')
})

test('a step with nothing to run asks what you saw, not what it printed', () => {
  const g = guideOf()
  const badge = page.stepsPane(g, { entries: [] }, { action: 'a', focus: { phase: 2, step: 3 } })
  assert.match(badge, /placeholder="Say what you saw"/)
  assert.doesNotMatch(badge, /name="kind" value="done"/)
  const api = page.stepsPane(g, { entries: [] }, { action: 'a', focus: { phase: 2, step: 2 } })
  assert.match(api, /placeholder="Paste what it printed"/)
})

test('--apply ticks a step once its asked-for result passes, and never on a fail or before a verdict', () => {
  const s = scratch(specFiles())
  try {
    const out = path.join(s.dir, 'feat-x.html')
    const g = manual.guide(s.sd)
    let store = steps.readSteps(out, 'feat-x').store
    const add = (input) => {
      const r = steps.addStepEntry(store, g, input, { at: iso(-1000) })
      assert.strictEqual(r.ok, true, r.reason)
      store = r.store
      return r.entry.id
    }
    const badge = add({ phase: 2, step: 3, kind: 'result', text: 'green' })
    const api = add({ phase: 2, step: 2, script: 1, kind: 'result', text: 'unhealthy' })
    steps.writeSteps(out, store)
    steps.applySteps(s.sd, out, 'feat-x')
    const file = path.join(s.sd, '02-domain.md')
    assert.match(fs.readFileSync(file, 'utf8'), /- \[ \] Look at the badge/, 'no verdict yet: not ticked')

    // Judged after it was written back: the next apply still ticks it.
    store = steps.readSteps(out, 'feat-x').store
    store = steps.judgeEntry(store, badge, { verdict: 'pass', why: 'green', at: iso() }).store
    store = steps.judgeEntry(store, api, { verdict: 'fail', why: 'unhealthy', at: iso() }).store
    steps.writeSteps(out, store)
    const res = steps.applySteps(s.sd, out, 'feat-x')
    const text = fs.readFileSync(file, 'utf8')
    assert.match(text, /- \[x\] Look at the badge/)
    assert.match(text, /- \[ \] Check the API is up/, 'a fail ticks nothing')
    assert.ok(res.files.includes(file))
  } finally {
    s.cleanup()
  }
})
