---
github_issue_id: "#558"
---

# Phase 1 — Name at start, read back by the roster and hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a fresh tab is listed by name within 5 seconds of starting.

## Tasks

- [x] `agent-beat.cjs`: on SessionStart (startup, resume), start a new
      `skitterspec agent name` detached, using the session-title hook's
      engine lookup; never fatal, never waited on
- [x] `host/roster.js` and `hub/agents.js`: use `agents.json`'s `code number`
      when a beat's `name` is null
- [x] Tests (`agent-names-start.test.js`): a SessionStart payload names the
      session in `agents.json`; a slow fake engine still returns the hook in
      under 500ms; a beat with no name reads its name from the record; a
      record that cannot be read leaves the id, never a wrong name;
      `pnpm build && pnpm test` green
- [x] Update `docs/hub.html` (agents are named at start); `docs-freshness verify hub`

## Manual steps

Press `Commit` on the phase's page first: step 1 edits this worktree's
config, and step 6 puts it back.

- [x] Turn agent mode on in this worktree
  - Where: a plain terminal tab, not Claude; keep it open for the later steps

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  node packages/common/bin/skitterspec.js settings session.title agent
  ```

  - Result: it says `session.title` is now `agent`
  - 2026-12-11 — step 6 had already put it back before the fourth run, so run it again.

- [x] Register the heartbeat hooks in this worktree
  - Where: the same plain terminal tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  node packages/skitterspec-github/bin/skitterspec-github.js update
  grep -c agent-beat .claude/settings.json
  ```

  - Result: the last line prints a number above 0
  - 2026-12-11 — step 6 had already removed them before the fourth run, so run it again.

- [x] Open a new Claude tab in this worktree and type nothing
  - Where: a new terminal tab; call it tab A

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  claude
  ```

- [x] List the agents within 5 seconds
  - Where: a second terminal tab, a plain shell: not tab A, and not Claude

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start
  SKITTERSPEC_HOST_DIR=$(mktemp -d) node packages/common/bin/skitterspec.js host agents
  ```

  - Result: tab A is listed as `SKS` and a number, not as an id
  - 2026-12-10 — first run failed: tab A was listed as `1dd900a3`, and no
    name was recorded. `agent name` read agent mode from the primary
    checkout's config, where it is off; step 1 turned it on in this
    worktree's. Fixed: the hook passes `--dir <the session's folder>`, as
    the title hook does, and agent mode is read from there. Run the steps
    again.
  - 2026-12-11 — second run failed: `no agents`. The name itself was given
    at start (`agents.json`: `SKS 1` at 09:18:19, the second tab A's
    process began), but the host running for this project had not
    refreshed since its own start at 09:13: its first refresh's promise
    stayed set as in flight, so every later one returned it. Fixed in
    `host/server.js`, with a test. That host is built from another spec's
    worktree and still has the bug, so the command now points at an empty
    host folder and the list is read by this worktree's code.
  - 2026-12-11 09:23 — third run printed `no agents` with no tab A open (no
    beat was written after 09:19), so it tested nothing. A `claude` started
    from inside another Claude session runs no hooks, so Claude cannot run
    steps 3 and 4 itself; they need two terminal windows outside Claude.
  - 2026-12-11 09:33 — fourth run: `no agents`. Steps 1 and 2 had been undone
    by step 6, so tab A ran with no heartbeat hook and agent mode off. Run
    all six steps in order.
  - 2026-12-11 09:36 — passed: tab A (started 09:36:14, nothing typed) was
    named `SKS 1` at 09:36:14.7 and listed as `SKS 1     working      no spec`.

  - Sent from the page, 2026-12-10 16:55 UTC:

  ```result
  ~/c/skitterspec-wt/agent-names-at-start feat/agent-names-at-start !14 ?1 ❯ cd /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start                          16:55:10
  node packages/common/bin/skitterspec.js host agents
  skitterspec host: not running, so this was read just now, without each spec's questions and reviews
    1dd900a3  working      no spec
  ~/c/skitterspec-wt/agent-names-at-start feat/agent-names-at-start !14 ?1 ❯     
  ```

- [x] Leave Claude in tab A
  - Where: tab A, at Claude's prompt; type `/exit`

- [x] Put the worktree's settings back
  - Where: the plain terminal tab

  ```sh
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start checkout -- specs/.core/env.config.json .claude/settings.json
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-names-at-start status --short
  ```

  - Result: neither file is listed
