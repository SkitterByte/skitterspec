'use strict'

/**
 * Where specs live — the one place that knows.
 *
 * A project keeps its specs in lifecycle buckets under a SPECS ROOT
 * (`<root>/<bucket>/<name>/`). Most projects have one root, `specs`, and no
 * config at all. A project holding several products declares them in
 * `specs/.core/products.json`, each with its own root:
 *
 *   {
 *     "products": {
 *       "ereqs":     { "specsDir": "specs",                    "code": "ERQ" },
 *       "tendering": { "specsDir": "services/tendering/specs", "code": "TND" }
 *     },
 *     "defaultProduct": "ereqs"
 *   }
 *
 * `.core/` stays at `specs/.core` whatever the products say: one tracker
 * connection, one env, one snapshot store. Only the buckets (and `ideas.md`)
 * are per product.
 *
 * WITHOUT THE FILE this module returns exactly one root, `specs`, with no
 * product key — which is every path the engine built before products existed.
 * That is the byte-for-byte guarantee, and the tests pin it.
 *
 * Paths here come in two kinds, as in `env/project.js`: a `dir` on a root is a
 * PROJECT-RELATIVE, `/`-separated path (what config and git speak); `specDir`
 * returns an OS path for `fs`.
 */

const fs = require('node:fs')
const path = require('node:path')

const BUCKETS = Object.freeze(['backlog', 'in-progress', 'complete', 'cancelled'])
const CONFIG_REL = 'specs/.core/products.json'
const DEFAULT_SPECS_DIR = 'specs'
const IMPLICIT_ROOT = Object.freeze({ key: null, code: null, dir: DEFAULT_SPECS_DIR })

const KEY_RE = /^[a-z0-9][a-z0-9_-]*$/i
const CODE_RE = /^[a-z]{3}$/i

class ProductsConfigError extends Error {
  constructor(message) {
    super(`${CONFIG_REL}: ${message}`)
    this.code = 'PRODUCTS_CONFIG_INVALID'
  }
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

// Normalise a configured specsDir to a project-relative posix path, or say why
// it cannot be one. A dir that escapes the project, or reaches into `.core`,
// would put specs somewhere every other reader cannot see.
function normaliseDir(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { error: 'must be a non-empty string' }
  const s = raw.trim().replace(/\\/g, '/')
  if (path.posix.isAbsolute(s) || /^[a-z]:\//i.test(s)) return { error: `must be relative to the project ("${raw}")` }
  const norm = path.posix.normalize(s).replace(/\/+$/, '')
  if (norm === '.' || norm === '') return { error: `cannot be the project root itself ("${raw}")` }
  if (norm === '..' || norm.startsWith('../')) return { error: `must stay inside the project ("${raw}")` }
  if (norm === 'specs/.core' || norm.startsWith('specs/.core/')) return { error: `cannot sit inside specs/.core ("${raw}")` }
  return { dir: norm }
}

/**
 * Validate a parsed products config. Returns `{ products, defaultProduct }`,
 * or throws a `ProductsConfigError` naming the first problem. A malformed
 * file is refused WHOLE — half-applying it would file some specs under a root
 * the rest of the engine does not know about.
 */
function validate(parsed) {
  if (!isObject(parsed)) throw new ProductsConfigError('must be a JSON object')
  if (!isObject(parsed.products)) throw new ProductsConfigError('"products" must be an object of { "<key>": { "specsDir", "code" } }')
  const entries = Object.entries(parsed.products)
  if (!entries.length) throw new ProductsConfigError('"products" is empty — delete the file to go back to one specs folder')

  const products = []
  const codes = new Map()
  for (const [key, value] of entries) {
    if (!KEY_RE.test(key)) throw new ProductsConfigError(`product key "${key}" must be letters, digits, "-" or "_"`)
    if (!isObject(value)) throw new ProductsConfigError(`products.${key} must be an object`)
    const d = normaliseDir(value.specsDir)
    if (d.error) throw new ProductsConfigError(`products.${key}.specsDir ${d.error}`)
    if (typeof value.code !== 'string' || !CODE_RE.test(value.code)) {
      throw new ProductsConfigError(`products.${key}.code must be three letters (got ${JSON.stringify(value.code)})`)
    }
    const code = value.code.toUpperCase()
    if (codes.has(code)) throw new ProductsConfigError(`products.${key}.code "${code}" is already used by ${codes.get(code)}`)
    codes.set(code, key)
    products.push({ key, code, dir: d.dir })
  }

  // Two products on one folder would merge their buckets; a folder inside
  // another's bucket or .core would be read as specs of the outer product.
  for (const a of products) {
    for (const b of products) {
      if (a === b) continue
      if (a.dir === b.dir) throw new ProductsConfigError(`products.${a.key} and products.${b.key} share specsDir "${a.dir}"`)
      if (a.dir.startsWith(`${b.dir}/`)) {
        const next = a.dir.slice(b.dir.length + 1).split('/')[0]
        if (BUCKETS.includes(next) || next === '.core') {
          throw new ProductsConfigError(`products.${a.key}.specsDir "${a.dir}" sits inside products.${b.key}'s ${next}/`)
        }
      }
    }
  }

  let defaultProduct = parsed.defaultProduct
  if (defaultProduct === undefined || defaultProduct === null || defaultProduct === '') {
    if (products.length > 1) throw new ProductsConfigError('"defaultProduct" is required when there are two or more products')
    defaultProduct = products[0].key
  }
  if (typeof defaultProduct !== 'string' || !products.some((p) => p.key === defaultProduct)) {
    throw new ProductsConfigError(`"defaultProduct" ${JSON.stringify(defaultProduct)} is not one of: ${products.map((p) => p.key).join(', ')}`)
  }
  // Longest dir first, so a nested root wins the match over its parent.
  products.sort((x, y) => y.dir.length - x.dir.length || x.key.localeCompare(y.key))
  return { products, defaultProduct }
}

/**
 * Read a project's products. Never throws for an ABSENT file — that is the
 * ordinary single-root project. Throws `ProductsConfigError` for a file that
 * exists and is malformed.
 *
 * Returns `{ configured, products, defaultProduct }`, where `products` is the
 * list of roots: `[IMPLICIT_ROOT]` when unconfigured.
 */
function loadProducts(projectDir) {
  const file = path.join(projectDir, ...CONFIG_REL.split('/'))
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    // ENOENT (and ENOTDIR — no specs/.core at all) is the unconfigured project.
    // Anything else (a permissions error) is also read as unconfigured rather
    // than refused: the single root is what the project had before this file.
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return { configured: false, products: [IMPLICIT_ROOT], defaultProduct: null }
    }
    return { configured: false, products: [IMPLICIT_ROOT], defaultProduct: null, unreadable: error.message }
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new ProductsConfigError(`not valid JSON — ${error.message}`)
  }
  const { products, defaultProduct } = validate(parsed)
  return { configured: true, products, defaultProduct }
}

