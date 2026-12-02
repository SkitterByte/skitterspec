---
github_issue_id: "#417"
---

# Phase 1 — Spike: does a tool hook's terminal title show and stay? ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** know whether a `PostToolUse` hook's `terminalSequence` title shows
on the terminal tab and survives the rest of the turn, and what the payload
carries, recorded in the Changelog before phase 2 is built.

## Tasks

- [x] Add `scripts/spikes/session-tool-hook.cjs`, on the pattern of
      `session-stop-hook.cjs`. On `PostToolUse` it logs the payload
      (`session_id`, `cwd`, `session_title`, `tool_name`, keys) and answers by
      `SPIKE_TOOL_MODE`: `osc` (default) a `terminalSequence` of
      `spike osc <n>`; `name` a `hookSpecificOutput.sessionTitle` of
      `spike name <n>`. On `UserPromptSubmit` it only logs
- [x] Add a test that it parses a recorded `PostToolUse` payload and emits
      valid hook JSON in each mode
- [x] Register it by hand in this worktree's `.claude/settings.local.json`
      under `PostToolUse` (matcher `Bash`) and `UserPromptSubmit` (gitignored)
- [x] Add a `status` mode, and register `Stop` and `Notification`: there the
      tool call answers `spike tool <n>`, the end of a turn `spike stop <n>`
      and a notification `spike notify <n>`. In the other modes those two
      events only log
- [x] Record the answers as dated Changelog lines, and amend phase 2 to the
      shape that holds, or mark it `➖` with the reason
- [x] Remove the registration and delete the log
- [x] Run `pnpm test` — green before the phase is done

## Manual steps

- [x] Start a session in this worktree in a new Warp tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/title-stale-after-spec && claude --remote-control
  ```

- [x] Send `run "sleep 20" then "echo done"` and watch the tab in Warp's
      sidebar: does it read `spike osc 1` during the sleep, and still after
      the turn ends?
- [x] Send `say hi` and note the tab again: did the prompt put the old title
      back?
- [x] Note what the phone's session list showed throughout
- [x] Switch the registration to `name` mode, restart the session, and repeat
      the first two prompts

  ```sh
  sed -i '' 's/SPIKE_TOOL_MODE=[a-z]*/SPIKE_TOOL_MODE=name/' /Users/reubengreaves/code/skitterspec-wt/title-stale-after-spec/.claude/settings.local.json
  ```

- [x] Switch to `status` mode, restart the session, and send the first prompt
      again: does the tab read `spike tool 1` during the sleep, and `spike
      stop 1` once the turn ends?

  ```sh
  sed -i '' 's/SPIKE_TOOL_MODE=[a-z]*/SPIKE_TOOL_MODE=status/' /Users/reubengreaves/code/skitterspec-wt/title-stale-after-spec/.claude/settings.local.json
  ```

- [x] Still in `status` mode, send `ask me a multiple-choice question` and
      leave it unanswered for a minute and a half: does the tab read
      `spike notify <n>` at any point?

## Notes

`node scripts/spikes/session-tool-hook.cjs summary` answers from the log:
whether `PostToolUse` carries `cwd` (after a `cd`) and `session_title`, and
whether the prompt after a `name` answer carried `session_title` =
`spike name <n>`. The tab's own text is only visible by eye, so the manual
steps decide the `osc` half.

Three questions decide phase 2:

1. Does Warp's sidebar show the OSC title, or only Claude Code's own?
2. Does it stay until the next prompt, or does Claude Code write over it?
3. Does `sessionTitle` on `PostToolUse` apply after all? The docs do not list
   it. If it does, phase 2 sets the session's name and the OSC is not needed.

The `status` mode is for a separate idea, not this bug: a tab whose title
says the session is working, or waiting on an answer or a review. It is
measured here because the session is already open. What it finds goes in the
Changelog as a follow-up, to be speced on its own.
