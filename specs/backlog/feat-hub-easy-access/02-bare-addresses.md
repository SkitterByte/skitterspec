---
github_issue_id: "#642"
---

# Phase 2 — Bare addresses; pairing and grants removed ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the hub is at `http://<machine>:7790/`, every printed link is bare, and nothing about pairing is left.

## Tasks

- [ ] Hub routes at `/`; drop the `/<token>/` prefix, the bare-address cookie redirect and `hub rotate`; old token paths 404
- [ ] Every printer (`hub url`, `hub/link.js`, review stacks, banners, relay, the QR) emits bare addresses with no `?pair=`
- [ ] Remove `host pair`, `host/pairing.js` codes, `hub/grant.js`, `env/grant.js`, and the "pair this device" lines and refusals
- [ ] Update `docs/hub.html`, `docs/reference.html` and `docs/review.html`, then `docs-freshness verify`
- [ ] Tests: route table at `/`, an old token path 404s, no printed link carries `?pair=` or a token; `pnpm build && pnpm test` green

## Self-checks

- [ ] Nothing left mints or names a pairing code

  ```sh
  grep -rnE "host pair|mintPairing|\?pair=|grant\.js" packages/common/src packages/common/assets | grep -v '^\s*//' | wc -l | tr -d ' '
  ```

  - Expect: prints 0

## Notes

Rebase after `feat-hub-is-the-door` lands: its `hub/link.js` is where the bare address is built.
