---
github_issue_id: "#666"
---

# Phase 8 — Phase review page ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the review page, served by each project's review server and
embedded by the hub, is laid out as the canvas's *Review* board, with every
existing control and its wiring unchanged. Proven by
`assets-review-layout.test.js` and the existing review asset tests.

Reference: `design/Review.dc.html`, `design/P-Review.dc.html`.

## Tasks

- [ ] Re-lay `packages/common/assets/review/page.html` and `spec.css`:
      a header row (spec, phase N of M and its name, test result, blocking
      and advisory finding counts, files and lines, read count, wait age);
      a left column with Summary, the file list (read ticks, `[`/`]` move,
      `r` mark read), Tests and Reviewers (each finding linking to its
      line); the change in context in the middle with notes and findings
      inline; and a verdict bar at the foot.
- [ ] A blocking finding inline offers the dispositions the page already
      supports (fix, spin off, dismiss with a reason) where it supports
      them, and shows nothing it doesn't.
- [ ] The verdict bar keeps the existing verdict sets (phase, authoring,
      steps-only) and their rules. While a note is open, the committing
      buttons stay disabled and the bar says why in one sentence, with
      "Send back with N notes" as the primary.
- [ ] Keep the pass-back exactly: press ids, phase and commit stamps, the
      six-digit code, already-decided handling, `file://` clipboard
      fallback. Keep the tabs (Steps, Questions, Review, Summary, Spec,
      History) and the agent link.
- [ ] Use the hub's tokens so the page matches the hub inside and outside
      it, dark mode included.
- [ ] Under 760px: one column, file list folded above the change, verdict
      bar fixed at the foot (`design/P-Review.dc.html`).
- [ ] Tests: `assets-review-layout.test.js` over the built page (header
      facts, left column sections, inline note, disabled commit with its
      sentence). Every existing `assets-review*` test green, rewriting only
      assertions that pinned the old markup. `pnpm build && pnpm test`
      green.
