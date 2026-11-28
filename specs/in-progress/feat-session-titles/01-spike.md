# Phase 1 — Spike: measure what Claude Code does with a hook-set title 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** replace four assumptions taken from the docs with measurements,
recorded in the spec's Changelog, before any engine code depends on them.

## Tasks

- [x] Add `scripts/spikes/session-title-hook.cjs`: a `UserPromptSubmit` hook
      that appends its payload to a log, times one engine call, and returns a
      `sessionTitle` with a counter in it (`spike <n> · <folder>`)
- [x] Register it by hand in this worktree's `.claude/settings.local.json`
      (uncommitted)
- [x] Add a test that the spike script parses a recorded payload and emits
      valid hook JSON
- [ ] Record each answer from the manual steps as a dated Changelog line in
      `00-overview.md`, and amend decisions 1 and 4 where an answer
      contradicts them
- [ ] Remove the spike's entry from `.claude/settings.local.json` and delete
      its log
- [ ] Run `pnpm test` — green before the phase is done

## Manual steps

The measurements need a fresh interactive session, because hooks load when a
session starts. Use a new terminal tab; this one stays as it is.

- [ ] Start a session in the spec's worktree with Remote Control on

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-titles && claude --remote-control
  ```

- [ ] Send any prompt (`say hi`), then check the session's name in the Claude
      mobile app: it should read `spike 1 · session-titles`
- [ ] Send a second prompt and check the app again: does it now read
      `spike 2 · session-titles`, and did it change without reconnecting?
- [ ] Ask the session to change directory, then send one more prompt

  ```
  run: cd /tmp
  ```

- [ ] Rename the session by hand, then send one more prompt

  ```
  /rename my own name
  ```

- [ ] Press the left arrow on an empty prompt (or `/bg`) and note how the
      session is named in `claude agents`
- [ ] Come back to the building session and say what the phone showed at each
      check, and what `claude agents` showed

## Notes

The log answers the rest without anyone reading it by eye:
`node scripts/spikes/session-title-hook.cjs summary` prints, per prompt, the
`cwd` the hook was given, whether `session_title` was present and what it
held, and how long the engine call took.

If `cwd` does not follow a `cd`, the engine falls back to asking
`spec-env resolve` from the session's start directory, which names a spec only
when exactly one is provisioned. Record that as a limit rather than working
around it.

Whether a generated title reaches the hook is read from the first two
prompts: `session_title` absent there means it does not.
