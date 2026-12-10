---
github_issue_id: "#538"
---

# Phase 1 — Inbox store and mid-turn delivery ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a queued message reaches a busy session on its next tool call.

## Tasks

- [ ] Confirm `PostToolUse` `additionalContext` reaches the model mid-turn
      in the installed CLI on macOS and Windows; record in Notes, and stop and
      re-plan if it does not
- [ ] Inbox store: atomic write, list, mark delivered
- [ ] Host route `POST /message` (paired), refusing a gone agent
- [ ] `agent-inbox.cjs` hook: fast readdir, labelled context, mark delivered;
      silent and exit 0 on any failure
- [ ] Tests (`agent-inbox.test.js`): queued → delivered, unpaired → 403,
      gone → refused, empty inbox → hook prints nothing; `pnpm build && pnpm test` green

## Manual steps

- [ ] Start a long phase in a tab, then queue a message mid-turn
  - Where: any terminal
  ```sh
  skitterspec agent inbox send "<agent name>" "mention the word pineapple in your next reply"
  ```
  - Result: the agent's next reply mentions it
