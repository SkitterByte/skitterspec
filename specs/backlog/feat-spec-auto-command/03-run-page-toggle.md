---
github_issue_id: "#394"
---

# Phase 3 — Run index page toggle ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the run index page (`/<spec>/run`) switches the mode, so an
autonomous run can be stopped from a phone. Proven by serve and runpage
tests.

## Tasks

- [ ] `runpage.js`: render an Auto on/off toggle showing the current mode and
      its source, and list the record's `switches` with time, phase and
      `via`. Include the switches on the final page's run summary too.
- [ ] `serve.js`: add POST `/<spec>/run/mode` (`{ mode }`). It requires the
      page's token, the same as a verdict POST, and calls `switchMode` with
      `via: "page"`. A bad token, an unknown mode or a corrupt record is
      refused and writes nothing.
- [ ] Do not add the toggle to the phase review page (Decision 10).
- [ ] `docs/review.html`: describe the toggle, then run
      `node scripts/docs-freshness.js verify review`.
- [ ] Tests: the POST switches the record and logs `via: "page"`; a wrong
      token or unknown mode writes nothing; the page renders the current
      mode; a stays-silent test that a spec with no run record renders the
      page without error. Run `pnpm test`; green before done.
