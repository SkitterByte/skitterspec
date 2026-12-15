# Bug: a session stays bound to a spec it finished

> **Type:** Bug
> **Name:** bug-binding-outlives-spec (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/env/binding.js
> **Docs:** none: a binding is described only as "the spec this session works", which this makes true again

## Symptom

`/spec-complete` landed and tore down `feat-hub-thread`, and the session that
built it went on to fix a bug in another worktree. `agent status` still said
`bound to feat-hub-thread`, the hub kept drawing the session on that spec,
and its `agent wait` watched the finished spec, so the operator's Commit on
the new spec's page woke nothing.

## Root cause

A binding is a file under the hub's `bindings/` folder that only
`agent unbind` removes (`packages/common/src/env/binding.js`, `unbind`).
`/spec-complete` and `/spec-cancel` call neither it nor anything else that
would, so `readBinding` and `readBindings` return a binding for as long as
the file exists, whatever became of its spec.

## Failing test (red)

`packages/common/test/agent-binding.test.js`, "a binding to a spec now in
complete/ or cancelled/ is no binding". Run with
`node --test packages/common/test/agent-binding.test.js`.

```
✖ a binding to a spec now in complete/ or cancelled/ is no binding
  actual: { session: '…0001', spec: 'feat-done', … }
  expected: null
```

## Fix

- [x] `readBinding` and `readBindings` drop a binding whose spec folder is in
      the project's `specs/complete/` or `specs/cancelled/`
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test`
- [x] Stays silent: a spec in flight, one found nowhere (on its branch only)
      or a project that cannot be read keeps its binding

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Business rule | update | a binding to a finished or cancelled spec reads as none |

## Changelog

- 2026-12-15 — Bug reproduced; failing test added (red).
- 2026-12-15 — Fixed: a binding to a spec in complete/ or cancelled/ reads as none; test green, 6355 passed.
- 2026-12-15 — Completed; the fix is in, tests green.
