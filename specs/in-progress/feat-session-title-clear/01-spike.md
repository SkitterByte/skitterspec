---
github_issue_id: "#378"
---

# Phase 1 — Spike: measure what `/clear` does to the session id and title 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** three answers recorded in the spec's Changelog, with decisions 4 and
6 amended where they disagree, before any engine code depends on them.

## Tasks

- [x] Extend `scripts/spikes/session-title-hook.cjs` (or add a sibling) to log
      `SessionStart` payloads too (`source`, `session_id`, `session_title` if
      present) and, on `source: clear`, return a `sessionTitle` of
      `spike clear · <folder>`
- [x] Register it by hand in this worktree's `.claude/settings.local.json`
      under `SessionStart` (matcher `clear`) and `UserPromptSubmit`
      (uncommitted)
- [x] Add a test that the spike parses a recorded `SessionStart` payload and
      emits valid hook JSON
- [ ] Record each answer as a dated Changelog line in `00-overview.md`
- [ ] Remove the spike's settings entries and delete its log
- [ ] Run `pnpm test` — green before the phase is done

## Manual steps

Hooks load when a session starts, so this needs a fresh session in a new tab.

- [ ] Start a session in this worktree with Remote Control on

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-title-clear && claude --remote-control
  ```

- [ ] Send a prompt (`say hi`) and note the title
- [ ] Rename it by hand, then send one more prompt

  ```
  /rename before clear
  ```

- [ ] Run `/clear`, and before typing anything note the tab title: does it read
      `spike clear · session-title-clear`?
- [ ] Send one more prompt (`say hi again`) and note the title

## Notes

The spike is `scripts/spikes/session-clear-hook.cjs`. On a prompt it only
logs, so the title after each prompt is the real `session-title.cjs` hook's,
which is the behaviour this spec is about. Only the `clear` start answers.

`node scripts/spikes/session-clear-hook.cjs summary` answers from the log:

1. Is the `session_id` after `/clear` different from the one before?
2. Does the first prompt after the clear carry `session_title` = `before clear`?
3. Did the `SessionStart` hook's `sessionTitle` take effect (the tab check
   above)?
