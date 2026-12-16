'use strict'

// This repo dogfoods itself: `.claude/skills/*` are tracked symlinks into the
// built distribution, so an edited asset is live without reinstalling. Nothing
// creates or reconciles them — they are committed by hand — which means a
// retired skill leaves a symlink pointing at a directory that no longer exists.
// It happened the moment `feat-script-only-commands` moved two skills to
// `.claude/commands/`, and nothing noticed.
//
// A dangling link is not cosmetic here: `.claude/` is what the agent reads, so a
// broken entry is a skill the tool believes it has and cannot load.

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  shippedSkills,
  shippedRules,
  linkTargetFor,
  planRelink,
} = require('./claude-relink.js')

const ROOT = path.join(__dirname, '..')
const CLAUDE = path.join(ROOT, '.claude')

// The expected set and the target convention come from `claude-relink.js` — the
// command that FIXES what this file reports. Sharing them is deliberate: defined
// twice, the guard and the fixer drift, and the failure mode is a repo that still
// fails the check it was just told to run the fixer for.

// The check, as a function of (names, install dir) rather than inline — so the
// fires/stays-silent cases at the bottom can feed it a fixture instead of
// breaking this repo's own `.claude/`. A test that unlinks a real skill and then
// throws leaves the checkout without that skill.
//
// WHAT WOULD MAKE THIS LIE: a name that is shipped but NOT installed. That is an
// ordinary state — not every distribution installs every skill — so it is skipped
// rather than accused (`.claude/rules/negative-checks.md` rule 4: route the
// cannot-tell case to inaction). The cost of the other default is a red suite on
// a healthy partial install.
// An entry whose asset carries the `{{exec}}` token is the exception: it must
// be a rendered COPY, like a command, and `planRelink` is what says so — a
// link there, or a copy still holding the token, is the fault instead.
function copiesWhereLinksBelong(names, installDir) {
  const bad = []
  for (const name of names) {
    const p = path.join(installDir, name)
    let st
    try {
      st = fs.lstatSync(p)
    } catch {
      continue // not installed here — see above
    }
    const [plan] = planRelink([name], installDir)
    if (plan.state === 'rendered') continue
    if (plan.state === 'render' || !st.isSymbolicLink()) bad.push(name)
  }
  return bad
}

// The repair, named in the failure message rather than left to the reader.
//
// The target is resolved by `linkTargetFor`, which VERIFIES it — and that matters
// because the first version of this hint did not. `readdirSync` is alphabetical,
// so the first link under `.claude/skills` is `commit`, pointing into
// `node_modules/@skitterbyte/skittership` — a package with no other skill. The
// hint therefore named a target that does not exist, and following it would have
// replaced a frozen skill with a DANGLING one: strictly worse than the fault
// being reported. When nothing verifies, say the shape rather than invent a
// command.
function repairHint(installDir, name) {
  const rel = path.relative(ROOT, path.join(installDir, name))
  const target = linkTargetFor(installDir, name)
  if (!target) return `${rel} must be a symlink into the shipped asset`
  return `pnpm relink   (or: rm "${rel}" && ln -s "${target}" "${rel}")`
}

// Every symlink under `.claude/`, with the target it names. Uses lstat so the
// links themselves are seen rather than followed.
function links(dir, out = []) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isSymbolicLink()) out.push(p)
    else if (e.isDirectory()) links(p, out)
  }
  return out
}

// A positive precondition: if this ever finds nothing, the dogfood setup changed
// shape and the guard below is measuring an empty set rather than passing.
test('the repo really is dogfood-linked', () => {
  const found = links(CLAUDE)
  assert.ok(found.length > 5, `expected .claude symlinks, found ${found.length}`)
})

test('no symlink under .claude/ points at a missing target', { skip: process.platform === 'win32' && 'git on Windows creates these links at checkout, before node_modules exists, as file links that never resolve to a directory' }, () => {
  const broken = links(CLAUDE)
    .filter((p) => !fs.existsSync(p))
    .map((p) => `${path.relative(ROOT, p)} -> ${fs.readlinkSync(p)}`)
  assert.deepStrictEqual(
    broken,
    [],
    `dangling .claude symlink(s) — the target was retired but the link was not:\n  ${broken.join('\n  ')}`,
  )
})

