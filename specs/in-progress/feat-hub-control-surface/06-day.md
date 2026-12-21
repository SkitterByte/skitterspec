---
github_issue_id: "#664"
---

# Phase 6 — Day: morning and evening ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** Day shows the morning pick-up and the evening recap for every
project, each ending in a three-line standup to copy. Proven by
`hub-views.test.js` (day cases).

Reference: `design/Day.dc.html`, `design/P-Day.dc.html`.

## Tasks

- [ ] Add `views/day.js` with two tabs (links, so it works with scripts off):
      *Morning* from `skitterspec todo --all-projects --json` (already read
      by `data.js`): when you last worked, what to pick up first, per project
      where it was left and what is open; *Evening* from `skitterspec tada
      --all-projects --json`: landed, explored but not kept, still in
      flight.
- [ ] Read tada the way `data.js` reads todo: child process, cached, and the
      last answer served at once with its age. A read that fails shows
      "cannot tell" for that half, not an empty day.
- [ ] A project that couldn't be read is listed as unreadable, as last
      read, never dropped.
- [ ] Each tab ends in its standup with a Copy button (a plain `<pre>` with
      scripts off).
- [ ] No fortnight tab (decision 3).
- [ ] Tests: day cases in `hub-views.test.js` (morning, evening, one
      unreadable project, tada read failed). `pnpm build && pnpm test` green.
