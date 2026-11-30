---
github_issue_id: "#368"
---

# Phase 1 — `spec-env ide` verb: picker, launch, `--set` ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `skitterspec spec-env ide [<spec>]` opens the resolved worktree in
the IDE it picks, following the overview's five-step order (Decisions 1–3),
and pure-function tests prove that order.

## Tasks

- [x] Add `env/ide.js` with `pickIde()`, which is pure: flag, then local file,
      then `SKITTERSPEC_IDE`, then config, then env markers, then PATH probe,
      then refusal. Known short names expand, and `{path}` substitutes.
- [x] Add `launch(argv, platform)`: detached, `stdio: 'ignore'`, `unref()`,
      and a shell on win32. A spawn error comes back as a refusal naming the
      command.
- [x] Add a `readLocal`/`writeLocal` for `.spec-env/local.json` that merges
      rather than overwrites. `--set <ide>` writes `ide`, and `--unset` removes
      it.
- [x] Add `ide` to `DEFAULT_CONFIG` in `env/config.js`, so it is not reported
      as an unknown key.
- [x] Wire the verb: add `'ide'` to `SPEC_ENV_VERBS`, a `HELP` line, and a
      dispatcher case in `cli.js`. Bare resolution goes through `resolveSpec`,
      and it opens `projectPath`.
- [x] Add the remote note via `resolveReader` (`env/review.js`), and add
      `--json` output (`{ spec, path, argv, source, reader }`).
- [x] Tests (`packages/common/test/env-ide.test.js`): each precedence step
      wins over the ones after it. Cursor is detected ahead of
      `TERM_PROGRAM=vscode`. `{path}` is substituted, including a path with
      spaces. A refusal lists the three settings. `--set` keeps the other keys
      in `local.json`. **Stays silent:** a local reader gets no remote note,
      and an unset `ide` in a config with other keys raises no unknown-key
      warning. `cli-help-verbs.test.js` stays green.
- [x] Run `pnpm test`, which must be green.
- [x] Add `ide` to the verb list in `env.config.md` and a `spec-env ide` row
      to `docs/reference.html`, which the docs guards require in the same
      change as the verb.

## Notes

The PATH probe is an absence check, so name its blind spot beside it
(`.claude/rules/negative-checks.md`). A miss on PATH means "not found here",
not "not installed". An app such as Cursor can be installed without its shell
command, and that is why the refusal names the settings instead of saying the
IDE is missing.
