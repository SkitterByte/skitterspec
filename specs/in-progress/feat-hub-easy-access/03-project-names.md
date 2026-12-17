---
github_issue_id: "#643"
---

# Phase 3 — Projects by name ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the project the hub runs from shows as `skitterspec`, not "(here)", and is still listed first.

## Tasks

- [ ] `env/board.js`: name the project by its own name, and keep the one you run from sorted first
- [ ] Hub routes and agent matching keyed by that name (`_assign/<project>`, `agent/<project>/…`, `p/<project>/…`) still resolve
- [ ] Tests: `board.test.js` has no "(here)" and the order holds; `pnpm test` green
