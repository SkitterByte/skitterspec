'use strict'

/**
 * `skitterspec settings [help | <name> [<value> | --unset]] [--json] [--dir <path>]`
 * — the engine behind `/spec-settings` (feat-spec-settings).
 *
 * Bare (or `help`): every setting, grouped, with its value, where that came
 * from, whose it is and a one-line help — the listing IS the help (decision
 * 6). `<name>`: one setting in full. `<name> <value>` / `--unset`: change it.
 *
 * Team settings are written into the tree you stand in — a worktree's config
 * is its branch's — and you commit them, as `spec-env code` does (decision 3).
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { loadEnvConfig } = require('../env/config.js')
const { primaryAnchor, projectIn } = require('../env/project.js')
const { GROUPS, findEntry, allEntries } = require('./registry.js')
const { resolveEntry, otherKeys } = require('./resolve.js')
const { writeSetting, SECRET_WARNING } = require('./write.js')
const { writeProducts, productRows, OPS: PRODUCT_OPS } = require('./products.js')

function git(cwd) {
  return (argv) => {
    try {
      return execFileSync('git', ['-C', cwd, ...argv], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
    } catch {
      return null
    }
  }
}

/** Where to read and write: the tree you stand in, and the primary checkout. */
function context(from, entries = allEntries()) {
  const anchor = primaryAnchor(from, git(from))
  const top = git(from)(['rev-parse', '--show-toplevel'])
  const treeDir = top ? projectIn(path.resolve(top), anchor.prefix) : from
  let config = null
  let error = null
  try {
    config = loadEnvConfig(treeDir).config
  } catch (e) {
    error = e.message
  }
  let raw = null
  try {
    raw = JSON.parse(fs.readFileSync(path.join(treeDir, 'specs', '.core', 'env.config.json'), 'utf8'))
  } catch {
    raw = null
  }
  const registry = (config && config.registry) || '.spec-env/registry.json'
  const stateDir = path.join(anchor.dir, path.posix.dirname(registry) || '.spec-env')
  return { treeDir, primaryDir: anchor.dir, stateDir, config, raw, error, entries }
}

const show = (v) => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v))

function rows(ctx) {
  return ctx.entries.map((e) => ({ entry: e, ...resolveEntry(e, ctx) }))
}

function renderList(ctx) {
  const all = rows(ctx)
  const w = Math.max(...all.map((r) => r.entry.name.length))
  const vw = Math.min(24, Math.max(...all.map((r) => show(r.value).length)))
  const lines = [`skitterspec settings — ${ctx.treeDir}`, '']
  const groups = GROUPS.concat([...new Set(ctx.entries.map((e) => e.group))].filter((g) => !GROUPS.includes(g)))
  for (const g of groups) {
    if (g === 'Products') {
      lines.push(g)
      for (const r of productRows(ctx.treeDir)) {
        const src = r.source === 'cannot tell' ? `cannot tell — ${r.why}` : r.source
        lines.push(`  ${r.name.padEnd(w)}  ${show(r.value).padEnd(vw)}  ${`team · ${src}`.padEnd(30)}  ${r.name === 'products' ? 'One specs folder; product adopt <key> <CODE> starts products' : 'A product: its code and specs folder'}`)
      }
      lines.push('')
      continue
    }
    const inGroup = all.filter((r) => r.entry.group === g)
    if (!inGroup.length) continue
    lines.push(g)
    for (const r of inGroup) {
      const mark = r.entry.class === 'guard' ? ' ⚑' : r.entry.class === 'secret' ? ' 🔒' : ''
      const src = r.source === 'cannot tell' ? `cannot tell — ${r.why}` : r.source
      lines.push(`  ${r.entry.name.padEnd(w)}  ${show(r.value).padEnd(vw)}  ${`${r.entry.scope} · ${src}`.padEnd(30)}  ${r.entry.help}${mark}`)
    }
    lines.push('')
  }
  const others = otherKeys(ctx.raw, ctx.entries)
  if (others.length) {
    lines.push('Other env.config.json keys (read-only here — edit the file; specs/.core/env.config.md documents each)')
    for (const o of others) lines.push(`  ${o.path}  ${o.hidden ? '(hidden — looks like a secret)' : show(o.value).slice(0, 60)}`)
    lines.push('')
  }
  lines.push('  /spec-settings <name> shows one · <name> <value> sets it · <name> --unset clears it')
  lines.push(`  /spec-settings product ${PRODUCT_OPS.join('|')} … changes products (adopt <key> <CODE> · add <key> <CODE> --specs-dir <path> · code <key> <CODE> · default <key>)`)
  lines.push('  team = committed in env.config.json (commit the change) · you = this machine only · ⚑ changes a guard aimed at Claude')
  lines.push(`  🔒 ${SECRET_WARNING}`)
  return lines.join('\n') + '\n'
}

