---
github_issue_id: "#464"
---

# Phase 2 — The spec page ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a spec's served page shows Summary, Review, Questions and History
to the agreed design, proven by `spec-page.test.js`.

## Tasks

- [ ] Render Summary from the latest report rows and the phase index
- [ ] Keep Review as the existing diff page, reached without a second load
      where the design allows
- [ ] Render Questions: each open one with its options as buttons and an
      input where free text is allowed; POST to the answer route
- [ ] Add the answer route to `serve.js`, admitted by the token as a pass is
- [ ] Render History from every phase's report rows, the verdicts and the
      answered questions, newest first
- [ ] Escape every value; questions and answers are untrusted text
- [ ] Add `packages/common/test/spec-page.test.js`
- [ ] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
