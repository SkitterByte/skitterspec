'use strict'

/**
 * `spec-env review serve` — every spec's diff on one local HTTP server,
 * **rendered per request**.
 *
 * The page-on-disk path (`spec-env review <spec>`) writes a photograph of one
 * moment: true when it was taken, and overwritten by the next render. A served
 * page cannot be out of date, because there is no artefact between the git
 * objects and the response. That is the whole reason this exists, and it is why
 * no HTML is read from or written to `.spec-env/reviews/` — the file path and
 * the served path are two answers to the same question, and keeping the
 * artefacts independent is what stops one quietly becoming the other's cache.
 *
 * THE SIDECARS ARE A DIFFERENT MATTER, and this once over-applied the rule
 * above to them. Notes, the gate and the pending store are the REVIEW'S state,
 * not the page's: they belong to whoever is reading, and a reader on a phone is
 * reading this page. So they are read here (and, for a pass arriving, written)
 * — which is what makes a refresh keep your accepts and the history line say
 * what happened. What is never read here is a rendered page.
 *
 * Dependency-free, in the shape of `proxy.js`: pure functions for routing and
 * the index, an injectable render callback, and a `require.main` entry point so
 * the CLI can supervise it as a detached process exactly as it supervises the
 * proxy.
 */

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const { pageHeadFor, runIndexFor, snapshotPath, stateDirOf } = require('./runpage.js')
const { applyModeSwitch, readRun, readUserDefault, resolveRun, parseRunHeader } = require('./run.js')
const {
  liveWorktreePaths,
  allSpecs,
  resolveSpec,
  resolveBaseBranch,
  gapNote,
  isEpic,
} = require('./resolve.js')
const { epicTree, worktreeOverview, epicsInFlight, memberReaders, epicAnswer } = require('./epicread.js')
const { specBranchDocs } = require('./specbranches.js')
const { renderEpicPage } = require('./epicpage.js')
const { readRegistry } = require('./registry.js')
const { loadEnvConfig } = require('./config.js')
const { primaryAnchor, attachProject, projectName, repoRootOf, prefixOf, fromRepoPath, toRepoPath } = require('./project.js')
const { specDocsIn, classifyDirtyTree, dirtyPaths, treeReader } = require('./classify.js')
const { liveStateFor } = require('./live.js')
const { preferRemoteBase } = require('./host.js')
const { redeemGrant, grantAllows, grantCookie, PARAM: grantParam } = require('./grant.js')
const { ROUTE: TADA_ROUTE, renderServedTada } = require('../tada/serve.js')
const {
  rawGitReader,
  collectReview,
  renderReviewPage,
  renderReviewBlock,
  reviewOutPath,
  validateNotesBlob,
  pageEnvelope,
  readPending,
  passState: readPassState,
  writePending,
  addPending,
  readNotes,
  readGate,
  readRenderRecord,
  DEFAULT_BUTTON_SET,
} = require('./review.js')

/**
 * A random path prefix, minted only when binding beyond loopback.
 *
 * An unguessable path is the whole guard: bound to 0.0.0.0 the server is
 * reachable by anything on the network, and a diff of unreleased work is not
 * something to hand to whoever else is on the coffee-shop wifi. 48 bits from
 * `crypto` — not `Math.random`, which is seeded predictably enough to enumerate.
 */
function mintToken() {
  return crypto.randomBytes(6).toString('hex')
}

/**
 * Parse a request URL into what to serve. PURE — no git, no fs, no server.
 *
 * With a token, every path must carry it as the first segment. A wrong or
 * missing token is `notfound`, never a redirect: a redirect would confirm the
 * server is here to anybody probing ports, which is the one thing the token is
 * bought to prevent.
 */
function routeFor(url, { token = null } = {}) {
  const [rawPath, rawQuery] = String(url || '/').split('?')
  const query = new URLSearchParams(rawQuery || '')
  let segments = rawPath.split('/').filter(Boolean).map(decodeURIComponent)

  if (token) {
    if (segments[0] !== token) return { kind: 'notfound' }
    segments = segments.slice(1)
  }

  if (segments.length === 0) return { kind: 'index' }
  // The login (feat-hub-easy-access): the one route a device that is out may use.
  if (segments.length === 1 && segments[0] === '_login') return { kind: 'login', next: query.get('next') || '' }
  // AN AUTONOMOUS RUN'S PAGES (feat-autonomous-run): `<spec>/run` is the run
  // index, `<spec>/phase-<n>` a kept phase page. Both are reads; anything else
  // two segments deep is not a page.
  if (segments.length === 2) {
    if (segments[1] === 'run') return { kind: 'run', spec: segments[0] }
    // THE ANSWER ROUTE (feat-spec-page-questions): POST-only, admitted by the
    // token in the path as a pass is. A GET here is not a page.
    if (segments[1] === 'answer') return { kind: 'answer', spec: segments[0] }
    // THE STEP ROUTE (phase 5): a result, a Done or a Passed from the Steps
    // tab. POST-only, admitted by the token like the answer route.
    if (segments[1] === 'step') return { kind: 'step', spec: segments[0] }
    // THE REPLY ROUTE (feat-hub-thread): the thread's one reply box. A chip,
    // a note or both, for the turn's current item. POST-only, like the two
    // above, and routed by the engine to the store that item answers into.
    if (segments[1] === 'reply') return { kind: 'reply', spec: segments[0] }
    if (segments[1] === 'attach') return { kind: 'attach', spec: segments[0] }
    // THE CONTROL ROUTE (feat-hub-run-controls): Pause, Stop and Resume from
    // the reply box. POST-only, and NOT one a link grant admits: like the
    // run-mode toggle, it changes how a run behaves.
    if (segments[1] === 'control') return { kind: 'control', spec: segments[0] }
    // THE TURN (feat-turn-engine): the agent's ordered list, read as JSON by
    // the spec page and the hub. A read; a POST here is not a route.
    if (segments[1] === 'turn') return { kind: 'turn', spec: segments[0] }
    // THE SPEC'S EVENTS (feat-hub-live-updates): a stream that says when
    // this spec's page changed, so the page re-reads itself. A read.
    if (segments[1] === 'events') return { kind: 'events', spec: segments[0] }
    const m = /^phase-(\d+)$/.exec(segments[1])
    if (m) return { kind: 'snapshot', spec: segments[0], phase: Number(m[1]) }
    return { kind: 'notfound' }
  }
  // THE RUN PAGE'S TOGGLE (feat-spec-auto-command): a POST-only address under
  // the run index. A GET here is not a page, and says so like any unknown path.
  if (segments.length === 3 && segments[1] === 'run' && segments[2] === 'mode') return { kind: 'runmode', spec: segments[0] }
  // A SCREENSHOT (feat-hub-thread phase 5): POST `<spec>/attach` stores one
  // image sent with a reply; GET `<spec>/attach/<id>` reads it back, as an
  // image and nothing else.
  if (segments.length === 3 && segments[1] === 'attach') return { kind: 'attachment', spec: segments[0], id: segments[2] }
  // THE DOC ROUTE (phase 6): one of the spec's own files on its Spec tab, by
  // NAME. A name with a slash, a leading dot or no `.md` is not a page; the
  // page itself then opens only a name the spec's folder lists.
  if (segments.length === 3 && segments[1] === 'doc') {
    return /^[A-Za-z0-9][\w.-]*\.md$/.test(segments[2]) ? { kind: 'spec', spec: segments[0], branch: false, tab: 'spec', doc: segments[2] } : { kind: 'notfound' }
  }
  if (segments.length > 1) return { kind: 'notfound' }
  // The ta-da page: a window, not a spec. Its query is the window and passed
  // through whole, to be read — and refused if unreadable — by `tada/serve.js`.
  if (segments[0] === TADA_ROUTE) return { kind: 'tada', search: rawQuery || '' }

  // `?pass=<code>` asks what became of ONE pass, and it is checked BEFORE
  // `?branch` because it is not a view of the diff at all — it is the page
  // finding out whether the verdict it sent was picked up. Deliberately only
  // ever one code wide: a route that listed what is waiting would hand a
  // prober exactly what the six digits are bought to withhold, and the POST
  // route was kept from being that oracle for the same reason.
  const pass = query.get('pass')
  if (pass !== null) return { kind: 'pass', spec: segments[0], code: pass }

  // `?branch` and `?branch=1` both mean the whole-spec view; `?branch=0` does
  // not, so a link can turn it off as well as on.
  const raw = query.get('branch')
  const branch = raw !== null && raw !== '0' && raw !== 'false'
  // `?tab=` picks the spec page's tab; anything unknown falls back to the
  // default in `pickTab`, so it is passed through as read.
  const tab = query.get('tab')
  // `&step=5.2` names one step on the Steps tab (phase 5); it rides only with a tab.
  const step = query.get('step')
  if (tab === null) return { kind: 'spec', spec: segments[0], branch }
  // `&err=<id>` is a refused form post's message, kept by the server (above).
  const err = /^[0-9a-f]{8}$/.test(query.get('err') || '') ? { err: query.get('err') } : {}
  return step === null ? { kind: 'spec', spec: segments[0], branch, tab, ...err } : { kind: 'spec', spec: segments[0], branch, tab, step, ...err }
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )
}

/**
 * The index page. PURE — takes already-resolved entries and returns HTML.
 *
 * Deliberately plain: the diff page is the designed surface, and this is a
 * doorway. It carries the same theme handling as the page template (a light
 * palette on bare `:root`, redefined under `prefers-color-scheme`) so the two
 * do not disagree when opened side by side.
 */
function renderIndex(entries, { token = null, epics = [], project = null } = {}) {
  const prefix = token ? `/${token}` : ''
  // The heading and tab name the project, so two servers' indexes open side by
  // side can be told apart. No name — cannot tell — reads as it always did.
  const heading = project ? `${escapeHtml(project)} · spec diffs` : 'spec diffs'
  // Epics with a member in flight, each a doorway to its epic page. Listed
  // above the diffs because an epic page is where a reader running several
  // members starts; absent entirely on a repo with no epic in flight.
  const epicList = epics.length
    ? `<h2>epics</h2>\n<ul>\n${epics
        .map((e) => `<li><a href="${prefix}/${encodeURIComponent(e)}">${escapeHtml(e)}</a><span class="b">what to run next, per member</span></li>`)
        .join('\n')}\n</ul>\n<h2>diffs</h2>`
    : ''
  const rows = entries
    .map((e) => {
      const t = e.totals || { files: 0, additions: 0, deletions: 0 }
      return (
        `<li><a href="${prefix}/${encodeURIComponent(e.folder)}">${escapeHtml(e.folder)}</a>` +
        `<span class="b">${escapeHtml(e.branch || '')}</span>` +
        `<span class="n">${t.files} file${t.files === 1 ? '' : 's'}</span>` +
        `<span class="a">+${t.additions}</span><span class="d">-${t.deletions}</span>` +
        `<a class="w" href="${prefix}/${encodeURIComponent(e.folder)}?branch=1">whole spec</a></li>`
      )
    })
    .join('\n')

  // An empty list is an ordinary state — no spec has a worktree yet — and says
  // so rather than rendering a bare page that reads as a failure.
  const body = entries.length
    ? `<ul>\n${rows}\n</ul>`
    : '<p class="empty">No spec has a worktree. Run <code>/spec-start &lt;name&gt;</code> to provision one.</p>'

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading}</title>
<style>
:root { --bg:#fff; --fg:#1a1a1a; --dim:#6b6b6b; --line:#e3e3e3; --add:#0a7b34; --del:#b3261e; --link:#0b5fbd }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { --bg:#16181c; --fg:#e6e6e6; --dim:#9a9a9a; --line:#2c2f36; --add:#4ec97a; --del:#ff7b72; --link:#7cb7ff }
}
* { box-sizing:border-box }
body { margin:0; padding:2rem 1.25rem; background:var(--bg); color:var(--fg);
  font:15px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif }
main { max-width:52rem; margin:0 auto }
h1 { font-size:1.1rem; margin:0 0 1.25rem; font-weight:600 }
h2 { font-size:.9rem; margin:1.25rem 0 .25rem; font-weight:600; color:var(--dim) }
ul { list-style:none; margin:0; padding:0 }
li { display:flex; flex-wrap:wrap; gap:.75rem; align-items:baseline;
  padding:.7rem 0; border-top:1px solid var(--line) }
a { color:var(--link); text-decoration:none; font-weight:600 }
a:hover { text-decoration:underline }
.b { color:var(--dim); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:.85em }
.n { color:var(--dim); margin-left:auto }
.a { color:var(--add) } .d { color:var(--del) }
.w { font-weight:400; font-size:.85em }
.empty { color:var(--dim) }
code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace }
</style>
</head>
<body>
<main>
<h1>${heading}</h1>
${epicList}
${body}
</main>
</body>
</html>
`
}

/**
 * WHICH VIEW A SPEC GETS, decided in one place so every route agrees.
 *
 * `worktree` — it has one, so the page is its branch's diff, exactly as before.
 * `docs` — it has none, so the page is its own uncommitted documents read from
 *   the checkout this server is anchored to. That is the authoring page
 *   `spec-env review --docs` writes, and this is what lets it be SERVED: a
 *   `file://` page has no server to POST to, so without this the authoring page
 *   exists and its verdict buttons have nowhere to go.
 * `null` — neither: no worktree and nothing uncommitted of its own, which is
 *   the ordinary state of most of `specs/` and a 404 rather than an error.
 *
 * WHAT WOULD FOOL A WORKTREE-ONLY VERSION of this — which is what shipped, and
 * what 404'd a page rendered minutes earlier: an authoring page belongs to a
 * spec with no worktree BY DEFINITION, so gating the route on a worktree
 * excludes precisely the specs the docs view exists for.
 */
/**
 * Is this worktree a spec being WRITTEN rather than built?
 *
 * Returns the owned document paths when it is, and null for every other
 * answer — including the ones we cannot work out. Never throws: a page is a
 * convenience and a git that will not read is not evidence of anything.
 */
/**
 * Project bookkeeping, as opposed to somebody's unfinished work.
 *
 * `specs/.core/` holds the project's own configuration and whatever a tracker
 * provider writes beside it — a push snapshot, most often. None of it is a
 * spec's documents and none of it is code, so finding it in an authoring tree
 * says nothing about whether a spec is being written there.
 *
 * WHAT WOULD FOOL A WIDER VERSION OF THIS: anything outside `specs/`. A source
 * file in the tree IS evidence that the tree is being used for something else,
 * and that answer must stay unchanged — see the stays-silent test.
 */
//
// `p` is a repo path; the project's `specs/.core/` is under its prefix.
function isProjectBookkeeping(p, prefix = '') {
  const rel = fromRepoPath(String(p), prefix)
  return rel !== null && rel.startsWith('specs/.core/')
}

function docsWorktree(wt, spec, config) {
  if (!spec || spec.bucket !== 'backlog') return null
  const paths = dirtyPaths(trimmedGitReader(wt))
  // Cannot tell — not "no documents".
  if (paths === null) return null
  // An epic's members, written beside it in this same tree, are its documents.
  const { owned, foreign } = classifyDirtyTree(spec, paths, config, { readFile: treeReader(wt) })
  // A TRACKER SNAPSHOT IS NOT SOMEBODY ELSE'S WORK, and requiring a
  // foreign-free tree cost the whole page for the commonest authoring tree
  // there is. The linking push writes `specs/.core/linear-base/<ID>.base.json`
  // into this tree moments before the page is opened, and a project that never
  // declared it in `spec.companionPaths` — which is the default — has one
  // foreign path by construction. The view fell through to `worktree`, where
  // every `specs/**` path is bookkeeping: seven files changed, seven folded
  // away, nothing on screen.
  //
  // What the foreign test is actually for survives untouched: real work sitting
  // in the tree still disqualifies it, because that is a tree being used for
  // something other than writing this spec.
  //
  // THE RENDERED FILE SET DOES NOT WIDEN WITH IT. The page still shows `owned`,
  // which is what `--docs` showed from the CLI — a served page that listed a
  // file the run's own report did not would be a different page from the one
  // the reader was told about.
  const intruders = foreign.filter((p) => !isProjectBookkeeping(p, prefixOf(config)))
  if (!owned.length || intruders.length) return null
  return { owned }
}

function viewFor(dir, config, spec, git, { fallback = false } = {}) {
  if (!spec) return null
  // Every tree a view names is a git ROOT, so the reader bound to it prints
  // root-relative paths and takes root-relative pathspecs. `dir` is the project
  // folder, which is the root unless the project sits in a subfolder.
  const root = repoRootOf(dir, config)
  // LIVE COMES FIRST, because while a spec is live its worktree still exists —
  // detached — and would win the check below while holding none of the work.
  // `live take` checks the branch out HERE, and a fix made while live is made
  // here too, so this checkout is the tree that answers.
  if (spec.branch && headBranchOf(git) === spec.branch) return { kind: 'live', tree: root }
  const wt = spec.worktreePath
  if (wt && wt !== dir && fs.existsSync(wt)) {
    // A DOCS WORKTREE IS NOT A CODE WORKTREE, and this used to be unreachable.
    //
    // `/spec` once wrote into the primary checkout, so a backlog spec had no
    // worktree at all and fell through to the docs branch below. It now
    // provisions the spec's own `--docs` worktree and writes there — so this
    // check began winning for exactly the specs the docs branch exists to
    // serve, and their pages were served the COMMITTING set. A reader pressed
    // `Commit & Continue` on a backlog spec that has no phase to continue.
    //
    // Asked as a POSITIVE SIGNAL and never as "no code yet"
    // (`.claude/rules/negative-checks.md` rule 1), and it takes BOTH halves:
    //
    //   - the spec is in the BACKLOG, which is what `authoring` means. Without
    //     this, the window right after `/spec-start` — where the `git mv` and
    //     the header edit are uncommitted and no phase code exists yet — reads
    //     as documents-only and would offer `Commit & Start` for a spec
    //     already in flight.
    //   - the worktree holds NOTHING BUT this spec's own documents. Without
    //     this, a backlog spec whose tree had been used for anything else
    //     would have that work rendered under an authoring verdict.
    //
    // Anything else is the ordinary worktree view, including every cannot-tell:
    // an unresolvable bucket, a git that will not read, an empty tree.
    const docs = docsWorktree(wt, spec, config)
    if (docs) return { kind: 'docs', tree: wt, owned: docs.owned }
    return { kind: 'worktree', tree: wt }
  }
  const found = specDocsIn(root, spec, config, trimmedGitReader(root))
  // `error` is cannot-tell — not a page, and not an error page either (rule 4:
  // the harmless branch).
  if (found.error) return null
  if (!found.empty) return { kind: 'docs', tree: found.tree, owned: found.owned }

  // NOTHING UNCOMMITTED IS NOT NOTHING TO SHOW, on this route. A `--docs` page
  // renders a spec's uncommitted documents, so HONOURING THE VERDICT PRESSED ON
  // IT is what removes them: the reader presses `Commit`, the agent commits, and
  // a reload 404s. The link was valid, the server was up and the network was
  // fine — the page had been deliberately destroyed by the thing it asked for.
  //
  // So fall back to what the spec now IS, which mirrors the phase page's
  // clean-tree fallback for the same reason: the page is rendered before the
  // commit and read after it.
  //
  // ONLY FOR A NAMED PAGE, never for the index. The two routes ask different
  // questions: the index is a menu of what AWAITS review, and every completed
  // spec in the repo falling back would fill it with dozens of finished ones —
  // the doorway would be wrong about a healthy repo, which is the reason it
  // omits them in the first place. A direct request is someone opening an
  // address they were given, and that has to keep resolving.
  if (!fallback) return null
  const committed = committedDocsFor(root, config, spec)
  if (!committed) return null
  return { kind: 'docs-committed', tree: root, owned: committed }
}

/**
 * The spec's committed document paths at `HEAD`, or null when it has none.
 *
 * KEPT ONLY WHERE IT FINDS SOMETHING, exactly as the branch fallback is: a name
 * that is no spec at all must stay a 404 rather than render an empty page with
 * a commit button on it.
 */
function committedDocsFor(root, config, spec) {
  const git = trimmedGitReader(root)
  const specs = require('../products.js').rootsOf(config).map((r) => toRepoPath(`${r.dir}/*/${spec.folder}/*`, prefixOf(config)))
  const out = git(['ls-files', '--', ...specs])
  if (out == null) return null
  const paths = String(out)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  return paths.length ? paths : null
}

/**
 * The tier rows the PAGE needs, from config alone.
 *
 * DELIBERATELY NOT `reviewTierStack`. That stack answers "where can this be
 * read", which needs the server's bind and the machine's addresses. The page needs only the half it can act on: which tiers are
 * OFF, so it can offer the press that turns one on. An `off` tier has no URL by
 * definition, so none of that machinery is required — and an `on` tier
 * contributes nothing here, because the reader is standing on one of them.
 */
function pageTiers(config) {
  const r = (config && config.review) || {}
  return [
    // `remote` is the tailnet on this same switch, so `network` speaks for it.
    { tier: 'network', off: !r.allowNetwork },
  ]
}

/**
 * The branch name a git reader's checkout is on, or null.
 *
 * NULL FOR A DETACHED HEAD, which `rev-parse --abbrev-ref` spells `HEAD` — a
 * name no branch has, and one that must never compare equal to a spec's.
 * Returning it verbatim would make a detached checkout look like a spec called
 * `HEAD`; the cannot-tell answer is null (`.claude/rules/negative-checks.md`).
 */
function headBranchOf(git) {
  const out = git ? git(['rev-parse', '--abbrev-ref', 'HEAD']) : null
  if (out == null) return null
  const name = String(out).trim()
  return name && name !== 'HEAD' ? name : null
}

// `specDocsIn` wants a reader that TRIMS, because it compares whole paths.
function trimmedGitReader(treePath) {
  const git = rawGitReader(treePath)
  return (argv) => {
    const out = git(argv)
    return out == null ? null : String(out).trim()
  }
}

/**
 * Resolve the specs worth listing: every spec this server can render a page for.
 *
 * A spec with neither a worktree nor uncommitted documents of its own is
 * OMITTED, not listed as an error — that is the ordinary state of most of
 * `specs/`, and a doorway listing them as failures would be wrong about a
 * healthy repo.
 *
 * IT INCLUDES WORKTREE-LESS SPECS NOW, and both halves are needed together: a
 * page that serves but is absent from the index is a page nobody finds.
 */
function servableSpecs(dir, config, git, specless = {}) {
  const worktreePaths = liveWorktreePaths(git)
  // `allSpecs` scans `specs/**`, where a specless branch is by definition not —
  // so it takes the registry's map and adds them. Defaulted to empty, because
  // every caller that has no concept of them should behave exactly as before.
  return allSpecs(dir, config, worktreePaths, specless)
    .filter((s) => Boolean(viewFor(dir, config, s, git)))
    .sort((a, b) => a.folder.localeCompare(b.folder))
}

/**
 * Render one spec's page, now. Returns null when the spec has no worktree —
 * there is nothing to diff, and that is a 404 rather than an error page.
 *
 * `mode`/`ref` follow the same rules the CLI applies, including the clean-tree
 * fallback: a committed phase shows the branch range rather than an empty page.
 */
/**
 * Take a review pass for one spec and put it in the holding area. Returns the
 * code that claims it, or an error to relay verbatim.
 *
 * IT WRITES ONE FILE, and it is not the review. Everything a POST can reach is
 * the pending store; the sidecar the review actually reads is only ever written
 * by a claim, which needs a person to read six digits off the screen. That is
 * the whole containment, and it is why this endpoint can be open to the network
 * at all.
 *
 * The `render` field keys superseding: a second pass from the same page render
 * replaces the first unclaimed one, so the code on the screen is always the
 * pass on the screen. It comes from the blob's own `generatedAt`, which the
 * page mints per render — absent, the pass simply never supersedes anything,
 * which is the harmless direction.
 */
function receivePass(dir, config, spec, blob) {
  // A VIEW, NOT A WORKTREE. The pending store lives in the checkout this server
  // is anchored to, so accepting a pass needs no worktree — and requiring one
  // rejected every verdict sent from an authoring page, which is the one page
  // whose spec never has a worktree.
  // `fallback: true` so the POST follows the PAGE. A reader who reloads a
  // committed docs page gets buttons; rejecting what they press would be the
  // failure this whole area keeps producing — a control that appears to do
  // nothing. Whether the verdict is worth acting on is the routing's call.
  if (!spec || !viewFor(dir, config, spec, rawGitReader(dir), { fallback: true })) return null
  let parsed
  try {
    parsed = validateNotesBlob(blob, spec.folder)
  } catch (err) {
    // The engine's own message, relayed rather than paraphrased — it names the
    // entry that was wrong, so there is nothing for the reader to guess.
    return { error: err.message }
  }
  const early = turnRefusal(dir, spec, { kind: 'review' })
  if (early) return { error: early }
  const out = reviewOutPath(dir, spec.folder, null)
  const read = readPending(out, spec.folder)
  if (read.corrupt) {
    // Refuse rather than write over passes we could not read. Same rule the
    // notes sidecar follows, for the same reason: what is in there is someone's
    // work and overwriting it is unrecoverable.
    return { error: 'the pending store is not readable JSON — move it aside' }
  }
  // A PAGE OLDER THAN THE VERDICT (bug-review-press-after-verdict). The
  // review this page shows was already decided, from another surface (the
  // thread's reply box) and claimed after this page was rendered. A pass
  // minted now has nobody to claim it, so it sat waiting for good and the
  // page spun, then said it was still waiting. Answer what became of the
  // review instead. Only a render time that parses, and a logged decision at
  // or after it, count: an older page with no timestamp, or a store that
  // cannot be read, is taken as ever (`.claude/rules/negative-checks.md`).
  const renderedAt = blob && typeof blob.generatedAt === 'string' ? Date.parse(blob.generatedAt) : NaN
  if (!Number.isNaN(renderedAt)) {
    const stored = readNotes(out, spec.folder)
    const decisions = !stored.corrupt && Array.isArray(stored.notes.decisions) ? stored.notes.decisions : []
    const after = decisions.filter((d) => d && Date.parse(d.at) >= renderedAt)
    if (after.length) {
      const last = after[after.length - 1]
      return { code: null, state: 'decided', verdict: last.verdict || null, accepted: parsed.accepted.length, comments: parsed.comments.length }
    }
  }
  const added = addPending(read.pending, {
    blob,
    at: new Date().toISOString(),
    render: blob && blob.generatedAt ? String(blob.generatedAt) : null,
    passId: parsed.passId,
  })
  // A REPEAT WRITES NOTHING (feat-hub-relay-ready). The press is already held,
  // or already claimed or replaced, and answering with what became of it is the
  // whole reply: the first delivery's code, or `spent` with no code to read out.
  if (added.repeat === 'spent') return { code: null, state: 'spent', accepted: parsed.accepted.length, comments: parsed.comments.length }
  if (!added.repeat) {
    writePending(out, added.pending)
    logReply(out, spec, { kind: 'review' }, {
      chip: parsed.verdict ? require('./specpage.js').verdictWord(parsed.verdict) : null,
      note: generalNote(parsed.comments),
      code: added.code,
      fallback: { id: 'review', type: 'review', title: parsed.phase ? `Phase ${parsed.phase}` : 'The review' },
    })
  }
  return { code: added.code, ...(added.repeat ? { state: 'waiting' } : {}), accepted: parsed.accepted.length, comments: parsed.comments.length }
}

/**
 * Why an answer from a page or the hub may not land yet, or null
 * (feat-turn-engine decision 4). Only an item the posted turn holds as later
 * is refused; no turn, or one that cannot be read, refuses nothing. An
 * unreadable turn is cannot-tell, and refusing on it would block every answer
 * over a file nobody can see (`.claude/rules/negative-checks.md` rule 4).
 */
function turnRefusal(dir, spec, target) {
  const turn = require('./turn.js')
  const read = turn.readTurn(reviewOutPath(dir, spec.folder, null), spec.folder)
  if (read.corrupt || !read.store) return null
  return turn.orderRefusal(read.store, target)
}

/**
 * The thread's copy of a reply (feat-hub-thread decision 2): which item it
 * answered, the chip, the note. The item is the posted turn's when the turn
 * holds one this answer lands on, else `fallback`. Never throws and never
 * fails the answer: the store write already happened.
 */
/**
 * Keep pasted output whole under `<spec>.attachments/<id>.txt`, and return
 * what the thread shows of it: `{ lines, text, file }`. Never throws: output
 * that could not be written is still in the steps store and the thread.
 */
function keepOutput(out, id, text) {
  const body = String(text).replace(/\r\n?/g, '\n')
  const lines = body.split('\n').length
  let file = null
  try {
    const d = out.replace(/\.html$/, '') + '.attachments'
    fs.mkdirSync(d, { recursive: true })
    const name = `${String(id).replace(/[^A-Za-z0-9_-]/g, '')}.txt`
    fs.writeFileSync(path.join(d, name), body)
    file = name
  } catch {}
  return { lines, text: body, file }
}

function logReply(out, spec, target, { chip = null, note = null, output = null, image = null, code = null, fallback = null } = {}) {
  try {
    const t = require('./turn.js')
    const read = t.readTurn(out, spec.folder)
    const hit = read.store && !read.corrupt && Array.isArray(read.store.items) ? read.store.items.find((i) => t.targetsItem(i, target)) : null
    const item = hit ? { id: hit.id, type: hit.type, title: hit.title } : fallback
    require('./thread.js').appendThread(out, { kind: 'reply', at: new Date().toISOString(), item, chip, note, output, image, code, via: 'page' })
  } catch {}
}

