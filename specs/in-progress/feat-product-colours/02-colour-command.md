---
github_issue_id: "#389"
---

# Phase 2 — `/spec-colour` per product ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec-colour` and `spec-env colour` show, set and clear a product's
square, defaulting to the product the session shows, proven by engine tests
and one check in a real session.

## Tasks

- [ ] `spec-env colour`: `--product <key>`, defaulting to the session's
      product (else the default); an unknown key is refused, naming the
      products (decision 3)
- [ ] `colourCommand`: parse `--product <key>` so the title hook applies the
      change on the same prompt
- [ ] Bare listing: this repo's products and their squares first, then the
      other projects as `<project>/<key>` where they have products
- [ ] `spec-colour.md`: argument hint and description name `--product`, in
      every package's copy (`pnpm build`)
- [ ] Tests: set and unset by `--product`; an unknown key refused with
      nothing written; the hook path applies `--product`; the listing names
      each product and flags a shared square
- [ ] Update `docs/reference.html` (`spec-env colour`, `/spec-colour`,
      `spec-env title`), run `node scripts/docs-freshness.js verify reference`,
      `pnpm build`, `pnpm relink` and `pnpm test` — green before the phase is
      done

## Manual steps

- [ ] In a scratch skitterspec repo with two products, start a session in a
      spec of each and check the two titles show different squares
- [ ] In one of them send `/spec-colour 🟩 --product <the other key>` and
      check the other session shows 🟩 on its next prompt
