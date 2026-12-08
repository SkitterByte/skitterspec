---
github_identifier: "#490"
github_url: "https://github.com/SkitterByte/skitterspec/issues/490"
---

# Bug: a cancel stops on the review gate, and /spec-skip splits a quoted reason

> **Type:** Bug
> **Name:** bug-cancel-blocked-by-gate
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/490
> **Author:** Reuben Greaves
> **Raised:** 2026-12-08
> **Area:** packages/common/src/cli.js (splitSkipArgs, specEnvReviewGate), packages/common/assets/commands/spec-skip.md, packages/common/assets/hooks/review-gate.cjs, packages/common/assets/skills/spec-cancel/SKILL.md
> **Docs:** review

## Summary

Cancelling a spec whose last phase was waiting on a review page no longer
stops part-way, and `/spec-skip "<reason>"` works with or without quotes.

## Symptom

Cancelling `chore-ask-probe` with phase 1's page still owing a verdict:

```
spec-env review gate: chore-ask-probe is awaiting a verdict (phase 1)
```

The hook refused the cancellation commit. The spec was already moved to
`cancelled/` and #488 already read Cancelled. The refusal said to type
`/spec-skip "<reason>"`, and doing exactly that failed:

```
spec-env review skip: cannot tell which spec — spec not found under specs/**: cancelled
```

The operator: "if I say cancel then cancel regardless of the review".

## Root cause

1. `packages/common/assets/commands/spec-skip.md` runs
   `review skip "$ARGUMENTS"`, and both its `argument-hint` and the hook's
   refusal (`review-gate.cjs:228`) tell the operator to type the reason in
   quotes. The two pairs cancel, the shell splits the reason into words, and
   `splitSkipArgs` (`cli.js`) read any two positionals as spec then reason, so
   the first word became the spec. It also kept only `args[1]`, dropping the
   rest of a named spec's reason.
2. `specEnvReviewGate --for-command` denies every commit in an armed spec's
   worktree. Nothing told a cancellation, which abandons the work under review,
   apart from a commit that keeps it.

## Failing test (red)

- `packages/common/test/env-review-gate.test.js`: "a quoted reason that the
  shell split into words is still one reason" (exit 1, expected 0) and "a
  named spec keeps every word of the reason after it".
- `packages/common/test/env-review-gate-cancel.test.js`: "the commit that
  cancels the spec is let through" (denied, expected no opinion).

## Decisions

1. **The engine lets the cancellation commit through. The cancel skill does
   not record a skip.** The positive signal is the spec's folder standing in
   `cancelled/` in its own worktree and nowhere else, so it holds without
   Claude lifting a guard. A copy left beside the in-progress folder is still
   refused. Rejected: `/spec-cancel` running `review skip` itself, which is
   Claude clearing a guard aimed at Claude.
2. **The gate's record is untouched by a cancel.** Nothing was concluded about
   the phase, so nothing is logged. The spec's Changelog carries the reason.
3. **The first of several positionals is a spec only when it resolves to one**,
   the same rule the single-positional form already follows. Otherwise every
   word is the reason, joined with spaces.
4. **The quotes come out of the hint and the refusal.** The template keeps
   `"$ARGUMENTS"` so a reason with an apostrophe still reaches the engine.
5. **Out of scope: `spec-env down --force` planning `git branch -d` for an
   unlanded branch.** It is deliberate (`teardown.js`: a forced teardown of
   unlanded work fails loudly rather than `-D`).

## Fix

- [x] Join every positional into the reason unless the first resolves to a spec
- [x] Let `gate --for-command` pass a commit when the spec sits only in `cancelled/` in its worktree
- [x] Drop the quotes from `/spec-skip`'s hint and the hook's refusal; update the skip and cancel docs
- [x] Failing tests pass (GREEN); `pnpm build` and `pnpm test` green

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env review skip [<spec>] <reason…>` |
| CLI command | update | `spec-env review gate --for-command` (cancelled spec passes) |
| Skill/rule | update | `/spec-skip` hint, review-gate hook refusal, `/spec-cancel` |

## Changelog

- 2026-12-08 — Bug reproduced cancelling chore-ask-probe; failing tests added (red).
- 2026-12-08 — Fixed: skip joins a split reason; the gate lets a cancel's commit through; quotes dropped from /spec-skip's hint and refusal; tests green.
- 2026-12-08 — Completed; fix done, tests green.