// A verdict's general note: the comments a pass carries on no file.
function generalNote(comments) {
  const notes = (comments || []).filter((c) => c && c.file === '(review)' && typeof c.note === 'string').map((c) => c.note.trim()).filter(Boolean)
  return notes.length ? notes.join('\n\n') : null
}

/**
 * The verdicts a review item offers as chips, by the page's button set
 * (feat-hub-thread). The same table the diff page keeps, less `discuss`,
 * which is a note sent with no chip. Never throws: a set that cannot be read
 * is the committing set, which is what the diff page falls back to as well.
 */
function verdictSetFor(dir, config, spec) {
  try {
    const view = viewFor(dir, config, spec, rawGitReader(dir), { fallback: true })
    return buttonsForView(view ? view.kind : null, spec, recordedButtons(dir, spec))
  } catch {
    return DEFAULT_BUTTON_SET
  }
}

/**
 * When each reply was picked up, by its code (feat-hub-thread decision 4):
 * a question answer's `claimedAt`, a step entry's, the verdict decision that
 * carries a pass's code, a wait that woke on a code, an inbox message's
 * delivery mark. A store that will not read adds nothing, so its replies stay
 * at Sent: never "read" on a guess. Never throws.
 */
function pickedFor(out, spec, { stateDir = null, sessions = [] } = {}) {
  const picked = new Map()
  const put = (code, at) => {
    if (code !== null && code !== undefined && at) picked.set(String(code), at)
  }
  try {
    const q = require('./ask.js').readQuestions(out, spec.folder)
    if (!q.corrupt) for (const x of q.store.questions || []) if (x.answer) put(x.answer.code, x.answer.claimedAt)
  } catch {}
  try {
    const st = require('./steps.js').readSteps(out, spec.folder)
    if (!st.corrupt) for (const e of st.store.entries || []) put(e.id, e.claimedAt)
  } catch {}
  try {
    const n = readNotes(out, spec.folder)
    if (!n.corrupt) for (const d of n.notes.decisions || []) if (d) put(d.code, d.at)
  } catch {}
  try {
    for (const [code, at] of require('./turn.js').readWaits(out).woke) if (!picked.has(code)) put(code, at || 'unknown')
  } catch {}
  try {
    const { listMessages } = require('../hub/inbox.js')
    for (const session of new Set(sessions.filter(Boolean))) for (const m of listMessages(stateDir, session)) put(m.id, m.deliveredAt)
  } catch {}
  return picked
}

const REPLY_PASS_ID = /^[A-Za-z0-9._:-]{1,120}$/

/**
 * One reply from the thread's reply box (feat-hub-thread decision 3): a chip,
 * a note or both, for the turn's CURRENT item, routed to the store that item
 * answers into. `{ error }` when it cannot land, null (a 404) for a spec this
 * server cannot resolve.
 *
 * THE ITEM THE PAGE WAS DRAWN FOR MUST STILL BE CURRENT. A reply carries the
 * item's id, and one that names another item is refused rather than applied
 * to whatever is current now: the reader chose a chip for the question they
 * saw.
 */
function receiveReply(dir, config, spec, body) {
  if (!spec) return null
  const t = require('./turn.js')
  const page = require('./specpage.js')
  const out = reviewOutPath(dir, spec.folder, null)
  const read = t.readTurn(out, spec.folder)
  if (read.corrupt) return { error: 'the turn is not readable JSON, so nothing was sent' }
  const cur = read.store ? t.currentItem(read.store) : null
  const b = body && typeof body === 'object' ? body : {}
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  // A QUEUED MESSAGE (phase 2): the box while the agent has your answer, or
  // has nothing to ask. It goes to the bound agent's inbox, read after its
  // current reply; it never answers an item.
  if (b.queue === '1' || b.queue === true) return queueToAgent(dir, config, spec, str(b.note))
  if (!cur) return { error: 'nothing here is waiting on an answer now, so nothing was sent' }
  const asked = str(b.item)
  if (asked && asked !== cur.id) return { error: `the page was out of date: “${cur.title}” is the one waiting now, so nothing was sent` }
  const chip = str(b.chip)
  const note = str(b.note)
  // A step's note is what it printed, so it may be as long as a result.
  const max = cur.type === 'steps' ? require('./steps.js').MAX_RESULT : 4000
  if (note && note.length > max) return { error: `the note is longer than ${max} characters` }
  if (!chip && !note) return { error: 'pick an option or type a reply, then send' }
  if (cur.type === 'question') return receiveAnswer(spec, dir, { id: cur.ref.question, option: chip, text: note })
  if (cur.type === 'review') {
    // ONE SURFACE PER PASS (feat-hub-is-the-door, decision 6): the thread
    // offers Request changes and takes a typed reply as discuss; a
    // committing verdict is sent from the review page only.
    const set = verdictSetFor(dir, config, spec)
    if (chip && page.verdictChips(set).includes(chip) && !page.threadVerdicts(set).includes(chip)) {
      return { error: `${page.verdictWord(chip)} is on the review page, so nothing was sent — open the review to send it` }
    }
    if (chip && !page.threadVerdicts(set).includes(chip)) return { error: `${chip} is not a verdict this page offers` }
    const verdict = chip || 'discuss'
    // LINE NOTES RIDE WITH THE VERDICT (decision 8): what the reader marked
    // in the changes panel, shaped as the diff page's own pass would carry it.
    // receivePass checks every field as it checks a pass from that page.
    const m = b.marks && typeof b.marks === 'object' ? b.marks : {}
    const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : [])
    const marks = { accepted: list(m.accepted, 2000), unaccepted: list(m.unaccepted, 2000), comments: list(m.comments, 500).filter((c) => c && typeof c === 'object' && typeof c.note === 'string' && c.note.trim()) }
    if (verdict === 'changes' && !note && !marks.comments.length) return { error: 'say what should change, then send' }
    const phases = (cur.ref && cur.ref.phases) || []
    const passId = str(b.passId) && REPLY_PASS_ID.test(str(b.passId)) ? str(b.passId) : `reply-${Date.now()}-${require('node:crypto').randomBytes(3).toString('hex')}`
    const blob = {
      version: 1,
      spec: spec.folder,
      verdict,
      accepted: marks.accepted,
      unaccepted: marks.unaccepted,
      comments: [...marks.comments, ...(note ? [{ id: `${passId}-note`, file: '(review)', line: null, note }] : [])],
      ...(phases.length ? { phase: Math.max(...phases) } : {}),
      passId,
    }
    return receivePass(dir, config, spec, blob)
  }
  if (cur.type === 'steps') return replyToStep(dir, spec, cur, chip, note, str(b.image))
  return { error: `this ${cur.type} is answered on its own card for now, so nothing was sent` }
}

/**
 * A step answered from the reply box (feat-hub-thread phase 4). The chip says
 * how it went and maps onto the steps store's own kinds, so `steps --apply`
 * and the agent's wait read it exactly as a press on the step's card:
 *
 * - the first outcome (Done) is the step done, or its result where the step
 *   asks for what it printed;
 * - It didn't work is a problem carrying the pasted output;
 * - Skip for now is a problem the agent reads, which ticks nothing;
 * - any other named outcome is a problem saying which.
 *
 * Pasted output is kept whole beside the other sidecars, under
 * `<spec>.attachments/`, and the thread says it by its size.
 */
function replyToStep(dir, spec, cur, chip, note, image = null) {
  const page = require('./specpage.js')
  const { guide } = require('./manual.js')
  const g = spec.path ? guide(spec.path) : null
  if (!g) return { error: 'the spec\'s phase files could not be read, so nothing was sent' }
  const st = page.stepOf(cur, { guide: g })
  if (!st) return { error: 'this step is done, or no longer open, so nothing was sent' }
  if (!page.plainStep(st)) return { error: 'this step is answered on its own card, so nothing was sent' }
  const outs = page.stepOutcomes(st)
  const pick = chip ? outs.find((o) => o.value === chip) : null
  if (chip && !pick) return { error: `${chip} is not an outcome this step offers` }
  if (!pick) return { error: `say how it went: ${outs.map((o) => o.label).join(', ')}` }
  // A SCREENSHOT is handed to the agent as the file's absolute path, in the
  // text it reads; the thread shows the image itself.
  let shot = null
  if (image) {
    shot = require('./attach.js').readImage(reviewOutPath(dir, spec.folder, null), image)
    if (!shot) return { error: 'the screenshot was not found; attach it again, then send' }
  }
  const runnable = st.s.scripts.findIndex((sc) => !sc.replaced && sc.result !== null)
  const resultScript = runnable >= 0 ? runnable + 1 : 0
  const firstScript = st.s.scripts.findIndex((sc) => !sc.replaced) + 1
  let post
  if (pick.value === 'done') {
    if (page.stepAsksResult(st.s)) {
      if (!note) return { error: 'paste what it printed, then send' }
      post = { kind: 'result', script: resultScript, text: note }
    } else post = { kind: 'done' }
  } else if (pick.value === 'skip') post = { kind: 'problem', reason: 'skip', script: 0, text: note || '' }
  else if (pick.value === 'failed') post = { kind: 'problem', reason: st.s.desk ? 'error' : 'other', script: st.s.desk ? firstScript : 0, text: note || '' }
  else post = { kind: 'problem', reason: 'other', script: 0, text: `${pick.label}${note ? `: ${note}` : ''}` }
  if (shot) {
    if (post.kind === 'done') post = { kind: 'problem', reason: 'other', script: 0, text: `${pick.label}, with a screenshot` }
    post = { ...post, text: `${post.text ? `${post.text}\n\n` : ''}Screenshot: ${shot.file}` }
  }
  const output = note && (post.kind === 'result' || pick.value === 'failed') ? note : null
  return receiveStep(spec, dir, { phase: st.p.n, step: st.s.n, ...post }, { chip: pick.label, note: output ? null : note, output, image: shot ? image : null })
}

/**
 * What the run controls are drawn from (feat-hub-run-controls): the agent on
 * the spec, the host's record of its session, the hold and the run record.
 * Every read that fails contributes nothing, so a cannot-tell offers fewer
 * controls, never a wrong one. Never throws.
 */
function controlStateFor(dir, config, spec, { agent = undefined } = {}) {
  const { runState } = require('./controls.js')
  const a = agent === undefined ? agentOnSpec(dir, spec) : agent
  let hosted = null
  try {
    const { hostStateDir } = require('../host/command.js')
    const rec = JSON.parse(fs.readFileSync(path.join(hostStateDir(dir), 'sessions.json'), 'utf8'))
    hosted = rec && rec[spec.folder] && typeof rec[spec.folder] === 'object' ? rec[spec.folder] : null
  } catch {
    hosted = null
  }
  let run = null
  try {
    const read = readRun(stateDirOf(reviewOutPath(dir, spec.folder, null)), spec.folder)
    run = read.corrupt ? null : read.record
  } catch {
    run = null
  }
  const sessions = [...new Set([...boundSessions(dir, spec), ...(hosted && hosted.sessionId ? [hosted.sessionId] : []), ...(a && a.session ? [a.session] : [])])]
  let held = false
  try {
    held = require('./hold.js').holdsForSpec(require('../hub/server.js').hubStateDir(), { project: dir, spec: spec.folder, sessions }).length > 0
  } catch {
    held = false
  }
  return { state: runState({ agent: a || null, hosted, held, run }), hosted, sessions, agent: a }
}

/** The sessions bound to this spec in this project. Never throws. */
function boundSessions(dir, spec) {
  try {
    const { readBindings } = require('./binding.js')
    const real = (p) => {
      try {
        return fs.realpathSync(p)
      } catch {
        return path.resolve(p)
      }
    }
    return readBindings(require('../hub/server.js').hubStateDir())
      .filter((b) => b.spec === spec.folder && real(b.project) === real(dir))
      .map((b) => b.session)
  } catch {
    return []
  }
}

