'use strict'

/**
 * Pure spec/branch resolution for per-spec isolation.
 *
 * Given a spec argument (a folder name or path) it locates the spec folder under
 * `specs/**`, splits the `feat-`/`bug-`/`hotfix-`/`chore-`/`issue-`/`incident-`/`epic-` prefix into
 * `{ type, slug }`, derives the
 * git branch from the config's `branch.pattern` (provider-neutral; `{identifier}`
 * is filled from a tracker id when one is configured, else it falls back to
 * `{type}/{slug}`), and expands the config's path/name tokens (`{repo}`,
 * `{repoSlug}`, `{slug}`). Reads files to locate the spec and read frontmatter,
 * but makes no git side effects — deterministic and safe to unit-test with
 * fixtures.
 */

const fs = require('node:fs')
const path = require('node:path')
const { primaryAnchor, repoRootOf, prefixOf, projectIn } = require('./project.js')
const { BUCKETS, findInRoots, listSpecFolders, expandProductToken } = require('../products.js')
const { proofIsOpen } = require('./phases.js')

// Find the spec folder under specs/<bucket>/<name>. `specArg` may be a bare
// folder name or a path — only its basename is matched against the buckets.
//
// Search order is `preferDirs`, then `dir`, then `extraDirs`:
//   - `preferDirs` is the checkout the CALLER is standing in. A spec's bucket
//     and its `Stack:` / `Base version:` headers are properties of the branch,
//     not of the repo — `/spec-start` moves a spec to `in-progress` on the
//     spec's own branch, so the primary checkout keeps showing `backlog`.
//   - `dir` is the primary checkout, and stays the fallback (and the sole
//     source of repo identity — see `resolveSpec`).
//   - `extraDirs` lets a caller (e.g. `spec-env integrate`) reach a spec that
//     was authored on a branch and never committed to the primary checkout.
//
// Each checkout is searched across every specs root its products declare
// (`products.js`; one `specs` root without products.json). The same name in
// two products of ONE checkout is refused, naming both: names are unique
// across products, and guessing between them would build the wrong spec. The
// same name across two CHECKOUTS is the ordinary case — a spec's own branch and
// the primary checkout — and the search order above picks.
function findSpecFolder(specArg, dir, extraDirs = [], preferDirs = []) {
  const name = path.basename(specArg)
  for (const root of [...preferDirs, dir, ...extraDirs]) {
    const hits = findInRoots(root, name)
    if (!hits.length) continue
    const products = [...new Set(hits.map((h) => h.product))]
    if (products.length > 1) {
      const err = new Error(
        `spec name ${name} is in more than one product: ` +
          hits.map((h) => `${h.specsDir}/${h.bucket}/${name} (${h.product})`).join(', '),
      )
      err.code = 'SPEC_AMBIGUOUS'
      err.candidates = hits.map((h) => ({ product: h.product, bucket: h.bucket, path: h.path }))
      throw err
    }
    const h = hits[0]
    return { folder: name, bucket: h.bucket, path: h.path, product: h.product, code: h.code, specsDir: h.specsDir }
  }
  return null
}

/**
 * A spec's phases, as the review page needs them. Never throws.
 *
 * WHAT IT ANSWERS: is there a phase left for `/spec-next` to build? That is the
 * question a `Commit & Continue` button needs, and it is simply `done < total` —
 * `/spec-next` acts on the FIRST UNFINISHED phase, so a spec sitting mid-way
 * through its last phase still has one to build, while a spec whose phases are
 * all done has none whether it was finished a minute ago or a month ago.
 *
 * THREE OUTCOMES. `null` means cannot tell — a legacy bare `<name>.md`, an
 * overview carrying its phases inline, a folder this cannot see. The caller
 * must route that to leaving things as they are: an absence is not evidence
 * that a spec has no phases (`.claude/rules/negative-checks.md` rules 1 and 4).
 *
 * WHAT WOULD FOOL THIS: a spec whose phase files exist but whose statuses were
 * never updated reads as unfinished, so the button stays offered — the harmless
 * direction. The opposite error, reading a live spec as finished, would take a
 * file claiming Done that is not, which is a lie in the repo rather than a gap
 * in this reader.
 */
function readPhases(specDir, { overviewFile = '00-overview.md' } = {}) {
  let entries
  try {
    entries = fs.readdirSync(specDir, { withFileTypes: true })
  } catch {
    return null
  }
  const files = entries
    .filter((e) => e.isFile() && /^\d\d-.+\.md$/.test(e.name) && e.name !== overviewFile)
    .map((e) => e.name)
    .sort()
  // No phase files is not "no phases" — it is a legacy layout whose phases live
  // inline in the overview, and this reader cannot see them. The one exception
  // is an epic, whose prefix says positively that it has none: there is no
  // phase for `/spec-next` to build, and that is an answer, not a cannot-tell.
  if (!files.length) return isEpic(specDir) ? { total: 0, done: 0, hasNextPhase: false, live: null } : null

  let done = 0
  let cancelled = 0
  for (const name of files) {
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      return null
    }
    if (phaseIsDone(text)) done++
    else if (phaseIsCancelled(text)) cancelled++
  }
  // A cancelled phase is out of the total (see phases.js), so a spec whose
  // remaining phases were all cancelled has no next phase.
  const total = files.length - cancelled
  return { total, done, hasNextPhase: done < total, live: livePhase(specDir, files) }
}

