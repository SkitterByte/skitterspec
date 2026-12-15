# Bug: agent wait does not wake on a verdict from a --docs page

> **Type:** Bug
> **Name:** bug-agent-wait-docs-page (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/agentcmd.js, packages/common/src/cli.js
> **Docs:** none: the wait's wake sources are not described on a docs page beyond "the spec the session is bound to", which stays true

## Symptom

Reported by the operator: "agent wait didn't wake on a review verdict for a
--docs page". A session running `/spec` writes the spec in its own `--docs`
worktree, renders its page and arms `skitterspec agent wait --since <t>`, as
the Stop hook asks. A verdict pressed on that page (Commit, Commit & Start)
lands in the spec's pending store, and the wait never exits.

## Root cause

`agentWaitCommand` (`packages/common/src/agentcmd.js`, the `spec` line under
"The spec whose verdicts and answers wake it") watches `--spec`, else the
spec the session is bound to. Only `/spec-start`, `/spec-next` and
`/spec-resume` bind (`agent bind`). `/spec` and `/spec-bug` work in a
`--docs` worktree and never bind, so the wait watches no spec and only a hub
message can wake it.

## Failing test (red)

`packages/common/test/agent-wait.test.js`, "wait: unbound, standing in a
spec's worktree, a verdict for that spec wakes it". Run with
`node --test packages/common/test/agent-wait.test.js`.

```
✖ wait: unbound, standing in a spec's worktree, a verdict for that spec wakes it
  Error: never woke
```

## Fix

- [x] With no `--spec` and no binding, the wait watches the spec of the
      worktree it is run from, resolved as every bare command resolves it
- [x] Failing test now passes (GREEN); run `pnpm build` and `pnpm test`
- [x] The worktree beats a binding left from a finished spec; from the
      primary checkout the binding is still watched (stays-silent test)

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `agent wait` with no binding falls back to the worktree's spec |

## Changelog

- 2026-12-15 — Bug reproduced; failing test added (red).
- 2026-12-15 — Fixed: an unbound wait watches the spec of the worktree it runs from; test green, 6352 passed.
- 2026-12-15 — The fix's own review was missed the same way: the session
  was still bound to feat-hub-thread, which /spec-complete had finished and
  torn down, and the binding won. Standing in a spec's worktree now wins
  over any binding.
- 2026-12-15 — Completed; the fix is in, tests green.