/** Files the spec's worktree has uncommitted (decision 8), or null. Never throws. */
function uncommittedCount(spec) {
  if (!spec || !spec.worktreePath) return null
  try {
    const r = require('node:child_process').spawnSync('git', ['-C', spec.worktreePath, 'status', '--porcelain'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    if (r.status !== 0) return null
    return String(r.stdout || '').split('\n').filter((l) => l.trim()).length
  } catch {
    return null
  }
}

/**
 * One run control from the reply box (feat-hub-run-controls). Async: the
 * host is asked over its control route. `{ ok, state }` or `{ error }`, null
 * (a 404) for a spec this server cannot resolve.
 *
 * `deps` carries what reaches outside the project, for tests: `host(route,
 * body)` and `stateDir` (the hub's).
 */
async function receiveControl(dir, config, spec, body, deps = {}) {
  if (!spec) return null
  const b = body && typeof body === 'object' ? body : {}
  const control = typeof b.control === 'string' ? b.control.trim() : ''
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 4000) : null
  const hold = require('./hold.js')
  let stateDir = deps.stateDir || null
  try {
    stateDir = stateDir || require('../hub/server.js').hubStateDir()
  } catch {
    return { error: 'the hub’s state cannot be read, so nothing was done' }
  }
  const read = deps.read ? deps.read() : controlStateFor(dir, config, spec)
  const outPath = reviewOutPath(dir, spec.folder, null)
  const host =
    deps.host ||
    (async (route, payload) => {
      const cmd = require('../host/command.js')
      const cfg = cmd._readHost(cmd.hostStateDir(dir))
      if (!cfg || !cfg.port || !cfg.control) return { status: null, json: { error: 'the host is not running' } }
      return cmd._call(cfg, 'POST', route, payload)
    })
  return require('./controls.js').applyControl(control, {
    spec: spec.folder,
    note,
    state: read.state,
    hosted: read.hosted,
    sessions: () => read.sessions,
    setMode: (mode) =>
      applyModeSwitch(stateDirOf(outPath), { spec: spec.folder, specDir: spec.path || null, mode, via: 'hub', at: new Date().toISOString(), maxFixAttempts: resolveRun({ config }).maxFixAttempts }),
    hold: (ids, n) => ids.forEach((s) => hold.setHold(stateDir, { session: s, spec: spec.folder, project: dir, by: 'hub', note: n })),
    release: (ids) => {
      for (const s of ids) hold.clearHold(stateDir, s)
      for (const h of hold.holdsForSpec(stateDir, { project: dir, spec: spec.folder })) hold.clearHold(stateDir, h.session)
    },
    host,
    queue: (session, text) => {
      const agent = read.agent
      const q = require('../hub/inbox.js').queueMessage(stateDir, { session, text, from: 'page', name: (agent && agent.name) || null, project: projectName(config) || null })
      return q.ok ? { ok: true } : { ok: false, why: q.why }
    },
    log: ({ control: c, chip, note: n }) => require('./thread.js').appendThread(outPath, { kind: 'reply', at: new Date().toISOString(), item: null, chip, note: n, control: c, via: 'page' }),
  })
}

/**
 * A message for the agent bound to a spec, queued to its inbox
 * (feat-agent-inbox) and logged in the thread. Refused, with the reason, when
 * no live agent is bound: a message nobody will read is not "sent". Never
 * throws.
 */
function queueToAgent(dir, config, spec, note) {
  if (!note) return { error: 'type a message, then queue it' }
  if (note.length > 4000) return { error: 'the message is longer than 4000 characters' }
  let stateDir
  try {
    stateDir = require('../hub/server.js').hubStateDir()
  } catch {
    return { error: 'the hub’s state cannot be read, so the message was not queued' }
  }
  const agent = agentOnSpec(dir, spec)
  if (agent === undefined) return { error: 'skitterspec cannot tell which agent is on this spec, so the message was not queued' }
  if (!agent || agent.state === 'gone' || !agent.session) return { error: 'no agent is open on this spec, so the message was not queued; start one with /spec-resume ' + spec.folder }
  const q = require('../hub/inbox.js').queueMessage(stateDir, { session: agent.session, text: note, from: 'page', name: agent.name || null, project: projectName(config) || null })
  if (!q.ok) return { error: `${q.why}, so the message was not queued` }
  const out = reviewOutPath(dir, spec.folder, null)
  require('./thread.js').appendThread(out, { kind: 'reply', at: q.message.at, item: null, note: q.message.text, code: q.message.id, queued: true, session: agent.session, via: 'page' })
  return { code: q.message.id, state: 'queued' }
}

/**
 * An answer from the spec page (feat-spec-page-questions). Writes the question
 * store and nothing else; the engine's `answerQuestion` refuses an unknown
 * question, one already answered, an option it never offered, free text where
 * none is allowed, and anything too long. A store that will not parse is
 * refused rather than written over. null — a 404 — for a spec this server
 * cannot resolve.
 */
function receiveAnswer(spec, dir, body) {
  if (!spec) return null
  const ask = require('./ask.js')
  const out = reviewOutPath(dir, spec.folder, null)
  const read = ask.readQuestions(out, spec.folder)
  if (read.corrupt) return { error: 'the question store is not readable JSON, so nothing was recorded' }
  const str = (v) => (typeof v === 'string' ? v : null)
  const b = body && typeof body === 'object' ? body : {}
  // A BATCH (feat-hub-hosted-agents phase 1): one Send from the Questions tab
  // carries every card the reader answered. Each is answered as a single
  // answer would be, first answer wins per question, and the store is written
  // once. One refused card does not undo the others: they are separate
  // questions, and the reader is told which was refused and why.
  const items = Array.isArray(b.answers) ? b.answers : [b]
  if (!items.length) return { error: 'nothing was answered: pick an option or write an answer first' }
  let store = read.store
  const taken = []
  const refused = []
  for (const raw of items) {
    const a = raw && typeof raw === 'object' ? raw : {}
    const id = str(a.id) || ''
    const early = turnRefusal(dir, spec, { kind: 'question', id })
    if (early) { refused.push(`${id}: ${early}`); continue }
    const res = ask.answerQuestion(store, { id, option: str(a.option), text: str(a.text), at: new Date().toISOString(), via: 'page' })
    if (!res.ok) { refused.push(items.length > 1 ? `${id}: ${res.reason}` : res.reason); continue }
    store = res.store
    taken.push({ code: res.code, id: res.question.id, question: res.question, option: str(a.option), text: str(a.text) })
  }
  if (taken.length) ask.writeQuestions(out, store)
  for (const t of taken) {
    const opt = t.option !== null && t.option !== '' ? (t.question.options || []).find((o) => o.value === t.option) : null
    logReply(out, spec, { kind: 'question', id: t.id }, { chip: opt ? opt.label : t.option || null, note: t.text, code: t.code, fallback: { id: t.id, type: 'question', title: t.question.text } })
  }
  if (!taken.length) return { error: refused.join('; ') }
  const result = Array.isArray(b.answers) ? { answers: taken.map((t) => ({ code: t.code, id: t.id })) } : { code: taken[0].code, id: taken[0].id }
  return refused.length ? { ...result, partial: refused.join('; ') } : result
}

/**
 * The answers a Questions-tab form carries, by question: `option.<id>` and
 * `text.<id>`, keeping only the cards with a choice or words in them. A form
 * in the old shape (`id`, `option`, `text`) is one answer, as before. Pure.
 */
function answersFromForm(params) {
  const byId = new Map()
  let batch = false
  for (const [k, v] of params) {
    const m = /^(option|text)\.(.+)$/.exec(k)
    if (!m) continue
    batch = true
    const a = byId.get(m[2]) || { id: m[2], option: null, text: null }
    a[m[1]] = v
    byId.set(m[2], a)
  }
  if (!batch) return { id: params.get('id'), option: params.get('option'), text: params.get('text') }
  const answers = [...byId.values()].filter((a) => (a.option !== null && a.option !== '') || (a.text !== null && a.text.trim() !== ''))
  return { answers: answers.map((a) => ({ id: a.id, option: a.option || null, text: a.text && a.text.trim() ? a.text : null })) }
}

/**
 * A result, a Done or a Passed from the Steps tab (phase 5). Writes the steps
 * store and nothing else: the page never writes the repo (decision 12). The
 * press is checked against the spec's steps as they read now, so a step done
 * since the page was drawn is refused, not stored. A store that will not parse
 * is refused rather than written over. null, a 404, for a spec this server
 * cannot resolve.
 */
function receiveStep(spec, dir, body, said = null) {
  if (!spec) return null
  const steps = require('./steps.js')
  const { guide } = require('./manual.js')
  const out = reviewOutPath(dir, spec.folder, null)
  const read = steps.readSteps(out, spec.folder)
  if (read.corrupt) return { error: 'the steps store is not readable JSON, so nothing was recorded' }
  const g = spec.path ? guide(spec.path) : null
  if (!g) return { error: 'the spec\'s phase files could not be read, so nothing was recorded' }
  const b = body && typeof body === 'object' ? body : {}
  const num = (v) => (typeof v === 'number' ? v : /^\d{1,4}$/.test(String(v ?? '')) ? Number(v) : NaN)
  if (Number.isInteger(num(b.phase)) && Number.isInteger(num(b.step))) {
    const early = turnRefusal(dir, spec, { kind: 'step', phase: num(b.phase), step: num(b.step) })
    if (early) return { error: early }
  }
  const res = steps.addStepEntry(read.store, g, body)
  if (!res.ok) return { error: res.reason }
  if (!res.repeat) {
    steps.writeSteps(out, res.store)
    const e = res.entry
    const word = { done: 'Done', passed: 'Passed', sent: 'Sent', result: 'Result', problem: 'It didn\u2019t work' }[e.kind] || e.kind
    // From the reply box, the thread says the chip the reader picked, and
    // pasted output is kept whole as an attachment.
    const output = said && said.output ? keepOutput(out, e.id, said.output) : null
    logReply(out, spec, { kind: 'step', phase: e.phase, step: e.step }, { chip: said ? said.chip : word, note: said ? said.note : e.text || null, output, image: said ? said.image || null : null, code: e.id, fallback: { id: `p${e.phase}s${e.step}`, type: e.step === 0 ? 'proof' : 'steps', title: `Phase ${e.phase}, ${e.step === 0 ? 'proof' : `step ${e.step}`}` } })
  }
  return { id: res.entry.id, phase: res.entry.phase, step: res.entry.step }
}

/**
 * The context and limits a spec page shows (feat-hub-context-usage phase 3),
 * read from the hub's state folder on every request: an age is what a stale
 * read gets wrong. Never fatal: anything it cannot read draws nothing, and
 * the page is the page it always was.
 */
/**
 * The name the reader used to reach this server, from the Host header, so a
 * link to the hub points at the same door. Anything that is not a plain host
 * name or IPv4 address is loopback: the value ends up inside a URL.
 */
function requestHost(req) {
  const raw = String((req.headers && req.headers.host) || '').replace(/:\d+$/, '')
  return /^[A-Za-z0-9.-]{1,253}$/.test(raw) ? raw : '127.0.0.1'
}

function specUsageFor(config, spec, now = new Date()) {
  try {
    const { hubStateDir } = require('../hub/server.js')
    const { readBeats } = require('../hub/agents.js')
    const { readUsage, limitsFrom, specAgents, specUsageHtml } = require('../hub/usage.js')
    const stateDir = hubStateDir()
    const usage = readUsage(stateDir)
    const warnAt = (config && config.hub && config.hub.usageWarnAt) || undefined
    return specUsageHtml({ agents: specAgents(spec.worktreePath, readBeats(stateDir), usage, now), limits: limitsFrom(usage, now), warnAt, now })
  } catch {
    return ''
  }
}

/**
 * The agent on a spec, for its page's agent line (feat-agent-feed): the
 * freshest session that is not gone and is bound to this spec in this
 * project, or stands in its worktree. `{ name }`, null for none, or
 * undefined where nothing can be said.
 *
 * WHAT WOULD FOOL THIS: a session with no name yet (the first beat before
 * it is numbered) has no page to link to, so it is passed over. A spec whose
 * only session is unnamed reads "No agent" for those few seconds, never a
 * link that goes nowhere.
 */
function specAgentFor(dir, spec, { stateDir, now = new Date() } = {}) {
  const { readBeats, agentOf, within } = require('../hub/agents.js')
  const read = readBeats(stateDir)
  if (!read.ok) return undefined
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a) === path.resolve(b)
  // "No agent" is said only for a project whose sessions beat at all
  // (`.claude/rules/negative-checks.md` rule 1): a project that does not run
  // agent mode has no heartbeats, and that absence says nothing.
  const beating = read.beats.some((b) => same(b.repo, dir) || within(b.cwd, dir) || (spec.worktreePath && within(b.cwd, spec.worktreePath)))
  if (!beating) return undefined
  const hits = read.beats
    .map((b) => ({ b, a: agentOf(b, now) }))
    .filter(({ b, a }) => a && a.state !== 'gone' && a.name)
    .filter(({ b, a }) => (b.spec === spec.folder && (!b.repo || same(b.repo, dir))) || (spec.worktreePath && within(a.cwd, spec.worktreePath)))
    .sort((x, y) => x.a.ageMs - y.a.ageMs)
  return hits.length ? { name: hits[0].a.name } : null
}

/**
 * The agent line's HTML: the agent, and the address of its page on the hub,
 * at the same host the reader used. Never fatal: anything it cannot read
 * draws nothing, and the page is the page it always was.
 */
function specAgentLinkFor(dir, config, spec, { host = null } = {}) {
  try {
    const { hubStateDir, readHubSettings } = require('../hub/server.js')
    const { projectName } = require('./project.js')
    const { agentLinkHtml } = require('./specpage.js')
    const stateDir = hubStateDir()
    const agent = specAgentFor(dir, spec, { stateDir })
    let href = null
    const hub = readHubSettings(stateDir)
    if (agent && hub.settings && host) {
      const project = projectName(config) || path.basename(dir)
      href = `http://${host}:${hub.settings.port}/${hub.settings.token}/agent/${encodeURIComponent(project)}/${encodeURIComponent(agent.name)}`
    }
    return agentLinkHtml(agent, href)
  } catch {
    return ''
  }
}

/**
 * Who is on a spec, from the hub's heartbeats (feat-agent-names): an agent,
 * null for "none is on it", undefined for cannot tell. Never throws.
 */
function agentOnSpec(dir, spec) {
  try {
    const { readBeats, joinAgents, proofFor } = require('../hub/agents.js')
    const { hubStateDir } = require('../hub/server.js')
    const stateDir = hubStateDir()
    const row = { repo: dir, worktree: spec.worktreePath || null, spec: spec.folder }
    // A session is named at start, before a beat carries the name: the record
    // has it, as the inbox's own lookup reads it.
    const names = new Map()
    try {
      const rec = require('./agents.js').readAgents(stateDir)
      if (rec.ok) for (const [sid, e] of Object.entries(rec.sessions)) if (e && typeof e.code === 'string' && Number.isInteger(e.number)) names.set(sid, `${e.code} ${e.number}`)
    } catch {}
    joinAgents({ groups: { one: [row] } }, readBeats(stateDir), new Date(), { proof: proofFor(stateDir), names })
    return row.agent
  } catch {
    return undefined
  }
}

/**
 * A spec's turn as the page and its poll read it: the turn, where the
 * reader's answer has got to (`turnStatus`), and, only when nobody picked it
 * up, why in words (`unreadWords`). A turn that will not parse is `corrupt`
 * and carries nothing else. Never throws.
 */
function turnStateFor(dir, spec, { now = Date.now() } = {}) {
  const t = require('./turn.js')
  const out = reviewOutPath(dir, spec.folder, null)
  const read = t.readTurn(out, spec.folder)
  if (read.corrupt || !read.store) return { read, status: null, unread: null }
  let status = null
  try {
    status = t.turnStatus(read.store, t.turnContext(out, spec.folder, spec.path || null), t.readWaits(out), { now })
  } catch {
    status = null
  }
  const unread = status && status.state === 'not-picked-up' ? t.unreadWords(agentOnSpec(dir, spec), spec.folder) : null
  return { read, status, unread }
}

/**
 * The next spec on this server that needs the reader, for a turn that is
 * over (`TDone`): the one whose current item has waited longest. null when
 * none does, or none can be read. `folders` lists the server's specs.
 */
function nextUpFor(dir, folders, except) {
  const t = require('./turn.js')
  let best = null
  for (const folder of folders || []) {
    if (folder === except) continue
    try {
      const read = t.readTurn(reviewOutPath(dir, folder, null), folder)
      if (read.corrupt || !read.store) continue
      const sum = t.turnSummary(read.store, null)
      if (!sum || !sum.current) continue
      const at = String(read.store.posted || '')
      if (!best || at < best.at) best = { spec: folder, type: sum.current.type, title: sum.current.title, more: sum.more, at }
    } catch {}
  }
  return best
}

/**
 * The spec page for one request: the tab asked for, or the first that needs
 * the reader (feat-spec-page-questions). Review is the diff page with the tab
 * strip on top; the other tabs are their own small pages. Every response sets
 * the cookie "Since you were here" counts from, after reading the old one.
 */
