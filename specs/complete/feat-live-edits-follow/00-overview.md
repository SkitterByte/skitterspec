---
github_identifier: "#620"
github_url: "https://github.com/SkitterByte/skitterspec/issues/620"
---

# Edits made while live land on the live copy

> **Type:** Feature
> **Name:** feat-live-edits-follow
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/620
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** packages/common/src/cli.js (specEnvResolve, recordPrimary, assertPrimaryClean, live verbs), packages/common/src/env/live.js, packages/common/src/env/building.js, packages/common/assets/hooks/review-gate.cjs, packages/common/assets/skills/spec-next/SKILL.md, packages/common/assets/skills/spec-diff/SKILL.md, packages/common/assets/skills/spec-resume/SKILL.md, packages/common/assets/skills/spec-start/isolation.md, docs/reference.html
> **Docs:** reference

## Summary

While a spec is live on the running dev server, every change the session
makes (review-page fixes and new phases) goes straight onto the live copy
and hot-reloads. You no longer commit, `/spec-live off` and `/spec-live`
again to see a change.

## Problem

`live take` detaches the spec's worktree and checks its branch out in the
primary checkout, so the running server serves it. The session stays where it
was, in the now-detached worktree. `spec-env resolve` keeps reporting that
worktree as the spec's `worktree:`, and `/spec-next` and `/spec-diff` build
there. So nothing the session changes reaches the server, and a commit in the
detached tree never moves the branch either. The operator ends up in a loop:
commit, release, take again. `feat-live-spec-flow` decision 1 already said work
done while live happens in the primary checkout, but nothing tells a skill
where that is.

## Acceptance criteria

- While a spec is live, `spec-env resolve <spec>` names the primary checkout
  as the tree to build in, and says that it is live (proven by
  `env-live-build-tree.test.js`: text `build:` line and json
  `buildTree`/`live: true`).
- When the spec is not live, `build:` equals `worktree:` and nothing else
  changes (proven by the same test's not-live case).
- `--record-primary` / `--assert-primary-clean` don't report live edits as a
  leak. They say `primary is the build tree while live` and exit 0 (proven by
  a stays-silent test in `env-live-build-tree.test.js`).
- The review gate still refuses `git commit` on the spec's branch in the
  primary checkout while a phase owes a verdict (proven by
  `env-live-build-tree.test.js`, running the hook from the primary checkout).
- A migration added while live is written to the live copy, and `live status`
  and the review page's `live:` line say `migrations changed since take` (proven by
  `cli-spec-env-live-edits.test.js`, which adds a migration file after take).
- Under `live.refusedReach: "snapshot"`, with no snapshot taken at take,
  `spec-env live snapshot <spec>` stores one on the receipt that release later
  restores (proven by `cli-spec-env-live-edits.test.js`).
- The skills build in the `build:` tree. After a `live-on` press the session
  `cd`s to the primary checkout (proven by `assets-live-build-tree.test.js`, and end to end by
  `live-round-trip.test.js`).

## Decisions

1. **While live, the build tree is the primary checkout.** Edits hot-reload
   uncommitted, commits advance the branch, and `/spec-complete` already lands
   from there. Rejected: building in the worktree and mirroring changes into
   the primary, which means two trees holding one branch plus drift.
2. **`resolve` gains a `build:` field. `worktree:` keeps its meaning.** Other
   callers (teardown, integrate, the gate) read `worktree:` as the worktree on
   disk, and changing what it means would quietly break them.
