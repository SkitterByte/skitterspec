---
github_issue_id: "#598"
---

# Phase 3 — On the hub, in the release plan, and on a schedule ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** you can see when the loop was last proven, and have it proven on an interval if you choose.

## Tasks

- [ ] Hub: a line with the last canary result, its age and the engine version it ran on; a failure names the state and links nothing outside the machine
- [ ] `scripts/release.js`: print the canary line with every plan; "not run on this version" when the last pass was on another (decision 5). It never changes the exit code
- [ ] `hub.canary.every`: the hub daemon runs the canary on that interval, one at a time, and skips a run while another is in flight; unset runs nothing (decision 6)
- [ ] A scheduled failure is a need on the hub (and so a push, once `feat-needs-push` has landed)
- [ ] Document `hub.canary.every` in `core/env.config.md`; update `docs/reference.html` and `docs/hub.html`, then `node scripts/docs-freshness.js verify reference hub`
- [ ] Add `hub-canary.test.js` (the line, the interval with a fake clock, unset stays silent, no overlap) and extend `scripts/release.test.js`
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
