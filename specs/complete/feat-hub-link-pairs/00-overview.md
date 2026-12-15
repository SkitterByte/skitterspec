---
github_identifier: "#614"
github_url: "https://github.com/SkitterByte/skitterspec/issues/614"
---

# The hub's spec links pair the browser that opens them

> **Type:** Feature
> **Name:** feat-hub-link-pairs (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/614
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/hub/server.js (the write gate, the proxy route), packages/common/src/hub/page.js and hub/agentpage.js (spec links, the framed page), packages/common/src/hub/forward.js, packages/common/src/env/grant.js, docs/hub.html, docs/review.html
> **Run:** auto
> **Docs:** hub, review

## Summary

A spec opened from the hub on an unpaired phone can be answered: the hub's
links to a spec carry that spec's pairing code, and the hub honours the
cookie it buys. Starting, stopping and messaging sessions still need a
device paired at the machine.

## Problem

`feat-review-link-pairs` made the review link a session prints pair the
browser that opens it. That covers the review server's own address. A spec
opened through the hub (`/<hub token>/p/<project>/<spec>`) goes through the
hub's own write gate, which knows nothing about that pairing: an unpaired
browser is refused with "This device is not paired", and the way out is a
terminal at the machine. The Claude app's browser loses its cookies, so
pairing it once does not last.

This is phase 3 of the cancelled `feat-link-write-grant` (#599), rebuilt on
the grant that landed instead of a second mechanism.

## Decisions

1. **The hub reuses the review server's grant.** Same store
   (`<reviews>/<spec>.grant.json`), same code, same cookie. A cookie is
   scoped to a host and not a port, so a browser paired by a session's link
   is also let through on the hub at that host, and the reverse. Rejected: a
   hub grant of its own, which would be a second code to print and revoke.
2. **The hub's spec links carry the code** when the page is drawn for
   another device. Accepted trade, carried over from #599 decision 5: anyone
   who can open the hub from another device can answer any spec's review.
   The hub's token already guards that page, and the hub is this machine's
   own network door. Rejected: honouring the cookie only, which leaves a
   browser that opened the hub first with no way in but the terminal.
3. **Narrow, as the grant is.** It admits a spec's verdict, answer, step
   result and reply, through the proxy and through a hub row's verdict
   button. It never admits a drive verb, a message to a session, a Check's
   answer, or pairing itself.
4. **`review.pairByLink: false` turns it off for that project**, on the hub
   as on the review server: no code on its links, no grant honoured.
5. **The hub redeems the code itself.** The project's server sees the hub's
   requests as loopback and trusts them, so the hub is the gate. It trades
   the code, sets the cookie and redirects to the same address without it.

## Acceptance criteria

- A POST through the hub from another device with no device cookie is
  accepted for a spec's verdict, answer, step and reply when the browser
  opened that spec's hub link with its code, and refused for any other spec
  (proven by `hub-grant.test.js`, "a granted browser answers its own spec
  through the hub and no other")
- A drive verb, a message to a session and a Check's answer stay refused for
  a granted browser (proven by `hub-grant.test.js`, "the grant never drives")
- Opening a hub spec link with a code redirects to the same address without
  it, and a wrong or lapsed code changes nothing while the page still opens
  (proven by `hub-grant.test.js`, the stays-silent tests)
- A hub page drawn for another device carries the code on its spec links
  and on a framed spec page's address; one drawn for this machine carries
  none, and none under `review.pairByLink: false` (proven by
  `hub-grant-links.test.js`)
- A cookie set by the review server's own link is honoured by the hub for
  the same spec (proven by `hub-grant.test.js`, "one cookie, both doors")
- From the Claude app on a phone, with the browser unpaired, an answer sent
  through the hub lands (proven by phase 2's manual step)

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [The hub honours the grant](01-honour.md) | ✅ |
| 2 | [Hub links carry the code](02-links.md) | ✅ |

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | add | `GET /<hub token>/p/<project>/<spec>?pair=<code>` sets the spec's cookie, then redirects |
| Route/UI | update | hub POSTs for a spec's verdict, answer, step and reply accepted from a granted browser |
| Route/UI | update | hub spec links and framed spec pages carry `?pair=<code>` for another device |
| Business rule | update | the hub's write gate: this machine, a paired device, or a live grant for the spec |

## Open questions

None.

## Changelog

- 2026-12-15 — Specced after `feat-link-write-grant` was cancelled as
  superseded. Its tailnet-trust phase is dropped; its hub phase is this spec.
- 2026-12-15 — Phase 1 built. The thread's `reply` route is not on `main`
  yet (it is `feat-hub-thread`'s). It is a proxied POST, so the same gate
  covers it when it lands; nothing here names it.
- 2026-12-15 — Phase 2 built. The code goes on a page only when the request
  could not write: this machine and a paired device get plain links and
  nothing is minted for them. What the relay sends never carries one.
- 2026-12-15 — Auto run built both phases and ended on pause, with phase
  2's three phone steps left for the operator.
- 2026-12-15 — Landed, hub restarted, and the operator confirmed the phone
  check: a press sent through the hub from the Claude app's browser landed,
  with no not-paired line.
- 2026-12-15 — Completed; both phases done, tests green (6303 passed, 2 skipped).
