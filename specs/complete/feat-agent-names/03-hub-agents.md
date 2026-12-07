---
github_issue_id: "#461"
---

# Phase 3 — Agents on the hub ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** a hub row names its agent and state, proven by `hub-agents.test.js`.

## Tasks

- [x] Add `hub/agents.js`: read the heartbeat files, derive each one's spec
      from its cwd, compute its age
- [x] Join agents to board rows in `hub/data.js`; a spec with no agent says
      so, and an agent with no spec is listed on its own
- [x] Fill the session badge slot `feat-hub-restyle` draws in front of each
      spec, and add the Agents view (`design/PHubAgents.html`) and the
      not-seen state (`design/PGone.html`);
      past the limit print `not seen since <time>`
- [x] Mark an agent whose heartbeat says `remote: on`; show nothing for
      `unknown`
- [x] Add `packages/common/test/hub-agents.test.js`: waiting shown, stale
      never shown as working, fresh shown as working, no agents at all
- [x] Update `docs/hub.html` and `docs/reference.html` and run
      `node scripts/docs-freshness.js verify hub reference`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- The board's JSON now carries each row's `worktree`, which is what an
  agent's working directory is matched against (deepest worktree wins).
  Matching `start`'s `cd` was the alternative, and parsing a command line
  for a path is the kind of guess the hub otherwise never makes.
- Limits: a `working` beat is stale after 2 hours (it beats on every prompt
  and stop), a `waiting` one after a day (it beats nothing while it waits,
  and its number is held a day). A gone agent is listed for a week.
- "No agent on this spec" is said only for a project whose sessions have
  written a heartbeat. Elsewhere `agent` stays undefined and nothing is
  said, so a project not in agent mode is never told its specs are
  unattended.
- The way back for a gone session is `cd <its folder> && claude --resume
  <session id>`: the id is certain to resume, where the design's `claude
  --resume "SKS 1"` depends on a title search.
