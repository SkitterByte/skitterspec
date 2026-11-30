---
github_issue_id: "#361"
---

# Phase 1 — Products config and the one resolver ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `products.js` loads `specs/.core/products.json` and is the only place
that knows where specs live. Name lookup finds a spec in any root. Proven by
unit tests, including byte-for-byte behaviour when there is no config.

## Tasks

- [x] Add `packages/common/src/products.js`: load and validate
      `products.json` (`specsDir` inside the repo, `code` three letters and
      unique case-insensitively, `defaultProduct` required for two or more).
      A malformed file refuses as a whole. Export `specRoots`, `specDir`,
      `matchSpecPath`, `productOf`, `defaultProduct`.
- [x] With no file, return the single implicit root `{ key: null, code: null, dir: 'specs' }`.
- [x] Treat a `specsDir` missing on disk as empty on read. Comment the blind
      spot beside the check (`negative-checks.md` rule 2).
- [x] Route `env/resolve.js` (bucket lookup, the listing at ~l.838) through
      `specRoots`. When a bare name matches two roots, fail and name both
      candidates.
- [x] Add `skitterspec products [--json]`: the roots, codes and default, plus
      `none` with no file.
- [x] Ship `core/products.json.example` and `core/products.config.md`.
- [x] Tests (`packages/common/test/products.test.js`, and extend `resolve`):
      no file gives today's paths exactly; a missing `specsDir` stays silent;
      a duplicate code refuses; a `specsDir` outside the repo refuses;
      cross-root lookup works; an ambiguous name names both. Run `pnpm test`
      until green.
