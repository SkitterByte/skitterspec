---
github_issue_id: "#587"
---

# Phase 3 — Push on a new need and on a silent machine ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a need that appears sends one notification, and so does a machine that stops reporting while a run is in flight.

## Tasks

- [ ] Give every need in the hub's snapshot a stable `id` (project, spec, kind and the item's own id), in `hub/relay-client.js`'s model
- [ ] On each snapshot `PUT`, diff the machine's need ids against those already pushed; send one push per new id to every subscription of every device paired to that hub; record the id (decision 3)
- [ ] Build the payload (decision 5): title `SKS 1 needs you`, body `<spec>: <kind> — <text cut to 120>`, `url` to the item on the relay
- [ ] Drop a subscription on `gone`; keep it on `failed` and try the next need afresh
- [ ] Watch each machine's last snapshot: silent for 5 minutes with a run in flight sends one push, and its return sends one more (decision 9)
- [ ] Forget pushed ids once a need has been absent from two snapshots, so the store does not grow
- [ ] Update `docs/hub.html` (the Relay section: turning notifications on, iOS), then `node scripts/docs-freshness.js verify hub`
- [ ] Add `push-needs.test.js`: one push per need, none repeated, gone removes one subscription, silent and returned with a fake clock, and stays-silent cases (a snapshot with no needs, a machine silent with nothing in flight)
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.

## Manual steps

- [ ] Turn notifications on from the phone
  - Where: the relay address on your phone, added to the home screen on iOS
  - Result: the toggle reads On after the permission prompt
- [ ] Close the page, then let a running spec ask a question
  - Where: the phone, with the hub page closed
  - Result: a notification naming the agent and the spec arrives within a minute, and tapping it opens the question
