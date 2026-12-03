---
github_issue_id: "#425"
---

# Phase 3 — Grill asks for each criterion's proof ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec` grilling requires every acceptance criterion to name the test or command that proves it, proven by an asset test on the built skill.

## Tasks

- [ ] Add the requirement to Phase A item 2 of `packages/common/assets/skills/spec/SKILL.md`, and to the `## Acceptance criteria` template line
- [ ] Add an asset test asserting the built skill carries it
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
