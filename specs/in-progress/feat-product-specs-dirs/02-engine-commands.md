---
github_issue_id: "#362"
---

# Phase 2 — Engine lifecycle commands across roots ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** every engine command that builds or parses a spec path goes through
`products.js`, so the full lifecycle works under any product's `specsDir`.
Proven by tests run over a two-product fixture repo.

## Tasks

- [x] Replace the hard-coded paths and regexes in `env/{classify,epic,epicread,specbranches,specstate,nextaction,review,resume,serve,project,projectguard}.js`
      with `specDir` and `matchSpecPath`. This includes the branch-lane
      reader (`land.specDocs: "branch"`).
- [x] Make the `owned` paths for `spec-env stage` and `review --docs`, and the
      `integrate` plan, cover `<specsDir>/<bucket>/<name>/`.
- [x] Have `epic status` and `Waits on:` resolve members across roots.
- [x] Have `gating check` read every root.
- [x] Fix `cli.js` (~l.1401, 3409, 3718, 3779, 4988): have `status` group by
      product code when there are two or more products, and have it report a
      `Product:` header that disagrees with the folder.
- [x] Make `tada/{specs,repo,commits}.js` read all roots and group by product
      code when there are two or more.
- [x] Add the opt-in `{product}` token to `branch.pattern` in
      `env/config.js`. It expands to the lower-cased code, and to nothing
      (collapsing the separator) for the implicit root.
- [x] At `spec-env up`, refuse a new spec name that already exists in another
      product.
- [x] Tests: run a two-product fixture through up → stage → review → integrate
      → epic status (members split across roots) → gating → status grouping.
      Add a stays-silent test for a single-product repo with the default
      pattern. Run `pnpm build && pnpm test` until green.
