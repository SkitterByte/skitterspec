---
github_issue_id: "#464"
---

# Phase 2 — The spec page ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a spec's served page shows Summary, Review, Questions and History
to the agreed design, proven by `spec-page.test.js`.

## Tasks

- [x] Build the page shell to `design/`: the tab order of decision 22,
      opening on the first tab that needs the reader, one column below 760px
- [x] Render Summary from the latest report rows and the phase index
      (`design/PSummary.html`, `DSummary.html`), with "Since you were here"
- [x] Keep Review as the existing diff page, reached without a second load
      where the design allows
- [x] Render Questions to `design/PQuestions.html` and `DQuestions.html`:
      each open one with its options as buttons and an
      input where free text is allowed; POST to the answer route
- [x] Add the answer route to `serve.js`, admitted by the token as a pass is
- [x] Render History from every phase's report rows, the verdicts and the
      answered questions, newest first
- [x] Escape every value; questions and answers are untrusted text
- [x] Add `packages/common/test/spec-page.test.js`
- [x] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- **Review is the diff page with a tab strip on top** (`__REVIEW_TABS__`,
  given only when served). Questions, Summary and History are their own small
  pages at `?tab=`, a link away, in the hub's tokens plus
  `assets/review/spec.css`. A page written to a file carries no tabs.
- **No script on the new tabs.** A question is a form; Send posts to
  `<spec>/answer` and is sent back to the Questions tab (303). JSON posts get
  JSON. The route is POST-only and admitted by the token, as a pass is.
- **An option may carry a note** (the design's "Add a note"), so
  `answerQuestion` now takes text alongside an option; text alone still needs
  the question to allow free text. Questions gained an optional `detail` and
  options an optional `hint`, both from the design.
- **"Since you were here"** reads a per-spec `HttpOnly` cookie set on every
  response, shown only after two hours away, listing History events since.
- **Steps and Spec tabs are not here yet** (phases 5 and 6). A phase stopped
  at manual steps still shows the steps panel on the Review tab.
- The running review daemon serves the code it started with, so the tabs
  appear once that server is next restarted. Not looked at in a browser yet.
