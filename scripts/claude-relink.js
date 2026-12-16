'use strict'

// Restore this repo's dogfood convention: `.claude/skills/*` and `.claude/rules/*`
// are symlinks into the shipped assets, so editing an asset is immediately live.
// `.claude/hooks/*` and `.claude/commands/*` are COPIES kept equal to their
// assets, and `.claude/settings.json` registers every hook the engine lists
// (chore-relink-hooks-commands) — see "The copy lanes" below.
// `skitterspec update` knows nothing about that and should not — skills are
// COPIES in a consumer by design — so a newly shipped skill lands here as a real
// file, works perfectly, and is silently frozen against further asset edits.
// `/spec-list` and `/spec-claim` arrived that way and nobody noticed.
//
// `claude-links.test.js` is the guard; this is the one command that fixes what it
// reports. Both import the discovery below, deliberately: a fixer that disagreed
// with the guard would produce a repo that fails the check it just "fixed".
//
// Not wired into `dev:link`. That script's job is a CONSUMER's node_modules and
// has nothing to do with this repo's `.claude/`.

const fs = require('node:fs')
const path = require('node:path')
const { ALL_DISTS } = require('./build-dist.js')

const ROOT = path.join(__dirname, '..')

// Packages whose `assets/` is composed build output, and gitignored with it.
// Anything scanning `packages/*/assets` has to skip them or its answer depends on
// whether the reader has run a build.
const BUILT = new Set(Object.keys(ALL_DISTS))

// What this repo SHIPS, read from the source packages rather than from a list.
// A skill added tomorrow is in scope the moment its asset exists — which is the
// whole point, since the fault being fixed is a NEWLY shipped skill.
function shipped(kind, isEntry, root = ROOT) {
  const found = new Map()
  const packages = path.join(root, 'packages')
  if (!fs.existsSync(packages)) return found
  for (const pkg of fs.readdirSync(packages)) {
    if (BUILT.has(pkg)) continue
    const dir = path.join(packages, pkg, 'assets', kind)
    if (!fs.existsSync(dir)) continue
    for (const name of fs.readdirSync(dir)) {
      if (isEntry(path.join(dir, name), name)) found.set(name, pkg)
    }
  }
  return found
}

const shippedSkills = (root) => shipped('skills', (p) => fs.existsSync(path.join(p, 'SKILL.md')), root)
const shippedRules = (root) => shipped('rules', (_p, name) => name.endsWith('.md'), root)
const shippedHooks = (root) => shipped('hooks', (_p, name) => name.endsWith('.cjs'), root)
const shippedCommands = (root) => shipped('commands', (_p, name) => name.endsWith('.md'), root)

// The install convention, LEARNED from the links already in place rather than
// hardcoded — the two trees genuinely differ. Skills point at the built
// distribution (`packages/skitterspec-linear/assets/skills/<name>`, seams already
// composed away); rules point at their SOURCE package, because a rule has no
// seams to compose. Hardcoding either would confidently link the other kind into
// a directory that does not exist.
//
// The candidate is VERIFIED before it is returned, and that is not belt-and-
// braces. `readdirSync` is alphabetical, so the first link under `.claude/skills`
// is `commit` — which points into `node_modules/@skitterbyte/skittership`, a
// package containing no other skill. Taking the first sibling therefore produced
// a target that does not exist, and acting on it would trade a frozen skill for
// an unloadable one. When nothing verifies, this returns null and the caller
// reports rather than guesses.
function linkTargetFor(installDir, name) {
  let entries
  try {
    entries = fs.readdirSync(installDir)
  } catch {
    return null
  }
  for (const sibling of entries) {
    if (sibling === name) continue
    const p = path.join(installDir, sibling)
    if (!fs.lstatSync(p).isSymbolicLink()) continue
    const target = path.join(path.dirname(fs.readlinkSync(p)), name)
    if (fs.existsSync(path.resolve(installDir, target))) return target
  }
  return null
}

// Byte-identical? Files compare by content, directories by entry set and then
// recursively. This is what separates "a copy waiting to become a link" from
// "somebody's edit", and getting it wrong in the permissive direction destroys
// work that exists nowhere else.
function sameTree(a, b) {
  let sa, sb
  try {
    sa = fs.statSync(a)
    sb = fs.statSync(b)
  } catch {
    return false
  }
  if (sa.isFile() && sb.isFile()) return fs.readFileSync(a).equals(fs.readFileSync(b))
  if (!sa.isDirectory() || !sb.isDirectory()) return false
  const ea = fs.readdirSync(a).sort()
  const eb = fs.readdirSync(b).sort()
  if (ea.length !== eb.length || ea.some((n, i) => n !== eb[i])) return false
  return ea.every((n) => sameTree(path.join(a, n), path.join(b, n)))
}

// Classify every shipped name against what is installed. Five states, and only
// one of them is actionable — the rest are reported, never acted on.
//
//   linked     already a symlink; nothing to do
//   link       shipped, composed by the distribution, and NOT INSTALLED AT ALL.
//              This was `absent` once, on the reasoning that not every
//              distribution installs every skill — true of a consumer, and not
//              of this repo, where the dogfood convention is that everything
//              shipped is linked. `/spec-reviewed` landed on `main` and could
//              not be invoked, while this said "nothing to do" and the guard
//              agreed. The tell is a RESOLVABLE TARGET: something to point at
//              means the link is missing; nothing to point at means the skill
//              is genuinely not part of this install.
//   absent     shipped but with no target to point at — not composed by the
//              distribution that `.claude/` links into. The ordinary state, and
//              still skipped, per `.claude/rules/negative-checks.md` rule 4.
//   relink     a real file whose content MATCHES its target — safe to replace
//   edited     a real file whose content DIFFERS — somebody's work. Refused.
//   no-target  no sibling link to learn the convention from, so the target
//              cannot be established. Refused rather than guessed.
//
// And two for an entry whose asset carries the `{{exec}}` runner token. Those
// must be COPIES, rendered for this checkout, exactly like `.claude/commands/`:
// a link would hand Claude a skill telling it to run a program called
// `{{exec}}`.
//
//   rendered   a real copy with the token filled; nothing to do
//   render     a link, a missing entry, or a copy still holding the token —
//              actionable: copy the asset and fill the token
function planRelink(names, installDir) {
  const out = []
  for (const name of names) {
    const p = path.join(installDir, name)
    const rendered = renderedPlan(p, installDir, name)
    if (rendered) {
      out.push(rendered)
      continue
    }
    let st
    try {
      st = fs.lstatSync(p)
    } catch {
      // Nothing installed under this name. Whether that is a gap or the
      // ordinary state turns on whether there is anything to point at, and
      // `linkTargetFor` verifies its candidate before returning it — so a
      // target here is evidence rather than a guess.
      const target = linkTargetFor(installDir, name)
      out.push(target ? { name, target, state: 'link' } : { name, state: 'absent' })
      continue
    }
    if (st.isSymbolicLink()) {
      out.push({ name, state: 'linked' })
      continue
    }
    const target = linkTargetFor(installDir, name)
    if (!target) {
      out.push({ name, state: 'no-target' })
      continue
    }
    const resolved = path.resolve(installDir, target)
    out.push({ name, target, state: sameTree(p, resolved) ? 'relink' : 'edited' })
  }
  return out
}

// Does this tree hold the runner token anywhere? A skill is a directory, a
// rule a file.
function holdsExec(p) {
  let st
  try {
    st = fs.statSync(p)
  } catch {
    return false
  }
  if (st.isFile()) return p.endsWith('.md') && fs.readFileSync(p, 'utf8').includes('{{exec}}')
  if (!st.isDirectory()) return false
  return fs.readdirSync(p).some((n) => holdsExec(path.join(p, n)))
}

// The plan for an entry whose asset carries the token, or null when it does
// not (the ordinary case, decided by the link rules above). The target comes
// from the entry's own link where it is one, else from a sibling's.
function renderedPlan(p, installDir, name) {
  let st = null
  try {
    st = fs.lstatSync(p)
  } catch {
    /* not installed */
  }
  const target =
    st && st.isSymbolicLink() ? fs.readlinkSync(p) : linkTargetFor(installDir, name) || sourceTargetFor(installDir, name)
  if (!target || !holdsExec(path.resolve(installDir, target))) return null
  const root = path.resolve(installDir, '..', '..')
  if (st && !st.isSymbolicLink() && sameRendered(p, path.resolve(installDir, target), root)) {
    return { name, target, state: 'rendered' }
  }
  return { name, target, state: 'render' }
}

