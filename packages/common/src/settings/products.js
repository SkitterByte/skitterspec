'use strict'

/**
 * Changing `specs/.core/products.json` from `/spec-settings product …`
 * (feat-spec-settings phase 4). PURE at its core — `editProducts(text, op,
 * args)` is text in, text out — so the same validation `loadProducts` uses
 * decides every change, and a change that would make the file invalid is
 * refused before anything is written.
 *
 *   adopt <key> <CODE>             create the file: specs/ becomes the first,
 *                                  default product. Moves nothing.
 *   add <key> <CODE> --specs-dir <path>  another product, with its own specs folder
 *   code <key> <CODE>              change a product's three-letter code
 *   default <key>                  where a spec goes when none is named
 *
 * REMOVE AND RENAME ARE REFUSED, deliberately: a product's specs live in its
 * folder and its key is written into their headers and the tracker's settings,
 * so either would orphan them. That is a move to plan, not a setting.
 */

const fs = require('node:fs')
const path = require('node:path')
const { setJsonPath } = require('../env/projectedit.js')
const { validate, loadProducts, CONFIG_REL, DEFAULT_SPECS_DIR } = require('../products.js')
const { looksLikeSecret } = require('./secrets.js')

const OPS = ['adopt', 'add', 'code', 'default']
const REFUSED = { remove: 'would orphan its specs', delete: 'would orphan its specs', rename: "would orphan its specs and every header naming its key" }

function fail(error) {
  return { ok: false, error }
}

/** `{ ok, text }` or `{ ok: false, error }`. Never throws. */
function editProducts(text, op, args = {}) {
  if (REFUSED[op]) return fail(`product ${op} is not a setting — it ${REFUSED[op]}. Move the specs with \`skitterspec spec move\`, then edit ${CONFIG_REL} by hand`)
  if (!OPS.includes(op)) return fail(`product ${op || ''} is not one of ${OPS.join(', ')}`.replace('  ', ' '))
  for (const v of Object.values(args)) if (looksLikeSecret(v)) return fail('that value looks like a credential, so it was not written and is not shown')

  const code = args.code ? String(args.code).trim().toUpperCase() : null
  let out
  try {
    if (op === 'adopt') {
      if (text != null) return fail(`${CONFIG_REL} already exists — use product add to add another`)
      if (!args.key || !code) return fail('product adopt needs <key> <CODE>')
      out = JSON.stringify({ products: { [args.key]: { specsDir: DEFAULT_SPECS_DIR, code } }, defaultProduct: args.key }, null, 2) + '\n'
    } else {
      if (text == null) return fail(`no ${CONFIG_REL} yet — product adopt <key> <CODE> names the specs/ folder first`)
      const parsed = JSON.parse(text)
      const has = parsed.products && Object.prototype.hasOwnProperty.call(parsed.products, args.key)
      if (!args.key) return fail(`product ${op} needs a product key`)
      if (op === 'add') {
        if (has) return fail(`product ${args.key} already exists`)
        if (!code || !args.dir) return fail('product add needs <key> <CODE> --specs-dir <path>')
        out = setJsonPath(text, ['products', args.key], { specsDir: String(args.dir).trim(), code })
        // Two products need a default; the first one keeps being it.
        if (JSON.parse(out).defaultProduct == null) out = setJsonPath(out, ['defaultProduct'], Object.keys(parsed.products)[0])
      } else if (!has) {
        return fail(`no product ${args.key} — ${Object.keys(parsed.products || {}).join(', ') || 'none'} exist`)
      } else if (op === 'code') {
        if (!code) return fail('product code needs <key> <CODE>')
        out = setJsonPath(text, ['products', args.key, 'code'], code)
      } else {
        out = setJsonPath(text, ['defaultProduct'], args.key)
      }
    }
    validate(JSON.parse(out))
  } catch (e) {
    return fail(e.message)
  }
  return { ok: true, text: out }
}

/** Apply one op to the file in `treeDir`. */
function writeProducts(treeDir, op, args) {
  const file = path.join(treeDir, ...CONFIG_REL.split('/'))
  let text = null
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (e.code !== 'ENOENT') return fail(`${CONFIG_REL}: ${e.message}`)
  }
  const r = editProducts(text, op, args)
  if (!r.ok) return r
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, r.text)
  return { ok: true, file, op, args }
}

/** The rows the listing shows for products. Never throws. */
function productRows(treeDir) {
  let cfg
  try {
    cfg = loadProducts(treeDir)
  } catch (e) {
    return [{ name: 'products', value: null, source: 'cannot tell', why: e.message }]
  }
  if (!cfg.configured) return [{ name: 'products', value: `none (${DEFAULT_SPECS_DIR}/ only)`, source: 'default' }]
  return [...cfg.products]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((p) => ({ name: `product.${p.key}`, value: `${p.code} · ${p.dir}/${p.key === cfg.defaultProduct ? ' (default)' : ''}`, source: 'products.json' }))
}

module.exports = { editProducts, writeProducts, productRows, OPS }
