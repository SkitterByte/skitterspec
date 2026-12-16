---
github_issue_id: "#621"
---

# Phase 1 — Engine: live-aware build tree, leak check, gate ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `spec-env resolve` names where to build (the primary checkout while
live), the leak check stands down while live, and the review gate still covers
the live branch. Proven by unit and CLI tests.

## Tasks

- [x] In `specEnvResolve`, compute live state with `assertPrimaryOnMain` +
      `liveStateFor` (reuse the review render's call). Print
      `build: <primary> (live — edits hot-reload)` or `build: <worktree>`, and add
      `buildTree` and `live` to `--json`. Leave `worktree:` unchanged.
- [x] Make `--record-primary` and `--assert-primary-clean` report
      `unknown: primary is the build tree while <spec> is live` and exit 0 when
      the spec is live. Add a WHAT WOULD FOOL THIS comment: a branch checked out
      by hand with no receipt reads as live.
- [x] In `review-gate.cjs`, resolve a `git commit` in the primary checkout on a
      spec's branch to that spec, so an armed gate refuses it there.
- [x] Tests: resolve live and not-live (text and json); a stays-silent leak
      check while live; the gate refusing a commit from the primary on an armed
      live spec, and allowing one on the base branch.
- [x] Run `pnpm build` and `pnpm test`, green.

## Self-checks

- [x] Resolve prints the new line

  ```sh
  node packages/skitterspec/bin/skitterspec.js spec-env resolve feat-live-edits-follow
  ```

  - Expect: prints build:
