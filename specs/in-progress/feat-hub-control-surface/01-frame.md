---
github_issue_id: "#659"
---

# Phase 1 — Frame: strip, nav, routes, keyboard, tokens ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** every hub screen sits in the new frame (strip, four-view nav,
Start work and New idea buttons, phone tab bar), at the new paths, with
every old address still answering. Proven by the route and strip tests.

Reference: `design/Map.dc.html` (structure, keyboard), `design/hub.css`
(classes and palette), the `<header class="top">` of `design/Main.dc.html`.

## Tasks

- [ ] Map the canvas palette (`design/hub.css` `:root`) onto
      `packages/common/assets/hub/tokens.css`, keeping the dark scheme, and
      port the canvas classes into `assets/hub/hub.css` (old classes that
      nothing renders any more go).
- [ ] Add `packages/common/src/hub/views/frame.js`: the strip and nav, drawn
      from the model. The strip shows data age ("Live · read 2s ago" /
      "reading again"), the self-test line from `canary.js`, the 5h and 7d
      bars with reset times from `usage.js`, and each machine (this one, plus
      relay-known ones where the model has them). A missing reading is a
      dashed "cannot tell" chip, never 0% or blank.
- [ ] Route `/`, `/running`, `/waiting`, `/day`, `/system` and
      `/spec/<project>/<spec>` in `server.js`. Until a later phase fills a
      view, it draws its title and the current home's content for that group,
      so nothing is lost mid-run.
- [ ] Keep every old address: `/?row=<project>/<spec>` opens that item in
      Needs you, or the spec page when it needs nothing; `?only=today` goes
      to `/day`, `?only=parked` to `/waiting`; `?view=` and `?project=` keep
      their redirects; `/agent/<project>/<name>` keeps answering (phase 3
      gives it its new body).
- [ ] Projects become a filter on every view (`?project=<name>`, key `p`),
      not a section.
- [ ] Add the keyboard script (served like `_hub.css`): `1`–`4` views,
      `j`/`k` next and previous row, Enter the open item's primary button,
      `o` open its spec, `s` Start work, `i` New idea, `p` project filter.
      Ignore keys while focus is in a field. Nothing destructive gets a key.
- [ ] Under 760px the nav becomes a bottom tab bar with the Needs you count,
      and the strip folds to one line: a dot, one sentence, linking to
      `/system`.
- [ ] The tab title and icon badge keep carrying the Needs you count.
- [ ] Tests: new `hub-strip.test.js` (fresh, stale, cannot-tell limits,
      failed canary, an unseen machine); extend `hub-routes.test.js` with
      the new paths and every redirect above; rewrite only the markup
      assertions in `hub-style.test.js` and `hub-page.test.js` that pinned
      the old layout. `pnpm build && pnpm test` green.

## Notes

The existing behaviour tests (`hub-forward`, `hub-drive`, `hub-assign`,
`hub-check`, `hub-access`, `hub-relay-*`, `hub-events`) must stay green with
no edits to their assertions. If one fails, the frame broke a route.
