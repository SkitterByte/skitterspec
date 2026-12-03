---
github_identifier: "#422"
github_url: "https://github.com/SkitterByte/skitterspec/issues/422"
---

# Review stopgap: blocking findings, traceable builds

> **Type:** Feature
> **Name:** feat-review-stopgap
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/422
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Area:** packages/common/src/env/disposition.js, packages/common/src/env/reviewers.js, packages/common/src/cli.js, packages/common/assets/skills/spec-pr/SKILL.md, packages/common/assets/skills/spec/SKILL.md, scripts/build-dist.js, scripts/install-local.js, package.json
> **Run:** auto
> **Docs:** review, reference

## Summary

Reviewer findings marked as errors now hold a pull request in draft until
each one is fixed, spun off or dropped with a reason. `--version` names the
commit a build came from, and one command installs a local build globally on
the Mac and in the Windows VM, so official releases are no longer needed to
try a change.

## Problem

Autonomous runs with a `pr` ending record reviewer findings but never act on
them, so an error-level finding can reach a ready PR unread: the same failure
as a skimmed review gate. Separately, every change has to go through a full
release (tag, CI, npm staging, 2FA approval) to reach the global install, and
a build made locally cannot be told apart from another, so the Mac and the VM
can drift without anyone noticing. This is the stopgap before a full
reject-and-rework loop.

## Acceptance criteria

- A branch with an open `ERROR` finding cannot be readied by `/spec-pr`: `spec-env disposition --reviewers` lists it and is not `clean` (proven by `disposition.test.js`).
- A finding disposed with a `Finding disposed: <id>` Changelog line is no longer listed (proven by `disposition.test.js`).
- A failed or timed-out reviewer is listed as an item to dispose; a project with no reviewers configured prints one note and stays `clean` (proven by `disposition.test.js`).
- `skitterspec --version` prints `<version> (<short-sha>)`, with `+dirty` for a build from an unclean tree, and the bare version when no stamp exists (proven by a CLI test and by running it after `pnpm build`).
- `/spec` grilling asks that each acceptance criterion names the test or command that proves it (proven by an asset test on the built skill).
- `pnpm install:local` installs the globally installed distributions from local tarballs; with `--vm` it installs the same tarballs in the VM, and refuses when `vm` is not on PATH (proven by `install-local.test.js` with stubbed `npm` and `vm`, then one real run).

## Decisions

1. **Findings are gathered over the whole branch when the PR is readied**, not unioned from phase snapshots: a later phase can move or fix code an earlier snapshot flagged. The run reuses the diff-hash cache, so an unchanged branch costs no extra review.
2. **Only `flag` (severity `ERROR`) blocks.** `confirm` findings are listed as notes. The reviewer's prompt decides what is `ERROR` (correctness, security, spec not met); skitterspec does not reclassify.
3. **Cannot-tell splits two ways.** A reviewer that failed, timed out or went missing is an item to dispose (re-run, or drop with a reason), because the operator asked for a judge and did not get one. No reviewers configured is one warning line and does not block: a project that never opted in is not accused (`.claude/rules/negative-checks.md`).
4. **A finding is disposed by a Changelog line `Finding disposed: <id> — <how>`**, where `<id>` is a short hash of source, file and message, so it survives line moves. Rejected: matching on line numbers, which shift with every edit.
5. **The build stamps the commit, `--version` reads it.** `build-dist.js` writes the short sha and a dirty flag into each distribution; no stamp prints the bare version, never a guess.
6. **`install:local` installs only the distributions already installed globally**, from `npm pack` tarballs, so the set cannot drift from what is in use. `--vm` reaches the tarballs through the Parallels home share (`\\Mac\Home`) and runs `vm npm i -g`. It ends by printing the `skitterspec update` to run per project, because skills reach a project only through `update`.
7. **One spec, autonomous, reviewed once at the end**: the hash is what makes the two installs comparable, so they ship together.

## Solution overview

- `collectDisposition` gains `findings` (open `flag` checks, each with an id) and `reviewerProblems` (failed, timed-out, missing), minus anything a `Finding disposed:` line names. `clean` accounts for both. `spec-env disposition --reviewers` runs the configured reviewers over the branch diff first, sharing the `--final` page's checks cache.
- `/spec-pr`'s ready path passes `--reviewers`, and its dispose step covers findings: tick (fixed; the re-run no longer reports it), spin off, or drop with a reason, each recorded as a `Finding disposed:` line.
- `/spec`'s grill adds: every acceptance criterion names the test or command that proves it.
- `--version` reads the build stamp; `scripts/install-local.js` packs, installs and optionally repeats in the VM.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env disposition --reviewers`; `findings`, `reviewerProblems` in `--json` |
| CLI command | update | `skitterspec --version` prints `<version> (<sha>[+dirty])` |
| Script | add | `pnpm install:local [--vm]` |
| Skill/rule | update | `/spec-pr` ready path disposes findings; `/spec` grill asks for each criterion's proof |
| Business rule | add | Changelog `Finding disposed: <id> — <how>` line |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Reviewer findings block a ready PR | ✅ | [01-findings-block-ready.md](01-findings-block-ready.md) |
| 2 | `--version` names its commit | ✅ | [02-version-commit.md](02-version-commit.md) |
| 3 | Grill asks for each criterion's proof | ✅ | [03-grill-proof.md](03-grill-proof.md) |
| 4 | Install a local build globally, Mac and VM | ✅ | [04-install-local.md](04-install-local.md) |

## Open questions

- None

## Changelog

- 2026-12-03 — Spec created.
- 2026-12-03 — Phase 1: the reviewer run moved into `cachedReviewerRun`, shared by the page and `disposition --reviewers`, so both key one cache. Branch scope includes uncommitted and untracked files, as the page does.
- 2026-12-03 — Decided: the reviewer for LSC is a read-only Claude command (Read, Grep, Glob only) reviewing against the spec, not CodeRabbit, which would send client code to a new third party and cannot check against the spec. Configured in LSC, not here.
- 2026-12-03 — Phase 4: install-local builds once and packs with `--ignore-scripts`, because each distribution's `prepack` rebuilt it and printed into npm pack's `--json` answer. The VM side runs with `VM_DIR=C:\` so `vm` works from a Mac folder off the VM drive.
- 2026-12-03 — Phase 4's real run was made from this spec's worktree, not the primary checkout, since the script is not on `main` until this lands: Mac and VM both report `25.4.2 (f57af14b82ab+dirty)`, dirty only for this spec's own uncommitted documents. Re-run from `main` after landing for a clean stamp.
- 2026-12-03 — Autonomous run: phases 1–4 built and committed (6dc49e87, 2d77aa7d, c12f86a8, f57af14b + 5126a561), no stops, no compactions; ended on pause.
- 2026-12-03 — Completed; all phases done, tests green (5176 passed). docs:impact flagged index.html; re-read, nothing it says changed, stamped.
