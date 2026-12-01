---
github_issue_id: "#407"
---

# Phase 2 — The command, its install, and the docs ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `/spec-tab` is installed by `init` and `update`, says what it did,
and is the only way to name a session the package's docs mention.

## Tasks

- [x] `spec-env title --tab <args>` in `cli.js`: prints `named: <name>`,
      `handed back`, or that session titles are off; reads config only
- [x] `assets/commands/spec-tab.md`: `disable-model-invocation`, pre-runs that
      verb, relays it verbatim
- [x] Add `/spec-tab` to the commands in `assets/rules/spec-planning.md` and to
      `assets/claude-md-section.md`
- [x] Replace the `/rename` mention in `assets/core/env.config.md` with
      `/spec-tab`
- [x] `docs/reference.html` (the command, `spec-env title`) and
      `docs/index.html` (the command chips); run
      `node scripts/docs-freshness.js verify reference index`
- [x] Tests: the command file is installed and person-only; `--tab` prints
      each of its three answers; no installed doc, rule or skill mentions
      `/rename` (hook and engine comments excepted)
- [x] Add `/spec-tab` to the three READMEs' command tables, the repo's own
      `CLAUDE.md` and `specs/.core/env.config.md`, and install the command
      into `.claude/commands/` (`node scripts/claude-relink.js`): the suite
      holds the repo's own install to what it ships
- [x] Prefix a name with the project's code (decision 4, amended): `namedTitle`
      in `title.js`, `--no-prefix` in `tabOf`, the acknowledgement, the command
      file and `docs/reference.html`, with tests
- [x] Separator and prefixed renames (decisions 10 and 11): `titleFor` and
      `namedTitle` join the code with ` · `, `hasPrefix`, the `named` record,
      docs and tests
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [x] In a new terminal tab, start a session in this worktree, outside any
      prompt history

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/spec-tab && claude
  ```

- [x] Send `/spec-tab release prep` and confirm the tab reads
      `SKS · release prep` at once, and still does after one more prompt
- [x] Send `/spec-tab --no-prefix release prep` and confirm the tab reads
      `release prep`
- [x] Send `/spec-tab` and confirm the tab reads the spec's title
- [x] Send `/rename mine`, then one more prompt, and confirm the tab reads
      `SKS · mine`, and still does after another

## Notes

- `SKS · No spec` in the primary checkout can only be seen once this branch
  is on the base, so it is not a step of this phase. The engine tests cover
  it (`spec-env title` with a bare `/spec-tab` outside a spec).
- A bare `/rename`, where Claude Code picks the name itself, was not
  prefixed when tried (2026-12-01). Not investigated: the likely cause is
  that a generated name does not reach the hook as a custom title, so there
  is nothing for it to re-set. `/spec-tab <name>` is the way to a prefixed
  name.
