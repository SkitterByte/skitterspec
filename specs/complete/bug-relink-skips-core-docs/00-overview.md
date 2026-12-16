---
github_identifier: "#628"
github_url: "https://github.com/SkitterByte/skitterspec/issues/628"
---

# Bug: relink leaves specs/.core's managed docs stale

> **Type:** Bug
> **Name:** bug-relink-skips-core-docs (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/628
> **Author:** Reuben Greaves
> **Raised:** 2026-12-16
> **Area:** scripts/claude-relink.js, scripts/claude-links.test.js, specs/.core/*.md, specs/.core/*.example
> **Docs:** none: repo-internal tooling; no reader-facing page describes the relink lanes

## Symptom

The 5.7.0 update run kept six `specs/.core` files as "customized":
`SETUP.md`, `env.config.md`, `env.config.json.example`, `gating.config.md`,
`github.config.md` and `github.config.json.example`. None of them was edited
on purpose. They were stale, and `env.config.md` was 493 changed lines behind
the docs the GitHub distribution ships.

## Root cause

This repo keeps its managed files in step with `scripts/claude-relink.js`,
because `skitterspec update` cannot apply here (`update.detect` is now off).
The relink has link lanes (skills, rules) and copy lanes (hooks, commands),
and none of them for `specs/.core`. So nothing wrote those docs, and
`scripts/claude-links.test.js` had no guard to notice.

## Failing test (red)

`scripts/claude-links.test.js` ›
`every core doc in specs/.core is the provider distribution's, as composed`.
It composes this repo's provider (`github`) into a temporary folder and
compares each `.md` and `.example` in its `assets/core` with `specs/.core`.
Red before the fix, listing the six files.

Run: `node --test scripts/claude-links.test.js`

## Fix

- [x] A core-docs lane in `claude-relink.js`. It names the provider from the
      single `specs/.core/<provider>.config.json`, composes that distribution
      into a temporary folder (so CI needs no build), and copies every shipped
      `.md` and `.example` that differs. It never touches a live `.json`
      config
- [x] Fixture tests: a stale or missing doc fires. Current docs, a live
      config, an unshipped file and no single provider all stay silent
- [x] `pnpm relink` brings the six docs current; failing test GREEN, `pnpm test`
      shows no regressions

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `pnpm relink` also refreshes `specs/.core/*.md` and `*.example` |

## Changelog

- 2026-12-16 — Bug reproduced; failing test added (red).
- 2026-12-16 — Fixed: relink composes the provider's core docs and copies the stale ones; six docs refreshed; test green.
- 2026-12-16 — Completed; fix green, full suite green.
