---
github_issue_id: "#546"
---

# Phase 2 — Live badges, phone layout, docs 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** you can tell from the tab whether anything needs you, and use it
on a phone.

## Tasks

- [x] The tab title and favicon count update from the `needs` event
- [x] Phone layout: no horizontal scroll at 375px, 44px targets
- [x] Rewrite `docs/hub.html` for the new home; `docs-freshness verify hub`
- [x] Tests; `pnpm build && pnpm test` green

## Manual steps

These run against the machine's hub, which runs the primary checkout's
engine, so they need this branch committed and live there first.

- [ ] Restart the hub so it runs this branch's engine:

  ```sh
  cd /Users/reubengreaves/code/skitterspec && skitterspec hub stop && skitterspec hub start
  ```

- [ ] Print the phone link and its QR code:

  ```sh
  skitterspec hub url --qr
  ```

- [ ] Open the network or remote link on your phone. The page is one column
      with no sideways scroll, and it opens on Needs you, then a section per
      project.
  - Where: phone
  - Why a person: only a real phone screen shows sideways scroll and tap size
- [ ] Leave the hub open on the phone while an agent runs a phase to its
      review. The entry appears under Needs you, and the tab's count goes up,
      with no reload.
  - Where: phone
  - Why a person: it needs a real agent reaching a review while the phone watches
- [ ] Tap the entry. It opens the agent's page, and one tap there sends the
      verdict.
  - Where: phone
  - Why a person: only a person can judge one tap on a phone
