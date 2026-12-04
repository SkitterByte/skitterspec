---
github_identifier: "#439"
github_url: "https://github.com/SkitterByte/skitterspec/issues/439"
---

# The grill asks for a contract phase across a service boundary

> **Type:** Feature
> **Name:** feat-contract-first-grill (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/439
> **Area:** packages/common/assets/skills/spec/SKILL.md, packages/common/assets/rules/spec-format.md
> **Epic:** epic-wait-states
> **Waits on:** feat-wait-reminders
> **Docs:** none: skill wording only; no page describes the grill's questions

## Summary

When work crosses two services or two repos, `/spec` now asks for the
contract between them to be agreed and tested first, and writes the consuming
side's wait on the other side's release.

## Problem

ereqs and LSC are two repos, and ereqs and Tendering are two services in one.
Work that spans a pair is specced today with the contract implied by whichever
side is built first. The grill asks about API impact and backward
compatibility, and never asks who the other side is or when they can build
against it. The cross-repo wait is then discovered mid-spec and parked by hand.

## Acceptance criteria

- The built `/spec` skill asks, under data and API impact, whether the change crosses a service or repo boundary, and what phase 1 becomes when it does (proven by `node --test packages/common/test/assets-contract-first.test.js` after `pnpm build`)
- The phase template shows the consumer's wait as `> **Blocked on:** release: <repo>/<spec> phase N` (proven by the same test)
- The grill says the question is skipped in silence when one service owns both sides (proven by the same test)

## Decisions

1. **A grill question, not an engine check.** Whether a change crosses a
   boundary is a judgement about the design. The engine cannot see another
   repo's services.
2. **Offer, don't impose**, as with release gating. The grill recommends a
   contract-first phase 1 (the schema or OpenAPI change plus a consumer stub
   test) and records the answer either way in Decisions.
3. **The cross-repo wait stays free text a person judges.** It is written
   `release: <repo>/<spec> phase N` so the board can group it and a reader
   can find the other spec. Rejected: resolving it by reading the other
   checkout. That can show a phase landed, never that it was released, and a
   wrong "met" is worse than a wait.
4. **Same repo, two products uses `Waits on:`** where both specs are epic
   members; the grill says so and does not write a `Blocked on:` for it.

## Solution overview

One paragraph added to Phase A item 5 of `/spec`, one example line in the
phase-file template, and one sentence in `spec-format.md` under `Blocked on:`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Skill/rule | update | `/spec` Phase A item 5, phase template, `spec-format.md` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Grill question, template line and test | ✅ | [01-grill.md](01-grill.md) |

## Open questions

None.

## Changelog

- 2026-12-03 — Spec created.
- 2026-12-04 — Branch rebased onto main before phase 1: it was cut 23
  commits back, before feat-wait-reminders and feat-proof-phases landed.
- 2026-12-04 — Completed; all phases done, tests green.
