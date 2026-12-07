---
github_issue_id: "#474"
---

# Phase 1 — The stylesheet, served ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub serves the design's stylesheet and the built page links it,
proven by `hub-style.test.js`.

## Tasks

- [x] Copy `design/tokens.css` and `design/hub.css` to
      `packages/common/assets/hub/`
- [x] Add the `_hub.css` route to `hub/server.js`: both files joined, read
      once at start, `text/css`, cacheable for a day
- [x] Link it from the page and put `class="hub"` on the body; map the
      existing markup's classes onto the design's so the page still reads
      correctly before phase 2 rewrites it
- [x] Add `packages/common/test/hub-style.test.js`: every token on bare
      `:root` first; neutrals and blue equal `assets/review/page.html`'s in
      both themes; the one breakpoint is 760px; the route answers behind the
      token and not in front of it
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- The page's own style block now names no colour: it aliases its old
  variable names to the design's tokens and keeps its layout rules until
  phase 2 replaces the markup. Three of its rules had to be scoped with
  `.hub` because the design's reset is more specific than a bare element
  rule.
- The link carries a hash of the stylesheet (`_hub.css?v=…`), so it is
  cached for a day and still changes with an engine update.
- A stylesheet that cannot be read is served empty and the page still works.
- The palette test compares eight tokens with the review page's in both
  themes; they matched as handed over.