function specPageFor(dir, config, spec, { branch = false, tab = null, step = null, doc = null, cookie = '', error = null, host = null, others = null } = {}) {
  if (!spec) return null
  const ask = require('./ask.js')
  const page = require('./specpage.js')
  const { readReport, latestReport } = require('./report.js')
  const out = reviewOutPath(dir, spec.folder, null)
  const qs = ask.readQuestions(out, spec.folder)
  const openQuestions = qs.corrupt ? 0 : ask.openQuestions(qs.store).length
  // The open steps (phase 5), read from the spec's own folder per request.
  const manual = require('./manual.js')
  const g = spec.path ? manual.guide(spec.path) || [] : []
  const openSteps = manual.guideCount(g)
  // A POSTED TURN DECIDES WHERE THE SPEC OPENS (feat-turn-page decision 2):
  // the bare address, and Steps or Questions asked for by name, are the turn;
  // the record tabs are its About views. No turn, or one that cannot be read
  // or has nothing left, is today's page, unchanged (decision 3).
  const ts = turnStateFor(dir, spec, { now: Date.now() })
  // THE RUN CONTROLS (feat-hub-run-controls) are read once per view: they
  // decide the reply box's control row, and a spec with no posted turn still
  // opens on its thread while there is a run to pause, stop or resume.
  const ctl = controlStateFor(dir, config, spec)
  const controls = require('./controls.js').controlsFor(ctl.state)
  const turn = page.openTurn(ts.read) || (controls.length ? { items: [], synthetic: true } : null)
  const chosen = turn ? page.pickTurnTab(tab) : page.pickTab(tab, { openQuestions, openSteps, stepsNeed: manual.guideNeedsReader(g) })
  const now = new Date()
  const seen = `${page.seenCookieName(spec.folder)}=${encodeURIComponent(now.toISOString())}; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly`
  // Served from `<spec>/doc/<file>`, two levels down, a tab is `../../<spec>?tab=`.
  const tabHref = doc ? (t) => `../../${encodeURIComponent(spec.folder)}?tab=${t}` : null
  const strip = turn ? page.turnTabsHtml(chosen, turn, tabHref ? { hrefFor: tabHref } : {}) : null

  const usage = stalledNoticeFor(dir, config, spec) + specAgentLinkFor(dir, config, spec, { host }) + specUsageFor(config, spec, now)
  if (chosen === 'review') {
    const r = renderSpecPage(dir, config, spec, { branch, tabsHtml: (strip || page.reviewTabsHtml({ openQuestions, openSteps })) + usage })
    return r && r.html ? { ...r, cookie: seen } : r
  }

  if (chosen === 'turn') {
    const st = require('./steps.js').readSteps(out, spec.folder)
    const rep = readReport(out, spec.folder)
    // THE NAME THE THREAD SHOWS (decision 5): the agent bound to the spec
    // now, else the name the turn was posted under.
    const agent = ctl.agent === undefined ? agentOnSpec(dir, spec) : ctl.agent
    const agentName = agent && agent.name ? agent.name : null
    const log = require('./thread.js').readThread(out)
    const stopped = log.entries.some((e) => e.kind === 'reply' && e.control === 'stop') && ctl.state.held && !ctl.state.working
    let stateDir = null
    try {
      stateDir = require('../hub/server.js').hubStateDir()
    } catch {}
    const picked = pickedFor(out, spec, { stateDir, sessions: log.entries.filter((e) => e.kind === 'reply' && e.queued).map((e) => e.session) })
    const at = page.turnPlace(turn)
    const t = page.threadPane(turn, {
      questions: qs.corrupt ? null : qs.store.questions,
      guide: g,
      steps: st.corrupt ? null : st.store,
      stepsCorrupt: st.corrupt,
      answerAction: `${encodeURIComponent(spec.folder)}/answer`,
      stepAction: `${encodeURIComponent(spec.folder)}/step`,
      replyAction: `${encodeURIComponent(spec.folder)}/reply`,
      controlAction: `${encodeURIComponent(spec.folder)}/control`,
      controls,
      controlState: ctl.state,
      controlPhase: (() => {
        try {
          const ph = require('./needs.js').currentPhase(spec.path)
          return ph ? ph.n : null
        } catch {
          return null
        }
      })(),
      uncommitted: stopped ? uncommittedCount(spec) : null,
      error,
      spec: spec.folder,
      status: ts.status,
      unread: ts.unread,
      thread: log,
      agentName,
      agent,
      picked,
      verdictSet: at && at.item.type === 'review' ? verdictSetFor(dir, config, spec) : null,
      report: rep.corrupt ? null : latestReport(rep.report),
      // One id per drawn reply box, so a retried Send is the same press.
      passId: `reply-${require('node:crypto').randomBytes(6).toString('hex')}`,
      nextUp: at ? null : nextUpFor(dir, typeof others === 'function' ? others() : [], spec.folder),
      // The changes button's counts (phase 6): what the page would diff now.
      // Cannot tell is no count, and the button says Changes.
      changes: (() => {
        try {
          return specSummary(spec, dir, config)
        } catch {
          return null
        }
      })(),
    })
    return { html: page.renderTabPage({ spec: spec.folder, project: projectName(config), tab: 'turn', body: t.body, foot: t.foot, strip }), cookie: seen }
  }

  const rep = readReport(out, spec.folder)
  const notes = readNotes(out, spec.folder)
  const events = page.historyEvents({
    report: rep.corrupt ? null : rep.report,
    decisions: notes.corrupt ? [] : notes.notes.decisions || [],
    questions: qs.corrupt ? [] : qs.store.questions,
  })
  let body
  if (chosen === 'steps') {
    const st = require('./steps.js').readSteps(out, spec.folder)
    body = page.stepsPane(g, st.store, { action: `${encodeURIComponent(spec.folder)}/step`, focus: page.parseStepRef(step), error, corrupt: st.corrupt })
  } else if (chosen === 'questions') {
    body = qs.corrupt
      ? '<p class="state fail">The question store could not be read, so no question can be shown or answered here. Nothing was changed.</p>'
      : page.questionsPane(qs.store, { action: `${encodeURIComponent(spec.folder)}/answer`, error })
  } else if (chosen === 'summary') {
    body = page.summaryPane({
      latest: rep.corrupt ? null : latestReport(rep.report),
      phases: spec.path ? page.phaseList(spec.path) : [],
      events,
      since: page.sinceFrom(cookie, spec.folder, now.getTime()),
      openQuestions,
    })
  } else if (chosen === 'spec') {
    body = spec.path ? page.specPane(spec.path, { spec: spec.folder, file: doc, here: doc ? 'doc' : 'tab' }) : '<p class="state">This spec has no folder to read.</p>'
  } else {
    body = page.historyPane(events)
  }
  const lead = turn ? page.backToTurnHtml(turn, { href: tabHref ? tabHref('turn') : '?tab=turn' }) : ''
  return { html: page.renderTabPage({ spec: spec.folder, project: projectName(config), tab: chosen, body, openQuestions, openSteps, tabHref, usage, strip, lead }), cookie: seen }
}

/**
 * The button set a SERVED page shows.
 *
 * Two sources, and each answers only what it knows.
 *
 * THE TREE ANSWERS THE FAMILY, and it answers it better than any record can,
 * because a record is as old as the last render while the tree is now. A spec's
 * uncommitted documents are `authoring`; a branch with no spec at all is
 * `nospec`; a phase in a worktree is `committing`. Those three are exactly the
 * sets that describe what the work IS, so they are read off what the work is.
 *
 * THE RECORD ANSWERS WHAT NO TREE CAN SHOW, which is two things rather than
 * one. `midrun` and `refresh` answer whether the run had FINISHED — one offers
 * `Continue` in place of the committing pair, the other drops the start
 * verdict. `fix` answers whether the work was ever PHASED: a single-pass bug or
 * hotfix has no phase files, and a folder with no phase files is also a legacy
 * inline-phase layout, so the tree cannot tell the two apart and `readPhases`
 * returns `null` for both. Only the caller that rendered knew, in all three
 * cases. So they, and nothing else, are taken from the record.
 *
 * LEAVING `fix` OFF THIS LIST IS THE BUG IT WAS ADDED TO FIX, wearing the
 * daemon's clothes: the CLI render would drop `Commit & Continue` and every
 * SERVED re-render of the same URL would fall through to the tree's
 * `committing` family and hand it straight back. The first page anyone opens
 * looks right, and each refresh is wrong.
 *
 * WHICH MAKES THE RECORD NARROWING-ONLY. A word it does not recognise, a word
 * that would WIDEN the offer, an unreadable file, no file at all: every one of
 * them falls through to the tree (`.claude/rules/negative-checks.md` rule 4).
 * The cost of a stale record is therefore a reader shown `Continue` where they
 * could have been shown `Commit` — one refresh away from the right page — and
 * never a specless branch handed a `Commit & Start` for a spec that does not
 * exist. That was the bug: `renderSpecPage` took `{ branch }` and no set at all,
 * so every `/no-spec` page served over http offered to put nothing in flight,
 * and the pass came back naming a verdict its own skill could not act on.
 */
// `final` too: the run's last render declared it, and a served re-render
// must keep offering the ending rather than fall back to `Commit`.
// `manual` narrows the same way `fix` does: a served re-render of a phase
// stopped at its manual steps must not hand back `Commit & Continue`.
const NARROWING_SETS = ['midrun', 'refresh', 'fix', 'manual', 'final']

function buttonsForView(viewKind, spec, recorded) {
  if (NARROWING_SETS.includes(recorded)) return recorded
  if (viewKind === 'docs' || viewKind === 'docs-committed') return 'authoring'
  if (spec && spec.specless) return 'nospec'
  return DEFAULT_BUTTON_SET
}

// What the last CLI render of this spec declared, or null when it declared
// nothing readable. Never throws: the page is a convenience, and a sidecar is
// not what it is for.
function recordedButtons(dir, spec) {
  try {
    return readRenderRecord(reviewOutPath(dir, spec.folder, null), spec.folder).buttons
  } catch {
    return null
  }
}

/**
 * The spec page's line for a run that stopped early (feat-run-stall-watchdog):
 * why, and where Resume is. The page itself resumes nothing: a write into a
 * session goes through the hub, which checks the device is paired. Any read
 * that fails draws nothing. The reason quotes a session, so it is escaped.
 */
function stalledNoticeFor(dir, config, spec) {
  let n = null
  try {
    const needs = require('./needs.js')
    n = needs.readNeeds(dir, config, spec).needs.find((x) => x.kind === 'stalled') || null
  } catch {
    n = null
  }
  if (!n) return ''
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const where = n.resuming
    ? 'The host is resuming it once on its own.'
    : n.source === 'tab'
      ? `Resume it from ${esc(n.name || 'its agent')}'s page on the hub, or type /spec-next in its tab.`
      : 'Resume it from its row on the hub.'
  return `<p class="state fail" data-live="stalled" role="status"><strong>Stopped early.</strong> ${esc(n.reason)}. ${where}</p>`
}

function renderSpecPage(dir, config, spec, { branch = false, tabsHtml = '' } = {}) {
  const view = viewFor(dir, config, spec, rawGitReader(dir), { fallback: true })
  if (!view) return null

  // Resolved once, for BOTH paths below. The docs path used to hard-code
  // `authoring` here and everything else took the default by saying nothing —
  // which is how a specless branch ended up offering `Commit & Start`.
  const buttons = buttonsForView(view.kind, spec, recordedButtons(dir, spec))

  // THE DOCS VIEW IS A DIFFERENT TREE AND A DIFFERENT FILE SET. Its buttons
  // come from `buttonsForView` above like every other view's — it used to name
  // `authoring` here itself, which was right for this one case and left every
  // other case with no answer at all.
  if (view.kind === 'docs' || view.kind === 'docs-committed') {
    const docsGit = rawGitReader(view.tree)
    const out = reviewOutPath(dir, spec.folder, null)
    const notes = readNotes(out, spec.folder).notes
    const gateRead = readGate(out, spec.folder)
    const data = collectReview({
      spec,
      git: docsGit,
      mode: view.kind,
      // A committed view diffs against the commit BEFORE HEAD's spec content —
      // there is nothing uncommitted to compare, so the whole document is the
      // content, exactly as an untracked file renders.
      ref: view.kind === 'docs-committed' ? 'HEAD~1' : 'HEAD',
      now: new Date().toISOString(),
      notes,
      gate: gateRead.corrupt ? null : gateRead.gate,
      buttons,
      project: projectName(config),
      only: view.owned,
      treePath: view.tree,
      // The armed gate's phase, and the tree's HEAD when it is the spec's own
      // worktree (feat-hub-relay-ready): what a pass from this page answers.
      envelope: pageEnvelope({
        readFrom: view.tree,
        worktreePath: spec.worktreePath,
        headOf: () => docsGit(['rev-parse', 'HEAD']),
        gate: gateRead.corrupt ? null : gateRead.gate,
      }),
    })
    return {
      html: renderReviewPage(data, { tabsHtml, reviewHtml: pageHeadFor(out, spec.folder, buttons, spec.path) + renderReviewBlock(data.review) }),
      totals: data.totals,
      mode: data.mode,
      fellBack: false,
    }
  }

  // `view.tree` rather than `spec.worktreePath`: the two differ for a live
  // spec, whose branch is checked out here instead.
  const git = rawGitReader(view.tree || spec.worktreePath)
  const trimmed = (argv) => {
    const out = git(argv)
    return out == null ? null : String(out).trim() || null
  }
  // PR mode measures the diff against the REMOTE image of base — local base is
  // allowed to go stale there. `preferRemoteBase` never fetches and falls back
  // to the local name, so the render stays offline-safe.
  const base = () =>
    spec.baseRef || preferRemoteBase(config, resolveBaseBranch(config, trimmed), trimmed)

  const now = new Date().toISOString()
  let mode = 'working'
  let ref = 'HEAD'
  let baseName = null
  let fellBack = false

  if (branch) {
    baseName = base()
    const mergeBase = trimmed(['merge-base', baseName, 'HEAD'])
    if (!mergeBase) return { html: null, error: `no merge-base between ${baseName} and HEAD` }
    ref = mergeBase
    mode = 'branch'
  }

  // THE REVIEW STATE IS THE READER'S, not the artefact's. It was once left out
  // here on the reasoning that this path writes no file — but a reader on a
  // phone is reading THIS page, and without the sidecar their own accepts
  // vanish on every refresh and the history line never appears at all. The two
  // surfaces answered differently about the same review, which is worse than
  // either answer. Read-only: nothing on this path writes the sidecar.
  const out = reviewOutPath(dir, spec.folder, null)
  const notes = readNotes(out, spec.folder).notes
  const gateRead = readGate(out, spec.folder)
  // A corrupt gate contributes nothing rather than failing the render. The page
  // is a convenience and the gate is not what it is for.
  const gate = gateRead.corrupt ? null : gateRead.gate

  // WHERE ELSE THIS REVIEW LIVES, and whether it is also running — the block
  // above the verdicts. Worktree views only: a `--docs` page returns above,
  // because a spec with no branch has nothing to put live.
  const live = liveStateFor(spec, {
    isolated: true,
    onBase: headBranchOf(rawGitReader(dir)) !== spec.branch,
    primaryBranch: headBranchOf(rawGitReader(dir)),
    receipt: null,
    worktreeExists: Boolean(spec.worktreePath && fs.existsSync(spec.worktreePath)),
  })
  const tiers = pageTiers(config)
  // What a pass from this page answers (feat-hub-relay-ready): the server knows
  // no `--phase`, so the armed gate names it.
  const envelope = pageEnvelope({
    readFrom: view.tree || spec.worktreePath,
    worktreePath: spec.worktreePath,
    headOf: () => trimmed(['rev-parse', 'HEAD']),
    gate,
  })

  let data = collectReview({
    spec,
    git,
    mode,
    ref,
    base: baseName,
    baseGap: baseName ? gapNote(config, trimmed) : null,
    now,
    notes,
    gate,
    buttons,
    live,
    tiers,
    project: projectName(config),
    envelope,
  })

  if (!branch && data.totals.files === 0) {
    const fallbackBase = base()
    const mergeBase = trimmed(['merge-base', fallbackBase, 'HEAD'])
    if (mergeBase) {
      // THE SET SURVIVES THE FALLBACK, and forgetting it here is not a smaller
      // version of the same mistake — it is the one that fires most. A clean
      // worktree is the state a phase ENDS in: the page is rendered, the commit
      // lands, and from then on every render of that spec comes through here.
      const wider = collectReview({
        spec,
        git,
        mode: 'branch',
        ref: mergeBase,
        base: fallbackBase,
        baseGap: gapNote(config, trimmed),
        now,
        notes,
        gate,
        buttons,
        live,
        tiers,
        project: projectName(config),
        envelope,
        fellBack: true,
      })
      if (wider.totals.files > 0) {
        data = wider
        fellBack = true
      }
    }
  }

  return {
    html: renderReviewPage(data, { tabsHtml, reviewHtml: pageHeadFor(reviewOutPath(dir, spec.folder, null), spec.folder, buttons, spec.path) + renderReviewBlock(data.review) }),
    totals: data.totals,
    mode: data.mode,
    fellBack,
  }
}

