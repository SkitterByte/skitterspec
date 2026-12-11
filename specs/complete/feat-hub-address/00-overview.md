---
github_identifier: "#500"
github_url: "https://github.com/SkitterByte/skitterspec/issues/500"
---

# Easy hub address

> **Type:** Feature
> **Name:** feat-hub-address (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/500
> **Area:** packages/common/src/hub/{server,command,page}.js, packages/common/src/hub/qr.js (new), packages/common/src/hub/names.js (new), packages/common/src/hub/tailnet.js (new), packages/common/assets/hub/ (icons, manifest), packages/common/assets/commands/spec-hub.md (and the provider copies), packages/common/src/cli.js, docs/hub.html
> **Epic:** epic-hub
> **Waits on:** feat-hub-verdicts
> **Docs:** hub

## Summary

The hub becomes easy to open from a phone. It gets a name to type instead of
an IP address, a QR code to scan once, a home-screen icon, and, where
Tailscale is installed, an HTTPS address with no port.

## Problem

The hub's link is three things nobody remembers: an IP address, port 7790 and
a 32-character token. The address on the local network can change whenever
the router hands out a new one. `localhost` is fine on the machine itself, but
opening the hub on a phone means copying a link across by hand. The token
cannot simply be dropped: it is the hub's only guard on a server that listens
on every network address (`hub/server.js` routes anything without it to a
404).

## Acceptance criteria

- `skitterspec hub url` prints `http://<LocalHostName>.local:7790/<token>/` as
  the network link when that name resolves on this machine, and the tailnet's
  MagicDNS name as the remote link when it resolves. The IPs stay listed as
  fallbacks (proven by `hub-names.test.js`, and `hub url` on this Mac).
- A name that does not resolve is never printed as the main link (proven by a
  stays-silent test in `hub-names.test.js`).
- After one visit to the tokened link, `http://<host>:7790/` opens the hub in
  that browser. The same bare address without the cookie still answers the
  plain 404 (proven by `hub-pair.test.js`).
- `hub rotate` ends every pairing (proven by `hub-pair.test.js`).
- "Add to Home Screen" on iOS and Android gives a hub icon that opens the hub
  (proven by the manifest test, and a manual check on a phone).
- `skitterspec hub url --qr` prints a QR code that a phone camera opens as the
  hub. The hub page, opened on the machine itself, shows the same code (proven
  by `hub-qr.test.js` decoding the output, and a manual scan).
- `skitterspec hub tailnet on` serves the hub at
  `https://<machine>.<tailnet>.ts.net/` with no port. `hub url` lists that
  link first, `off` undoes it, and with no Tailscale CLI it says so and
  changes nothing (proven by `hub-tailnet.test.js` with a fake CLI, and a
  manual check).

## Decisions

1. **Names come before IPs, and only when proven.** A name is printed as the
   main link only when it resolves on this machine to one of this machine's
   own addresses. `<LocalHostName>.local` is checked with `dns.lookup`.
   MagicDNS is checked by `tailscale status --json` (`Self.DNSName`) where the
   CLI is installed, else by a reverse lookup of the tailnet address against
   `100.100.100.100`. If a name cannot be resolved, the IP stays the main link
   (`.claude/rules/negative-checks.md` rule 4). Rejected: printing
   `os.hostname()` as-is, because Linux without avahi would print a dead link.
   **Amended 2026-12-09:** the `.local` name never leads. It follows the
   network IP as an `also:` line marked "Apple devices", because Chrome on
   Android can't resolve it. The tailnet name still leads its tier.
2. **Pairing is a cookie that holds the token.** A tokened page request sets
   `hub=<token>` as `HttpOnly; SameSite=Lax; Path=/; Max-Age=400 days`, plus
   `Secure` when the request came in over HTTPS. A bare `GET /` whose cookie
   matches the token redirects to `/<token>/`. Anything else bare stays the
   plain 404, so a port scan learns nothing new. Rotating the token ends every
   pairing because the cookie no longer matches it, so pairing needs no state
   of its own.
3. **The redirect shows the token in the address bar, on purpose.** Every link
   inside the hub, and every proxied project page, already carries the token
   in the path. Taking it out of the path would be a rewrite of routing for no
   security gain: anyone who can read that phone's address bar can read its
   cookies too.
4. **The home-screen icon starts at the tokened link.** iOS gives a home-screen
   web app its own cookie store, separate from Safari's. So the manifest's
   `start_url` is the tokened address, not the bare one, and the icon works
   without pairing. The manifest and icons sit under the token, like the
   stylesheet.
5. **The QR encoder is our own, with no runtime dependency.** It lives in
   `hub/qr.js` and covers byte mode with error correction M, enough versions
   for a URL of up to about 200 characters. It draws two ways: as SVG on the
   hub page and as half-block characters in the terminal. Its tests decode the
   output with a dev-only decoder (`jsqr`), because a QR code that looks right
   proves nothing. Rejected: a runtime QR package, which would be the
   engine's second runtime dependency.
6. **The hub page shows "Open on your phone" only when it was opened on
   loopback.** There it shows a QR code of the best link a phone can reach:
   the tailnet HTTPS address, then the tailnet name, then the network name.
   On a phone the panel would just point at the page you are already on.
7. **`hub tailnet on|off|status` is an engine verb a person runs.** It changes
   this machine's Tailscale configuration, which is outside the repo, so
   Claude never runs it. The verb finds the CLI on PATH, else at
   `/Applications/Tailscale.app/Contents/MacOS/Tailscale`. `on` runs
   `tailscale serve --bg --https=443 http://127.0.0.1:<serve port>`, the
   separate listener of decision 10, never the hub's main port. When the tailnet
   has HTTPS certificates turned off, it relays Tailscale's own message and
   links the admin setting. Nothing is half-configured either way.
8. **The tailnet HTTPS address still needs the token.** Trusting
   `Tailscale-User-Login` was rejected: the hub also listens on `0.0.0.0`, so
   a LAN client could send that header itself. Pairing makes the token painless
   there too.
9. **Built after `feat-hub-verdicts`.** Both edit routing in `hub/server.js`.
10. **`tailscale serve` gets a listener of its own, and nothing on it counts
    as this machine.** *(Added 2026-12-11.)* Main's hub now skips device
    pairing for a write from loopback (`host/pairing.js` `writeAllowed`,
    from feat-hub-followups). A serve aimed at the main port would make every
    tailnet HTTPS request look like loopback, so anyone with the link could
    send verdicts and start sessions unpaired. So the hub opens a second
    listener on `127.0.0.1:<serve port>`, used only as serve's target.
    Everything arriving there is off-machine for `writeAllowed` and HTTPS for
    the pairing cookie's `Secure`. Trust comes from the listener, never from
    a header. This replaces phase 2's reading of `X-Forwarded-Proto` on a
    loopback socket. Rejected: distrusting Tailscale's forwarding headers,
    because a header that stops being sent turns trust back on; proxying to
    the tailnet IP, because Tailscale may not accept a target that is not
    localhost.
11. **`hub tailnet` shares the serve config; it never takes it over.**
    *(Added 2026-12-11.)* A person's `tailscale serve` may already hold the
    HTTPS port, as this Mac's did (`/` to a dev server, `/apk` to a file
    server). So `on` takes a port's `/` only when nothing else holds it.
    Otherwise it changes nothing, names the holder, and suggests
    `--https-port 8443`, whose link carries the port. `off` removes only the
    hub's own `/` handler, and only where it points at the tailnet door: the
    whole port when the hub is alone on it, else `--set-path=/` alone, then
    re-reads the config to check the other handlers survived. Rejected: always
    a port of its own, which drops "no port" for everyone; mounting under
    `/hub/`, which would need the hub's absolute redirects reworked.

