---
github_identifier: "#414"
github_url: "https://github.com/SkitterByte/skitterspec/issues/414"
---

# Bug: a Commit & Land verdict is summarised as "discuss first"

> **Type:** Bug
> **Name:** bug-verdict-summary-discuss-first (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/414
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Area:** packages/common/src/cli.js (`verdictSaid`), packages/common/test/env-review-verdict.test.js
> **Severity:** 3 - Medium
> **Docs:** none: one wrong phrase on the engine's `notes:` line, no page quotes it

## Symptom

Reported in #414 against `skitterspec@25.4.0`, from a `/no-spec` review page
(`--buttons nospec`):

> I pressed **Commit & Land**. The engine stored the verdict correctly, but
> its summary line said the opposite:
>
> ```
> $ skitterspec spec-env review <name> --claim <code>
>   notes: 0 accepted · 0 lapsed · 0 open · 0 resolved · discuss first
>   claimed: <code> — 0 accepts, 0 withdrawn, 0 comments
> ```
>
> The same pass under `--json` shows the real verdict:
> `.notes.lastDecision.verdict = commit-land`. `review gate <name> --json`
> agrees. It is `clear`.

`--claim-since` and a later `--verdict commit-land` print the same line.

> The `/no-spec` and `/spec-diff` skills say to route on the verdict the
> engine prints. An agent following them reads `discuss first`, treats a
> Commit & Land press as Discuss, and doesn't commit.

Expected: the `notes:` line names the verdict, as `commit-continue` does with
`committing with /commit, then the next phase`.

## Root cause

`verdictSaid` (`packages/common/src/cli.js:6148`) has a line for three of the
seven committing verdicts: `commit`, `commit-continue` and `commit-start`.
Everything else falls through to `return 'discuss first'` at `:6163`.
`COMMITTING` (`packages/common/src/env/review.js:942`) also holds
`commit-land`, `complete`, `push` and `pr`. Each of those four is judged,
logged and clears the gate correctly, and is then summarised as a discussion.
The function's own comment names this failure; the list was extended without
it. The storage, the gate and `--json` are right; only the text line is wrong.

## Failing test (red)

In `packages/common/test/env-review-verdict.test.js`:

- `commit-land says what it will do after committing`
- `no honoured committing verdict is summarised as "discuss first"`, which
  loops over `COMMITTING`, so the next verdict added without a line fails
- `discuss, and a refused commit-land, still read as what they are` is the
  stays-silent pair, and passes before and after

Run: `node --test packages/common/test/env-review-verdict.test.js`. Red as:

```
✖ commit-land says what it will do after committing
  '  notes: 0 accepted · 0 lapsed · 0 open · 0 resolved · discuss first\n'
  expected: /committing with \/commit, then landing/
✖ no honoured committing verdict is summarised as "discuss first"
```

## Fix

- [x] Give `commit-land`, `complete`, `push` and `pr` their own line in
      `verdictSaid`
- [x] Failing tests now pass (GREEN); run `pnpm build` and `pnpm test` — no
      regressions
- [x] Name the new lines in `/spec-diff` step 2, which lists what the engine
      prints

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `spec-env review` `notes:` line for `commit-land`, `complete`, `push`, `pr` |
| Skill/rule | update | `skills/spec-diff/SKILL.md` step 2, the list of printed verdicts |

## Changelog

- 2026-12-02 — Bug reproduced from #414; failing tests added (red). The same
  fall-through hits `complete`, `push` and `pr`, so the fix covers all four.
- 2026-12-02 — Fixed: `verdictSaid` names `commit-land`, `complete`, `push`
  and `pr`; tests green (5124 passed, `pnpm test`).
- 2026-12-02 — Completed; fix done, tests green.
