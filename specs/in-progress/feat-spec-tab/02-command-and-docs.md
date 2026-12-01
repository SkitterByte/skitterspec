---
github_issue_id: "#407"
---

# Phase 2 — The command, its install, and the docs 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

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
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a new terminal tab, start a session in this worktree, outside any
      prompt history

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/spec-tab && claude
  ```

- [ ] Send `/spec-tab release prep` and confirm the tab reads
      `SKS release prep` at once, and still does after one more prompt
- [ ] Send `/spec-tab --no-prefix release prep` and confirm the tab reads
      `release prep`
- [ ] Send `/spec-tab` and confirm the tab reads the spec's title
- [ ] Send `/rename mine`, then one more prompt, and confirm the tab keeps
      `mine`
- [ ] After the spec lands, in a session in the primary checkout, send
      `/spec-tab` and confirm `SKS No spec`