## Solution overview

- `hub/names.js`: `machineNames({ lookup, reverse, tailscale })` returns
  `{ lan: name|null, tailnet: name|null }`, with each name proven before it is
  returned. `hubTiers` takes the names, puts them first, and moves the IPs to
  `alternates`, which is the shape the review server's tiers already use.
- `hub/server.js`: a bare `/` with a valid cookie gets a 302 to `/<token>/`.
  A tokened page answer sets the cookie. Two new routes under the token,
  `manifest.webmanifest` and `_icon-<size>.png`, serve the manifest and the
  icons.
- `hub/qr.js`: `encode(text) → matrix`, `toSvg(matrix)` and
  `toTerminal(matrix)`.
- `hub/tailnet.js`: `findCli()`, `serveOn(port)`, `serveOff(port)` and
  `serveStatus()`, each taking an injected `run` so tests use a fake CLI.
- `hub url --qr`, and `/spec-hub` passes `--qr`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `skitterspec hub url` (names first, IPs as alternates, `--qr`) |
| CLI command | add | `skitterspec hub tailnet <on\|off\|status> [--https-port <n>]`, listed as a person's to run |
| Route/UI | add | `GET /` with a pairing cookie → 302 `/<token>/` |
| Route/UI | add | `/<token>/manifest.webmanifest`, `/<token>/_icon-<size>.png` |
| Route/UI | update | hub page: "Open on your phone" panel when opened on loopback |
| Config | add | `hub` cookie (`HttpOnly; SameSite=Lax`) |
| Config | add | `tailnetPort` in the hub's settings (default: the hub port + 1), a second loopback listener that only `tailscale serve` targets |
| Business rule | update | `writeAllowed`: a request on the serve listener is off-machine, so it needs a paired device |
| Skill/rule | update | `/spec-hub` command runs `hub url --qr` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Names before IPs in `hub url` | ✅ | [01-names.md](01-names.md) |
| 2 | Pair once, bare address, home-screen icon | ✅ | [02-pairing.md](02-pairing.md) |
| 3 | QR code in the terminal and on the hub | ✅ | [03-qr.md](03-qr.md) |
| 4 | Tailnet HTTPS with `hub tailnet` | ✅ | [04-tailnet.md](04-tailnet.md) |

