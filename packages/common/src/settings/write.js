'use strict'

/**
 * Changing one setting (feat-spec-settings). The order is the guard:
 *
 *   1. a name no entry has is refused — and a name that looks like a secret is
 *      refused with the secrets warning rather than "unknown";
 *   2. a secret-class entry is refused, always;
 *   3. a value that looks like a credential is refused, for EVERY key;
 *   4. the entry's own parser;
 *   5. the write, through the function the owning command already uses.
 *
 * A refusal names the setting and never the value: echoing a pasted token
 * would put it on screen and in the transcript, which is the leak this exists
 * to stop.
 */

const fs = require('node:fs')
const path = require('node:path')
const { setJsonPath, setSessionCode } = require('../env/projectedit.js')
const { readUserDefault, writeUserDefault, userDefaultPath } = require('../env/run.js')
const { writeLocal } = require('../env/ide.js')
const { findEntry, allowedPaths, ENTRIES } = require('./registry.js')
const { isSecretKey, looksLikeSecret } = require('./secrets.js')

const SECRET_WARNING =
  'Secrets (tokens, keys, passwords) are never shown or set through /spec-settings. ' +
  "Set them in your own terminal — not in Claude, and not with `!`, whose output lands in the chat — with your provider's " +
  '`spec-sync credentials set`, or in the env var its config names.'

function refuse(name, why, extra = {}) {
  return { ok: false, name, error: why, ...extra }
}

/**
 * @param {string} name   the setting
 * @param {string|undefined} raw  the value as typed; ignored with `unset`
 * @param {{ unset?: boolean }} opts
 * @param {object} ctx  `{ treeDir, primaryDir, stateDir, config, entries? }`
 */
function writeSetting(name, raw, { unset = false } = {}, ctx) {
  const entries = ctx.entries || ENTRIES
  const entry = findEntry(name, entries)
  if (!entry) {
    if (isSecretKey(name, allowedPaths(entries))) return refuse(name, `${name} looks like a secret, and nothing here reads or writes one`, { secret: true, warning: SECRET_WARNING })
    return refuse(name, `no setting named ${name} — /spec-settings lists them`)
  }
  if (entry.class === 'secret') return refuse(name, `${name} is a secret, and nothing here reads or writes one`, { secret: true, warning: SECRET_WARNING })
  if (!unset) {
    if (raw === undefined) return refuse(name, `${name} needs a value (${entry.values}), or --unset`)
    if (looksLikeSecret(raw)) {
      return refuse(name, `that value looks like a credential, so it was not written and is not shown — ${name} expects ${entry.values}`, {
        secret: true,
        warning: SECRET_WARNING,
      })
    }
  }
  let value
  if (!unset) {
    const parsed = entry.parse(raw)
    if (!parsed.ok) return refuse(name, `${name} ${parsed.reason}`)
    value = parsed.value
  }

  if (entry.store === 'env') {
    const file = path.join(ctx.treeDir, 'specs', '.core', 'env.config.json')
    let text
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (e) {
      if (e.code === 'ENOENT') return refuse(name, `no specs/.core/env.config.json here — it turns isolation on, so it is not created to hold one setting. Run skitterspec init --isolation first`)
      return refuse(name, `${file}: ${e.message}`)
    }
    let edited
    try {
      edited =
        entry.name === 'session.code' && value !== false
          ? setSessionCode(text, unset ? null : value)
          : setJsonPath(text, entry.path, unset ? undefined : value)
    } catch (e) {
      return refuse(name, `${file}: ${e.message}`)
    }
    if (edited !== text) fs.writeFileSync(file, edited)
    return { ok: true, name, value: unset ? null : value, scope: 'team', file, changed: edited !== text }
  }

  if (entry.store === 'file') {
    const file = path.join(ctx.treeDir, ...entry.file.split('/'))
    let text
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch (e) {
      if (e.code !== 'ENOENT') return refuse(name, `${file}: ${e.message}`)
      if (unset) return { ok: true, name, value: null, scope: 'team', file, changed: false }
      if (!entry.create) return refuse(name, `no ${entry.file} here`)
      text = '{}\n'
    }
    let edited
    try {
      edited = setJsonPath(text, entry.path, unset ? undefined : value)
      if (entry.validate) entry.validate(edited, ctx.treeDir)
    } catch (e) {
      return refuse(name, `${file}: ${e.message}`)
    }
    if (edited !== text || !fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, edited)
    }
    return { ok: true, name, value: unset ? null : value, scope: 'team', file, changed: true, after: entry.after || null }
  }

  if (entry.store === 'run-default') {
    const cur = readUserDefault(ctx.stateDir)
    if (cur.corrupt) return refuse(name, `${userDefaultPath(ctx.stateDir)} is not readable — move it aside; it was not written over`)
    const next = { ...(cur.value || {}) }
    if (unset) delete next[entry.field]
    else next[entry.field] = value
    const file = writeUserDefault(ctx.stateDir, next)
    return { ok: true, name, value: unset ? null : value, scope: 'you', file, changed: true }
  }

  if (entry.store === 'ide') {
    const r = writeLocal(ctx.primaryDir, ctx.config, unset ? null : value)
    if (!r.ok) return refuse(name, r.error)
    return { ok: true, name, value: unset ? null : value, scope: 'you', file: r.file, changed: true }
  }

  if (entry.store === 'relay') {
    const { writeRelayKey } = require('../hub/relay-config.js')
    const dir = ctx.hubDir || require('../hub/server.js').hubStateDir()
    const r = writeRelayKey(dir, entry.field, unset ? null : value)
    if (!r.ok) return refuse(name, r.reason)
    return { ok: true, name, value: unset ? null : value, scope: 'you', file: r.file, changed: true }
  }

  if (entry.write) return entry.write(unset ? undefined : value, ctx)
  return refuse(name, `${name} cannot be changed here`)
}

module.exports = { writeSetting, SECRET_WARNING }
