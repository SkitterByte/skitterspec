---
github_issue_id: "#468"
---

# Phase 1 — Verdicts on the hub ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a committing verdict pressed on the hub reaches the waiting agent,
proven by `hub-forward.test.js`.

## Tasks

- [ ] Add `hub/forward.js`: find the project's server address and token from
      its settings; unreachable is cannot-tell and sends nothing
- [ ] Add the forward route to `hub/server.js` as its one accepted POST
- [ ] Offer the committing verdicts on rows whose page has no open notes
- [ ] Show the outcome on the row from the project server's own response
- [ ] Add `packages/common/test/hub-forward.test.js` against a fixture review
      server: taken, server down, a refusal relayed verbatim
- [ ] Update `hub-server.test.js`: every other POST still refused
- [ ] Update `docs/hub.html` and `docs/review.html` and run
      `node scripts/docs-freshness.js verify hub review`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