// Is this copy exactly the asset with its token filled for this checkout? A
// copy that has drifted from a since-edited asset is stale, and re-rendering it
// loses nothing: the copy is generated, never hand-edited.
function sameRendered(copy, asset, root) {
  const { renderExec } = require(path.join(__dirname, '..', 'packages', 'common', 'src', 'init.js'))
  let sc, sa
  try {
    sc = fs.statSync(copy)
    sa = fs.statSync(asset)
  } catch {
    return false
  }
  if (sc.isFile() && sa.isFile()) {
    const want = fs.readFileSync(asset, 'utf8')
    return fs.readFileSync(copy, 'utf8') === (asset.endsWith('.md') ? renderExec(want, root) : want)
  }
  if (!sc.isDirectory() || !sa.isDirectory()) return false
  const ec = fs.readdirSync(copy).sort()
  const ea = fs.readdirSync(asset).sort()
  if (ec.length !== ea.length || ec.some((n, i) => n !== ea[i])) return false
  return ec.every((n) => sameRendered(path.join(copy, n), path.join(asset, n), root))
}

// A rendered copy has no link of its own to read the target back from, and a
// sibling's convention can name the wrong package — the rules lane links into
// `packages/common`, while a provider's rule lives in its own package. So look
// the entry up in the source packages that ship it. Only reached for a copy,
// and only trusted when the asset found carries the token.
function sourceTargetFor(installDir, name) {
  const root = path.resolve(installDir, '..', '..')
  const kind = path.basename(installDir)
  const packages = path.join(root, 'packages')
  let pkgs
  try {
    pkgs = fs.readdirSync(packages)
  } catch {
    return null
  }
  // Several providers ship a rule by the same name; the one this checkout
  // installs is the provider its skills link into.
  const provider = installedProvider(root)
  pkgs.sort((x, y) => (y === provider) - (x === provider))
  for (const pkg of pkgs) {
    if (BUILT.has(pkg)) continue
    const asset = path.join(packages, pkg, 'assets', kind, name)
    if (fs.existsSync(asset) && holdsExec(asset)) return path.relative(installDir, asset)
  }
  return null
}

// The provider whose distribution `.claude/skills` links into, or null.
function installedProvider(root) {
  const skills = path.join(root, '.claude', 'skills')
  let entries
  try {
    entries = fs.readdirSync(skills)
  } catch {
    return null
  }
  for (const e of entries) {
    const p = path.join(skills, e)
    if (!fs.lstatSync(p).isSymbolicLink()) continue
    const m = /packages[\\/]skitterspec-([a-z-]+)[\\/]/.exec(fs.readlinkSync(p))
    if (m) return m[1]
  }
  return null
}

// Copy an asset over the entry and fill its token for this checkout — the same
// render `skitterspec update` gives a consumer.
function renderCopy(target, p, root) {
  const { renderExec } = require(path.join(__dirname, '..', 'packages', 'common', 'src', 'init.js'))
  fs.rmSync(p, { recursive: true, force: true })
  fs.cpSync(target, p, { recursive: true, dereference: true })
  const fill = (q) => {
    if (fs.statSync(q).isDirectory()) return fs.readdirSync(q).forEach((n) => fill(path.join(q, n)))
    if (q.endsWith('.md')) fs.writeFileSync(q, renderExec(fs.readFileSync(q, 'utf8'), root))
  }
  fill(p)
}

// The two actionable states, and they end the same way: a symlink where one
// belongs. `relink` replaces a stale copy, `link` creates one that was never
// installed — and `rmSync` with `force` is already a no-op on a path that is not
// there, so the difference is in the classification rather than here.
//
// Returns what it did, so the CLI reports rather than the function printing.
const ACTIONABLE = new Set(['relink', 'link', 'render'])

function applyRelink(plan, installDir, root = ROOT) {
  const done = []
  for (const item of plan) {
    if (!ACTIONABLE.has(item.state)) continue
    const p = path.join(installDir, item.name)
    if (item.state === 'render') {
      renderCopy(path.resolve(installDir, item.target), p, root)
      done.push(item.name)
      continue
    }
    fs.rmSync(p, { recursive: true, force: true })
    fs.symlinkSync(item.target, p)
    done.push(item.name)
  }
  return done
}

