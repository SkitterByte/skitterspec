'use strict'

/**
 * Specs that live only on their own branch (feat-tracker-spec-branches).
 *
 * Under `land.specDocs: "branch"` — the default once a ticketing provider is
 * configured — a spec document never lands on the base branch until its work
 * does, so `ls specs/backlog/` on base cannot see it. The checks that read the
 * backlog (`gating check`, `epic status`, `docs-freshness check`) ask this
 * instead, so the specs that mode produces are not invisible to them.
 *
 * What a branch is FOR is read off what it changed: the spec folders its range
 * (`<base>...<ref>`) touches. Every spec branch forks from base and so carries
 * every base spec too; only the ones it changed are its own.
 *
 * Read with git and never fetched. An advisory check that can hang on the
 * network is worse than one that is a fetch behind, so remote-tracking refs are
 * read as they stand and a caller labels them "as of last fetch".
 *
 * WHAT WOULD FOOL THIS: a remote that was never fetched (its specs are simply
 * absent — an extra miss, never an accusation), and a spec branch whose name
 * does not match `branch.pattern` (renamed by hand; it is not found). Every
 * unreadable git call reads as nothing found.
 */

const { IMPLICIT_ROOT, rootsAtRef, rootDirs, matchSpecPath, specRel, expandProductToken } = require('../products.js')

// A spec's overview under any specs root of `roots`: the match, or null.
function overviewMatch(p, roots) {
  const m = matchSpecPath(p, roots)
  return m && m.rest === '00-overview.md' ? m : null
}

// `branch.pattern` as a for-each-ref glob: every `{token}` becomes `*`.
function refGlob(config) {
  return refGlobs(config)[0]
}

// Every glob a spec branch can match. `{product}` is dropped with a separator
// for a spec in no product, so a pattern carrying it has a second shape.
function refGlobs(config) {
  const pattern = (config && config.branch && config.branch.pattern) || '{type}/{slug}'
  const star = (p) => p.replace(/\{[^}]+\}/g, '*')
  const shapes = [star(pattern)]
  if (pattern.includes('{product}')) shapes.push(star(expandProductToken(pattern, null)))
  return [...new Set(shapes)]
}

function lines(out) {
  return String(out || '').split('\n').map((l) => l.trim()).filter(Boolean)
}

/**
 * The spec branches this clone can see: local first, then remote-tracking, as
 * `{ ref, name, local }`. The base branch itself is never a spec branch.
 */
function specRefs(git, config, base) {
  const globs = refGlobs(config)
  const remote = (config && config.land && config.land.remote) || 'origin'
  const local = lines(git(['for-each-ref', '--format=%(refname)', ...globs.map((g) => `refs/heads/${g}`)]))
    .map((ref) => ({ ref, name: ref.slice('refs/heads/'.length), local: true }))
  const prefix = `refs/remotes/${remote}/`
  const tracking = lines(git(['for-each-ref', '--format=%(refname)', ...globs.map((g) => `${prefix}${g}`)]))
    .map((ref) => ({ ref, name: ref.slice(prefix.length), local: false }))
  const seen = new Set()
  return [...local, ...tracking].filter((r) => r.name !== base && r.name !== 'HEAD' && !seen.has(r.ref) && seen.add(r.ref))
}

/**
 * Every spec folder a spec branch changed, read off that branch:
 * `[{ folder, bucket, ref, local, overview, phases: [{ n, text }] }]`.
 *
 * Precedence (Decision 7): a folder the base branch has FINISHED — in
 * `complete/` or `cancelled/` — is dropped, since the work is done and a
 * lingering branch is history; otherwise a local branch beats a
 * remote-tracking one. Base's own `backlog/` copy losing to a branch copy is
 * the caller's merge, via `preferBranches`.
 */
function specBranchDocs(git, config, base) {
  if (!base) return []
  // Every product's specs folder (`products.js`). Base's roots read base; each
  // branch is read with its own products.json, falling back to base's. A
  // malformed file on either side reads as the one `specs/` root, which is a
  // missed spec at worst, never an accusation.
  const baseRoots = rootsAtRef(git, base) || [IMPLICIT_ROOT]
  const finished = new Set()
  const finishedPaths = baseRoots.flatMap((r) => [specRel(r, 'complete'), specRel(r, 'cancelled')])
  for (const p of lines(git(['ls-tree', '-r', '--name-only', base, '--', ...finishedPaths]))) {
    const m = overviewMatch(p, baseRoots)
    if (m) finished.add(m.name)
  }
  const found = new Map()
  for (const { ref, local } of specRefs(git, config, base)) {
    const roots = rootsAtRef(git, ref) || baseRoots
    const dirs = [...new Set([...rootDirs(roots), ...rootDirs(baseRoots)])]
    const changed = new Set()
    for (const p of lines(git(['diff', '--name-only', `${base}...${ref}`, '--', ...dirs]))) {
      const m = matchSpecPath(p, roots) || matchSpecPath(p, baseRoots)
      if (m && m.rest) changed.add(m.name)
    }
    if (!changed.size) continue
    const tree = lines(git(['ls-tree', '-r', '--name-only', ref, '--', ...rootDirs(roots)]))
    for (const folder of changed) {
      if (finished.has(folder)) continue
      if (found.has(folder) && (found.get(folder).local || !local)) continue
      const overviewPath = tree.find((p) => {
        const m = overviewMatch(p, roots)
        return m && m.name === folder
      })
      if (!overviewPath) continue // the branch deleted it, or moved it out of every specs root
      const overview = git(['show', `${ref}:${overviewPath}`])
      if (overview === null) continue
      const om = overviewMatch(overviewPath, roots)
      const bucket = om.bucket
      const dirPrefix = `${om.specsDir}/${bucket}/${folder}/`
      const phases = tree
        .filter((p) => p.startsWith(dirPrefix) && /^\d\d-.+\.md$/.test(p.slice(dirPrefix.length)) && !p.endsWith('/00-overview.md'))
        .map((p) => ({ n: Number(p.slice(dirPrefix.length, dirPrefix.length + 2)), text: git(['show', `${ref}:${p}`]) }))
      found.set(folder, { folder, bucket, ref, local, overview, phases, ...(om.specsDir !== 'specs' ? { specsDir: om.specsDir } : {}) })
    }
  }
  return [...found.values()].sort((a, b) => a.folder.localeCompare(b.folder))
}

/**
 * Merge a disk scan with branch copies: a branch copy replaces the disk entry
 * for the same folder, and adds one where there is none. Both lists carry
 * `folder`; the result keeps the disk entries' order, then the new ones.
 */
function preferBranches(disk, branches) {
  const byFolder = new Map(branches.map((b) => [b.folder, b]))
  const merged = disk.map((d) => byFolder.get(d.folder) || d)
  const seen = new Set(disk.map((d) => d.folder))
  return [...merged, ...branches.filter((b) => !seen.has(b.folder))]
}

/** The label a branch-sourced row carries. */
function branchLabel(entry) {
  return entry.local ? `on ${entry.ref.replace(/^refs\/heads\//, '')}` : `on ${entry.ref.replace(/^refs\/remotes\//, '')}, as of last fetch`
}

module.exports = { specBranchDocs, specRefs, preferBranches, branchLabel, refGlob, refGlobs }