function renderOne(entry, r) {
  return (
    [
      `${entry.name}  (${entry.group} · ${entry.scope}${entry.class === 'guard' ? ' · changes a guard aimed at Claude' : ''})`,
      `  value:   ${show(r.value)}  (${r.source === 'cannot tell' ? `cannot tell — ${r.why}` : r.source})`,
      `  accepts: ${entry.values}`,
      `  ${entry.help}.`,
      `  ${entry.detail}`,
      `  set: /spec-settings ${entry.name} <value> · clear: /spec-settings ${entry.name} --unset`,
    ].join('\n') + '\n'
  )
}

function parseArgs(argv) {
  const flags = { json: false, unset: false, dir: null, specsDir: null }
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') flags.json = true
    else if (a === '--unset') flags.unset = true
    else if (a === '--dir') flags.dir = argv[++i]
    else if (a === '--specs-dir') flags.specsDir = argv[++i]
    else positional.push(a)
  }
  return { flags, positional }
}

/** Returns the exit code. */
function settingsCommand(argv, { out = process.stdout, cwd = process.cwd(), entries } = {}) {
  const { flags, positional } = parseArgs(argv.filter((a) => a !== '--install'))
  const ctx = context(path.resolve(flags.dir || cwd), entries || allEntries())
  // The routine-command list for Claude Code's own permissions
  // (feat-run-self-checks): not a setting of this project's config, so it
  // answers before the entries are consulted.
  if (positional[0] === 'permissions' && positional.length === 1) {
    return require('./permissions.js').permissionsCommand(argv, { out, project: ctx.primaryDir || ctx.treeDir })
  }
  const [name, ...rest] = positional
  const value = rest.length ? rest.join(' ') : undefined
  const say = (obj, text) => out.write(flags.json ? JSON.stringify(obj, null, 2) + '\n' : text)

  if (!name || name === 'help') {
    say(
      {
        ok: true,
        dir: ctx.treeDir,
        settings: rows(ctx).map((r) => ({ name: r.entry.name, group: r.entry.group, scope: r.entry.scope, class: r.entry.class, value: r.value, source: r.source, help: r.entry.help })),
        other: otherKeys(ctx.raw, ctx.entries),
        products: productRows(ctx.treeDir),
        warning: SECRET_WARNING,
      },
      renderList(ctx),
    )
    return 0
  }

  if (name === 'product' || name === 'products') {
    if (!rest.length) {
      const rowsP = productRows(ctx.treeDir)
      say({ ok: true, products: rowsP }, rowsP.map((r) => `${r.name}  ${show(r.value)}  (${r.source})`).join('\n') + '\n')
      return 0
    }
    const [op, key, code] = rest
    const r = writeProducts(ctx.treeDir, op, { key, code, ...(flags.specsDir ? { dir: flags.specsDir } : {}) })
    if (!r.ok) {
      say(r, `skitterspec settings: ${r.error}. Nothing changed.\n${/credential/.test(r.error) ? `  🔒 ${SECRET_WARNING}\n` : ''}`)
      return 1
    }
    say(r, `skitterspec settings: product ${op} ${key} done — commit ${commitPath(ctx.treeDir, r.file)} to keep it\n`)
    return 0
  }

  if (value === undefined && !flags.unset) {
    const entry = findEntry(name, ctx.entries)
    if (!entry) {
      // Reading goes through the same refusal as writing, so a secret-shaped
      // name gets the warning and never a lookup.
      const r = writeSetting(name, undefined, {}, ctx)
      say(r, `skitterspec settings: ${r.error}.\n${r.warning ? `  🔒 ${r.warning}\n` : ''}`)
      return 1
    }
    const r = resolveEntry(entry, ctx)
    say({ ok: true, name, ...r, scope: entry.scope, class: entry.class, values: entry.values, help: entry.help, detail: entry.detail }, renderOne(entry, r))
    return 0
  }

  const r = writeSetting(name, value, { unset: flags.unset }, ctx)
  if (!r.ok) {
    say(r, `skitterspec settings: ${r.error}. Nothing changed.\n${r.warning ? `  🔒 ${r.warning}\n` : ''}`)
    return 1
  }
  const where = commitPath(ctx.treeDir, r.file)
  const tail =
    (r.scope === 'team' ? (r.changed ? ` — commit ${where} to keep it` : ' — already so; nothing changed') : ` (${r.file}, this machine only)`) +
    (r.after ? `; ${r.after}` : '')
  say(r, `skitterspec settings: ${name} ${r.value === null ? 'cleared' : `= ${show(r.value)}`}${tail}\n`)
  return 0
}

/**
 * A written file as the path to commit: relative to the tree, with forward
 * slashes on every platform, since it is a path to hand to git. `p` is the
 * path module, passed so a test can ask for Windows' answer anywhere. Pure.
 */
function commitPath(treeDir, file, p = path) {
  const rel = p.relative(treeDir, file)
  return rel ? rel.split(p.sep).join('/') : file
}

module.exports = { settingsCommand, context, renderList, commitPath }