/** The specs roots of a project, longest dir first. */
function specRoots(projectDir) {
  return loadProducts(projectDir).products
}

/** The root a product key names (null → the default, or the implicit root). */
function rootFor(projectDir, product) {
  const cfg = loadProducts(projectDir)
  if (!cfg.configured) {
    if (product) throw new ProductsConfigError(`no products are configured, so there is no product "${product}"`)
    return IMPLICIT_ROOT
  }
  const key = product || cfg.defaultProduct
  const root = cfg.products.find((p) => p.key === key || p.code === String(key).toUpperCase())
  if (!root) throw new ProductsConfigError(`unknown product "${product}" — products are: ${cfg.products.map((p) => p.key).join(', ')}`)
  return root
}

/**
 * The OS path of a spec folder (or a bucket, with no name) under a product's
 * root. `product` null means the default product. Does not create anything.
 */
function specDir(projectDir, product, bucket, name) {
  const root = rootFor(projectDir, product)
  const parts = [projectDir, ...root.dir.split('/'), bucket]
  if (name) parts.push(name)
  return path.join(...parts)
}

/**
 * Match a project-relative path against a set of roots. Returns
 * `{ product, code, specsDir, bucket, name, rest }` when it sits inside a
 * spec folder of a lifecycle bucket, else null. `rest` is the path inside the
 * spec folder ('' for the folder itself).
 *
 * Takes the roots rather than reading them so it stays pure; pass
 * `specRoots(projectDir)`, or nothing for the implicit single root.
 */
