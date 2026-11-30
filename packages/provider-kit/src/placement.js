'use strict'

/**
 * Per-product placement on a tracker (feat-product-specs-dirs phase 4) — the
 * provider-neutral half of sync-core's `config.remote.placement` hook, which
 * Azure answers with an area path. GitHub answers with a label, Linear with a
 * project id, Jira with a component: one string per product, read from the
 * provider's own `<provider>.products.<key>.<field>`.
 *
 * WHICH PRODUCT: the folder the spec sits in (`products.js`), when the project
 * declares products; otherwise its `> **Product:**` header, exactly as Azure
 * read it before folders existed. A header that disagrees with its folder is a
 * plan warning elsewhere, never acted on here.
 *
 * NOTHING CONFIGURED, NOTHING PLACED: with no `<provider>.products` the hook
 * returns `undefined`, so every push is byte-identical to before. A product
 * the provider does not list is REFUSED — filing it nowhere in particular
 * would mix one product's tickets into another's, the thing this exists to stop.
 */

const { folderProduct } = require('@skitterbyte/skitterspec-common/src/products.js')
const { specHeaders } = require('@skitterbyte/skitterspec-sync-core')

/**
 * Validate a `<provider>.products` object from parsed JSON: keep each key
 * whose `fields` are non-empty strings (`required` must be present), trimmed.
 * Anything else is dropped, so naming that product then refuses rather than
 * placing it half-way.
 */
function parseProducts(raw, { required, optional = [] }) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw)) {
    if (!String(key).trim() || !value || typeof value !== 'object') continue
    const req = typeof value[required] === 'string' ? value[required].trim() : ''
    if (!req) continue
    const entry = { [required]: req }
    for (const f of optional) {
      if (typeof value[f] === 'string' && value[f].trim()) entry[f] = value[f].trim()
    }
    out[String(key).trim()] = entry
  }
  return out
}

/** The product key a spec belongs to: its folder's, else its header's, else null. */
function specProduct(snapshotDir, config) {
  let folder = null
  try {
    folder = folderProduct(snapshotDir)
  } catch {
    folder = null
  }
  if (folder) return folder.key
  return specHeaders(snapshotDir, config).product || null
}

/**
 * The placement string for a spec, or `undefined` when nothing is placed.
 * `products` is the provider's parsed `<provider>.products`; `field` the key
 * whose value is the placement; `where` names the config for a refusal.
 */
function productPlacement({ products, field, snapshotDir, config, where }) {
  const keys = Object.keys(products || {})
  if (!keys.length) return undefined
  const product = specProduct(snapshotDir, config)
  if (!product) return undefined
  const key = keys.find((k) => k.toLowerCase() === String(product).toLowerCase())
  if (!key) throw new Error(`unknown product "${product}" — ${where} has: ${keys.join(', ')}`)
  return products[key][field]
}

/** The product entry whose `field` is this placement, or null. */
function entryFor(products, field, placement) {
  for (const [key, entry] of Object.entries(products || {})) {
    if (entry[field] === placement) return { key, ...entry }
  }
  return null
}

/**
 * Swap a product marker in a list the team also writes to (labels,
 * components): drop every OTHER product's value, add this one, and keep
 * everything else exactly as it was — case-insensitively, as both trackers
 * compare. `current` null (unknown) yields null: the caller then leaves the
 * list alone rather than overwrite what it could not read.
 */
function swapProductValue(current, productValues, placement) {
  if (!Array.isArray(current)) return null
  const lower = (v) => String(v).toLowerCase()
  const others = new Set(productValues.filter((v) => lower(v) !== lower(placement)).map(lower))
  const kept = current.filter((v) => !others.has(lower(v)))
  if (!kept.some((v) => lower(v) === lower(placement))) kept.push(placement)
  const changed = kept.length !== current.length || kept.some((v, i) => v !== current[i])
  return changed ? kept : null
}

module.exports = { parseProducts, specProduct, productPlacement, entryFor, swapProductValue }

/**
 * `spec-sync products [--json]` for a provider that places by product — each
 * product the provider lists, its placement value, and the base product's code
 * and specs folder beside it. A key one side declares and the other does not
 * is a warning: a spec in that product's folder would be refused at push.
 * Offline; always exit 0.
 */
function specSyncProductsFor({ dir, products, field, label, program, flags = {}, out }) {
  const { loadProducts } = require('@skitterbyte/skitterspec-common/src/products.js')
  const rows = Object.entries(products || {}).map(([key, entry]) => ({ key, [field]: entry[field] }))
  const warnings = []
  let base = null
  try {
    const cfg = loadProducts(dir)
    if (cfg.configured) base = cfg
  } catch (error) {
    warnings.push(error.message)
  }
  if (base && rows.length) {
    const lower = (k) => String(k).toLowerCase()
    for (const row of rows) {
      const b = base.products.find((x) => lower(x.key) === lower(row.key))
      if (b) Object.assign(row, { code: b.code, specsDir: b.dir })
      else warnings.push(`${label}.${row.key} is not a product in specs/.core/products.json`)
    }
    const listed = new Set(rows.map((r) => lower(r.key)))
    for (const b of base.products) {
      if (!listed.has(lower(b.key))) warnings.push(`product ${b.key} (${b.dir}/) has no ${label} entry — its specs would be refused at push`)
    }
  }
  if (flags.json) {
    out.write(JSON.stringify({ products: rows, ...(warnings.length ? { warnings } : {}) }, null, 2) + '\n')
    return 0
  }
  const lines = rows.length
    ? [`${program} products:`, ...rows.map((r) => `  ${r.key.padEnd(16)} ${r[field]}${r.code ? `  ${r.code}  ${r.specsDir}/` : ''}`)]
    : [`${program} products: none — ${label} is not set, so nothing is placed by product`]
  for (const w of warnings) lines.push(`  warning: ${w}`)
  out.write(lines.join('\n') + '\n')
  return 0
}

module.exports.specSyncProductsFor = specSyncProductsFor
