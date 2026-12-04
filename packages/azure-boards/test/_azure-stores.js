'use strict'

// What Azure DevOps does to a markdown description it stores, as measured on
// AB#1322 (bug-azure-placeholder-stripping) and AB#57/AB#194 before it:
//
//   1. A raw tag-shaped token is DELETED — `<name>`, `<level|x.y.z>` — in
//      prose, code spans and fenced blocks alike.
//   2. Entities already in the text are kept as entities: `&lt;name>` is
//      stored as `&lt;name&gt;`, never double-encoded to `&amp;lt;`.
//   3. Stray HTML specials are entity-encoded: `>` → `&gt;`, `&` → `&amp;`,
//      `"` → `&quot;`.
//
// Modelled as strip, decode, re-encode, which gives exactly those three. Not
// a module the provider ships: a fixture, so tests can say "Boards stored
// this" without a live org.

const { decodeEntities } = require('../src/dialect.js')

const TAG_SHAPED = /<\/?[a-zA-Z][^<>\s]*(?:\s[^<>]*)?>/g

function azureStores(text) {
  return decodeEntities(String(text).replace(TAG_SHAPED, ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

module.exports = { azureStores }
