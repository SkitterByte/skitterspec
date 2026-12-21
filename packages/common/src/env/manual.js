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
/**
 * A phase file's text with LF line endings. Git on Windows checks a spec out
 * with CRLF under core.autocrlf (the GitHub runners' default), and every
 * parser here reads line by line: a `\r` left on each line hid every step.
 * A file written back from this text is LF; git's own normalisation on add
 * means the diff shows only the lines that changed.
 */
function readPhaseText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n')
}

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
  const words = m[3].trim().split(/\s+/)
  const lang = words[0] || ''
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
  // `replaced` after the language marks a script a later one replaced (phase 7).
  return { block: { lang, body: body.join('\n'), ...(words.slice(1).some((w) => w.toLowerCase() === 'replaced') ? { replaced: true } : {}) }, next: j }
}

/**
 * The phase's manual steps, in file order:
 * `[{ text, mark, done, code: [{ lang, body }] }]`. Pure. The same shape and
 * the same answers as sync-core's `parseManualSteps`.
 */
// The section's top-level checkboxes, one per step, and where the section ends.
function sectionOpeners(lines, sectionRe = SECTION_RE) {
  const inFence = fenceMask(lines)
  const start = lines.findIndex((l, i) => !inFence[i] && sectionRe.test(l))
  if (start === -1) return { inFence, openers: [], end: start }
  let end = start + 1
  while (end < lines.length && (inFence[end] || !SECTION_END_RE.test(lines[end]))) end++
  const boxes = checkboxes(lines, inFence, start + 1, end)
  if (!boxes.length) return { inFence, openers: [], end }
  const outer = Math.min(...boxes.map((b) => b.indent))
  return { inFence, openers: boxes.filter((b) => b.indent === outer), end }
}

function parseManualSteps(lines) {
  const { inFence, openers, end } = sectionOpeners(lines)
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
  const { parsePhase, phaseIsDone, phaseIsCancelled, phaseStepsOpen } = require('./resolve.js')
  let names
  try {
    names = fs
      .readdirSync(specDir)
      .filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
      .sort()
  } catch {
    return null
  }
  // Steps a done phase still owes are deferred ones (feat-run-self-checks):
  // listed only once no unfinished phase owes any, so a run in progress is
  // asked for the phase it stopped at first.
  let deferredAnswer = null
  for (const name of names) {
    const n = Number(name.slice(0, 2))
    if (phase !== null && n !== Number(phase)) continue
    let text
    try {
      text = readPhaseText(path.join(specDir, name))
    } catch {
      return null
    }
    if (phase === null && phaseIsCancelled(text)) continue
    if (phase === null && phaseIsDone(text)) {
      if (deferredAnswer === null && phaseStepsOpen(text)) {
        const owed = parseManualSteps(text.split('\n'))
          .map((s, i) => ({ n: i + 1, ...s, code: s.code.filter(isRunnable) }))
          .filter((s) => !s.done)
        if (owed.length) {
          const parsedDone = parsePhase(text, name)
          deferredAnswer = { phase: { n, title: parsedDone ? parsedDone.title : '', file: name, deferred: true }, steps: owed }
        }
      }
      continue
    }
    // A ```result block is a result written back from the page (phase 5's
    // `spec-env steps --apply`), never a script to run or show as one; a
    // ```text block is a message to send and a `replaced` script is history
    // (phase 7), so neither is run either.
    const all = parseManualSteps(text.split('\n')).map((s) => ({ ...s, code: s.code.filter(isRunnable) }))
    const open = all.map((s, i) => ({ n: i + 1, ...s })).filter((s) => !s.done)
    if (!open.length && phase === null) continue
    const parsed = parsePhase(text, name)
    return { phase: { n, title: parsed ? parsed.title : '', file: name }, steps: open }
  }
  return deferredAnswer || { phase: null, steps: [] }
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
    '  echo >&2',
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

// --- pasted results ------------------------------------------------------------
//
// The run-all output comes back pasted into the conversation, so it is read
// as text from anywhere: a terminal's CRLF, a prompt left on a line, a tee
// that cut it short. Only the markers count. A step is `ok` only on its own
// `=== step N: ok ===`; a step with no outcome marker is unrun, never ok
// (negative checks, rule 4). Its last outcome wins, so a second paste after
// a rerun says what happened last.

// Anchored at the end of the line only: with `2>&1 | tee`, the confirm prompt
// goes to stderr with no newline and the marker lands on the same line after
// it. A step's own output could print a marker too; that is the step's author
// writing to themselves, and the words check in `tickSteps` still applies.
const BEGIN_RE = /=== step (\d+) begins: (.*) ===$/
const OUTCOME_RE = /=== step (\d+): (ok|exit (-?\d+)|not confirmed) ===$/

/**
 * Read pasted run-all output. `numbers` are the steps that were open; any of
 * them with no outcome is `unrun`. Pure.
 * @returns {{ ok: number[], failed: {n:number, outcome:string, output:string}[], unrun: number[], titles: Object<number,string> }}
 */
function readResults(text, numbers = []) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n')
  const outcome = new Map()
  const titles = {}
  let current = null
  let buf = []
  for (const raw of lines) {
    const line = raw.trim()
    const b = BEGIN_RE.exec(line)
    if (b) {
      current = Number(b[1])
      titles[current] = b[2]
      buf = []
      continue
    }
    const o = OUTCOME_RE.exec(line)
    if (o) {
      const n = Number(o[1])
      outcome.set(n, { outcome: o[2], output: n === current ? buf.join('\n').trim() : '' })
      current = null
      buf = []
      continue
    }
    if (current !== null) buf.push(raw)
  }
  const ok = []
  const failed = []
  for (const [n, r] of [...outcome].sort((a, b) => a[0] - b[0])) {
    if (r.outcome === 'ok') ok.push(n)
    else failed.push({ n, outcome: r.outcome, output: r.output })
  }
  const unrun = numbers.filter((n) => !outcome.has(n)).sort((a, b) => a - b)
  return { ok, failed, unrun, titles }
}

