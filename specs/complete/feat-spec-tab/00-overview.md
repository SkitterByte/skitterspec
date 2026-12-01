---
github_identifier: "#405"
github_url: "https://github.com/SkitterByte/skitterspec/issues/405"
---

# /spec-tab names a session, and hands it back as `No spec`

> **Type:** Feature
> **Name:** feat-spec-tab (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/405
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/common/src/env/title.js, packages/common/src/cli.js, packages/common/assets/commands/spec-tab.md, packages/common/assets/rules/spec-planning.md, packages/common/assets/claude-md-section.md, packages/common/assets/core/env.config.md, docs/reference.html, docs/index.html
> **Docs:** reference, index

## Summary

`/spec-tab <name>` names a Claude Code session and bare `/spec-tab` hands it
back to its default title, on the prompt that runs it. A session handed back
outside a spec is titled `No spec` instead of a label cut from the next prompt.

## Problem

The only way to name a session, or to hand it back to the hook, is Claude
Code's own `/rename` and `/rename .`. Neither is a `spec-` command, so neither
is where someone using this package looks, and both take effect a prompt late:
the hook only sees the new title on the following prompt. A hand-back outside
a spec is then labelled from whatever that prompt happens to say (`SKS ok, and
could we make rename . set…`), which names nothing.

## Acceptance criteria

- `/spec-tab release prep` titles the session `SKS · release prep`
  (`release prep · <project>` without a code) on that prompt, and later
  prompts and phase changes leave it alone, as a `/rename` is today.
- `/spec-tab --no-prefix release prep` titles it `release prep`, for that one
  naming.
- Bare `/spec-tab` (or `/spec-tab .`) outside a spec titles the session
  `SKS · No spec` (`No spec · <project>` without a code) on that prompt, and it
  stays that until the session enters a spec, is named, or is cleared.
- Bare `/spec-tab` inside a spec gives the spec's title.
- `/rename .` gives the same two results, on the next prompt.
- A `/rename <name>`, or a rename from the app, becomes `SKS · <name>` on
  the next prompt and is then held as a name is. One that already starts
  with the code is left as typed.
- A title with a code and no icon reads `SKS · <words>`: a first-prompt
  label and `No spec` as well as a name. Spec titles are unchanged.
- A new session, a `/clear`, and the first prompt after `/spec-complete` or
  `/spec-cancel` still take a label from the prompt.
- With `session.title: false`, `/spec-tab` changes nothing and says so.
- No doc, skill or rule the package installs mentions `/rename`.

## Decisions

1. **A command, `/spec-tab`, not a parameter on `/spec`.** `/spec` writes a
   spec and nothing else. Rejected: `/spec --tab-name`, which loads the whole
   authoring skill to set a title and makes the hook tell it from a real run.
2. **The hook does the work, from the prompt.** The `UserPromptSubmit` hook
   already hands the engine the prompt (`finishOf` reads `/spec-complete` from
   it), so `spec-env title` reads a prompt that starts with `/spec-tab` and
   answers on that prompt. Rejected: the command calling the engine itself,
   which has no session id and cannot set a title.
3. **A name is the user's, recorded as hands-off.** The engine returns the
   name as the title and records `handsOff` with `handsOffSpec`, without adding
   it to the hook's own `titles`. From the next prompt it is indistinguishable
   from a `/rename`, so every existing rule applies: it holds across phases and
   lifts on a move to another spec, a `/clear` or a hand-back.
4. **A name keeps the project's prefix: `SKS · <name>`**, or `<name> ·
   <project>` without a code, so a named session still reads as this
   project's in a list of several. `--no-prefix` gives the name alone, for
   that one naming. No phase state: a name is static, and `🔄 1/4` beside it
   would be stale by the next phase. The name is never cut to 40 characters.
   (Amended 2026-12-01; first written as "shown as typed, nothing added".)
5. **Bare `/spec-tab` and `/spec-tab .` hand back**, and outside a spec the
   label becomes the fixed text `No spec`. It is kept as the session's label,
   so it sticks like any other. `/rename .` does the same.
6. **Only a hand-back gives `No spec`.** A new session, a `/clear` and the
   prompt after a finish keep their prompt label, which says more. Rejected:
   `No spec` everywhere outside a spec.
7. **`/rename` is honoured and no longer documented.** It is built into
   Claude Code and the phone and web rename buttons do the same thing, so it
   cannot be removed and ignoring it would lose those renames. Docs, rules and
   config notes name `/spec-tab` only.
8. **Person-only (`disable-model-invocation`).** A title is set only by a
   submitted prompt, so Claude running the command would do nothing.
9. **The command file pre-runs one read-only verb**, `spec-env title --tab
   <args>`, and Claude relays it verbatim, as `/spec-live` does. It says what
   was asked (named, or handed back) or that session titles are off. It sets
   nothing: with no session id it cannot.

10. **A title with no icon takes the separator after the code:** `SKS ·
    <name>`, `SKS · No spec`, `SKS · <first prompt>`. The bare code ran into
    the words after it. Spec titles keep `SKS 🔄 1/4 <spec>`: the icon already
    separates. Rejected: a hyphen, which nothing else in a title uses. No
    migration: an old-shape title is in the session's record as the hook's
    own, so the next prompt replaces it.
11. **A hand rename gets the prefix too, a prompt late.** The hook sees a
    title it did not set and re-sets it as `SKS · <title>`, still recorded as
    the user's. It never touches a title the session was given as a name
    (kept as `named`, so a `--no-prefix` name survives) or one that already
    starts with the code. This narrows decision 7: a rename is honoured, but
    no longer shown exactly as typed.

## Solution overview

`title.js` gains `tabOf(prompt)`: `{ name }` for a prompt starting with
`/spec-tab`, where `name` is null for bare or `.`. `sessionTitle` treats a null
name as a hand-back exactly as `current === '.'` is today, and a hand-back
outside a spec uses the label `No spec` in place of `labelOf(prompt)`. A name
skips `titleFor`: the answer is the name, with a hands-off entry. The hook
script is unchanged. `spec-tab.md` joins `assets/commands/`, so `init` and
`update` install it with the others.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Command | add | `/spec-tab [<name>] [--no-prefix]` |
| CLI command | update | `spec-env title`: reads `/spec-tab` from `--prompt`; `--tab` acknowledgement |
| Business rule | update | hand-back outside a spec → label `No spec` |
| Skill/rule | update | `spec-planning.md` command list, `claude-md-section.md`, `env.config.md` |
| Docs | update | `reference.html`, `index.html` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Engine: `/spec-tab` in the prompt, and `No spec` on a hand-back | ✅ | [01-engine.md](01-engine.md) |
| 2 | The command, its install, and the docs | ✅ | [02-command-and-docs.md](02-command-and-docs.md) |

## Open questions

- None. Decision 2 assumes a command file's prompt reaches the hook as typed,
  as a skill's does; phase 2's manual steps check it, and a miss is a Changelog
  amendment before anything else is built on it.

## Changelog

- 2026-12-01 — Spec created, from `/rename .` leaving a session titled after
  an unrelated prompt, and `/rename` not being a `spec-` command.
- 2026-12-01 — Phase 1: a hand-back inside a spec also stores `No spec` as
  the session's label, so a session that later leaves the spec reads
  `No spec`, not its first prompt.
- 2026-12-01 — Phase 2: the last manual step moved to after the land. The
  primary checkout runs the engine in its own `node_modules`, which has no
  `/spec-tab` until this branch is on the base, so `No spec` cannot be seen
  there before then.
- 2026-12-01 — Decision 4 reversed on review: a name always keeps the
  project's prefix, and `--no-prefix` turns it off for one naming. A hand
  `/rename` is still shown exactly as typed; the hook cannot prefix it without
  overwriting a title it did not set.
- 2026-12-01 — On review: decisions 10 and 11 added. Every title with a
  code and no icon takes ` · ` after the code, and a hand rename is prefixed
  on the next prompt. That replaces the earlier note that a `/rename` stays
  as typed.
- 2026-12-01 — Manual steps confirmed by Reuben. Known limit recorded in
  phase 2's notes: a bare `/rename` (a name Claude Code generates) is not
  prefixed. The post-land `No spec` check was dropped as a step, since it
  cannot be run before the phase ends and the engine tests cover it.
- 2026-12-01 — Completed; all phases done, tests green.
