---
github_issue_id: "#556"
---

# Phase 4 — Container, docs and the phone check ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the relay runs as one container behind a TLS proxy, `docs/hub.html` says how, and a phone on cellular reads and answers this repo's rows through it.

## Tasks

- [ ] `packages/relay/Dockerfile` (node LTS slim, a non-root user, one `/data` volume, the secret read from an env var) and a `docker run` line.
- [ ] `docs/hub.html`: a "Reach it from anywhere" section covering what leaves the machine (D6), the opt-in, setting the secret outside Claude, a Caddy example, pairing, and what stale means. Run `node scripts/docs-freshness.js verify hub`.
- [ ] Test: `packages/relay/test/dockerfile.test.js` asserts a non-root user, a volume and no baked-in secret.
- [ ] `pnpm build` and `pnpm test` green.

## Manual steps

- [ ] Start the relay on a host you control, behind HTTPS, with the hub secret set in that host's environment
  - Where: the relay host's terminal

  ```sh
  docker build -t skitterspec-relay packages/relay && docker run -d --name skitterspec-relay -p 127.0.0.1:7791:7791 -v skitterspec-relay:/data -e SKITTERSPEC_RELAY_SECRET skitterspec-relay
  ```

- [ ] On the laptop, in your own terminal (not through Claude), export the same secret as `SKITTERSPEC_RELAY_SECRET`, set `relay.url` to the relay's HTTPS address, add `"hub": { "relay": true }` to this repo's `specs/.core/env.config.json`, and restart the hub
- [ ] Confirm the hub is pushing
  - Where: the laptop's terminal

  ```sh
  skitterspec hub relay status
  ```

  - Result: a recent last push, no error, and this repo as the only opted-in project
- [ ] Mint a pairing code, then on a phone with Wi-Fi off open the relay URL and enter it
  - Where: the laptop's terminal, then the phone

  ```sh
  skitterspec hub relay pair
  ```

- [ ] On the phone, confirm this repo's rows match the local hub, and that no other project appears
- [ ] Start a spec waiting on a verdict, send `Request changes` from the phone, and confirm the waiting run claims it
- [ ] Close the laptop lid for 2 minutes. Confirm the phone shows "last seen … cannot tell" with the rows still there, then send an answer
- [ ] Open the lid, and confirm the answer is delivered and the phone shows its outcome
