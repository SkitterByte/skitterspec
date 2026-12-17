---
github_issue_id: "#542"
---

# Phase 1 — Assign and unassign through the inbox ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an idle tab takes a spec from the hub and runs it on auto.

## Tasks

- [ ] Host `POST /assign`: check idle, unbound and unheld; queue the verb;
      record the pending assignment
- [ ] Roster: pending → bound when the beat carries the spec; "didn't take"
      after 60s
- [ ] `POST /unassign` → `skitterspec agent unbind`
- [ ] Hub: Assign on spec rows, Unassign on the agent page (paired only)
- [ ] Tests (`hub-assign.test.js`): busy refused, held refused, start vs
      resume verb, pending → bound, timeout, unpaired → 403; `pnpm test` green

## Manual steps

- [ ] Open an idle tab, then assign it a backlog spec from your phone
  - Where: phone + any terminal
  - Result: the tab runs `/spec-start <spec> --auto --then pause`, and the hub
    shows it running
