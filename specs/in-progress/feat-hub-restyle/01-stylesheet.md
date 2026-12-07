---
github_issue_id: "#474"
---

# Phase 1 — The stylesheet, served 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub serves the design's stylesheet and the built page links it,
proven by `hub-style.test.js`.

## Tasks

- [ ] Copy `design/tokens.css` and `design/hub.css` to
      `packages/common/assets/hub/`
- [ ] Add the `_hub.css` route to `hub/server.js`: both files joined, read
      once at start, `text/css`, cacheable for a day
- [ ] Link it from the page and put `class="hub"` on the body; map the
      existing markup's classes onto the design's so the page still reads
      correctly before phase 2 rewrites it
- [ ] Add `packages/common/test/hub-style.test.js`: every token on bare
      `:root` first; neutrals and blue equal `assets/review/page.html`'s in
      both themes; the one breakpoint is 760px; the route answers behind the
      token and not in front of it
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