## Open questions

- None

## Changelog

- 2026-12-09 — Spec created. `feat-hub-verdicts` had already completed
  when this was written, so its wait is met from the start.
- 2026-12-09 — Phase 2 manual test: Chrome on Android gave
  `DNS_PROBE_FINISHED_NXDOMAIN` for `Reubens-MacBook-Pro.local`, while the
  IP link opened. Decision 1 is amended so the network tier leads with the
  IP and keeps `.local` as an "Apple devices" alternate. The phase 2 manual
  steps are rewritten for Android Chrome (the spec had assumed an iPhone).
- 2026-12-09 — The pairing cookie is now `SameSite=Lax`. With `Strict`,
  Chrome on Android left it off for links opened from another app (a Custom
  Tab counts as cross-site), so the bare address answered 404. The cookie
  still never admits a write.
- 2026-12-11 — Reviewed against the code. Phases 1–3 hold. For phase 4, main
  now trusts every loopback write (`writeAllowed`). A `tailscale serve` aimed
  at `127.0.0.1:<port>` would have let any tailnet HTTPS visitor write
  unpaired. Added decision 10 (a separate serve listener counts as
  off-machine) and retargeted phase 4's tasks onto it. `findCli` already
  exists (phase 1), so phase 4 extends `hub/tailnet.js` rather than adding
  it. The branch is 78 commits behind main, including a rewrite of `hubTiers`
  and the hub's write routes, so phase 4 rebases first.
- 2026-12-11 — Phase 4 built. The rebase met main's own `_pair` route (device
  pairing), whose route kind was also `pair`; the bare-address route is now
  `bare`, and a page answer sets both cookies. `tailscale serve status` on
  this Mac showed 443 already serving `/` and `/apk`, which the planned
  `on`/`off` would have overwritten and wiped: decision 11 added. The link
  cookie is now called that in the docs, apart from `host pair`'s device
  pairing. The settings key is `tailnetPort`, since `servePort` already
  names the review server's port.
- 2026-12-11 — Completed; all phases done, tests green.
