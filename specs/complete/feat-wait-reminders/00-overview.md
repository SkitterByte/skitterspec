---
github_identifier: "#429"
github_url: "https://github.com/SkitterByte/skitterspec/issues/429"
---

# Waits that say what they are, and come back when due

> **Type:** Feature
> **Name:** feat-wait-reminders (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/429
> **Area:** packages/common/src/env/resume.js, packages/common/src/tada/todo.js, packages/common/src/cli.js, packages/common/assets/hooks, packages/common/assets/skills/{spec,spec-park,spec-resume,spec-next,spec-todo}, packages/common/assets/rules/spec-format.md
> **Epic:** epic-wait-states
> **Waits on:** none
> **Docs:** reference

## Summary

A parked spec or phase now says what kind of wait it is, what proves the wait
is over, and when to ask again. A wait can run "N days after the deploy": you
say when the deploy happened and the clock starts. Due waits show at the top
of `/spec-todo` and in one line when a session starts.

## Problem

`> **Blocked on:**` is free text with an optional `(until date)`. That covers
"wait until Friday" and nothing else. A wait on a release has no date, so it
never comes back by itself. A wait on "five days of logs after the Prod
deploy" cannot start counting, because nothing records the deploy. Nothing
says what evidence closes the wait, so whoever resumes it has to work that out
again. And a due wait is visible only if `/spec-todo` happens to be run.

## Acceptance criteria

- A line `> **Blocked on:** deploy: Prod release carrying phase 2 (after 5d, check 2026-12-10)` parses to kind `deploy`, offset 5 days and check date 2026-12-10 (proven by `node --test packages/common/test/env-resume.test.js`)
- An existing line with no kind, or with a colon in its text such as `LSC release N on Test: the embedding slot`, parses exactly as it does today (proven by the stays-silent cases in `env-resume.test.js`)
- `skitterspec spec-env wait happened <spec> --phase 2 --on 2026-12-01` rewrites `(after 5d)` to `(until 2026-12-06)` and prints the new line (proven by `node --test packages/common/test/cli-spec-env-wait.test.js`)
- `skitterspec spec-env resume <spec> --json` reports each blocker's `kind`, `provenBy`, and a `state` of `waiting`, `ask` or `due` (proven by `node --test packages/common/test/cli-spec-env-wait.test.js`)
- `skitterspec todo` prints an `ask` or `due` wait as a `blocked:` line saying what to do, and a `waiting` one as today (proven by `node --test packages/common/test/tada-todo.test.js`)
- Starting a session in a project with one due wait prints one line naming it; with none, or with the wait unreadable, it prints nothing (proven by `node --test packages/common/test/hook-wait-due.test.js`)
- `/spec-park`, `/spec-resume` and the grill name the new flags and lines (proven by `node --test packages/common/test/assets-spec-resume.test.js` after `pnpm build`)

## Decisions

1. **The kind is an optional prefix from a closed set**: `release:`, `deploy:`
   or `manual:`, at the very start of the value. Anything else is plain text
   with no kind, so every line written before this stays valid. Rejected: an
   open set, which the board could not group.
2. **Three trailing forms, combinable in one bracket.**
   `(until D)`: the wait is over on D, as today. `(after Nd)`: the wait is over
   N days after the event the text names. `(check D)`: on D, ask a person
   whether the event has happened.
3. **A person records the event; the engine never detects it.** A deploy
   happens in a pipeline the engine cannot see. `spec-env wait happened`
   turns `(after Nd)` into `(until <date + N>)`. Rejected: reading release
   tags, which works for this repo's packages and not for ereqs or LSC.
4. **The engine does the date arithmetic, not the skill.** A skill adding five
   days by hand will get it wrong at a month end. The verb rewrites the line
   and prints it; the skill commits it.
5. **Three states.** `due`: an `until` date has arrived. `ask`: a `check` date
   has arrived, or an `(after Nd)` wait has no recorded event and no check
   date in the future. `waiting`: everything else. An unparseable date is
   `waiting`, never `due`.
6. **"Remind me in N days" is `--check Nd` on `/spec-park`.** The engine turns
   it into an absolute date. Answering "not yet" on a check sets the next
   check date; there is no repeating interval to forget about.
7. **`> **Proven by:**` sits under the `Blocked on:` line.** It is free text:
   the evidence that closes the wait. `/spec-resume` shows it before clearing
   and records the answer in the Changelog. It is never checked by the engine.
8. **Reminders show in two places**: `/spec-todo`, and one line from a
   SessionStart hook for this project's waits. Rejected for now: a scheduled
   notification, which needs infrastructure outside the repo.
9. **The session line is this project only.** A session acts on its own
   project; other projects' waits belong to the board (`feat-spec-board`).

## Solution overview

```
> **Blocked on:** deploy: Prod release carrying phase 2 (after 5d, check 2026-12-10)
> **Proven by:** five working days of inbox-count traces in App Insights
```

`parseBlockedOn` in `resume.js` gains the kind and the bracket forms and a
pure `waitState(blocker, today)`. A new verb, `spec-env wait happened|check`,
rewrites a line's bracket. `/spec-park` takes `--kind`, `--after`, `--check`
and `--proof`. `/spec-resume` shows the proof, and on "it happened" either
clears the wait or starts its clock. `todo.js` and a new `wait-due.cjs` hook
read `waitState`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Spec header | update | `Blocked on:` kind prefix, `(after Nd)`, `(check D)` |
| Spec header | add | `Proven by:` |
| CLI command | add | `spec-env wait happened\|check <spec> [--phase N] [--on D]` |
| CLI command | update | `spec-env resume --json`: `kind`, `provenBy`, `state` |
| CLI command | update | `skitterspec todo` blocked lines |
| Hook | add | `wait-due.cjs` on SessionStart |
| Skill/rule | update | `/spec`, `/spec-park`, `/spec-resume`, `/spec-next`, `/spec-todo`, `spec-format.md` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Wait grammar and state in the engine | ✅ | [01-wait-grammar.md](01-wait-grammar.md) |
| 2 | Park, resume and the grill write and read it | ✅ | [02-skills.md](02-skills.md) |
| 3 | Due waits in `/spec-todo` and at session start | ✅ | [03-reminders.md](03-reminders.md) |

## Open questions

None.

## Changelog

- 2026-12-03 — Spec created.
- 2026-12-04 — `/spec-next` refused phase 1 as parked: `headerValue` in
  `resume.js` matched the fenced example under Solution overview. Phase 1
  now reads the wait headers from the header block only.
- 2026-12-04 — Phase 1: `wait happened` also drops any `(check D)`, and
  `waitState` ignores `check` once an `until` is set; the event it asked
  about is recorded, so asking again would be noise. A bracket is read whole
  or not at all, and `until` beside `after` stays text. The `resume --json`
  fields are proven in `cli-spec-env-wait.test.js`, since
  `cli-spec-env-resume.test.js` covers `up`.
- 2026-12-04 — Phase 3: the hook prints its line as `systemMessage` (seen by
  the person) and as `additionalContext` (known to the session), and skips a
  `/clear` or a compaction, which continue a session rather than start one.
  Registering it in `env/hooks.js` is what wires it into `init`/`update`;
  hook scripts ship from `assets/hooks/` with no separate manifest entry.
- 2026-12-04 — Completed; all phases done, tests green.
- 2026-12-04 — Follow-up surfaced: `env/run.js` has its own `headerValue`
  that still reads the whole file; not in scope here.
