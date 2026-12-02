---
github_identifier: "#420"
github_url: "https://github.com/SkitterByte/skitterspec/issues/420"
---

# Bug: an Azure Boards ticket reads `ERQ AB#1234` in the tab title

> **Type:** Bug
> **Name:** bug-title-azure-ab-prefix (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/420
> **Area:** `packages/common/src/env/title.js` (`titlePrefix`)
> **Docs:** reference

## Symptom

> "On azure board … the ticket numbers always show as AB#1234 etc - when we
> do the tab title make sure the AB# isn't included so we still get ERQ-1234"

A spec linked to an Azure Boards work item is stamped `AB#1234`. Under code
`ERQ` its tab title leads with `ERQ AB#1234` where every other tracker gives
`ERQ-1234`. Not checked against the latest release; reproduced on `main`.

## Root cause

`titlePrefix` (`packages/common/src/env/title.js:172`) joins an id to the code
only when it is a bare number, `#N` or `N`. `AB#N` is neither that nor a key
starting `<code>-`, so it falls to the last branch and is shown beside the
code as stamped. `AB#` is Azure's constant prefix on every work item in every
project, so it carries nothing the code does not.

## Failing test (red)

`packages/common/test/env-title.test.js`, in "the prefix is the code, the code
and the ticket, or the ticket standing in for the code" and "a linked spec
carries its ticket joined to the code, in every shape". Run with
`node --test packages/common/test/env-title.test.js`.

```
actual: 'ERQ AB#1234',
expected: 'ERQ-1234',
```

## Fix

- [x] `titlePrefix` treats the exact `AB#<digits>` as a bare number, so it
      joins the code: `ERQ-1234`. With no code the id is shown as stamped
- [x] Stays-silent tests: `LAB#12`, `ab#12`, `AB12`, `AB#12a` and `GH#12`
      still show beside the code as stamped
- [x] Update `assets/core/env.config.md` (then `pnpm relink`) and the two
      rows in `docs/reference.html`; stamp it with
      `node scripts/docs-freshness.js verify reference`
- [x] Failing test now passes (GREEN); `pnpm build`, then `pnpm test`: no
      regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Session title | update | `AB#N` under a code reads `<code>-N`, not `<code> AB#N` |

## Changelog

- 2026-12-02 — Bug reproduced; failing test added (red).
- 2026-12-02 — Fixed: `titlePrefix` joins `AB#<digits>` to the code; test
  green. Kept to Azure's exact prefix rather than any `<letters>#<n>`, so
  `GH#12` stays as stamped.
- 2026-12-02 — Completed; fix done, tests green.