/**
 * Counts for the index, without building a single patch.
 *
 * The index shows three numbers per spec, and `collectReview` would produce
 * them as a by-product of splicing every patch of every spec — making the
 * doorway far and away the most expensive page here. `--numstat` answers the
 * same question in one call per spec; untracked files are counted separately
 * because `git diff` cannot see them.
 */
/**
 * Counts for a docs view: numstat over just this spec's owned paths.
 *
 * Untracked files are counted with `--no-index` against /dev/null, which is the
 * only way git will diff a file it does not track — and a brand-new spec is
 * entirely untracked, so without that half the index would show a spec with
 * four documents as `0 files`.
 */
function docsSummary(view) {
  const git = rawGitReader(view.tree)
  const totals = { files: 0, additions: 0, deletions: 0 }
  const add = (row) => {
    const [a, d] = String(row).split('\t')
    totals.files += 1
    if (a === '-' || d === '-') return
    totals.additions += Number(a) || 0
    totals.deletions += Number(d) || 0
  }
  for (const rel of view.owned) {
    const tracked = git(['diff', '--numstat', 'HEAD', '--', rel])
    const rows = String(tracked || '').split('\n').filter(Boolean)
    if (rows.length) {
      rows.forEach(add)
      continue
    }
    const untracked = git(['diff', '--no-index', '--numstat', '--', '/dev/null', rel])
    String(untracked || '')
      .split('\n')
      .filter(Boolean)
      .forEach(add)
  }
  return totals
}

function specSummary(spec, dir = null, config = null) {
  // The index counts whatever the page would show, so it takes the same view.
  // `dir`/`config` are optional so an existing caller counting a worktree spec
  // is unchanged; without them only the worktree view can be counted.
  const view = dir ? viewFor(dir, config, spec, rawGitReader(dir)) : null
  if (view && view.kind === 'docs') return docsSummary(view)
  // The tree the page would read, which for a live spec is this checkout. The
  // worktree fallback keeps the callers that pass no `dir` working unchanged.
  const tree = view && view.tree ? view.tree : spec && spec.worktreePath
  if (!tree || !fs.existsSync(tree)) return null
  const git = rawGitReader(tree)

  const totals = { files: 0, additions: 0, deletions: 0 }
  const add = (row) => {
    const [a, d] = row.split('\t')
    totals.files += 1
    // A binary file reports `-` for both; count the file, never guess its lines.
    if (a === '-' || d === '-') return
    totals.additions += Number(a) || 0
    totals.deletions += Number(d) || 0
  }

  for (const row of String(git(['diff', '--numstat', 'HEAD']) || '')
    .split('\n')
    .filter(Boolean)) {
    add(row)
  }

  // `git diff` cannot see untracked files, so each is measured the same way the
  // page measures it — against /dev/null. One process per untracked file is what
  // the page already pays; the index matching it exactly is worth more than the
  // processes saved, because two different numbers for the same spec is a bug
  // report waiting to happen.
  for (const f of String(git(['ls-files', '--others', '--exclude-standard']) || '')
    .split('\n')
    .filter(Boolean)) {
    const row = String(git(['diff', '--numstat', '--no-index', '/dev/null', f]) || '')
      .split('\n')
      .filter(Boolean)[0]
    if (row) add(row)
    else totals.files += 1
  }

  return totals
}

/**
 * Build (but do not listen on) the server. `resolveEntries` and `render` are
 * injected so this can be driven in a test without a git fixture, and so the
 * module never has to reach back into the CLI.
 */
// A review pass is JSON written by a person, not a payload. Ten megabytes is
// far past any real review and far short of anything that could hurt — the cap
// exists so a body is REFUSED BEFORE IT IS PARSED, not so a number is tuned.
const MAX_PASS_BYTES = 1_000_000

/**
 * Read a request body, refusing anything over the cap without buffering it all.
 *
 * The check is per-chunk rather than on the finished body: a cap applied after
 * the fact has already done the thing it was meant to prevent.
 */
// Where a form sent from the turn view goes back to (feat-turn-page): the turn.
function turnUrl(pathToken, spec) {
  return (pathToken ? '/' + pathToken : '') + '/' + encodeURIComponent(spec) + '?tab=turn'
}

// Where a form answer is sent back to: the spec's Questions tab, or the turn
// it was sent from.
function questionsUrl(pathToken, spec, back = null) {
  if (back === 'turn') return turnUrl(pathToken, spec)
  return (pathToken ? '/' + pathToken : '') + '/' + encodeURIComponent(spec) + '?tab=questions'
}

// Where a step post is sent back to: the same step on the Steps tab, or the
// turn it was sent from.
function stepUrl(pathToken, spec, phase, step, back = null) {
  if (back === 'turn') return turnUrl(pathToken, spec)
  const ref = Number.isInteger(phase) && Number.isInteger(step) ? `&step=${phase}.${step === 0 ? 'P' : step}` : ''
  return (pathToken ? '/' + pathToken : '') + '/' + encodeURIComponent(spec) + '?tab=steps' + ref
}

function readBody(req, limit = MAX_PASS_BYTES) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (c) => {
      size += c.length
      if (size > limit) {
        req.destroy()
        return finish({ error: 'too large' })
      }
      chunks.push(c)
    })
    req.on('end', () => finish({ body: Buffer.concat(chunks).toString('utf8') }))
    req.on('error', () => finish({ error: 'read failed' }))
  })
}

/**
 * Watches `reviewsDir` for files of `spec` (`<spec>.<anything>`) and calls
 * `onChange` once per burst. Returns the stop.
 *
 * WHAT WOULD FOOL THIS: `fs.watch` can report no filename on some
 * platforms, and a change with none is counted as this spec's: a page that
 * re-reads itself once too often costs a fetch, a page that misses a change
 * shows old data. The folder not existing yet is watched as nothing; the
 * page's own 10s poll, once the stream errors, is what covers it.
 */
function watchSidecars(reviewsDir, spec, onChange, { watchImpl = fs.watch, debounceMs = 150, sweepMs = SIDECAR_SWEEP_MS } = {}) {
  let soon = null
  let w
  let seen = 0
  const fire = () => {
    if (soon) return
    soon = setTimeout(() => {
      soon = null
      onChange()
    }, debounceMs)
  }
  try {
    w = watchImpl(reviewsDir, (event, name) => {
      if (name && !String(name).startsWith(`${spec}.`)) return
      // Seen here, so the sweep does not raise the same change again.
      seen = newestSidecar(reviewsDir, spec)
      fire()
    })
    w.on('error', () => {})
  } catch {
    return () => {}
  }
  // THE SWEEP BACKS fs.watch UP (chore-sidecar-watch-sweep). Under heavy load
  // macOS delivers its events late or not at all, and while a page's stream
  // is connected this watch is its only signal. WHAT WOULD FOOL IT: a write
  // within the filesystem's mtime resolution of the last sweep compares equal
  // and goes unseen until the next write; fs.watch still covers that case.
  seen = newestSidecar(reviewsDir, spec)
  const sweep = setInterval(() => {
    const now = newestSidecar(reviewsDir, spec)
    if (now > seen) {
      seen = now
      fire()
    }
  }, sweepMs)
  sweep.unref()
  return () => {
    if (soon) clearTimeout(soon)
    clearInterval(sweep)
    w.close()
  }
}

const SIDECAR_SWEEP_MS = 15_000

/** The newest mtime among a spec's `<spec>.*` files, or 0 when none can be read. */
function newestSidecar(reviewsDir, spec) {
  let newest = 0
  let names
  try {
    names = fs.readdirSync(reviewsDir)
  } catch {
    return 0
  }
  for (const n of names) {
    if (!n.startsWith(`${spec}.`)) continue
    try {
      newest = Math.max(newest, fs.statSync(path.join(reviewsDir, n)).mtimeMs)
    } catch {}
  }
  return newest
}

const SPEC_EVENTS_KEEP_ALIVE_MS = 15_000

/** Serves one spec's event stream; false when the spec cannot be watched. */
function streamChanges(req, res, spec, watch) {
  let stop = null
  const off = watch(spec, () => res.write(`event: change\ndata: ${JSON.stringify({ spec, at: new Date().toISOString() })}\n\n`))
  if (!off) return false
  stop = off
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' })
  res.write(': skitterspec spec\n\n')
  const beat = setInterval(() => res.write(': keep-alive\n\n'), SPEC_EVENTS_KEEP_ALIVE_MS)
  beat.unref()
  req.on('close', () => {
    clearInterval(beat)
    stop()
  })
  return true
}

