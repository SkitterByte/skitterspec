---
github_issue_id: "#558"
---

# Phase 1 — Name at start, read back by the roster and hub ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a fresh tab is listed by name within 5 seconds of starting.

## Tasks

- [ ] `agent-beat.cjs`: on SessionStart (startup, resume), start the engine's
      `spec-env title` detached, output ignored, using the session-title
      hook's engine lookup; never fatal, never waited on
- [ ] `host/roster.js` and `hub/agents.js`: use `agents.json`'s `code number`
      when a beat's `name` is null
- [ ] Tests (`agent-names-start.test.js`): a SessionStart payload names the
      session in `agents.json`; a slow fake engine still returns the hook in
      under 500ms; a beat with no name reads its name from the record; a
      record that cannot be read leaves the id, never a wrong name;
      `pnpm build && pnpm test` green
- [ ] Update `docs/hub.html` (agents are named at start); `docs-freshness verify hub`

## Manual steps

Press `Commit` on the phase's page first: step 1 edits this worktree's
config, and step 6 puts it back.

- [ ] Turn agent mode on in this worktree
  - Where: a plain terminal tab, not Claude; keep it open for the later steps

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  node packages/common/bin/skitterspec.js settings session.title agent
  ```

  - Result: it says `session.title` is now `agent`

- [ ] Register the heartbeat hooks in this worktree
  - Where: the same plain terminal tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  node packages/skitterspec-github/bin/skitterspec-github.js update
  grep -c agent-beat .claude/settings.json
  ```

  - Result: the last line prints a number above 0

- [ ] Open a new Claude tab in this worktree and type nothing
  - Where: a new terminal tab; call it tab A

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  claude
  ```

- [ ] List the agents within 5 seconds
  - Where: a second terminal tab, a plain shell, not Claude

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  node packages/common/bin/skitterspec.js host agents
  ```

  - Result: tab A is listed as `SKS` and a number, not as an id

- [ ] Leave Claude in tab A
  - Where: tab A, at Claude's prompt; type `/exit`

- [ ] Put the worktree's settings back
  - Where: the plain terminal tab

  ```sh
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start checkout -- specs/.core/env.config.json .claude/settings.json
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start status --short
  ```

  - Result: neither file is listed
