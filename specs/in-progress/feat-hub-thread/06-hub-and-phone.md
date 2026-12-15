---
github_issue_id: "#573"
---

# Phase 6 — Hub chrome, phone and removals ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the hub's spec pane carries only the header and the thread, its list mirrors receipts, and the thread works on a phone (screens 4 and 6).

## Tasks

- [ ] Spec header: project chip, spec name, one meta line (`Phase 3 of 3 built · SKS 1 · waiting on you 1m`), "About this spec", and a ⋯ menu holding Start an agent and pair a device
- [ ] Remove from `hub/page.js` item pane: question, verdict, sent and next panels, the "Next for you, 1 of 4 … Go on / Stop" banner, the duplicated question text, the 9-part progress strip, and the pairing/start text from the body
- [ ] List card second line mirrors the receipt (`◌ SKS 1 replying · 19s`, amber `Not picked up · 2m`); the card moves to Running while the agent has it
- [ ] Layout: sidebar 200, list 392, thread text max 720; below 760 one column; on a phone the spec opens full-screen with a back button
- [ ] Flow: moving from one item to the next keeps the thread's shape. The new question lands in the thread below what came before, the reply box stays put and only its chips change, and nothing jumps to the top (operator, 2026-12-15: "stark transition from one layout to the next")
- [ ] Phone: chips and buttons ≥ 44px, textarea 16px, 12px radius; send is the only accent-filled button
- [ ] Update `docs/hub.html` and `docs/review.html`, then `node scripts/docs-freshness.js verify hub review reference`
- [ ] Extend `spec-thread.test.js` and the hub page tests: removed panels absent, ⋯ menu present, card mirror states
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Open a spec waiting on a step on a phone at 390px
  - Where: the hub on a phone
  - Result: no horizontal scroll, script wraps, every target is easy to tap, typing does not zoom
