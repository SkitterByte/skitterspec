---
github_issue_id: "#468"
---

# Phase 1 — Verdicts on the hub ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** a committing verdict pressed on the hub reaches the waiting agent,
proven by `hub-forward.test.js`.

## Tasks

- [x] Add `hub/forward.js`: find the project's server address and token from
      its settings; unreachable is cannot-tell and sends nothing
- [x] Add the forward route to `hub/server.js` as its one accepted POST
- [x] Offer the committing verdicts on rows whose page has no open notes
- [x] Show the outcome on the row from the project server's own response
- [x] Add `packages/common/test/hub-forward.test.js` against a fixture review
      server: taken, server down, a refusal relayed verbatim
- [x] Update `hub-server.test.js`: every other POST still refused
- [x] Update `docs/hub.html` and `docs/review.html` and run
      `node scripts/docs-freshness.js verify hub review`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done
