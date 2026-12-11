'use strict'

/**
 * What each setting is set to and where that came from (feat-spec-settings).
 * Reads through the same functions the owning commands use — the run default
 * through `readUserDefault`, the IDE through `readLocal` — so the listing can
 * never disagree with `/spec-auto` or `/spec-ide` about what is in force.
 *
 * NOTHING HERE OPENS A CREDENTIAL STORE. A secret-class entry has no store
 * this module can read (decision 7); its presence comes from a provider's
 * `credentialPresent()`, which answers a boolean.
 */

const fs = require('node:fs')
const path = require('node:path')
const { readUserDefault } = require('../env/run.js')
const { readLocal } = require('../env/ide.js')
const { DEFAULT_CONFIG } = require('../env/config.js')
const { ENTRIES } = require('./registry.js')
const { isSecretKey, looksLikeSecret } = require('./secrets.js')

/** The hub's state dir, where relay.json lives; a test passes `ctx.hubDir`. */
const relayDir = (ctx) => ctx.hubDir || require('../hub/server.js').hubStateDir()

function get(obj, keys) {
  let node = obj
  for (const k of keys) {
    if (!node || typeof node !== 'object' || !(k in node)) return undefined
    node = node[k]
  }
  return node
}

/**
 * `{ value, source }` for one entry. `source` is where the value came from:
 * `env.config.json`, `default`, `derived` (computed, e.g. land.specDocs from a
 * tracker), `this machine`, `unset`, or `cannot tell` with a `why`.
 */
function resolveEntry(entry, ctx) {
  if (entry.class === 'secret') {
    const p = entry.present ? entry.present(ctx) : null
    if (!p) return { value: null, source: 'cannot tell', why: 'no provider answered' }
    if (p.present === null) return { value: null, source: 'cannot tell', why: p.via || 'no answer' }
    return { value: p.present ? 'set' : 'not set', source: p.via || 'outside Claude' }
  }
  if (entry.store === 'env') {
    const written = ctx.raw ? get(ctx.raw, entry.path) : undefined
    const effective = ctx.config ? get(ctx.config, entry.path) : undefined
    if (written !== undefined) return { value: effective !== undefined ? effective : written, source: 'env.config.json' }
    const shipped = get(DEFAULT_CONFIG, entry.path)
    if (effective !== undefined && effective !== shipped) return { value: effective, source: 'derived' }
    if (effective === '' || effective == null) return { value: null, source: 'unset' }
    return { value: effective, source: 'default' }
  }
  if (entry.store === 'file') {
    let raw
    try {
      raw = JSON.parse(fs.readFileSync(path.join(ctx.treeDir, ...entry.file.split('/')), 'utf8'))
    } catch (e) {
      if (e.code === 'ENOENT') return { value: null, source: 'not configured' }
      return { value: null, source: 'cannot tell', why: `${path.basename(entry.file)} is not readable` }
    }
    const v = get(raw, entry.path)
    if (v !== undefined && v !== '') return { value: v, source: path.basename(entry.file) }
    if (entry.effective) {
      try {
        const d = entry.effective(ctx.treeDir)
        if (d !== undefined && d !== null && d !== '' && !(Array.isArray(d) && !d.length)) return { value: d, source: 'default' }
      } catch {
        // A loader that cannot read the file has no default to offer.
      }
    }
    return { value: null, source: 'unset' }
  }
  if (entry.store === 'run-default') {
    const cur = readUserDefault(ctx.stateDir)
    if (cur.corrupt) return { value: null, source: 'cannot tell', why: 'auto.json is not readable' }
    const v = cur.value ? cur.value[entry.field] : undefined
    return v === undefined ? { value: null, source: 'unset' } : { value: v, source: 'this machine' }
  }
  if (entry.store === 'ide') {
    const cur = readLocal(ctx.primaryDir, ctx.config)
    if (!cur.ok) return { value: null, source: 'cannot tell', why: 'local.json is not readable' }
    return cur.data.ide ? { value: cur.data.ide, source: 'this machine' } : { value: null, source: 'unset' }
  }
  if (entry.store === 'relay') {
    const { readRelayConfig } = require('../hub/relay-config.js')
    const cur = readRelayConfig(relayDir(ctx))
    if (cur.corrupt) return { value: null, source: 'cannot tell', why: 'relay.json is not readable' }
    if (entry.field === 'secretEnv' && (!cur.config || !cur.config.secretEnvSet)) return { value: require('../hub/relay-config.js').DEFAULT_SECRET_ENV, source: 'default' }
    if (!cur.config) return { value: null, source: 'unset' }
    const v = cur.config[entry.field]
    return v ? { value: v, source: 'this machine' } : { value: null, source: 'unset' }
  }
  if (entry.resolve) return entry.resolve(ctx)
  return { value: null, source: 'cannot tell', why: 'no reader for this setting' }
}

/**
 * The env.config.json keys no entry covers, as `[{ path, value }]` leaves, for
 * the read-only part of the listing. A key that looks like it holds a
 * credential, or a value that looks like one, is listed HIDDEN — never its
 * value — because this listing is the one Claude may run.
 */
function otherKeys(raw, entries = ENTRIES) {
  if (!raw || typeof raw !== 'object') return []
  const covered = new Set(entries.filter((e) => e.path && e.store === 'env').map((e) => e.path.join('.')))
  const out = []
  const walk = (node, at) => {
    for (const [k, v] of Object.entries(node)) {
      const p = at.concat(k)
      const dotted = p.join('.')
      if (covered.has(dotted)) continue
      if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) {
        walk(v, p)
        continue
      }
      const hidden = isSecretKey(p) || looksLikeSecret(v)
      out.push({ path: dotted, value: hidden ? null : v, hidden })
    }
  }
  walk(raw, [])
  return out
}

module.exports = { resolveEntry, otherKeys, get }
