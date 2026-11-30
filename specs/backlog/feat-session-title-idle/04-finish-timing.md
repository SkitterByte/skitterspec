---
github_issue_id: "#383"
---

# Phase 4 — Show the finished state at the end of the turn ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** after `/spec-complete` or `/spec-cancel` the session shows `✅` or
`➖` without needing another prompt, by whichever route phase 1 left standing.

## Tasks

- [ ] **If `Stop` applies:** register `session-title.cjs` on `Stop` in
      `hooks.js` (`session-title-stop`), and have the hook ask the engine on
      `Stop` with no prompt
- [ ] **If it does not:** have the engine read a prompt that starts with
      `/spec-complete` or `/spec-cancel` and answer `✅`/`➖` for the spec in
      flight on that prompt; a later prompt corrects it if the run failed
- [ ] Remove the branch that did not apply from these tasks, and record which
      one was built in the Changelog
- [ ] Tests: the finished title arrives without a further prompt; nothing else
      changes on `Stop` (or on a prompt that is not a completion); off and no
      engine stay silent
- [ ] Update `docs/reference.html`, run `pnpm build` and `pnpm relink`, and
      run `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a fresh session, start and finish a throwaway spec (or cancel one),
      and check the phone list shows `✅ <spec>` or `➖ <spec>` when the turn
      ends, without another prompt
