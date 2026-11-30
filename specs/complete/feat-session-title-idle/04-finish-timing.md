---
github_issue_id: "#383"
---

# Phase 4 — Show the finished state from the completion prompt ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** after `/spec-complete` or `/spec-cancel` the session shows `✅` or
`➖` without needing another prompt, set by the prompt that ran it (phase 1).

## Tasks

- [x] Have the engine read a prompt that starts with `/spec-complete` or
      `/spec-cancel` and answer `✅`/`➖` for the spec it names, or the spec in
      flight; `✅` only when every phase is done (decisions 4, 7)
- [x] Mark the record `finished`, and reset the label on the first prompt
      outside a spec after it (decision 5)
- [x] Tests: a completion or cancel prompt answers `✅`/`➖` straight away; a
      completion with a phase still open does not; a prompt that merely
      mentions them mid-sentence changes nothing; the label resets after a
      finish; off and no engine stay silent
- [x] Update `docs/reference.html`, run `pnpm build` and `pnpm relink`, and
      run `pnpm test` — green before the phase is done

## Notes

The phone check is made at this spec's own `/spec-complete` (see the
Changelog): a `/spec-complete` with a phase still open shows no ✅
(decision 4), so it cannot be tried here without a throwaway spec. The CLI
test drives the same prompts through `spec-env title`.
