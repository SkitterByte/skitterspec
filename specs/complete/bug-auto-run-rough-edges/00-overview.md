---
github_identifier: "#608"
github_url: "https://github.com/SkitterByte/skitterspec/issues/608"
---

# Bug: four rough edges the first unattended run met

> **Type:** Bug
> **Name:** bug-auto-run-rough-edges
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/608
> **Author:** Reuben Greaves
> **Raised:** 2026-12-14
> **Area:** `packages/common/src/agentwait.js`, `packages/common/src/agentcmd.js`, `packages/common/src/cli.js` (spec-env dispatch, review render), `packages/common/src/env/review.js`, `packages/common/assets/review/page.html`, `packages/common/assets/hooks/secret-guard.cjs`
> **Docs:** reference, review

## Symptom

`feat-run-self-checks` was the first spec built end to end on auto. Four
things went wrong around it, none in the spec's own code.

1. **The verdict sat unclaimed.** The operator pressed `Complete` on the final
   page and nothing happened until they asked "are you listening for the
   review?". The session's one `agent wait` had been started while it was
   bound to another spec, and it was still listening for that one.
2. **The final page offered `Open PR`.** In the operator's words: "I get
   options about pr even though this repo doesn't use them". This repo lands
   on trunk (`land.strategy` unset, so `ff`).
3. **A mistyped verb passed a check.** `skitterspec spec-env <unknown>` prints
   the usage and exits 0, so a self-check with `Expect: exit 0` passed on a
   verb that does not exist.
4. **The guard refused a listing.** `skitterspec settings permissions 2>&1`
   was refused as a settings write.

A fifth report from the same run, a review link opened in another browser
being unpaired, is a missing feature and not a defect: it is specced on its
own.

## Root cause

1. `agentWaitCommand` (`packages/common/src/agentcmd.js`) read the session's
   binding once, before the loop, and handed `agentWait` a fixed spec. A
   session that moves to another spec keeps the same wait (one per session),
   so the wait went on reading the old spec's stores.
2. The page's `OFFERS.final` (`packages/common/assets/review/page.html`) is a
   fixed list, and the render payload said nothing about how the repo lands.
3. `specEnv`'s `default:` branch (`packages/common/src/cli.js`) wrote the
   usage to stdout and set no exit code.
4. The guard's regex stops its capture at `&`, so `2>&1` leaves the word `2>`,
   and every word not starting `--` counted as a positional. Two positionals
   reads as "name and value", a write.

## Failing test (red)

`packages/common/test/auto-run-rough-edges.test.js`, plus additions to
`secret-guard.test.js` and `env-run-pages.test.js`. Run with
`node --test packages/common/test/auto-run-rough-edges.test.js`. Red before
the fix:

```
✖ wait: a session that moves to another spec is woken by that spec's verdict
✖ an unknown spec-env verb exits non-zero, names the verb, and prints the usage
✖ the final page drops Open PR when the render says the repo does not land by PR
✖ --final renders the whole branch under the ending's buttons, headed by the run
✖ STAYS SILENT: ordinary shell work, settings reads, env-ish words
```

## Fix

- [x] `agent wait` re-reads the session's binding on every poll, unless
      `--spec` named one. What arrived names its own spec, so the claim
      command it prints is for the right one. A session that unbinds is woken
      only by a message.
- [x] The final render carries `land` (`ff` or `pr`), and the page drops
      `Open PR` from the final set when it is present and not `pr`. A page
      with no `land` key keeps every exit.
- [x] An unknown `spec-env` verb says `spec-env: unknown verb "<x>"` on
      stderr and exits 1. Bare `spec-env` and `spec-env help` still exit 0.
- [x] The guard drops redirect words (`>f`, `2>f`, `<f`, and a bare `>` with
      the word after it) before counting. A write beside a redirect is still
      refused.
- [x] Failing tests now pass; `pnpm build && pnpm test` green.
- [x] `autonomous.md`, `spec-reports.md`, and the reference and review pages
      say `Open PR` appears only where the repo lands by PR, and that the
      wait follows the session.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `agent wait` follows the session's binding; `--spec` fixes it |
| CLI command | update | `spec-env <unknown verb>` exits 1 (was 0) |
| Route/UI | update | final review page: no `Open PR` unless `land.strategy` is `pr` |
| Config key | update | review payload gains `land` on the final page |
| Skill/rule | update | secret guard ignores shell redirects when counting arguments |

## Changelog

- 2026-12-14 — Bugs reproduced; failing tests added (red).
- 2026-12-14 — Fixed all four; tests green (6261 passed, 2 skipped).
- 2026-12-14 — `Push branch` stays on the final page in a trunk repo: pushing
  a branch needs no PR. Only `Open PR` follows the land strategy.
- 2026-12-14 — Follow-up surfaced: an unpaired browser cannot be paired
  without a terminal. Specced separately as a feature.
- 2026-12-15 — Completed; all fixes done, tests green (6261 passed, 2 skipped).