/**
 * The phase this diff is about — its number, title, goal and tasks.
 *
 * WHICH PHASE. The one in progress, else the last one done. A goal shown beside
 * a diff that predates it is worse than no goal at all, and those two are the
 * only phases a diff can plausibly be about: work in flight, or work just
 * finished and not yet committed.
 *
 * `null` throughout rather than a half-filled object — a phase file this cannot
 * parse is a phase with nothing to say, and the page omits the section rather
 * than rendering an empty one.
 */
function livePhase(specDir, files) {
  let inProgress = null
  let lastDone = null
  for (const name of files) {
    let text
    try {
      text = fs.readFileSync(path.join(specDir, name), 'utf8')
    } catch {
      continue
    }
    const parsed = parsePhase(text, name)
    if (!parsed) continue
    if (phaseIsDone(text)) lastDone = parsed
    else if (phaseIsStarted(text)) inProgress = inProgress || parsed
  }
  return inProgress || lastDone
}

/** Is this phase under way? The status line wins, for `phaseIsDone`'s reason. */
function phaseIsStarted(text) {
  const status = /^>.*\*\*Status:\*\*\s*(.+)$/m.exec(text)
  if (status) return /^in progress\b/i.test(status[1].trim())
  return /^#\s.*🔄\s*$/m.test(text)
}

/**
 * One phase file's readable parts. Pure, and tolerant: every field but `n` is
 * optional, because a phase file someone wrote by hand is still a phase file.
 */
