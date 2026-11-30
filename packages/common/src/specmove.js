'use strict'

/**
 * `skitterspec spec move <name> --product <key> [--json] [--dir <path>]`
 * (feat-product-specs-dirs Decision 11) — move a spec into another product's
 * specs folder: `git mv` the folder into the SAME bucket under the target's
 * `specsDir`, then rewrite (or insert) its `> **Product:**` header so the
 * folder and the header agree. It commits nothing — it prints the pathspec
 * for `/commit`, both halves of the rename.
 *
 * It works in the tree that holds the spec: the primary checkout for a
 * backlog spec, the spec's own worktree once it is in flight. A spec this tree
 * does not hold is refused rather than looked for elsewhere — moving another
 * tree's copy would leave this branch and that one disagreeing.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { loadProducts, findInRoots, BUCKETS } = require('./products.js')

// The project folder `from` sits in: the nearest ancestor holding specs/.core.
function projectDirFrom(from) {
  let dir = path.resolve(from)
  for (;;) {
    if (fs.existsSync(path.join(dir, 'specs', '.core'))) return dir
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/**
 * Rewrite the overview's `> **Product:**` line, or insert one at the end of
 * the header block under the H1. Returns the new text.
 */
function stampProduct(text, key) {
  const line = `> **Product:** ${key}`
  if (/^>\s*\*\*Product:\*\*.*$/m.test(text)) return text.replace(/^>\s*\*\*Product:\*\*.*$/m, line)
  const lines = text.split('\n')
  const h1 = lines.findIndex((l) => /^# /.test(l))
  if (h1 === -1) return `${line}\n\n${text}`
  let i = h1 + 1
  while (i < lines.length && lines[i].trim() === '') i++
  if (i < lines.length && lines[i].startsWith('>')) {
    while (i < lines.length && lines[i].startsWith('>')) i++
    lines.splice(i, 0, line)
  } else {
    lines.splice(h1 + 1, 0, '', line)
  }
  return lines.join('\n')
}

/**
 * Plan and perform a move. Returns `{ ok: true, ... }` or `{ ok: false, refused }`.
 * `git` runs a git command in `cwd` and throws on failure (injectable).
 */
function moveSpec({ from, name, product, git = defaultGit }) {
  if (!name) return { ok: false, refused: 'name a spec: skitterspec spec move <name> --product <key>' }
  if (!product) return { ok: false, refused: 'name the product to move it to: --product <key>' }
  const project = projectDirFrom(from)
  if (!project) return { ok: false, refused: `no skitterspec project here (no specs/.core above ${from})` }
  let cfg
  try {
    cfg = loadProducts(project)
  } catch (error) {
    return { ok: false, refused: error.message }
  }
  if (!cfg.configured) return { ok: false, refused: 'no products are configured (specs/.core/products.json) — there is nowhere to move it' }
  const target = cfg.products.find((p) => p.key === product || p.code === String(product).toUpperCase())
  if (!target) return { ok: false, refused: `unknown product "${product}" — products are: ${cfg.products.map((p) => p.key).join(', ')}` }

  const hits = findInRoots(project, path.basename(name))
  if (!hits.length) return { ok: false, refused: `${name} is not in this tree (${project}) — run it where the spec is: the primary checkout for a backlog spec, its worktree once started` }
  const owners = [...new Set(hits.map((h) => h.product))]
  if (owners.length > 1) return { ok: false, refused: `${name} is in more than one product here: ${hits.map((h) => `${h.specsDir}/${h.bucket}/${name}`).join(', ')}` }
  const src = hits[0]
  if (src.product === target.key) return { ok: false, refused: `${name} is already in product ${target.key} (${src.specsDir}/${src.bucket}/${name})` }
  for (const bucket of BUCKETS) {
    const clash = path.join(project, ...target.dir.split('/'), bucket, path.basename(name))
    if (fs.existsSync(clash)) return { ok: false, refused: `${target.dir}/${bucket}/${name} already exists — names are unique across products` }
  }

  const fromRel = `${src.specsDir}/${src.bucket}/${path.basename(name)}`
  const toRel = `${target.dir}/${src.bucket}/${path.basename(name)}`
  // The target's folder may not exist yet: a product before its first spec.
  fs.mkdirSync(path.join(project, ...target.dir.split('/'), src.bucket), { recursive: true })
  let tracked = true
  try {
    git(project, ['mv', '--', fromRel, toRel])
  } catch {
    // An untracked folder (written, not yet committed) cannot be `git mv`d;
    // it moves on disk, and /commit adds it where it now is.
    tracked = false
    fs.renameSync(path.join(project, ...fromRel.split('/')), path.join(project, ...toRel.split('/')))
  }
  const overview = path.join(project, ...toRel.split('/'), '00-overview.md')
  let stamped = false
  if (fs.existsSync(overview)) {
    fs.writeFileSync(overview, stampProduct(fs.readFileSync(overview, 'utf8'), target.key))
    stamped = true
  }
  return { ok: true, spec: path.basename(name), from: fromRel, to: toRel, product: target.key, code: target.code, bucket: src.bucket, tracked, stamped }
}

function defaultGit(cwd, argv) {
  return execFileSync('git', ['-C', cwd, ...argv], { stdio: ['ignore', 'pipe', 'pipe'] }).toString()
}

/** The CLI: prints the move and the pathspec; exit 0 moved, 1 refused. */
function specMoveCommand(argv, { cwd = process.cwd(), out = process.stdout, git } = {}) {
  const positional = []
  const flags = { json: false, product: null, dir: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') flags.json = true
    else if (a === '--product') flags.product = argv[++i]
    else if (a === '--dir') flags.dir = argv[++i]
    else positional.push(a)
  }
  const r = moveSpec({ from: path.resolve(flags.dir || cwd), name: positional[0], product: flags.product, ...(git ? { git } : {}) })
  if (flags.json) {
    out.write(JSON.stringify(r, null, 2) + '\n')
    return r.ok ? 0 : 1
  }
  if (!r.ok) {
    out.write(`spec move: refused — ${r.refused}\n`)
    return 1
  }
  out.write(
    [
      `spec move: ${r.spec} → product ${r.product} (${r.code})`,
      `  from:      ${r.from}/`,
      `  to:        ${r.to}/`,
      `  header:    ${r.stamped ? `> **Product:** ${r.product}` : 'no 00-overview.md — nothing stamped'}`,
      ...(r.tracked ? [] : ['  note:      the folder was not tracked by git — moved on disk']),
      '  committed: no — /commit it, naming both paths:',
      `    git add -- ${r.from} ${r.to}`,
      `    git commit -m "chore(spec): move ${r.spec} to ${r.product}" -- ${r.from} ${r.to}`,
      '  the tracker re-files it on the next push',
    ].join('\n') + '\n',
  )
  return 0
}

module.exports = { moveSpec, stampProduct, specMoveCommand }
