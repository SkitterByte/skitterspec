---
github_identifier: "#640"
github_url: "https://github.com/SkitterByte/skitterspec/issues/640"
---

# Hub access: in from your own devices, one login for anything else

> **Type:** Feature
> **Name:** feat-hub-easy-access (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/640
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/hub/ (server.js, new access.js, page.js, grant.js, link.js), packages/common/src/env/ (serve.js, grant.js, board.js), packages/common/src/host/ (pairing.js, command.js), packages/common/src/cli.js
> **Docs:** hub, reference, review

## Summary

The hub and every review page open with no token, code or pairing from this
machine and from your tailnet. A device on the LAN gets a login page instead,
asking for a password you set once on the machine; after that it is in for a
year. Whoever is in can do everything, and whoever is out sees only the login.

## Problem

Almost every use of the hub is one person's desktop and phone. Even so, the
hub asks for a token in the URL, a one-time pairing code from `skitterspec host
pair`, and per-spec `?pair=` codes on links. Reads and writes are gated
differently, so a phone can see the hub but is stopped at Assign, Ideas or a
hosted session with "pair this device", and the only way past is to go back to
the desktop or to Claude for a code. The project you run the hub from is
labelled "(here)", which means nothing on a phone. The pairing only guards
against one unlikely case: someone else on the same network finding the hub.

## Acceptance criteria

- A request from this machine, or one that arrives on its tailnet address,
  gets every page and every write with no cookie (proven by
  `packages/common/test/hub-access.test.js`).
- A LAN request with no login cookie gets only the login page, for every
  route, writes included. With no password set, that page says how to set one
  and accepts nothing (proven by `hub-access.test.js`).
- The right password sets a cookie that admits that device for 400 days. A
  wrong one is refused, and after 5 wrong tries in a minute from one address
  every try is refused for that minute (proven by `hub-access.test.js`).
- Changing or clearing the password with `skitterspec hub password` logs
  every device out (proven by `hub-access.test.js`).
- The review server answers by the same rule, and one login covers both
  (proven by `packages/common/test/review-access.test.js`).
- The hub lives at `http://<machine>:7790/` with no token. Old `/<token>/…`
  links 404, and every link the workflow prints is a bare address with no
  `?pair=` (proven by `packages/common/test/hub-routes.test.js` and phase 2's
  self-check).
- `host pair`, per-spec grants and the "this device is not paired" refusals
  are gone (proven by `node --test` over the suite, plus a grep self-check).
- The project the hub runs from shows under its real name, not "(here)"
  (proven by `packages/common/test/board.test.js`).

## Decisions

1. **In or out, nothing between.** Whoever is in reads and writes
   everything; whoever is out gets the login page. Rejected: the current
   split, where reads pass and some writes ask for pairing, which is the
   friction this removes.
2. **This machine and the tailnet are in by default.** "This machine" is a
   loopback peer. "Tailnet" is a connection that arrived on this machine's
   Tailscale address (the socket's local address in `100.64.0.0/10` or
   `fd7a:115c:a1e0::/48`), or through the `tailscale serve` door. Only devices
   signed into your Tailscale account reach those. The local address is used
   rather than the peer's, because a LAN peer cannot make a connection land
   on the Tailscale interface.
3. **The LAN is out until a password is set.** With none set, the login page
   says to run `skitterspec hub password` on the machine and accepts nothing.
   Not knowing is treated as out (`.claude/rules/negative-checks.md` rule 4).
4. **One password, set on the machine in your own terminal.**
   `skitterspec hub password` prompts with no echo and stores a scrypt hash in
   the hub's state directory, never in a repo. It is never passed as an
   argument and never shown. `--clear` removes it. Rejected: user accounts,
   because this protects one person's work.
5. **A login is a cookie**, host-wide and `HttpOnly`, `SameSite=Lax` for
   400 days. Its value is an HMAC over a secret that is re-minted with the
   password, so changing or clearing the password logs every device out.
   Rejected: a device list with Revoke, which is more than one person needs.
6. **No token in the URL.** The hub is at `/`. Old `/<token>/…` links return
   404, as the user chose: a token that grants nothing would only confuse.
   `hub rotate` is removed with the token.
7. **The pairing machinery goes**: `host pair`, `hub/grant.js`,
   `env/grant.js`, the `?pair=` link codes, and the "not paired" refusals.
   `feat-hub-is-the-door` drops its decision 4 (codes on hub links), and its
   agent was told on 2026-12-17.
8. **Same-origin checks on writes stay.** They guard against a cross-site
   POST from a page open in your own browser, which a login does not cover.
9. **The board names every project by its own name.** "(here)" is dropped,
   and the project you run from is still sorted first.

## Solution overview

`hub/access.js` exports `decide({ localAddress, remoteAddress, door, cookie },
stateDir)` and returns `{ in: true, via }` or `{ in: false }`. The hub server
calls it first on every request: in passes to the route, out gets the login
page (GET) or 403 (anything else), and `POST /_login` checks the password. The
review server (`env/serve.js`) calls the same function with the hub state
directory, so one cookie admits both. Phase 2 then removes the token prefix
and the pairing and grant code, and every printer emits bare addresses.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Business rule | update | access: loopback / tailnet / login cookie → all; else login page only |
| Endpoint | add | hub `GET /_login`, `POST /_login` (also on the review server) |
| CLI command | add | `skitterspec hub password [--clear]` |
| CLI command | remove | `skitterspec host pair`, `skitterspec hub rotate` |
| Route/UI | update | hub at `/` (no `/<token>/`); links without `?pair=` |
| Route/UI | remove | "pair this device" lines and refusals |
| Config | add | hub state: `password.json` (scrypt hash + cookie secret) |
| Route/UI | update | board project label: the real name, never "(here)" |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | One access rule and a login, on the hub and the review server | ✅ | [01-access-and-login.md](01-access-and-login.md) |
| 2 | Bare addresses; pairing and grants removed | ✅ | [02-bare-addresses.md](02-bare-addresses.md) |
| 3 | Projects by name | ✅ | [03-project-names.md](03-project-names.md) |

## Open questions

- None

## Changelog

- 2026-12-17 — Spec created, out of `feat-hub-assign` phase 1's manual step,
  where pairing and "(here)" stopped the phone test.
- 2026-12-17 — Phase 1: a pairing cookie no longer admits anything, so a
  LAN device paired before logs in once. The grant redeem redirect and the
  pairing modules stay until phase 2 removes them. Tests that asserted
  pairing or grant gating on the servers were deleted (`hub-grant.test.js`
  whole, cases in seven others); `hub-access.test.js` and
  `review-access.test.js` cover the same routes under the new rule.
- 2026-12-17 — Phase 1 checked on the phone: in over the tailnet with
  nothing asked, and the login page then the password over Wi-Fi.
- 2026-12-17 — Follow-up surfaced: `agent wait` writes no wait stamp, so
  the hub says "Not picked up after 2m" on every review an agent session
  waits on; not in scope here (fixed since as `bug-agent-wait-no-stamp`).
- 2026-12-17 — Phase 2: this machine also covers its own network address
  (a request whose remote address is the socket's local address), found
  when the Mac's browser on 192.168.0.241 was asked for the password.
  Review servers keep their own path token; only the hub's is gone. The
  relay's device pairing is a different door and stays. `review.pairByLink`
  is a retired config key, so old configs are not flagged.
- 2026-12-17 — Phase 3: the board names every project by its own name;
  the `here` flag now only sorts it first and keeps its commands. The hub
  resolves routes by the board's names, so nothing else changed. The
  tada and todo recaps still mark the session's project `name (here)`
  after its name, which is a different surface and stays.
- 2026-12-18 — Completed; all phases done, tests green.
