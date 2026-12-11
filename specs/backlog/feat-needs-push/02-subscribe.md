---
github_issue_id: "#586"
---

# Phase 2 — Subscribe from the page ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a paired phone can turn notifications on, and the relay holds its subscription.

## Tasks

- [ ] Serve `/manifest.webmanifest` and `/sw.js`; the worker shows the notification from the payload and opens its `url` on a tap, focusing an open tab when there is one
- [ ] `GET /push/key`, `POST /push/subscribe`, `POST /push/unsubscribe`, each behind the device cookie; a subscription is stored against that device, at most 3 per device
- [ ] Refuse an endpoint that is not https or not on the push service allowlist (decision 6), with 400 and the reason
- [ ] Add the Notifications toggle to the relay page; ask permission only on the press; on iOS outside standalone mode show the home-screen note instead (decision 8)
- [ ] Unpairing a device removes its subscriptions
- [ ] Add `push-subscribe.test.js`: unpaired refused, allowlist, the cap, unpair removes, escaping of anything echoed
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
