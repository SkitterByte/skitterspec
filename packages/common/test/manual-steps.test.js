'use strict'

/**
 * `spec-env manual` (feat-manual-steps-inline phase 1): a phase's open manual
 * steps, printed with every command verbatim, and a run-all script per shell.
 *
 * The parser is a twin of sync-core's, so the first test holds the two to the
 * same answers. The scripts are run for real: a marker that never prints, or a
 * pause that never pauses, is the failure that matters.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const manual = require('../src/env/manual.js')
const core = require('../../sync-core/src/manual-steps.js')

function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-manual-'))
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) }
}

const PHASE = (n, mark, body) => `# Phase ${n} — Phase ${n} title ${mark}

> Spec: [00-overview.md](00-overview.md) · **Status:** ${mark === '✅' ? 'Done' : mark === '🔄' ? 'In progress' : 'Not started'}

**Goal:** a goal.

## Tasks

- [x] Build it

${body}`

const STEPS = `## Manual steps

- [x] Already done

  \`\`\`sh
  echo done before
  \`\`\`

- [ ] Add the spike hook to the settings, merging with what is
      there already

  \`\`\`json
  { "hooks": {} }
  \`\`\`

- [ ] Clear the log

  \`\`\`sh
  node spike.cjs clean
  \`\`\`

- [ ] Look at the hub
  - [ ] a nested box is part of the step above
- [~] In progress counts as open

## Notes

\`\`\`md
## Manual steps
- [ ] an example inside a fence is not a step
\`\`\`
`

// ── the twin ───────────────────────────────────────────────────────────────

test('the parser agrees with sync-core on every fixture', () => {
  const fixtures = [
    STEPS,
    '## Manual steps\n\nnothing here\n',
    '# no section at all\n\n- [ ] a task\n',
    '## Manual steps\n\n- [ ] one\n\n  ````sh\n  echo ```\n  ````\n\n- [X] two\n',
    '## Manual steps\n\n  - [ ] indented\n  - [ ] twice\n### Sub\n\n  ```kql\n  T | take 1\n  ```\n',
  ]
  for (const f of fixtures) assert.deepStrictEqual(manual.parseManualSteps(f.split('\n')), core.parseManualSteps(f.split('\n')), f.slice(0, 40))
})

// ── which phase ────────────────────────────────────────────────────────────

function specWith(phases) {
  const s = scratch()
  fs.writeFileSync(path.join(s.dir, '00-overview.md'), '# Spec\n')
  phases.forEach((body, i) => fs.writeFileSync(path.join(s.dir, `0${i + 1}-p${i + 1}.md`), body))
  return s
}

test('finds the first unfinished phase with open steps, numbered as the file reads', () => {
  const s = specWith([PHASE(1, '✅', STEPS), PHASE(2, '🔄', STEPS), PHASE(3, '⬜', STEPS)])
  try {
    const found = manual.manualSteps(s.dir)
    assert.strictEqual(found.phase.n, 2)
    assert.strictEqual(found.phase.title, 'Phase 2 title')
    assert.deepStrictEqual(found.steps.map((x) => x.n), [2, 3, 4, 5])
    assert.strictEqual(manual.manualSteps(s.dir, { phase: 3 }).phase.n, 3)
  } finally {
    s.cleanup()
  }
})

// A CRLF CHECKOUT reads the same as an LF one (bug-windows-ci-red). Git on
// Windows checks a spec out with CRLF under core.autocrlf, the GitHub runners'
// default, and a phase read line by line then found no steps at all.
test('a phase checked out with CRLF line endings has the same steps as with LF', () => {
  const crlf = (t) => t.replace(/\n/g, '\r\n')
  const lf = specWith([PHASE(1, '🔄', STEPS), PHASE(2, '⬜', STEPS)])
  const cr = specWith([crlf(PHASE(1, '🔄', STEPS)), crlf(PHASE(2, '⬜', STEPS))])
  try {
    assert.deepStrictEqual(manual.manualSteps(cr.dir), manual.manualSteps(lf.dir))
    assert.deepStrictEqual(manual.guide(cr.dir), manual.guide(lf.dir))
    assert.deepStrictEqual(manual.openSteps(cr.dir), manual.openSteps(lf.dir))
    assert.strictEqual(manual.openSteps(cr.dir).length, 8)
  } finally {
    lf.cleanup()
    cr.cleanup()
  }
})

test('stays silent on a phase with no section, and on every step ticked', () => {
  const s = specWith([PHASE(1, '🔄', '## Notes\n\n- [ ] by hand: check the page\n'), PHASE(2, '⬜', '## Manual steps\n\n- [x] done\n')])
  try {
    const found = manual.manualSteps(s.dir)
    assert.deepStrictEqual(found, { phase: null, steps: [] })
    assert.strictEqual(manual.formatManual('feat-x', found), 'spec-env manual: feat-x — no open manual steps\n')
    assert.strictEqual(manual.scriptFor('feat-x', found, 'sh'), null)
  } finally {
    s.cleanup()
  }
})

test('a spec folder that cannot be read is cannot-tell, not "no steps"', () => {
  assert.strictEqual(manual.manualSteps(path.join(os.tmpdir(), 'skitterspec-no-such-spec-folder')), null)
})

// ── the printed list ───────────────────────────────────────────────────────

test('prints each open step with its blocks verbatim, and the run-all commands', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  try {
    const text = manual.formatManual('feat-x', manual.manualSteps(s.dir))
    assert.match(text, /^spec-env manual: feat-x — phase 1 \(Phase 1 title\), 4 open steps/)
    assert.match(text, /\n2\. Add the spike hook to the settings, merging with what is there already\n\n```json\n\{ "hooks": \{\} \}\n```\n/)
    assert.match(text, /\n3\. Clear the log\n\n```sh\nnode spike\.cjs clean\n```\n/)
    assert.doesNotMatch(text, /echo done before/, 'a ticked step is not printed')
    assert.match(text, /spec-env manual feat-x --script sh > steps\.sh && sh steps\.sh 2>&1 \| tee steps\.out/)
    assert.match(text, /--script ps > steps\.ps1/)
    assert.doesNotMatch(text, /\d\d-p1\.md/, 'never the file in place of the steps')
  } finally {
    s.cleanup()
  }
})

test('a block holding backticks gets a fence long enough to hold it', () => {
  const text = manual.renderSteps([{ n: 1, text: 'x', code: [{ lang: 'md', body: 'a\n```\nb' }] }])
  assert.match(text, /````md\na\n```\nb\n````/)
})

// ── the sh script, run ─────────────────────────────────────────────────────

const found = (steps) => ({ phase: { n: 1, title: 't', file: '01-t.md' }, steps: steps.map((st, i) => ({ n: i + 1, done: false, mark: ' ', ...st })) })

function runSh(script, answer) {
  const s = scratch()
  try {
    fs.writeFileSync(path.join(s.dir, 'steps.sh'), script)
    fs.writeFileSync(path.join(s.dir, 'tty'), `${answer}\n`)
    return spawnSync('sh', [path.join(s.dir, 'steps.sh')], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, SKITTERSPEC_TTY: path.join(s.dir, 'tty') },
    })
  } finally {
    s.cleanup()
  }
}

const markers = (out) => out.split('\n').filter((l) => /^=== step \d+: /.test(l))

test('the sh script runs, pauses and marks: sh runs, anything else asks', { skip: process.platform === 'win32' }, () => {
  const steps = found([
    { text: "Say it's ok", code: [{ lang: 'sh', body: "echo 'hello from step one'\ncd /" }] },
    { text: 'Check the page', code: [] },
    { text: 'Run the query', code: [{ lang: 'sql', body: 'SELECT 1;' }] },
  ])
  const yes = runSh(manual.scriptFor('feat-x', steps, 'sh'), 'y')
  assert.strictEqual(yes.status, 0, yes.stderr)
  assert.match(yes.stdout, /hello from step one/)
  assert.match(yes.stdout, /Run this \(sql\) yourself:\nSELECT 1;/)
  assert.deepStrictEqual(markers(yes.stdout), ['=== step 1: ok ===', '=== step 2: ok ===', '=== step 3: ok ==='])
  assert.match(yes.stdout, /=== step 1 begins: Say it's ok ===/)
})

test('the sh script stops at the first step not confirmed, and marks it so', { skip: process.platform === 'win32' }, () => {
  const steps = found([{ text: 'one', code: [] }, { text: 'two', code: [{ lang: 'sh', body: 'echo never' }] }])
  const no = runSh(manual.scriptFor('feat-x', steps, 'sh'), 'n')
  assert.notStrictEqual(no.status, 0)
  assert.deepStrictEqual(markers(no.stdout), ['=== step 1: not confirmed ==='])
  assert.doesNotMatch(no.stdout, /never/)
})

test('the sh script stops at a failing block, with its exit code', { skip: process.platform === 'win32' }, () => {
  const steps = found([{ text: 'fails', code: [{ lang: 'bash', body: 'echo trying\nexit 3' }] }, { text: 'after', code: [{ lang: 'sh', body: 'echo never' }] }])
  const r = runSh(manual.scriptFor('feat-x', steps, 'sh'), 'y')
  assert.strictEqual(r.status, 3)
  assert.deepStrictEqual(markers(r.stdout), ['=== step 1: exit 3 ==='])
  assert.doesNotMatch(r.stdout, /never/)
})

test('a powershell block is shown in the sh script, never run', () => {
  const steps = found([{ text: 'ps only', code: [{ lang: 'powershell', body: 'Get-Date' }] }])
  const script = manual.scriptFor('feat-x', steps, 'sh')
  assert.match(script, /cat <<'SKITTERSPEC_STEP'\nGet-Date\nSKITTERSPEC_STEP/)
  assert.match(script, /if ! confirm/)
})

test('a heredoc tag never matches a line of the body', () => {
  const steps = found([{ text: 'x', code: [{ lang: 'sql', body: 'SKITTERSPEC_STEP' }] }])
  assert.match(manual.scriptFor('feat-x', steps, 'sh'), /cat <<'SKITTERSPEC_STEP_'\nSKITTERSPEC_STEP\nSKITTERSPEC_STEP_/)
})

// ── the PowerShell script ──────────────────────────────────────────────────

function powershell() {
  for (const cmd of process.platform === 'win32' ? ['powershell', 'pwsh'] : ['pwsh']) {
    const r = spawnSync(cmd, ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], { encoding: 'utf8' })
    if (r.status === 0) return cmd
  }
  return null
}

const PS = powershell()

test('the PowerShell script runs, pauses and marks', { skip: !PS && 'no PowerShell on this machine' }, () => {
  const steps = found([
    { text: 'say hello', code: [{ lang: 'powershell', body: "Write-Output 'hello from ps'" }] },
    { text: 'check by hand', code: [{ lang: 'sh', body: 'echo sh-only' }] },
    { text: 'fails', code: [{ lang: 'pwsh', body: 'cmd /c exit 4' }] },
  ])
  const s = scratch()
  try {
    fs.writeFileSync(path.join(s.dir, 'steps.ps1'), manual.scriptFor('feat-x', steps, 'ps'))
    fs.writeFileSync(path.join(s.dir, 'tty'), 'y\n')
    const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(s.dir, 'steps.ps1')], {
      encoding: 'utf8',
      env: { ...process.env, SKITTERSPEC_TTY: path.join(s.dir, 'tty') },
    })
    assert.match(r.stdout, /hello from ps/)
    assert.match(r.stdout, /echo sh-only/)
    const ms = markers(r.stdout.replace(/\r/g, ''))
    assert.deepStrictEqual(ms.slice(0, 2), ['=== step 1: ok ===', '=== step 2: ok ==='])
    if (process.platform === 'win32') assert.deepStrictEqual(ms.slice(2), ['=== step 3: exit 4 ==='])
  } finally {
    s.cleanup()
  }
})

test('the PowerShell script shows sh and sql blocks and asks, quoting safely', () => {
  const steps = found([{ text: "it's sql", code: [{ lang: 'sql', body: "SELECT 'a';\n'@" }] }])
  const script = manual.scriptFor('feat-x', steps, 'ps')
  assert.match(script, /Write-Output '=== step 1 begins: it''s sql ==='/)
  assert.match(script, /Write-Output @'\nSELECT 'a';\n '@\n'@/)
  assert.match(script, /if \(-not \(Confirm-Step\)\)/)
  assert.throws(() => manual.scriptFor('feat-x', steps, 'fish'), /sh or ps/)
})

// ── the pages (phase 2) ────────────────────────────────────────────────────

const { pageHeadFor } = require('../src/env/runpage.js')
const { buildModel } = require('../src/hub/data.js')
const { renderHubPage } = require('../src/hub/page.js')

test('the Steps panel: each step, each block copyable, the run-all commands and scripts', () => {
  const html = manual.stepsPanelHtml('feat-x', found([
    { text: 'Clear <the> log', code: [{ lang: 'sh', body: 'node spike.cjs clean && echo "<ok>"' }] },
    { text: 'Look at the hub', code: [] },
  ]))
  assert.match(html, /<h2 class="steps-heading">Manual steps · Phase 1, t<\/h2>/)
  assert.match(html, /<li value="1"><p>Clear &lt;the&gt; log<\/p><div class="sx"><div class="t">sh<button[^>]*data-copy hidden[^>]*>Copy<\/button><\/div><pre>node spike\.cjs clean &amp;&amp; echo &quot;&lt;ok&gt;&quot;<\/pre><\/div><\/li>/)
  assert.match(html, /<li value="2"><p>Look at the hub<\/p><\/li>/)
  assert.match(html, /<pre>skitterspec spec-env manual feat-x --script sh &gt; steps\.sh/)
  assert.match(html, /<summary>The sh script<\/summary><div class="sx"><div class="t">steps\.sh/)
  assert.match(html, /<summary>The PowerShell script<\/summary><div class="sx"><div class="t">steps\.ps1/)
  assert.strictEqual(manual.stepsPanelHtml('feat-x', { phase: null, steps: [] }), '')
  assert.strictEqual(manual.stepsPanelHtml('feat-x', null), '')
})

test('the review page draws the panel on the manual set, and only there', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  const out = path.join(s.dir, 'page.html')
  try {
    assert.match(pageHeadFor(out, 'feat-x', 'manual', s.dir), /id="manual-steps"[\s\S]*Clear the log/)
    for (const set of ['committing', 'midrun', 'authoring', 'snapshot']) {
      assert.doesNotMatch(pageHeadFor(out, 'feat-x', set, s.dir), /manual-steps/, set)
    }
    assert.doesNotMatch(pageHeadFor(out, 'feat-x', 'manual', null), /manual-steps/, 'no folder, no panel')
  } finally {
    s.cleanup()
  }
})

test('the review page template wires the panel\'s Copy buttons', () => {
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'assets', 'review', 'page.html'), 'utf8')
  assert.match(tpl, /getElementById\('manual-steps'\)[\s\S]{0,120}querySelectorAll\('\[data-copy\]'\)/)
  assert.match(tpl, /\.steps-panel \{/)
})

function hubWith(row) {
  const groups = { needsYou: [], running: [], parked: [], done: [], backlog: [] }
  groups.needsYou.push({ project: 'acme', repo: '/repo/acme', spec: 'feat-x', verb: 'steps', type: 'steps', text: '', sentence: 'Steps to do.', worktree: '/wt/x', ...row })
  return buildModel({ board: { ok: true, data: { groups, cannotTell: [] } }, now: new Date() })
}

test('the hub draws the panel on a Steps item its own page is not serving', () => {
  const model = hubWith({})
  model.groups.needsYou[0].manual = found([{ text: 'Clear the log', code: [{ lang: 'sh', body: 'node spike.cjs clean' }] }])
  const html = renderHubPage(model, { view: 'now', row: 'acme/feat-x' })
  assert.match(html, /id="manual-steps"[\s\S]*Clear the log[\s\S]*node spike\.cjs clean/)
  assert.match(html, /<script>\(function \(\) \{\n  function select/, 'the copy script comes with it')
})

test('the hub stays silent: no steps, or a served page that draws them itself', () => {
  const none = hubWith({})
  none.groups.needsYou[0].manual = null
  assert.doesNotMatch(renderHubPage(none, { view: 'now', row: 'acme/feat-x' }), /manual-steps/)
  const served = hubWith({})
  served.groups.needsYou[0].manual = found([{ text: 'x', code: [] }])
  served.groups.needsYou[0].served = true
  assert.doesNotMatch(renderHubPage(served, { view: 'now', row: 'acme/feat-x' }), /manual-steps/)
})

test('a served Steps item links to its page\'s Steps tab instead (feat-spec-page-questions phase 5)', () => {
  const served = hubWith({})
  served.groups.needsYou[0].manual = found([{ text: 'x', code: [] }, { text: 'y', code: [] }])
  served.groups.needsYou[0].served = true
  served.groups.needsYou[0].url = '/hub/p/acme/feat-x'
  const html = renderHubPage(served, { view: 'now', row: 'acme/feat-x' })
  assert.match(html, /2 manual steps wait for you/)
  assert.match(html, /href="\/hub\/p\/acme\/feat-x\?tab=steps"/)
})

test('stepsForRow reads a Steps row from its worktree, and nothing else', () => {
  const wt = scratch()
  try {
    const dir = path.join(wt.dir, 'specs', 'in-progress', 'feat-x')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '00-overview.md'), '# x\n')
    fs.writeFileSync(path.join(dir, '01-p.md'), PHASE(1, '🔄', STEPS))
    const row = { type: 'steps', spec: 'feat-x', worktree: wt.dir }
    assert.deepStrictEqual(manual.stepsForRow(row).steps.map((x) => x.n), [2, 3, 4, 5])
    assert.strictEqual(manual.stepsForRow({ ...row, type: 'review' }), null)
    assert.strictEqual(manual.stepsForRow({ ...row, worktree: null }), null)
    assert.strictEqual(manual.stepsForRow({ ...row, spec: 'feat-nowhere' }), null)
  } finally {
    wt.cleanup()
  }
})

// ── phase 3: pasted results tick the steps ────────────────────────────────────
//
// TICKING ACCUSES NOTHING, BUT IT DOES CLAIM A PERSON'S WORK IS DONE, so only a
// step's own `ok` marker ticks it. A step with no outcome is unrun, never ok;
// a number whose words changed since the script was printed is left alone.

const PASTED = [
  '=== step 2 begins: Add the spike hook to the settings, merging with what is there already ===',
  'Run this (json) yourself:',
  '{ "hooks": {} }',
  'Done, and as expected? [y/N] === step 2: ok ===',
  '=== step 3 begins: Clear the log ===',
  'Error: Cannot find module spike.cjs',
  '=== step 3: exit 1 ===',
].join('\r\n')

test('readResults: the markers become ok, failed and unrun', () => {
  const r = manual.readResults(PASTED, [2, 3, 4, 5])
  assert.deepStrictEqual(r.ok, [2])
  assert.deepStrictEqual(r.failed, [{ n: 3, outcome: 'exit 1', output: 'Error: Cannot find module spike.cjs' }])
  assert.deepStrictEqual(r.unrun, [4, 5])
})

test('readResults: a marker after the prompt counts, one before more text does not, and no markers is all unrun', () => {
  // `2>&1 | tee` puts the stderr prompt and the stdout marker on one line.
  assert.deepStrictEqual(manual.readResults('Done? [y/N] === step 2: ok ===', [2]).ok, [2])
  assert.deepStrictEqual(manual.readResults('=== step 2: ok === said nobody', [2]).ok, [])
  const none = manual.readResults('it all worked, honest', [2, 3])
  assert.deepStrictEqual(none, { ok: [], failed: [], unrun: [2, 3], titles: {} })
})

test('ticks only the ok steps; a failed step stays open; evidence is kept', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  try {
    const pasted = PASTED.replace('Done, and as expected? [y/N] ', '')
    const res = manual.applyResults(s.dir, pasted, { now: new Date('2026-01-02T03:04:05Z') })
    assert.deepStrictEqual(res.ticked, [2])
    assert.deepStrictEqual(res.failed.map((f) => f.n), [3])
    assert.deepStrictEqual(res.unrun, [4, 5])
    const after = manual.manualSteps(s.dir)
    assert.deepStrictEqual(after.steps.map((x) => x.n), [3, 4, 5])
    const text = fs.readFileSync(path.join(s.dir, '01-p1.md'), 'utf8')
    assert.match(text, /- \[x\] Add the spike hook/)
    assert.match(text, /- \[ \] Clear the log/)
    const ev = fs.readFileSync(res.evidence, 'utf8')
    assert.strictEqual(path.basename(res.evidence), 'phase-1-manual.txt')
    assert.match(ev, /^--- pasted 2026-01-02T03:04:05.000Z ---\n/)
    assert.doesNotMatch(ev, /\r/)
    const out = manual.formatResults('feat-x', res, 'evidence/phase-1-manual.txt')
    assert.match(out, /ticked: 2/)
    assert.match(out, /failed: 3\. Clear the log \(exit 1\)\n```\nError: Cannot find module spike\.cjs\n```/)
    assert.match(out, /not run, or no result in what was pasted:\n {2}4\. Look at the hub\n {2}5\. In progress counts as open/)
  } finally {
    s.cleanup()
  }
})

test('stays silent: output with no markers ticks nothing and leaves the file as it was', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  try {
    const file = path.join(s.dir, '01-p1.md')
    const before = fs.readFileSync(file, 'utf8')
    const res = manual.applyResults(s.dir, 'all done!')
    assert.deepStrictEqual(res.ticked, [])
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before)
    assert.deepStrictEqual(res.unrun, [2, 3, 4, 5])
  } finally {
    s.cleanup()
  }
})

test('a step ticked by hand stays ticked, and a second paste keeps the first', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  try {
    // Step 1 was ticked before; its failure in a later run unticks nothing.
    manual.applyResults(s.dir, '=== step 1 begins: Already done ===\n=== step 1: exit 2 ===\n')
    const res = manual.applyResults(s.dir, '=== step 4 begins: Look at the hub ===\n=== step 4: ok ===\n')
    assert.deepStrictEqual(res.ticked, [4])
    const text = fs.readFileSync(path.join(s.dir, '01-p1.md'), 'utf8')
    assert.match(text, /- \[x\] Already done/)
    assert.match(text, /- \[x\] Look at the hub\n {2}- \[ \] a nested box/, 'only the step line is ticked')
    assert.strictEqual(fs.readFileSync(res.evidence, 'utf8').match(/^--- pasted /gm).length, 2)
  } finally {
    s.cleanup()
  }
})

test('a step whose words changed since the script was printed is not ticked', () => {
  const s = specWith([PHASE(1, '🔄', STEPS)])
  try {
    const res = manual.applyResults(s.dir, '=== step 3 begins: Delete the database ===\n=== step 3: ok ===\n')
    assert.deepStrictEqual(res.ticked, [])
    assert.deepStrictEqual(res.skipped, [3])
    assert.match(manual.formatResults('feat-x', res, 'e.txt'), /not ticked, its words changed since the script was printed: 3/)
  } finally {
    s.cleanup()
  }
})

test('the sh script\'s own output, pasted back, ticks what it ran', { skip: process.platform === 'win32' }, () => {
  const s = specWith([PHASE(1, '🔄', '## Manual steps\n\n- [ ] Say hello\n\n  ```sh\n  echo hello\n  ```\n\n- [ ] Fail\n\n  ```sh\n  exit 4\n  ```\n\n- [ ] After\n')])
  try {
    const r = runSh(manual.scriptFor('feat-x', manual.manualSteps(s.dir), 'sh'), 'y')
    const res = manual.applyResults(s.dir, r.stdout + r.stderr)
    assert.deepStrictEqual(res.ticked, [1])
    assert.deepStrictEqual(res.failed.map((f) => [f.n, f.outcome]), [[2, 'exit 4']])
    assert.deepStrictEqual(res.unrun, [3])
  } finally {
    s.cleanup()
  }
})
