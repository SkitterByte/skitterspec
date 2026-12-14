---
github_issue_id: "#611"
---

# Phase 1 — The grant, and the server honouring it ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a browser that opened a spec's link with a valid code can send that
spec's verdicts, answers and step results, and nothing else.

## Tasks

- [ ] Add `packages/common/src/env/grant.js`: `ensureGrant` (one live code
      per spec, minted on first ask, reused until it ends), `redeemGrant`
      (code to device token, stored hashed), `grantAllows` (cookie to yes or
      no), `revokeGrant`, and the cookie's name and header. 72-hour life.
      A store that will not parse grants nothing
- [ ] Review server: a `GET` on a spec's page with `?pair=<code>` redeems it,
      sets the cookie on success, and redirects to the same address without
      the code either way
- [ ] Review server: a POST refused as not paired is let through when the
      route is that spec's verdict, answer or step and the cookie is a live
      grant for it. The run-mode toggle is never let through
- [ ] Wire the hook in `serverHooks`, reading `.spec-env/reviews/` per request
- [ ] Add `review-grant.test.js` against a real `createReviewServer` with a
      stubbed remote address, with stays-silent tests: a wrong code, an
      expired grant, a grant for another spec, a corrupt store, and a paired
      device that needs no grant. Run `pnpm build && pnpm test`, green
