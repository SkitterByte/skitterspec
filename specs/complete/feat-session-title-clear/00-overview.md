---
github_identifier: "#377"
github_url: "https://github.com/SkitterByte/skitterspec/issues/377"
---

# Session title resets after /clear

> **Type:** Feature
> **Name:** feat-session-title-clear (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/377
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/assets/hooks/session-title.cjs, packages/common/src/env/title.js, packages/common/src/env/hooks.js, scripts/spikes, docs/reference.html
> **Docs:** reference

## Summary

After `/clear`, a session's title (and so its terminal tab and its row in the
session lists) goes back to the hook's own title for where the session is,
instead of keeping the name of the conversation that was cleared.

## Problem

`feat-session-titles` titles a session from its project, spec and phase, and
outside a spec from its first prompt. After `/clear` the old title stays. The
probable cause: `/clear` starts a new `session_id` while keeping the title, so
the engine finds no record for the new id, sees a title that is not the one it
wants (the label is now the first prompt after the clear) and reads it as a
hand `/rename` — hands-off for good. Inside a spec the wanted title matches a carried hook title and is
re-adopted, but a carried hand rename sticks there too. Phase 1 measured all
of this (Changelog).

## Acceptance criteria

- A session outside a spec, cleared with `/clear`, is titled
  `<project> · <label of the first prompt after the clear>` by that prompt.
- A session in a spec, cleared with `/clear`, keeps or regains
  `<project> · <spec> · <n>/<total>`.
- A session renamed by hand before `/clear` gets the hook's title after it.
- A `/rename` made after `/clear` is respected exactly as today.
- `session.title: false` stops this too.
- A project with the hook installed and no engine reachable behaves as today:
  no title, no message, no delay a person would notice.

## Decisions

1. **A `SessionStart` hook with matcher `clear` marks the clear; the
   `UserPromptSubmit` hook still sets the title.** The mark is a record entry
   for the session id the `SessionStart` payload carries: the label is reset
   and the carried title is treated as the default. Rejected: guessing a clear
   from an unknown session id holding a custom title, which a resumed session
   renamed by hand also looks like.
2. **A clear is a fresh start, so it lifts a hand rename.** Same reasoning as
   the change-of-spec reset in `feat-session-titles` decision 5: a name chosen
   for one conversation is stale on the next.
3. **The mark is used once.** The first prompt after the clear consumes it.
   From then on ownership works as it does today, so a later `/rename` sticks.
4. **The title changes on the first prompt after the clear, not at the
   clear.** Phase 1 showed a `SessionStart` hook's `sessionTitle` is not
   applied, so the `SessionStart` hook only records the mark and prints
   nothing. Rejected: retitling at the clear, which Claude Code ignores.
5. **One more entry in the hook table**, registered by `init`/`update` like
   `update-check-start`, under the same `session.title` switch. The hook
   decides nothing and fails open, as `session-title.cjs` does.
6. **The spike decides the shape of phase 2.** If `/clear` keeps the same
   `session_id`, the mark keys on that id and resets its entry, and nothing
   else changes. If the old title does not come back as `session_title` after a
   clear, the bug is elsewhere: record what was seen and amend this spec
   before building.

## Solution overview

`spec-env title` gains `--cleared`. With it, the engine resets the session's
record entry (label, hands-off, the titles it set) and marks it `cleared`.
`decideTitle` treats any current title as the default while `cleared` is set,
and clears the flag once it has answered. The new hook (`session-title.cjs`
reached on `SessionStart` with source `clear`, or a sibling script, whichever
keeps the hook thinnest) calls `spec-env title --cleared` and prints nothing
(decision 4).

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook | add | `SessionStart` entry, matcher `clear` → session-title hook |
| CLI command | update | `spec-env title --cleared` |
| State file | update | `.spec-env/titles.json` entry gains `cleared` |
| Settings | update | `init`/`update` register the new entry |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Spike: measure what `/clear` does to the session id and title | ✅ | [01-spike.md](01-spike.md) |
| 2 | Clear mark in the engine, the hook entry, docs | ✅ | [02-clear-reset.md](02-clear-reset.md) |

## Open questions

- None. Phase 1 answers the three measurements decisions 4 and 6 depend on.

## Changelog

- 2026-11-30 — Spec created, from a stuck tab title after `/clear` in a
  session using the `feat-session-titles` hook.
- 2026-11-30 — Spike, measured (one session, rename then `/clear`): `/clear`
  starts a new `session_id` (`ff38e420` → `58ad0718`) and carries the title
  over. The `SessionStart` payload already holds the carried title as
  `session_title`, and so does the first prompt after the clear.
- 2026-11-30 — Spike, measured: the engine's record for the new id came out
  `handsOff: true` with no titles of its own, so the carried title is read as
  a hand rename. That happens inside a spec too, when the carried title was a
  hand rename, so the Problem's "mostly outside a spec" understates it.
- 2026-11-30 — Spike, measured: a `SessionStart` hook's `sessionTitle` is not
  applied. The prompt after the clear still carried `before clear`, not the
  spike's `spike clear · …`. Decision 4 amended: the hook only marks the clear.
- 2026-11-30 — Decision 6 holds as written: the id changes, so the mark keys
  on the new id from the `SessionStart` payload.
- 2026-11-30 — Phase 2, checked in a fresh session with the built hook
  registered by hand: the session before `/clear` (`82575593`) went
  hands-off on `/rename`; the cleared one (`158aad30`) was retitled to the
  spec title on its first prompt, its mark spent, and a `/rename` after it
  held. The repo's own `.claude/` install follows a release, as for
  `feat-session-titles`.
- 2026-11-30 — Completed; all phases done, tests green.
