---
github_identifier: "#618"
github_url: "https://github.com/SkitterByte/skitterspec/issues/618"
---

# Bug: a torn-down specless branch cannot take its closing reply

> **Type:** Bug
> **Name:** bug-turn-after-teardown (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/cli.js (`specEnvTurn`)
> **Docs:** reference

## Symptom

`/no-spec fix-hub-grant-test-clock` took `Commit & Land`, landed, and ran
`spec-env down`, which forgets the specless record. The closing
`spec-env turn post fix-hub-grant-test-clock --reply "Landed …"` then failed:

```
spec-env turn: spec not found under specs/**: fix-hub-grant-test-clock (searched: …)
```

The page's thread stayed on "agent replying", because the post that ends
the turn never landed.

## Root cause

`specEnvTurn` (`packages/common/src/cli.js`) resolves the name with
`resolveSpecWithWorktree` before reading the turn. A specless name resolves
only through its registry record, and `down` removes that record, so once
the branch is torn down the name no longer resolves. Its turn, thread and
verdicts are still on disk under `.spec-env/reviews/`. A real spec does not
hit this: its folder lands in `specs/complete/` and still resolves.

## Failing test (red)

`packages/common/test/turn.test.js`, "cli: a torn-down specless branch whose
turn is on disk still takes its closing reply". Run with
`node --test packages/common/test/turn.test.js`.

```
✖ cli: a torn-down specless branch whose turn is on disk still takes its closing reply
  spec-env turn: spec not found under specs/**: fix-y
```

## Fix

- [x] When the name does not resolve, but it is a plain name and a turn is
      already posted for it, post against that turn with no spec folder
      (phase refs are then not checked, as for any unreadable folder)
- [x] Failing test now passes (GREEN); run `pnpm test`
- [x] Stays-silent test: a name with no spec and no turn, or a name that is
      not a plain name, still refuses and writes nothing
- [x] Found on the way: a single-pass spec (no phase files) could not post
      its review item, since `readPhases` (`env/turn.js`) read no phase files
      as no phases. No phase files is now cannot-tell (null), so no ref is
      refused; a spec with phase files still refuses a phase it lacks

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env turn post\|show <name>` falls back to a name whose turn is on disk |
| CLI command | update | `spec-env turn post` takes a review item for a spec with no phase files |

## Changelog

- 2026-12-15 — Bug reproduced; failing test added (red).
- 2026-12-15 — Fixed: a turn post falls back to a plain name whose turn is on disk; test green, 6392 passed.
- 2026-12-15 — Found while posting this fix's own turn: a spec with no phase
  files could not post a review item. Fixed in the same pass; 6393 passed.
- 2026-12-15 — Completed; the fix is in, tests green (6393 passed). Docs check: reference.html now says how turn post treats both cases.
