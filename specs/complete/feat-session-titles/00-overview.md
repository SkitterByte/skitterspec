---
github_identifier: "#354"
github_url: "https://github.com/SkitterByte/skitterspec/issues/354"
---

# Session titles that name the project and spec

> **Type:** Feature
> **Name:** feat-session-titles (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/354
> **Author:** Reuben Greaves
> **Raised:** 2026-11-28
> **Area:** packages/common/assets/hooks/session-title.cjs, packages/common/src/env/hooks.js, packages/common/src/env/config.js, packages/common/src/env (title engine), scripts/spikes, docs/reference.html
> **Docs:** reference

## Summary

Every Claude Code session in a skitterspec project names itself after its
project, spec and phase, so the session lists on the phone, on claude.ai/code
and in the terminal say what each session is working on.

## Problem

With several specs in flight across several projects, every session list is
unreadable: Claude's generated titles summarise the first prompt and carry
neither the project nor the spec. The phone list is the worst case, since there
is no terminal tab or directory to fall back on. Claude Code lets a hook set the
session title (`hookSpecificOutput.sessionTitle`, same effect as `/rename`), and
that title is what Remote Control shows, but skitterspec installs no hook that
uses it.

## Acceptance criteria

- A session working in a spec's worktree is titled
  `<project> · <spec> · <n>/<total>`, for example
  `skitterspec · feat-global-install · 2/4`, by its next prompt after entering it.
- The phase count moves on the first prompt after a phase is ticked off.
- A session in no spec is titled `<project> · <label>`.
- The title shows in the Claude mobile app's session list for a session
  connected by Remote Control.
- A session that moves from one spec to another carries the new spec's name by
  its next prompt.
- A session renamed by hand with `/rename` keeps that name across phase
  changes, until it is renamed back to the hook's title or moves to another
  spec (or into or out of one), which retitles it.
- `session.title: false` in `specs/.core/env.config.json` stops all of it.
- A project with the hook installed and no engine reachable behaves exactly as
  it does today: no title, no message, no delay a person would notice.

## Decisions

1. **The hook fires on `UserPromptSubmit`, not `SessionStart`.** A session
   starts in the primary checkout and reaches its worktree at `/spec-start`, so
   a title set at start is set too early. Rejected: `SessionStart` alone.
2. **Format is `project · spec · n/total`, project first**, so a list sorted or
   scanned by name groups by project. `n` is the first unfinished phase; a spec
   with every phase done reads `done`. A `/no-spec` worktree or an epic has no
   phases and reads `project · <name>`.
3. **Project is the primary checkout's folder name**, found through git, never
   the worktree folder (which is the spec's slug).
4. **Outside a spec the title is `project · <label>`.** The label is Claude's
   generated title where the hook can read it; phase 1 measures that. The docs
   say a hook's `session_title` input carries custom titles only, so the
   expected fallback is the session's first prompt, cut to 40 characters, set
   once and then left.
5. **A title the user set is left alone until it goes back to the default.**
   The engine records the last title it set per session id in
   `.spec-env/titles.json`. An incoming `session_title` that differs from that
   record is the user's, and the session is hands-off: a later change of phase
   does not touch it. Hands-off lifts when the title is back at the default,
   meaning no custom title at all, or a title equal to one the hook set for
   that session, and when the session moves to another spec, or into or out
   of one (the record keeps the spec it went hands-off in). Rejected: always overwrite, which would break
   `/rename` in every skitterspec project; and never resuming, which leaves no
   way to hand a session back.
6. **On by default, off with `session.title: false`.** It arrives with the other
   hooks on `init` and `update`.
7. **The hook decides nothing.** Like `run-compact.cjs` it hands the payload's
   `cwd`, `session_id` and `session_title` to the engine and relays the answer.
   It prints only when the title changes, and exits 0 in silence on every
   cannot-tell (`.claude/rules/negative-checks.md`).
8. **It must be cheap**, since it runs on every prompt: one engine call, a short
   timeout, no network, no git fetch.
9. **A change of spec shows in the title.** A session whose title is the
   hook's own is retitled on its first prompt after it moves to another spec,
   or out of one. This is why the hook runs on every prompt and not once.
10. **No review state in the title.** A title can change only when a prompt is
   submitted, and "review owed" begins when a turn ends. That belongs to a
   hub page, not here.

## Solution overview

`skitterspec spec-env title --dir <cwd> --session <id> [--current <title>]
[--prompt <text>] --json` answers `{ "title": "…" }` or `{ "title": null }`.
It resolves the spec from the directory the way `spec-env resolve` does, reads
the phase index, applies decision 5 against `.spec-env/titles.json` and records
what it returns. `session-title.cjs` calls it and, for a non-null title, prints:

```json
{ "hookSpecificOutput": { "hookEventName": "UserPromptSubmit", "sessionTitle": "skitterspec · feat-global-install · 2/4" } }
```

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook | add | `.claude/hooks/session-title.cjs` on `UserPromptSubmit` |
| CLI command | add | `spec-env title --dir --session [--current] [--prompt] --json` |
| Config key | add | `session.title` (default `true`) in `env.config.json` |
| State file | add | `.spec-env/titles.json`, per session id |
| Settings | update | `init`/`update` register the hook under `UserPromptSubmit` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Spike: measure what Claude Code does with a hook-set title | ✅ | [01-spike.md](01-spike.md) |
| 2 | Title engine, ownership record and config key | ✅ | [02-title-engine.md](02-title-engine.md) |
| 3 | The hook, its install and the docs | ✅ | [03-hook-and-install.md](03-hook-and-install.md) |

## Open questions

- None. Phase 1 confirmed decision 1 and left decision 4 on its fallback.

## Changelog

- 2026-11-28 — Spec created, out of research into a machine-wide session hub.
  The hub is not in scope; this is the part that helps without one.
- 2026-11-28 — Decision 5 amended before any build: a hand rename holds only
  until the title is back at the default, where "never again" was first
  agreed. Decision 9 added: a change of spec must show in the title.
- 2026-11-28 — Spike, measured in one session (6 prompts): a title the hook
  returns shows on the phone and is replaced by each later one; the hook's own
  title comes back as `session_title` on the next prompt, exactly like a
  `/rename`, so the ownership record of decision 5 is what tells them apart;
  after `/rename` the hook saw the user's name and its answer overwrote it,
  so the hands-off check is required, not a nicety; `session_title` was absent
  on the first prompt; one engine call cost about 100 ms per prompt (214 ms
  cold).
- 2026-11-28 — Spike, not yet measured: whether the hook's `cwd` follows a
  `cd`. The first attempt used a folder outside the session's working
  directories and proved nothing. Decision 1 rests on it.
- 2026-11-28 — Spike, cannot be measured this way: whether a generated title
  reaches the hook, because the spike titled the session before one existed.
  Decision 4's fallback (first prompt, cut to 40 characters) stands.
- 2026-11-30 — Spike, measured in a second session: the hook's `cwd` follows
  a `cd` inside the session's working directories, on the first prompt after
  the `cd`. Decision 1 stands as written, and so does "by its next prompt" in
  the acceptance criteria.
- 2026-11-30 — Spike, measured: `claude agents` names each row by the hook's
  title and groups rows under the primary checkout, not the worktree. So the
  project prefix repeats the group heading there, and is still what the phone
  list needs. The payload also carries `agent_type`, unused here.
- 2026-11-30 — Decision 4 unchanged: no measurement contradicted it, and the
  fallback (first prompt, cut to 40 characters) is what phase 2 builds.
- 2026-11-30 — Decision 5 amended: a hand rename now lifts on a change of
  spec. Testing phase 3 showed a bare `/rename` (a generated name) is
  indistinguishable from a typed one, and a name chosen for one spec is stale
  on the next. A phase change still leaves it alone.
- 2026-11-30 — Phase 2: the record keeps every title the hook set for a
  session, not only the last, so renaming back to any of them hands the
  session back. A title equal to the one wanted now is adopted as the hook's
  even when the record has no entry, which heals a lost record.
- 2026-11-30 — Phase 2: the label outside a spec is the first prompt the
  engine sees for the session, kept in the record, so a session that leaves a
  spec goes back to the name it started with.
- 2026-11-30 — Phase 2: `spec-env title` and `session.title` are documented in
  `docs/reference.html` and `env.config.md` here, not in phase 3, because the
  docs tests refuse an undocumented verb. Phase 3 documents the hook.
- 2026-11-30 — Phase 3: the hook cuts the prompt to 200 characters before
  handing it over, and gives the engine 4 seconds inside its own 5-second
  timeout. `uninstall` refuses a team install by design, so removal is
  covered through `removeHooks` and a local install.
- 2026-11-30 — Phase 3's manual steps run against the worktree's build, with
  the hook registered by hand, because `skitterspec update` in a second
  project needs a release this spec has not had. That check moves to after
  the release.
- 2026-11-30 — Completed; all phases done, tests green. Phase 3's optional
  manual step 4 (a session in the primary checkout) was not run; the engine
  test covers that title shape.
