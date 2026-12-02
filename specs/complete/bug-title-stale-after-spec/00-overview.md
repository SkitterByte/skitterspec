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

Reshaped after phase 1 (decision 3); the original set asked for a tab title
set mid-turn, which cannot be built.

- Phase 1's measurements are in the Changelog.
- The docs say a title changes on a typed prompt or a background task
  finishing, and never mid-turn.
- A test pins that a background task's notification retitles a session in a
  spec worktree.
- The suite carries no `todo` test for the fix that was dropped.

## Decisions

1. **The tab, not the session name.** No hook can rename a session mid-turn,
   so the fix is the terminal's title. The phone's list is out of reach until
   Claude Code applies `sessionTitle` on a tool event.
2. **Measure before building.** Whether Warp's sidebar shows an OSC title, and
   whether Claude Code's own title updates overwrite it, is untested. Phase 1
   answers both; phase 2 is shaped by it, or dropped.
3. **Nothing ships; the limit is documented.** Phase 1 measured every lever a
   hook has. An OSC title is overwritten within the turn and never reaches the
   phone; `sessionTitle` is not applied on `PostToolUse`. The stale window
   closes on the next prompt or background wake, and that is as early as
   skitterspec can make it. A real fix needs Claude Code to apply
   `sessionTitle` on a tool event.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Spike: does a tool hook's terminal title show and stay?](01-spike.md) | ✅ |
| 2 | [Document the limit](02-document-limit.md) | ✅ |

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Docs | update | `reference.html`, the `spec-env title` row: when a title changes and when it cannot |

## Changelog

- 2026-12-02 — Bug reproduced; failing test added (red, `todo`). Phased: a
  spike first, because the only mid-turn lever is the terminal's title and
  nothing has measured it.
- 2026-12-02 — Spike, measured in `osc` mode (one session, four tool calls):
  Warp shows a `PostToolUse` hook's OSC title, but only briefly. Claude Code
  writes its own title back within the turn, so an OSC title does not hold.
- 2026-12-02 — Spike, measured: a background task finishing fires
  `UserPromptSubmit`, with the task notification as its `prompt` and
  `session_title` present. So a verdict that arrives through a review wait
  already retitles the session, and `Commit & Start` is not stale through
  phase 1 as the Symptom feared. The stale window is narrower: from the spec
  appearing mid-turn until the next prompt or background wake, which is the
  whole time a review page waits.
- 2026-12-02 — Spike, measured: `PostToolUse` and `Stop` carry `cwd` and no
  `session_title`.
- 2026-12-02 — Spike, measured: the phone's session list never shows an OSC
  title. It reads the session's name, which a `terminalSequence` does not
  touch.
- 2026-12-02 — Spike, measured in `name` mode: a `PostToolUse` hook's
  `sessionTitle` is not applied. The prompt after two such answers still
  carried the session's own title.
- 2026-12-02 — Spike, measured in `status` mode: a `Stop` or `Notification`
  hook's OSC title flickers and is overwritten like a tool call's, so a tab
  cannot be made to say "waiting" this way. `Notification` does fire when a
  question is raised, 8 seconds after the prompt, with `notification_type`
  and no `session_title`.
- 2026-12-02 — Phase 2 reshaped from "set the tab title on a tool call" to
  "document the limit" (decision 3): there is nothing to build. The red test
  goes with it.
- 2026-12-02 — Follow-up surfaced: a background task's notification reaches
  the title hook as a prompt, so `labelOf` can name a session
  `<task-notification> <task-id>…` when it is the first prompt outside a spec
  after a finish. Not in scope here.
- 2026-12-02 — Follow-up surfaced: a tab that shows working or waiting cannot
  be built from hooks today; it needs the same upstream change as this bug.
- 2026-12-02 — Documented: the `spec-env title` row of `reference.html` and
  the hook's header say a title changes on a prompt, a background wake
  included, and never mid-turn. The `todo` test is gone; two tests pin what
  holds. Tests green.
- 2026-12-02 — The task-notification label follow-up was fixed on its own, as
  `bug-title-label-task-notification` (#419).
- 2026-12-02 — Completed; both phases done, tests green. No fix shipped: the
  stale title while a review page waits remains, and is documented.
