---
github_issue_id: "#365"
---

# Phase 6 — `spec move`, docs and migration note ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a spec can be moved between products with one command, and the docs
describe products. Proven by `spec move` tests and the docs-freshness check.

## Tasks

- [x] Add `skitterspec spec move <name> --product <key>`. It runs `git mv` on
      the folder into the same bucket under the target `specsDir` (creating
      the folder), then rewrites or inserts the `Product:` header. It commits
      nothing, and prints the pathspec for `/commit`. It refuses an unknown
      key, a target that already holds the name, or running in a tree that
      doesn't hold the spec.
- [x] Update `docs/reference.html` (products.json, `products`, `spec move`,
      `{product}`), `docs/azure-boards.html` (the area comes from the folder's
      product), and `docs/{github,linear,jira}.html` (per-product placement and
      re-filing). Stamp them with
      `node scripts/docs-freshness.js verify reference azure-boards github linear jira`.
- [x] Add a `MIGRATION.md` entry: products are opt-in and need nothing done.
      Moving existing specs is `spec move` (or the ereqs `git mv` route).
- [x] Tests: a move from backlog and from an in-progress worktree; header
      inserted and rewritten; each refusal; and moving into a missing
      `specsDir`. Run `pnpm build && pnpm test` until green.