function parsePhase(text, name) {
  const num = /^(\d\d)-/.exec(name)
  if (!num) return null
  const heading = /^#\s+(.+?)\s*$/m.exec(text)
  // `# Phase 1 — The engine reads the phase index ✅` → the title between the
  // dash and the status emoji, which is the half a reader wants.
  let title = heading ? heading[1] : ''
  title = title.replace(/^Phase\s+\d+\s*[—–-]\s*/i, '').replace(/\s*[⬜🔄✅➖]\s*$/u, '').trim()
  const goal = /^\*\*Goal:\*\*\s*([\s\S]*?)(?:\n\n|\n##)/m.exec(text)
  // LINE BY LINE, not one regex. A task wraps across lines with the
  // continuation indented, and an `$` under `/m` matches at every line end — so
  // the obvious regex silently truncates every wrapped task at its first line.
  // It looked right on the short ones, which is why this is done the long way.
  const tasks = []
  for (const line of text.split('\n')) {
    const start = /^- \[([ xX])\]\s*(.*)$/.exec(line)
    if (start) {
      tasks.push({ done: start[1].toLowerCase() === 'x', text: start[2].trim() })
      continue
    }
    // An indented non-empty line continues the task above it. Anything else —
    // a blank line, a heading, an unindented paragraph — ends the list.
    if (!tasks.length) continue
    if (/^\s+\S/.test(line)) tasks[tasks.length - 1].text += ' ' + line.trim()
    else if (line.trim()) break
  }
  return {
    n: Number(num[1]),
    title,
    goal: goal ? goal[1].replace(/\s+/g, ' ').trim() : null,
    tasks,
  }
}

/**
 * The tracker ticket a spec is linked to, as `{ id, url }`, or null.
 *
 * Read straight out of the overview's frontmatter, where every provider stamps
 * it. The base is tracker-free, so it hardcodes no provider's key names:
 * every provider stamps `<prefix>_identifier` (`linear_identifier`,
 * `jira_identifier`, …) with `<prefix>_url` beside it, so the id is whichever
 * key matches that shape. A caller that knows the exact field (from
 * `branch.identifierField`) may pass it; an unlinked spec, or a project with no
 * provider installed, has no matching key and gets `null`.
 *
 * ONLY http(s) URLS SURVIVE. The value comes out of a file someone edits, and
 * the page turns it into an `href`; `javascript:` in that position is script
 * execution on a page served over the network. An id with an unusable url is
 * still worth having, so the id is kept and the link dropped rather than the
 * whole ticket.
 */
function readTicket(text, identifierField) {
  // `\r?\n`: Git for Windows checks out CRLF (bug-ticket-crlf-frontmatter).
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!fm) return null
  const field = (name) => {
    const m = new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(fm[1])
    if (!m) return null
    const v = m[1].trim().replace(/^["']|["']$/g, '').trim()
    return v || null
  }
  let idField = identifierField || null
  if (!idField) {
    // First stamped `<prefix>_identifier` key wins. Two providers stamping one
    // spec does not happen — the distributions are install-one-of.
    const m = /^([A-Za-z][A-Za-z0-9]*)_identifier:/m.exec(fm[1])
    idField = m ? `${m[1]}_identifier` : null
  }
  if (!idField) return null
  const id = field(idField)
  if (!id) return null
  const urlField = idField.endsWith('_identifier')
    ? idField.replace(/_identifier$/, '_url')
    : `${idField}_url`
  const url = field(urlField)
  return { id, url: url && /^https?:\/\//i.test(url) ? url : null }
}

/**
 * The spec's own `## Problem` and `## Impact`, plus its tracker ticket, for the
 * page's header.
 *
 * WHAT WOULD FOOL THIS: a spec that renames those headings, or a legacy bare
 * `<name>.md` with no overview at all. Both yield `null`, which the caller
 * routes to omitting the header — the page rendered without one yesterday and
 * still does (`.claude/rules/negative-checks.md` rule 4).
 */
function readOverview(specDir, { overviewFile = '00-overview.md', identifierField = null } = {}) {
  let text
  try {
    text = fs.readFileSync(path.join(specDir, overviewFile), 'utf8')
  } catch {
    return null
  }
  const problem = sectionOf(text, 'Problem') || sectionOf(text, 'Symptom')
  const impact = impactRows(sectionOf(text, 'Impact'))
  const ticket = readTicket(text, identifierField)
  // The `> **Product:**` the spec belongs to, where one tracker project holds
  // several: a reader of a review needs to know whose work this is.
  const productLine = /^>\s*\*\*Product:\*\*\s*(.+)$/m.exec(text)
  const product = productLine ? productLine[1].trim().replace(/^`(.*)`$/, '$1').trim() || null : null
  // The ticket counts towards "is there anything to say": a spec linked to a
  // tracker but carrying neither section still has a header worth drawing.
  if (!problem && !impact && !ticket && !product) return null
  return {
    ...(problem ? { problem } : {}),
    ...(impact ? { impact } : {}),
    ...(ticket ? { ticket } : {}),
    ...(product ? { product } : {}),
  }
}

/**
 * The body under one `## Heading`, up to the next one. Trimmed, or null.
 *
 * SLICED, not lookahead-matched. The obvious regex ends with
 * `(?=^##\s|\Z)` — and JS has no `\Z`, so that alternative is a literal
 * `Z` and every section at the END of a file returns nothing. It passed on the
 * spec used to write it, whose Problem happened to be followed by another
 * heading, and failed on a bug spec's Symptom and on any Impact table written
 * last.
 */
function sectionOf(text, heading) {
  const open = new RegExp(`^##\\s+${heading}\\s*$`, 'm').exec(text)
  if (!open) return null
  const from = open.index + open[0].length
  const next = /^##\s/m.exec(text.slice(from))
  const body = (next ? text.slice(from, from + next.index) : text.slice(from)).trim()
  return body || null
}

/**
 * The Impact table's rows. The heading is always present in a spec, and the
 * table is not — a spec touching no external surface writes a one-line sentence
 * instead, which is a real answer and is returned as prose.
 */
function impactRows(section) {
  if (!section) return null
  const rows = []
  for (const line of section.split('\n')) {
    if (!line.trim().startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (cells.length < 3) continue
    // The header and its `|---|` separator, dropped by shape rather than by
    // position — a spec that omits either still yields its rows.
    if (/^-{2,}$/.test(cells[0].replace(/:/g, ''))) continue
    if (/^surface$/i.test(cells[0]) && /^change$/i.test(cells[1])) continue
    rows.push({ surface: cells[0], change: cells[1], detail: cells[2] })
  }
  if (rows.length) return { rows }
  const prose = section.split('\n').map((l) => l.trim()).filter(Boolean).join(' ').replace(/^_|_$/g, '')
  return prose ? { prose } : null
}

/**
 * Is one phase file finished? Pure.
 *
 * THE STATUS LINE WINS over the heading's emoji. Both are written by the
 * lifecycle skills and both are kept in step, but a hand edit that fixes one
 * and forgets the other far more often leaves a stale emoji than stale prose —
 * and the emoji is the half a reader's eye skips.
 */
function phaseIsDone(text) {
  // A PROOF NOBODY HAS PASSED HOLDS THE PHASE OPEN, whatever its status line,
  // emoji or task boxes say: the build can finish while the check it exists
  // for is still unread (feat-proof-phases). No section, no change.
  if (proofIsOpen(text)) return false
  const status = /^>.*\*\*Status:\*\*\s*(.+)$/m.exec(text)
  if (status) return /^done\b/i.test(status[1].trim())
  return /^#\s.*✅\s*$/m.test(text)
}

/**
 * Was this phase cancelled in place? Pure. Same precedence as `phaseIsDone`:
 * the status line wins, else the heading's ➖. A cancelled phase is settled —
 * nothing is left to build in it — but it is not done.
 */
/**
 * A done phase whose person-only steps were deferred (feat-run-self-checks):
 * its status line reads `Done · steps open`. THE MARKER IS THE ONLY SIGNAL. A
 * done phase with unticked boxes and no marker is an older spec whose steps
 * were done and never ticked, and listing those would ask for work that is
 * finished (`.claude/rules/negative-checks.md` rule 1).
 */
function phaseStepsOpen(text) {
  const status = /^>.*\*\*Status:\*\*\s*(.+)$/m.exec(text)
  return Boolean(status) && /^done\b.*\bsteps open\b/i.test(status[1].trim())
}

function phaseIsCancelled(text) {
  const status = /^>.*\*\*Status:\*\*\s*(.+)$/m.exec(text)
  if (status) return /^cancel+ed\b/i.test(status[1].trim())
  return /^#\s.*➖\s*$/m.test(text)
}

// Split a `feat-`/`bug-`/`hotfix-`/`chore-`/`issue-`/`incident-`/`epic-`
// prefix. Unknown prefix → type defaults to `feat` and the whole folder name is
// the slug.
function splitPrefix(folder) {
  const m = /^(feat|bug|hotfix|chore|issue|incident|epic)-(.+)$/.exec(folder)
  if (m) return { type: m[1], slug: m[2] }
  return { type: 'feat', slug: folder }
}

// An epic is a spec of specs: a folder with an overview and no phase files of
// its own, its progress being its members'. Decided off the folder prefix — the
// positive signal every other kind uses — never off the absence of phase files,
// which is also what a legacy inline-phase spec looks like.
function isEpic(folder) {
  return splitPrefix(path.basename(String(folder || ''))).type === 'epic'
}

// Repo identity used for token expansion.
function repoInfo(dir) {
  const repo = path.basename(dir)
  const repoSlug = repo
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return { repo, repoSlug }
}

// Replace {token} occurrences from `tokens`; unknown tokens are left intact.
function expandTokens(str, tokens) {
  return String(str).replace(/\{(\w+)\}/g, (m, key) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key] : m,
  )
}

// Read a named field from a spec's 00-overview.md YAML frontmatter, if present.
// `field` is provider-neutral (e.g. a tracker's ticket-id field, configured via
// `branch.identifierField`). Returns null when there's no frontmatter / field /
// file, or no field name was given.
function readFrontmatterField(specPath, field) {
  if (!field) return null
  const overview = path.join(specPath, '00-overview.md')
  let raw
  try {
    raw = fs.readFileSync(overview, 'utf-8')
  } catch {
    return null
  }
  // `\r?\n`: Git for Windows checks out CRLF (bug-ticket-crlf-frontmatter).
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (!fm) return null
  const m = new RegExp(`^${field}:\\s*(.+)$`, 'm').exec(fm[1])
  if (!m) return null
  return m[1].trim().replace(/^["']|["']$/g, '') || null
}

/**
 * Does a spec's `> **Stack:** …` header still ask for Docker?
 *
 * Every spec is a plain worktree now — per-spec Docker stacks were removed
 * (feat-drop-docker-stacks) — so the header no longer decides anything. It is
 * read only so `spec-env up` can say, once, that a `worktree + docker` spec is
 * being provisioned without one. An unreadable overview or a missing header is
 * false: there is nothing to say about a header nobody wrote.
 */
function readLegacyDockerStack(specPath) {
  let raw
  try {
    raw = fs.readFileSync(path.join(specPath, '00-overview.md'), 'utf-8')
  } catch {
    return false
  }
  const m = /^>\s*\*\*Stack:\*\*\s*(.+)$/m.exec(raw)
  return Boolean(m && /docker/i.test(m[1]))
}

/**
 * Read a spec's `> **Base version:** <tag>` blockquote field from 00-overview.md.
 * This is the release tag a hotfix forks its worktree from (e.g. `v33.16.4`),
 * authored by the `/spec-hotfix` skill. Returns the trimmed tag, or null when the
 * field / file is absent — so a non-hotfix spec resolves to `baseRef: null` and
 * provisioning forks from base HEAD as before.
 */
function readBaseVersionField(specPath) {
  const overview = path.join(specPath, '00-overview.md')
  let raw
  try {
    raw = fs.readFileSync(overview, 'utf-8')
  } catch {
    return null
  }
  const m = /^>\s*\*\*Base version:\*\*\s*(.+)$/m.exec(raw)
  if (!m) return null
  return m[1].trim().replace(/^["'`]|["'`]$/g, '') || null
}

/**
 * Parse a `Base version` value. Two forms:
 *   - a release tag, `v33.16.4` → `{ kind: 'tag', tag, ref }`
 *   - a release BRANCH at a commit, `master@1a2b3c4d5e6f` → `{ kind: 'branch',
 *     branch, sha, ref }`, written by a branch-based hotfix (`hotfix.releaseBranch`)
 * `ref` is what a worktree forks from: the tag, or the sha — never the branch
 * name, which has moved on since the hotfix was cut.
 *
 * WHAT WOULD FOOL THIS: a tag literally shaped `<name>@<7–40 hex chars>`. Version
 * tags carry dots (`skitterspec@1.4.0`), so they never match; a tag that did
 * would be read as a branch form and fork from that sha, which is the commit
 * the tag points at only if someone named it that way on purpose.
 */
function parseBaseVersion(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const v = value.trim()
  const m = /^([^@\s]+)@([0-9a-f]{7,40})$/i.exec(v)
  if (m) return { kind: 'branch', branch: m[1], sha: m[2], ref: m[2] }
  return { kind: 'tag', tag: v, ref: v }
}

/**
 * Derive the git branch for a spec from the provider-neutral `branch.pattern`
 * (`{type}`, `{slug}`, and optionally `{identifier}`). When the pattern uses
 * `{identifier}`, the id is read from the frontmatter field named by
 * `branch.identifierField` (a tracker provider writes it); if that field is unset
 * or absent on the spec, the branch falls back to `{type}/{slug}` so we never
 * emit a half-expanded name. No knowledge of any specific tracker lives here.
 */
function branchFor(spec, config) {
  // `{product}` first: the spec's product code, or gone with its separator for
  // a spec in no product (products.js). Absent from the pattern, a no-op.
  const branch = expandProductToken((config.branch && config.branch.pattern) || '{type}/{slug}', spec.code)
  const tokens = { type: spec.type, slug: spec.slug }
  if (/\{identifier\}/.test(branch)) {
    const field = config.branch && config.branch.identifierField
    const identifier = readFrontmatterField(spec.path, field)
    if (!identifier) return `${spec.type}/${spec.slug}`
    tokens.identifier = identifier
  }
  return expandTokens(branch, tokens)
}

/**
 * Thrown when `baseBranchPattern` is set and no remote branch matches it. A
 * refusal, never a fall-through: the default branch is exactly where a rolling
 * base must not land unasked. `refused` carries the one-line reason; `pattern`
 * the glob. `offer` is the way out the engine declares
 * (`.claude/rules/offered-unblocks.md`) — pin the fallback for the gap — and is
 * null when no fallback resolves, because guessing a base is worse than asking.
 */
class BaseUnresolvedError extends Error {
  constructor(pattern, fallback = null) {
    const refused = `no branch matches ${pattern} — run spec-env base to fetch`
    super(refused)
    this.name = 'BaseUnresolvedError'
    this.refused = refused
    this.pattern = pattern
    this.fallback = fallback
    this.offer = fallback
      ? { kind: 'satisfy', label: `Use ${fallback} as the base for now`, command: 'skitterspec spec-env base --use-fallback' }
      : null
  }
}

/**
 * Resolve the integration base branch (the branch specs fork from and land back
 * onto). Precedence:
 *   1. `config.baseBranch` — explicit override
 *   2. `config.baseBranchPattern` — the newest remote branch matching it, by
 *      committer date; no match takes a gap pin made under that same pattern
 *      (`env/basepin.js`), else throws `BaseUnresolvedError`
 *   3. `origin/HEAD` — the remote's default branch
 *   4. `main` if it exists locally
 *   5. `master` if it exists locally
 *   6. `main` — last-resort default
 *
 * `git(args)` runs a read-only git command and returns trimmed stdout, or `null`
 * on a non-zero exit / failure. It's injected so this stays pure and unit-testable
 * with no live git; the CLI supplies a real reader. (Note: `show-ref --quiet`
 * emits no stdout on success, so a non-null `''` still means "exists".)
 *
 * Step 2 reads remote-tracking refs and never the network, so it stays
 * synchronous for every caller, the main-guard hook included. Fetching is left
 * to the commands that already talk to the remote.
 */
function resolveBaseBranch(config, git, pin = (config && config.gapPin) || null) {
  const { base, refused } = describeBaseBranch(config, git, pin)
  if (refused) throw refused
  return base
}

/**
 * The same resolution as `resolveBaseBranch`, returned as data with HOW it was
 * found — `pin` · `pattern` · `gap-pin` · `origin-head` · `local` · `fallback`
 * — for the surfaces that report it. A pattern with no match comes back as
 * `{ base: null, how: 'pattern', refused }` rather than thrown, so a listing
 * can still say what it saw.
 *
 * `pin` is the gap pin as `readBasePin` returns it, or null. It defaults to
 * the one `loadEnvConfig` attached as `config.gapPin`, so callers need not
 * pass it; it is never read from disk here, so this stays pure. It is honoured only while the
 * pattern has NO match and only when it was made under this same pattern: a
 * match always wins, which is what makes the pin clear itself the moment the
 * next release branch is cut. `stalePin` says a pin was passed and a match
 * overrode it, so the caller can delete the file.
 */
function describeBaseBranch(config, git, pin = (config && config.gapPin) || null) {
  const explicit = config && typeof config.baseBranch === 'string' && config.baseBranch.trim()
  if (explicit) return { base: explicit, how: 'pin' }

  const pattern = config && typeof config.baseBranchPattern === 'string' && config.baseBranchPattern.trim()
  if (pattern) {
    try {
      const base = newestMatch(config, git, pattern)
      return pin ? { base, how: 'pattern', stalePin: true } : { base, how: 'pattern' }
    } catch (error) {
      if (!(error instanceof BaseUnresolvedError)) throw error
      if (pin && pin.pattern === pattern && pin.base) return { base: pin.base, how: 'gap-pin', pin }
      return { base: null, how: 'pattern', refused: new BaseUnresolvedError(pattern, gapFallback(config, git)) }
    }
  }

  const originHead = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (originHead) return { base: originHead.replace(/^origin\//, ''), how: 'origin-head' }

  for (const name of ['main', 'master']) {
    if (git(['show-ref', '--verify', '--quiet', `refs/heads/${name}`]) !== null) return { base: name, how: 'local' }
  }
  return { base: 'main', how: 'fallback' }
}

// The newest remote-tracking branch matching `pattern`, prefix stripped.
//
// WHAT WOULD FOOL THIS: an unfetched remote. A release candidate cut since the
// last fetch is invisible here, and no rc at all looks identical to "never
// fetched" — so an empty answer refuses rather than concluding anything, and
// names the verb that fetches. A stale-but-present answer is the older rc;
// `up` and `integrate` fetch before resolving so they never act on one.
function baseRemote(config) {
  return (config && config.land && typeof config.land.remote === 'string' && config.land.remote.trim()) || 'origin'
}

/**
 * The words that go beside the base wherever one is shown, when a gap pin
 * chose it — `no 20??/Q? branch on origin — pinned for the gap` — else null.
 * One function so the page, the review text and the plans cannot disagree.
 */
function gapNote(config, git) {
  const { how } = describeBaseBranch(config, git)
  if (how !== 'gap-pin') return null
  return `no ${config.baseBranchPattern.trim()} branch on ${baseRemote(config)} — pinned for the gap`
}

// The branch a gap pin would name: `baseBranchFallback`, else the remote's
// default branch. Null when neither can be read — and then no offer is made,
// because a guessed base is worse than a refusal.
//
// WHAT WOULD FOOL THIS: an unset `<remote>/HEAD`. A clone made with
// `git clone` has one, but a repo that added its remote by hand does not until
// `git remote set-head` runs, so a healthy repo can land here with no offer.
// That costs a plain refusal, never a wrong base.
function gapFallback(config, git) {
  const remote = baseRemote(config)
  const named = config && typeof config.baseBranchFallback === 'string' && config.baseBranchFallback.trim()
  if (named) {
    const exists =
      git(['show-ref', '--verify', '--quiet', `refs/remotes/${remote}/${named}`]) !== null ||
      git(['show-ref', '--verify', '--quiet', `refs/heads/${named}`]) !== null
    return exists ? named : null
  }
  const head = git(['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`])
  if (!head) return null
  return head.startsWith(`${remote}/`) ? head.slice(remote.length + 1) : head
}

function newestMatch(config, git, pattern) {
  const remote = baseRemote(config)
  const prefix = `refs/remotes/${remote}/`
  const out = git(['for-each-ref', '--sort=-committerdate', '--format=%(refname)', `${prefix}${pattern}`])
  const names = (out || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((ref) => ref.startsWith(prefix))
    .map((ref) => ref.slice(prefix.length))
    // `origin/HEAD` is a symref to the default branch, and a broad pattern
    // (`*`) would otherwise match it.
    .filter((name) => name && name !== 'HEAD')
  if (names.length === 0) throw new BaseUnresolvedError(pattern)
  return names[0]
}

/**
 * Resolve `dir` to the PROJECT FOLDER in the primary checkout — the primary root
 * (the parent of the shared git dir) joined with the project's prefix, which is
 * `''` when the project is the repo. From the primary checkout
 * `git rev-parse --git-common-dir` is `.git` (relative), so the root is `dir`;
 * from a linked worktree it's the absolute `<main>/.git`, so the root is
 * `<main>`. Anchoring every `spec-env` command here means they read the config
 * and registry identically whether run from `main` or a worktree.
 * `git(args)` returns trimmed stdout or `null` (not a repo) — injected for
 * testability; a `null` degrades to `dir` (today's behaviour). `env/project.js`
 * carries how the prefix is found; `{repo}` and the worktree layout resolve
 * against the root, which a loaded config carries (`attachProject`).
 */
function resolvePrimaryCheckout(dir, git) {
  return primaryAnchor(dir, git).dir
}

/**
 * The current branch of a checkout, or `null` when detached (or not a repo).
 * `git` is a reader bound to the target checkout — for the live-overlay guard the
 * CLI binds it to the primary checkout. (`symbolic-ref --short HEAD` exits
 * non-zero on a detached HEAD, which the reader maps to `null`.)
 */
function currentBranch(git) {
  return git(['symbolic-ref', '--short', 'HEAD'])
}

/**
 * The live-overlay guard: is the primary checkout on the integration base branch
 * (free) or on a feature branch (a spec is in control)? Returns
 * `{ onBase, branch, baseBranch }` — a structured result, never a throw, so each
 * caller phrases its own refusal. `git` must be bound to the primary checkout.
 * `onBase` is false on a detached HEAD (`branch === null`), which is not the base.
 */
function assertPrimaryOnMain(config, git) {
  const baseBranch = resolveBaseBranch(config, git)
  const branch = currentBranch(git)
  return { onBase: branch === baseBranch, branch, baseBranch }
}

/**
 * Resolve a spec argument to its identity + isolation coordinates.
 * Throws a clear Error when the spec folder can't be found.
 *
 * `opts.preferDirs` are checkout roots searched BEFORE `dir` — the checkout the
 * caller is standing in, so the spec's bucket and headers come from the branch
 * they are on rather than from the base branch's stale copy.
 * `opts.searchDirs` adds fallback checkout roots to look under (after `dir`) when
 * locating the spec folder.
 *
 * **Identity/coordinate tokens still expand against `dir`** (the primary
 * checkout) in every case — `{repo}`, the worktree path
 * and the registry are repo-level facts that must be identical from anywhere.
 * That is `bug-spec-env-cwd-anchor`'s fix and it is deliberately untouched here;
 * only which *file* is read moves.
 */
/**
 * Resolve a SPECLESS branch — `/no-spec` work — to the same shape `resolveSpec`
 * returns, minus every field that comes from a spec document.
 *
 * `bucket`, `path`, `stack` and `baseRef` are null rather than invented: there
 * is no document to read them from, and a plausible default would make a
 * consumer believe it had read one. `specless: true` is the flag every caller
 * branches on, so "is there a spec here?" is a field rather than an inference
 * from a missing `path`.
 *
 * The branch is `chore/{slug}` by default — `branch.pattern` already carries a
 * `{type}`, so nothing about branch naming is special-cased here. A recorded
 * entry may name its own `branch`, which wins: the record is what the worktree
 * was actually created against, and re-deriving it would go wrong the moment a
 * project changed its pattern under a standing branch.
 *
 * A `chore-foo` SPEC derives the same `chore/foo` branch as `/no-spec foo`
 * does, deliberately left colliding: both cannot exist at once, and git
 * refuses the second `worktree add -b` loudly rather than either lane
 * silently adopting the other's branch (spec feat-chore-kind-bug-bodies,
 * decision 9).
 *
 * Pure but for `repoInfo`, like `resolveSpec`.
 */
function resolveSpecless(name, dir, config, entry = {}) {
  const root = repoRootOf(dir, config)
  const { repo, repoSlug } = repoInfo(root)
  // AN AUTHORING RECORD RESOLVES AS THE SPEC IT WILL BE. `spec: true` marks a
  // record written by `up --docs` for a spec not written yet (the `/spec`
  // authoring lane), so type and slug come from the name's own prefix — the
  // branch and worktree it answers with MUST equal what the written spec will
  // later resolve to, or the confirm step lands in one tree and the documents
  // in another. A plain `/no-spec` record keeps the whole name as its slug,
  // byte-identical to before.
  const authored = entry && entry.spec === true
  const slug = authored ? splitPrefix(name).slug : name
  const tokens = { repo, repoSlug, slug }
  const spec = {
    folder: name,
    bucket: null,
    path: null,
    type: authored ? splitPrefix(name).type : (entry && entry.type) || 'chore',
    slug,
    stack: 'worktree',
    baseRef: null,
    baseVersion: null,
    specless: true,
    unwritten: authored,
  }
  const branch = (entry && entry.branch) || branchFor(spec, config)
  const worktreeRoot = expandTokens(config.worktree.root, tokens)
  const worktreeFolder = expandTokens(config.worktree.folderPattern, tokens)
  return {
    ...spec,
    repo,
    repoSlug,
    branch,
    worktreeRoot,
    worktreeFolder,
    worktreePath: path.resolve(root, worktreeRoot, worktreeFolder),
    projectPath: projectIn(path.resolve(root, worktreeRoot, worktreeFolder), prefixOf(config)),
    prefix: prefixOf(config),
  }
}

function resolveSpec(specArg, dir, config, opts = {}) {
  // Both are CHECKOUT ROOTS (worktrees, from `git worktree list` or the config's
  // layout); a spec lives in the project folder inside each one.
  const prefix = prefixOf(config)
  const searchDirs = (opts.searchDirs || []).map((d) => projectIn(d, prefix))
  const preferDirs = (opts.preferDirs || []).map((d) => projectIn(d, prefix))
  const found = findSpecFolder(specArg, dir, searchDirs, preferDirs)
  if (!found) {
    // A SPECLESS BRANCH, but only on the registry's word. `/no-spec` work has a
    // worktree and a branch and no spec document anywhere, so it can never be
    // found by looking under `specs/**` — and "not found there" is not evidence
    // of it, because a typo looks identical (`.claude/rules/negative-checks.md`
    // rule 1). The caller passes the registry's specless map, and being named in
    // it is the positive signal; without one, nothing changes and the error
    // below is thrown exactly as before.
    if (opts.specless && Object.prototype.hasOwnProperty.call(opts.specless, specArg)) {
      return resolveSpecless(specArg, dir, config, opts.specless[specArg])
    }
    // Name the roots we looked under: the usual cause is a spec that only exists
    // on its own branch, and the message should say where we didn't find it.
    // The code is what lets `up --docs` catch exactly this refusal and open the
    // authoring lane — matching on the message would make its wording API.
    const err = new Error(
      `spec not found under specs/**: ${specArg} ` +
        `(searched: ${[...preferDirs, dir, ...searchDirs].join(', ')})`,
    )
    err.code = 'SPEC_NOT_FOUND'
    throw err
  }

  const { type, slug } = splitPrefix(found.folder)
  // The repo's root, not the project folder: `{repo}` names the repo and the
  // worktree layout sits beside it (spec feat-subfolder-project, decision 4).
  const root = repoRootOf(dir, config)
  const { repo, repoSlug } = repoInfo(root)
  const tokens = { repo, repoSlug, slug }

  const legacyDockerStack = readLegacyDockerStack(found.path)
  // A hotfix forks its worktree from a release tag (its `Base version`) instead
  // of base HEAD; every other type resolves to baseRef:null (fork from HEAD).
  const baseVersion = type === 'hotfix' ? parseBaseVersion(readBaseVersionField(found.path)) : null
  const baseRef = baseVersion ? baseVersion.ref : null
  // `specless: false` is written out rather than left off, so every consumer
  // reads the same field on every resolution instead of treating `undefined` as
  // an answer.
  const spec = {
    folder: found.folder,
    bucket: found.bucket,
    path: found.path,
    type,
    slug,
    stack: 'worktree',
    legacyDockerStack,
    baseRef,
    baseVersion,
    specless: false,
  }
  // Only a project with products.json gains these, so a single-root project's
  // resolution (and its --json) is unchanged.
  if (found.product) {
    spec.product = found.product
    spec.code = found.code
    spec.specsDir = found.specsDir
  }
  const branch = branchFor(spec, config)

  const worktreeRoot = expandTokens(config.worktree.root, tokens)
  const worktreeFolder = expandTokens(config.worktree.folderPattern, tokens)
  const worktreePath = path.resolve(root, worktreeRoot, worktreeFolder)
  // Where the project sits inside the worktree — what a session stands in and
  // what project-scoped steps run in. The worktree itself when the prefix is ''.
  const projectPath = projectIn(worktreePath, prefixOf(config))

  return {
    ...spec,
    repo,
    repoSlug,
    branch,
    worktreeRoot,
    worktreeFolder,
    worktreePath,
    projectPath,
    // The project's folder within the repo, as a repo path ('' at the root) —
    // what turns a git path into a project path (env/project.js).
    prefix: prefixOf(config),
  }
}

/**
 * Every worktree git knows about, as absolute paths — the primary checkout
 * included, since `git worktree list` reports it as one.
 *
 * `git` is an injected reader, as everywhere else in this file: the caller owns
 * the child-process boundary, which is what keeps this module testable without
 * one.
 */
function liveWorktreePaths(git) {
  const out = git(['worktree', 'list', '--porcelain'])
  const paths = new Set()
  if (out == null) return paths
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      paths.add(path.resolve(line.slice('worktree '.length).trim()))
    }
  }
  return paths
}

// An in-progress spec lives on its *worktree branch*, not the primary checkout,
// so we must scan the worktrees too — otherwise a live spec's DB looks orphaned.
function collectSpecFolders(roots) {
  const folders = new Set()
  for (const root of roots) {
    let found
    try {
      found = listSpecFolders(root)
    } catch {
      // A malformed products.json in ONE checkout (a branch mid-edit) must not
      // take down a listing over every checkout; that checkout adds nothing.
      continue
    }
    for (const f of found) folders.add(f.folder)
  }
  return folders
}

/**
 * Resolve every spec folder (found in the primary checkout OR any worktree) to
 * `{ folder, slug, worktreePath }`. `searchDirs` lets `resolveSpec` locate a
 * spec that was authored on its branch and never committed to the primary
 * checkout.
 */
function allSpecs(dir, config, worktreePaths, specless = {}) {
  const searchDirs = [...worktreePaths]
  const specs = []
  const projects = searchDirs.map((d) => projectIn(d, prefixOf(config)))
  for (const folder of collectSpecFolders([dir, ...projects])) {
    try {
      const spec = resolveSpec(folder, dir, config, { searchDirs })
      specs.push({
        folder: spec.folder,
        slug: spec.slug,
        worktreePath: spec.worktreePath,
        projectPath: spec.projectPath,
        specless: false,
      })
    } catch {
      // Unresolvable folder (not a real spec) — skip.
    }
  }
  // SPECLESS BRANCHES ARE LISTED TOO, and they have to be added here rather than
  // found: `collectSpecFolders` scans `specs/**`, where by definition they are
  // not. Leaving them out is what would make a `/no-spec` worktree invisible to
  // `status` and to every bare resolution — the outcome decision 7 rejected for
  // a plain git branch, arrived at by omission instead.
  //
  // A FOLDER SHADOWS ITS OWN RECORD. An authoring record (`up --docs` on an
  // unwritten spec) shares its name with the folder `/spec` then writes, and
  // once that folder exists it is the answer — listing the record beside it
  // would show one spec twice.
  const collected = new Set(specs.map((s) => s.folder))
  for (const name of Object.keys(specless).sort()) {
    if (collected.has(name)) continue
    const spec = resolveSpecless(name, dir, config, specless[name])
    specs.push({
      folder: spec.folder,
      slug: spec.slug,
      worktreePath: spec.worktreePath,
      projectPath: spec.projectPath,
      specless: true,
    })
  }
  return specs
}

module.exports = {
  BUCKETS,
  resolveSpec,
  resolveSpecless,
  liveWorktreePaths,
  collectSpecFolders,
  allSpecs,
  resolveBaseBranch,
  describeBaseBranch,
  gapFallback,
  gapNote,
  baseRemote,
  BaseUnresolvedError,
  resolvePrimaryCheckout,
  currentBranch,
  assertPrimaryOnMain,
  branchFor,
  splitPrefix,
  isEpic,
  repoInfo,
  expandTokens,
  findSpecFolder,
  readPhases,
  phaseIsDone,
  phaseStepsOpen,
  phaseIsCancelled,
  phaseIsStarted,
  parsePhase,
  readOverview,
  readTicket,
  readFrontmatterField,
  readLegacyDockerStack,
  readBaseVersionField,
  parseBaseVersion,
}