/**
 * Tick steps `numbers` (1-based, by place in the section) in a phase file's
 * text. A step whose words no longer match `titles[n]`, where the output gave
 * one, is left alone: the file moved since the script was printed, and a
 * number alone could now name a different step. Never unticks. Pure.
 * @returns {{ text: string, ticked: number[], skipped: number[] }}
 */
function tickSteps(text, numbers, titles = {}) {
  const lines = String(text).split('\n')
  const { openers } = sectionOpeners(lines)
  const ticked = []
  const skipped = []
  for (const n of numbers) {
    const b = openers[n - 1]
    if (!b || (titles[n] !== undefined && oneLine(b.text) !== titles[n])) {
      skipped.push(n)
      continue
    }
    if (b.mark !== 'x') lines[b.start] = lines[b.start].replace(/\[[^\]]\]/, '[x]')
    ticked.push(n)
  }
  return { text: lines.join('\n'), ticked, skipped }
}

/**
 * Apply pasted output to the phase that owes steps: tick the `ok` steps, keep
 * the output under `evidence/`, and say what is still open. Appends to the
 * evidence file rather than replacing it, so a second paste keeps the first.
 */
function applyResults(specDir, pasted, { phase = null, now = new Date() } = {}) {
  const found = manualSteps(specDir, { phase })
  if (found === null) return null
  if (!found.phase) return { phase: null, ok: [], ticked: [], skipped: [], failed: [], unrun: [], evidence: null }
  const file = path.join(specDir, found.phase.file)
  const before = readPhaseText(file)
  const open = found.steps.map((s) => s.n)
  const r = readResults(pasted, open)
  // Only steps that were open are ticked; an `ok` for a step already ticked
  // by hand changes nothing, and a number the file does not have is skipped.
  const { text, ticked, skipped } = tickSteps(before, r.ok.filter((n) => open.includes(n)), r.titles)
  if (text !== before) fs.writeFileSync(file, text)
  const dir = path.join(specDir, 'evidence')
  fs.mkdirSync(dir, { recursive: true })
  const evidence = path.join(dir, `phase-${found.phase.n}-manual.txt`)
  const header = `--- pasted ${now.toISOString()} ---\n`
  fs.appendFileSync(evidence, header + String(pasted).replace(/\r/g, '').replace(/\n*$/, '\n'))
  const stillOpen = (n) => !ticked.includes(n)
  return {
    phase: found.phase,
    ok: r.ok,
    ticked,
    skipped,
    failed: r.failed.filter((f) => open.includes(f.n) && stillOpen(f.n)),
    unrun: [...r.unrun, ...skipped].filter((n, i, a) => a.indexOf(n) === i).sort((a, b) => a - b),
    evidence,
    steps: found.steps.filter((s) => stillOpen(s.n)),
  }
}

