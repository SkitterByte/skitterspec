'use strict'

/**
 * Spec resolution and listing for a provider CLI — how a spec argument becomes
 * a snapshot directory, how a spec names its snapshot sidecar, and which specs
 * a repo holds with which tracker links.
 *
 * The frontmatter key that links a spec is the provider's
 * (`config.fields.identifier` — sync-core `src/fields.js`); everything else
 * here is filesystem shape shared by every provider. `program` prefixes the
 * user-facing refusals (`spec-sync: spec not found: …`).
 */

const fs = require('node:fs')
const path = require('node:path')

const { execFileSync } = require('node:child_process')

const {
  BUCKETS,
  findSpecFolder,
  resolveSpec,
  liveWorktreePaths,
  resolveBaseBranch,
} = require('@skitterbyte/skitterspec-common/src/env/resolve.js')
const { specBranchDocs } = require('@skitterbyte/skitterspec-common/src/env/specbranches.js')
const { frontmatterField } = require('@skitterbyte/skitterspec-common/src/env/resume.js')
const { loadEnvConfig } = require('@skitterbyte/skitterspec-common/src/env/config.js')
const { primaryAnchor, attachProject, projectIn } = require('@skitterbyte/skitterspec-common/src/env/project.js')
const { specRoots, listSpecFolders, productMismatch, folderProduct } = require('@skitterbyte/skitterspec-common/src/products.js')
const { branchToSpec } = require('@skitterbyte/skitterspec-common/src/tada/specs.js')
const { readSnapshot, parseFrontmatter, lintPhases, fieldsOf, projectionOf, compareStored, comparableDescription, specHeaders } = require('@skitterbyte/skitterspec-sync-core')