// --- The copy lanes: hooks and commands (chore-relink-hooks-commands) --------
//
// Neither is ever a link. A command carries an `{{exec}}` placeholder filled at
// install time, so linking one ships a command that tries to run a program
// called `{{exec}}`. A hook is a GUARD: linked, a branch editing one would run
// its half-finished version, and a broken guard fails open. So both are real
// files, and what keeps them honest is a byte comparison against the asset — a
// hook as shipped, a command as `renderExec` fills it for this checkout.
//
// Nothing kept them current before this. `main-guard.cjs` and `review-gate.cjs`
// sat a hundred lines behind what shipped, without the worktree engine lookup,
// so this repo's own guards failed open in a `--docs` worktree; three hooks
// were never installed; and nothing was red.

// What the installed file must hold, as bytes.
function wantedCopy(asset, root) {
  if (!asset.endsWith('.md')) return fs.readFileSync(asset)
  const { renderExec } = require(path.join(__dirname, '..', 'packages', 'common', 'src', 'init.js'))
  return Buffer.from(renderExec(fs.readFileSync(asset, 'utf8'), root))
}

// Classify every shipped name against the copy installed. Two states:
//
//   current   a real file holding exactly what the asset renders to
//   copy      missing, a link, or different — actionable: write it
//
// `names` is a shipped map (name -> package), so the asset is looked up where
// it ships rather than learned from a sibling.
//
// THERE IS NO `edited` STATE, deliberately. The link lanes refuse a copy that
// differs, because there it may be someone's work. Here the copy is generated:
// the place to edit a hook or a command is its asset, and a difference means
// the asset moved on.
//
// WHAT THIS NEVER SEES: a file in the install dir that no package ships. It is
// not in `names`, so it is neither reported nor removed — a repo-local hook or
// command can be there on purpose (`.claude/rules/negative-checks.md` rule 4).
function planCopies(names, installDir, root = ROOT) {
  const kind = path.basename(installDir)
  const out = []
  for (const [name, pkg] of names) {
    const asset = path.join(root, 'packages', pkg, 'assets', kind, name)
    const p = path.join(installDir, name)
    let current = false
    try {
      current = fs.lstatSync(p).isFile() && fs.readFileSync(p).equals(wantedCopy(asset, root))
    } catch {
      /* not installed */
    }
    out.push({ name, asset, state: current ? 'current' : 'copy' })
  }
  return out
}

function applyCopies(plan, installDir, root = ROOT) {
  const done = []
  for (const item of plan) {
    if (item.state !== 'copy') continue
    const p = path.join(installDir, item.name)
    const want = wantedCopy(item.asset, root)
    fs.mkdirSync(installDir, { recursive: true })
    fs.rmSync(p, { recursive: true, force: true })
    fs.writeFileSync(p, want)
    done.push(item.name)
  }
  return done
}

// The hooks the engine lists that `.claude/settings.json` does not register,
// by key. A hook file nothing registers never fires, so the copy lane alone
// would leave a guard installed and off.
//
// The test for "registered" is the engine's own (`registeredHooks`, matched on
// the script path), so an entry someone wrapped or re-timed counts as present,
// exactly as `ensureHooks` treats it.
//
// THREE ANSWERS, not two. A settings file that is there but cannot be parsed
// says nothing about what it registers, so it is `malformed` with nothing
// listed — and `ensureHooks` leaves such a file alone for the same reason.
// The project's config, for the hooks that register only on a setting (the
// agent heartbeat, in agent mode). One that will not load is no config, so
// only the unconditional hooks are expected, as `ensureHooks` registers them.
function projectConfig(root) {
  try {
    return require(path.join(__dirname, '..', 'packages', 'common', 'src', 'env', 'config.js')).loadEnvConfig(root).config
  } catch {
    return null
  }
}

function planRegistrations(root = ROOT) {
  const { hooksFor, registeredHooks, settingsPath } = require(
    path.join(__dirname, '..', 'packages', 'common', 'src', 'env', 'hooks.js'),
  )
  const HOOKS = hooksFor(projectConfig(root))
  const all = HOOKS.map((h) => h.key)
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(settingsPath(root), 'utf8'))
  } catch (error) {
    return error.code === 'ENOENT' ? { reason: 'absent', missing: all } : { reason: 'malformed', missing: [] }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { reason: 'malformed', missing: [] }
  const hooks = parsed.hooks && typeof parsed.hooks === 'object' ? parsed.hooks : {}
  const missing = HOOKS.filter((h) => {
    const registered = registeredHooks(hooks[h.event], h)
    return !registered.length || registered.some((r) => !r.command.includes(h.script))
  }).map((h) => h.key)
  return { reason: 'ok', missing }
}

