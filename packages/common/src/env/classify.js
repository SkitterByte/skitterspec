'use strict'

/**
 * Which uncommitted paths belong to ONE spec?
 *
 * `/spec-start` refuses a dirty tree because moving another spec's unfinished
 * work is not ours to do. But the commonest dirty tree there is — the spec you
 * just authored and are now starting — is not another spec's work at all, and
 * refusing it costs a round trip through `/commit` on every single start.
 *
 * The distinction this module draws is deliberately NOT "does the dirt look
 * important?" (a judgement, and the gate rightly refuses to make one) but
 * membership in an exactly-known set: the spec's own folder, plus whatever the
 * project declares in `spec.companionPaths`. Everything else is foreign, and one
 * foreign path disqualifies the whole tree.
 */

const fs = require('node:fs')
const path = require('node:path')
const { BUCKETS, expandTokens, readFrontmatterField, isEpic } = require('./resolve.js')
const { fromRepoPath, toRepoPath, prefixOf } = require('./project.js')
const { rootsOf, folderRels, matchSpecPath, specRel } = require('../products.js')

// The `> **Epic:**` header off an overview, unquoted, or null. The same reading
// as `epicHeaders` in env/epic.js, kept here so the classifier stays a leaf.
function epicNamed(text) {
  const m = /^>\s*\*\*Epic:\*\*[ \t]*(.*)$/m.exec(text || '')
  if (!m) return null
  const value = m[1].trim().replace(/^`(.*)`$/, '$1').trim()
  return value || null
}

// git reports repo-relative, forward-slashed paths; an untracked directory comes
// back with a trailing slash. Normalise both away so comparisons are exact.
function normalize(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
}

/**
 * Expand a `companionPaths` pattern for this spec, or return null when it cannot
 * be expanded.
 *
 * A PATTERN THAT REFERENCES `{identifier}` WHEN NO IDENTIFIER RESOLVES MATCHES
 * NOTHING, deliberately. Two ordinary situations produce a spec with no id — a
 * project that never set `branch.identifierField`, and a spec deliberately kept
 * local, never pushed to a tracker — and in both the file the pattern describes
 * either does not exist or belongs to some OTHER spec. Expanding `{identifier}`
 * to a placeholder, or dropping the token, would widen the owned set to a path
 * this spec has no claim on and sweep another spec's snapshot into its commit.
 * Being wrong this way costs a refusal the operator can fix with `/commit`; the
 * other way costs them a file they never staged.
 */
function expandCompanion(pattern, spec, config) {
  const tokens = { slug: spec.slug }
  if (/\{identifier\}/.test(pattern)) {
    const field = config && config.branch && config.branch.identifierField
    // NO PATH IS CANNOT-TELL, not an error. Callers hand in spec objects of two
    // shapes: `resolveSpec` returns a full one, and `allSpecs` returns
    // `{folder, slug, worktreePath}` with no `path` at all. Reading the
    // frontmatter of `undefined` threw, and the throw surfaced as
    // `render failed: The "path" argument must be of type string` on the review
    // server's index — every spec, not just one.
    //
    // It routes to the same answer a missing identifier already routes to:
    // expand nothing, so the pattern matches nothing and the path is not
    // claimed as this spec's. Being wrong here costs a companion file left
    // unstaged; throwing cost the whole page.
    const identifier = spec.path ? readFrontmatterField(spec.path, field) : null
    if (!identifier) return null
    tokens.identifier = identifier
  }
  return normalize(expandTokens(pattern, tokens))
}

/**
 * Split `dirtyPaths` into the ones that belong to `spec` and the ones that do
 * not. Repo-relative paths in, repo-relative paths out; nothing is read from git
 * and nothing is written. The spec's folders and companion paths are
 * PROJECT-relative, so each path is converted with the config's prefix before it
 * is compared — a path outside a subfolder project is never the spec's.
 *
 * Owned:
 *   - anything inside `specs/<bucket>/<folder>/` for ANY bucket. Every bucket is
 *     checked rather than the spec's current one because starting a spec MOVES it
 *     (backlog → in-progress), so a tree mid-move is dirty in two buckets at once
 *     and both halves are the same spec's.
 *   - each expandable `spec.companionPaths` entry.
 *   - for an EPIC, and only given `readFile`: anything inside another spec's
 *     folder whose `00-overview.md`, read from the same tree, carries
 *     `> **Epic:** <this epic>`. `/spec` writes an epic WITH its members in one
 *     worktree, so those members are the epic's documents being written, not
 *     somebody else's work (bug-epic-page-misses-members).
 *
 * WHAT WOULD FOOL THE MEMBER RULE: a member's overview that is not in the tree
 * being read. That reads as null, which is cannot-tell, and cannot-tell stays
 * foreign: a refusal is the safe direction to be wrong in. A spec naming another
 * epic, or none, is foreign as before.
 *
 * @param {object} [opts]
 *   - `readFile`  repo-relative path → text, or null. Without it no member is
 *                 owned, which is the answer every caller had before.
 * @returns {{owned: string[], foreign: string[]}}
 */