function makeSpecHelpers({ program = 'spec-sync' } = {}) {
  // Resolve a spec argument to its snapshot dir. Accepts a spec name/folder
  // found under specs/** (preferred) or a literal path to a snapshot directory.
  function resolveSnapshotDir(specArg, dir) {
    const found = findSpecFolder(specArg, dir)
    if (found) return found.path
    const literal = path.resolve(dir, specArg)
    if (fs.existsSync(literal) && fs.statSync(literal).isDirectory()) return literal
    return null
  }

  // The spec folder a branch was provisioned for, or null. Read back through
  // `branch.pattern` (so `{product}` and `{identifier}` patterns resolve), else
  // the default `<type>/<slug>` split every provider used before.
  function specFromBranch(dir, branch) {
    let pattern = null
    try {
      pattern = loadEnvConfig(dir).config.branch.pattern
    } catch {
      pattern = null
    }
    let known = []
    try {
      known = listSpecFolders(dir).map((f) => f.folder)
    } catch {
      known = []
    }
    const named = branchToSpec(pattern || '{type}/{slug}', known)(branch)
    const candidates = []
    if (named) candidates.push(named)
    const slug = branch.includes('/') ? branch.slice(branch.indexOf('/') + 1) : branch
    const type = branch.includes('/') ? branch.slice(0, branch.indexOf('/')) : null
    candidates.push(type ? `${type}-${slug}` : slug)
    for (const name of candidates) {
      const found = findSpecFolder(name, dir)
      if (found) return found
    }
    return null
  }

  // The identifier keying the snapshot sidecar: the spec's stamped identifier
  // if set, else its folder name (so the engine is usable before a spec is
  // linked).
  function specIdentifier(snapshotDir, config) {
    const field = fieldsOf(config).identifier
    try {
      const { frontmatter } = readSnapshot(snapshotDir, config)
      if (frontmatter[field]) return String(frontmatter[field])
    } catch {
      /* fall through to folder name */
    }
    return path.basename(snapshotDir)
  }

  // Read a spec's stamped identifier without throwing: an unlinked spec, an
  // unreadable file and a spec with no frontmatter all read as `null`.
  function linkedIdentifier(overviewPath, config) {
    return linkedFields(overviewPath, config).identifier
  }

  // The stamped identifier AND url, each `null` when absent. The url is only
  // ever what a push stamped — never built from the identifier, because a url
  // constructed here would be a guess about a tracker's address scheme.
  function linkedFields(overviewPath, config) {
    const fields = fieldsOf(config)
    let raw
    try {
      raw = fs.readFileSync(overviewPath, 'utf-8')
    } catch {
      return { identifier: null, url: null }
    }
    const { data } = parseFrontmatter(raw)
    return {
      identifier: data[fields.identifier] ? String(data[fields.identifier]) : null,
      url: fields.url && data[fields.url] ? String(data[fields.url]) : null,
    }
  }

  // Every spec under specs/<bucket>/, paired with the tracker issue it is
  // linked to (`null` when it has never been pushed). Folder specs read
  // `snapshot.overviewFile`; legacy bare `<name>.md` specs read the file
  // itself. Sorted for stable output.
  //
  // Every product's specs root (`products.js`); a row carries `product` only
  // in a project with products.json, so a single-root listing keeps its shape.
  // A malformed products.json is refused by `specRoots` — a listing that
  // silently dropped a product's specs would read as unlinked work.
  function listSpecs(dir, config, options = {}) {
    const overviewFile = (config.snapshot && config.snapshot.overviewFile) || '00-overview.md'
    const specs = []
    for (const specRoot of specRoots(dir))
    for (const bucket of BUCKETS) {
      const root = path.join(dir, ...specRoot.dir.split('/'), bucket)
      let entries
      try {
        entries = fs.readdirSync(root, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        let name
        let overviewPath
        if (entry.isDirectory()) {
          name = entry.name
          overviewPath = path.join(root, name, overviewFile)
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          name = entry.name.slice(0, -3)
          overviewPath = path.join(root, entry.name)
        } else {
          continue
        }
        const linked = linkedFields(overviewPath, config)
        const row = { spec: name, bucket, identifier: linked.identifier }
        if (specRoot.key) row.product = specRoot.key
        // Opt-in, so every listing that never asked for a url keeps its shape.
        if (options.urls) row.url = linked.url
        specs.push(row)
      }
    }
    return specs.sort((a, b) => a.spec.localeCompare(b.spec))
  }

  // `listSpecs`, but each spec's BUCKET read from where that spec actually
  // lives. `/spec-start` moves a spec to `in-progress/` on its own branch, so
  // on the base branch an in-flight spec still reads `backlog` — and a spec
  // authored in its own worktree and not yet landed is not here at all. Each
  // live worktree is read too, and a spec found in ITS OWN worktree (the path
  // `resolveSpec` names for it) wins over every other copy. `source` says
  // which: `here`, `worktree`, or `other-tree` for a spec only some other
  // worktree carries.
  //
  // WHAT WOULD FOOL THIS: a worktree left behind by a declined teardown is
  // still live, so a finished spec can read from a stale tree. And with no
  // `env.config.json` there is no worktree layout to resolve, so this is
  // exactly `listSpecs` — the current tree's answer, as before.
  function listSpecsLive(dir, config) {
    const here = listSpecs(dir, config).map((s) => ({ ...s, source: 'here' }))
    const git = (args) => {
      try {
        return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      } catch {
        return null
      }
    }
    let primary
    let env
    let prefix = ''
    try {
      // The project folder in the primary checkout, with where it sits in its
      // repo attached — worktrees are laid out beside the REPO, and each holds
      // the project at the same prefix (feat-subfolder-project).
      const anchor = primaryAnchor(dir, git)
      primary = anchor.dir || dir
      prefix = anchor.prefix
      env = loadEnvConfig(primary)
      attachProject(env.config, anchor)
    } catch {
      return here
    }
    if (!env.present) return here
    // Compared as REAL paths: git reports a worktree resolved through
    // symlinks (macOS /var → /private/var) where `resolveSpec` does not.
    const real = (p) => {
      try {
        return fs.realpathSync.native(p)
      } catch {
        return path.resolve(p)
      }
    }
    const self = real(dir)
    const byName = new Map(here.map((s) => [s.spec, s]))
    for (const listed of liveWorktreePaths(git)) {
      const tree = real(listed)
      // The project folder inside this worktree — where its specs are.
      const project = real(projectIn(listed, prefix))
      if (project === self) continue
      for (const s of listSpecs(project, config)) {
        let own = null
        try {
          own = real(resolveSpec(s.spec, primary, env.config, { searchDirs: [tree] }).worktreePath)
        } catch {
          own = null
        }
        if (own === tree) byName.set(s.spec, { ...s, source: 'worktree' })
        else if (!byName.has(s.spec)) byName.set(s.spec, { ...s, source: 'other-tree' })
      }
    }
    return [...byName.values()].sort((a, b) => a.spec.localeCompare(b.spec))
  }

  // `listSpecs`, plus the specs that exist ONLY on their own branch
  // (`source: 'branch'`, with the `ref` they were read from). Under
  // `land.specDocs: "branch"` an in-flight spec has no copy on base and, on a
  // machine that never provisioned it, no worktree either — so a ticket that
  // already has a spec read as unadopted, and `/spec #N` began a second one.
  // Read off local then remote-tracking spec branches, never fetched.
  //
  // WHAT WOULD FOOL THIS: a remote that was never fetched (its specs are absent
  // — the old answer, never a wrong one), and a spec branch renamed away from
  // `branch.pattern` (not found). Anything unreadable adds nothing.
  function listSpecsWithBranches(dir, config) {
    const live = listSpecs(dir, config)
    const git = (args) => {
      try {
        return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      } catch {
        return null
      }
    }
    let docs
    try {
      const anchor = primaryAnchor(dir, git)
      const env = loadEnvConfig(anchor.dir || dir)
      if (!env.present) return live
      docs = specBranchDocs(git, env.config, resolveBaseBranch(env.config, git))
    } catch {
      return live
    }
    const field = fieldsOf(config).identifier
    const seen = new Set(live.map((s) => s.spec))
    const extra = docs
      .filter((d) => !seen.has(d.folder))
      .map((d) => ({
        spec: d.folder,
        bucket: d.bucket,
        identifier: frontmatterField(d.overview, field),
        source: 'branch',
        ref: d.ref.replace(/^refs\/(heads|remotes)\//, ''),
      }))
    return [...live, ...extra].sort((a, b) => a.spec.localeCompare(b.spec))
  }

  // Resolve a spec argument to its folder, or null with a message on stdout.
  // EVERY failure path here must print and EVERY caller must return a non-zero
  // code: a push skill checks $? before it applies a plan, so a resolve failure
  // that exits 0 reads as "nothing to do" rather than "I could not find the
  // spec".
  function resolveOrExit(specArg, dir, out) {
    if (!specArg) {
      out.write(`${program}: no spec given\n`)
      return null
    }
    const snapshotDir = resolveSnapshotDir(specArg, dir)
    if (!snapshotDir) {
      out.write(`${program}: spec not found: ${specArg}\n`)
      return null
    }
    return snapshotDir
  }

  // Phase-status warnings for a spec, one formatted line each. A spec states
  // each phase's status three times and only the h1 emoji is read — get it
  // wrong and the phase projects as `backlog`, pushes cleanly, and is recorded
  // as intended: invisible. Reported by every subcommand that reads a
  // projection, fatal in none — a legacy spec must still push.
  function warningLines(snapshotDir, config) {
    const lines = lintPhases(snapshotDir, config).map((w) => `  warning ${w.file}: ${w.message}`)
    // A `Product:` header naming another product than the folder the spec
    // sits in. The folder decides where it is filed; this is reported, never
    // fixed (feat-product-specs-dirs Decision 4).
    const named = productMismatch(snapshotDir, specHeaders(snapshotDir, config).product)
    if (named) {
      let folder = null
      try {
        folder = folderProduct(snapshotDir)
      } catch {
        folder = null
      }
      lines.push(`  warning ${config.snapshot && config.snapshot.overviewFile ? config.snapshot.overviewFile : '00-overview.md'}: Product: ${named} — but the spec sits in ${folder ? folder.key : 'another product'}'s folder, which decides; fix the header or spec move it`)
    }
    return lines
  }

  // Emit warnings on stderr, keeping stdout pure for a machine-readable payload.
  function warnToErr(snapshotDir, config, err) {
    const lines = warningLines(snapshotDir, config)
    if (lines.length) err.write(lines.join('\n') + '\n')
  }

  // Render the read-back comparison — the same check `verify` and `apply`
  // both report through, so the two cannot disagree about what "intact" means.
  function verifyLines(snapshotDir, config, stored, identifier) {
    const projection = projectionOf(snapshotDir, config)
    const checks = []
    if (typeof stored.issue === 'string') checks.push(['issue', projection.description, stored.issue])
    for (const [ref, text] of Object.entries(stored.subIssues || {})) {
      const sub = projection.subIssues.find((s) => s.ref === ref)
      if (!sub) {
        checks.push([`sub-issue ${ref}`, null, text])
        continue
      }
      checks.push([`sub-issue ${ref}`, sub.goal, text])
    }

    const lines = [`${program} verify: ${identifier}`]
    let bad = 0
    for (const [label, sent, got] of checks) {
      if (sent == null) {
        lines.push(`  ?? ${label}: read back, but the projection has no such phase — stale ref?`)
        bad++
        continue
      }
      // Summary mode compares the block alone: the text around it is the
      // team's. Right after a write a missing block IS a loss, so it reads as ''.
      const r = compareStored(sent, comparableDescription(got, config) ?? '', config)
      if (r.ok) continue
      bad++
      lines.push(
        `  !! ${label}: the tracker stored different text — ${Math.abs(r.lost)} character(s) ` +
          `${r.lost > 0 ? 'lost' : 'added'}, first difference at ${r.at}`,
        `     sent:   …${r.sentContext}…`,
        `     stored: …${r.storedContext}…`,
      )
    }
    if (!bad) lines.push(`  ${checks.length} description(s) round-tripped intact`)
    else lines.push('     the repo is unchanged and still correct; re-push to overwrite the mirror')
    return lines
  }

  return { resolveSnapshotDir, specFromBranch, specIdentifier, linkedIdentifier, listSpecs, listSpecsLive, listSpecsWithBranches, resolveOrExit, warningLines, warnToErr, verifyLines }
}

module.exports = { makeSpecHelpers }
