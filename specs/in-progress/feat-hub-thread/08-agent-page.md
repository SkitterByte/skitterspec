---
github_issue_id: "#574"
---

# Phase 8 — The agent page through the same reply box ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the agent page answers its spec's current item through the shared reply box, so no page keeps Done buttons or a second form (decision 9).

## Tasks

- [x] Extract the reply box and receipt into one renderer used by `specpage.js` and `hub/agentpage.js`
- [x] Replace the agent page's step Done buttons, verdict bar and separate Messages form with the reply box; an agent with no spec keeps a message-only box
- [x] Show the receipt and stall box on the agent page for its last reply
- [x] Update `agent-page.test.js`: one Send or Queue per state, no Done button or verdict bar, escaping
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
