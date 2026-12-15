---
github_identifier: "#610"
github_url: "https://github.com/SkitterByte/skitterspec/issues/610"
---

# A review link pairs the browser that opens it

> **Type:** Feature
> **Name:** feat-review-link-pairs (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/610
> **Author:** Reuben Greaves
> **Raised:** 2026-12-14
> **Area:** packages/common/src/env/grant.js (new), packages/common/src/env/serve.js, packages/common/src/env/review.js, packages/common/src/env/config.js, packages/common/src/cli.js (review render, re-show, verdict merge), packages/common/src/host/pairing.js (the refusal's wording), packages/common/assets/core/env.config.md
> **Run:** auto
> **Docs:** review, reference, hub

## Summary

The review link a session hands over lets the browser that opens it answer
that one spec's review, with nothing to do at the machine first.

## Problem

A verdict, an answer or a step result sent from another device needs that
device paired, and pairing is a cookie per browser. The operator's phone was
paired in Safari. They opened a final review from the Claude app, which has
its own browser, pressed `Complete`, and were told "This device is not
paired … At the machine, run `skitterspec host pair`". In their words: "when
I try and commit I get the message about not being paired again".

The whole point of an unattended run is that the operator is away from the
machine. A refusal whose only exit is a terminal at that machine sends them
back to it for every new browser.

## Decisions

- **The link carries the permission.** Chosen by the operator on 2026-12-14
  over two alternatives: approving a new browser from one already paired
  (nothing weakened, but a tap in another app for each new browser), and
  leaving `host pair` as the only way.
- **It is narrow.** A link grants writes to one spec's page only: a verdict,
  an answer, a step result. It never drives the hub, never starts a session,
  and never switches a run's mode. Those still need a device paired at the
  machine.
- **It is short-lived.** The grant ends when a committing verdict is claimed
  for the spec, and after 72 hours whatever happens. The next render mints a
  new one.
- **Known trade-off, accepted.** Anyone the link is forwarded to can answer
  that review while the grant lives. The link already lets them read the
  diff; this adds the verdict.
- **The code is only on links a session prints.** It is never in the page's
  own payload, so a reader holding the plain link cannot read it off the page.
- **Only the served network tiers carry it.** `local` is this machine, which
  needs no pairing.
- **`review.pairByLink: false` turns it off**, for a project that wants the
  machine-side pairing to be the only way. Default `true`.
- **The grant's code is kept in the project's `.spec-env/reviews/`**, mode
  0600, beside the review token, which is already stored the same way and
  guards the same pages. Device tokens are stored hashed.

## Acceptance criteria

- A POST from another device with no device cookie is accepted for a spec
  when the browser first opened that spec's link with its code, and refused
  for any other spec (proven by `review-grant.test.js`, "a granted browser
  answers its own spec and no other")
- The run-mode toggle stays refused for a granted browser (proven by
  `review-grant.test.js`, "the grant never switches a run's mode")
- A wrong or expired code changes nothing, and the page still opens to read
  (proven by `review-grant.test.js`, the stays-silent tests)
- Opening the link redirects to the same address without the code (proven by
  `review-grant.test.js`, "the code leaves the address bar")
- A committing verdict ends the grant (proven by `review-grant.test.js`,
  "claimed verdict revokes")
- `spec-env review <spec>` prints the code on its `network` and `remote`
  lines and not on `local`, and not at all under `review.pairByLink: false`
  (proven by `review-grant-links.test.js`)
- The rendered page's payload never contains the code (proven by
  `review-grant-links.test.js`, "the page never carries the code")

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [The grant, and the server honouring it](01-grant.md) | ✅ |
| 2 | [Links carry it, a verdict ends it](02-links.md) | ✅ |

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | add | `GET /<token>/<spec>?pair=<code>` sets a spec-scoped cookie, then redirects |
| Route/UI | update | POST verdict / answer / step accepted from a granted browser |
| CLI command | update | `spec-env review` and `review wait`'s re-show print the code on network links |
| Config key | add | `review.pairByLink` (default `true`) |
| Business rule | update | the not-paired refusal names the link as a way in |

## Open questions

None.

## Changelog

- 2026-12-14 — Specced from the operator's phone report; design chosen by
  the operator (link pairs it, scoped to one spec, until answered).
- 2026-12-14 — Auto run built phases 1 and 2 and ended on pause; no
  compactions. The running review server must be restarted once this lands,
  since the one in place predates the `?pair=` route.
- 2026-12-14 — The README and `env.config.json.example` list the new key
  too: the suite requires every `review.*` key in both.
- 2026-12-15 — Completed; both phases done, tests green (6281 passed, 2 skipped).
