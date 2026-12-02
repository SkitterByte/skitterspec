---
github_issue_id: "#413"
---

# Phase 3 — A bare number joins the code: `SKS-410` ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** one pattern for every tracker. An id with no prefix of its own
(`#410`, `410`) is shown as `<code>-410`, matching what a prefixed tracker
already gives (`SKS-29`), proven by `env-title.test.js`.

## Tasks

- [x] Change `titlePrefix` (decision 10): an id that is `#N` or `N` becomes
      `<code>-N`; an id starting `<code>-` still stands in; any other id
      still shows beside the code; with no code the id is shown as stamped
- [x] Update the `titlePrefix`, `titleFor`, `namedTitle` and `hasPrefix`
      comments to the new shapes
- [x] Update `assets/core/env.config.md`, `assets/commands/spec-tab.md`
      (then `pnpm relink`) and the three rows in `docs/reference.html`; stamp
      it with `node scripts/docs-freshness.js verify reference`
- [x] Tests: `#132` and `132` under code `SKS` read `SKS-132` in every spec
      shape and on a named tab; the CLI tests with a stamped
      `github_identifier`
- [x] Stays-silent tests: `ENG-29` still reads `SKS ENG-29`; an id that is
      not a bare number (`#12a`, `GH#12`) is shown beside the code as
      stamped; with no code `#132` is unchanged; a tab named `SKS #132 · x`
      before this change is left as typed
- [x] Run `pnpm build`, then `pnpm test`: green before the phase is done
