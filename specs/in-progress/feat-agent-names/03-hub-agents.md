---
github_issue_id: "#461"
---

# Phase 3 — Agents on the hub ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a hub row names its agent and state, proven by `hub-agents.test.js`.

## Tasks

- [ ] Add `hub/agents.js`: read the heartbeat files, derive each one's spec
      from its cwd, compute its age
- [ ] Join agents to board rows in `hub/data.js`; a spec with no agent says
      so, and an agent with no spec is listed on its own
- [ ] Fill the session badge slot `feat-hub-restyle` draws in front of each
      spec, and add the Agents view (`design/PHubAgents.html`) and the
      not-seen state (`design/PGone.html`);
      past the limit print `not seen since <time>`
- [ ] Mark an agent whose heartbeat says `remote: on`; show nothing for
      `unknown`
- [ ] Add `packages/common/test/hub-agents.test.js`: waiting shown, stale
      never shown as working, fresh shown as working, no agents at all
- [ ] Update `docs/hub.html` and `docs/reference.html` and run
      `node scripts/docs-freshness.js verify hub reference`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
