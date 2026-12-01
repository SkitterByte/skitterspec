'use strict'

/**
 * What a provider tells `/spec-settings` (feat-spec-settings phase 5): its
 * config keys as settings entries, and one SECRET row that says only whether
 * a credential is set.
 *
 * Entries take the shape common's settings registry speaks
 * (`packages/common/src/settings/registry.js`): `store: 'file'` on the
 * provider's committed config, a `parse` per key, and help text. Common never
 * learns a provider's keys; the provider hands them over at registration.
 *
 * THE CREDENTIAL ROW NEVER CARRIES A VALUE. `credentialPresent` asks the
 * provider's own resolver — the same code a sync uses, so the answer cannot
 * disagree with what a push would find — and keeps only whether it found one
 * and where. The token it resolved never leaves this function. A `keyCommand`
 * (a password manager) is NOT run: the stub below stands in for it, so the row
 * says "keyCommand, not run" rather than prompting for a fingerprint or
 * printing anything.
 */

const fs = require('node:fs')
const path = require('node:path')

const parsers = {
  text: () => (raw) => {
    const s = String(raw).trim()
    return s ? { ok: true, value: s } : { ok: false, reason: 'expects a value — use --unset to clear it' }
  },
  enum: (values) => (raw) => {
    const s = String(raw).trim()
    return values.includes(s) ? { ok: true, value: s } : { ok: false, reason: `expects one of ${values.join(', ')}` }
  },
  int: () => (raw) => {
    const n = Number(String(raw).trim())
    return Number.isInteger(n) && n > 0 ? { ok: true, value: n } : { ok: false, reason: 'expects a whole number' }
  },
  bool: () => (raw) => {
    const s = String(raw).trim().toLowerCase()
    if (['true', 'on', 'yes'].includes(s)) return { ok: true, value: true }
    if (['false', 'off', 'no'].includes(s)) return { ok: true, value: false }
    return { ok: false, reason: 'expects true or false' }
  },
  list: () => (raw) => ({ ok: true, value: String(raw).split(',').map((x) => x.trim()).filter(Boolean) }),
  url: () => (raw) => {
    const s = String(raw).trim()
    return /^https:\/\/[^\s/]+/.test(s) ? { ok: true, value: s.replace(/\/+$/, '') } : { ok: false, reason: 'expects an https:// URL' }
  },
  // The NAME of an environment variable — never its value.
  envName: () => (raw) => {
    const s = String(raw).trim()
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? { ok: true, value: s } : { ok: false, reason: 'expects an environment variable NAME, such as GITHUB_TOKEN — never the token itself' }
  },
}

const VALUES = {
  text: 'any text',
  int: 'a whole number',
  bool: 'true, false',
  list: 'a comma-separated list',
  url: 'an https:// URL',
  envName: 'an environment variable name (not its value)',
}

/**
 * Whether a credential is set, and where — never what it is.
 * `{ present: true|false|null, via }`; `null` is cannot-tell (a store that
 * exists but could not be read).
 */
function credentialPresent(resolveCredential, config, env = process.env) {
  let r
  try {
    r = resolveCredential(config, env, { run: () => ({ ok: true, stdout: 'not-run' }) })
  } catch {
    return { present: null, via: 'cannot tell' }
  }
  if (r && r.ok) {
    if (r.source === 'env') return { present: true, via: `env ${r.envVar || (r.envVars || []).join(' + ')}` }
    if (r.source === 'command') return { present: true, via: 'keyCommand, not run' }
    return { present: true, via: 'credentials store' }
  }
  const error = (r && r.error) || ''
  if (/^no /.test(error)) return { present: false, via: null }
  return { present: null, via: 'cannot tell — store not readable' }
}

/**
 * The settings entries for one provider.
 *
 * @param {object} o
 * @param {string} o.provider   e.g. 'github' — every name starts `<provider>.`
 * @param {string} o.label      e.g. 'GitHub' — the group is `<label> sync`
 * @param {string} o.bin        e.g. 'skitterspec-github'
 * @param {string} o.configFile project-relative, posix
 * @param {Array<[string, string, string, (string[]|undefined)]>} o.keys
 *        `[dottedPath, kind, help, enumValues?]`
 * @param {(dir: string) => { config: object }} o.loadConfig
 * @param {Function} o.resolveCredential  the provider's own resolver
 * @param {string} o.credentialHelp
 */
function providerEntries({ provider, prefix = provider, label, bin, configFile, keys, loadConfig, resolveCredential, credentialHelp }) {
  const group = `${label} sync`
  const doctor = `\`${bin} spec-sync doctor\` checks it against ${label}`
  const entries = keys.map(([dotted, kind, help, values]) => ({
    name: dotted.startsWith(`${prefix}.`) ? dotted : `${prefix}.${dotted}`,
    group,
    scope: 'team',
    class: 'plain',
    store: 'file',
    file: configFile,
    path: dotted.split('.'),
    create: false,
    parse: kind === 'enum' ? parsers.enum(values) : parsers[kind](),
    values: kind === 'enum' ? values.join(', ') : VALUES[kind],
    help,
    detail: `In ${configFile}. Checked here against its shape only; ${doctor}.`,
    after: `run ${bin} spec-sync doctor to check it against ${label}`,
    // What the provider's loader makes of an unset key: its default.
    effective: (dir) => {
      let node = loadConfig(dir).config
      for (const k of dotted.split('.')) node = node == null ? undefined : node[k]
      return node
    },
    // The edited file must still load: the provider's own loader decides.
    validate: (text, dir) => {
      JSON.parse(text)
      const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), `${provider}-settings-`))
      try {
        fs.mkdirSync(path.join(tmp, path.dirname(configFile)), { recursive: true })
        fs.writeFileSync(path.join(tmp, configFile), text)
        loadConfig(tmp)
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
      }
      return dir
    },
  }))
  entries.push({
    name: `${prefix}.credential`,
    group,
    scope: 'you',
    class: 'secret',
    store: 'secret',
    parse: () => ({ ok: false, reason: 'is a secret' }),
    values: `set outside Claude: ${bin} spec-sync credentials set`,
    help: `Your ${label} credential — only whether it is set`,
    detail: credentialHelp || `Set it in your own terminal with \`${bin} spec-sync credentials set\`, or in the env var its config names. Never in Claude, never with \`!\`.`,
    present: (ctx) => {
      let config
      try {
        config = loadConfig(ctx.treeDir).config
      } catch {
        return { present: null, via: 'cannot tell — config not readable' }
      }
      return credentialPresent(resolveCredential, config, ctx.env || process.env)
    },
  })
  return entries
}

module.exports = { providerEntries, credentialPresent, parsers }
