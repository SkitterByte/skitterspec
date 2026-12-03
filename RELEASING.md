# Releasing

This is a pnpm-workspaces monorepo. The **private root**
(`skitterspec-monorepo`) is never published — it exists only to host the
workspaces. Each distribution publishes independently, on its own cadence:

| Package | npm name | Dir |
|---------|----------|-----|
| `skitterspec` | `@skitterbyte/skitterspec` | `packages/skitterspec` |
| `skitterspec-github` | `@skitterbyte/skitterspec-github` | `packages/skitterspec-github` |
| `skitterspec-azure-boards` | `@skitterbyte/skitterspec-azure-boards` | `packages/skitterspec-azure-boards` |
| `skitterspec-linear` | `@skitterbyte/skitterspec-linear` | `packages/skitterspec-linear` — **parked** |
| `skitterspec-jira` | `@skitterbyte/skitterspec-jira` | `packages/skitterspec-jira` — **parked** |

### Trying a change without a release

A release is for other people. To run a change yourself, install this
checkout's build as the global skitterspec instead:

```sh
pnpm install:local          # this machine's global install
pnpm install:local --vm     # and the Windows VM's, from the same tarballs
pnpm install:local --plan   # print what it would do
```

It packs each distribution already installed globally (on each machine; it
never adds one), installs the tarballs with `npm i -g`, and prints each
install's `--version`, which names the commit the build came from (`+dirty`
when the tree had uncommitted changes). `--vm` needs vm-bridge's `vm` on PATH
and reaches the tarballs over `\\Mac\Home`. Run it from the primary checkout
on `main`, so both machines carry the same commit, then `skitterspec update`
in each project, since skills only reach a project through `update`.

### Parked distributions

A **parked** distribution keeps its source in the repo but is not built, released
or tested. `scripts/parked.json` is the switch: `pnpm build`, `release.js`,
`npm run approve`, release notes and `dev:link` leave it out (and refuse it by
name), `pnpm test` and `pnpm test:nested` skip its source package, and
`release.yml` has no trigger for it. Its last published version stays on npm,
untouched. `skitterspec-linear` (last 20.2.3) and `skitterspec-jira` (last
3.2.3) are parked because nothing uses them at the moment
(chore-park-linear-jira). Their tests still run by hand:
`node --test packages/linear/test/`.

A commit that feeds only a parked distribution gets no release note and is not
reported as unattributed: it is waiting for that distribution to be un-parked.

#### Un-parking

1. Remove the name from `dists`, and its source package from `sources`, in
   `scripts/parked.json`.
2. In `.github/workflows/release.yml`, add back its `'<name>@*'` tag trigger,
   its `workflow_dispatch` option and its arm in the `case "$pkg"` guard.
   `scripts/workflows.test.js` fails until all three are there.
3. `pnpm build && pnpm test`. Its first release since parking collects every
   note held since then.

All releasing goes through **`scripts/release.js`**. Do **not** version the root
package directly — it bumps the private root package (it once misfired
`0.0.0 → 1.0.0`), so a `preversion` guard now refuses it. The tool bumps a
package's version by editing its `package.json` in place (pnpm has no
workspace-scoped `version` verb), then commits and tags.

## Prerequisites

Planning and the local `--yes` steps need nothing special — no npm login, no
token. Publishing is CI's, and it authenticates by OIDC.

Two things are set up once, and one is needed each time you approve:

- **A trusted publisher per package**, configured on the npm website under
  Settings → Trusted Publisher → GitHub Actions. Every field is exact and
  **case-sensitive**: Organization `SkitterByte`, Repository `skitterspec`
  (the bare name), Workflow `release.yml` (the filename — renaming that file
  breaks every publish), Environment **blank**. A lowercase org here produces
  `ENEEDAUTH`.
- **`repository.url` matching the org's case** in every manifest. npm validates
  the sigstore provenance bundle against it case-sensitively, and a mismatch
  fails the publish at the very last step with
  `422 … Failed to validate repository information`.
  `scripts/package-metadata.test.js` guards it.
- **An authenticated, 2FA-capable session to approve** — `npm login`, and npm
  >= 11.15.0 locally (`npm stage` does not exist before that). An `E401` from
  `npm stage list` means you are not logged in, not that the release failed.

### A brand-new package bootstraps from your machine, once