function matchSpecPath(rel, roots = [IMPLICIT_ROOT]) {
  if (typeof rel !== 'string') return null
  const p = rel.replace(/\\/g, '/').replace(/^\.\//, '')
  for (const root of roots) {
    const prefix = `${root.dir}/`
    if (!p.startsWith(prefix)) continue
    const parts = p.slice(prefix.length).split('/')
    if (parts.length < 2 || !BUCKETS.includes(parts[0]) || !parts[1]) continue
    return {
      product: root.key,
      code: root.code,
      specsDir: root.dir,
      bucket: parts[0],
      name: parts[1],
      rest: parts.slice(2).join('/'),
    }
  }
  return null
}

/**
 * Every spec folder named `name` under any root of one checkout. Returns
 * `[{ folder, bucket, path, product, code, specsDir }]`.
 *
 * A root whose specsDir is not on disk yet is EMPTY, not an error: a product
 * declared before its first spec is written has no folder, and git does not
 * track empty directories, so its absence says nothing
 * (`.claude/rules/negative-checks.md` rule 4).
 */
function findInRoots(projectDir, name) {
  const found = []
  for (const root of specRoots(projectDir)) {
    for (const bucket of BUCKETS) {
      const abs = path.join(projectDir, ...root.dir.split('/'), bucket, name)
      let st
      try {
        st = fs.statSync(abs)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        found.push({ folder: name, bucket, path: abs, product: root.key, code: root.code, specsDir: root.dir })
      }
    }
  }
  return found
}

/**
 * Every spec folder in every root of one checkout:
 * `[{ folder, bucket, path, product, code, specsDir }]`. Missing roots and
 * buckets are skipped silently, for the reason `findInRoots` gives.
 */
function listSpecFolders(projectDir) {
  const out = []
  for (const root of specRoots(projectDir)) {
    for (const bucket of BUCKETS) {
      const dir = path.join(projectDir, ...root.dir.split('/'), bucket)
      let entries
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDirectory()) continue
        out.push({ folder: e.name, bucket, path: path.join(dir, e.name), product: root.key, code: root.code, specsDir: root.dir })
      }
    }
  }
  return out
}

/**
 * Roots from the TEXT of a products.json — what a reader of a git ref (no
 * working tree) has. `null` (the file is not in that tree) is the implicit
 * single root; malformed text throws, as `loadProducts` does.
 */
function rootsFromText(text) {
  if (text === null || text === undefined || text === '') return [IMPLICIT_ROOT]
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new ProductsConfigError(`not valid JSON — ${error.message}`)
  }
  return validate(parsed).products
}

/**
 * The roots a git REF declares, read through `git` (argv → stdout, or null
 * when the command failed — a ref with no products.json among them). Returns
 * null when the ref's products.json is malformed: cannot tell, so a caller
 * answers as it does for an unreadable tree rather than guessing one root.
 * `prefix` is the project's folder within the repo ('' at the root).
 */
function rootsAtRef(git, ref, prefix = '') {
  const rel = prefix ? `${prefix}/${CONFIG_REL}` : CONFIG_REL
  const text = git(['show', `${ref}:${rel}`])
  try {
    return rootsFromText(text)
  } catch {
    return null
  }
}

/**
 * The roots a loaded env config was anchored to (`env/project.js`
 * `attachProject` hangs them on it, read lazily), else the implicit root — so
 * a caller holding only a config, as the pure modules do, needs no directory.
 */
function rootsOf(config) {
  const roots = config && config.specRoots
  return Array.isArray(roots) && roots.length ? roots : [IMPLICIT_ROOT]
}

/** Each root's dir — the git pathspecs that cover every spec. */
function rootDirs(roots = [IMPLICIT_ROOT]) {
  return roots.map((r) => r.dir)
}

/** `<dir>/<bucket>/<name>` for one root (project-relative, posix). */
function specRel(root, bucket, name) {
  return name ? `${root.dir}/${bucket}/${name}` : `${root.dir}/${bucket}`
}

/** Every place a spec of this name could sit: each root × each bucket. */
function folderRels(roots, name) {
  const out = []
  for (const root of roots || [IMPLICIT_ROOT]) for (const bucket of BUCKETS) out.push(specRel(root, bucket, name))
  return out
}

/** The root a resolved spec sits in (its `specsDir`), else the implicit one. */
function rootOfSpec(spec, roots) {
  const dir = spec && spec.specsDir
  if (!dir) return IMPLICIT_ROOT
  return (roots || []).find((r) => r.dir === dir) || { key: spec.product || null, code: null, dir }
}

/**
 * Expand the `{product}` token of a `branch.pattern`. With a code it is the
 * lower-cased code; with none (a project without products) the token goes,
 * and one separator (`/` or `-`) beside it with it, so `{type}/{product}/{slug}`
 * stays `{type}/{slug}` for a spec in no product. A pattern without the token
 * is returned unchanged.
 */
