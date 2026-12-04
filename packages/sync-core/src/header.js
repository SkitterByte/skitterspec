'use strict'

/**
 * A spec's `> **Field:**` header lines, read from the header block only:
 * everything before the first `## ` heading, with fenced blocks left out.
 *
 * The twin of `common/src/env/resume.js`'s `headerLines`/`headerValue`.
 * sync-core depends on no common package, so it keeps its own copy, and
 * `header-block-readers.test.js` holds the two to one answer.
 *
 * WHAT WOULD FOOL A WHOLE-FILE READ: a spec that documents the grammar. A
 * fenced `> **Gating:** …` example would be mirrored onto the ticket as the
 * spec's own (bug-header-block-readers). A header written below the first
 * `## ` is not read; the header block is where every skill writes one.
 */

function headerLines(text) {
  const out = []
  let fence = null
  for (const line of String(text || '').split(/\r?\n/)) {
    const f = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      if (f && f[1] === fence) fence = null
      continue
    }
    if (f) {
      fence = f[1]
      continue
    }
    if (/^##\s/.test(line)) break
    out.push(line)
  }
  return out
}

// The raw value of the first `> **<field>:**` header line, trimmed, or null.
// Callers decide what an empty value or a `—` placeholder means.
function headerRaw(text, field) {
  const re = new RegExp(`^>\\s*\\*\\*${field}:\\*\\*[ \\t]*(.*)$`)
  for (const line of headerLines(text)) {
    const m = re.exec(line)
    if (m) return m[1].trim()
  }
  return null
}

module.exports = { headerLines, headerRaw }
