---
github_identifier: "#471"
github_url: "https://github.com/SkitterByte/skitterspec/issues/471"
---

# Bug: epic members linked unparented when the epic's stamp is on its own branch

> **Type:** Bug
> **Name:** bug-epic-parent-unseen
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/471
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Area:** packages/sync-core/src/normalize.js, packages/provider-kit/src/apply.js
> **Docs:** github

## Symptom

Under `land.specDocs: "branch"`, `/spec` wrote `epic-hub` and four members,
each in its own `--docs` worktree. The epic was linked first from its worktree
(`spec-sync plan` + `apply`): #453 created, overview stamped, snapshot
recorded. Linking each member straight after, from its own worktree, printed:

```
issue created: #454
!! epic epic-hub is not linked yet — parent skipped (push the epic first)
sub-issue created: 01-design → #455
```

All four members (#454, #458, #462, #467) were created with no parent.
Engine 25.5.0, skitterspec-github, API transport. The message named a step
already done.

## Root cause

`linkedEpic` (`packages/sync-core/src/normalize.js:544`) looked for the epic's
overview only in the member's own tree. The epic's `github_identifier` existed
only as an uncommitted edit in the epic's worktree (branch `epic/hub`), so the
lookup found no folder (`found: false`), and `apply.js:235` printed the same
"not linked yet" line for not-found and found-but-unstamped. A later push
could not repair it either: the member's tree still never sees the epic until
the epic's branch lands. `linkedIncident` had the same shape.

## Failing test (red)

`packages/github/test/cli-sync.test.js`, section `bug-epic-parent-unseen`,
real git fixtures in a temp folder:

- a member finds its epic stamped only, uncommitted, in the epic worktree
- a member finds its epic stamped only on the epic branch, no worktree
- a member linked before its epic was visible gains the parent on a later push
- an epic found nowhere says so, rather than "push the epic first"

Plus `packages/sync-core/test/sync-incident-headers.test.js`: linkedIncident
reads a stamp committed only on the incident branch.

Red: `actual: [], expected: [ '#40' ]` (no `setParent`), and the reported
`!! epic epic-library is not linked yet — parent skipped (push the epic first)`.

## Fix

- [x] New `packages/sync-core/src/sibling-spec.js`: `findSiblingSpec` looks in
      this tree, then every live worktree off disk (uncommitted counts), then
      every local and remote-tracking branch via one `git cat-file --batch`,
      never fetched; first stamped copy wins. `linkedEpic` and
      `linkedIncident` use it
- [x] `apply.js`: a not-found epic says it was looked for here, in worktrees
      and on branches; a found-but-unstamped one says push the epic, then
      `/spec-push` this spec
- [x] Later push: the projection's `Epic:` line changes from the name to `#N`
      once the stamp is visible, so `/spec-push` has an update to ride and sets
      the parent (covered by the later-push test)
- [x] `docs/github.html` epic paragraph updated; page verified
- [x] Failing tests now pass (GREEN); `pnpm build` and `pnpm test` green

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-sync apply`: epic parent resolved from worktrees and branches; new not-found message |
| Service | add | `sync-core/src/sibling-spec.js` `findSiblingSpec` |

## Changelog

- 2026-12-07 — Bug reproduced; failing tests added (red).
- 2026-12-07 — Fixed: epic and incident lookups read worktrees and branches; honest skip message; tests green.
- 2026-12-07 — Completed; fix done, tests green. azure-boards, jira and linear pages re-read and verified (their epic sentence stays true).
