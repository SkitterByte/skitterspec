---
github_issue_id: "#357"
---

# Phase 3 — The hook, its install and the docs ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a project that runs `skitterspec update` gets titled sessions, and
one that cannot reach the engine notices nothing.

## Tasks

- [ ] Add `packages/common/assets/hooks/session-title.cjs`, modelled on
      `run-compact.cjs`: read the payload, call `spec-env title`, print the
      `hookSpecificOutput.sessionTitle` JSON only for a non-null title, exit 0
      in silence otherwise
- [ ] Add the `session-title` entry to `HOOKS` in `env/hooks.js` with
      `event: 'UserPromptSubmit'`, `matcher: null` and a short timeout
- [ ] Confirm `init`, `init --local`, `update` and uninstall carry the new
      event with the existing merge logic, and extend their tests
- [ ] Document the hook and `session.title` in `docs/reference.html` and
      `specs/.core/env.config.md`; run
      `node scripts/docs-freshness.js verify reference`
- [ ] Tests: the hook against recorded payloads (title, null, no engine,
      malformed stdin, wrong event); settings merge keeps a user's own
      `UserPromptSubmit` hooks; run `pnpm build` then `pnpm test` — green
      before the phase is done

## Manual steps

- [ ] Run `skitterspec update` in a second project, start a session, enter a
      spec, and check the title on the phone and in `/status`
- [ ] `/rename` that session, send another prompt, and check the name held