// Commands are the DELIBERATE exception to the symlink pattern, and the reason
// is worth stating because "make it consistent with the skills" is the obvious
// wrong move — it was made while fixing this very bug, and caught only by a
// merge conflict.
//
// A skill asset is complete once build-dist composes its seams away, so a link to
// it is live and correct. A command asset is NOT complete: it carries an
// `{{exec}}` placeholder that `renderCommand` fills at INSTALL time with the
// package manager detected from the lockfile. Link it and the placeholder reaches
// the live file, so `/spec-connect` would try to run a program called `{{exec}}`.
test('commands are installed copies, never links, and carry no placeholder', () => {
  const dir = path.join(CLAUDE, 'commands')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')) : []
  assert.ok(files.length, '.claude/commands is populated — run `skitterspec update`')
  for (const f of files) {
    const p = path.join(dir, f)
    assert.ok(
      !fs.lstatSync(p).isSymbolicLink(),
      `${f} is a symlink to its asset; the {{exec}} placeholder would never be filled`,
    )
    assert.doesNotMatch(
      fs.readFileSync(p, 'utf8'),
      /\{\{exec\}\}/,
      `${f} still carries {{exec}} — it was copied from the asset instead of installed`,
    )
  }
})

// The inverse, so the two lanes cannot silently swap: skills MUST be links, or an
// edited asset stops going live and the dogfood setup quietly stops working.
//
// This replaced a version that enumerated `.claude/skills` and filtered on the
// `spec` prefix. Same intent, but its expected set came from the INSTALL — so a
// skill that shipped and was never linked at all was simply not in the list it
// checked, and a prefix nobody anticipated fell out of scope silently. Reading
// the shipped assets instead is what makes a new skill covered on arrival.
//
// `/spec-list` and `/spec-claim` are why this exists: both arrived as real files,
// worked perfectly, and were frozen against further asset edits. Nothing noticed.
for (const [label, dir, names] of [
  ['skills', () => path.join(CLAUDE, 'skills'), shippedSkills],
  ['rules', () => path.join(CLAUDE, 'rules'), shippedRules],
]) {
  test(`every shipped ${label} entry that is installed is a link, not a copy`, () => {
    const installDir = dir()
    const expected = names()
    // A positive precondition, and the whole reason it is a separate assertion:
    // an empty expected set passes the loop below trivially. That is how this
    // class of check stops working without ever going red.
    assert.ok(expected.size > 2, `read no shipped ${label} from packages/*/assets/${label}`)

    const bad = copiesWhereLinksBelong(expected.keys(), installDir)
    assert.deepStrictEqual(
      bad,
      [],
      `installed as a real file where this repo keeps a symlink — asset edits will ` +
        `not go live:\n  ${bad.map((n) => `${n}\n    fix: ${repairHint(installDir, n)}`).join('\n  ')}`,
    )
  })
}

// Entries installed from a DEPENDENCY — `.claude/skills/commit` and
// `.claude/rules/commit-messages.md`, both from @skitterbyte/skittership — are
// outside the derived set by construction: they are not in `packages/*/assets`.
// They are links today, and the dangling-target guard above still covers them.
// Noted so their absence reads as scope rather than as an oversight.
test('the derived set covers this repo own assets, and says so about the rest', () => {
  assert.ok(!shippedSkills().has('commit'), 'commit ships from a dependency, not from packages/')
  assert.ok(!shippedRules().has('commit-messages.md'), 'likewise the commit-messages rule')
  assert.ok(fs.lstatSync(path.join(CLAUDE, 'skills', 'commit')).isSymbolicLink())
})

