---
github_issue_id: "#388"
---

# Phase 1 — Titles show the product's square ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a session's title leads with its product's square, distinct across
products and projects on this machine, proven by engine tests over a fake
multi-product repo.

## Tasks

- [ ] `env/colour.js`: take an optional product key — `colour` for the
      default product or no products, `colours.<key>` otherwise (decision 4);
      `autoColour` hashes `<project>/<key>` for a non-default product
      (decision 5)
- [ ] `specEnvTitle`: resolve the session spec's product (`productOf`), else
      `defaultProduct`, and pass it to `ensureColour` (decision 1)
- [ ] `otherProjectColours`: one `<project>/<key>` entry per product of a repo
      with products, each its own pinned or automatic square; this repo's
      other products count as holders too (decisions 2, 6)
- [ ] Cannot tell (malformed `products.json`, unmatched product, unreadable
      `local.json`) falls back to the repo's square and writes nothing
      (decision 7)
- [ ] Tests: two products get different squares; no-spec session shows the
      default product's; a repo without products is byte-for-byte unchanged;
      an existing pinned `colour` stays the default product's; a pinned
      product square never moves when another appears; a malformed
      `products.json` stays silent and writes nothing
- [ ] Run `pnpm build`, `pnpm relink` and `pnpm test` — green before the phase
      is done