/** What `spec-env manual <spec> --results` prints. Pure. */
function formatResults(spec, res, evidenceRel) {
  if (!res.phase) return `spec-env manual: ${spec} — no open manual steps, so nothing to tick\n`
  const list = (ns) => ns.join(', ')
  const text = (n) => {
    const s = res.steps.find((x) => x.n === n)
    return s ? `${n}. ${s.text}` : `${n}.`
  }
  const out = [`spec-env manual: ${spec} — phase ${res.phase.n} (${res.phase.title}), results read`, '']
  out.push(res.ticked.length ? `ticked: ${list(res.ticked)}` : 'ticked: none')
  if (res.skipped.length) out.push(`not ticked, its words changed since the script was printed: ${list(res.skipped)}`)
  for (const f of res.failed) {
    out.push('', `failed: ${text(f.n)} (${f.outcome})`)
    if (f.output) out.push('```', f.output, '```')
  }
  const unrun = res.unrun.filter((n) => !res.failed.some((f) => f.n === n))
  if (unrun.length) {
    out.push('', 'not run, or no result in what was pasted:')
    for (const n of unrun) out.push(`  ${text(n)}`)
  }
  if (!res.failed.length && !unrun.length) out.push('', 'every step is done')
  out.push('', `evidence: ${evidenceRel}`, '')
  return out.join('\n')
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

/**
 * A board row's open steps as the hub's Needs you draws them one at a time
 * (feat-hub-control-surface phase 2): the first phase that owes any, each
 * step with its scripts and what it wants back, and the presses already
 * recorded in the project's steps store. Null whenever it cannot tell, as
 * `stepsForRow` is.
 *
 * WHAT WOULD FOOL THIS: the store is read where the project's review server
 * keeps it, under the checkout whose `.spec-env` names that server. A store
 * that is absent reads as no entries, and an absence proves nothing, so the
 * hub only ever says what an entry it found says, never "not sent".
 * `entries` is null when the store is there but unreadable.
 */
function stepGuideForRow(r) {
  if (!r || r.type !== 'steps' || !r.worktree || !r.spec) return null
  try {
    const { findSpecFolder } = require('./resolve.js')
    const hit = findSpecFolder(r.spec, r.worktree)
    if (!hit) return null
    const g = guide(hit.path)
    if (!g) return null
    const p = g.find((x) => x.steps.length)
    if (!p) return null
    const folder = path.basename(hit.path)
    let entries = []
    if (r.repo) {
      const { readSteps } = require('./steps.js')
      const { reviewOutPath } = require('./review.js')
      const read = readSteps(reviewOutPath(r.repo, folder, null), folder)
      entries = read.corrupt ? null : (read.store && read.store.entries) || []
    }
    return { phase: { n: p.n, title: p.title || '' }, steps: p.steps, entries, spec: r.spec }
  } catch {
    return null
  }
}

// --- the guide: every phase's steps, with what each wants back ------------------
//
// THE SPEC PAGE'S STEPS TAB (feat-spec-page-questions phase 5) reads every open
// step of every unfinished phase, in phase order, and each phase's `## Proof`
// as one more step. A step may carry two fields of its own, each a bullet
// nested under the step. A bullet, not a bare line: the tracker's parser keeps
// a task's nested bullets on its ticket and drops a loose paragraph, and a
// bullet never joins the step's words.
//
//   - [ ] Check the API refuses a bad token
//     - Where: any terminal
//
//     ```sh
//     curl -s -o /dev/null -w '%{http_code}' https://…
//     ```
//
//     - Result: it prints 401
//
// `Result:` says the step wants a result sent back, and what a good one looks
// like. After a script it belongs to that script; before any script it is the
// step's, and covers every script with none of its own (or, with no script, the
// step itself). A ```result block is a result already written back by
// `spec-env steps --apply`: it is never a script, and is kept beside the
// script it answers.

const FIELD_RE = /^[ \t]+[-*+][ \t]+(?:\*\*)?(Where|Result|Waiting on|Why a person|Blocks|Outcomes):(?:\*\*)?[ \t]*(.*)$/i

// A message to send, its blanks written `{{Name}}` (decision 17, `PStepMessage`).
const BLANK_RE = /\{\{\s*([^{}]+?)\s*\}\}/g
function blanksOf(body) {
  const seen = []
  for (const m of String(body).matchAll(BLANK_RE)) if (!seen.includes(m[1])) seen.push(m[1])
  return seen
}

// A fenced block a run-all script runs: not a result, not a message, not replaced.
function isRunnable(b) {
  const lang = String(b.lang).toLowerCase()
  return lang !== 'result' && lang !== 'text' && !b.replaced
}

/**
 * Each step's `where`, `result` and scripts, enriched from the same lines
 * `parseManualSteps` reads. Pure. Script `k` (1-based) is the k-th fenced block
 * that is not a ```result block; script 0 is the step itself.
 */
function guideSteps(lines) {
  const { inFence, openers, end } = sectionOpeners(lines)
  return openers.map((b, k) => {
    const stop = k + 1 < openers.length ? openers[k + 1].start : end
    const scripts = []
    let where = null
    let stepResult = null
    let waitingOn = null
    let whyPerson = null
    let blocks = null
    let outcomes = null
    const messages = []
    const written = []
    for (let i = b.end; i < stop; ) {
      if (inFence[i] && FENCE_OPEN_RE.test(lines[i])) {
        const { block, next } = fenceAt(lines, i)
        const lang = String(block.lang).toLowerCase()
        if (lang === 'result') {
          if (scripts.length) scripts[scripts.length - 1].written.push(block.body)
          else written.push(block.body)
        } else if (lang === 'text') {
          messages.push({ body: block.body, blanks: blanksOf(block.body) })
        } else {
          scripts.push({ lang: block.lang, body: block.body, result: null, written: [], replaced: Boolean(block.replaced) })
        }
        i = next
        continue
      }
      const f = inFence[i] ? null : FIELD_RE.exec(lines[i])
      if (f) {
        const key = f[1].toLowerCase()
        // A field wrapped over several lines keeps them all: each line
        // indented past its bullet, up to a blank line, a bullet or a fence.
        // Read alone, "Result: the card moves to Running, then back to"
        // told the reader half of what to look for.
        const bullet = /^[ \t]*/.exec(lines[i])[0].length
        let text = f[2]
        while (i + 1 < stop && !inFence[i + 1] && /\S/.test(lines[i + 1]) && /^[ \t]*/.exec(lines[i + 1])[0].length > bullet && !/^[ \t]*[-*+][ \t]/.test(lines[i + 1]) && !FENCE_OPEN_RE.test(lines[i + 1])) {
          i++
          text += ' ' + lines[i].trim()
        }
        const val = collapse(text) || null
        if (key === 'where' && where === null) where = val
        if (key === 'waiting on' && waitingOn === null) waitingOn = val
        if (key === 'why a person' && whyPerson === null) whyPerson = val
        // `Blocks: phase 3` names the phase that cannot be built until this
        // step is done. Anything else ("nothing", prose) blocks nothing.
        if (key === 'blocks' && blocks === null) {
          const m = /^phase\s+(\d+)\b/i.exec(val || '')
          blocks = m ? Number(m[1]) : null
        }
        // `Outcomes: Approved | Asked for changes | Rejected` names the chips
        // the page answers the step with (feat-hub-thread phase 4). The first
        // is the step done; any other is sent to the agent as what happened.
        if (key === 'outcomes' && outcomes === null) {
          const list = String(val || '').split('|').map((x) => x.trim().slice(0, 40)).filter(Boolean)
          outcomes = list.length >= 2 ? list.slice(0, 6) : null
        }
        if (key === 'result') {
          if (scripts.length) scripts[scripts.length - 1].result = val
          else stepResult = val
        }
      }
      i++
    }
    for (const s of scripts) if (s.result === null && stepResult !== null) s.result = stepResult
    // A replaced script asks for nothing: the one that replaced it does.
    for (const s of scripts) if (s.replaced) s.result = null
    const desk = scripts.some((s) => !s.replaced && (runsIn(s, 'sh') || runsIn(s, 'ps')))
    return {
      text: b.text,
      done: b.mark === 'x',
      where,
      result: stepResult,
      // The step itself wants a result only where no script can carry one.
      wantsResult: scripts.length ? false : stepResult !== null,
      waitingOn,
      whyPerson,
      blocks,
      outcomes,
      message: messages[0] || null,
      written,
      desk,
      scripts,
    }
  })
}

// The repo root above a spec folder: the nearest directory holding `.git`
// (a file in a worktree, a folder in a checkout). Null when none is found.
function repoRootOf(dir) {
  let at = path.resolve(dir)
  for (;;) {
    if (fs.existsSync(path.join(at, '.git'))) return at
    const up = path.dirname(at)
    if (up === at) return null
    at = up
  }
}

/**
 * A proof's query file, read so the page shows it inline (decision 10). It is
 * looked for beside the spec, then at the repo root. `{ text }`, or
 * `{ missing: true }` when neither holds it: the step is still shown, with the
 * path named, never dropped.
 */
function readQueryFile(specDir, rel) {
  if (!rel) return null
  // Only a path inside the repo is read: a query names a file the spec keeps.
  if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return { missing: true }
  const roots = [specDir, repoRootOf(specDir)].filter(Boolean)
  for (const root of roots) {
    try {
      const text = fs.readFileSync(path.join(root, rel), 'utf8')
      return { text: text.length > 200000 ? text.slice(0, 200000) : text }
    } catch {}
  }
  return { missing: true }
}

// How many task boxes under `## Tasks` are still open. Pure.
function openTasks(text) {
  const lines = String(text).split('\n')
  const inFence = fenceMask(lines)
  const start = lines.findIndex((l, i) => !inFence[i] && /^##\s+Tasks\s*$/i.test(l))
  if (start === -1) return 0
  let n = 0
  for (let i = start + 1; i < lines.length && (inFence[i] || !SECTION_END_RE.test(lines[i])); i++) {
    if (!inFence[i] && /^-\s*\[ \]/.test(lines[i])) n++
  }
  return n
}

/**
 * Every unfinished phase that owes a person something, in phase order:
 * `[{ n, title, file, inProgress, tasksOpen, steps, proof }]`, where `steps`
 * are the OPEN steps (numbered by their place in the section, as the file
 * reads) and `proof` is the phase's open proof or null. A phase with neither
 * is left out. Null when the folder cannot be read: nobody could look, which
 * is not "no steps".
 */
function guide(specDir) {
  const { parsePhase, phaseIsDone, phaseIsCancelled, phaseStepsOpen } = require('./resolve.js')
  const { readProof } = require('./phases.js')
  let names
  try {
    names = fs
      .readdirSync(specDir)
      .filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
      .sort()
  } catch {
    return null
  }
  const out = []
  for (const name of names) {
    let text
    try {
      text = readPhaseText(path.join(specDir, name))
    } catch {
      return null
    }
    if (phaseIsCancelled(text)) continue
    // A DONE PHASE MARKED `steps open` IS KEPT (feat-run-self-checks): an auto
    // run commits a phase and defers its person-only steps to the run's end,
    // so "done" no longer means "nothing owed". A done phase without the
    // marker is skipped, as it always was. Its proof is not re-read:
    // a done phase's proof was passed, or the phase would not be done.
    const deferred = phaseIsDone(text)
    if (deferred && !phaseStepsOpen(text)) continue
    const steps = guideSteps(text.split('\n'))
      .map((s, i) => ({ n: i + 1, ...s }))
      .filter((s) => !s.done)
    const p = deferred ? null : readProof(text)
    const proof = p && !p.passed ? { ...p, queryFile: p.query ? readQueryFile(specDir, p.query) : null } : null
    if (!steps.length && !proof) continue
    const parsed = parsePhase(text, name)
    out.push({
      n: Number(name.slice(0, 2)),
      title: parsed ? parsed.title : '',
      file: name,
      deferred,
      inProgress: /^#\s.*🔄\s*$/mu.test(text) || /^>.*\*\*Status:\*\*\s*in progress/im.test(text),
      tasksOpen: openTasks(text),
      steps,
      proof,
    })
  }
  return out
}

/**
 * Every open manual step the spec still owes, with the reason it needs a
 * person and the phase it blocks:
 * `[{ phase, title, done, n, text, whyPerson, blocks, scripts }]`. A cancelled
 * phase owes nothing, and neither does a done phase unless it is marked
 * `steps open`. Null when the folder cannot be read.
 */
function openSteps(specDir) {
  const { parsePhase, phaseIsDone, phaseIsCancelled, phaseStepsOpen } = require('./resolve.js')
  let names
  try {
    names = fs
      .readdirSync(specDir)
      .filter((n) => /^\d\d-.+\.md$/.test(n) && n !== '00-overview.md')
      .sort()
  } catch {
    return null
  }
  const out = []
  for (const name of names) {
    let text
    try {
      text = readPhaseText(path.join(specDir, name))
    } catch {
      return null
    }
    if (phaseIsCancelled(text)) continue
    if (phaseIsDone(text) && !phaseStepsOpen(text)) continue
    const parsed = parsePhase(text, name)
    guideSteps(text.split('\n')).forEach((s, i) => {
      if (s.done) return
      out.push({ phase: Number(name.slice(0, 2)), title: parsed ? parsed.title : '', done: phaseIsDone(text), n: i + 1, text: s.text, whyPerson: s.whyPerson, blocks: s.blocks, scripts: s.scripts.filter((x) => !x.replaced).map((x) => ({ lang: x.lang, body: x.body })) })
    })
  }
  return out
}

// A script that signals by name can hit a process the step never started.
const GLOBAL_KILL_RE = /(^|[\s;&|(])(pkill|killall)(\s|$)/m

/**
 * What a reader of the spec should look at again, never a refusal: open steps
 * with no `Why a person:` line, and open steps whose script kills by name.
 * Pure over `openSteps`' answer.
 *
 * WHAT WOULD FOOL THIS: a reason is any text at all. "because" passes. The
 * line exists so a reviewer has something to argue with, not as proof.
 */
function lintSteps(steps) {
  const open = steps || []
  return {
    unjustified: open.filter((s) => !s.whyPerson),
    globalKill: open.filter((s) => s.scripts.some((x) => GLOBAL_KILL_RE.test(x.body))),
  }
}

function formatLint(spec, steps) {
  if (steps === null) return `manual --lint: ${spec} — its phase files could not be read, so nothing was checked`
  const { unjustified, globalKill } = lintSteps(steps)
  if (!steps.length) return `manual --lint: ${spec} — no open manual steps`
  if (!unjustified.length && !globalKill.length) return `manual --lint: ${spec} — ${steps.length} open step(s), each says why it needs a person`
  const lines = [`manual --lint: ${spec} — ${steps.length} open step(s), ${unjustified.length} with no "Why a person:" line (advisory)`]
  for (const s of unjustified) lines.push(`  phase ${s.phase} step ${s.n}: ${s.text}`, '    could the run do this itself? if so it is a self-check; if not, say why')
  for (const s of globalKill) lines.push(`  phase ${s.phase} step ${s.n}: ${s.text}`, '    its script uses pkill or killall, which can hit a process it never started')
  return lines.join('\n')
}

/** How many steps (a proof counting as one) the guide holds. Pure. */
function guideCount(g) {
  return (g || []).reduce((n, p) => n + p.steps.length + (p.proof ? 1 : 0), 0)
}

/**
 * Whether the steps need the reader now: a phase in progress whose tasks are
 * all built is stopped at its steps. Steps in a later phase are listed but do
 * not take the page's first tab from a review or a question. Pure.
 */
function guideNeedsReader(g) {
  return (g || []).some((p) => p.inProgress && p.tasksOpen === 0 && (p.steps.length || p.proof))
}

module.exports = {
  readPhaseText,
  _sectionOpeners: sectionOpeners,
  _fenceAt: fenceAt,
  guide,
  guideSteps,
  guideCount,
  guideNeedsReader,
  openSteps,
  lintSteps,
  formatLint,
  readQueryFile,
  openTasks,
  labelOf,
  copyBlockHtml,
  stepsForRow,
  stepGuideForRow,
  stepsPanelHtml,
  parseManualSteps,
  manualSteps,
  renderSteps,
  runAllCommands,
  formatManual,
  scriptFor,
  runsIn,
  readResults,
  tickSteps,
  applyResults,
  formatResults,
}
