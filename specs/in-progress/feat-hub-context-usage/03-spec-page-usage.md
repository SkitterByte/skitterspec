---
github_issue_id: "#519"
---

# Phase 3 — Spec pages show context, and limits when close ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a spec's page shows each of its agents' context, and the 5h or 7d
donut only once that window reaches `hub.usageWarnAt`.

## Tasks

- [ ] Find the spec's agents the way the hub does (cwd within its worktree)
      and read their snapshots in `env/specpage.js`
- [ ] Draw the agents' context donuts in the spec page header
- [ ] Draw a limit donut, with its reset time, only for a window at or above
      `hub.usageWarnAt`
- [ ] Update `docs/review.html` if it describes the header; stamp with
      `verify`
- [ ] Extend `specpage.test.js`: 79% draws no limit, 80% draws that window
      only; no agent or no snapshot draws nothing
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
