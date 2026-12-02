---
github_identifier: "#416"
github_url: "https://github.com/SkitterByte/skitterspec/issues/416"
---

# Bug: a session that enters its spec mid-turn keeps the old tab title

> **Type:** Bug
> **Name:** bug-title-stale-after-spec (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/416
> **Area:** `packages/common/assets/hooks/session-title.cjs`, `packages/common/src/env/hooks.js`, `packages/common/src/cli.js` (`specEnvTitle`)
> **Docs:** reference

## Symptom

> "I noticed I work through spec got a ticket number but the tab title hasn't
> updated yet"

An ereqs session read `ERQ · No spec`. `/spec` wrote
`chore-boards-product-areas`, linked it as AB#1286 and moved the session into
its worktree, all in one turn. The turn ended waiting on the review page and
the tab still read `ERQ · No spec`.

The same happens on any path where the session reaches a spec without a
prompt naming it: `/spec`, `/spec-bug`, `/spec-hotfix`, `/no-spec`, and a
`Commit & Start` verdict, which builds all of phase 1 with no prompt typed.

## Root cause

The title is set only by the `UserPromptSubmit` hook
(`packages/common/src/env/hooks.js:111`). When `/spec …` was submitted the
session stood in the primary checkout and the spec did not exist, so
`specForSession` (`packages/common/src/cli.js:5037`) answered null and the
title stayed a label. Nothing asks again until the next prompt.
`bug-title-names-spec` does not reach it: `/spec` takes a description, not a
spec (`packages/common/src/env/title.js:101`).

**A session title cannot be set mid-turn.** Claude Code documents
`sessionTitle` for `UserPromptSubmit` and `SessionStart` only, and
`feat-session-title-idle` measured that `Stop` does not apply it. What a hook
on any event can do is hand back a `terminalSequence`: an OSC 0/1/2 escape
Claude Code writes to the terminal, which sets the tab's own title. That is
the tab only. The session's name, as the phone's list and `/resume` show it,
still waits for the next prompt.

## Failing test (red)

`a tool call in a spec worktree sets the tab title the prompt could not`, in
`packages/common/test/session-title-hook.test.js`. A prompt in the primary
checkout titles the session `ACM · write a spec`; a `PostToolUse` payload from
the spec's worktree must then answer
`{ terminalSequence: "\u001b]0;ACM 🔄 1/2 feat-alpha\u0007" }`.

```
node --test --test-name-pattern="tool call in a spec worktree" packages/common/test/session-title-hook.test.js
```

```
✖ a tool call in a spec worktree sets the tab title the prompt could not
  + null
  - { terminalSequence: '\x1B]0;ACM 🔄 1/2 feat-alpha\x07' }
```

It is marked `todo` so the suite stays green until phase 2.

## Acceptance criteria

- A session that enters a spec's worktree mid-turn shows that spec's title on
  its terminal tab before the turn ends, with no prompt typed.
- The next prompt sets the session's name to the same title, as today.
- A tab named by hand (`/rename`, `/spec-tab <name>`) is never overwritten.
- A tool call that changes nothing prints nothing, and costs no engine call
  the user would notice.
- `session.title: false` stops it; no engine reachable stays silent.
- If phase 1 shows the terminal does not keep such a title, nothing ships and
  the limit is documented instead.

## Decisions

1. **The tab, not the session name.** No hook can rename a session mid-turn,
   so the fix is the terminal's title. The phone's list is out of reach until
   Claude Code applies `sessionTitle` on a tool event.
2. **Measure before building.** Whether Warp's sidebar shows an OSC title, and
   whether Claude Code's own title updates overwrite it, is untested. Phase 1
   answers both; phase 2 is shaped by it, or dropped.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike: does a tool hook's terminal title show and stay?](01-spike.md) | ⬜ |
| 2 | [Set the tab title on a tool call](02-tab-title.md) | ⬜ |

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook | update | `session-title.cjs` also answers `PostToolUse` with a `terminalSequence` |
| Config key | update | `HOOKS` gains a `session-title` entry on `PostToolUse` |
| CLI command | update | `spec-env title` answers a tool call without recording it as a prompt |
| Docs | update | `reference.html`, the `spec-env title` row |

## Changelog

- 2026-12-02 — Bug reproduced; failing test added (red, `todo`). Phased: a
  spike first, because the only mid-turn lever is the terminal's title and
  nothing has measured it.
