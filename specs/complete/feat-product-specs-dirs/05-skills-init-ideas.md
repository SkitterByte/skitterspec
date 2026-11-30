---
github_issue_id: "#364"
---

# Phase 5 — Skills, init and per-product ideas ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the lifecycle skills write, move and report specs under their
product's folder, `init` lays out each product's buckets, and ideas are kept
per product. Proven by asset tests on the built distributions and by
`idea` tests.

## Tasks

- [x] `/spec`: when `skitterspec products --json` lists two or more products,
      ask which one, recommending a product from the `Area:` paths. Write
      `<specsDir>/backlog/<name>/` and `> **Product:** <key>` together.
- [x] Make `/spec-start`, `/spec-complete`, `/spec-cancel`, `/spec-bug`,
      `/spec-hotfix`, `/spec-incident`, `/spec-resume`, `/spec-tada`,
      `/spec-todo` and `/spec-epic-next` take the spec's folder from the
      engine (resolve or stage output) rather than spelling
      `specs/<bucket>`. The bucket `git mv` stays inside `specsDir`.
- [x] Update `rules/spec-format.md` and `rules/spec-planning.md`: the product
      layout, the `Product:` header, and names unique across products.
- [x] Make `init` create the lifecycle folders under each product's
      `specsDir`. `.core/` stays at the root.
- [x] Make `idea.js`/`ideacmd.js` keep a file-backed `ideas.md` at
      `<specsDir>/ideas.md`. `idea add --product <key>` picks the file (the
      default product when omitted). `idea list` groups by product code, and
      `idea drop` finds the id in any product file.
- [x] Tests: asset tests (after `pnpm build`) check that the skills carry no
      bare `specs/<bucket>` paths where the engine supplies one. `idea` tests
      cover two products, a missing product file (reads empty, created on
      add) and a single product unchanged. Run `pnpm build && pnpm test` until
      green.
