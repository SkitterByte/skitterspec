---
github_identifier: "#415"
github_url: "https://github.com/SkitterByte/skitterspec/issues/415"
---

# Bug: a /spec-* command naming a spec does not title the session after it

> **Type:** Bug
> **Name:** bug-title-names-spec (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Area:** `packages/common/src/env/title.js`, `packages/common/src/cli.js` (`specEnvTitle`, `specCopies`)
> **Docs:** reference

## Symptom

> "I had two tabs today and in each I used /spec-review. The first one changed
> the tab name to project : spec-review - the second stayed at No Spec. […]
> that should be a given through the system that either could be used and
> should result in the same result that the ticket number and name are
> referenced in the tab title?"

Both ERQ tabs ran `/clear`, then:

- tab 1 (`073b5b07`): `/spec-review 70` → `ERQ · /spec-review 70`
- tab 2 (`240a245a`): `/spec-tab .` → `ERQ · No spec`, then `/spec-review 983`
  → still `ERQ · No spec`

Neither title named the spec, and neither would have with a name in place of
the ticket.

## Root cause

`specEnvTitle` (`packages/common/src/cli.js`) learns the spec only from where
the session stands (`specForSession`: a spec worktree, or a spec branch in the
primary checkout). `/spec-review` runs in the primary checkout on the base
branch, so the session has no spec and the title falls to its label. The label
is set once per session (`sessionTitle`, `packages/common/src/env/title.js`):
tab 1's first prompt *was* `/spec-review 70`, so it was quoted; tab 2's was a
hand-back, which pins `No spec` until the session enters a spec
(feat-spec-tab decision 5). The differential is the first prompt, not main vs
worktree, and not name vs ticket: the ref was never resolved at all.

## Failing test (red)

`packages/common/test/env-title.test.js` — `spec-env title: a /spec-* command
naming a spec titles the session after it, by name or ticket alike`. In the
primary checkout on `main`, `/spec-review feat-beta`, `/spec-review #983` and
`/spec-review 983` all read `ACM-983 🔄 0/1 feat-beta`; a handed-back session
takes it too, keeps it on the next prompt, and `/spec-tab` hands it back.

```
node --test --test-name-pattern="naming a spec" packages/common/test/env-title.test.js
actual: 'ACM · /spec-review feat-beta',
expected: 'ACM-983 🔄 0/1 feat-beta',
```

## Fix

- [x] `namedSpecOf(prompt)` in `title.js`: the first non-flag argument of a
      lifecycle command that takes a spec (`review`, `resume`, `start`, `next`,
      `diff`, `push`, `park`, `pr`, `land`, `ide`, `status`, `sync`,
      `reviewed`). `/spec`, `/spec-bug` and the other authoring commands are
      excluded; `/spec-complete`/`/spec-cancel` keep `finishOf`.
- [x] `specNamedBy` in `cli.js` resolves the ref the way `/spec-resume` does:
      folder name first, else a unique ticket match (`sameRef`, now exported),
      over `specCopies` — the copy gathering extracted from `specEnvResume` so
      both read the same specs. Anything unmatched, ambiguous or unresolvable
      is `null`: the title stays as it was.
- [x] The named spec is pinned in the session's `titles.json` entry and used
      while the session stands in no spec; a finish, a hand-back, a `/clear` or
      a worktree spec drops it.
- [x] Failing test now passes (GREEN); `pnpm build && pnpm test` — 5127 pass, 0 fail.
- [x] Stays-silent test: an unknown name, an unknown ticket and `/spec <text>`
      leave the title as before; a pure test pins `namedSpecOf`.
- [x] `docs/reference.html` (`spec-env title`) describes it.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Business rule | update | session title outside a spec: a `/spec-*` command naming a spec (name or ticket) titles the session after it, sticky until finish/hand-back/clear/worktree |
| Config key | add | `.spec-env/titles.json` session entry `pinned` (machine-local state) |
| Docs | update | `reference.html` `spec-env title` row |

## Changelog

- 2026-12-02 — Bug reproduced from the ERQ session records; failing test added (red).
- 2026-12-02 — Kept as a bug rather than a `/spec` feature at the user's call,
  though it extends feat-spec-tab decision 5: a hand-back's `No spec` now also
  yields to a command that names a spec.
- 2026-12-02 — Fixed: lifecycle commands' spec refs resolve (name or ticket) and
  pin the session title; test green.
- 2026-12-02 — Completed; fix done, tests green.
