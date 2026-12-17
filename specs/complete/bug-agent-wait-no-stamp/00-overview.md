---
github_identifier: "#644"
github_url: "https://github.com/SkitterByte/skitterspec/issues/644"
---

# Bug: an agent wait is invisible to the page, so every answer reads "Not picked up"

> **Type:** Bug
> **Name:** bug-agent-wait-no-stamp (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/644
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/agentwait.js

## Symptom

On a spec an agent session is working, a verdict pressed on the thread shows
"✓ Sent · ✓ Picked up · SKS 2 replying", and two minutes later a banner under
it says **"Not picked up after 2m — SKS 2 may have stopped. Your answer is
kept."** with `/spec-reviewed` to type. The pass had been claimed and acted on.
Seen twice running on `feat-hub-easy-access`, 2026-12-17.

## Root cause

The page tells "sent" from "nobody is listening" by a wait stamp beside the
review page, `<spec>.wait-<kind>.json` (`env/turn.js` `readWaits`). Only
`spec-env review|ask|steps wait` write one (`stampedWait`, `cli.js:6957`). An
agent session waits with `skitterspec agent wait` instead, which watches all
three stores and the inbox, and `agentWait` (`agentwait.js:136`) writes no
stamp. With no stamp the page falls back to its two-minute timer and reports
the answer as not picked up, though a wait was running the whole time.

## Failing test (red)

`agent-wait.test.js` › "while an agent wait watches a spec, the page reads a
wait as running, and the code it woke on": runs `agentWait` on a spec, reads
`readWaits` between polls, then wakes it with a verdict.

```
node --test packages/common/test/agent-wait.test.js
✖ while an agent wait watches a spec, the page reads a wait as running, and the code it woke on
  AssertionError [ERR_ASSERTION]: a running agent wait is a running wait to the page
```

Paired with a stays-silent case: a wait on no spec writes no stamp.

## Fix

- [x] `agentWait` stamps all three kinds on the page of the spec it watches,
      moves them when a `target` switches spec, and ends them with the code
      it woke on, on every way out (including a caught signal)
- [x] Failing test now passes (GREEN); `pnpm test` green
- [x] None

## Impact

_No external surface changes — internal fix only._

## Changelog

- 2026-12-17 — Bug reproduced; failing test added (red). Surfaced by
  `feat-hub-easy-access` phase 1.
- 2026-12-17 — Fixed: `agentWait` stamps review, ask and steps on its
  spec's page and ends them with the code it woke on; test green.
- 2026-12-17 — Completed; fix done, tests green. docs/hub.html re-read
  (its wait-stamp sentence now holds for agent waits too) and verified.
