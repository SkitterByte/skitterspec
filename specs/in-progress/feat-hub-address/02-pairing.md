---
github_issue_id: "#502"
---

# Phase 2 — Pair once, bare address, home-screen icon 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** After one tokened visit, `http://<name>:7790/` opens the hub in that
browser, and "Add to Home Screen" gives an icon that opens the hub. A browser
that was never paired still gets the plain 404.

## Tasks

- [x] Every tokened `GET` that renders a page sets the `hub` cookie
      (`HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000`, plus `Secure`
      behind HTTPS, read from `X-Forwarded-Proto` only on a loopback socket).
- [x] `routeFor`: a bare `GET /` with a cookie equal to the token returns
      `{ kind: 'pair' }`, which answers a 302 to `/<token>/`. Every other bare
      or wrong-token request stays `notfound`. Compare the cookie with
      `crypto.timingSafeEqual`.
- [x] Add `/<token>/manifest.webmanifest` (`name`, `short_name`, `start_url:
      "./"`, `display: "standalone"`, theme colours from `tokens.css`, icons)
      and `/<token>/_icon-<192|512>.png`. Add the icon PNGs under
      `assets/hub/`.
- [x] Add `<link rel="manifest">`, `<link rel="apple-touch-icon">` and
      `apple-mobile-web-app-capable` to the hub page head.
- [x] Tests (`hub-pair.test.js`): a paired bare `/` redirects; an unpaired
      bare `/` gets 404 with the same body as a probe; a wrong cookie gets
      404; after `rotate` the old cookie gets 404; a POST with only the
      cookie gets 404, so the cookie never admits a write; the manifest's
      `start_url` resolves under the token.
- [x] Update `docs/hub.html` (pairing, the home-screen icon, and that iOS keeps
      the icon's cookies apart from Safari's), then verify the page.
- [x] Run `pnpm test`: green before the phase is done.

## Manual steps

- [ ] On the phone, open the tokened network link once, then open the bare
      `http://192.168.0.241:7790/`. The hub opens.
  - Where: Android Chrome, on the same Wi-Fi
- [ ] Open the tokened tailnet-name link once, then the bare
      `http://reubens-macbook-pro.taileeb343.ts.net:7790/`. The hub opens.
  - Where: Android Chrome, with Tailscale on
- [ ] Chrome menu › "Add to Home screen", then open the icon. The hub opens.
      On plain HTTP Chrome makes a shortcut and may open it in a tab; full
      screen needs HTTPS (phase 4).
  - Where: Android Chrome