3. **Migrations made while live go live, and the run says so.** The operator
   is testing the spec, and in practice they want the migration too. The engine
   reports it and the report's `Notes` row names it. Under `refusedReach:
   "snapshot"` the skill runs `live snapshot` *before* writing the first
   migration file, so `/spec-live off` still restores the database. Rejected:
   asking first every time, and refusing.
4. **The take-time migrations refusal is unchanged.** A branch that already
   carries migrations still meets `refusedReach` at take. This spec only covers
   changes made while live.
5. **The leak check stands down while live, and says so.** Primary edits are
   the intended path then. It reports `unknown`, never `clean`, so it cannot be
   read as a pass (`.claude/rules/negative-checks.md` rule 4).
6. **The session moves on `live-on`, not on `/spec-live`.** `/spec-live` is a
   command the person types, and its output is relayed verbatim. `/spec-diff`'s
   `live-on` action is a skill step, so the `cd` goes there. After a typed
   `/spec-live`, the next skill finds `build:` differing from its cwd and
   follows the existing "different trees" discipline.

## Solution overview

- **Engine.** `specEnvResolve` reads `assertPrimaryOnMain` and `liveStateFor`
  (as the review render already does, `cli.js` near the `WHERE THE BRANCH
  ACTUALLY IS` comment). When the spec is live it prints
  `build: <primary> (live — edits hot-reload)`, otherwise `build: <worktree>`.
  JSON adds `buildTree` and `live`. The leak check returns `unknown` with a
  reason when the spec is live. `live status` and the review render's `live:`
  line compare the branch's migration-glob hits now with the take's
  (the receipt's `headAtTake`). The new `live snapshot
  [spec]` runs `live.snapshot` into the current receipt when it holds none.
- **Gate.** `review-gate.cjs` maps a commit in the primary checkout on a live
  spec's branch to that spec, so a phase owing a verdict still blocks it.
- **Skills.** `/spec-next`, `/spec-diff` fixes and `/spec-resume` take the
  build target from `build:`/`buildTree`. `/spec-diff`'s `live-on` `cd`s
  into the primary checkout after `live take`. Before writing a file matching
  `live.migrations` while live under `snapshot`, the skill runs `live snapshot`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env resolve`: `build:` line, json `buildTree`, `live` |
| CLI command | update | `spec-env resolve --record-primary/--assert-primary-clean`: `unknown` while live |
| CLI command | add | `spec-env live snapshot [spec]` |
| CLI command | update | `spec-env live status`: `migrations changed since take` line |
| Schema/model | update | `.spec-env/live.json` receipt: `+headAtTake` |
| Skill/rule | update | spec-next, spec-diff, spec-resume, isolation.md build in `build:` tree |
| Business rule | update | review gate covers the live branch in the primary checkout |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Engine: live-aware build tree, leak check, gate | ✅ | [01-engine-build-tree.md](01-engine-build-tree.md) |
| 2 | Migrations while live: report and snapshot | ✅ | [02-migrations-while-live.md](02-migrations-while-live.md) |
| 3 | Skills build where the live copy is | ✅ | [03-skills-follow-live.md](03-skills-follow-live.md) |

## Open questions

- [ ] None

## Changelog

- 2026-12-16 — Spec created.
- 2026-12-16 — Phase 1: the gate follows a live spec into the primary checkout
  in the engine (`livePrimarySpec`, used by `review gate --for-command`), so
  `review-gate.cjs` itself needed no change. The tests are in
  `env-live-build-tree.test.js` rather than separate resolve and gate files.
- 2026-12-16 — Phase 2: the receipt records `headAtTake` (a sha) instead of
  `migrationsAtTake` (a file list). Diffing the tree against it also catches
  edits to a migration the branch already had, which a list of names misses.
- 2026-12-16 — `specpage-live.test.js`'s sidecar-watch test fails in the full
  suite on `main` too, so it predates this spec. It is not touched here.
- 2026-12-16 — Phase 3: `.claude/skills` here is the installed team copy
  (5.6.0), refreshed by `skitterspec-github update` and not by `pnpm build`.
  So the asset sources are edited and the mirror task is dropped. `live take`
  also prints a `build in:` line, so a session that typed `/spec-live` sees
  where to build. Three older asset tests pinned the `worktree:` wording;
  they now assert `build:`.
- 2026-12-16 — Phase 3's manual browser check moved to after the release,
  at the operator's call. It is replaced by a self-check, `live-round-trip.test.js`,
  which drives take, a write at `build:`, a live server and release end to end.
- 2026-12-16 — Follow-up surfaced: after release, put a spec live in a project
  with a dev server and confirm a page-requested fix reloads with no re-take.
- 2026-12-16 — Completed; all phases done. The suite is green apart from
  `specpage-live.test.js`'s sidecar-watch test, which fails on `main` too.
  Deferred: the in-project reload check, for after the release.
