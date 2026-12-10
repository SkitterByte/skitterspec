---
github_issue_id: "#548"
---

# Phase 1 — The framed spec page fits on a phone ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

> **Note:** a stopgap. `feat-agent-feed` and `feat-hub-agents-home` remove the framed item.

**Goal:** a hub item's framed spec page shows its full height on a phone, Send and verdict buttons included, and keeps fitting as it grows.

## Tasks

- [x] Reproduce: render a hub item with an open question and a verdict bar, and find what `FIT_JS` measures short (the frame's layout, the observed element, or load order)
- [x] Write a failing test for the cause, then fix it (observe `documentElement` or use a `MutationObserver`, re-fit after `QUESTIONS_SCRIPT` adds cards, drop any `100vh`/fixed layout inside a frame)
- [x] Make sure the phone bottom bar leaves the frame's last control reachable (bottom padding equal to the bar's height)
- [x] Add or extend the hub page tests; run `pnpm build` and `pnpm test`, green before the phase is done

## Notes

- Cause: `.rd .pv { flex:1 }` gives the frame a zero flex basis, so the height the fit script sets is ignored and the frame stops at its `min-height:70vh` floor (measured in headless Chrome at 390×844: style 2868px, laid out 591px). With `flex:1 0 auto` it lays out at its fitted height (2308px at 390 wide, 1967px at 1400).
- The bottom bar is `position:sticky` and in flow, so it never covers the frame's end; no padding was needed.

## Manual steps

- [x] Open `feat-hub-followups` in a hub item on the phone, scroll to the bottom, and check that the page's verdict buttons (or a question's Send) are on screen and can be pressed
  - Where: phone, on this branch's test hub: http://100.126.111.34:7799/ef2f43ab4658c0e9505f5dbb3b96bab4/?row=skitterspec%2Ffeat-hub-followups (tailnet), or http://192.168.0.241:7799/ef2f43ab4658c0e9505f5dbb3b96bab4/?row=skitterspec%2Ffeat-hub-followups (LAN)
  - Result: the bottom of the framed page is reachable without opening the review page directly

  - Sent from the page, 2026-12-10 15:19 UTC:

  ```result
  Yep, I can see then
  ```

  - Judged pass: The bottom of the framed page is visible on the phone with the frame fitted to its content
