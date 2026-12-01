---
github_issue_id: "#397"
---

# Phase 2 — Secret guard hook ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** Claude cannot read, search, edit or shell into the credentials store
or the project's env files, and cannot turn that guard off. Proven by hook
tests.

## Tasks

- [ ] `assets/hooks/secret-guard.cjs` (PreToolUse: Read, Grep, Glob, Edit,
      Write, NotebookEdit, Bash). Protected set: the credentials store path
      (`provider-kit` `storePath()` logic, inlined because the hook must stand
      alone), `.env` / `.env.*` anywhere, every `seedFiles.files` entry and
      `docker.envFile`. Bash: refuse when the command names a protected path
      or the store's directory.
- [ ] Fixed defaults (the store and `.env*`) apply even when env.config cannot
      be read. Config can only add paths, except `guards.secretFiles: false`.
- [ ] Refuse an Edit/Write by Claude to env.config.json that sets
      `guards.secretFiles`. The settings registry does not offer that key.
- [ ] The refusal text says why, and that a person reads or sets these in
      their own terminal (never with `!`). There is no `offer`.
- [ ] Refuse Claude's Bash `skitterspec settings <name> <value>` and
      `--unset` (any write). A bare listing and `<name>` reads stay open, and
      the person's `/spec-settings` pre-run is not a tool call, so it is
      unaffected.
- [ ] Install via `init` / `update` with the other hooks, and wire it in the
      settings template.
- [ ] Tests: refuses each tool on each protected path (relative, absolute, `~`,
      symlinked spelling); refuses `cat .env`, `grep -r … ~/.config/skitterspec`;
      refuses toggling `guards.secretFiles`; stays silent on `.env.example`,
      `env.config.json`, `src/environment.js` and a Bash command that only
      mentions `env`. Run `pnpm test`, green.

## Notes

BLIND SPOT, to be written beside the check: indirect reads (a script that
opens the file, an obfuscated path) are not caught. This guard stops accidents
and casual reads, not an adversary. `!` commands typed by the person bypass
hooks by design, which is why the warnings matter.

`.env.example` and `*.example` are allowed: they are templates without
secrets.
