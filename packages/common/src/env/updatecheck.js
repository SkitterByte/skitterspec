'use strict'

/**
 * Is the skitterspec this project's commands would run newer than the one
 * that last set the project up? (feat-update-detect)
 *
 * The manifest records the version that wrote it (`installedVersion`). This
 * module finds the version that is installed NOW and compares the two. It reads
 * files only — no subprocess, no network — because the hook that asks runs on
 * every prompt.
 *
 * Every machine-touching lookup is injected (`fs`, `env`, `platform`), so the
 * resolution is tested against fake trees.
 */

const nodeFs = require('node:fs')
const path = require('node:path')

function readJson(fs, file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// A package.json that IS this distribution — the name check is what stops a
// walk up from a bin landing on some unrelated package.json above it.
function versionAt(fs, file, distribution) {
  const pkg = readJson(fs, file)
  return pkg && pkg.name === distribution && typeof pkg.version === 'string' ? pkg.version : null
}

// `@skitterbyte/skitterspec-github` → `skitterspec-github`: each distribution's
// bin carries its package's bare name (feat-global-install).
function binFor(distribution) {
  return distribution.split('/').pop()
}

/**
 * The installed version of `distribution`, as the project's commands would
 * reach it: a `node_modules` copy at or above `projectDir` first (a team's
 * committed dependency), else the bin on PATH. Null when neither is found.
 *
 * WHAT WOULD FOOL THIS: a package manager that installs its global bins as
 * shell shims rather than symlinks (pnpm, Volta) leaves no path from the bin
 * to its package unless the package sits beside the shim. Those read as null —
 * cannot tell — and the hook says nothing, which costs a missed notice, never
 * a wrong one.
 */
function installedVersion({ projectDir, distribution, env = process.env, platform = process.platform, fs = nodeFs }) {
  if (!distribution) return null

  for (let dir = path.resolve(projectDir); ; dir = path.dirname(dir)) {
    const v = versionAt(fs, path.join(dir, 'node_modules', distribution, 'package.json'), distribution)
    if (v) return v
    if (path.dirname(dir) === dir) break
  }

  const bin = binFor(distribution)
  const exts = platform === 'win32' ? String(env.PATHEXT || '.CMD;.EXE').split(';').concat(['']) : ['']
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
  for (const binDir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(binDir, bin + ext)
      let real
      try {
        if (!fs.statSync(candidate).isFile()) continue
        real = fs.realpathSync(candidate)
      } catch {
        continue
      }
      // A symlinked bin (npm on macOS/Linux): walk up from its target.
      for (let dir = path.dirname(real); ; dir = path.dirname(dir)) {
        const v = versionAt(fs, path.join(dir, 'package.json'), distribution)
        if (v) return v
        if (path.dirname(dir) === dir) break
      }
      // A shim (npm on Windows writes `<prefix>/x.cmd` beside
      // `<prefix>/node_modules`; on Unix the prefix's `lib/node_modules`).
      for (const root of [path.join(binDir, 'node_modules'), path.join(binDir, '..', 'lib', 'node_modules')]) {
        const v = versionAt(fs, path.join(root, distribution, 'package.json'), distribution)
        if (v) return v
      }
      return null // found the bin, could not reach its package: cannot tell
    }
  }
  return null
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

function parse(v) {
  const m = SEMVER.exec(String(v || '').trim())
  return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null
}

// Semver precedence: a release outranks its prereleases; prerelease
// identifiers compare numerically when both are numbers, else as strings.
function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i]
    const y = b.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny && +x !== +y) return +x < +y ? -1 : 1
    if (nx !== ny) return nx ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

/**
 * `newer` · `older` · `same` · `unknown`. `unknown` is every cannot-tell —
 * nothing recorded, nothing installed, a version that does not parse — and
 * the hook says nothing on it (.claude/rules/negative-checks.md rule 4).
 */
function compareInstall({ recorded, installed }) {
  const a = parse(recorded)
  const b = parse(installed)
  if (!a || !b) return 'unknown'
  const c = cmp(b, a)
  return c > 0 ? 'newer' : c < 0 ? 'older' : 'same'
}

module.exports = { installedVersion, compareInstall, binFor }