// Register what is missing, through the engine's own merge — never a second
// copy of it.
function applyRegistrations(root = ROOT) {
  const { ensureHooks } = require(path.join(__dirname, '..', 'packages', 'common', 'src', 'env', 'hooks.js'))
  return ensureHooks(root, { config: projectConfig(root) })
}

// --- The core-docs lane (bug-relink-skips-core-docs) ------------------------
//
// `specs/.core/` holds the managed docs a distribution installs beside the
// project's config: `env.config.md`, `SETUP.md`, `<provider>.config.md` and
// the `.example` configs. `skitterspec update` keeps them current in a
// project, and it can never apply here (this repo turns it off), and nothing
// else did: `env.config.md` sat hundreds of lines behind what ships.
//
// They are COPIES, like hooks and commands, of the COMPOSED asset: the source
// under `packages/common/assets/core/` still carries its seams, so the copy is
// taken from the distribution of the provider this repo runs, composed into a
// temporary folder here rather than read from a build that may be stale or
// absent (CI tests without building).
//
// WHAT THIS NEVER TOUCHES: a live config (`*.json`, no `.example`), which is
// the project's own, and any file the distribution does not ship.
const CORE_DOC = /\.(md|example)$/

// The provider this repo runs, from the config file only a provider writes
// (`specs/.core/<provider>.config.json`), or null. Zero or two such files is
// cannot-tell, and the lane then does nothing (`negative-checks.md` rule 4).
function coreProvider(root = ROOT) {
  let names
  try {
    names = fs.readdirSync(path.join(root, 'specs', '.core'))
  } catch {
    return null
  }
  const NOT_PROVIDERS = new Set(['env', 'gating', 'products'])
  const found = names
    .map((n) => /^([a-z][a-z0-9-]*)\.config\.json$/.exec(n))
    .filter((m) => m && !NOT_PROVIDERS.has(m[1]) && fs.existsSync(path.join(root, 'packages', m[1], 'src', 'config.js')))
    .map((m) => m[1])
  return found.length === 1 ? found[0] : null
}

// Compose that provider's distribution into a temporary folder and hand back
// its `assets/core`, with the cleanup. Null when there is no provider to name.
function composedCore(root = ROOT) {
  const provider = coreProvider(root)
  if (!provider) return null
  const { buildProvider } = require('./build-dist.js')
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'relink-core-'))
  try {
    buildProvider(provider, `skitterspec-${provider}`, tmp)
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true })
    throw error
  }
  return { provider, dir: path.join(tmp, 'assets', 'core'), cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) }
}

// Classify every shipped core doc against `installDir` (the project's
// `specs/.core`): `current` when the installed file holds what the composed
// asset renders to, else `copy`. Pure over the two folders.
function planCoreDocs(composedDir, installDir, root = ROOT) {
  let names
  try {
    names = fs.readdirSync(composedDir).filter((n) => CORE_DOC.test(n)).sort()
  } catch {
    return []
  }
  return names.map((name) => {
    const asset = path.join(composedDir, name)
    const p = path.join(installDir, name)
    let current = false
    try {
      current = fs.lstatSync(p).isFile() && fs.readFileSync(p).equals(wantedCopy(asset, root))
    } catch {
      /* not installed */
    }
    return { name, asset, state: current ? 'current' : 'copy' }
  })
}

function copyLanes(root = ROOT) {
  const claude = path.join(root, '.claude')
  return [
    { label: 'hooks', dir: path.join(claude, 'hooks'), names: () => shippedHooks(root) },
    { label: 'commands', dir: path.join(claude, 'commands'), names: () => shippedCommands(root) },
  ]
}

// The two LINK lanes. Hooks and commands are the copy lanes above.
function lanes(root = ROOT) {
  const claude = path.join(root, '.claude')
  return [
    { label: 'skills', dir: path.join(claude, 'skills'), names: () => shippedSkills(root) },
    { label: 'rules', dir: path.join(claude, 'rules'), names: () => shippedRules(root) },
  ]
}

