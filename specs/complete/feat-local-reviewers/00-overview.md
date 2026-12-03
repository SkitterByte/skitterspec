---
github_identifier: "#441"
github_url: "https://github.com/SkitterByte/skitterspec/issues/441"
---

# Machine-local reviewers

> **Type:** Feature
> **Name:** feat-local-reviewers
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/441
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Area:** packages/common/src/env/config.js, packages/common/src/cli.js, packages/common/assets/core/env.config.md, docs/review.html
> **Run:** auto
> **Docs:** review

## Summary

A person can add code reviewers for their own machine only, in a gitignored
`.spec-env/env.config.local.json`, without changing the team's committed
config.

## Problem

Reviewers are read only from the committed `specs/.core/env.config.json`. On a
shared repo (LSC), a reviewer that points at a script on one person's machine
would fail for everyone else, block their `/spec-pr` disposition with a
reviewer that "did not run", and start sending everyone's branch diffs to a
new service. There is no per-person place to put one.

## Acceptance criteria

- A reviewer in `.spec-env/env.config.local.json` runs alongside the committed ones, from the primary checkout and from a spec worktree (proven by `env-config-local.test.js` and a `disposition --reviewers` CLI test).
- With no local file, the config is exactly what it was (proven by a stays-silent test).
- An unreadable local file, or a key other than `review.reviewers`, is reported on stderr and ignored, never fatal (proven by `env-config-local.test.js`).
- A malformed local reviewer entry is reported like a committed one and dropped (proven by `env-config-local.test.js`).

## Decisions

1. **The file is `<project>/.spec-env/env.config.local.json`**, beside the registry and review pages. `.spec-env/` is already ignored by every install and is per machine; every `spec-env` verb anchors on the primary checkout's project folder, so worktrees read the same file.
2. **Only `review.reviewers`, for now.** Anything else in the file is reported and ignored. A general overlay would let one machine quietly change team policy (guards, landing); the auto default already has its own per-person store (`/spec-auto --always`).
3. **Local reviewers are added after the committed ones**, never replacing them: a team reviewer still runs for the person who adds their own.
4. **Every failure is the harmless direction**: a missing file is the usual case and says nothing; an unreadable one says so on stderr and contributes nothing.

## Solution overview

`loadEnvConfig` reads the local file after the committed config and appends
its normalised `review.reviewers`, reusing the existing entry validation and
its `badReviewers` reporting. `env.config.md` and `docs/review.html` document
the file.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `.spec-env/env.config.local.json` → `review.reviewers` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Read local reviewers | ✅ | [01-local-reviewers.md](01-local-reviewers.md) |

## Open questions

- None

## Changelog

- 2026-12-03 — Spec created. Surfaced by LSC: its `env.config.json` is committed and shared, so a reviewer pointing at one machine's script would fail for the whole team.
- 2026-12-03 — Autonomous run: phase 1 built and committed (8e437288), no stops; ended on pause.
- 2026-12-03 — Completed; phase done, tests green (5183 passed).