function expandProductToken(pattern, code) {
  const p = String(pattern)
  if (!p.includes('{product}')) return p
  if (code) return p.split('{product}').join(String(code).toLowerCase())
  return p
    .replace(/\{product\}[/-]/g, '')
    .replace(/[/-]\{product\}/g, '')
    .split('{product}')
    .join('')
}

/**
 * The project folder a spec folder belongs to: the nearest ancestor (above
 * its bucket) holding `specs/.core`. Null when none does — cannot tell.
 */
function projectDirOfSpec(specFolder) {
  let dir = path.resolve(specFolder, '..', '..')
  for (;;) {
    if (fs.existsSync(path.join(dir, 'specs', '.core'))) return dir
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/**
 * The product root a spec FOLDER (absolute) sits in — `{ key, code, dir }` —
 * or null when its project declares no products, or it is under none of them.
 * Throws for a malformed products.json, as `loadProducts` does.
 */
function folderProduct(specFolder) {
  const project = projectDirOfSpec(specFolder)
  if (!project) return null
  const cfg = loadProducts(project)
  if (!cfg.configured) return null
  const rel = path.relative(project, path.resolve(specFolder)).split(path.sep).join('/')
  const m = matchSpecPath(`${rel}/`, cfg.products)
  if (!m) return null
  return cfg.products.find((p) => p.key === m.product) || null
}

/**
 * Does a spec's `Product:` header disagree with its folder? Returns the
 * header's value when it names a different product than the folder, else
 * null — no header, no products, a match (by key or code), or cannot tell.
 * The folder decides; this is only ever reported.
 */
function productMismatch(specFolder, headerValue) {
  const named = headerValue ? String(headerValue).replace(/^`(.*)`$/, '$1').trim() : ''
  if (!named) return null
  let root
  try {
    root = folderProduct(specFolder)
  } catch {
    return null
  }
  if (!root) return null
  return named === root.key || named.toUpperCase() === root.code ? null : named
}

/** The product a spec path (OS or project-relative) belongs to, or null. */
function productOf(projectDir, specPath) {
  const rel = path.isAbsolute(specPath) ? path.relative(projectDir, specPath) : specPath
  const m = matchSpecPath(rel.split(path.sep).join('/'), specRoots(projectDir))
  return m ? m.product : null
}

module.exports = {
  BUCKETS,
  CONFIG_REL,
  DEFAULT_SPECS_DIR,
  IMPLICIT_ROOT,
  ProductsConfigError,
  validate,
  loadProducts,
  specRoots,
  rootFor,
  specDir,
  matchSpecPath,
  findInRoots,
  listSpecFolders,
  productOf,
  projectDirOfSpec,
  folderProduct,
  productMismatch,
  rootsFromText,
  rootsAtRef,
  expandProductToken,
  rootsOf,
  rootDirs,
  specRel,
  folderRels,
  rootOfSpec,
}

/**
 * `skitterspec products [--json]` — the roots this project's specs live in.
 * Exit 0 for an answer (configured or not), 1 for a malformed file, whose
 * reason is printed: a refusal, never a silent fallback to one root.
 */
function productsCommand(projectDir, { json = false, out = process.stdout } = {}) {
  let cfg
  try {
    cfg = loadProducts(projectDir)
  } catch (error) {
    if (json) out.write(JSON.stringify({ ok: false, reason: error.message }, null, 2) + '\n')
    else out.write(`products: refused — ${error.message}\n`)
    return 1
  }
  const ordered = [...cfg.products].sort((a, b) => String(a.key).localeCompare(String(b.key)))
  if (json) {
    out.write(
      JSON.stringify(
        {
          ok: true,
          configured: cfg.configured,
          products: cfg.configured ? ordered.map((p) => ({ key: p.key, code: p.code, specsDir: p.dir })) : [],
          default: cfg.defaultProduct,
          specsDir: cfg.configured ? null : DEFAULT_SPECS_DIR,
        },
        null,
        2,
      ) + '\n',
    )
    return 0
  }
  if (!cfg.configured) {
    out.write(`products: none — ${CONFIG_REL} is not set, so every spec lives under ${DEFAULT_SPECS_DIR}/\n`)
    return 0
  }
  const lines = ['products:']
  for (const p of ordered) {
    lines.push(`  ${p.key.padEnd(16)} ${p.code}  ${p.dir}/${p.key === cfg.defaultProduct ? '  (default)' : ''}`)
  }
  out.write(lines.join('\n') + '\n')
  return 0
}

module.exports.productsCommand = productsCommand
