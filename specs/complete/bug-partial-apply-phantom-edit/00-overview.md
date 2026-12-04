---
github_identifier: "#445"
github_url: "https://github.com/SkitterByte/skitterspec/issues/445"
---

# Bug: a retried push reports its own write as a remote edit

> **Type:** Bug
> **Name:** bug-partial-apply-phantom-edit (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-04
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/445
> **Area:** packages/provider-kit/src/apply.js, packages/sync-core/src/compare.js
> **Docs:** none: internal sync behaviour; no page describes the remote-edit warning's retry case

## Summary

A push that fails part-way no longer makes its retry warn that someone edited
the issue on the tracker, when the only edit was the failed push's own write.

## Symptom

During feat-proof-phases (2026-12-04), `spec-sync apply` twice failed with
GitHub's `Something went wrong while executing your query`. Each retry then
printed:

```
!! #435's body was edited on GitHub since the last push — this replaces it
```

Nobody had edited #434 or #435. A warning that fires on a healthy retry
teaches people to ignore the one that means a teammate's edit is being
overwritten.

## Root cause

`applyInner` in `packages/provider-kit/src/apply.js` writes the spec issue
(step 4) and each sub-issue (step 5) and records the base snapshot only at
step 7, once the read-back has succeeded. A throw after a write that landed
leaves the snapshot describing the body from before that write. The retry's
`remoteDescriptionEdited` / `remoteSubIssueEdited` compare the tracker against
the stale snapshot, find a difference, and blame someone else. They never ask
whether the tracker already holds exactly what this push is about to write.

## Failing test (red)

`packages/provider-kit/test/apply-partial-retry.test.js` →
*a retry after a part-way failure does not report its own write as a remote
edit*: link a spec, edit a phase's goal, push with a tracker whose read-back
throws after the write lands, then push again and assert no edited line. Its
pair, *a body edited on the tracker by someone else is still reported*, must
stay green.

```
node --test packages/provider-kit/test/apply-partial-retry.test.js
✖ a retry after a part-way failure does not report its own write as a remote edit
  actual: [ '  !! T-2 edited' ]
```

## Fix

- [x] Add `remoteHoldsBody(remote, body, config)` to sync-core's `compare.js`:
      does the tracker already hold this body, by the same comparison the
      edit check uses (dialect and summary block included)? `null` when it
      cannot tell
- [x] In `apply.js`, warn of a remote edit to the issue or a sub-issue only
      when the body differs from the snapshot **and** is not the body this
      push is about to write (after splicing)
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test` with
      no regressions
- [x] Hardening: none. Recording a partial snapshot on a throw was rejected:
      it would mark unsent items as sent, and the next push would skip them

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Business rule | update | the remote-edit warning ignores a body that already equals this push's |
| Service | add | sync-core `remoteHoldsBody` |

## Changelog

- 2026-12-04 — Bug reproduced; failing test added (red).
- 2026-12-04 — Fixed: the remote-edit warning skips a body that already
  equals what this push writes (`remoteHoldsBody`), for the spec issue and
  each sub-issue; test green, 5208 passed.
- 2026-12-04 — Completed; fix done, tests green.
