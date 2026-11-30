'use strict'

/**
 * Where a spec folder sits, for the few sync-core readers that look beside it
 * (a linked incident or epic) or name it (the summary's `Spec` line).
 *
 * `common/src/products.js` is the authority on specs roots, and sync-core
 * carries no dependency on `common`. So this is a READ-ONLY mirror of the one
 * thing those readers need, with no validation of its own: it never decides
 * where a spec is written, so a products.json it cannot read simply leaves the
 * spec's own root — the answer every reader gave before products existed.
 */

const fs = require('node:fs')
const path = require('node:path')

const CONFIG = path.join('specs', '.core', 'products.json')

// The project folder a spec folder belongs to: the nearest ancestor holding
// `specs/.core`. Null when none does — cannot tell.
function projectDirOf(specFolder) {
  let dir = path.resolve(specFolder, '..', '..')
  for (;;) {
    if (fs.existsSync(path.join(dir, 'specs', '.core'))) return dir
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/**
 * The specs roots (absolute) to look in for a sibling of `specFolder`: its own
 * root first, then every other root products.json declares. Never throws.
 */
function siblingRoots(specFolder) {
  const own = path.resolve(specFolder, '..', '..')
  const roots = [own]
  const project = projectDirOf(specFolder)
  if (!project) return roots
  let parsed = null
  try {
    parsed = JSON.parse(fs.readFileSync(path.join(project, CONFIG), 'utf-8'))
  } catch {
    parsed = null
  }
  const declared = parsed && parsed.products && typeof parsed.products === 'object' ? Object.values(parsed.products) : []
  for (const p of declared) {
    if (!p || typeof p.specsDir !== 'string' || !p.specsDir.trim()) continue
    const abs = path.resolve(project, p.specsDir.trim())
    if (!roots.includes(abs)) roots.push(abs)
  }
  const implicit = path.join(project, 'specs')
  if (!declared.length && !roots.includes(implicit)) roots.push(implicit)
  return roots
}

/**
 * Every specs root (absolute) of a project folder: each product's, or the one
 * `specs/`. Never throws; an unreadable products.json is the one `specs/`.
 */
function projectRoots(projectDir) {
  let parsed = null
  try {
    parsed = JSON.parse(fs.readFileSync(path.join(projectDir, CONFIG), 'utf-8'))
  } catch {
    parsed = null
  }
  const declared = parsed && parsed.products && typeof parsed.products === 'object' ? Object.values(parsed.products) : []
  const roots = []
  for (const p of declared) {
    if (!p || typeof p.specsDir !== 'string' || !p.specsDir.trim()) continue
    const abs = path.resolve(projectDir, p.specsDir.trim())
    if (!roots.includes(abs)) roots.push(abs)
  }
  return roots.length ? roots : [path.join(projectDir, 'specs')]
}

/**
 * `<specsDir>/<bucket>/<name>`, project-relative and `/`-separated, for a
 * reader who wants to find the spec. Without a project to measure from, the
 * old `specs/<bucket>/<name>` shape.
 */
function specRelPath(specFolder) {
  const dir = path.resolve(String(specFolder || ''))
  const project = projectDirOf(dir)
  if (project) {
    const rel = path.relative(project, dir)
    if (rel && !rel.startsWith('..')) return rel.split(path.sep).join('/')
  }
  return ['specs', path.basename(path.dirname(dir)), path.basename(dir)].join('/')
}

module.exports = { projectDirOf, siblingRoots, projectRoots, specRelPath }
