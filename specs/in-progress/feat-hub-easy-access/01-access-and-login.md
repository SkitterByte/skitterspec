---
github_issue_id: "#641"
---

# Phase 1 — One access rule and a login, on the hub and the review server 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** this machine and the tailnet are in with no friction, a LAN device logs in once, and in means everything.

## Tasks

- [x] `hub/access.js`: `decide()` covering loopback, the tailnet local address, the `tailscale serve` door, and the login cookie
- [x] `skitterspec hub password [--clear]`: no-echo prompt, scrypt hash and cookie secret in the hub state dir; refuse when not on a TTY
- [x] Hub server: `decide()` before every route; out → login page (GET) or 403; `GET/POST /_login`, limited to 5 tries a minute per address
- [x] Replace every `writeAllowed` / `device()` / grant check on hub routes with `decide()`; keep same-origin on writes
- [x] Review server (`env/serve.js`): the same `decide()` against the hub state dir
- [x] Update `docs/hub.html`, `docs/reference.html` and `docs/review.html` (access), then `node scripts/docs-freshness.js verify hub reference review`
- [x] Tests: `hub-access.test.js` (loopback in, tailnet in, LAN out, login in, wrong password, rate limit, no password → out, password change logs out, every write route out for LAN) and `review-access.test.js`; stays-silent: a LAN request with a stale cookie from an old password gets the login page, not an error; `pnpm build && pnpm test` green

## Self-checks

- [x] A LAN-shaped request without a cookie gets the login page

  ```sh
  node -e "const a=require('./packages/common/src/hub/access.js');console.log(JSON.stringify(a.decide({localAddress:'192.168.0.241',remoteAddress:'192.168.0.50',cookie:''},require('os').tmpdir())))"
  ```

  - Expect: json in = false

## Manual steps

- [ ] Open the hub on the phone over the tailnet, then over Wi-Fi
  - Where: phone
  - Why a person: needs the real phone on both networks
  - Result: over the tailnet it opens straight in, and Assign works. Over Wi-Fi it shows the login page, and the password set with `skitterspec hub password` lets it in.
