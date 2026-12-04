'use strict'

/**
 * Phase progress, read off the phase files' H1 emoji — the same emoji the phase
 * index mirrors, and the one `/spec-review` names as authoritative.
 *
 * Shared by `spec-env handoff` (the ticket note) and the spec-state reader
 * behind `skitterspec status`, so the two can never count one spec differently.
 * Pure: each phase arrives as `{ file, content }`.
 */

// How many are ✅, how many there are, and the first 🔄 (where the next owner
// picks up).
//
// A CANCELLED phase (➖) IS EXCLUDED FROM THE TOTAL, and counted on its own: it
// was dropped, not built, so folding it into `done` would overstate the work,
// and leaving it in the total read as "3 of 5" with nothing left to build
// (bug-cancelled-phase-state). `current` stays the phase's position among all
// files, since it names the file a reader opens.
//
// A ✅ PHASE WITH AN UNPASSED PROOF IS NOT DONE, as `phaseIsDone` says: the
// emoji records that the build finished, and the proof that a person read the
// result.
function phaseProgress(phases) {
  const named = (phases || []).filter((p) => p && typeof p.content === 'string')
  const heading = (p) => (p.content.split('\n').find((l) => /^#\s/.test(l)) || '').trim()
  const done = named.filter((p) => heading(p).endsWith('✅') && !proofIsOpen(p.content)).length
  const cancelled = named.filter((p) => heading(p).endsWith('➖')).length
  const current = named.findIndex((p) => heading(p).endsWith('🔄'))
  return { done, total: named.length - cancelled, current: current === -1 ? null : current + 1, cancelled }
}

function progressText({ done, total, current, cancelled }) {
  if (!total && !cancelled) return 'no phase files'
  let base = `${done} of ${total} phases done`
  if (cancelled) base += `, ${cancelled} cancelled`
  return current ? `${base}, phase ${current} in progress` : base
}

// --- the `## Proof` section -------------------------------------------------
//
//   ## Proof
//
//   **Hypothesis:** inbox count p95 drops below 300 ms after phase 2.
//   **Query:** `queries/inbox-count-p95.kql`
//   **Expected:** p95 under 300 ms over 5 working days.
//   **Actual:** —
//   **Evidence:** —
//
//   ```sh
//   az monitor app-insights query --app <id> --analytics-query "$(cat …)"
//   ```
//
//   - [ ] Passed
//
// A phase that carries one is a check run after a deploy: the agent runs the
// command and writes `Actual` and `Evidence`; only a person ticks `Passed`
// (feat-proof-phases). The section is the only signal, so a phase without one
// reads exactly as it always has.

const PROOF_RE = /^##\s+Proof\s*$/i
const SECTION_END_RE = /^#{1,2}\s/
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/
const FIELDS = { hypothesis: 'Hypothesis', query: 'Query', expected: 'Expected', actual: 'Actual', evidence: 'Evidence' }

// Which lines sit inside a fenced block, fences included, and where each block
// opens and closes. A closer is the opener's character at least as long, so
// ```` can hold ``` as text; an unclosed block runs to the end.
function fences(lines) {
  const mask = new Array(lines.length).fill(false)
  const blocks = []
  let open = null
  lines.forEach((l, i) => {
    const m = FENCE_RE.exec(l)
    if (open) {
      mask[i] = true
      if (m && l.trim() === m[1] && m[1][0] === open.marker[0] && m[1].length >= open.marker.length) {
        blocks.push({ start: open.start, end: i })
        open = null
      }
    } else if (m) {
      mask[i] = true
      open = { marker: m[1], start: i }
    }
  })
  if (open) blocks.push({ start: open.start, end: lines.length })
  return { mask, blocks }
}

// `—`, `-` and an empty value all mean "not written yet".
const value = (v) => {
  const t = v.trim().replace(/^`(.*)`$/, '$1').trim()
  return t && !/^[—–-]$/.test(t) ? t : null
}

/**
 * A phase file's `## Proof` section, or null when it has none:
 * `{ hypothesis, query, expected, actual, evidence, command, passed }`. Each
 * field is its value with any surrounding backticks taken off, or null where
 * it is missing or still `—`; `command` is the first fenced block's body.
 * Pure.
 *
 * A heading shown inside a fence is an example, not the section, and
 * `## Proof of concept` is some other section.
 */
function readProof(text) {
  if (typeof text !== 'string') return null
  const lines = text.split('\n')
  const { mask: inFence, blocks } = fences(lines)
  const start = lines.findIndex((l, i) => !inFence[i] && PROOF_RE.test(l))
  if (start === -1) return null
  let end = start + 1
  while (end < lines.length && (inFence[end] || !SECTION_END_RE.test(lines[end]))) end++

  const proof = { hypothesis: null, query: null, expected: null, actual: null, evidence: null, command: null, passed: false }
  const first = blocks.find((b) => b.start > start && b.start < end)
  if (first) proof.command = lines.slice(first.start + 1, first.end).join('\n').trim() || null
  for (let i = start + 1; i < end; i++) {
    const line = lines[i]
    if (inFence[i]) continue
    for (const [key, label] of Object.entries(FIELDS)) {
      const m = new RegExp(`^\\*\\*${label}:\\*\\*(.*)$`, 'i').exec(line)
      if (m) proof[key] = value(m[1])
    }
    // WHAT WOULD FOOL THIS: a `Passed` box nested under some other bullet —
    // an indented `- [x] Passed` in a note about a previous attempt. Only a
    // box at the section's left margin counts, so a nested one can never
    // mark the proof passed.
    const box = /^-\s*\[([^\]])\]\s*Passed\b/i.exec(line)
    if (box) proof.passed = box[1] === 'x' || box[1] === 'X'
  }
  return proof
}

// A proof exists and nobody has ticked `Passed` yet.
function proofIsOpen(text) {
  const proof = readProof(text)
  return Boolean(proof && !proof.passed)
}

module.exports = { phaseProgress, progressText, readProof, proofIsOpen }
