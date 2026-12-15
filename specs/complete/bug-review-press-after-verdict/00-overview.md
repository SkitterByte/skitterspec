---
github_identifier: "#619"
github_url: "https://github.com/SkitterByte/skitterspec/issues/619"
---

# Bug: a review page pressed after the thread's verdict waits for nobody

> **Type:** Bug
> **Name:** bug-review-press-after-verdict (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/env/serve.js, packages/common/assets/review/page.html
> **Docs:** review, reference

## Symptom

On 2026-12-15 the `fix-hub-grant-test-clock` fix took **Commit & Land** from
its thread's reply box. The session claimed it, landed it and tore the
worktree down. The Reviews tab, rendered before that verdict, still offered
live verdict buttons, and pressing **Commit & Land** there showed "Sent —
waiting for Claude to pick it up…". It then said the pass was still waiting
to be picked up, with a `/spec-reviewed <code>` to run, for a spec that no
longer had a branch.

## Root cause

`receivePass` (`packages/common/src/env/serve.js`) took every press from a
review page as a new pass. The thread's reply route refuses once nothing is
waiting ("nothing here is waiting on an answer now"), but a press from the
review page skipped that check. It minted a code with `addPending`, and
nothing would ever claim it: the review had already been decided and picked
up, and the session had stopped waiting.

## Failing test (red)

`packages/common/test/env-review-envelope.test.js`, "receive: a press from a
page rendered before the claimed verdict mints nothing". A thread pass is
claimed, then a press arrives from a page rendered a minute earlier. Run with
`node --test packages/common/test/env-review-envelope.test.js`. Red:

```
expected: [ null, 'decided' ]
actual:   [ '524308', undefined ]
```

## Fix

- [x] `receivePass` answers `{ code: null, state: 'decided' }`, and writes
      nothing, when the decision log holds a verdict made at or after the
      page's own `generatedAt`. A page with no parseable render time, or an
      unreadable store, is taken as before.
- [x] The review page ends on "Already decided elsewhere — nothing sent" for
      that answer: no spinner, no command, buttons closed.
- [x] `docs/review.html` says what a press on a page older than the verdict
      does.
- [x] Failing test now passes; `pnpm build` and `pnpm test` green. A
      stays-open test keeps a press from a page rendered after the verdict,
      or with no render time, working as before.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Endpoint | update | POST `/<token>/<spec>` (a review pass) answers `state: decided` for a page older than the last claimed verdict |
| Route/UI | update | review page: the `decided` ending |

## Changelog

- 2026-12-15 — Bug reproduced; failing test added (red).
- 2026-12-15 — Fixed: a press from a page older than the claimed verdict
  mints no pass and the page says so; test green.
- 2026-12-15 — Completed; fix done, tests green. reference.html re-read
  against the serve.js change and re-stamped.
