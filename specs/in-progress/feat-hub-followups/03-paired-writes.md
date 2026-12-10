---
github_issue_id: "#550"
---

# Phase 3 — Writes from off the machine need pairing ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** answers, verdicts and step results posted from another device are refused unless the device is paired. Loopback and reads are unchanged.

## Tasks

- [ ] Factor the hub's `device()` check into a shared helper over `pairing.verify`, with loopback detection
- [ ] Set the `ss_drive` cookie so the review server's origin also receives it (path and port considerations), without widening it beyond this machine's servers
- [ ] Gate the review server's POST routes (answer, verdict, step, run-mode toggle) and the hub's proxied POSTs off loopback, with a 403 that names `skitterspec host pair`
- [ ] Have the page explain an unpaired refusal in place, not as a bare error
- [ ] Add `paired-writes.test.js` (refused unpaired off loopback, accepted paired, accepted on loopback, reads unaffected); `pnpm build` and `pnpm test` green
- [ ] Update `docs/review.html` and `docs/hub.html`, then `node scripts/docs-freshness.js verify review hub`
