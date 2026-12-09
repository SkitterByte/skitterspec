---
github_identifier: "#509"
github_url: "https://github.com/SkitterByte/skitterspec/issues/509"
---

# Bug: a manual-steps stop never shows as Needs you

> **Type:** Bug
> **Name:** bug-steps-not-needs-you (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/509
> **Area:** packages/common/src/env/nextaction.js, packages/common/src/env/inflight.js, packages/common/test/env-nextaction.test.js
> **Docs:** reference

## Symptom

On feat-hub-address phase 3 (2026-12-09), `/spec-next` stopped at its manual
steps and posted a turn whose current item was `{ type: steps, phase 3,
step 1 }`. The hub didn't list the spec under Needs you. `skitterspec status
--board --json` put it under `running`, with verb `building`, state
"phase 3 of 4 · 14 files uncommitted", and the reason "building — nothing to
run yet". The person was the one holding the work up, and nothing told them so.

## Root cause

`nextAction` (`packages/common/src/env/nextaction.js`, the in-progress ladder)
checks, in order: an answer in flight, waiting passes, open questions, an
armed gate, then `a.dirty > 0 → building`. A manual-steps stop never arms the
gate, because the phase did not end. It also always leaves the phase's code
uncommitted. So `dirty` decides the answer, and the turn's current item,
which says the agent is waiting on the person's steps, is never read. The
turn is on the row (`readTurnSummary`) but only its `status` is consulted.

## Failing test (red)

`packages/common/test/env-nextaction.test.js`: "a turn waiting on the
person's steps is Needs you, even with a dirty tree", and "a turn waiting on a
proof is Needs you too". Run with
`node --test packages/common/test/env-nextaction.test.js`.

```
✖ a turn waiting on the person's steps is Needs you, even with a dirty tree
    actual: 'building',
    expected: 'steps',
```

## Fix

- [x] In the ladder, after open questions and before the gate: a turn whose
      current item is `steps` or `proof` returns verb `steps` (state
      "phase N of M · steps waiting").
- [x] Map verb `steps` to action type `steps` in `inflight.js` `TYPE_OF`, so
      the hub draws it hot with its Steps word.
- [x] Give the row a sentence: "Phase N of M waits on steps only you can do."
- [x] Failing tests now pass (GREEN); `pnpm test` with no regressions.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `status --board`: a steps stop is `needsYou`, verb `steps`, type `steps` |
| Route/UI | update | hub Now lists it under Needs you, drawn as Steps |

## Changelog

- 2026-12-09 — Bug reproduced; failing test added (red).
- 2026-12-09 — Fixed: a turn waiting on steps or a proof ranks as Needs you (verb `steps`) above the gate and a dirty tree; tests green.
- 2026-12-09 — Completed; fix done, tests green. `Docs:` changed from none to reference: its list of row types left out question and steps.
