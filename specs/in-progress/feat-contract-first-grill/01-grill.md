---
github_issue_id: "#440"
---

# Phase 1 — Grill question, template line and test ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `/spec` raises the contract-first question and writes the
cross-repo wait in the agreed form; proven by an asset test.

## Tasks

- [x] Add the boundary question to Phase A item 5 in
      `packages/common/assets/skills/spec/SKILL.md`: who is on the other
      side, a recommended contract-first phase 1, and the answer recorded in
      Decisions either way
- [x] Add the `release: <repo>/<spec> phase N` example to the phase-file
      template's `Blocked on:` guidance, and the `Waits on:` case for two
      epic members in one repo
- [x] Add one sentence to `spec-format.md` under `Blocked on:` naming the
      cross-repo form
- [x] Add `assets-contract-first.test.js`; run `pnpm build` then `pnpm test`
      — green before the phase is done
