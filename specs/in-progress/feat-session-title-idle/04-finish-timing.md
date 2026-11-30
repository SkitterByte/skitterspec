---
github_issue_id: "#383"
---

# Phase 4 — Show the finished state from the completion prompt ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** after `/spec-complete` or `/spec-cancel` the session shows `✅` or
`➖` without needing another prompt, set by the prompt that ran it (phase 1).

## Tasks

- [ ] Have the engine read a prompt that starts with `/spec-complete` or
      `/spec-cancel` and answer `✅`/`➖` for the spec in flight on that
      prompt; a later prompt corrects it if the run failed (decision 7)
- [ ] Tests: a completion or cancel prompt answers `✅`/`➖` straight away; a
      prompt that merely mentions them mid-sentence changes nothing; a failed
      completion (spec still in-progress) is corrected on the next prompt;
      off and no engine stay silent
- [ ] Update `docs/reference.html`, run `pnpm build` and `pnpm relink`, and
      run `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a fresh session, start and finish a throwaway spec (or cancel one),
      and check the phone list shows `✅ <spec>` or `➖ <spec>` when the turn
      ends, without another prompt
