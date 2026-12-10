---
github_issue_id: "#550"
---

# Phase 3 — Writes from off the machine need pairing ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** answers, verdicts and step results posted from another device are refused unless the device is paired. Loopback and reads are unchanged.

## Tasks

- [x] Factor the hub's `device()` check into a shared helper over `pairing.verify`, with loopback detection
- [x] Set the `ss_drive` cookie so the review server's origin also receives it (path and port considerations), without widening it beyond this machine's servers
- [x] Gate the review server's POST routes (answer, verdict, step, run-mode toggle) and the hub's proxied POSTs off loopback, with a 403 that names `skitterspec host pair`
- [x] Have the page explain an unpaired refusal in place, not as a bare error
- [x] Add `paired-writes.test.js` (refused unpaired off loopback, accepted paired, accepted on loopback, reads unaffected); `pnpm build` and `pnpm test` green
- [x] Update `docs/review.html` and `docs/hub.html`, then `node scripts/docs-freshness.js verify review hub`

## Notes

- One check, `pairing.writeAllowed`, guards every POST on the review server (answer, verdict, step, run-mode toggle) and every hub POST except drive. Drive still needs a paired device even on loopback, as before.
- The device cookie is now `Path=/`, so a project's review page (same host, another port) receives it. A phone paired under the old hub-path cookie gets it re-issued host-wide on its next hub visit, so nobody has to pair again.
- A device is paired per address: pairing over the tailnet does not pair the LAN address, as before.
- Blind spot, named in `pairing.js`: a reverse proxy on this machine would make every write look like loopback. The servers bind their addresses themselves.
