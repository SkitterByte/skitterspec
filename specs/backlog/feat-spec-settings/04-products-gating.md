---
github_issue_id: "#399"
---

# Phase 4 — Products and gating settings ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** Products and gating are listed and changed through
`/spec-settings`. Proven by unit and CLI tests.

## Tasks

- [ ] `products.js`: `adopt <key> <CODE>` (creates products.json with `specs`
      as the default product; refuses if one exists), `add <key> <CODE> --dir
      <path>`, `code <key> <CODE>`, `default <key>`. Each validates through the
      existing loader (unique codes, specsDir inside the project and outside
      `.core`). Remove and rename are refused with the reason.
- [ ] Registry entries for products (rows per product) and gating config keys
      (default reason, guidance path). Routed as
      `/spec-settings product add …` etc.
- [ ] In-place text edits for products.json and gating.config.json.
- [ ] Tests: adopt on a fresh repo, adopt refused when one exists, a duplicate
      code is refused, a dir outside the project is refused, `skitterspec
      products` reads back each change. Run `pnpm test`, green.
