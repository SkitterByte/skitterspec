---
github_issue_id: "#466"
---

# Phase 4 — Questions on the hub ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub lists every open question, proven by `hub-page.test.js`.

## Tasks

- [ ] Add open questions to `status --board --json` rows, so the terminal
      board and the hub agree
- [ ] Show them under Needs you on the hub with the question text and a link
      to the spec page
- [ ] Extend `hub-page.test.js`: one open question, none, an unreadable store
      named and not counted
- [ ] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
