---
github_issue_id: "#357"
---

# Phase 3 — The hook, its install and the docs 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** a project that runs `skitterspec update` gets titled sessions, and
one that cannot reach the engine notices nothing.

## Tasks

- [x] Add `packages/common/assets/hooks/session-title.cjs`, modelled on
      `run-compact.cjs`: read the payload, call `spec-env title`, print the
      `hookSpecificOutput.sessionTitle` JSON only for a non-null title, exit 0
      in silence otherwise
- [x] Add the `session-title` entry to `HOOKS` in `env/hooks.js` with
      `event: 'UserPromptSubmit'`, `matcher: null` and a short timeout
- [x] Confirm `init`, `init --local`, `update` and uninstall carry the new
      event with the existing merge logic, and extend their tests
- [x] Document the hook and `session.title` in `docs/reference.html` and
      `specs/.core/env.config.md`; run
      `node scripts/docs-freshness.js verify reference`
- [x] Tests: the hook against recorded payloads (title, null, no engine,
      malformed stdin, wrong event); settings merge keeps a user's own
      `UserPromptSubmit` hooks; run `pnpm build` then `pnpm test` — green
      before the phase is done
- [x] Lift hands-off on a change of spec (decision 5, amended): the record
      keeps `handsOffSpec`, and a move to another spec, or into or out of
      one, retitles a hand-renamed session

## Manual steps

The hook is not released yet, so these run against this worktree's build. It
is registered by hand in this worktree's `.claude/settings.local.json`
(uncommitted), which is removed once the steps are done.

- [x] Start a new session in the worktree with Remote Control on, send any
      prompt, and check the session's name on the phone: it should read
      `skitterspec · feat-session-titles · 3/3`

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-titles && claude --remote-control
  ```

- [x] Rename it by hand, send another prompt, and check the name held

  ```
  /rename my own name
  ```

- [x] Rename it back to the hook's title, send another prompt, and check
      nothing breaks (the title stays, and would move on with the next phase)

  ```
  /rename skitterspec · feat-session-titles · 3/3
  ```

- [ ] Start a session in the primary checkout
      (`/Users/reubengreaves/code/skitterspec`) the same way, with this
      worktree's hook registered there too if you want to see it: its name
      should read `skitterspec · <your first prompt>` (optional)

## Notes

Checking a second project after `skitterspec update` needs a release, so it
is not a step of this phase. It is the first thing to look at after the
release that carries this spec.