function createReviewServer({ resolveEntries, resolveEpics = () => [], render, receive = null, answer = null, reply = null, control = null, attach = null, step = null, turn = null, passState = null, tada = null, runPage = null, snapshot = null, runMode = null, watch = null, token = null, project = null, pairsDir = null, grant = null, addressOf = (req) => req.socket && req.socket.remoteAddress }) {
  // A REFUSED FORM POST GOES BACK TO THE PAGE'S OWN ADDRESS. Drawn at the
  // POST address instead (`<spec>/step`), every relative link and form on it
  // resolves a folder too deep, so the next press 404s. The refusal waits here
  // under a short random id for the redirect to show; it names nothing a
  // stranger could not already read, and it lapses after ten minutes.
  const refusals = new Map()
  const remember = (msg) => {
    const now = Date.now()
    for (const [k, v] of refusals) if (now - v.at > 600000 || refusals.size > 50) refusals.delete(k)
    const id = require('node:crypto').randomBytes(4).toString('hex')
    refusals.set(id, { msg, at: now })
    return id
  }
  const recall = (id) => {
    const r = id ? refusals.get(id) : null
    return r && Date.now() - r.at <= 600000 ? r.msg : null
  }
  const loginLimiter = require('../hub/access.js').createLimiter()
  return http.createServer((req, res) => {
    const send = (code, body, type = 'text/html; charset=utf-8', headers = {}) => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...headers })
      res.end(body)
    }

    const route = routeFor(req.url, { token })
    if (route.kind === 'notfound') return send(404, 'not found', 'text/plain; charset=utf-8')

    // ONE ACCESS RULE (feat-hub-easy-access), the hub's: this machine, the
    // tailnet or a login is in, and in is everything. The login cookie is the
    // hub's, host-wide, so one login covers the hub and every review page.
    const access = require('../hub/access.js')
    const who = access.decide(access.peerOf(req, { remoteAddress: addressOf(req) }), pairsDir)
    const base = token ? `/${token}/` : '/'
    if (route.kind === 'login') {
      const action = `${base}_login`
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (who.in) return send(303, '', 'text/plain; charset=utf-8', { location: access.safeNext(route.next, base) })
        return send(200, access.loginPage({ action, next: route.next || '', password: who.password !== false }))
      }
      if (req.method !== 'POST') return send(405, 'method not allowed', 'text/plain; charset=utf-8')
      readBody(req, 4096).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        const form = new URLSearchParams(read.body)
        const out = access.login(pairsDir, form.get('password') || '', { who: String(addressOf(req) || 'unknown'), limiter: loginLimiter })
        const next = access.safeNext(form.get('next'), base)
        if (!out.ok) return send(out.status, access.loginPage({ action, next, password: access.readPassword(pairsDir) !== null, why: out.why }))
        return send(303, '', 'text/plain; charset=utf-8', { location: next, 'set-cookie': out.cookie })
      })
      return
    }
    if (!who.in) {
      if (req.method === 'GET' || req.method === 'HEAD') return send(401, access.loginPage({ action: `${base}_login`, next: String(req.url || ''), password: who.password }))
      return send(403, 'log in first: open this page in this browser and enter the hub password', 'text/plain; charset=utf-8')
    }

    // A LINK THAT PAIRS THE BROWSER OPENING IT (feat-review-link-pairs). The
    // links a session prints carry `?pair=<code>`. A good code sets a cookie
    // that admits this browser's writes to THIS spec; the redirect then takes
    // the code out of the address bar and the history. A bad code gets the
    // same redirect and no cookie, so the page still opens to read and the
    // route says nothing about which specs have a grant.
    if (req.method === 'GET' && route.kind === 'spec' && route.spec) {
      const [pathPart, queryPart] = String(req.url || '').split('?')
      const query = new URLSearchParams(queryPart || '')
      if (query.has(grantParam)) {
        const code = query.get(grantParam)
        query.delete(grantParam)
        let granted = null
        try {
          granted = grant ? grant.redeem(route.spec, code) : null
        } catch {
          granted = null
        }
        const rest = query.toString()
        return send(303, '', 'text/plain; charset=utf-8', {
          location: pathPart + (rest ? `?${rest}` : ''),
          ...(granted ? { 'set-cookie': grantCookie(route.spec, granted) } : {}),
        })
      }
    }

    // AN ANSWER TO A QUESTION (feat-spec-page-questions). The token admits it,
    // and it writes the question store only: the first answer wins and the
    // engine refuses the rest. A form post (the page works with script off) is
    // sent back to the Questions tab; a JSON post gets JSON.
    if (route.kind === 'answer') {
      if (req.method !== 'POST' || !answer) return send(404, 'not found', 'text/plain; charset=utf-8')
      const form = /application\/x-www-form-urlencoded/i.test(String(req.headers['content-type'] || ''))
      readBody(req).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let body
        if (form) {
          const q = new URLSearchParams(read.body)
          body = { ...answersFromForm(q), back: q.get('back') }
        } else {
          try {
            body = JSON.parse(read.body)
          } catch {
            return send(400, 'not JSON', 'text/plain; charset=utf-8')
          }
        }
        const out = answer(route.spec, body)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (out.error) {
          if (!form) return send(422, out.error, 'text/plain; charset=utf-8')
          return send(303, '', 'text/plain; charset=utf-8', { location: `${questionsUrl(token, route.spec, body.back)}&err=${remember(out.error)}` })
        }
        if (form) {
          const back = out.partial ? `${questionsUrl(token, route.spec, body.back)}&err=${remember(out.partial)}` : questionsUrl(token, route.spec, body.back)
          return send(303, '', 'text/plain; charset=utf-8', { location: back })
        }
        const json = out.answers ? { answers: out.answers, ...(out.partial ? { refused: out.partial } : {}) } : { code: out.code, id: out.id }
        return send(200, JSON.stringify(json), 'application/json; charset=utf-8')
      })
      return
    }

    // A REPLY FROM THE THREAD (feat-hub-thread), handled as an answer is: the
    // token admits it, the engine routes it, and a form post goes back to the
    // thread with any refusal shown there.
    // A SCREENSHOT, stored or read back (phase 5). The write is admitted as a
    // reply is, above; what it stores is checked by its bytes in attach.js.
    if (route.kind === 'attach') {
      if (req.method !== 'POST' || !attach) return send(404, 'not found', 'text/plain; charset=utf-8')
      readBody(req, require('./attach.js').MAX_ATTACH_BODY).then((read) => {
        if (read.error) return send(413, 'an image is at most 5 MB', 'text/plain; charset=utf-8')
        let body
        try {
          body = JSON.parse(read.body)
        } catch {
          return send(400, 'not JSON', 'text/plain; charset=utf-8')
        }
        const out = attach.store(route.spec, body && body.data)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (!out.ok) return send(out.status, out.reason, 'text/plain; charset=utf-8')
        return send(200, JSON.stringify({ id: out.id }), 'application/json; charset=utf-8')
      })
      return
    }
    if (route.kind === 'attachment') {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || !attach) return send(404, 'not found', 'text/plain; charset=utf-8')
      const img = attach.read(route.spec, route.id)
      if (!img) return send(404, 'not found', 'text/plain; charset=utf-8')
      return send(200, img.body, img.type, { 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400', 'content-disposition': 'inline' })
    }

    if (route.kind === 'reply') {
      if (req.method !== 'POST' || !reply) return send(404, 'not found', 'text/plain; charset=utf-8')
      const form = /application\/x-www-form-urlencoded/i.test(String(req.headers['content-type'] || ''))
      readBody(req).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let body
        if (form) {
          const q = new URLSearchParams(read.body)
          body = { item: q.get('item'), chip: q.get('chip'), note: q.get('note'), passId: q.get('passId'), queue: q.get('queue'), image: q.get('image') }
        } else {
          try {
            body = JSON.parse(read.body)
          } catch {
            return send(400, 'not JSON', 'text/plain; charset=utf-8')
          }
        }
        const out = reply(route.spec, body)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (out.error) {
          if (!form) return send(422, out.error, 'text/plain; charset=utf-8')
          return send(303, '', 'text/plain; charset=utf-8', { location: `${turnUrl(token, route.spec)}&err=${remember(out.error)}` })
        }
        if (form) return send(303, '', 'text/plain; charset=utf-8', { location: turnUrl(token, route.spec) })
        return send(200, JSON.stringify({ code: out.code || null, ...(out.state ? { state: out.state } : {}) }), 'application/json; charset=utf-8')
      })
      return
    }

    // A RUN CONTROL (feat-hub-run-controls): Pause, Stop or Resume, with the
    // note typed beside it. Paired only (above: not a grantable route). A
    // form post (script off) goes back to the thread; JSON gets JSON.
    if (route.kind === 'control') {
      if (req.method !== 'POST' || !control) return send(404, 'not found', 'text/plain; charset=utf-8')
      const form = /application\/x-www-form-urlencoded/i.test(String(req.headers['content-type'] || ''))
      readBody(req).then(async (read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let body
        if (form) {
          const q = new URLSearchParams(read.body)
          body = { control: q.get('control'), note: q.get('note') }
        } else {
          try {
            body = JSON.parse(read.body)
          } catch {
            return send(400, 'not JSON', 'text/plain; charset=utf-8')
          }
        }
        let out
        try {
          out = await control(route.spec, body)
        } catch (error) {
          out = { error: `the control failed: ${error.message}` }
        }
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (out.error) {
          if (!form) return send(422, out.error, 'text/plain; charset=utf-8')
          return send(303, '', 'text/plain; charset=utf-8', { location: `${turnUrl(token, route.spec)}&err=${remember(out.error)}` })
        }
        if (form) return send(303, '', 'text/plain; charset=utf-8', { location: turnUrl(token, route.spec) })
        return send(200, JSON.stringify({ state: out.state || null }), 'application/json; charset=utf-8')
      })
      return
    }

    // A STEP'S RESULT OR PRESS (phase 5), handled as an answer is: the token
    // admits it, it writes the steps store only, and a form post is sent back
    // to the step it came from.
    if (route.kind === 'step') {
      if (req.method !== 'POST' || !step) return send(404, 'not found', 'text/plain; charset=utf-8')
      const form = /application\/x-www-form-urlencoded/i.test(String(req.headers['content-type'] || ''))
      readBody(req).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let body
        if (form) {
          const q = new URLSearchParams(read.body)
          // Every field the form sent: a problem's `reason` and a message's
          // `blank:<Name>` fields ride beside the five every press has.
          body = Object.create(null)
          for (const [k, v] of q) if (!Object.hasOwn(body, k)) body[k] = v
        } else {
          try {
            body = JSON.parse(read.body)
          } catch {
            return send(400, 'not JSON', 'text/plain; charset=utf-8')
          }
        }
        const out = step(route.spec, body)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        const num = (v) => (/^\d{1,4}$/.test(String(v ?? '')) ? Number(v) : null)
        if (out.error) {
          if (!form) return send(422, out.error, 'text/plain; charset=utf-8')
          return send(303, '', 'text/plain; charset=utf-8', { location: `${stepUrl(token, route.spec, num(body.phase), num(body.step), body.back)}&err=${remember(out.error)}` })
        }
        if (form) return send(303, '', 'text/plain; charset=utf-8', { location: stepUrl(token, route.spec, out.phase, out.step, body.back) })
        return send(200, JSON.stringify(out), 'application/json; charset=utf-8')
      })
      return
    }

    // A spec's event stream: `change` whenever its review sidecars do (a
    // question, the turn, the gate, a pass, a step). No hook, or a spec this
    // server cannot resolve, is not found.
    if (route.kind === 'events') {
      if (req.method !== 'GET' || !watch) return send(404, 'not found', 'text/plain; charset=utf-8')
      return streamChanges(req, res, route.spec, watch) || send(404, 'not found', 'text/plain; charset=utf-8')
    }

    // THE TURN, as JSON (feat-turn-engine). A read only, admitted by the token
    // like every page. No turn posted answers `{ turn: null }`; a server built
    // without the hook is an older one and says not found.
    if (route.kind === 'turn') {
      if (req.method !== 'GET' || !turn) return send(404, 'not found', 'text/plain; charset=utf-8')
      const out = turn(route.spec)
      if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
      if (out.error) return send(422, out.error, 'text/plain; charset=utf-8')
      const body = out.turn ? { turn: out.turn, status: out.status || null, unread: out.unread || null } : { turn: null }
      return send(200, JSON.stringify(body), 'application/json; charset=utf-8')
    }

    // THE ONE WRITE PATH, and it writes to a holding area rather than to the
    // review. What a stranger on the network can do with it is queue a pass
    // that nobody will claim; the code is what decides whether it ever counts.
    if (req.method === 'POST' && route.kind === 'runmode') {
      // THE SECOND WRITE, and it is the token in the path that admits it, as
      // for every page here. It switches a run's mode and nothing else: no
      // verdict, no commit. Turning a run OFF is the reason it exists (a
      // phone stopping an autonomous run); turning it on starts autonomy only
      // from the next phase, so a page already waiting still owes its verdict.
      if (!runMode) return send(404, 'not found', 'text/plain; charset=utf-8')
      readBody(req).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let parsed
        try {
          parsed = JSON.parse(read.body)
        } catch {
          return send(400, 'not JSON', 'text/plain; charset=utf-8')
        }
        const out = runMode(route.spec, parsed)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (out.error) return send(422, out.error, 'text/plain; charset=utf-8')
        return send(200, JSON.stringify({ mode: out.mode }), 'application/json; charset=utf-8')
      })
      return
    }
    if (route.kind === 'runmode') return send(404, 'not found', 'text/plain; charset=utf-8')

    if (req.method === 'POST') {
      // A write to the index is not a write to a spec, and answering it any
      // differently from a GET would make this route an enumeration oracle.
      if (route.kind !== 'spec' || !receive) {
        return send(404, 'not found', 'text/plain; charset=utf-8')
      }
      readBody(req).then((read) => {
        if (read.error) return send(413, read.error, 'text/plain; charset=utf-8')
        let parsed
        try {
          parsed = JSON.parse(read.body)
        } catch {
          return send(400, 'not JSON', 'text/plain; charset=utf-8')
        }
        // The engine's own validator, and its own message. A pass arriving here
        // is exactly as untrusted as one arriving through a clipboard.
        const out = receive(route.spec, parsed)
        if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
        if (out.error) return send(422, out.error, 'text/plain; charset=utf-8')
        return send(200, JSON.stringify({ code: out.code, ...(out.state ? { state: out.state } : {}) }), 'application/json; charset=utf-8')
      })
      return
    }

    // THE READ THAT IS NOT A RENDER. It answers three words and never a diff,
    // so a page polling it costs the server a file read rather than a patch.
    //
    // A SERVER BUILT WITHOUT THE LOOKUP SAYS SO, rather than 404ing or falling
    // through to the diff page. An older daemon still running beside a newer
    // page is the ordinary way here, and both of those answers would be read as
    // something they are not — a 404 as "that pass does not exist", HTML as a
    // parse failure. `unknown` is the one answer that keeps the command on the
    // reader's screen, which is where it belongs when nothing can be
    // established.
    if (route.kind === 'pass') {
      const out = passState ? passState(route.spec, route.code) : null
      const state = out && typeof out.state === 'string' ? out.state : 'unknown'
      return send(200, JSON.stringify({ state }), 'application/json; charset=utf-8')
    }

    // ASYNC, unlike the diff page: the digest is the CLI's own answer, run in a
    // child process, so the one request waits and the server does not. A
    // server built without the hook is an older one, and says not found.
    if (route.kind === 'tada') {
      if (!tada) return send(404, 'not found', 'text/plain; charset=utf-8')
      Promise.resolve()
        .then(() => tada(route.search))
        .then(
          (out) => (out.html ? send(200, out.html) : send(out.status || 500, out.error, 'text/plain; charset=utf-8')),
          (err) => send(500, `render failed: ${err.message}`, 'text/plain; charset=utf-8'),
        )
      return
    }

    // A SERVER BUILT WITHOUT THE HOOKS is an older one, and says not found —
    // the same answer an unknown path gets.
    if (route.kind === 'run' || route.kind === 'snapshot') {
      const hook = route.kind === 'run' ? runPage : snapshot
      if (!hook) return send(404, 'not found', 'text/plain; charset=utf-8')
      try {
        const out = route.kind === 'run' ? hook(route.spec, { token }) : hook(route.spec, route.phase)
        return out && out.html ? send(200, out.html) : send(404, 'not found', 'text/plain; charset=utf-8')
      } catch (err) {
        return send(500, `render failed: ${err.message}`, 'text/plain; charset=utf-8')
      }
    }

    try {
      if (route.kind === 'index') return send(200, renderIndex(resolveEntries(), { token, epics: resolveEpics(), project }))
      const out = render(route.spec, { branch: route.branch, tab: route.tab, step: route.step || null, doc: route.doc || null, error: recall(route.err), cookie: req.headers.cookie || '', host: requestHost(req) })
      if (!out) return send(404, 'not found', 'text/plain; charset=utf-8')
      if (out.error) return send(409, out.error, 'text/plain; charset=utf-8')
      return send(200, out.html, undefined, out.cookie ? { 'set-cookie': out.cookie } : {})
    } catch (err) {
      // A render that throws is one spec's problem, not the server's — say so
      // and stay up, so the other specs remain readable.
      return send(500, `render failed: ${err.message}`, 'text/plain; charset=utf-8')
    }
  })
}

function startReviewServer(server, { port, host = '127.0.0.1' }) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve(server.address()))
  })
}

/**
 * The version of the package that OWNS a script — walk up to the nearest
 * `package.json` from the script's own directory.
 *
 * WHY NOT just report the running CLI's version: the CLI and the daemon are
 * routinely DIFFERENT PACKAGES. A superset distribution exposes the
 * `skitterspec` binary from its own package while `daemonScript` resolves the
 * daemon out of `node_modules/@skitterbyte/skitterspec`, so comparing one
 * against the other reports a mismatch that is never true and never goes away —
 * which, wired to a restart, is a server replaced on every single render.
 * Resolving from the script means both halves of the comparison are the same
 * question asked at two different times.
 *
 * Returns `null` rather than throwing or guessing. An unreadable package, an
 * absent one, a `version` that is not a string: each is a state where the
 * lookup could not see, and `staleServer` routes all of them to `unknown`.
 */
function engineVersionFor(scriptPath) {
  if (!scriptPath) return null
  let dir = path.dirname(path.resolve(scriptPath))
  // Bounded: stop at the filesystem root rather than trusting a break.
  for (let i = 0; i < 40; i++) {
    const candidate = path.join(dir, 'package.json')
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'))
      if (typeof parsed.version === 'string' && parsed.version) return parsed.version
      return null
    } catch {}
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
  return null
}

// Order two `X.Y.Z[-pre]` versions: negative, zero or positive, or null when
// either is not one. A release sorts after its own pre-releases, as in semver;
// pre-release labels compare as strings.
function compareVersions(a, b) {
  const parse = (v) => /^(\d+)\.(\d+)\.(\d+)(?:-([^+]+))?(?:\+.*)?$/.exec(v)
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return null
  for (let i = 1; i <= 3; i++) {
    if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i])
  }
  if (!x[4] !== !y[4]) return x[4] ? -1 : 1
  if (!x[4]) return 0
  return x[4] < y[4] ? -1 : x[4] > y[4] ? 1 : 0
}

