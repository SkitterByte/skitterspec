---
github_issue_id: "#594"
---

# Phase 2 — Controls and receipts in the reply box ✅

> Spec: [00-overview.md](00-overview.md)
> **Status:** Done · steps open

**Goal:** the spec page and the agent page pause, stop and resume a run through the one reply box, with a receipt for each.

## Tasks

- [x] Render control chips from state: working shows Pause after this phase and Stop now; paused shows Resume on auto; stopped shows Resume and Resume on auto. A typed note rides with the control
- [x] Route a control through `_forward` (paired only): `pause` to the run mode switch, `stop` to the hold and the host's `/stop`, `resume` and `resume-auto` to release, then the host's resume or an inbox `/spec-next` for a CLI tab
- [x] Receipts, derived (feat-hub-thread decision 4): Pausing after phase N, then Paused on its review; Stopping, then Stopped with the uncommitted file count (decision 8)
- [x] Append each control to the thread log as your message
- [x] Update `docs/hub.html` and `docs/reference.html`, then `node scripts/docs-freshness.js verify hub reference`
- [x] Add `spec-thread-controls.test.js`: chips per state, unpaired refused, routing, receipts, escaping of the note
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Stop a working CLI tab from your phone, then resume it
  - Where: the spec's page on the phone, with the tab visible on the desk
  - Result: the tab's next tool call is refused and it ends its turn; Resume carries on from where it stopped
- [ ] Pause a hosted auto run from your phone
  - Where: the spec's page on the phone
  - Result: the run finishes its phase and stops on that phase's review
