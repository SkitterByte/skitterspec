# Bug: a forced teardown plans a branch delete git must refuse

> **Type:** Bug
> **Name:** bug-forced-down-branch (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** packages/common/src/env/teardown.js, packages/common/src/cli.js, packages/common/assets/skills/spec-cancel/
> **Docs:** reference

## Symptom

Cancelling `chore-host-toy` (unlanded, never pushed), `/spec-cancel` offered
"accept the loss (the worktree and its commits go)" with
`spec-env down --force`. The forced plan printed:

```
run these:
  git worktree remove --force …/skitterspec-wt/host-toy
  git branch -d chore/host-toy
```

The second line failed (`error: the branch 'chore/host-toy' is not fully
merged`), so the teardown read as broken and the commits had not gone.

## Root cause

`planDown` (`packages/common/src/env/teardown.js:123`) plans `-d` for every
unlanded branch, on purpose: `--force` lifts the planner's guards, never the
branch, so the commits survive on the branch ref. For an unlanded branch with
unpushed commits, git's refusal is certain, so that plan always ends in a
failing line. `/spec-cancel` then described the forced path as losing the
commits, which the engine was designed not to do.

Decision (2026-12-16, with the operator): keep the engine's safety. The fix
says what it does instead of changing it.

## Failing test (red)

`packages/common/test/env-teardown.test.js` — `--force on an unlanded,
unpushed branch keeps the branch and says so`: expects the commands to be
only the worktree remove, and `keptBranch` to name the branch and its `-D`.
`node --test packages/common/test/env-teardown.test.js`:

```
actual: [ 'git worktree remove --force /wt/thing', 'git branch -d feat/thing' ],
expected: [ 'git worktree remove --force /wt/thing' ],
```

## Fix

- [x] `planDown`: an unlanded branch with `unpushed === true` plans no branch
      delete and returns `keptBranch: { branch, deleteWith }`; pushed or
      unreadable keeps `-d` (git's to answer)
- [x] `spec-env down` prints `branch kept:` and the `-D` outside `run these:`;
      the refusal says an unlanded branch is kept
- [x] `/spec-cancel`: the force option says the branch stays as the last
      copy, and the `-D` is run only when the person says to drop the commits
- [x] `docs/reference.html`: the `spec-env down` row describes the kept branch
- [x] Failing test now passes (GREEN); `pnpm test` green
- [x] Stays-silent tests: forced + landed still `-D`s; forced + pushed keeps `-d`

Out of scope: checkout mode (`planDownCheckout`) has no `unpushed` signal, so
its forced unlanded plan keeps `-d` (cannot tell → git answers).

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env down --force` on unlanded, unpushed work: no `git branch -d`; prints `branch kept:` |
| Skill/rule | update | `/spec-cancel` step 7's force option wording |

## Changelog

- 2026-12-16 — Bug reproduced; failing test added (red). Scope chosen with
  the operator: keep the branch and say so, rather than `-D` under force.
- 2026-12-16 — Fixed: forced plan keeps an unlanded, unpushed branch and
  names the `-D`; cancel skill and reference row corrected; test green.
- 2026-12-16 — Completed; fix done, tests green. Re-read index.html
  against the change and stamped it.
