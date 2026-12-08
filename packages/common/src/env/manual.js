'use strict'

/**
 * A phase's manual steps, printed with their commands (feat-manual-steps-inline).
 *
 * A step only a person can do is written under the phase file's
 * `## Manual steps` section, each one a checkbox with its scripts in fenced
 * blocks under it. `spec-env manual <spec>` prints the open ones verbatim, so
 * every place that tells a reader about them (the terminal report, the review
 * page, the hub) shows the commands rather than the file they live in. It also
 * writes one run-all script, for sh or PowerShell, that does them in order.
 *
 * THE PARSER IS A TWIN of sync-core's `parseManualSteps` (`manual-steps.js`).
 * The two packages share no code, the same way `readProof` and
 * `parseProofStep` don't, so a test parses the same fixtures with both and
 * asserts they agree.
 *
 * THE SECTION IS THE ONLY SIGNAL. A phase that writes its person-only work
 * among its tasks yields no steps here. Guessing at "by hand" prose would
 * print steps nobody wrote (`.claude/rules/negative-checks.md` rule 1).
 */

const fs = require('node:fs')
const path = require('node:path')

const SECTION_RE = /^##\s+Manual steps\s*$/i
const SECTION_END_RE = /^#{1,2}\s/
const FENCE_OPEN_RE = /^([ \t]*)(`{3,}|~{3,})(.*)$/
const TASK_START_RE = /^([ \t]*)-\s*\[([^\]])\]\s*(.*)$/
const CONTINUATION_RE = /^[ \t]+\S/
const BLOCK_BREAK_RE = /^[ \t]*(?:[-*+]\s|\d+\.\s|#{1,6}\s|>|\||```)/
const LIST_MARKER_RE = /^[ \t]*(?:[-*+]|\d+\.)\s/
const CHECKBOX_RE = /^[ \t]*[-*+]\s*\[[^\]]\]/

const indentWidth = (line) => line.length - line.trimStart().length

