---
github_issue_id: "#355"
---

# Phase 1 — Spike: measure what Claude Code does with a hook-set title ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** replace four assumptions taken from the docs with measurements,
recorded in the spec's Changelog, before any engine code depends on them.

## Tasks

- [ ] Add `scripts/spikes/session-title-hook.cjs`: a `UserPromptSubmit` hook
      that appends its whole stdin payload to a log file and returns a fixed
      `sessionTitle` with a counter in it
- [ ] Register it by hand in this worktree's `.claude/settings.local.json`
      (uncommitted), and remove it when the phase ends
- [ ] Measure: after a persistent `cd` into another directory, does the
      payload's `cwd` follow it?
- [ ] Measure: is `session_title` present for a generated title, a `/rename`d
      title, and a title this hook set?
- [ ] Measure: does a title returned on the second and later prompts replace
      the one returned on the first?
- [ ] Measure: wall-clock cost of the hook per prompt with a `spawnSync` of the
      engine in it
- [ ] Record each answer as a dated Changelog line in `00-overview.md`, and
      amend decisions 1 and 4 where an answer contradicts them
- [ ] Add a test that the spike script parses a recorded payload and emits
      valid hook JSON; run `pnpm test` — green before the phase is done

## Manual steps

- [ ] With Remote Control on, open the session list in the Claude mobile app
      and note whether the hook's title appears, and whether a later title
      replaces it without reconnecting
- [ ] Note how the same session is named in `claude agents` after `/bg`

## Notes

If `cwd` does not follow a `cd`, the engine falls back to asking
`spec-env resolve` from the session's start directory, which names a spec only
when exactly one is provisioned. Record that as a limit rather than working
around it.
