---
github_identifier: "#584"
github_url: "https://github.com/SkitterByte/skitterspec/issues/584"
---

# Needs push: a notification on your phone when a run needs you

> **Type:** Feature
> **Name:** feat-needs-push (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/584
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/relay/src/ (server.js, store.js, render.js, new push.js, new sw.js), packages/common/src/hub/relay-client.js, docs/hub.html
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** none
> **Docs:** hub

## Summary

The relay sends a push notification to your paired phone when a run starts
needing you: a question, a review, steps, or a run that stopped early. Tapping
it opens that item. It also tells you when a machine with runs in flight stops
reporting.

## Problem

A need shows only on a hub page that is open and in front of you. The one
push that exists is the CLI harness's `PushNotification`, called from
`spec-next/autonomous.md`, which a hosted session does not have. So leaving a
run means checking the hub, which is the watching this work is meant to end.
`epic-hub-agents` decision 6 left phone push to a later spec.

## Acceptance criteria

- A paired browser can turn notifications on and off on the relay page, and the relay stores its subscription against that device (proven by `node --test packages/relay/test/push-subscribe.test.js`).
- The relay encrypts a payload as RFC 8291 and signs it as RFC 8292 with no dependency, matching the RFC's test vectors (proven by `node --test packages/relay/test/push-crypto.test.js`).
- A need that appears in a machine's snapshot sends one push per subscribed device, and the same need never sends twice (proven by `node --test packages/relay/test/push-needs.test.js`).
- A machine with a run in flight that stops reporting for 5 minutes sends one push, and one more when it returns (proven by `push-needs.test.js` with a fake clock).
- A subscription whose endpoint is not https, or not on a known push service, is refused (proven by `push-subscribe.test.js`).
- A push service answering 404 or 410 removes that subscription and nothing else (proven by `push-needs.test.js`).
- With the hub page closed on the phone, a question asked by a running spec arrives as a notification, and tapping it opens the item (proven by phase 3's manual step).

## Decisions

1. **Web Push, sent by the relay.** The relay is already the one thing reachable off the network and it already knows the paired devices. Rejected: ntfy (message text through a third party) and a configurable command (nothing works out of the box).
2. **No dependency.** VAPID signing and `aes128gcm` encryption are written on `node:crypto`, checked against the RFC vectors. The relay has no dependencies today and keeps none.
3. **The relay decides, from snapshots.** It compares each snapshot's needs with the last one per machine and pushes for ids it has not seen. The hub sends nothing new but a stable id per need. Rejected: the hub calling a "notify" endpoint, which is a second path to keep honest.
4. **One push per need, no reminders.** A need that stays open is not repeated. Reminders belong to `feat-wait-reminders`' own rules, not here.
5. **The payload is short and encrypted to the browser**: agent name, spec, the kind and up to 120 characters of the question or reason. The push service sees ciphertext only.
6. **Endpoints are an allowlist.** The relay posts to a URL a browser supplied, so it accepts only https endpoints on the push services of Apple, Google, Mozilla and Microsoft. Anything else is refused at subscribe time.
7. **The VAPID key pair lives in the relay's store**, minted on first use and kept on its volume. It is not a secret a person sets.
8. **iOS needs the page on the home screen.** The page says so when it detects iOS outside standalone mode, and offers the toggle only where it can work.
9. **A silent machine is worth a push.** A laptop that slept or a hub that died is the stall no need can report.

## Solution overview

`push.js` holds the crypto and the sender. `store.js` keeps the key pair,
each device's subscriptions and the need ids already pushed per machine. The
page gains a manifest, a service worker (`/sw.js`) that shows the notification
and opens its URL on a tap, and a Notifications toggle. On each snapshot `PUT`
the relay diffs needs and sends. A timer watches each machine's last snapshot
against `HEARTBEAT_MS`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Endpoint | add | relay `GET /push/key`, `POST /push/subscribe`, `POST /push/unsubscribe` (paired) |
| Route/UI | add | relay `/sw.js`, `/manifest.webmanifest`, a Notifications toggle |
| Store | add | VAPID key pair, subscriptions per device, pushed need ids per machine |
| Snapshot | update | each need carries a stable `id` |
| Business rule | add | one push per need; one per machine going silent and returning |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Web Push crypto and the sender | ✅ | [01-crypto-and-sender.md](01-crypto-and-sender.md) |
| 2 | Subscribe from the page | ✅ | [02-subscribe.md](02-subscribe.md) |
| 3 | Push on a new need and on a silent machine | ✅ | [03-push-on-need.md](03-push-on-need.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created. Grilled: Web Push through the relay.
- 2026-12-19 — Phase 1: the VAPID `sub` defaults to the skitterspec repo URL and is set with `RELAY_PUSH_SUBJECT`; the relay refuses to start on one that is not `mailto:` or `https:`, which push services reject.
- 2026-12-19 — Phase 2: the relay had no way to unpair a device, so this phase adds `POST /unpair` (a button at the foot of the wide sidebar), which drops the device and its subscriptions. A fourth subscription on one device drops that device's oldest rather than refusing, since a browser that rotates its endpoint would otherwise lock itself out. The manifest was already served; `allowPushEndpoint` is a `createRelay` option so phase 3's tests can post to a local stub.
- 2026-12-19 — Phase 3: the payload title is the row's agent name (`SKS 1 needs you`), and `A run needs you` where the row has no agent. "A run in flight" for the silence watch is a non-empty `running` group in the machine's last board. A `pushed.json` or key file that will not read sends nothing: a missed notification over a flood of repeats.
- 2026-12-19 — Autonomous run: phases 1–3 built and committed (dca8376a, 2ae31fe4, b626d95e), ending on pause; phase 3's two phone steps are open.
- 2026-12-19 — Completed; all phases done, tests green apart from the pre-existing `specpage-live` sidecar failure (fails on clean main too). Deferred: phase 3's two phone steps, owed once a relay with this build is deployed.
- 2026-12-19 — Follow-up surfaced: `packages/common/test/specpage-live.test.js` "a sidecar of the spec raises a change" fails on main; not in scope here.
