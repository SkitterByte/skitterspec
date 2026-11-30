---
github_issue_id: "#381"
---

# Phase 1 — Spike: does a `Stop` hook's title apply? ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** know whether a `Stop` hook's `sessionTitle` is applied, and what its
payload carries, recorded in the Changelog before phase 3 is shaped.

## Tasks

- [ ] Add `scripts/spikes/session-stop-hook.cjs`: on `Stop` it logs the
      payload (`session_id`, `cwd`, `session_title`, keys) and answers
      `sessionTitle: "spike stop <n>"`; on `UserPromptSubmit` it only logs
- [ ] Register it by hand in this worktree's `.claude/settings.local.json`
      under `Stop` and `UserPromptSubmit` (gitignored)
- [ ] Add a test that it parses a recorded `Stop` payload and emits valid hook
      JSON
- [ ] Record the answers as dated Changelog lines and amend decision 7 to the
      shape that holds
- [ ] Remove the registration and delete the log
- [ ] Run `pnpm test` — green before the phase is done

## Manual steps

- [ ] Start a session in this worktree in a new terminal tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-title-idle && claude --remote-control
  ```

- [ ] Send `say hi`, wait for the answer, and note the tab title on the phone:
      does it read `spike stop 1` once the turn ends?
- [ ] Send one more prompt and note the title again

## Notes

`node scripts/spikes/session-stop-hook.cjs summary` answers from the log:
whether the prompt after a `Stop` carried `session_title` = `spike stop <n>`
(the title was applied), and whether `Stop` carries `cwd`. The phase is
decided by the first. The second matters for phase 3: without `cwd` the
engine cannot tell where the session stands.
