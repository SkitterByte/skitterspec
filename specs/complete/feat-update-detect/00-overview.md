---
github_identifier: "#371"
github_url: "https://github.com/SkitterByte/skitterspec/issues/371"
---

# A running session notices a newer skitterspec and offers to update

> **Type:** Feature
> **Name:** feat-update-detect
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/371
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/init.js, packages/common/src/env/hooks.js, packages/common/src/env/config.js, packages/common/assets/hooks/update-check.cjs (new), packages/common/assets/rules/spec-planning.md, docs/reference.html
> **Docs:** reference

## Summary

When a newer skitterspec is installed (for example `npm i -g` after a release),
an open Claude Code session notices on its next prompt. A local install updates
itself, and a team install asks first. Projects no longer stay on old skills
because nobody remembered to run `skitterspec update`.

## Problem

Installing a new skitterspec changes nothing in a project until someone runs
`skitterspec update` there. Until then the project keeps running old skills,
rules and hooks against a new engine. Nothing says the two are out of step,
and new features (like the `/spec-ide` setup prompt) never reach the project.
`update --all` (feat-global-install) shortens the chore but still has to be
remembered. The session already in the project is the natural place to notice.

## Acceptance criteria

- After `npm i -g` installs a newer skitterspec, the next prompt in an open
  session in a local-scope project leads Claude to run `skitterspec update` and
  report what changed, without being asked.
- In a team-scope project, Claude asks first. On a yes it updates on a
  `/no-spec` branch, never on the base branch.
- The notice comes once per version per session, not on every prompt.
- A project already on the installed version, a disabled local install, and a
  project with `update.detect: false` produce nothing.
- An installed version older than the one recorded gets one line and no update.
- A prompt is not noticeably slower: the check is file reads only, with no
  subprocess.

## Decisions

1. **The manifest records the version that wrote it** (`installedVersion`,
   beside `distribution`). Today it records the package but not the version,
   so there is nothing to compare against. Rejected: comparing file hashes
   against the installed assets on every prompt, which is slow and makes
   customised files read as stale.
2. **"Installed" means the CLI the project's commands actually run**: the
   distribution under the project's `node_modules` if it is there, otherwise
   the `skitterspec` on PATH, followed through its realpath to the
   `package.json`. That covers a global `npm i -g` and a team's `pnpm install`
   after pulling a version bump. Rejected: global only, which never nudges a
   committed-dependency project.
3. **It runs on `SessionStart` and `UserPromptSubmit`.** Session start catches
   an install made between sessions, and every prompt catches one made
   mid-session. File reads only, so there is no subprocess and no network.
4. **Once per version per session.** A small state file keyed by
   `session_id` records the version already announced, and silence is the
   default after that.
5. **The action depends on scope.** For a local scope (a gitignored install,
   with nothing committed), the context tells Claude to run `skitterspec update`
   and report it. For a team scope (committed files), it tells Claude to ask
   and, on a yes, to update on a `/no-spec` branch. The main guard forbids the
   base branch, and a committed update is a change the team reviews.
6. **Anything the hook cannot tell leads to inaction**
   (`.claude/rules/negative-checks.md`): no recorded version, an unreadable
   manifest, or no CLI found. An installed version older than the recorded
   one gets one informational line, because an update would downgrade.
7. **It can be turned off** with `update.detect: false` in `env.config.json`.
   A disabled local install is silent like every other hook.
8. **It waits for feat-global-install**, which settles what `skitterspec`
   resolves to (always the base package) and touches the same manifest code.

## Solution overview

`writeManifest` stamps `installedVersion`. A new
`.claude/hooks/update-check.cjs`, registered for both events through
`env/hooks.js` like `session-title`, reads the manifest, resolves the
installed version (Decision 2), compares the two as semver, and emits
`additionalContext` when they differ:

```
skitterspec 26.1.0 is installed; this project was set up by 25.0.0.
Local install: run `skitterspec update` now and report what it changed.
```

For a team scope, the second line asks instead and names `/no-spec`.
`spec-planning.md` tells Claude what to do with the notice.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Schema/model | update | `.skitterspec-manifest.json` (+`installedVersion`) |
| Hook | add | `update-check.cjs` on SessionStart + UserPromptSubmit |
| Config key | add | `update.detect` (default `true`) |
| Skill/rule | update | `spec-planning.md`: acting on the update notice |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Record the version, and a pure version check | ✅ | [01-version-check.md](01-version-check.md) |
| 2 | The hook, registration and docs | ✅ | [02-hook.md](02-hook.md) |

## Open questions

- None

## Changelog

- 2026-11-30 — Spec created, from a follow-up raised while completing
  feat-spec-ide.
- 2026-11-30 — Blocker cleared: feat-global-install landed on main
  (de4e0530); the branch is rebased onto it.
- 2026-11-30 — Phase 1: the private workspace package stamps no
  `installedVersion` (its 0.0.0 is not a release), so a dev checkout reads as
  cannot-tell. A bin found on PATH whose package cannot be reached (pnpm or
  Volta shims) is also cannot-tell rather than a guess.
- 2026-11-30 — Phase 2: the version logic moved into the hook itself
  (`assets/hooks/update-check.cjs`), and `env/updatecheck.js` now re-exports
  it. A hook runs from the project's `.claude/hooks/` and cannot reach the
  engine's modules without a subprocess, which Decision 3 rules out, so this
  keeps one copy.
- 2026-11-30 — Completed; all phases done, tests green.
