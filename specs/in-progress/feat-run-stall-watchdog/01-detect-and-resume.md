---
github_issue_id: "#582"
---

# Phase 1 — The host tells a stall from an ending, and resumes once ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a hosted turn that ends early is `stalled`, gets one automatic resume, and is never recorded `ended`. Proven by in-process tests.

## Tasks

- [x] In `afterTurn`, when nothing is owed, read `spec-env run status <spec> --json`; an active record with no stop recorded during this turn is a stall (decision 1). An unreadable answer keeps today's `ended` (decision 5)
- [x] Record `state: 'stalled'` with `stall: { reason, at, resumed }`; the reason is the turn's result subtype and the first line of its error text, cut to 200 chars
- [x] On the first stall of a run, enqueue a resume of the same session id with the fixed prompt (decision 3) and set `resumed: true`; on a later stall, do not
- [x] Keep a stalled session across a host restart, as a waiting one is kept
- [x] Show `stopped early` in `host status` and on the hub's hosted rows (`status --board` reads no hosted sessions; it gains the line with the need, in phase 2)
- [x] Add `host-stall.test.js`: stall detected, resumed once, second stall held, restart keeps it, and stays-silent cases (run ended, session owed a review, no run record, unreadable record)
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
