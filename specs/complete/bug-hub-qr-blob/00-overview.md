---
github_identifier: "#561"
github_url: "https://github.com/SkitterByte/skitterspec/issues/561"
---

# Bug: the hub's QR code renders as a grey blob

> **Type:** Bug
> **Name:** bug-hub-qr-blob (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/hub/qr.js
> **Docs:** none: a rendering fix; the panel the docs describe is unchanged

## Symptom

"Open on your phone" in the hub's sidebar shows a light grey square with no
readable modules instead of a QR code, so a phone cannot scan it. Seen on the
hub at `http://127.0.0.1:7790/…` (the loopback view, the only one that draws
the panel).

## Root cause

`packages/common/assets/hub/hub.css:12` styles every icon with
`.hub svg { fill:none; stroke:currentColor; stroke-width:1.7 }`. The QR SVG
from `toSvg` (`packages/common/src/hub/qr.js`) gives its rect and path a
`fill` but no `stroke`, so both inherit the page's pale `currentColor` stroke.
That stroke is 1.7 viewBox units wide, and one unit is one module, so every
dark module is outlined nearly two modules thick in light grey. The outlines
merge into a blob. The existing round-trip test decodes the matrix, never the
styled page, so it could not see this.

## Failing test (red)

`the SVG draws no stroke, whatever the page styles svg with` in
`packages/common/test/hub-qr.test.js`: the rect and the path each carry
`stroke="none"`. Run with `node --test packages/common/test/hub-qr.test.js`.
Red:

```
✖ the SVG draws no stroke, whatever the page styles svg with (0.529917ms)
```

## Fix

- [x] `toSvg` gives the rect and the path `stroke="none"`. A shape's own
      attribute beats an inherited value, so no page CSS on `svg` reaches them
- [x] Failing test now passes (GREEN); `pnpm test`: 6,066 passed, 2 skipped,
      0 failed
- [x] None further

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub sidebar "Open on your phone" QR draws without stroke |

## Changelog

- 2026-12-11 — Bug reproduced; failing test added (red).
- 2026-12-11 — Fixed: the QR's shapes name `stroke="none"`; test green.
- 2026-12-11 — Completed; fix done, tests green.
