'use strict'

/**
 * chore-hub-docs-bare-addresses: the hub is served at its bare address with
 * no token and no device pairing (feat-hub-easy-access), so docs/hub.html
 * must not describe either.
 *
 * WHAT WOULD FOOL THIS: it reads one page for a fixed set of phrases. New
 * wording for the same idea, or the same phrase on another page, goes
 * unchecked. Review servers still carry a token and relay pairing still
 * exists, so neither is refused on its own: only the hub's tokened paths and
 * the hub pairing commands are.
 */

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const DOCS = path.join(__dirname, '..', 'docs')
const read = (name) => fs.readFileSync(path.join(DOCS, name), 'utf8')

// What a hub page must never say again: a path under a token, the removed
// pairing commands, and a device being paired to the hub.
const STALE = [
  { what: 'a hub path under /<token>/', re: /&lt;token&gt;/ },
  { what: 'skitterspec host pair', re: /\bhost pair\b/ },
  { what: 'skitterspec hub rotate', re: /\bhub rotate\b/ },
  { what: 'a paired device', re: /\bpaired device\b/ },
  { what: 'the way to pair a device', re: /\bpair (a|this) device\b/ },
]

function staleIn(html) {
  const found = []
  for (const { what, re } of STALE) {
    const m = re.exec(html)
    if (m) found.push(`${what}: …${html.slice(Math.max(0, m.index - 60), m.index + 60)}…`)
  }
  return found
}

test('hub.html describes the bare-address hub, with no token or device pairing', () => {
  assert.deepStrictEqual(staleIn(read('hub.html')), [])
})

test('the check finds a tokened hub path and a pairing line when they are there', () => {
  const html = '<span class="m">/&lt;token&gt;/agent/x/y</span> run <span class="m">skitterspec host pair</span> on a paired device'
  assert.strictEqual(staleIn(html).length, 3)
})

test('stays silent on relay pairing, which still exists', () => {
  const relay = '<span class="m">skitterspec hub relay pair</span> prints a one-time code, so a paired phone stays paired.'
  assert.deepStrictEqual(staleIn(relay), [])
})

test('review.html keeps its review-server token, which still exists', () => {
  // Not checked by STALE on purpose: the review server is still tokened.
  assert.match(read('review.html'), /&lt;token&gt;/)
})
