---
github_identifier: "#359"
github_url: "https://github.com/SkitterByte/skitterspec/issues/359"
---

# Bug: a `--docs` worktree can't commit when hooks need installed tooling

> **Type:** Bug
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/359
> **Name:** bug-docs-worktree-hook-runtime
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** `packages/common/src/env/{config,provision,bootstrap}.js`
> **Docs:** reference

## Symptom

Found in a consumer repo (ereqs) on skitterspec 25.0.0. Every `/spec` run there
fails at the committing verdict:

1. `skitterspec spec-env up <spec> --docs`, its `git worktree add`, then
   `spec-env bootstrap <spec> --docs`.
2. Write the spec and commit it with a pathspec, as the `commit` verdict does.
3. Refused:

```
.husky/pre-commit: line 2: .husky/_/husky.sh: No such file or directory
```

The reporter's workaround: symlink `.husky/_` and `node_modules` from the
primary checkout into the worktree, and list `/.husky/_` in
`.git/info/exclude`.

## Root cause

`worktreeSteps` (`packages/common/src/env/provision.js`, the `if (!docs)` block)
drops `setup` in documents mode. In a husky repo `setup` is the `pnpm install`
whose `prepare` generates the gitignored `.husky/_/` and `node_modules`, while
`core.hooksPath=.husky` is shared by every worktree — so the hook fires in the
documents worktree without its runtime. There was no way to give a documents
worktree only what its hooks need: plain `seedFiles` also apply to the full
bootstrap, where a linked `node_modules` would have `pnpm install` write
through it into the primary checkout's.

## Failing test (red)

`packages/common/test/cli-spec-env-bootstrap-docs-seeds.test.js` — a real git
repo with a husky v8 hook and a real `git worktree add`. Run with
`node --test packages/common/test/cli-spec-env-bootstrap-docs-seeds.test.js`.
Red before the fix:

```
✖ docs.seedFiles links the hook runtime, and the spec commits
  Error: ENOENT: no such file or directory, lstat '…-wt/x/.husky/_'
✖ the flagless bootstrap unlinks docs seeds before setup, so setup builds its own
```

## Fix

- [x] New config key `docs.seedFiles` (default `[]`): gitignored paths that
      `bootstrap --docs` links from the primary checkout, always as symlinks
- [x] A docs link git would show as untracked (a directory ignored only from
      inside itself, or by a trailing-slash pattern) is added, anchored, to
      the shared `info/exclude`; `check-ignore` that cannot answer writes nothing
- [x] The flagless bootstrap runs an `unlink` step per docs seed before
      `setup`, removing only a link that resolves to the primary checkout's own
      path; a real directory or a foreign link is kept in silence
- [x] Failing test now passes (GREEN); `pnpm build` and `pnpm test` green
      (4722 passed, 1 skipped)
- [x] Docs: `env.config.md` asset and `docs/reference.html` (`bootstrap` row)

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `docs.seedFiles` in `env.config.json` |
| CLI command | update | `spec-env bootstrap --docs` links docs seeds; flagless run unlinks them before `setup` |

## Changelog

- 2026-11-30 — Bug reproduced; failing test added (red).
- 2026-11-30 — Chose the `docs.seedFiles` route from the handoff over an
  offer at the verdict: it makes the commit succeed rather than explaining
  why it did not, and a repo with no key is untouched.
- 2026-11-30 — Fixed: `docs.seedFiles` linked in documents mode, excluded from
  status, unlinked before `setup`; test green.
- 2026-11-30 — Completed; fix green, tests green.
