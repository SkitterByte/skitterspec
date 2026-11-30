---
github_issue_id: "#366"
---

# Phase 4 — Per-product placement in GitHub, Linear and Jira ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a spec's ticket is placed by its product in every tracker, not just
Azure. It is re-filed when the spec moves product. Proven by each provider's
plan/apply tests over the two-product fixture.

## Tasks

- [x] Implement the existing sync-core `remote.placement(snapshotDir)` hook
      (`sync-core/src/push.js`, so far only Azure's) in each provider. It
      takes the product from the folder (phase 3) and reads
      `<provider>.products.<key>`:
  - GitHub: `github.products.<key>.label`, a label applied beside
    `labels.spec`/`labels.phase`. An optional `github.productField` names a
    board single-select that is set to `products.<key>.option`.
  - Linear: `linear.products.<key>.projectId`, which the picker pre-selects at
    mint, plus an optional `label`.
  - Jira: `jira.products.<key>.component`, plus an optional `label`.
- [x] Re-file on change. When the recorded `placement` differs from the hook's
      (after `spec move` or a config edit), the plan updates the ticket's
      placement: swap the product label, set the field, project or
      component. Don't touch the team's own labels.
- [x] Refuse a spec whose product has no `<provider>.products` entry once that
      provider declares any (the same rule as Azure). With no
      `<provider>.products`, place nothing, exactly as today.
- [x] Make `spec-sync products` show each provider's per-product placement
      beside the code and `specsDir`, and warn on a provider key that the base
      doesn't declare.
- [x] Ship each provider's config `.example` and `.md` entries.
- [x] Tests (GitHub, Linear, Jira): mint applies the placement; a moved spec
      re-files it; the old product label is removed and the team's labels
      are kept; an unknown product refuses; and a stays-silent test that a
      config without `products` sends no placement. Run
      `pnpm build && pnpm test` until green.

## Notes

The placement value is one string per product (a label, project id or
component). The hook's contract is already a single string, so sync-core and
the snapshot `placement` record need no change. GitHub's optional board field
is a second write within that provider's adapter.