// Every line inside a fenced block, the fences included. A closer is a bare
// marker of the opener's character, at least as long.
function fenceMask(lines) {
  const mask = new Array(lines.length).fill(false)
  let open = null
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (open) {
      mask[i] = true
      if (/^(`{3,}|~{3,})$/.test(trimmed) && trimmed[0] === open[0] && trimmed.length >= open.length) open = null
      continue
    }
    const m = /^[ \t]*(`{3,}|~{3,})/.exec(lines[i])
    if (m) {
      open = m[1]
      mask[i] = true
    }
  }
  return mask
}

// A wrapped bullet as one line; a word wrapped at a hyphen rejoins tight.
function collapse(text) {
  return String(text)
    .replace(/(\w-)[ \t]*\n[ \t]*(?=\w)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

// The checkbox bullets in lines [from, to): `{ start, end, indent, mark, text }`.
function checkboxes(lines, inFence, from, to) {
  const out = []
  for (let i = from; i < to; i++) {
    if (inFence[i]) continue
    const t = TASK_START_RE.exec(lines[i])
    if (!t) continue
    const hang = lines[i].length - t[3].length
    const parts = [t[3]]
    let j = i + 1
    for (; j < to; j++) {
      const l = lines[j]
      if (!l.trim() || inFence[j] || !CONTINUATION_RE.test(l)) break
      if (BLOCK_BREAK_RE.test(l)) {
        if (CHECKBOX_RE.test(l)) break
        if (!LIST_MARKER_RE.test(l) || indentWidth(l) !== hang) break
      }
      parts.push(l.trim())
    }
    out.push({ start: i, end: j, indent: t[1].length, mark: t[2].toLowerCase() === 'x' ? 'x' : t[2], text: collapse(parts.join('\n')) })
    i = j - 1
  }
  return out
}

// The fenced block opening at `i`, with the opener's indent taken off each line.
function fenceAt(lines, i) {
  const m = FENCE_OPEN_RE.exec(lines[i])
  const indent = m[1].length
  const marker = m[2]
  const lang = m[3].trim().split(/\s+/)[0] || ''
  const body = []
  let j = i + 1
  for (; j < lines.length; j++) {
    const t = lines[j].trim()
    if (/^(`{3,}|~{3,})$/.test(t) && t[0] === marker[0] && t.length >= marker.length) {
      j++
      break
    }
    const lead = lines[j].length - lines[j].trimStart().length
    body.push(lines[j].slice(Math.min(lead, indent)))
  }
  return { block: { lang, body: body.join('\n') }, next: j }
}

/**
 * The phase's manual steps, in file order:
 * `[{ text, mark, done, code: [{ lang, body }] }]`. Pure. The same shape and
 * the same answers as sync-core's `parseManualSteps`.
 */
function parseManualSteps(lines) {
  const inFence = fenceMask(lines)
  const start = lines.findIndex((l, i) => !inFence[i] && SECTION_RE.test(l))
  if (start === -1) return []
  let end = start + 1
  while (end < lines.length && (inFence[end] || !SECTION_END_RE.test(lines[end]))) end++
  const boxes = checkboxes(lines, inFence, start + 1, end)
  if (!boxes.length) return []
  const outer = Math.min(...boxes.map((b) => b.indent))
  const openers = boxes.filter((b) => b.indent === outer)
  return openers.map((b, k) => {
    const stop = k + 1 < openers.length ? openers[k + 1].start : end
    const code = []
    for (let i = b.end; i < stop; ) {
      if (inFence[i] && FENCE_OPEN_RE.test(lines[i])) {
        const { block, next } = fenceAt(lines, i)
        code.push(block)
        i = next
      } else {
        i++
      }
    }
    return { text: b.text, mark: b.mark, done: b.mark === 'x', code }
  })
}

// --- which shell runs a block ------------------------------------------------

// A block runs only in its own shell (decision 3). Anything else (sql, kql, the
// other shell, no language at all) is shown and paused on, like a step with no
// block: running a query against the wrong engine is worse than asking.
const SHELLS = {
  sh: new Set(['sh', 'bash', 'shell', 'zsh', 'console']),
  ps: new Set(['powershell', 'pwsh', 'ps1', 'ps']),
}

function runsIn(block, shell) {
  return SHELLS[shell].has(String(block.lang || '').toLowerCase())
}

// --- finding the phase --------------------------------------------------------

/**
 * The phase whose open steps are owed: the one given, else the first phase
 * that is neither done nor cancelled and has an open step. Returns
 * `{ phase: { n, title, file }, steps }` with `steps` the OPEN ones, each
 * numbered by its place among all the phase's steps (so a ticked step 1 leaves
 * the next one called 2, as the file reads), or `{ phase: null, steps: [] }`.
 *
 * `null` (not an empty answer) when the spec folder cannot be read: nobody
 * could look, which is not "no steps".
 */
function manualSteps(specDir, { phase = null } = {}) {
  const { parsePhase, phaseIsDone, phaseIsCancelled } = require('./resolve.js')
  let names
  try {
    names = fs
      .readdirSync(specDir)
      .filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
      .sort()
  } catch {
    return null
  }
  for (const name of names) {
    const n = Number(name.slice(0, 2))
    if (phase !== null && n !== Number(phase)) continue
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      return null
    }
    if (phase === null && (phaseIsDone(text) || phaseIsCancelled(text))) continue
    const all = parseManualSteps(text.split('\n'))
    const open = all.map((s, i) => ({ n: i + 1, ...s })).filter((s) => !s.done)
    if (!open.length && phase === null) continue
    const parsed = parsePhase(text, name)
    return { phase: { n, title: parsed ? parsed.title : '', file: name }, steps: open }
  }
  return { phase: null, steps: [] }
}

// --- the printed list ----------------------------------------------------------

// A fence long enough that no run of backticks in the body closes it.
function fenceFor(body) {
  const runs = String(body).match(/`{3,}/g) || []
  const longest = runs.reduce((m, r) => Math.max(m, r.length), 2)
  return '`'.repeat(longest + 1)
}

/** The steps, numbered, each block fenced verbatim. Pure. */
function renderSteps(steps) {
  const out = []
  for (const s of steps) {
    out.push(`${s.n}. ${s.text}`)
    for (const b of s.code) {
      const f = fenceFor(b.body)
      out.push('', `${f}${b.lang}`, b.body, f)
    }
    out.push('')
  }
  return out.join('\n')
}

/** The two commands that run every step at once, by shell. Pure. */
function runAllCommands(spec) {
  return {
    sh: `skitterspec spec-env manual ${spec} --script sh > steps.sh && sh steps.sh 2>&1 | tee steps.out`,
    ps: `skitterspec spec-env manual ${spec} --script ps > steps.ps1; powershell -ExecutionPolicy Bypass -File steps.ps1 *>&1 | Tee-Object steps.out`,
  }
}

/** What `spec-env manual <spec>` prints. Pure. */
function formatManual(spec, found) {
  if (!found || !found.phase || !found.steps.length) return `spec-env manual: ${spec} — no open manual steps\n`
  const { phase, steps } = found
  const count = steps.length === 1 ? '1 open step' : `${steps.length} open steps`
  const cmds = runAllCommands(spec)
  return [
    `spec-env manual: ${spec} — phase ${phase.n} (${phase.title}), ${count}`,
    '',
    renderSteps(steps),
    'Or run them all at once. It pauses at each step it cannot run, and marks each result:',
    '',
    '```sh',
    cmds.sh,
    '```',
    '',
    '```powershell',
    cmds.ps,
    '```',
    '',
    'Then paste steps.out back into /spec-next.',
    '',
  ].join('\n')
}

// --- the run-all scripts -------------------------------------------------------
//
// Each step prints a header, then exactly one outcome marker:
//
//   === step 2 begins: Add the spike hook ===
//   …its output…
//   === step 2: ok ===              (or: exit 3 · not confirmed)
//
// The header says "begins" so a step whose text is "ok" can never read as an
// outcome. A step with a block the shell cannot run, or no block at all, asks
// "Done, and as expected? [y/N]": only a y is `ok`, anything else is
// `not confirmed`. THE SCRIPT STOPS AT THE FIRST STEP THAT IS NOT `ok`: later
// steps often build on earlier ones, and running past a failure is the
// destructive branch of a cannot-tell (negative checks, rule 4).

const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim()

// A heredoc terminator that no line of the body equals.
function heredocTag(body) {
  let tag = 'SKITTERSPEC_STEP'
  const lines = new Set(String(body).split('\n').map((l) => l.trim()))
  while (lines.has(tag)) tag += '_'
  return tag
}

function shScript(spec, found) {
  const out = [
    '#!/bin/sh',
    `# ${spec}: phase ${found.phase.n} manual steps, from skitterspec spec-env manual.`,
    '# Run: sh steps.sh 2>&1 | tee steps.out, then paste steps.out into /spec-next.',
    'tty="${SKITTERSPEC_TTY:-/dev/tty}"',
    'confirm() {',
    "  printf 'Done, and as expected? [y/N] ' >&2",
    '  read answer < "$tty" || answer=',
    '  case "$answer" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac',
    '}',
    '',
  ]
  for (const s of found.steps) {
    const n = s.n
    out.push(`echo ${shQuote(`=== step ${n} begins: ${oneLine(s.text)} ===`)}`)
    const runnable = s.code.filter((b) => runsIn(b, 'sh'))
    const shown = s.code.filter((b) => !runsIn(b, 'sh'))
    for (const b of runnable) {
      // A subshell, so an `exit` or a `cd` in the block stays in it.
      out.push('(', b.body, ')', 's=$?', `if [ "$s" -ne 0 ]; then echo "=== step ${n}: exit $s ==="; exit "$s"; fi`)
    }
    if (shown.length || !runnable.length) {
      for (const b of shown) {
        const tag = heredocTag(b.body)
        out.push(`echo ${shQuote(`Run this${b.lang ? ` (${b.lang})` : ''} yourself:`)}`, `cat <<'${tag}'`, b.body, tag)
      }
      out.push(`if ! confirm; then echo ${shQuote(`=== step ${n}: not confirmed ===`)}; exit 1; fi`)
    }
    out.push(`echo ${shQuote(`=== step ${n}: ok ===`)}`, '')
  }
  return out.join('\n')
}

function psScript(spec, found) {
  const out = [
    `# ${spec}: phase ${found.phase.n} manual steps, from skitterspec spec-env manual.`,
    '# Run: powershell -ExecutionPolicy Bypass -File steps.ps1 *>&1 | Tee-Object steps.out',
    'function Confirm-Step {',
    "  $answer = if ($env:SKITTERSPEC_TTY) { Get-Content -LiteralPath $env:SKITTERSPEC_TTY -TotalCount 1 } else { Read-Host 'Done, and as expected? [y/N]' }",
    "  return ($answer -match '^(y|yes)$')",
    '}',
    '',
  ]
  for (const s of found.steps) {
    const n = s.n
    out.push(`Write-Output ${psQuote(`=== step ${n} begins: ${oneLine(s.text)} ===`)}`)
    const runnable = s.code.filter((b) => runsIn(b, 'ps'))
    const shown = s.code.filter((b) => !runsIn(b, 'ps'))
    for (const b of runnable) {
      out.push(
        '$global:LASTEXITCODE = 0',
        '$code = 0',
        "try { & { $ErrorActionPreference = 'Stop'",
        b.body,
        '}; if ($LASTEXITCODE) { $code = $LASTEXITCODE } } catch { Write-Output $_; $code = 1 }',
        `if ($code -ne 0) { Write-Output "=== step ${n}: exit $code ==="; exit $code }`,
      )
    }
    if (shown.length || !runnable.length) {
      for (const b of shown) {
        const body = String(b.body).replace(/^'@/gm, " '@")
        out.push(`Write-Output ${psQuote(`Run this${b.lang ? ` (${b.lang})` : ''} yourself:`)}`, "Write-Output @'", body, "'@")
      }
      out.push(`if (-not (Confirm-Step)) { Write-Output ${psQuote(`=== step ${n}: not confirmed ===`)}; exit 1 }`)
    }
    out.push(`Write-Output ${psQuote(`=== step ${n}: ok ===`)}`, '')
  }
  return out.join('\n')
}

/** The run-all script for `shell` ('sh' or 'ps'). Pure. */
function scriptFor(spec, found, shell) {
  if (!found || !found.phase || !found.steps.length) return null
  if (shell === 'sh') return shScript(spec, found) + '\n'
  if (shell === 'ps') return psScript(spec, found) + '\n'
  throw new Error(`unknown shell "${shell}" (sh or ps)`)
}

// --- the Steps panel ------------------------------------------------------------
//
// The same panel on the review page (a phase stopped at its manual steps) and on
// the hub's spec page, so the two can never show different steps or commands.
// Server-rendered, every field escaped: a step's text and scripts are the
// author's, arriving through a file. Each block sits in `.sx` with a hidden
// `data-copy` button that each page's own script shows and wires.

const escHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function copyBlockHtml(text, label) {
  return (
    `<div class="sx"><div class="t">${escHtml(label)}` +
    '<button class="b gh" type="button" data-copy hidden style="margin-left:auto;color:var(--accent)">Copy</button>' +
    `</div><pre>${escHtml(text)}</pre></div>`
  )
}

const LANG_LABEL = { sh: 'sh', bash: 'bash', shell: 'sh', zsh: 'zsh', powershell: 'PowerShell', pwsh: 'PowerShell', ps1: 'PowerShell' }
const labelOf = (lang) => LANG_LABEL[String(lang || '').toLowerCase()] || lang || 'text'

/**
 * The open steps as an HTML panel, or '' when there are none. Pure.
 * Each step's text, then each of its blocks with a Copy button; then the two
 * run-all commands, and the two whole scripts folded away, each copyable.
 */
function stepsPanelHtml(spec, found) {
  if (!found || !found.phase || !found.steps.length) return ''
  const { phase, steps } = found
  const cmds = runAllCommands(spec)
  const items = steps
    .map((st) => `<li value="${st.n}"><p>${escHtml(st.text)}</p>${st.code.map((b) => copyBlockHtml(b.body, labelOf(b.lang))).join('')}</li>`)
    .join('')
  const title = phase.title ? `Phase ${phase.n}, ${phase.title}` : `Phase ${phase.n}`
  return [
    '<section class="steps-panel" id="manual-steps">',
    `<h2 class="steps-heading">Manual steps · ${escHtml(title)}</h2>`,
    '<p class="steps-lede">Do them one at a time, or run them all at once and paste the output back into <code>/spec-next</code>.</p>',
    `<ol class="steps-list">${items}</ol>`,
    '<h3 class="steps-sub">All at once</h3>',
    copyBlockHtml(cmds.sh, 'sh'),
    copyBlockHtml(cmds.ps, 'PowerShell'),
    `<details class="steps-script"><summary>The sh script</summary>${copyBlockHtml(scriptFor(spec, found, 'sh'), 'steps.sh')}</details>`,
    `<details class="steps-script"><summary>The PowerShell script</summary>${copyBlockHtml(scriptFor(spec, found, 'ps'), 'steps.ps1')}</details>`,
    '</section>',
  ].join('\n')
}

/**
 * A board row's open steps, for the hub's spec page: read from the spec's own
 * worktree, where `/spec-next` writes them. Null whenever it cannot tell (not
 * a Steps row, no worktree, a folder it cannot find or read), and the page then
 * draws no panel rather than an empty one.
 */
function stepsForRow(r) {
  if (!r || r.type !== 'steps' || !r.worktree || !r.spec) return null
  try {
    const { findSpecFolder } = require('./resolve.js')
    const hit = findSpecFolder(r.spec, r.worktree)
    return hit ? manualSteps(hit.path) : null
  } catch {
    return null
  }
}

module.exports = {
  stepsForRow,
  stepsPanelHtml,
  parseManualSteps,
  manualSteps,
  renderSteps,
  runAllCommands,
  formatManual,
  scriptFor,
  runsIn,
}
