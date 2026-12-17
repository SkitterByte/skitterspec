---
github_identifier: "#645"
github_url: "https://github.com/SkitterByte/skitterspec/issues/645"
---

# Bug: agent wait watches one spec, so a second spec's page cannot wake the session

> **Type:** Bug
> **Name:** bug-agent-wait-one-spec (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/645
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/agentwait.js, packages/common/src/agentcmd.js
> **Docs:** reference, hub

## Symptom

A session bound to one spec (`/spec-start feat-a`) writes a second with
`/spec`, which moves it into `feat-b`'s own `--docs` worktree, and arms
`skitterspec agent wait --since <t>` there. It prints

```
agent wait: waiting for a message, a verdict or an answer for feat-b since …
```

and a verdict pressed on `feat-a`'s page never wakes it. One wait per session
is the rule, so nothing else is listening: the pass sits unclaimed and the
page reads "Not picked up".

## Root cause

`agentWaitCommand` (`packages/common/src/agentcmd.js:271`) chose **one** spec,
`flags.spec || hereSpec || binding`, so standing in a worktree replaced the
binding rather than joining it (the precedence `bug-agent-wait-docs-page`
introduced). `agentWait` (`packages/common/src/agentwait.js`) took a single
`{ spec, project }` from `target()` and read and stamped only that page.

## Failing test (red)

`packages/common/test/agent-wait.test.js`, run with
`node --test packages/common/test/agent-wait.test.js`:

- *bound to one spec and standing in another's worktree, a verdict on the
  bound spec wakes it* — `actual: 1, expected: 0`
- *watching two specs, both pages read a wait as running* —
  `feat-bound's page should read a wait as running: {"running":false,…}`
- *STAYS SILENT: a verdict on a spec the session neither stands in nor is
  bound to wakes nothing* (passes before and after)

## Fix

- [x] `agentWait` watches a list: `target()` answers `[{ spec, project }]`,
      `arrivals` reads every page in it (`watchList` dedupes), each hit names
      its spec, and every watched page is stamped; only the woken one ends
      with the code
- [x] `agentWaitCommand` watches the worktree's spec **and** the binding,
      re-read every poll; `--spec` stays the one spec watched
      (`bug-auto-run-rough-edges` keeps it as a deliberate narrowing)
- [x] `docs/reference.html` and `review-wait.md` say "any spec the session is
      on"; `hub.html` re-read, still right
- [x] Failing tests pass; `pnpm build` and `pnpm test` green

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `agent wait` watches the worktree's spec and the bound spec together |
| Skill/rule | update | `spec-diff/review-wait.md`, *In an agent session* |

## Changelog

- 2026-12-17 — Bug reproduced; failing tests added (red).
- 2026-12-17 — Kept `--spec` exclusive: an existing stays-silent test
  (`auto-run-rough-edges`) records it as a deliberate narrowing, and no skill
  passes it.
- 2026-12-17 — Fixed: the wait watches every spec the session is on; tests
  green.
- 2026-12-17 — Completed; fix done, tests green. index and review pages
  re-read against the `review-wait.md` change and stamped.