function classifyDirtyTree(spec, dirtyPaths, config, { readFile = null } = {}) {
  const owned = []
  const foreign = []
  if (!spec) return { owned, foreign: (dirtyPaths || []).map(normalize).filter(Boolean) }

  // Every product root, not only the spec's own: a `spec move` mid-flight has
  // the folder dirty under both its old product and its new one.
  const roots = rootsOf(config)
  const folders = folderRels(roots, spec.folder)
  const companions = new Set()
  for (const pattern of (config && config.spec && config.spec.companionPaths) || []) {
    const expanded = expandCompanion(pattern, spec, config)
    if (expanded) companions.add(expanded)
  }

  const prefix = prefixOf(config)
  // One read per member folder, however many of its files are dirty.
  const memberFolders = new Map()
  const memberOf = (rel) => {
    if (!readFile || !isEpic(spec.folder) || rel === null) return false
    const m = matchSpecPath(rel, roots)
    if (!m || !m.rest) return false
    const folderRel = specRel({ dir: m.specsDir }, m.bucket, m.name)
    const key = folderRel
    if (!memberFolders.has(key)) {
      let text = null
      try {
        text = readFile(toRepoPath(`${folderRel}/00-overview.md`, prefix))
      } catch {
        // unreadable: cannot tell, so not a member
      }
      memberFolders.set(key, epicNamed(text) === spec.folder)
    }
    return memberFolders.get(key)
  }
  for (const raw of dirtyPaths || []) {
    const p = normalize(raw)
    if (!p) continue
    const rel = fromRepoPath(p, prefix)
    const inFolder = rel !== null && folders.some((f) => rel === f || rel.startsWith(`${f}/`))
    if (inFolder || (rel !== null && companions.has(rel)) || memberOf(rel)) owned.push(p)
    else foreign.push(p)
  }
  return { owned, foreign }
}

// git quotes a path containing unusual bytes and C-escapes it. Unquote what we
// can; anything we cannot parse confidently is returned as-is, which makes it
// fail the spec-folder comparison and land in `foreign` — a refusal, which is the
// safe direction to be wrong in.
function unquotePath(p) {
  if (!p.startsWith('"') || !p.endsWith('"')) return p
  try {
    return JSON.parse(p)
  } catch {
    return p
  }
}

/**
 * Repo-relative paths of everything uncommitted. Returns null when git could not
 * be read at all — the caller must treat that as "nobody looked", never "clean".
 *
 * Two prefix-free listings rather than `git status --porcelain`, deliberately.
 * Porcelain prefixes every path with a two-character status field, and the shared
 * git reader TRIMS its output — which eats the leading space of the first line
 * only, so a fixed-offset parse silently returned `EADME.md` for `README.md`.
 * These emit bare paths, so there is no offset to get wrong. `--others` also
 * lists untracked files INDIVIDUALLY, where porcelain collapses them into their
 * topmost untracked directory — reporting a brand-new spec as `specs/backlog/`,
 * an ancestor attributable to no single spec, and so refusing the very tree this
 * gate exists to accept. Both were found by running it, not by reading it.
 */
function dirtyPaths(git) {
  const lists = [
    git(['diff', '--name-only', 'HEAD']),
    // `--full-name`: `ls-files` answers relative to its cwd, `diff` from the repo
    // root. Read from a subfolder project they disagreed, and every untracked
    // spec document was classified as somebody else's.
    git(['ls-files', '--others', '--exclude-standard', '--full-name']),
  ]
  if (lists.every((l) => l === null)) return null
  const out = []
  for (const list of lists) {
    if (!list) continue
    for (const line of list.split('\n')) {
      const q = line.trim()
      if (q) out.push(unquotePath(q))
    }
  }
  return out
}

/**
 * A spec's own uncommitted documents in one tree: `{tree, owned}`, or a reason.
 *
 * SHARED ON PURPOSE. Two surfaces render a spec's documents — the CLI's
 * `review --docs` and the review server's route for a spec with no worktree —
 * and if they classified separately they could disagree about what the page
 * shows. A reader's verdict is about the page they read, so the served page and
 * the written page have to be the same page.
 *
 * Three states, never two (`.claude/rules/negative-checks.md` rule 4). An
 * unreadable git is `cannot tell`, and must not collapse into an empty file
 * set: an empty set renders a page saying nothing changed, which is the one
 * reading that is certainly wrong.
 *
 * WHAT WOULD FOOL THIS: a document of this spec's that is already committed.
 * `dirtyPaths` answers about the uncommitted tree only, so a spec whose files
 * are all committed reports `empty` rather than showing its own text. That is
 * the intended reading — there is no change to review — and it is why `empty`
 * is a distinct answer rather than an error.
 *
 * @returns {{tree: string, owned: string[]}|{error: string}|{empty: true}}
 */
function specDocsIn(tree, spec, config, git) {
  const paths = dirtyPaths(git)
  if (paths === null) return { error: 'git could not be read' }
  const { owned } = classifyDirtyTree(spec, paths, config, { readFile: treeReader(tree) })
  if (!owned.length) return { empty: true }
  return { tree, owned }
}

/**
 * `classifyDirtyTree`'s `readFile` for a checkout: repo-relative path → its
 * text in that working tree, or null when it cannot be read (cannot tell).
 */
function treeReader(root) {
  return (rel) => {
    try {
      return fs.readFileSync(path.join(root, rel), 'utf8')
    } catch {
      return null
    }
  }
}

module.exports = { treeReader, classifyDirtyTree, expandCompanion, unquotePath, dirtyPaths, specDocsIn }