A trusted publisher can only be configured on a package that **already exists**
— the per-package publish-settings page is not there until the first
publish, and npm has no PyPI-style "pending publisher"
([npm/cli#8544](https://github.com/npm/cli/issues/8544)). So the first release
of a new distribution runs the normal flow up to the tag push, CI then fails at
**Stage the release** with nothing to authenticate as, and the version is
staged locally instead — still behind the 2FA approval, never a raw
`npm publish`:

```
cd packages/<package>
npm stage publish --access public
cd ../..
npm run approve <package> <version>
```

`prepack` runs `build-dist.js` either way, so the tarball is the one CI would
have built; the only thing the first version loses is the provenance
attestation, which a local publish cannot mint. Once it is live, add the
trusted publisher under the package's own publish settings
(`npmjs.com/package/@skitterbyte/<package>/access`) with the exact fields
above. The failed CI run stays failed — the version is already on the
registry and the tag already matches it — and every release after carries
provenance as usual. `skitterspec-jira@1.0.0` bootstrapped this way
(2026-10-22).

## The flow

```
node scripts/release.js <package> <patch|minor|major|x.y.z> [--yes]
git push && git push origin <package>@<version>
npm run approve <package> <version>
```

The tool escalates by flag — **a bare run changes nothing**:

- **(no flag) — plan.** Prints the ordered steps and exact commands, touches
  nothing. Always start here and read the plan.
- **`--yes` — local.** Bumps the version, writes `RELEASES-<package>.md`,
  **runs the suite**, commits, and tags `name@version`. It never pushes and
  **never publishes**.

**Several packages at once are one batch:**

```
node scripts/release.js skitterspec,skitterspec-linear,skitterspec-github minor --yes
```

Every bump and notes file is written first, and the native and Linux suites
run **once** over that tree. Each package is then committed and tagged,
base first, whatever order you named them in. The code under test is the same
for every package in a batch, so running the suites per package bought nothing
but time: five releases cut one at a time ran the suites five times. Any
package that would refuse (nothing to ship, a taken tag) refuses the whole
batch before anything is written. Push the branch, then
**each tag on its own**, as the plan prints it. More than three tags in one push creates no
GitHub events, so `release.yml` never fires for any of them.

**Pushing the tag is what releases.** `.github/workflows/release.yml` triggers on
`<package>@*`, checks the tag agrees with the manifest, runs the suite, and then
`npm stage publish` — staging the build on npm without any token, by OIDC. The
package's `prepack` runs `build-dist.js` to assemble the self-contained tree, so
the workflow packs from the package directory.

**Nothing stages until Windows is green.** The stage job `needs` the
workflow's own Windows job, which runs the same suite as `ci.yml`'s, so a run
takes about 10 minutes and a red Windows run leaves nothing to approve.
`ci.yml` used to run Windows on a tag too, but alongside this workflow
rather than before it: a release staged in about 90 seconds while Windows still
had minutes to go, and `skitterspec-azure-boards@2.16.0` was staged while its
Windows run failed. `ci.yml` now runs on branches only, so a tag push starts
this workflow and nothing else.

**One Windows run per batch, not per tag.** A batch's tagged commits differ from
each other, and from main's head, only by a version line and a `RELEASES-*.md`.
So the workflow's `windows-gate` job (`scripts/windows-gate.cjs`) looks for an
earlier `ci.yml` or `release.yml` run whose commit differs from this one by
nothing else, waits up to 30 minutes for its Windows job, and adopts a green
one. The gate's log and the run summary name the run it adopted. Main's CI push
lands before the tags, so it is normally the one adopted. Anything the gate
cannot vouch for — no such run, a red or cancelled one, an API error — runs the
Windows suite here as before. The stage job's Ubuntu `pnpm test` still runs for
every tag.

**Staged is not published.** A staged build waits for a human to approve it with
2FA:

```
npm run approve skitterspec 19.0.0
npm run approve skitterspec --reject     # discard it instead
```

`npm stage approve` takes a **stage-id** (a UUID), never a package spec — only
`npm stage list` accepts a spec — so the helper resolves the version to an id
through the listing first. Pass a stage-id directly if you have one.

**Why the tag now comes before the publish.** This tool used to publish first and
tag afterwards, so a failed publish could not leave a tag asserting a release npm
did not have — `skitterspec@16.3.1` was tagged, committed, never published, and
found from outside. Staging inverts that trade: nothing is consumed on npm until
an approval, so a tag whose staging failed costs a `git tag -d` and a re-push
rather than a burnt version. In exchange **CI is the only publisher**, which is
what makes provenance a property of every release rather than of the ones that
happened to go through it. There is no `--publish` flag any more.

**Recovery.** If a tag is already pushed and the run needs repeating, use the
workflow's `workflow_dispatch` trigger with the package and version — no second
tag needed.

**The GitHub board follows the release.** This repo's tickets are GitHub issues
on board 2 (`specs/.core/github.config.json`), and the board's **Deployed**
field is kept by this repo's own `scripts/mirror-deployed.cjs` — not by
skitterspec, which records nothing about releases. The script asks
`spec-sync released <range> --json` which issues the tag's range carries, then
sets their Deployed field: to `Staged` from the workflow after staging, and to
`Published` from `npm run approve`. Both are **never fatal** — the package is
the release, the board is its mirror — and re-running
`node scripts/mirror-deployed.cjs <package>@<version> <Staged|Published>`
repairs either.

**Approving on the npm website is fine.** The hourly
`reconcile-releases.yml` workflow runs `mirror-deployed.cjs --reconcile`: for
each package it asks the registry whether the newest tag is live and, if so,
marks that release's issues `Published`. It writes only what differs, so a
quiet hour writes nothing. Only the newest tag is checked, so a release a newer
one superseded stays wherever it was left. `npm run approve`'s own step just
makes the board instant instead of within the hour; dispatch the workflow by
hand for the same effect.

CI needs a token the Actions `GITHUB_TOKEN` cannot be: a user-owned Projects
board accepts only a personal token. Create a **classic** PAT with `repo` and
`project` and add it as the repo secret **`SKITTERSPEC_GITHUB_TOKEN`**. Without
it the script prints a notice and skips. Approving uses your own token, the one
`spec-sync credentials set` stored, which the script reads the same way
`spec-sync` does.

**Don't trust a green workflow.** Staging is not publishing. After approving:

```
npm view @skitterbyte/skitterspec dist-tags
npm view @skitterbyte/skitterspec@19.0.0 dist.attestations
```

## Tag scheme

Tags are `name@version` (short, unscoped): `skitterspec@2.0.1`,
`skitterspec-linear@1.1.0`. The constant `@skitterbyte/` scope carries no
information and is omitted. Legacy flat `v*` tags stay as history.

They are **annotated** (`git tag -a … -m "<name> <version>"`), and that is
load-bearing rather than cosmetic. `git push --follow-tags` — how a tag normally
travels with the branch it belongs to, and what most push aliases wrap — sends
annotated tags and nothing else. A lightweight release tag stays local while the
push reports success, which is how seven tags for published versions accumulated
unpushed across five releases. Annotation also records who cut the release and
when.

The follow-up commands the tool prints still name the tag explicitly, so they
work either way.

## Release from `main`, not from a spec branch

**Cut release tags on the base branch, or land the branch before tagging.** A
rebase after tagging leaves the published provenance pointing at commits that are
no longer in `main`'s history.

It happened on the first real release. `skitterspec@19.0.0` and
`skitterspec-linear@13.0.0` were tagged on a spec branch, pushed, staged and
approved — and the branch was then rebased onto a `main` that had moved, which
replayed every commit at a new sha. The result:

- `main` carries `chore(release): skitterspec@19.0.0` at one sha;
- the tag, and the attestation npm published, name a different one;
- that commit is **not an ancestor of `main`**.

Nothing was corrupted. Annotated tags keep their commits alive, so
`refs/tags/skitterspec@19.0.0` still dereferences to exactly the commit the
attestation names and verification still succeeds. But two things degrade:

- **Every future `<tag>..HEAD` range is wider than it should be**, because the
  tag is off the history line — so the changelog and release-note generators scan
  commits that already shipped. They produced no duplicates that time only
  because none of the re-scanned commits yielded a note.
- **`git log main` no longer shows the release commit** the registry was built
  from, which is the audit trail anyone would reach for first.

**Do not "fix" it by moving the tag.** Re-pointing a release tag at the rebased
commit makes the attestation's `gitCommit` disagree with what its `ref` resolves
to, which breaks the one property provenance exists to provide. A published
attestation is immutable; local history is not, and the mismatch is the cheaper
of the two.

## Guards

Before mutating anything, the tool fails closed on:

- a **dirty working tree** — commit or stash first;
- an **already-existing tag** — that release is already cut;
- an **unknown package** — only the two above are valid;
- a **downgrade** — a target older than the current version. An **equal** target
  is allowed (for a first release of a version already written to
  `package.json`); the bump/commit are skipped and the existing commit is tagged.

One report prints with the plan and is deliberately **not** a guard: the
docs-freshness stale list (`node scripts/docs-freshness.js stale`). A listed
docs page has commits touching its covered code since someone last read it —
re-read it, fix whatever moved, and bump its `verified:` to HEAD, in the same
sitting as the release or deliberately not. It never blocks, and a page it
cannot answer for (a shallow clone, a malformed block) prints `cannot tell`
rather than passing as fresh. See `docs/README.md` for the coverage blocks.

## Publish order

Versioning is independent — **publish only what changed.** When both go out
together, publish **base before linear** by convention (linear is a superset
built from the same common assets).

## Scoped packages

Both are scoped (`@skitterbyte/…`). The first publish of a scoped package needs
`--access public` or the registry defaults it to a (paid) private package — the
tool always passes `--access public`.

## Releases that would ship nothing

A release is **refused** when no input to the package's tarball has changed since
its last tag:

```
nothing to ship: no tarball input for skitterspec-linear changed since
skitterspec-linear@9.1.0 — this release would be byte-identical apart from the
version. Pass --allow-empty if you mean it (a deliberate version alignment).
```

This exists because `skitterspec-linear@9.1.0` shipped nothing: across every
input the only change was the version string, and a consumer had to unpack both
published tarballs to find that out. A minor bump is supposed to signal new
functionality.

The inputs are the **composing source packages** plus each distribution's own
committed files — `packages/common` for the base, plus `packages/linear` and
`packages/sync-core` for the superset. They are deliberately *not*
`packages/<dist>/{src,assets,bin}`: those are gitignored and composed at prepack,
so a diff over them is empty for every release and the check would never fire.
The version bump in the package's own `package.json` is excluded too, or every
release would look substantive.

Pass `--allow-empty` for a deliberate version-alignment bump. Doing so records
the intent in the invocation rather than leaving it to be reverse-engineered
later.

## The suite runs against the bumped version

`--yes` runs `pnpm test` as a step of the plan, and **where** it runs is the
whole point: after the version is written and the notes generated, before
anything is staged.

"Run the tests before you bump" is the intuitive order and it is the one that
misses this. A guard that reads the version being released is green until the
bump — `scripts/migration-guide.test.js` compares `MIGRATION.md` against each
distribution's `package.json`, so a major with no migration entry passes every
pre-bump run and fails the instant the bump lands. `skitterspec@20.0.0` and
`skitterspec-linear@14.0.0` were both cut that way and fixed on `main`
afterwards.

CI runs the suite too, but only once the tag is pushed — by then the tag exists
and the commit is on the branch. This step is what stops the tag being cut at
all.

### And it runs twice — the second time on Linux

The run above is on **whatever machine you are sitting at**. That is not a
detail: `skitterspec@22.0.0` and `skitterspec-linear@17.0.0` were both cut off
a green macOS suite, pushed, and failed in CI on a test that could not pass on
Linux. Both tags had to be deleted and re-pushed.

**"Check CI before tagging" cannot work here**, and the reason is structural
rather than a missing feature: the commit being tagged is the
`chore(release):` commit *this script creates*, so no CI run for that sha can
exist at the moment the tag is cut. CI is the gate **after** the tag, always.

So the property is proved locally instead, against the exact tree being tagged:

```
docker run --rm --init -v "$PWD":/app -w /app node:22 node --test
```

- **`--init` is load-bearing.** Without it the container's PID 1 is the test
  runner, which reaps no orphans — a killed detached `sh` stays a zombie, its
  process-table entry survives, and `process.kill(pid, 0)` goes on succeeding.
  Two teardown tests then fail in the container and pass everywhere else. A gate
  that accuses healthy code gets skipped forever, so this is not optional.
- **No Docker is not a failure.** The step is dropped, the plan says so in
  words, and the release proceeds — a machine without Docker is not a machine
  with a bad tree.
- **`--skip-linux`** opts out explicitly, on the record in the invocation and
  in the printed plan, the same bargain as `--allow-empty` and `--skip-tests`.
  `--skip-tests` drops both runs.

**What it does not promise.** A container is not a GitHub runner — same kernel
family, different image, different filesystem semantics under a bind mount. It
closes the macOS-vs-Linux gap that has bitten twice. It is not CI parity, and
nothing here should be read as saying the tag is safe because this passed.

### Windows is CI's, before anything is staged

Windows used to be checked here too, in the releaser's own VM
(`SKITTERSPEC_RELEASE_WINDOWS`). Three Windows-only failures in a row
(`bug-afterswitch-tests-windows`, `bug-review-serve-spawn-sh`,
`bug-no-shell-test-windows`) had been found only after tags went out, because
`ci.yml`'s Windows job ran beside `release.yml` rather than before it. Now
`release.yml` runs the Windows suite itself and the stage job waits for it, so
the same guarantee holds without a 22-minute VM run on every release. See
**Nothing stages until Windows is green** above.

`--skip-windows` and `SKITTERSPEC_RELEASE_WINDOWS` are still accepted, so a
shell profile does not turn into an error. Either one prints a note that it is
ignored, and changes nothing else.

**The VM is still useful for chasing a Windows-only failure by hand.**
`vm pnpm test` (or the `skitterspec-win-suite` wrapper) runs the suite there
against this checkout. The notes below are for that.

**Check Defender before blaming the code.** The suite builds hundreds of
throwaway git repos and starts a process for nearly every test, and real-time
scanning inspects each file and process as it appears. In the VM, ask
whether it is on:

```
(Get-MpComputerStatus).RealTimeProtectionEnabled
```

If it is, exclude the VM's clone and a dedicated temp dir from an elevated
PowerShell, and point `TMP` and `TEMP` at that dir for the suite's run only:

```
Add-MpPreference -ExclusionPath 'C:\Code\skitterspec-wincheck'
Add-MpPreference -ExclusionPath 'C:\Code\skitterspec-tmp'
```

`Remove-MpPreference -ExclusionPath <path>` undoes either line. On this repo's
VM real-time protection was already off, so the 22-minute run was Windows
process and filesystem overhead, not scanning: about 17,000 subprocesses, on
4 CPUs against the Mac's 18. `scripts/spawn-census.js` counts them by kind.

**Finding what is slow.** `scripts/suite-timings.js` is a `node --test`
reporter that ranks test files by the time spent in their tests:

```
node --test --test-reporter=./scripts/suite-timings.js --test-reporter-destination=timings.json
node scripts/suite-timings.js timings.json --top 30
```

A red suite leaves **no commit and no tag**, and exactly two unstaged files. The
next run refuses on a dirty tree, so the failure names them:

```
pnpm test failed — nothing was staged, committed or tagged.
  The version bump and release notes are written but unstaged, and the
  next run refuses on a dirty tree. Restore them, fix the failures, then
  re-run:
    git checkout -- packages/skitterspec/package.json RELEASES-skitterspec.md
```

Pass **`--skip-tests`** to cut a release anyway. It is the same bargain as
`--allow-empty`: allowed, and on the record in the invocation and in the printed
plan, rather than a silent omission. Use it for a failure you have *established*
is unrelated — which is a thing you establish by reading it, not by assuming it.

## Push tags yourself

The tool never pushes. After a local/publish run, push the branch and the tag:

```
git push
git push origin <name>@<version>
```

or push all tags at once with `git push --tags`.

## Published so far

Both distributions are live on npm, each tagged `name@version` (confirm the
latest anytime with `git tag | sort -V`). A later release picks the next version
and follows the flow above — verify the plan first, then tag, push and approve:

```
node scripts/release.js skitterspec major --yes             # plan says 18 → 19
node scripts/release.js skitterspec-linear major --yes      # plan says 12 → 13
git push --tags
npm run approve skitterspec 19.0.0
npm run approve skitterspec-linear 13.0.0
```

Neither version is hardcoded here on purpose — the plan prints the real current
version, and a number written into prose goes stale the next time anyone
releases.

Every release so far has been a **major** bump — use `patch`/`minor` (or an
explicit `x.y.z`) if a given release is smaller. There are no wrapper scripts:
the single `node scripts/release.js` command above is the whole surface, so
there's no pinned version to keep in sync.

## Not covered here

Automated **CHANGELOG generation**. Per-package user-facing release notes ARE
generated — `scripts/release-notes.js` writes `RELEASES-<package>.md` from the
`Release-Note:` footers of the commits in the tag range, and `release.js` runs it
as a local step so the notes are committed in the tree the tag points at. A
`Release-Note:` on the version commit itself would be the one place the generator
cannot see it.