function run({ dryRun = false, root = ROOT, log = console.log } = {}) {
  let relinked = 0
  let refused = 0
  for (const lane of lanes(root)) {
    const plan = planRelink(lane.names().keys(), lane.dir)
    const todo = plan.filter((i) => ACTIONABLE.has(i.state))
    const bad = plan.filter((i) => i.state === 'edited' || i.state === 'no-target')

    if (todo.length) {
      // "linking" covers both actionable states honestly: one replaces a stale
      // copy and one creates what was never there, and both end as a symlink.
      log(`\n${lane.label}: ${dryRun ? 'would link' : 'linking'} ${todo.length}`)
      for (const i of todo) log(`  ${i.name} ${i.state === 'render' ? '<= (rendered copy of)' : '->'} ${i.target}`)
      if (!dryRun) applyRelink(todo, lane.dir, root)
      relinked += todo.length
    }
    for (const i of bad) {
      refused += 1
      log(
        i.state === 'edited'
          ? `\n${lane.label}: REFUSED ${i.name} — it differs from ${i.target}.\n` +
              `  That is an edit, not a stale copy. Linking it would destroy the change.\n` +
              `  Diff it against the asset, then delete it and re-run.`
          : `\n${lane.label}: REFUSED ${i.name} — no sibling link to learn the target from.\n` +
              `  Link one entry by hand first, then re-run.`,
      )
    }
  }
  let copied = 0
  for (const lane of copyLanes(root)) {
    const todo = planCopies(lane.names(), lane.dir, root).filter((i) => i.state === 'copy')
    if (!todo.length) continue
    log(`\n${lane.label}: ${dryRun ? 'would copy' : 'copying'} ${todo.length}`)
    for (const i of todo) log(`  ${i.name} <= ${path.relative(root, i.asset)}`)
    if (!dryRun) applyCopies(todo, lane.dir, root)
    copied += todo.length
  }

  // The core docs, from the provider's distribution composed for this run.
  const core = composedCore(root)
  if (core) {
    try {
      const installDir = path.join(root, 'specs', '.core')
      const todo = planCoreDocs(core.dir, installDir, root).filter((i) => i.state === 'copy')
      if (todo.length) {
        log(`\ncore docs (${core.provider}): ${dryRun ? 'would copy' : 'copying'} ${todo.length}`)
        for (const i of todo) log(`  specs/.core/${i.name} <= skitterspec-${core.provider} assets/core`)
        if (!dryRun) applyCopies(todo, installDir, root)
        copied += todo.length
      }
    } finally {
      core.cleanup()
    }
  }

  let registered = 0
  const settings = planRegistrations(root)
  if (settings.reason === 'malformed') {
    refused += 1
    log(
      '\nsettings: REFUSED .claude/settings.json — it is not parseable JSON.\n' +
        '  Which hooks it registers cannot be told, and rewriting it would lose the rest of it.\n' +
        '  Fix the file, then re-run.',
    )
  } else if (settings.missing.length) {
    log(`\nsettings: ${dryRun ? 'would register' : 'registering'} ${settings.missing.length}`)
    for (const key of settings.missing) log(`  ${key}`)
    if (!dryRun) applyRegistrations(root)
    registered = settings.missing.length
  }

  if (!relinked && !refused && !copied && !registered) {
    log(
      'claude-relink: nothing to do — every shipped skill and rule is linked, ' +
        'every hook, command and core doc is current, every hook is registered.',
    )
  } else if (!dryRun) {
    const did = [
      relinked && `relinked ${relinked}`,
      copied && `copied ${copied}`,
      registered && `registered ${registered}`,
    ].filter(Boolean)
    if (did.length) log(`\nclaude-relink: ${did.join(', ')}.`)
  }
  return { relinked, refused, copied, registered }
}

module.exports = {
  BUILT,
  shippedSkills,
  shippedRules,
  shippedHooks,
  shippedCommands,
  linkTargetFor,
  sameTree,
  planRelink,
  ACTIONABLE,
  applyRelink,
  holdsExec,
  planCopies,
  applyCopies,
  coreProvider,
  composedCore,
  planCoreDocs,
  planRegistrations,
  applyRegistrations,
  copyLanes,
  lanes,
  run,
}

// CLI: node scripts/claude-relink.js [--dry-run]
//
// Applies by DEFAULT rather than making `--dry-run` the default and an
// `--apply` flag the way to mean it. The usual argument for a preview-first
// default is that a mistake is expensive; here it cannot be, because the only
// things this replaces are a file already byte-identical to what it links to,
// and a generated copy of a hook or command. Everything with anything to lose
// is refused. A repair command that repairs
// nothing until you find the second flag is the worse trade.
if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run')
  const { refused } = run({ dryRun })
  // Non-zero on a refusal: something needs a person, and a repair tool that
  // exits 0 having repaired nothing is how that goes unread in a script.
  process.exit(refused ? 1 : 0)
}