// PROOF IT FIRES, and the stays-silent cases beside it (negative-checks.md rule
// 3). All four run against a fixture, never against `.claude/` — see the note on
// `copiesWhereLinksBelong`.
test('the copy check fires, and stays silent on every healthy shape', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-links-'))
  try {
    const assetDir = path.join(tmp, 'assets')
    const install = path.join(tmp, 'install')
    fs.mkdirSync(assetDir)
    fs.mkdirSync(install)
    for (const n of ['linked', 'copied', 'not-installed']) {
      fs.mkdirSync(path.join(assetDir, n))
      fs.writeFileSync(path.join(assetDir, n, 'SKILL.md'), `# ${n}\n`)
    }
    fs.symlinkSync(path.join(assetDir, 'linked'), path.join(install, 'linked'))
    fs.mkdirSync(path.join(install, 'copied'))
    fs.writeFileSync(path.join(install, 'copied', 'SKILL.md'), '# copied\n')

    const all = ['linked', 'copied', 'not-installed']
    // Fires on exactly the copy — and names it, so the message is actionable.
    assert.deepStrictEqual(copiesWhereLinksBelong(all, install), ['copied'])
    // Stays silent: a correct link.
    assert.deepStrictEqual(copiesWhereLinksBelong(['linked'], install), [])
    // Stays silent: shipped but not installed here. An absence is not evidence.
    assert.deepStrictEqual(copiesWhereLinksBelong(['not-installed'], install), [])
    // Stays silent: nothing expected at all reports nothing — which is exactly
    // why the precondition above is a separate assertion rather than this one.
    assert.deepStrictEqual(copiesWhereLinksBelong([], install), [])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// The hint is an ACCUSATION's remedy, so it gets the same scrutiny as the
// accusation: every command it prints must be one that works. Without this, the
// check can stay green while telling people to create dangling links.
test('a printed repair hint always names a target that exists', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-hint-'))
  try {
    const good = path.join(tmp, 'good')
    const other = path.join(tmp, 'other')
    const install = path.join(tmp, 'install')
    for (const d of [good, other, install]) fs.mkdirSync(d)
    fs.mkdirSync(path.join(good, 'wanted'))
    // `elsewhere` sorts first, so a hint that takes the first sibling it finds
    // picks this one — whose directory has no `wanted`. That is the real bug.
    fs.mkdirSync(path.join(other, 'elsewhere'))
    fs.symlinkSync(path.join(other, 'elsewhere'), path.join(install, 'elsewhere'))
    fs.symlinkSync(path.join(good, 'wanted'), path.join(install, 'zz-sibling'))

    const hint = repairHint(install, 'wanted')
    const m = hint.match(/ln -s "([^"]+)"/)
    assert.ok(m, `expected an ln -s hint, got: ${hint}`)
    assert.ok(
      fs.existsSync(path.resolve(install, m[1])),
      `hint names a target that does not exist: ${m[1]}`,
    )

    // And when nothing can be verified, it declines to invent a command.
    fs.rmSync(path.join(install, 'zz-sibling'))
    assert.doesNotMatch(repairHint(install, 'wanted'), /ln -s/)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// Commands are exempt, and `commands are installed copies, never links` above is
// where the reason lives — an `{{exec}}` placeholder filled at install time. The
// only thing to assert here is that the two lanes do not overlap: no command is
// in the set this file now demands links for.
test('commands are not in the set that must be links', () => {
  const dir = path.join(CLAUDE, 'commands')
  const commands = fs.readdirSync(dir).filter((f) => f.endsWith('.md'))
  assert.ok(commands.length, '.claude/commands is populated')
  const mustLink = new Set([...shippedSkills().keys(), ...shippedRules().keys()])
  for (const f of commands) {
    assert.ok(!mustLink.has(f), `${f} is a command and must stay a copy`)
    assert.ok(!mustLink.has(path.basename(f, '.md')), `${f} is a command and must stay a copy`)
  }
})

// A command's whole body is a shell invocation, so the binary it names has to be
// resolvable from THIS repo. That is not automatic when the repo dogfoods itself.
//
// A consumer installs the published superset `@skitterbyte/skitterspec-linear`,
// whose package.json maps BOTH `skitterspec-linear` and `skitterspec` at the same
// entry point — so the shipped commands, which invoke `skitterspec`, resolve. This
// workspace instead depends on the dev-time package `packages/linear`, and that one
// declared only `skitterspec-linear`. `pnpm exec skitterspec` therefore failed in
// any clean install of this repo.
//
// It went unnoticed because the primary checkout had a STALE pnpm shim left over
// from an install months earlier, when the dependency graph was different. pnpm
// does not prune those, so the command worked here and nowhere else — including in
// every freshly provisioned worktree, which is exactly where /spec-start tells you to
// go and work. The bug surfaced the first time anyone ran /spec-live from one.
test('every binary the .claude commands invoke is declared by a dependency', () => {
  const dir = path.join(CLAUDE, 'commands')
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')) : []
  assert.ok(files.length > 0, 'found the commands — otherwise this guard measures nothing')

  // Bins provided by the workspace packages the root actually depends on.
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const directDeps = new Set(Object.keys(rootPkg.devDependencies || {}))
  const provided = new Set()
  for (const p of fs.readdirSync(path.join(ROOT, 'packages'))) {
    const manifest = path.join(ROOT, 'packages', p, 'package.json')
    if (!fs.existsSync(manifest)) continue
    const j = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    if (!directDeps.has(j.name)) continue
    for (const name of Object.keys(j.bin || {})) provided.add(name)
  }

  const missing = []
  for (const f of files) {
    const body = fs.readFileSync(path.join(dir, f), 'utf8')
    // `!`<runner> <binary> <verb> …`` — the binary is the token after the runner.
    for (const m of body.matchAll(/^!`\s*(?:\S+\s+exec\s+|npx\s+)?([a-z][a-z0-9-]*)\s/gm)) {
      if (!provided.has(m[1])) missing.push(`${f}: "${m[1]}"`)
    }
  }
  assert.deepStrictEqual(
    missing,
    [],
    `command invokes a binary no direct dependency declares — it resolves here only ` +
      `if a stale shim survives:\n  ${missing.join('\n  ')}\n  provided: ${[...provided].join(', ')}`,
  )
})

// ---------------------------------------------------------------------------
// A skill this repo SHIPS but never installed is invisible to both halves of
// this pair, and that is how `/spec-reviewed` landed on `main` and then did
// nothing when it was typed. Twice.
//
// `planRelink` classifies it `absent` — "shipped but not installed here. An
// ordinary state, not a fault" — which is true of a CONSUMER, where not every
// distribution installs every skill. It is not true here: the dogfood convention
// is that every shipped skill is linked, and the one that was not could not be
// invoked at all. The rule that makes the check safe is what made it blind.
//
// The tell is whether a target can be resolved. A skill the distribution
// composes has one, and its absence from `.claude/` is a gap. A skill it does
// not compose has none, and its absence is the ordinary state the comment
// describes — so that half of rule 4 survives intact.

const { planRelink: planRelinkForAbsent } = require('./claude-relink.js')

function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-absent-'))
  const dist = path.join(tmp, 'packages', 'dist', 'assets', 'skills')
  const install = path.join(tmp, '.claude', 'skills')
  fs.mkdirSync(dist, { recursive: true })
  fs.mkdirSync(install, { recursive: true })
  // Two composed skills; one is linked, and the sibling is what the convention
  // is learned from.
  for (const n of ['already-linked', 'never-linked']) {
    fs.mkdirSync(path.join(dist, n))
    fs.writeFileSync(path.join(dist, n, 'SKILL.md'), `# ${n}\n`)
  }
  fs.symlinkSync('../../packages/dist/assets/skills/already-linked', path.join(install, 'already-linked'))
  return { tmp, install }
}

test('a shipped skill that was never installed is actionable, not skipped', () => {
  const { tmp, install } = fixture()
  try {
    const plan = planRelinkForAbsent(['already-linked', 'never-linked'], install)
    const byName = Object.fromEntries(plan.map((p) => [p.name, p]))
    assert.strictEqual(byName['already-linked'].state, 'linked', 'the healthy one is untouched')
    // RED until fixed: today this is `absent`, and `absent` is skipped in
    // silence — so the operator types a command that does not exist.
    assert.strictEqual(byName['never-linked'].state, 'link', 'a composed skill with no link is a gap')
    assert.match(byName['never-linked'].target, /never-linked$/, 'and it names where to point')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// STAYS SILENT (`negative-checks.md` rule 3). The half of the original reasoning
// that was right: a skill this distribution does not compose has no target, so
// its absence from `.claude/` is the ordinary state and not a fault.
test('stays silent: a skill with no resolvable target stays absent', () => {
  const { tmp, install } = fixture()
  try {
    const plan = planRelinkForAbsent(['not-composed-at-all'], install)
    assert.strictEqual(plan[0].state, 'absent', 'nothing to point at is not a gap')
    assert.ok(!plan[0].target, 'and nothing is guessed')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// THE GUARD THAT WAS MISSING. Everything above validates the links that EXIST —
// none dangle, none are copies, commands are not links. Nothing asserted that a
// shipped skill has one at all, so a skill could land on `main` and simply never
// be installed, with this suite green throughout. That is what happened.
test('every skill this repo ships is linked into .claude', () => {
  const { shippedSkills, planRelink } = require('./claude-relink.js')
  const missing = planRelink(shippedSkills().keys(), path.join(CLAUDE, 'skills'))
    .filter((i) => i.state === 'link')
    .map((i) => i.name)
  assert.deepStrictEqual(
    missing,
    [],
    `shipped but never linked — run \`pnpm relink\`:\n  ${missing.join('\n  ')}`,
  )
})

// STAYS SILENT on the shape that is not a fault: a rule or skill this repo
// ships that the distribution does not compose has nothing to point at, and its
// absence from `.claude/` is ordinary. Proven against a fixture rather than the
// live repo, where every shipped skill happens to be composed.
test('stays silent: nothing to point at is not a missing link', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-uncomposed-'))
  try {
    const install = path.join(tmp, '.claude', 'skills')
    fs.mkdirSync(install, { recursive: true })
    const plan = require('./claude-relink.js').planRelink(['nowhere'], install)
    assert.deepStrictEqual(plan, [{ name: 'nowhere', state: 'absent' }])
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// An asset carrying the `{{exec}}` token is installed as a rendered COPY, the
// way a command is. A link there hands Claude a placeholder; a copy that
// drifted from its asset is stale. Both are actionable — and a current
// rendered copy stays silent.
test('a token-bearing entry must be a current rendered copy', () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skitterspec-render-')))
  try {
    const assets = path.join(root, 'packages', 'github', 'assets', 'rules')
    const install = path.join(root, '.claude', 'rules')
    fs.mkdirSync(assets, { recursive: true })
    fs.mkdirSync(install, { recursive: true })
    fs.writeFileSync(path.join(assets, 'trail.md'), 'run `{{exec}} skitterspec-github spec-sync ref`\n')
    fs.writeFileSync(path.join(assets, 'plain.md'), 'no token\n')
    fs.symlinkSync('../../packages/github/assets/rules/plain.md', path.join(install, 'plain.md'))
    const target = path.join(install, 'trail.md')

    fs.symlinkSync('../../packages/github/assets/rules/trail.md', target)
    assert.strictEqual(planRelink(['trail.md'], install)[0].state, 'render', 'a link must become a copy')

    const { applyRelink } = require('./claude-relink.js')
    applyRelink(planRelink(['trail.md'], install), install, root)
    assert.ok(!fs.lstatSync(target).isSymbolicLink(), 'now a copy')
    assert.doesNotMatch(fs.readFileSync(target, 'utf8'), /\{\{exec\}\}/, 'token filled')
    assert.strictEqual(planRelink(['trail.md'], install)[0].state, 'rendered', 'a current copy is silent')
    assert.deepStrictEqual(copiesWhereLinksBelong(['trail.md', 'plain.md'], install), [])

    fs.writeFileSync(path.join(assets, 'trail.md'), 'edited `{{exec}} skitterspec-github spec-sync ref`\n')
    assert.strictEqual(planRelink(['trail.md'], install)[0].state, 'render', 'a stale copy is re-rendered')
    assert.strictEqual(planRelink(['plain.md'], install)[0].state, 'linked', 'stays silent: ordinary links')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// Hooks and commands are COPIES, and until chore-relink-hooks-commands nothing
// compared a copy with what ships. `main-guard.cjs` and `review-gate.cjs` sat a
// hundred lines behind their assets, three hooks were never installed, and this
// suite was green throughout.
//
// The checks, as functions of (names, install dir) like the ones above, so the
// fires and stays-silent cases run on a fixture. They are thin on purpose: the
// classification is `claude-relink.js`'s, shared with the fixer.
//
// WHAT WOULD MAKE THESE LIE: nothing in `names` covers a file no package ships,
// so a repo-local hook or command is never reported — deliberately. And a
// settings file that cannot be parsed lists nothing as unregistered: it is
// cannot-tell, and the fixer is what refuses it.
const { planCopies, planRegistrations, applyCopies, applyRegistrations } = require('./claude-relink.js')

function staleCopies(names, installDir, root) {
  return planCopies(names, installDir, root)
    .filter((i) => i.state === 'copy')
    .map((i) => i.name)
}

const unregisteredHooks = (root) => planRegistrations(root).missing

function copyFixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'links-copies-')))
  const assets = path.join(root, 'packages', 'common', 'assets')
  const dirs = { hooks: path.join(root, '.claude', 'hooks'), commands: path.join(root, '.claude', 'commands') }
  for (const d of ['hooks', 'commands']) {
    fs.mkdirSync(path.join(assets, d), { recursive: true })
    fs.mkdirSync(dirs[d], { recursive: true })
  }
  fs.writeFileSync(path.join(assets, 'hooks', 'guard.cjs'), '// shipped\n')
  fs.writeFileSync(path.join(assets, 'hooks', 'title.cjs'), '// shipped\n')
  fs.writeFileSync(path.join(assets, 'commands', 'live.md'), '!`{{exec}} skitterspec spec-env live`\n')
  const names = { hooks: new Map([['guard.cjs', 'common'], ['title.cjs', 'common']]), commands: new Map([['live.md', 'common']]) }
  return { root, assets, dirs, names }
}

test('a stale hook, a missing hook and a stale command are each reported', () => {
  const f = copyFixture()
  try {
    fs.writeFileSync(path.join(f.dirs.hooks, 'guard.cjs'), '// an older copy\n')
    fs.writeFileSync(path.join(f.dirs.commands, 'live.md'), '!`pnpm exec skitterspec spec-env connect`\n')
    assert.deepStrictEqual(staleCopies(f.names.hooks, f.dirs.hooks, f.root), ['guard.cjs', 'title.cjs'])
    assert.deepStrictEqual(staleCopies(f.names.commands, f.dirs.commands, f.root), ['live.md'])
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true })
  }
})

test('a hook the engine lists and settings.json does not register is reported', () => {
  const f = copyFixture()
  try {
    const { hooksFor, hookEntry } = require('../packages/common/src/env/hooks.js')
    const HOOKS = hooksFor(null)
    fs.writeFileSync(
      path.join(f.root, '.claude', 'settings.json'),
      JSON.stringify({ hooks: { PreToolUse: [hookEntry(HOOKS[0])] } }),
    )
    assert.deepStrictEqual(unregisteredHooks(f.root), HOOKS.slice(1).map((h) => h.key))
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true })
  }
})

// STAYS SILENT (`negative-checks.md` rule 3) on the healthy shapes: an install
// the fixer just wrote, a hook and a command this repo keeps that nothing
// ships, and a settings file nobody can read.
test('stays silent: a current install, unshipped local files, unreadable settings', () => {
  const f = copyFixture()
  try {
    applyCopies(planCopies(f.names.hooks, f.dirs.hooks, f.root), f.dirs.hooks, f.root)
    applyCopies(planCopies(f.names.commands, f.dirs.commands, f.root), f.dirs.commands, f.root)
    applyRegistrations(f.root)
    fs.writeFileSync(path.join(f.dirs.hooks, 'secrets-guard.cjs'), '// local, on purpose\n')
    fs.writeFileSync(path.join(f.dirs.commands, 'deploy.md'), 'local, on purpose\n')

    assert.deepStrictEqual(staleCopies(f.names.hooks, f.dirs.hooks, f.root), [])
    assert.deepStrictEqual(staleCopies(f.names.commands, f.dirs.commands, f.root), [])
    assert.deepStrictEqual(unregisteredHooks(f.root), [])

    fs.writeFileSync(path.join(f.root, '.claude', 'settings.json'), '{ not json')
    assert.deepStrictEqual(unregisteredHooks(f.root), [], 'cannot tell is not an accusation')
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true })
  }
})

// THE GUARD THAT WAS MISSING, for the copy lanes — this checkout's own
// `.claude/`. Edit a shipped hook or command and these go red until the fixer
// is run in the same change, which is the point: a guard this repo runs on
// itself must never again be a hundred lines behind the one it ships.
test('every hook this repo ships is installed in .claude/hooks, byte for byte', () => {
  const { shippedHooks } = require('./claude-relink.js')
  const names = shippedHooks()
  assert.ok(names.size > 0, 'found shipped hooks — otherwise this guard measures nothing')
  const stale = staleCopies(names, path.join(CLAUDE, 'hooks'), ROOT)
  assert.deepStrictEqual(stale, [], `stale or missing hook copy — run \`pnpm relink\`:\n  ${stale.join('\n  ')}`)
})

test('every command this repo ships is installed in .claude/commands as rendered', () => {
  const { shippedCommands } = require('./claude-relink.js')
  const names = shippedCommands()
  assert.ok(names.size > 0, 'found shipped commands — otherwise this guard measures nothing')
  const stale = staleCopies(names, path.join(CLAUDE, 'commands'), ROOT)
  assert.deepStrictEqual(stale, [], `stale or missing command copy — run \`pnpm relink\`:\n  ${stale.join('\n  ')}`)
})

test('every hook the engine lists is registered in .claude/settings.json', () => {
  const plan = planRegistrations(ROOT)
  // A positive signal first: a file this cannot read would otherwise pass as
  // "nothing unregistered".
  assert.strictEqual(plan.reason, 'ok', '.claude/settings.json is present and parseable')
  assert.deepStrictEqual(
    plan.missing,
    [],
    `hook installed but never registered, so it never fires — run \`pnpm relink\`:\n  ${plan.missing.join('\n  ')}`,
  )
})

// ---------------------------------------------------------------------------
// bug-relink-skips-core-docs: `specs/.core/`'s managed docs are copies too,
// of the provider's COMPOSED core, and nothing compared them with what ships.
// `update` never applies in this repo, so `env.config.md` sat hundreds of
// lines behind and this suite stayed green.
const { coreProvider, composedCore, planCoreDocs } = require('./claude-relink.js')

function coreFixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'links-core-')))
  const composed = path.join(root, 'composed')
  const installed = path.join(root, 'specs', '.core')
  fs.mkdirSync(composed, { recursive: true })
  fs.mkdirSync(installed, { recursive: true })
  fs.writeFileSync(path.join(composed, 'env.config.md'), '# env, as shipped\n')
  fs.writeFileSync(path.join(composed, 'env.config.json.example'), '{ "shipped": true }\n')
  fs.writeFileSync(path.join(composed, 'notes.txt'), 'not a doc\n')
  return { root, composed, installed }
}

const staleCore = (f) => planCoreDocs(f.composed, f.installed, f.root).filter((i) => i.state === 'copy').map((i) => i.name)

test('a stale or missing core doc is reported', () => {
  const f = coreFixture()
  try {
    fs.writeFileSync(path.join(f.installed, 'env.config.md'), '# env, an older copy\n')
    assert.deepStrictEqual(staleCore(f), ['env.config.json.example', 'env.config.md'])
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true })
  }
})

