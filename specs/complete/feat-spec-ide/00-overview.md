---
github_identifier: "#367"
github_url: "https://github.com/SkitterByte/skitterspec/issues/367"
---

# /spec-ide — open a spec's worktree in your IDE

> **Type:** Feature
> **Name:** feat-spec-ide
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/367
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/env/ide.js (new), packages/common/src/cli.js, packages/common/src/env/config.js, packages/common/assets/commands/spec-ide.md (new), packages/common/assets/core/env.config.md, packages/common/src/init.js, packages/common/assets/skills/spec-init/SKILL.md, docs/reference.html
> **Docs:** reference

## Summary

A new `/spec-ide` command, backed by `spec-env ide`, opens a spec's worktree in
the user's IDE. Each person picks their IDE per project or everywhere, and
it auto-detects when they have not picked one.

## Problem

Every spec builds in its own worktree under `../<repo>-wt/<slug>`. To look at
one in an editor, you find the path (with `spec-env resolve`) and open it by
hand. That is friction every time a spec starts or resumes. The engine already
knows the path, so a single command can do it.

## Acceptance criteria

- `/spec-ide` in a spec's worktree opens that worktree in the configured or
  detected IDE, and `/spec-ide <spec>` opens the named spec's worktree.
- Bare `/spec-ide` with no unambiguous spec refuses and lists the candidates.
  The rule is the same as for `spec-env resolve`.
- `spec-env ide --set cursor` makes Cursor this project's IDE on this machine
  only. Nothing committed changes.
- With nothing configured and no IDE detectable, it refuses, and names the
  three places a setting can go.
- From a remote session, it still opens the IDE, and says the window opened on
  the host machine.
- Claude can run it when asked ("open it in my editor").
- `skitterspec update` on an existing project with no IDE set suggests
  `/spec-ide` and how to set one, and `/spec-init` asks which IDE to use.

## Decisions

1. **The choice is made in five places, and the most specific wins.** In order:
   `--with <ide>` (this run only), then `.spec-env/local.json` `ide` (this
   person, this project, set by `--set`), then `SKITTERSPEC_IDE` (this person,
   everywhere), then `env.config.json` `ide` (the project's default), then
   auto-detect. An editor is a personal choice, and one person can use
   different IDEs for different projects. `.spec-env/` is already gitignored
   and local to the machine, and a subfolder project in a monorepo has its own.
   Rejected: `env.config.json` alone, because it would make everyone on the
   project share one IDE.
2. **The value is a command, or a template containing `{path}`.** `cursor`
   becomes `cursor <path>`, and `code -n {path}` substitutes the path. Known
   short names (`code`, `cursor`, `zed`, `idea`, `webstorm`, `rider`) need no
   template.
3. **Detection runs in this order: the terminal Claude Code is running in, then
   PATH.** First, env markers: Cursor's markers before `TERM_PROGRAM=vscode`
   (Cursor also sets that one), then JetBrains
   (`TERMINAL_EMULATOR=JetBrains-JediTerm`), then Zed. Then a PATH probe for
   `code`, `cursor`, `zed` and `idea`. With no hit it refuses. It never falls
   back to Finder or `xdg-open`, because opening a folder in the file manager
   is not opening it in an IDE.
4. **Bare resolution is `resolveSpec`'s, unchanged:** the worktree you are
   standing in, otherwise the only provisioned spec, otherwise a refusal. Opens
   `projectPath`, which for a subfolder project is the project folder inside
   the worktree.
5. **Claude can run it.** Opening an editor changes nothing in the repo and
   lifts no guard. Nothing offers it automatically, for example after
   `/spec-start`.
6. **A remote reader gets the window anyway, plus a note.** `resolveReader`
   (`env/review.js`) decides. When the reader is remote, the output adds
   `opened on <host>, not on the device you're reading from`.
7. **The launch is detached and runs through a shell on Windows.** `spawn` runs
   with `detached` and `stdio: 'ignore'`, then calls `unref()`. On win32 it
   goes through a shell, because `code`/`cursor` are `.cmd` shims, which is
   the same quirk `cli.js` already handles. A spawn error refuses with the
   command it tried.

## Solution overview

`env/ide.js` exports `pickIde({ flag, local, env, config, platform, onPath })`.
It is pure and returns `{ argv, source }` or `{ refused, hint }`. It also
exports `launch(argv, platform)`, the impure half. The `spec-env ide [<spec>]
[--with <ide>] [--set <ide> | --unset] [--json]` verb resolves the spec, picks,
launches, and prints:

```
spec-env ide: feat-foo
  opened:  /Users/…/skitterspec-wt/foo
  with:    cursor  (from .spec-env/local.json)
  note:    opened on mac-mini, not on the device you're reading from
```

`/spec-ide` is a thin command, modelled on `/spec-live`, that pre-runs the
verb and relays what it prints.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env ide [<spec>] [--with] [--set\|--unset] [--json]` |
| Slash command | add | `/spec-ide [<spec>]` (model-invocable) |
| Config key | add | `env.config.json` `ide` (project default) |
| Local file | add | `.spec-env/local.json` `ide` (per person, per project) |
| Env var | add | `SKITTERSPEC_IDE` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | `spec-env ide` verb: picker, launch, `--set` | ✅ | [01-engine-verb.md](01-engine-verb.md) |
| 2 | `/spec-ide` command and docs | ✅ | [02-command-and-docs.md](02-command-and-docs.md) |
| 3 | Prompt existing projects to set it up | ✅ | [03-adoption.md](03-adoption.md) |

## Open questions

- None

## Changelog

- 2026-11-30 — Spec created.
- 2026-11-30 — Phase 1: the `spec-env ide` docs row and the `env.config.md`
  verb list moved forward from phase 2. `assets-prose` and `docs-claims` fail
  on a dispatched verb that is not documented.
- 2026-11-30 — Phase 2: `init-commands.test.js` asserted that every command
  is user-only. `/spec-ide` gets a named exemption there rather than the
  assertion being dropped, so the guard-lifting commands stay pinned.
- 2026-11-30 — Phase 3 added at completion, at the operator's request:
  existing projects should be prompted to set up and configure `/spec-ide`
  (an update suggestion, a `/spec-init` step, docs), not merely receive the
  command file.
- 2026-11-30 — Completed; all phases done, tests green.
