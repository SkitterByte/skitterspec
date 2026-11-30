---
github_issue_id: "#356"
---

# Phase 2 — Title engine, ownership record and config key ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** `spec-env title` returns the right title, or `null`, for every case
in the decisions, proven by unit tests with no Claude Code in the loop.

## Tasks

- [x] Add a pure `titleFor({ project, spec, phases, label })` that builds
      `project · spec · n/total`, `project · spec · done`, `project · <name>`
      and `project · <label>` (40-character cut)
- [x] Resolve project (primary checkout folder, via git) and spec (by
      directory, as `spec-env resolve` does) for `--dir`; read `n/total` from
      the spec's phase index
- [x] Add the ownership record `.spec-env/titles.json`: every title set per
      session id, a hands-off flag, and a timestamp; drop entries older than
      30 days on write
- [x] Apply decision 5: `--current` differing from every title the record
      holds for the session marks it hands-off and returns `null`; `--current`
      absent, or equal to a title the hook set, lifts hands-off
- [x] Apply decision 9: a session whose title is the hook's own gets the new
      title when its spec changes or it leaves a spec; return `null` when the
      title is unchanged
- [x] Add `session.title` to `config.js` (default `true`); `false` returns
      `null` and writes nothing
- [x] Wire `spec-env title … --json`; every cannot-tell (not a skitterspec
      project, ambiguous spec, unreadable record) returns `null` and exits 0
- [x] Tests: each title shape; hands-off after a manual rename, held across a
      spec change, lifted when renamed back; a spec change retitles; unchanged
      title is `null`; config off; a stays-silent test per cannot-tell
      (`.claude/rules/negative-checks.md` rule 3); run `pnpm test` — green
      before the phase is done

## Notes

The record sits beside `main-allow.json`, which already scopes state by Claude
session id. It is written under the primary checkout, so every worktree of a
project shares it.

Which spec a session is in is read more strictly than a bare `spec-env` verb
reads it: only the worktree the directory is inside, or the primary checkout
standing on a spec's branch. The "only spec provisioned" rung is left out, so
a session in the primary checkout is not named after a spec it is not in.