test('stays silent: current docs, a live config, an unshipped file, and no provider to name', () => {
  const f = coreFixture()
  try {
    fs.writeFileSync(path.join(f.installed, 'env.config.md'), '# env, as shipped\n')
    fs.writeFileSync(path.join(f.installed, 'env.config.json.example'), '{ "shipped": true }\n')
    fs.writeFileSync(path.join(f.installed, 'env.config.json'), '{ "the project": "own" }\n')
    fs.writeFileSync(path.join(f.installed, 'eval-baseline.json'), '{}\n')
    assert.deepStrictEqual(staleCore(f), [])
    assert.deepStrictEqual(planCoreDocs(path.join(f.root, 'absent'), f.installed, f.root), [], 'nothing composed is nothing to compare')
    assert.strictEqual(coreProvider(f.root), null, 'no provider config: cannot tell which distribution')
    fs.writeFileSync(path.join(f.installed, 'env.config.json'), '{}')
    fs.writeFileSync(path.join(f.installed, 'gating.config.json'), '{}')
    assert.strictEqual(coreProvider(f.root), null, 'env and gating configs name no provider')
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true })
  }
})

test('every core doc in specs/.core is the provider distribution\'s, as composed', () => {
  assert.strictEqual(coreProvider(ROOT), 'github', 'found the provider this repo runs — otherwise this guard measures nothing')
  const core = composedCore(ROOT)
  try {
    const plan = planCoreDocs(core.dir, path.join(ROOT, 'specs', '.core'), ROOT)
    assert.ok(plan.length > 0, 'the distribution ships core docs')
    const stale = plan.filter((i) => i.state === 'copy').map((i) => i.name)
    assert.deepStrictEqual(stale, [], `stale or missing core doc — run \`pnpm relink\`:\n  ${stale.join('\n  ')}`)
  } finally {
    core.cleanup()
  }
})
