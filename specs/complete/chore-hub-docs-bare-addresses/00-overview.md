---
github_identifier: "#650"
github_url: "https://github.com/SkitterByte/skitterspec/issues/650"
---

# Hub docs describe the bare-address hub

> **Type:** Chore
> **Name:** chore-hub-docs-bare-addresses (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/650
> **Author:** Reuben Greaves
> **Raised:** 2026-12-18
> **Area:** docs/hub.html, scripts/hub-docs.test.js
> **Docs:** hub

## Summary

`docs/hub.html` stops describing hub tokens and device pairing, which
`fe046be2` removed, and a test keeps tokened hub paths from coming back.

## Problem

`fe046be2` (feat-hub-easy-access) serves the hub at its bare address with no
token and no pairing, but `docs/hub.html` still writes hub paths as
`/<token>/…` and tells the reader to pair a device. Surfaced while landing
`feat-hub-assign`. A reader following the page builds URLs that 404 and looks
for a pairing step that no longer exists.

## Acceptance criteria

- No hub path in `docs/hub.html` carries `<token>`: the tailnet HTTPS URL,
  `?row=`, `p/<project>/<page>`, `_events`, `_fragment/<key>` and
  `agent/<project>/<name>` are all bare (proven by
  `node --test scripts/hub-docs.test.js`).
- The page no longer tells the reader to pair a device for the hub: the
  link-cookie and `skitterspec host pair` lines, the ⋯ menu's "pair a
  device", and "on a paired device" under Hosted agents are corrected
  against the code (proven by the same test, which also refuses
  `host pair` and `paired device`).
- Review-server tokens and `?pair=`, and relay pairing, stay described,
  because both still exist (proven by the same test passing on
  `docs/review.html` and the relay section unchanged).
- `hub.html`'s `verified:` stamp is this change's commit (proven by
  `node scripts/docs-freshness.js stale` not listing hub).

## Decisions

1. **Only `hub.html`.** `review.html` and `reference.html` mention tokens for
   the review server, which still has one, so they are correct. Rejected:
   sweeping every page, which costs a full re-read for nothing found.
2. **Relay pairing stays.** `skitterspec relay` still pairs a phone with its
   self-hosted relay; only hub pairing went.
3. **A guard test.** `scripts/hub-docs.test.js` fails when `hub.html` writes a
   hub route under `/<token>/` or names `host pair` or a paired device, so a
   later edit cannot reintroduce it. Its blind spot (named in the test): it
   reads one page and a fixed set of words, so new wording or another page
   goes unchecked.

## Solution overview

Re-read each flagged passage against `packages/common/src/hub/` and rewrite
it to the bare address and the one access rule (this machine, the tailnet,
or a password login). Add the test, then stamp the page with
`node scripts/docs-freshness.js verify hub`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Docs page | update | docs/hub.html (token paths, pairing wording) |
| Test | add | scripts/hub-docs.test.js |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Correct hub.html and guard it | ✅ | [01-fix-hub-page.md](01-fix-hub-page.md) |

## Open questions

- None

## Changelog

- 2026-12-18 — Spec created, from a follow-up surfaced by `feat-hub-assign`.
- 2026-12-18 — Phase 1: the guard also found "If the link gets out" naming
  `skitterspec hub rotate`, which no longer exists; it now says to change
  the hub password. "Leave it" and the hub's own writes (login, Check
  answers, relay pairing codes) were corrected too. The test also refuses
  `hub rotate` and "pair a/this device".
- 2026-12-18 — Completed; phase 1 done, tests green.