/**
 * Is the running server executing the engine this one would start? Pure.
 *
 * THREE STATES, NOT TWO (`.claude/rules/negative-checks.md` rule 4). The third
 * is what this whole feature turns on: a server that recorded no version — every
 * server started before this shipped — is not stale, it is UNANSWERABLE, and the
 * caller must route it to inaction. Reading a missing record as "different, so
 * stale" would restart every healthy server on the first render after upgrading,
 * which is the accusation this check exists to avoid making.
 *
 * WHAT WOULD BLIND THIS: `recorded` is absent on a pre-feature server, and
 * `running` is null whenever `engineVersionFor` could not read a package at all
 * (a bundled build, an odd install layout). Both are answered `unknown`, and
 * neither is evidence of anything.
 *
 * AND A FOURTH, `newer`: the running server is a LATER engine than this one.
 * Replacing it would be a downgrade. That happened when a worktree pinned at an
 * old release ran its own older engine, and the shared server was restarted
 * from 2.19.0 down to 2.5.0. The caller adopts a newer server. Versions that
 * cannot be ordered (not `X.Y.Z[-pre]`) are `stale` as before, so this only
 * ever narrows a restart and never adds one.
 */
function staleServer(recorded, running, recordedMtime, runningMtime) {
  if (typeof recorded !== 'string' || !recorded) return 'unknown'
  if (typeof running !== 'string' || !running) return 'unknown'
  if (recorded !== running) return compareVersions(recorded, running) > 0 ? 'newer' : 'stale'

  // SAME VERSION IS NOT SAME CODE, which is the whole of this addition. The
  // daemon runs a built copy of the engine — in this repo a symlink to the
  // gitignored dist — so a rebuild moves the file without moving the version,
  // and a version-only comparison adopted a process running last week's code.
  // It cost two confidently wrong diagnoses in one session: a page reported as
  // 404ing that the new code serves, and a regression reported as unfixed that
  // had already been fixed.
  //
  // CANNOT TELL ADOPTS. A settings file written before this existed records no
  // mtime, and an unreadable script has none to offer — restarting a healthy
  // server over an absent field is the destructive reading, so an absent half
  // falls back to the version verdict (rule 4).
  const both = Number.isFinite(recordedMtime) && Number.isFinite(runningMtime)
  if (both && recordedMtime !== runningMtime) return 'stale'
  return 'current'
}

/**
 * The hooks `createReviewServer` needs, built once.
 *
 * WHY THIS IS A FUNCTION AND NOT INLINE IN THE ENTRY POINT. It used to be
 * inline, and the test suite built its own copy the same way — so the two
 * drifted independently, and a suite standing up its own wiring could be green
 * about a server nobody was shipping. That is exactly what happened: both
 * copies called `resolveSpec` with no `specless` map, every `/no-spec` page
 * 404'd, and nothing failed.
 *
 * THE SPECLESS MAP IS THE POINT. A `/no-spec` branch has a worktree and a
 * branch and no document anywhere under `specs/**`, so it can only ever be
 * resolved on the registry's word — which is a POSITIVE SIGNAL, and the reason
 * a typo still 404s (`.claude/rules/negative-checks.md` rule 1). Both resolvers
 * already took it; the server simply never passed it.
 */
function serverHooks(dir, config) {
  const git = rawGitReader(dir)
  const trimmedGit = (argv) => {
    const out = git(argv)
    return out == null ? null : String(out).trim() || null
  }

  // READ PER REQUEST, never cached. A branch provisioned after the daemon
  // started must be servable without restarting it — the same reason `dir` is
  // all the settings file stores. An unreadable registry is cannot-tell and
  // yields an empty map: the specless branches lose their pages, and every
  // ordinary spec carries on being served.
  const specless = () => {
    try {
      return readRegistry(dir, config).specless || {}
    } catch {
      return {}
    }
  }

  // The mode a spec would build in now, with where it came from — the run
  // index shows it beside the toggle. Any cannot-tell answers null, and the
  // page then says it cannot tell rather than guessing a mode.
  const effectiveMode = (outPath, one) => {
    try {
      const stateDir = stateDirOf(outPath)
      const run = readRun(stateDir, one.folder)
      if (run.corrupt) return null
      let overview = ''
      try {
        overview = fs.readFileSync(path.join(one.path, '00-overview.md'), 'utf8')
      } catch {
        // No overview is no header.
      }
      const r = resolveRun({ header: parseRunHeader(overview), config, active: run.record, user: readUserDefault(stateDir).value })
      return { mode: r.mode, modeFrom: r.modeFrom }
    } catch {
      return null
    }
  }

  const resolveOne = (folder) => {
    try {
      const found = resolveSpec(folder, dir, config, {
        searchDirs: [...liveWorktreePaths(trimmedGit)],
        specless: specless(),
      })
      // ITS OWN WORKTREE'S COPY WINS (feat-agent-feed). The primary checkout
      // is searched first, so once a spec has landed mid-flight (`/spec-land`)
      // the base branch's copy was read here: steps and verdicts were judged
      // against a phase list the branch had moved on from, and the agent
      // page, which reads the worktree like every engine command does, offered
      // what this server then refused. A worktree that does not hold the
      // folder keeps the first answer.
      const wt = found && found.worktreePath
      if (wt && path.resolve(wt) !== path.resolve(dir) && found.path && !path.resolve(found.path).startsWith(path.resolve(wt) + path.sep)) {
        try {
          const own = resolveSpec(folder, dir, config, { searchDirs: [...liveWorktreePaths(trimmedGit)], preferDirs: [wt], specless: specless() })
          if (own && own.path && path.resolve(own.path).startsWith(path.resolve(wt) + path.sep)) return own
        } catch {
          // cannot tell: keep what was found
        }
      }
      return found
    } catch {
      return null
    }
  }

  const resolveEntries = () =>
    servableSpecs(dir, config, trimmedGit, specless()).map((s) => {
      const one = resolveOne(s.folder)
      return {
        folder: s.folder,
        branch: one ? one.branch : '',
        totals: specSummary(one, dir, config),
      }
    })

  // Every provisioned spec's own copy — what an epic's members are read off.
  const worktrees = () =>
    allSpecs(dir, config, liveWorktreePaths(trimmedGit), specless())
      .filter((s) => !s.specless && s.worktreePath && s.worktreePath !== dir && fs.existsSync(s.worktreePath))
      .map((s) => worktreeOverview(s.projectPath || s.worktreePath, s.folder))
      .filter(Boolean)

  // The epic page, read per request like every other page. null — a 404 — when
  // no such epic exists and no spec names it; an unreadable base branch is a
  // 409 saying so, never an empty plan.
  const epicPage = (folder) => {
    let base
    try {
      base = resolveBaseBranch(config, trimmedGit)
    } catch (err) {
      return { error: `cannot tell — ${err.message}` }
    }
    const tree = epicTree(trimmedGit, base)
    if (!tree) return { error: `cannot tell — the base branch ${base} could not be read` }
    const inputs = { dir, config, base, ...tree, worktrees: worktrees(), branches: specBranchDocs(trimmedGit, config, base) }
    const answer = epicAnswer(folder, inputs, memberReaders({ ...inputs, git: trimmedGitReader, linkFor: (s) => encodeURIComponent(s) }))
    if (!answer.found && !answer.members.length) return null
    return { html: renderEpicPage(answer, { project: projectName(config) }) }
  }

  return {
    resolveEntries,
    // What the index calls this project. Read once: the server is per project.
    project: projectName(config),
    resolveEpics: () => {
      try {
        return epicsInFlight(worktrees())
      } catch {
        // The index is a doorway; an unreadable worktree costs a link, never the page.
        return []
      }
    },
    render: (folder, opts) => {
      // AN EPIC BEING WRITTEN KEEPS ITS AUTHORING PAGE. `/spec` renders a new
      // epic's own documents at this same address, with verdict buttons, and
      // that page must still be the one a reader gets while the documents are
      // uncommitted. Every other epic address is the epic page.
      //
      // A SPECLESS RECORD WINS OVER THE PREFIX (bug-specless-epic-prefix-404).
      // `isEpic` reads only the name, and `/no-spec epic-parent-snapshots` is a
      // chore branch with no epic overview: routed to the epic page, it 404'd.
      // The registry's record is a positive signal, so a name it claims is that
      // branch's page whatever it starts with.
      const one = resolveOne(folder)
      if (isEpic(folder) && !(one && one.specless)) {
        const view = one ? viewFor(dir, config, one, trimmedGit) : null
        if (!view || view.kind !== 'docs') return epicPage(folder)
      }
      // The other specs this server serves: a finished turn names the next
      // one that needs the reader (feat-turn-page `TDone`).
      const others = () => {
        try {
          return servableSpecs(dir, config, trimmedGit, specless()).map((s) => s.folder)
        } catch {
          return []
        }
      }
      return specPageFor(dir, config, one, { ...opts, others })
    },
    // THE LINK'S GRANT (feat-review-link-pairs), read per request like every
    // other sidecar. A spec this server cannot resolve has none, and
    // `review.pairByLink: false` turns the whole thing off.
    grant: {
      redeem: (folder, code) => {
        if (config.review && config.review.pairByLink === false) return null
        const one = resolveOne(folder)
        if (!one) return null
        const r = redeemGrant(reviewOutPath(dir, one.folder, null), one.folder, code)
        return r.ok ? r.token : null
      },
      allows: (folder, cookie) => {
        if (config.review && config.review.pairByLink === false) return false
        const one = resolveOne(folder)
        return one ? grantAllows(reviewOutPath(dir, one.folder, null), one.folder, cookie) : false
      },
    },
    receive: (folder, blob) => receivePass(dir, config, resolveOne(folder), blob),
    answer: (folder, body) => receiveAnswer(resolveOne(folder), dir, body),
    reply: (folder, body) => receiveReply(dir, config, resolveOne(folder), body),
    control: (folder, body) => receiveControl(dir, config, resolveOne(folder), body),
    attach: {
      store: (folder, data) => {
        const one = resolveOne(folder)
        return one ? require('./attach.js').storeImage(reviewOutPath(dir, one.folder, null), data) : null
      },
      read: (folder, id) => {
        const one = resolveOne(folder)
        return one ? require('./attach.js').readImage(reviewOutPath(dir, one.folder, null), id) : null
      },
    },
    step: (folder, body) => receiveStep(resolveOne(folder), dir, body),
    turn: (folder) => {
      const one = resolveOne(folder)
      if (!one) return null
      // The page polls this while an answer is in flight (feat-turn-page
      // decision 5), so it carries where the answer has got to as well.
      const ts = turnStateFor(dir, one)
      if (ts.read.corrupt) return { error: 'the turn is not readable JSON' }
      return ts.read.store ? { turn: ts.read.store, status: ts.status, unread: ts.unread } : { turn: null }
    },
    // The run index, built per request from the run record and the report
    // sidecar; a spec this daemon cannot resolve is a 404, not an empty run.
    runPage: (folder, { token: t = null } = {}) => {
      const one = resolveOne(folder)
      if (!one) return null
      const outPath = reviewOutPath(dir, one.folder, null)
      return { html: runIndexFor(outPath, one.folder, { token: t, project: projectName(config), effective: effectiveMode(outPath, one) }) }
    },
    // The run index's toggle (feat-spec-auto-command). `on`/`off` and the mode
    // names both read; anything else is refused and writes nothing.
    runMode: (folder, body) => {
      const one = resolveOne(folder)
      if (!one) return null
      const word = body && typeof body.mode === 'string' ? body.mode : ''
      const mode = { on: 'auto', off: 'supervised', auto: 'auto', supervised: 'supervised' }[word]
      if (!mode) return { error: `${word || 'nothing'} is not a mode — send on or off` }
      const out = applyModeSwitch(stateDirOf(reviewOutPath(dir, one.folder, null)), {
        spec: one.folder,
        specDir: one.path || null,
        mode,
        via: 'page',
        at: new Date().toISOString(),
        maxFixAttempts: resolveRun({ config }).maxFixAttempts,
      })
      return out.ok ? { mode } : { error: out.reason }
    },
    // A kept phase page is served as written — it is a record of what that
    // phase looked like, so re-rendering it from today's tree would defeat it.
    snapshot: (folder, phase) => {
      const one = resolveOne(folder)
      if (!one) return null
      try {
        return { html: fs.readFileSync(snapshotPath(reviewOutPath(dir, one.folder, null), phase), 'utf8') }
      } catch {
        return null
      }
    },
    // A spec this daemon cannot resolve is not a pass that was claimed — it is
    // a lookup that could not see, so it says nothing rather than reporting the
    // comfortable answer. Same rule the engine's own three states follow.
    // Calls `onChange` when one of the spec's review sidecars changes;
    // returns the stop, or null for a spec this daemon cannot resolve.
    watch: (folder, onChange) => {
      const one = resolveOne(folder)
      if (!one) return null
      return watchSidecars(path.dirname(reviewOutPath(dir, one.folder, null)), one.folder, onChange)
    },
    passState: (folder, code) => {
      const one = resolveOne(folder)
      if (!one) return { state: 'unknown' }
      return readPassState(reviewOutPath(dir, one.folder, null), one.folder, code)
    },
    // The ta-da page, scoped to THIS project's category, its recap read from
    // the same state folder the review notes live in.
    tada: (search) =>
      renderServedTada({
        dir,
        stateDir: path.join(dir, path.posix.dirname(config.registry) || '.spec-env'),
        search,
        project: projectName(config),
      }),
  }
}

module.exports = {
  stalledNoticeFor,
  nextUpFor,
  mintToken,
  readBody,
  MAX_PASS_BYTES,
  engineVersionFor,
  staleServer,
  specSummary,
  viewFor,
  headBranchOf,
  pageTiers,
  routeFor,
  renderIndex,
  servableSpecs,
  serverHooks,
  renderSpecPage,
  buttonsForView,
  receivePass,
  receiveAnswer,
  receiveReply,
  receiveControl,
  controlStateFor,
  pickedFor,
  answersFromForm,
  specAgentFor,
  specAgentLinkFor,
  requestHost,
  specPageFor,
  receiveStep,
  turnRefusal,
  createReviewServer,
  watchSidecars,
  startReviewServer,
}

// Entry point: run detached by the CLI, reading its settings from a file so a
// restart is a rewrite of that file — the same contract `proxy.js` uses. Only
// `dir` is stored, never a snapshot of the specs: resolving per request is what
// keeps a spec provisioned after the server started from being invisible to it.
if (require.main === module) {
  const settingsFile = process.argv[2]
  if (!settingsFile) {
    process.stderr.write('serve: usage: node serve.js <settingsFile>\n')
    process.exit(1)
  }
  const { dir, port, host, token } = JSON.parse(fs.readFileSync(settingsFile, 'utf-8'))
  const { config } = loadEnvConfig(dir)
  // `dir` is the project folder the CLI anchored on; re-derive where it sits in
  // its repo so worktree paths resolve beside the repo, as the CLI's do.
  attachProject(config, primaryAnchor(dir, trimmedGitReader(dir)))
  // The hub's pairings decide which other devices may write (phase 3).
  const server = createReviewServer({ ...serverHooks(dir, config), token, pairsDir: require('../hub/server.js').hubStateDir() })
  startReviewServer(server, { port, host }).then(
    () => {},
    (err) => {
      process.stderr.write(`serve: ${err.message}\n`)
      process.exit(1)
    },
  )
  const shutdown = () => server.close(() => process.exit(0))
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
