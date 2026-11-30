---
github_issue_id: "#373"
---

# Phase 2 — The hook, registration and docs ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an open session in an out-of-date project is told once per version,
and Claude acts according to the install's scope.

## Tasks

- [ ] Add `assets/hooks/update-check.cjs` for `SessionStart` and
      `UserPromptSubmit`. It reads the manifest and config, then runs
      `compareInstall`. On `newer` it emits `additionalContext` with the
      action for the scope (Decision 5). On `older` it emits one
      informational line. Anything else says nothing.
- [ ] Record the announced version per `session_id` (under `.spec-env/`), so
      it speaks once per version per session.
- [ ] Register the hook for both events in `env/hooks.js` (local and team
      registration, as `session-title` is). Respect a disabled local install.
- [ ] Add `update.detect` (default `true`) to `env/config.js`,
      `env.config.md` and `env.config.json.example`.
- [ ] Add to `spec-planning.md` what Claude does with the notice: run
      `skitterspec update` for a local scope, or ask and use `/no-spec` for a
      team scope. Either way, report what the update printed, including its
      suggestions.
- [ ] Document the hook in `docs/reference.html`, then run `verify reference`.
- [ ] Tests: a `newer` install announces once and a second prompt is silent.
      A new `session_id` announces again. Local and team scopes each get their
      own wording. **Stays silent:** `same`, `unknown`, `update.detect: false`
      and a disabled install. The hook finishes without spawning a process,
      and it exits 0 on any internal error.
- [ ] Run `pnpm build`, then `pnpm test`, which must be green.
